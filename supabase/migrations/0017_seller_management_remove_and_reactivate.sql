-- ============================================================================
-- AFTER9 — Phase 15: Super Admin Seller Management (Remove & Reactivate)
-- Incremental migration on top of 0016. Does NOT rewrite 0016.
-- Preserves all customer profiles, historical orders, products, inventory,
-- and financial_ledger records. Requires Super Admin aal2 MFA.
-- ============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.rpc_admin_remove_seller(
  p_store_id TEXT,
  p_reason TEXT DEFAULT 'Removed by Super Admin'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin_id UUID := auth.uid();
  v_store RECORD;
  v_owner RECORD;
  v_so RECORD;
  v_item RECORD;
  v_cancelled_orders INTEGER := 0;
  v_unpublished_products INTEGER := 0;
  v_clean_reason TEXT := COALESCE(NULLIF(btrim(COALESCE(p_reason, '')), ''), 'Removed by Super Admin');
BEGIN
  IF NOT public.is_super_admin_user() THEN
    RAISE EXCEPTION 'Super Admin MFA (aal2) required';
  END IF;

  SELECT * INTO v_store
  FROM public.stores
  WHERE id = p_store_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Store not found';
  END IF;

  SELECT * INTO v_owner
  FROM public.profiles
  WHERE id = v_store.owner_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Store owner profile not found';
  END IF;

  IF v_owner.role = 'super_admin' OR v_store.owner_id = v_admin_id THEN
    RAISE EXCEPTION 'Primary Super Admin cannot be removed via Seller Management';
  END IF;

  -- 1. Safely resolve existing pending ('reserved') orders for this store
  FOR v_so IN
    SELECT id, customer_id
    FROM public.seller_orders
    WHERE store_id = p_store_id
      AND status = 'reserved'
    FOR UPDATE
  LOOP
    FOR v_item IN
      SELECT product_id, quantity
      FROM public.order_items
      WHERE seller_order_id = v_so.id
    LOOP
      UPDATE public.products
      SET reserved_stock = GREATEST(0, reserved_stock - v_item.quantity),
          updated_at = NOW()
      WHERE id = v_item.product_id;

      INSERT INTO public.inventory_movements (
        product_id, store_id, movement_type, quantity_delta, reference_type, reference_id, actor_id, notes
      ) VALUES (
        v_item.product_id, p_store_id, 'release', v_item.quantity, 'seller_order', v_so.id::TEXT,
        v_admin_id, 'Order cancelled due to seller removal: ' || v_clean_reason
      );
    END LOOP;

    UPDATE public.stock_reservations
    SET status = 'released',
        resolved_at = NOW()
    WHERE seller_order_id = v_so.id
      AND status = 'active';

    UPDATE public.seller_orders
    SET status = 'cancelled',
        cancelled_at = NOW()
    WHERE id = v_so.id;

    INSERT INTO public.notifications (user_id, seller_order_id, kind, title, body)
    VALUES (
      v_so.customer_id, v_so.id, 'order_cancelled',
      'Order Cancelled',
      'Your pending order from ' || v_store.name || ' was cancelled because the store was deactivated.'
    );

    v_cancelled_orders := v_cancelled_orders + 1;
  END LOOP;

  -- 2. Deactivate store & unpublish all products (never delete products/history)
  UPDATE public.stores
  SET approval_status = 'revoked',
      is_open = FALSE,
      updated_at = NOW()
  WHERE id = p_store_id;

  UPDATE public.products
  SET is_active = FALSE,
      updated_at = NOW()
  WHERE store_id = p_store_id
    AND is_active = TRUE;
  GET DIAGNOSTICS v_unpublished_products = ROW_COUNT;

  -- 3. Convert seller back to normal student_buyer & revoke seller activation/application access
  UPDATE public.profiles
  SET role = 'student_buyer',
      updated_at = NOW()
  WHERE id = v_store.owner_id
    AND role <> 'super_admin';

  UPDATE public.seller_activation_records
  SET activation_status = 'rejected',
      is_exempt = FALSE,
      exemption_reason = v_clean_reason
  WHERE applicant_id = v_store.owner_id
    AND activation_status IN ('activated', 'exempt', 'pending_verification', 'pending_payment');

  UPDATE public.seller_applications
  SET status = 'suspended',
      reviewed_by = v_admin_id,
      reviewed_at = NOW(),
      updated_at = NOW()
  WHERE applicant_id = v_store.owner_id
    AND status IN ('approved', 'pending_approval');

  -- 4. Record audit log (notifications.kind constraint is order-lifecycle only)
  INSERT INTO public.audit_logs (actor_id, action, target_table, target_id, metadata)
  VALUES (
    v_admin_id, 'seller_removed', 'stores', p_store_id,
    jsonb_build_object(
      'owner_id', v_store.owner_id,
      'cancelled_orders', v_cancelled_orders,
      'unpublished_products', v_unpublished_products,
      'reason', v_clean_reason
    )
  );

  RETURN jsonb_build_object(
    'store_id', p_store_id,
    'owner_id', v_store.owner_id,
    'cancelled_orders', v_cancelled_orders,
    'unpublished_products', v_unpublished_products
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_admin_reactivate_seller(
  p_store_id TEXT,
  p_reason TEXT DEFAULT 'Reactivated by Super Admin'
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin_id UUID := auth.uid();
  v_store RECORD;
  v_owner RECORD;
  v_clean_reason TEXT := COALESCE(NULLIF(btrim(COALESCE(p_reason, '')), ''), 'Reactivated by Super Admin');
BEGIN
  IF NOT public.is_super_admin_user() THEN
    RAISE EXCEPTION 'Super Admin MFA (aal2) required';
  END IF;

  SELECT * INTO v_store
  FROM public.stores
  WHERE id = p_store_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Store not found';
  END IF;

  SELECT * INTO v_owner
  FROM public.profiles
  WHERE id = v_store.owner_id
  FOR UPDATE;

  IF NOT FOUND OR v_owner.is_suspended IS DISTINCT FROM FALSE THEN
    RAISE EXCEPTION 'Cannot reactivate a suspended or missing account';
  END IF;

  UPDATE public.stores
  SET approval_status = 'approved',
      is_open = TRUE,
      updated_at = NOW()
  WHERE id = p_store_id;

  UPDATE public.profiles
  SET role = CASE
        WHEN role = 'super_admin' THEN 'super_admin'
        WHEN v_store.seller_model = 'founder' THEN 'founder'
        ELSE 'business_seller'
      END,
      updated_at = NOW()
  WHERE id = v_store.owner_id;

  UPDATE public.seller_activation_records
  SET application_status = 'approved',
      is_exempt = TRUE,
      exemption_reason = v_clean_reason,
      activation_status = 'exempt',
      verifying_admin_id = v_admin_id,
      verified_at = NOW(),
      activated_at = NOW()
  WHERE id = (
    SELECT id FROM public.seller_activation_records
    WHERE applicant_id = v_store.owner_id
    ORDER BY created_at DESC
    LIMIT 1
  );

  IF NOT FOUND THEN
    INSERT INTO public.seller_activation_records (
      applicant_id, seller_type, application_status, activation_fee_paise,
      is_exempt, exemption_reason, activation_status, verifying_admin_id, verified_at, activated_at
    ) VALUES (
      v_store.owner_id, v_store.seller_model, 'approved', 0,
      TRUE, v_clean_reason, 'exempt', v_admin_id, NOW(), NOW()
    );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.seller_applications
    WHERE applicant_id = v_store.owner_id
      AND status IN ('pending_approval', 'approved')
  ) THEN
    UPDATE public.seller_applications
    SET status = 'approved',
        reviewed_by = v_admin_id,
        reviewed_at = NOW(),
        updated_at = NOW()
    WHERE id = (
      SELECT id FROM public.seller_applications
      WHERE applicant_id = v_store.owner_id
        AND status = 'suspended'
      ORDER BY created_at DESC
      LIMIT 1
    );
  END IF;

  INSERT INTO public.audit_logs (actor_id, action, target_table, target_id, metadata)
  VALUES (
    v_admin_id, 'seller_reactivated', 'stores', p_store_id,
    jsonb_build_object('owner_id', v_store.owner_id, 'reason', v_clean_reason)
  );

  RETURN TRUE;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_admin_remove_seller(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_admin_remove_seller(TEXT, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_admin_reactivate_seller(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_admin_reactivate_seller(TEXT, TEXT) TO authenticated;

COMMIT;
