-- ============================================================================
-- AK (AFTER9) — Phase 13 (FOR MANUAL REVIEW & APPROVAL — DO NOT AUTO-RUN)
-- Explicitly qualifies pgcrypto calls (`extensions.gen_random_bytes`,
-- `extensions.crypt`, `extensions.gen_salt`) in `rpc_confirm_order` and
-- `rpc_complete_seller_order`. Preserves all 0013/0014 security & logic.
-- ============================================================================

BEGIN;

-- 1. Fix `rpc_confirm_order` to qualify `extensions.gen_random_bytes`,
--    `extensions.crypt`, and `extensions.gen_salt`
CREATE OR REPLACE FUNCTION public.rpc_confirm_order(
  p_idempotency_key TEXT,
  p_payment_method TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_verified BOOLEAN;
  v_suspended BOOLEAN;
  v_existing_order_id UUID;
  v_cart_id UUID;
  v_parent_order_id UUID;
  v_total_paise INTEGER := 0;
  v_reserved_until TIMESTAMPTZ := NOW() + INTERVAL '8 minutes';
  v_store RECORD;
  v_item RECORD;
  v_so_id UUID;
  v_so_subtotal INTEGER;
  v_rand BYTEA;
  v_pin_num BIGINT;
  v_plain_code TEXT;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_payment_method IS NULL OR p_payment_method NOT IN ('cash', 'upi_pickup') THEN
    RAISE EXCEPTION 'Invalid pickup payment method';
  END IF;

  -- Run lazy expiration before checking available stock
  PERFORM public.rpc_expire_stale_reservations();

  -- Idempotency check scoped to customer (prevents double-click duplicate orders)
  SELECT id INTO v_existing_order_id
  FROM public.orders
  WHERE customer_id = v_user_id
    AND idempotency_key = p_idempotency_key;

  IF v_existing_order_id IS NOT NULL THEN
    RETURN jsonb_build_object('order_id', v_existing_order_id, 'idempotent_replay', TRUE);
  END IF;

  SELECT student_verified, is_suspended INTO v_verified, v_suspended
  FROM public.profiles
  WHERE id = v_user_id;

  IF COALESCE(v_verified, FALSE) = FALSE OR v_suspended IS DISTINCT FROM FALSE THEN
    RAISE EXCEPTION 'Active verified student account required to reserve orders';
  END IF;

  SELECT id INTO v_cart_id FROM public.carts WHERE customer_id = v_user_id;
  IF v_cart_id IS NULL THEN
    RAISE EXCEPTION 'Shopping bag is empty';
  END IF;

  -- Lock all target products in deterministic ID order to prevent deadlocks and overselling
  FOR v_item IN
    SELECT ci.product_id, ci.quantity, p.store_id, p.name, p.pack_info, p.price_paise,
           p.physical_stock, p.reserved_stock, p.is_active, s.is_open, s.vacation_mode, s.owner_id
    FROM public.cart_items ci
    JOIN public.products p ON p.id = ci.product_id
    JOIN public.stores s ON s.id = p.store_id
    WHERE ci.cart_id = v_cart_id
    ORDER BY ci.product_id ASC
    FOR UPDATE OF p
  LOOP
    IF v_item.quantity IS NULL OR v_item.quantity <= 0 THEN
      RAISE EXCEPTION 'Invalid quantity for %', v_item.name;
    END IF;

    IF NOT v_item.is_active OR NOT v_item.is_open OR v_item.vacation_mode THEN
      RAISE EXCEPTION 'Store or product % is currently unavailable', v_item.name;
    END IF;

    IF (v_item.physical_stock - v_item.reserved_stock) < v_item.quantity THEN
      RAISE EXCEPTION 'Insufficient stock for %', v_item.name;
    END IF;

    v_total_paise := v_total_paise + (v_item.price_paise * v_item.quantity);
  END LOOP;

  IF v_total_paise <= 0 THEN
    RAISE EXCEPTION 'Shopping bag is empty';
  END IF;

  INSERT INTO public.orders (idempotency_key, customer_id, total_paise, buyer_fee_paise)
  VALUES (p_idempotency_key, v_user_id, v_total_paise, 0)
  RETURNING id INTO v_parent_order_id;

  -- Create independent seller_orders per store
  FOR v_store IN
    SELECT DISTINCT p.store_id, s.owner_id, s.name AS store_name
    FROM public.cart_items ci
    JOIN public.products p ON p.id = ci.product_id
    JOIN public.stores s ON s.id = p.store_id
    WHERE ci.cart_id = v_cart_id
  LOOP
    SELECT SUM(p.price_paise * ci.quantity) INTO v_so_subtotal
    FROM public.cart_items ci
    JOIN public.products p ON p.id = ci.product_id
    WHERE ci.cart_id = v_cart_id AND p.store_id = v_store.store_id;

    INSERT INTO public.seller_orders (
      parent_order_id, store_id, seller_id, customer_id,
      status, subtotal_paise, buyer_fee_paise, payment_method, reserved_until
    ) VALUES (
      v_parent_order_id, v_store.store_id, v_store.owner_id, v_user_id,
      'reserved', v_so_subtotal, 0, p_payment_method, v_reserved_until
    ) RETURNING id INTO v_so_id;

    -- CSPRNG 4-digit single-use pickup code via extensions.gen_random_bytes
    v_rand := extensions.gen_random_bytes(4);
    v_pin_num := (
      (get_byte(v_rand, 0)::BIGINT << 24)
      | (get_byte(v_rand, 1)::BIGINT << 16)
      | (get_byte(v_rand, 2)::BIGINT << 8)
      | get_byte(v_rand, 3)::BIGINT
    ) % 9000 + 1000;
    v_plain_code := LPAD(v_pin_num::TEXT, 4, '0');

    INSERT INTO public.pickup_verifications (seller_order_id, code_hash)
    VALUES (v_so_id, extensions.crypt(v_plain_code, extensions.gen_salt('bf')));

    INSERT INTO public.pickup_code_secrets (seller_order_id, customer_id, plain_code)
    VALUES (v_so_id, v_user_id, v_plain_code);

    FOR v_item IN
      SELECT ci.product_id, ci.quantity, p.name, p.pack_info, p.price_paise
      FROM public.cart_items ci
      JOIN public.products p ON p.id = ci.product_id
      WHERE ci.cart_id = v_cart_id AND p.store_id = v_store.store_id
    LOOP
      UPDATE public.products
      SET reserved_stock = reserved_stock + v_item.quantity,
          updated_at = NOW()
      WHERE id = v_item.product_id;

      INSERT INTO public.order_items (
        seller_order_id, product_id, product_name_snapshot, pack_info_snapshot,
        quantity, unit_price_paise, line_total_paise
      ) VALUES (
        v_so_id, v_item.product_id, v_item.name, v_item.pack_info,
        v_item.quantity, v_item.price_paise, v_item.price_paise * v_item.quantity
      );

      INSERT INTO public.stock_reservations (
        seller_order_id, product_id, quantity, status, expires_at
      ) VALUES (
        v_so_id, v_item.product_id, v_item.quantity, 'active', v_reserved_until
      );

      INSERT INTO public.inventory_movements (
        product_id, store_id, movement_type, quantity_delta, reference_type, reference_id, actor_id
      ) VALUES (
        v_item.product_id, v_store.store_id, 'reserve', -v_item.quantity, 'seller_order', v_so_id::TEXT, v_user_id
      );
    END LOOP;

    INSERT INTO public.notifications (user_id, seller_order_id, kind, title, body)
    VALUES (
      v_user_id, v_so_id, 'order_reserved',
      'Stock Reserved for 8 Minutes',
      'Your items at ' || v_store.store_name || ' are held for 8 minutes.'
    );
  END LOOP;

  -- Clear cart after successful reservation
  DELETE FROM public.cart_items WHERE cart_id = v_cart_id;

  INSERT INTO public.audit_logs (actor_id, action, target_table, target_id, metadata)
  VALUES (v_user_id, 'order_confirmed', 'orders', v_parent_order_id::TEXT, jsonb_build_object('total_paise', v_total_paise));

  RETURN jsonb_build_object('order_id', v_parent_order_id, 'reserved_until', v_reserved_until);
END;
$$;

-- 2. Fix `rpc_complete_seller_order` to qualify `extensions.crypt`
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

  IF v_pv.code_hash <> extensions.crypt(v_clean_pin, v_pv.code_hash) THEN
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

REVOKE ALL ON FUNCTION public.rpc_confirm_order(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_confirm_order(TEXT, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_complete_seller_order(UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_complete_seller_order(UUID, TEXT, TEXT, TEXT) TO authenticated;

COMMIT;
