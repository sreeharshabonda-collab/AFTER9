-- ============================================================================
-- AK (AFTER9) — Phase 11 (FOR MANUAL REVIEW & APPROVAL — DO NOT AUTO-RUN)
-- Transactional migration for Biscuits Store ownership & Pickup PIN hardening.
-- Target Super Admin UUID: b9484893-2835-40e1-a2a1-73ce91d102fd
-- ============================================================================

BEGIN;

-- 1. Explicitly assign `biscuits-store` (`founder` model) to the verified
--    Google-authenticated `super_admin` UUID. Preserves `maggi-store`,
--    `super_admin` role, `aal2` MFA, and historical records.
DO $$
DECLARE
  v_target_owner_id TEXT := 'b9484893-2835-40e1-a2a1-73ce91d102fd';
  v_owner_uuid UUID;
  v_profile RECORD;
BEGIN
  IF v_target_owner_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    RAISE EXCEPTION 'Invalid target Super Admin UUID: %', v_target_owner_id;
  END IF;

  v_owner_uuid := v_target_owner_id::UUID;

  SELECT id, role, is_suspended, campus_email
  INTO v_profile
  FROM public.profiles
  WHERE id = v_owner_uuid;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target profile % not found in public.profiles', v_owner_uuid;
  END IF;

  IF v_profile.campus_email LIKE '%@ak.local' THEN
    RAISE EXCEPTION 'Cannot assign store to @ak.local placeholder profile';
  END IF;

  IF v_profile.role IS DISTINCT FROM 'super_admin' THEN
    RAISE EXCEPTION 'Target profile % must have role super_admin', v_owner_uuid;
  END IF;

  IF v_profile.is_suspended IS DISTINCT FROM FALSE THEN
    RAISE EXCEPTION 'Target profile % is suspended', v_owner_uuid;
  END IF;

  UPDATE public.stores
  SET owner_id = v_owner_uuid,
      seller_model = 'founder',
      approval_status = 'approved',
      updated_at = NOW()
  WHERE id = 'biscuits-store';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Store biscuits-store not found';
  END IF;
END $$;

-- 2. Harden `rpc_get_my_pickup_code` (customer-only, non-suspended)
CREATE OR REPLACE FUNCTION public.rpc_get_my_pickup_code(p_seller_order_id UUID)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_suspended BOOLEAN;
  v_code TEXT;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT is_suspended INTO v_suspended
  FROM public.profiles
  WHERE id = v_user_id;

  IF NOT FOUND OR v_suspended IS DISTINCT FROM FALSE THEN
    RAISE EXCEPTION 'Active non-suspended account required';
  END IF;

  SELECT plain_code INTO v_code
  FROM public.pickup_code_secrets
  WHERE seller_order_id = p_seller_order_id
    AND customer_id = v_user_id;

  IF NOT FOUND OR v_code IS NULL THEN
    RAISE EXCEPTION 'Pickup code not found or unauthorized';
  END IF;

  RETURN v_code;
END;
$$;

-- 3. Harden `rpc_cancel_seller_order` (NULL-safe current store owner or customer, non-suspended)
CREATE OR REPLACE FUNCTION public.rpc_cancel_seller_order(p_seller_order_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_profile RECORD;
  v_so RECORD;
  v_store_owner UUID;
  v_res RECORD;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT role, is_suspended INTO v_profile
  FROM public.profiles
  WHERE id = v_user_id;

  IF NOT FOUND OR v_profile.is_suspended IS DISTINCT FROM FALSE THEN
    RAISE EXCEPTION 'Active non-suspended account required';
  END IF;

  SELECT * INTO v_so
  FROM public.seller_orders
  WHERE id = p_seller_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found';
  END IF;

  SELECT owner_id INTO v_store_owner
  FROM public.stores
  WHERE id = v_so.store_id;

  IF v_so.customer_id IS DISTINCT FROM v_user_id
     AND v_store_owner IS DISTINCT FROM v_user_id THEN
    RAISE EXCEPTION 'Unauthorized to cancel this order';
  END IF;

  IF v_store_owner = v_user_id
     AND v_so.customer_id IS DISTINCT FROM v_user_id
     AND v_profile.role = 'super_admin'
     AND NOT public.is_super_admin_user() THEN
    RAISE EXCEPTION 'Super Admin MFA (aal2) verification required';
  END IF;

  IF v_so.status <> 'reserved' THEN
    RAISE EXCEPTION 'Only active reserved orders can be cancelled';
  END IF;

  UPDATE public.seller_orders
  SET status = 'cancelled', cancelled_at = NOW()
  WHERE id = v_so.id;

  FOR v_res IN
    SELECT id, product_id, quantity
    FROM public.stock_reservations
    WHERE seller_order_id = v_so.id AND status = 'active'
    ORDER BY product_id ASC
    FOR UPDATE
  LOOP
    UPDATE public.products
    SET reserved_stock = GREATEST(0, reserved_stock - v_res.quantity),
        updated_at = NOW()
    WHERE id = v_res.product_id;

    UPDATE public.stock_reservations
    SET status = 'released', resolved_at = NOW()
    WHERE id = v_res.id;

    INSERT INTO public.inventory_movements (
      product_id, store_id, movement_type, quantity_delta, reference_type, reference_id, actor_id
    ) VALUES (
      v_res.product_id, v_so.store_id, 'release', v_res.quantity, 'seller_order_cancelled', v_so.id::TEXT, v_user_id
    );
  END LOOP;

  INSERT INTO public.notifications (user_id, seller_order_id, kind, title, body)
  VALUES (v_so.customer_id, v_so.id, 'order_cancelled', 'Order Cancelled', 'Reserved stock has been released.');
END;
$$;

-- 4. Harden `rpc_complete_seller_order`:
--    - Structured JSONB failure response on wrong PIN / lockout so attempt_count,
--      locked_until, and audit_logs persist instead of rolling back.
--    - Explicit rejection of NULL/invalid PIN format, missing verification row,
--      NULL code_hash, missing store/owner, former owners, suspended accounts,
--      and Super Admin without aal2 MFA.
--    - Deterministic locking order & duplicate payment prevention.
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
  v_profile RECORD;
  v_so RECORD;
  v_store_owner UUID;
  v_pv RECORD;
  v_res RECORD;
  v_prod RECORD;
  v_clean_pin TEXT;
  v_next_attempts INTEGER;
  v_next_lock TIMESTAMPTZ;
  v_consumed_reservations INTEGER := 0;
BEGIN
  IF v_seller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT role, is_suspended INTO v_profile
  FROM public.profiles
  WHERE id = v_seller_id;

  IF NOT FOUND OR v_profile.is_suspended IS DISTINCT FROM FALSE THEN
    RAISE EXCEPTION 'Account is suspended or missing';
  END IF;

  IF v_profile.role = 'super_admin' AND NOT public.is_super_admin_user() THEN
    RAISE EXCEPTION 'Super Admin MFA (aal2) verification required';
  END IF;

  IF p_payment_method IS NULL OR p_payment_method NOT IN ('cash', 'upi_pickup') THEN
    RAISE EXCEPTION 'Invalid payment method';
  END IF;

  v_clean_pin := btrim(COALESCE(p_pickup_code, ''));
  IF v_clean_pin !~ '^\d{4}$' THEN
    RAISE EXCEPTION 'Pickup PIN must be a 4-digit number';
  END IF;

  -- Lazy expiry check first to resolve expiry vs completion race atomically
  PERFORM public.rpc_expire_stale_reservations();

  SELECT * INTO v_so
  FROM public.seller_orders
  WHERE id = p_seller_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found';
  END IF;

  SELECT owner_id INTO v_store_owner
  FROM public.stores
  WHERE id = v_so.store_id;

  IF NOT FOUND OR v_store_owner IS NULL THEN
    RAISE EXCEPTION 'Store or store owner not found';
  END IF;

  -- Strictly enforce current store owner (former owners cannot complete)
  IF v_store_owner IS DISTINCT FROM v_seller_id THEN
    RAISE EXCEPTION 'Only the current store owner can complete this order';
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

  IF NOT FOUND OR v_pv.code_hash IS NULL THEN
    RAISE EXCEPTION 'Pickup verification record missing or invalid';
  END IF;

  IF v_pv.consumed_at IS NOT NULL THEN
    RAISE EXCEPTION 'Pickup code already consumed';
  END IF;

  IF v_pv.locked_until IS NOT NULL AND v_pv.locked_until > NOW() THEN
    RETURN jsonb_build_object(
      'ok', FALSE,
      'status', 'locked',
      'error', 'Too many incorrect attempts. Verification locked for 15 minutes.',
      'attempt_count', v_pv.attempt_count,
      'locked_until', v_pv.locked_until
    );
  END IF;

  IF v_pv.code_hash <> crypt(v_clean_pin, v_pv.code_hash) THEN
    v_next_attempts := v_pv.attempt_count + 1;
    v_next_lock := CASE WHEN v_next_attempts >= 5 THEN NOW() + INTERVAL '15 minutes' ELSE NULL END;

    UPDATE public.pickup_verifications
    SET attempt_count = v_next_attempts,
        locked_until = v_next_lock
    WHERE seller_order_id = v_so.id;

    INSERT INTO public.audit_logs (actor_id, action, target_table, target_id, metadata)
    VALUES (
      v_seller_id,
      'pickup_code_failed',
      'pickup_verifications',
      v_so.id::TEXT,
      jsonb_build_object('attempt', v_next_attempts, 'locked_until', v_next_lock)
    );

    RETURN jsonb_build_object(
      'ok', FALSE,
      'status', CASE WHEN v_next_lock IS NOT NULL THEN 'locked' ELSE 'invalid_pin' END,
      'error', CASE
        WHEN v_next_lock IS NOT NULL THEN 'Too many incorrect attempts. Verification locked for 15 minutes.'
        ELSE 'Incorrect 4-digit pickup code'
      END,
      'attempt_count', v_next_attempts,
      'locked_until', v_next_lock
    );
  END IF;

  IF EXISTS (SELECT 1 FROM public.payment_records WHERE seller_order_id = v_so.id) THEN
    RAISE EXCEPTION 'Payment already recorded for this order';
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
    ORDER BY product_id ASC
    FOR UPDATE
  LOOP
    SELECT physical_stock, reserved_stock INTO v_prod
    FROM public.products
    WHERE id = v_res.product_id
    FOR UPDATE;

    IF NOT FOUND OR v_prod.physical_stock < v_res.quantity OR v_prod.reserved_stock < v_res.quantity THEN
      RAISE EXCEPTION 'Stock constraint violation for product %', v_res.product_id;
    END IF;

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

    v_consumed_reservations := v_consumed_reservations + 1;
  END LOOP;

  IF v_consumed_reservations = 0 THEN
    RAISE EXCEPTION 'No active stock reservations found for order';
  END IF;

  INSERT INTO public.notifications (user_id, seller_order_id, kind, title, body)
  VALUES (v_so.customer_id, v_so.id, 'order_completed', 'Pickup Completed', 'Payment verified and pickup completed.');

  INSERT INTO public.audit_logs (actor_id, action, target_table, target_id, metadata)
  VALUES (v_seller_id, 'order_completed', 'seller_orders', v_so.id::TEXT, jsonb_build_object('amount_paise', v_so.subtotal_paise, 'method', p_payment_method));

  RETURN jsonb_build_object('ok', TRUE, 'status', 'completed', 'seller_order_id', v_so.id);
END;
$$;

-- 5. RLS hardening: only customer or CURRENT store owner (never former seller_id)
DROP POLICY IF EXISTS "seller_orders_select_participant" ON public.seller_orders;
CREATE POLICY "seller_orders_select_participant" ON public.seller_orders
  FOR SELECT TO authenticated USING (
    customer_id = auth.uid()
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
          OR EXISTS (SELECT 1 FROM public.stores s WHERE s.id = so.store_id AND s.owner_id = auth.uid())
        )
    )
  );

DROP POLICY IF EXISTS "reservations_select_participant" ON public.stock_reservations;
CREATE POLICY "reservations_select_participant" ON public.stock_reservations
  FOR SELECT TO authenticated USING (
    EXISTS (
      SELECT 1 FROM public.seller_orders so
      WHERE so.id = seller_order_id
        AND (
          so.customer_id = auth.uid()
          OR EXISTS (SELECT 1 FROM public.stores s WHERE s.id = so.store_id AND s.owner_id = auth.uid())
        )
    )
  );

DROP POLICY IF EXISTS "payment_records_select_participant" ON public.payment_records;
CREATE POLICY "payment_records_select_participant" ON public.payment_records
  FOR SELECT TO authenticated USING (
    EXISTS (
      SELECT 1 FROM public.seller_orders so
      WHERE so.id = seller_order_id
        AND (
          so.customer_id = auth.uid()
          OR EXISTS (SELECT 1 FROM public.stores s WHERE s.id = so.store_id AND s.owner_id = auth.uid())
        )
    )
  );

-- 6. Least-privilege RPC execution grants (authenticated only; never anon)
REVOKE ALL ON FUNCTION public.rpc_confirm_order(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_confirm_order(TEXT, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_get_my_pickup_code(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_get_my_pickup_code(UUID) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_complete_seller_order(UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_complete_seller_order(UUID, TEXT, TEXT, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_cancel_seller_order(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_cancel_seller_order(UUID) TO authenticated;

COMMIT;
