-- ============================================================================
-- AK (AFTER9) — Phase 11 (FOR MANUAL REVIEW & APPROVAL — DO NOT AUTO-RUN)
-- 1. Assigns Biscuits Store (`biscuits-store`) to the authenticated Super Admin
--    account while preserving `super_admin` role, `aal2` MFA, and `founder`
--    fee exemptions. Does NOT modify `maggi-store` ownership.
-- 2. Updates `rpc_complete_seller_order` to verify current `stores.owner_id`
--    in addition to `seller_orders.seller_id` so ownership is enforced at DB level.
-- ============================================================================

-- 1. Assign `biscuits-store` to the real Google-authenticated `super_admin`
--    (leaves `maggi-store` untouched).
DO $$
DECLARE
  v_admin_id UUID;
BEGIN
  SELECT id INTO v_admin_id
  FROM public.profiles
  WHERE role = 'super_admin'
    AND campus_email NOT LIKE '%@ak.local'
  ORDER BY created_at ASC
  LIMIT 1;

  IF v_admin_id IS NOT NULL THEN
    UPDATE public.stores
    SET owner_id = v_admin_id,
        seller_model = 'founder',
        approval_status = 'approved',
        updated_at = NOW()
    WHERE id = 'biscuits-store';
  END IF;
END $$;

-- 2. Enforce current store ownership inside `rpc_complete_seller_order`
CREATE OR REPLACE FUNCTION public.rpc_complete_seller_order(
  p_seller_order_id UUID,
  p_payment_method TEXT,
  p_pickup_code TEXT,
  p_reference TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_seller_id UUID := auth.uid();
  v_so RECORD;
  v_store_owner UUID;
  v_pv RECORD;
  v_res RECORD;
BEGIN
  IF v_seller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_payment_method NOT IN ('cash', 'upi_pickup') THEN
    RAISE EXCEPTION 'Invalid payment method';
  END IF;

  -- Lazy expiry check first to resolve expiry vs completion race atomically
  PERFORM public.rpc_expire_stale_reservations();

  SELECT * INTO v_so
  FROM public.seller_orders
  WHERE id = p_seller_order_id
  FOR UPDATE;

  IF v_so IS NULL THEN
    RAISE EXCEPTION 'Order not found';
  END IF;

  SELECT owner_id INTO v_store_owner
  FROM public.stores
  WHERE id = v_so.store_id;

  IF v_so.seller_id <> v_seller_id AND v_store_owner <> v_seller_id THEN
    RAISE EXCEPTION 'Only the assigned store owner can complete this order';
  END IF;

  IF v_so.status = 'expired' THEN
    RAISE EXCEPTION 'Order reservation has expired';
  END IF;

  IF v_so.status = 'completed' THEN
    RAISE EXCEPTION 'Order is already completed (code replay blocked)';
  END IF;

  IF v_so.status <> 'reserved' THEN
    RAISE EXCEPTION 'Order is not in a reservable state';
  END IF;

  SELECT * INTO v_pv
  FROM public.pickup_verifications
  WHERE seller_order_id = v_so.id
  FOR UPDATE;

  IF v_pv.consumed_at IS NOT NULL THEN
    RAISE EXCEPTION 'Pickup code already consumed';
  END IF;

  IF v_pv.locked_until IS NOT NULL AND v_pv.locked_until > NOW() THEN
    RAISE EXCEPTION 'Too many incorrect attempts. Verification locked temporarily.';
  END IF;

  IF v_pv.code_hash <> crypt(p_pickup_code, v_pv.code_hash) THEN
    UPDATE public.pickup_verifications
    SET attempt_count = attempt_count + 1,
        locked_until = CASE WHEN attempt_count + 1 >= 5 THEN NOW() + INTERVAL '15 minutes' ELSE NULL END
    WHERE seller_order_id = v_so.id;

    INSERT INTO public.audit_logs (actor_id, action, target_table, target_id, metadata)
    VALUES (v_seller_id, 'pickup_code_failed', 'pickup_verifications', v_so.id::TEXT, jsonb_build_object('attempt', v_pv.attempt_count + 1));

    RAISE EXCEPTION 'Incorrect 4-digit pickup code';
  END IF;

  UPDATE public.pickup_verifications
  SET consumed_at = NOW(), verified_by = v_seller_id
  WHERE seller_order_id = v_so.id;

  UPDATE public.seller_orders
  SET status = 'completed', payment_method = p_payment_method, completed_at = NOW()
  WHERE id = v_so.id;

  INSERT INTO public.payment_records (
    seller_order_id, seller_id, amount_paise, payment_method, verification_status, transaction_reference
  ) VALUES (
    v_so.id, v_seller_id, v_so.subtotal_paise, p_payment_method, 'verified', p_reference
  );

  FOR v_res IN
    SELECT id, product_id, quantity
    FROM public.stock_reservations
    WHERE seller_order_id = v_so.id AND status = 'active'
    FOR UPDATE
  LOOP
    UPDATE public.products
    SET physical_stock = physical_stock - v_res.quantity,
        reserved_stock = reserved_stock - v_res.quantity,
        updated_at = NOW()
    WHERE id = v_res.product_id;

    UPDATE public.stock_reservations
    SET status = 'consumed', resolved_at = NOW()
    WHERE id = v_res.id;

    INSERT INTO public.inventory_movements (
      product_id, store_id, movement_type, quantity_delta, reference_type, reference_id, actor_id
    ) VALUES (
      v_res.product_id, v_so.store_id, 'sale', -v_res.quantity, 'seller_order_completed', v_so.id::TEXT, v_seller_id
    );
  END LOOP;

  INSERT INTO public.notifications (user_id, seller_order_id, kind, title, body)
  VALUES (v_so.customer_id, v_so.id, 'order_completed', 'Pickup Completed', 'Payment verified and pickup completed.');

  INSERT INTO public.audit_logs (actor_id, action, target_table, target_id, metadata)
  VALUES (v_seller_id, 'order_completed', 'seller_orders', v_so.id::TEXT, jsonb_build_object('amount_paise', v_so.subtotal_paise, 'method', p_payment_method));

  RETURN jsonb_build_object('status', 'completed', 'seller_order_id', v_so.id);
END;
$$;

-- 3. Allow current store owner to read their store's orders, items, and payments
DROP POLICY IF EXISTS "seller_orders_select_participant" ON public.seller_orders;
CREATE POLICY "seller_orders_select_participant" ON public.seller_orders
  FOR SELECT TO authenticated USING (
    customer_id = auth.uid()
    OR seller_id = auth.uid()
    OR EXISTS (SELECT 1 FROM public.stores s WHERE s.id = store_id AND s.owner_id = auth.uid())
  );

DROP POLICY IF EXISTS "order_items_select_participant" ON public.order_items;
CREATE POLICY "order_items_select_participant" ON public.order_items
  FOR SELECT TO authenticated USING (
    EXISTS (
      SELECT 1 FROM public.seller_orders so
      WHERE so.id = seller_order_id
        AND (
          so.customer_id = auth.uid()
          OR so.seller_id = auth.uid()
          OR EXISTS (SELECT 1 FROM public.stores s WHERE s.id = so.store_id AND s.owner_id = auth.uid())
        )
    )
  );

DROP POLICY IF EXISTS "payment_records_select_participant" ON public.payment_records;
CREATE POLICY "payment_records_select_participant" ON public.payment_records
  FOR SELECT TO authenticated USING (
    seller_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.seller_orders so
      WHERE so.id = seller_order_id
        AND (
          so.customer_id = auth.uid()
          OR EXISTS (SELECT 1 FROM public.stores s WHERE s.id = so.store_id AND s.owner_id = auth.uid())
        )
    )
  );

-- 4. Least-privilege RPC execution grants (authenticated only; never anon)
REVOKE ALL ON FUNCTION public.rpc_confirm_order(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_confirm_order(TEXT, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_get_my_pickup_code(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_get_my_pickup_code(UUID) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_complete_seller_order(UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_complete_seller_order(UUID, TEXT, TEXT, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_cancel_seller_order(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_cancel_seller_order(UUID) TO authenticated;
