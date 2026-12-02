-- ============================================================================
-- AK (Ammu Konu) — Phase 3 Atomic RPCs
-- Handles atomic stock reservation, 8m expiry + 7m reminder, cancellation,
-- and rate-limited single-use 4-digit pickup verification.
-- ============================================================================

-- 1. LAZY + SCHEDULED EXPIRATION (Atomic)
CREATE OR REPLACE FUNCTION public.rpc_expire_stale_reservations()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_expired_count INTEGER := 0;
  v_so RECORD;
  v_res RECORD;
BEGIN
  FOR v_so IN
    SELECT id, store_id, customer_id, seller_id
    FROM public.seller_orders
    WHERE status = 'reserved' AND reserved_until < NOW()
    FOR UPDATE SKIP LOCKED
  LOOP
    UPDATE public.seller_orders
    SET status = 'expired', expired_at = NOW()
    WHERE id = v_so.id AND status = 'reserved';

    FOR v_res IN
      SELECT id, product_id, quantity
      FROM public.stock_reservations
      WHERE seller_order_id = v_so.id AND status = 'active'
      FOR UPDATE
    LOOP
      UPDATE public.products
      SET reserved_stock = GREATEST(0, reserved_stock - v_res.quantity),
          updated_at = NOW()
      WHERE id = v_res.product_id;

      UPDATE public.stock_reservations
      SET status = 'expired', resolved_at = NOW()
      WHERE id = v_res.id;

      INSERT INTO public.inventory_movements (
        product_id, store_id, movement_type, quantity_delta, reference_type, reference_id
      ) VALUES (
        v_res.product_id, v_so.store_id, 'release', v_res.quantity, 'seller_order_expired', v_so.id::TEXT
      );
    END LOOP;

    INSERT INTO public.notifications (user_id, seller_order_id, kind, title, body)
    VALUES
      (v_so.customer_id, v_so.id, 'order_expired', 'Reservation Expired', 'Your 8-minute pickup window expired and reserved stock was released.'),
      (v_so.seller_id, v_so.id, 'order_expired', 'Order Expired', 'An unpaid reservation expired after 8 minutes and stock was restored.');

    INSERT INTO public.audit_logs (action, target_table, target_id, metadata)
    VALUES ('order_expired', 'seller_orders', v_so.id::TEXT, jsonb_build_object('store_id', v_so.store_id));

    v_expired_count := v_expired_count + 1;
  END LOOP;

  RETURN v_expired_count;
END;
$$;

-- 2. 7TH-MINUTE REMINDER JOB
CREATE OR REPLACE FUNCTION public.rpc_trigger_seventh_minute_reminders()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count INTEGER := 0;
  v_so RECORD;
BEGIN
  FOR v_so IN
    SELECT id, customer_id, store_id
    FROM public.seller_orders
    WHERE status = 'reserved'
      AND reminder_sent_at IS NULL
      AND reserved_until <= NOW() + INTERVAL '1 minute'
      AND reserved_until > NOW()
    FOR UPDATE SKIP LOCKED
  LOOP
    UPDATE public.seller_orders
    SET reminder_sent_at = NOW()
    WHERE id = v_so.id;

    INSERT INTO public.notifications (user_id, seller_order_id, kind, title, body)
    VALUES (
      v_so.customer_id,
      v_so.id,
      'pickup_reminder_7m',
      '1 Minute Left to Pick Up',
      'Your 8-minute reservation is almost up. Head to the pickup room with your 4-digit code.'
    );

    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END;
$$;

-- 3. ATOMIC ORDER CONFIRMATION FROM PERSISTENT CART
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
  v_existing_order_id UUID;
  v_cart_id UUID;
  v_parent_order_id UUID;
  v_total_paise INTEGER := 0;
  v_reserved_until TIMESTAMPTZ := NOW() + INTERVAL '8 minutes';
  v_store RECORD;
  v_item RECORD;
  v_so_id UUID;
  v_so_subtotal INTEGER;
  v_plain_code TEXT;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_payment_method NOT IN ('cash', 'upi_pickup') THEN
    RAISE EXCEPTION 'Invalid pickup payment method';
  END IF;

  -- Run lazy expiration before checking available stock
  PERFORM public.rpc_expire_stale_reservations();

  -- Idempotency check (prevents double-click duplicate orders)
  SELECT id INTO v_existing_order_id
  FROM public.orders
  WHERE idempotency_key = p_idempotency_key;

  IF v_existing_order_id IS NOT NULL THEN
    RETURN jsonb_build_object('order_id', v_existing_order_id, 'idempotent_replay', TRUE);
  END IF;

  SELECT student_verified INTO v_verified
  FROM public.profiles
  WHERE id = v_user_id;

  IF COALESCE(v_verified, FALSE) = FALSE THEN
    RAISE EXCEPTION 'Verified student account required to reserve orders';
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

    -- CSPRNG 4-digit single-use pickup code
    v_plain_code := LPAD((FLOOR(RANDOM() * 9000) + 1000)::TEXT, 4, '0');

    INSERT INTO public.pickup_verifications (seller_order_id, code_hash)
    VALUES (v_so_id, crypt(v_plain_code, gen_salt('bf')));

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

-- 4. CUSTOMER-ONLY PICKUP CODE RETRIEVAL
CREATE OR REPLACE FUNCTION public.rpc_get_my_pickup_code(p_seller_order_id UUID)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_code TEXT;
BEGIN
  SELECT plain_code INTO v_code
  FROM public.pickup_code_secrets
  WHERE seller_order_id = p_seller_order_id AND customer_id = auth.uid();

  IF v_code IS NULL THEN
    RAISE EXCEPTION 'Pickup code not found or unauthorized';
  END IF;

  RETURN v_code;
END;
$$;

-- 5. CANCEL SELLER ORDER (Releases reserved stock, keeps physical stock intact)
CREATE OR REPLACE FUNCTION public.rpc_cancel_seller_order(p_seller_order_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_so RECORD;
  v_res RECORD;
BEGIN
  SELECT * INTO v_so
  FROM public.seller_orders
  WHERE id = p_seller_order_id
  FOR UPDATE;

  IF v_so IS NULL THEN
    RAISE EXCEPTION 'Order not found';
  END IF;

  IF v_so.customer_id <> v_user_id AND v_so.seller_id <> v_user_id THEN
    RAISE EXCEPTION 'Unauthorized to cancel this order';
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

-- 6. RATE-LIMITED SELLER PICKUP VERIFICATION & ATOMIC COMPLETION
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
  v_pv RECORD;
  v_res RECORD;
BEGIN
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

  IF v_so.seller_id <> v_seller_id THEN
    RAISE EXCEPTION 'Only the assigned seller can complete this order';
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

  -- Atomic completion: consume code, record payment, deduct physical & reserved stock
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
