-- ============================================================================
-- AK (AFTER9) — Phase 12 Consolidated Forward Migration
-- (FOR MANUAL REVIEW & APPROVAL — DO NOT AUTO-RUN)
--
-- 1. Fixes `permission denied for table cart_items` with least-privilege GRANTs
--    while preserving authenticated access to notifications, inventory,
--    accounting, and Super Admin audit logs under their existing RLS policies.
-- 2. Adds SECURITY DEFINER RPCs so Seller & Super Admin operations persist
--    directly in PostgreSQL (products, stock batches, damaged stock, expenses,
--    seller applications/approvals, dynamic stores/categories, suspension).
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. TABLE PRIVILEGES (Least-Privilege, Preserving RLS-Protected Features)
-- ----------------------------------------------------------------------------
REVOKE ALL ON TABLE
  public.profiles,
  public.carts,
  public.cart_items,
  public.orders,
  public.seller_orders,
  public.order_items,
  public.stock_reservations,
  public.pickup_verifications,
  public.pickup_code_secrets,
  public.payment_records,
  public.notifications,
  public.audit_logs,
  public.inventory_batches,
  public.inventory_movements,
  public.offline_sales,
  public.seller_expenses,
  public.financial_ledger,
  public.seller_applications,
  public.seller_activation_records
FROM PUBLIC, anon;

-- Customer cart: CRUD strictly scoped to own cart via RLS
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.carts, public.cart_items TO authenticated;

-- Notifications: read & mark read for own user_id via `notifications_own` RLS
GRANT SELECT, UPDATE ON TABLE public.notifications TO authenticated;

-- Read-only SELECT for authenticated users (filtered by each table's RLS; writes via RPCs)
GRANT SELECT ON TABLE
  public.profiles,
  public.stores,
  public.products,
  public.orders,
  public.seller_orders,
  public.order_items,
  public.stock_reservations,
  public.payment_records,
  public.inventory_batches,
  public.inventory_movements,
  public.offline_sales,
  public.seller_expenses,
  public.financial_ledger,
  public.seller_applications,
  public.seller_activation_records,
  public.categories,
  public.store_categories,
  public.audit_logs
TO authenticated;

-- Never allow direct table access to PIN tables
REVOKE ALL ON TABLE public.pickup_verifications, public.pickup_code_secrets FROM authenticated;

-- Scope carts & cart_items RLS policies explicitly TO authenticated
DROP POLICY IF EXISTS "carts_own" ON public.carts;
CREATE POLICY "carts_own" ON public.carts
  FOR ALL TO authenticated
  USING (customer_id = auth.uid())
  WITH CHECK (customer_id = auth.uid());

DROP POLICY IF EXISTS "cart_items_own" ON public.cart_items;
CREATE POLICY "cart_items_own" ON public.cart_items
  FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.carts c
      WHERE c.id = cart_id AND c.customer_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.carts c
      WHERE c.id = cart_id AND c.customer_id = auth.uid()
    )
  );

-- ----------------------------------------------------------------------------
-- 2. SELLER PRODUCT, INVENTORY & EXPENSE RPCs (Owner-Verified)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_seller_upsert_product(
  p_store_id TEXT,
  p_product_id TEXT DEFAULT NULL,
  p_name TEXT DEFAULT '',
  p_description TEXT DEFAULT '',
  p_category TEXT DEFAULT 'snacks',
  p_pack_info TEXT DEFAULT '',
  p_price_paise INTEGER DEFAULT 0,
  p_low_stock_threshold INTEGER DEFAULT 3,
  p_is_active BOOLEAN DEFAULT TRUE,
  p_image_src TEXT DEFAULT '/assets/bourbon-100g.jpg'
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id UUID := auth.uid();
  v_suspended BOOLEAN;
  v_store_owner UUID;
  v_prod_id TEXT;
BEGIN
  IF v_actor_id IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  SELECT is_suspended INTO v_suspended FROM public.profiles WHERE id = v_actor_id;
  IF NOT FOUND OR v_suspended IS DISTINCT FROM FALSE THEN RAISE EXCEPTION 'Suspended or missing account'; END IF;

  SELECT owner_id INTO v_store_owner FROM public.stores WHERE id = p_store_id;
  IF NOT FOUND OR v_store_owner IS DISTINCT FROM v_actor_id THEN
    RAISE EXCEPTION 'Unauthorized: only the current store owner can manage products';
  END IF;

  IF btrim(COALESCE(p_name, '')) = '' OR p_price_paise <= 0 THEN
    RAISE EXCEPTION 'Product name and positive price required';
  END IF;

  v_prod_id := COALESCE(NULLIF(btrim(p_product_id), ''), lower(regexp_replace(p_name, '[^a-zA-Z0-9]+', '-', 'g')) || '-' || substr(gen_random_uuid()::TEXT, 1, 6));

  INSERT INTO public.products (
    id, store_id, name, description, category, pack_info,
    price_paise, low_stock_threshold, is_active, image_src
  ) VALUES (
    v_prod_id, p_store_id, btrim(p_name), COALESCE(p_description, ''), COALESCE(p_category, 'snacks'),
    COALESCE(p_pack_info, ''), p_price_paise, GREATEST(0, p_low_stock_threshold), p_is_active,
    COALESCE(NULLIF(btrim(p_image_src), ''), '/assets/bourbon-100g.jpg')
  )
  ON CONFLICT (id) DO UPDATE SET
    name = EXCLUDED.name,
    description = EXCLUDED.description,
    category = EXCLUDED.category,
    pack_info = EXCLUDED.pack_info,
    price_paise = EXCLUDED.price_paise,
    low_stock_threshold = EXCLUDED.low_stock_threshold,
    is_active = EXCLUDED.is_active,
    image_src = EXCLUDED.image_src,
    updated_at = NOW()
  WHERE public.products.store_id = p_store_id;

  RETURN v_prod_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_seller_archive_product(
  p_store_id TEXT,
  p_product_id TEXT,
  p_archived BOOLEAN DEFAULT TRUE
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id UUID := auth.uid();
  v_store_owner UUID;
BEGIN
  IF v_actor_id IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  SELECT owner_id INTO v_store_owner FROM public.stores WHERE id = p_store_id;
  IF NOT FOUND OR v_store_owner IS DISTINCT FROM v_actor_id THEN
    RAISE EXCEPTION 'Unauthorized: only the current store owner can archive products';
  END IF;

  UPDATE public.products
  SET is_archived = p_archived,
      is_active = NOT p_archived,
      updated_at = NOW()
  WHERE id = p_product_id AND store_id = p_store_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_seller_add_stock_batch(
  p_store_id TEXT,
  p_product_id TEXT,
  p_batch_label TEXT,
  p_qty INTEGER,
  p_total_cost_paise INTEGER,
  p_purchase_date DATE DEFAULT CURRENT_DATE,
  p_expiry_date DATE DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id UUID := auth.uid();
  v_store_owner UUID;
  v_unit_cost INTEGER;
  v_batch_id UUID;
BEGIN
  IF v_actor_id IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF p_qty <= 0 OR p_total_cost_paise < 0 THEN RAISE EXCEPTION 'Invalid quantity or cost'; END IF;

  SELECT owner_id INTO v_store_owner FROM public.stores WHERE id = p_store_id;
  IF NOT FOUND OR v_store_owner IS DISTINCT FROM v_actor_id THEN
    RAISE EXCEPTION 'Unauthorized: only the current store owner can add stock';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.products WHERE id = p_product_id AND store_id = p_store_id) THEN
    RAISE EXCEPTION 'Product not found in your store';
  END IF;

  v_unit_cost := FLOOR(p_total_cost_paise::NUMERIC / p_qty)::INTEGER;

  INSERT INTO public.inventory_batches (
    product_id, store_id, batch_label, initial_qty, remaining_qty, unit_cost_paise, expiry_date
  ) VALUES (
    p_product_id, p_store_id, COALESCE(NULLIF(btrim(p_batch_label), ''), 'BATCH-' || to_char(NOW(), 'YYYYMMDD')),
    p_qty, p_qty, v_unit_cost, p_expiry_date
  ) RETURNING id INTO v_batch_id;

  UPDATE public.products
  SET physical_stock = physical_stock + p_qty, updated_at = NOW()
  WHERE id = p_product_id;

  INSERT INTO public.inventory_movements (
    product_id, store_id, movement_type, quantity_delta, reference_type, reference_id, actor_id
  ) VALUES (
    p_product_id, p_store_id, 'restock', p_qty, 'inventory_batch', v_batch_id::TEXT, v_actor_id
  );

  INSERT INTO public.financial_ledger (
    store_id, seller_id, entry_type, payment_method, amount_paise, direction, reference_type, reference_id
  ) VALUES (
    p_store_id, v_actor_id, 'purchase', 'cash', p_total_cost_paise, 'debit', 'inventory_batch', v_batch_id::TEXT
  );

  RETURN v_batch_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_seller_adjust_stock(
  p_store_id TEXT,
  p_product_id TEXT,
  p_movement_type TEXT,
  p_qty_delta INTEGER,
  p_notes TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id UUID := auth.uid();
  v_store_owner UUID;
  v_prod RECORD;
  v_next_physical INTEGER;
BEGIN
  IF v_actor_id IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF p_movement_type NOT IN ('damage', 'expired_writeoff', 'missing', 'adjustment', 'return') THEN
    RAISE EXCEPTION 'Invalid movement type';
  END IF;

  SELECT owner_id INTO v_store_owner FROM public.stores WHERE id = p_store_id;
  IF NOT FOUND OR v_store_owner IS DISTINCT FROM v_actor_id THEN
    RAISE EXCEPTION 'Unauthorized: only the current store owner can adjust stock';
  END IF;

  SELECT * INTO v_prod FROM public.products WHERE id = p_product_id AND store_id = p_store_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Product not found in store'; END IF;

  v_next_physical := v_prod.physical_stock + p_qty_delta;
  IF v_next_physical < v_prod.reserved_stock THEN
    RAISE EXCEPTION 'Cannot reduce physical stock below reserved stock';
  END IF;

  UPDATE public.products SET physical_stock = v_next_physical, updated_at = NOW() WHERE id = p_product_id;

  INSERT INTO public.inventory_movements (
    product_id, store_id, movement_type, quantity_delta, reference_type, reference_id, actor_id
  ) VALUES (
    p_product_id, p_store_id, p_movement_type, p_qty_delta, 'manual_adjustment', COALESCE(p_notes, p_movement_type), v_actor_id
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_seller_add_expense(
  p_store_id TEXT,
  p_title TEXT,
  p_category TEXT,
  p_amount_paise INTEGER,
  p_payment_method TEXT,
  p_expense_date DATE DEFAULT CURRENT_DATE,
  p_notes TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id UUID := auth.uid();
  v_store_owner UUID;
  v_exp_id UUID;
BEGIN
  IF v_actor_id IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF p_amount_paise <= 0 OR p_payment_method NOT IN ('cash', 'upi_pickup') THEN
    RAISE EXCEPTION 'Positive amount and valid payment method required';
  END IF;

  SELECT owner_id INTO v_store_owner FROM public.stores WHERE id = p_store_id;
  IF NOT FOUND OR v_store_owner IS DISTINCT FROM v_actor_id THEN
    RAISE EXCEPTION 'Unauthorized: only the current store owner can record expenses';
  END IF;

  INSERT INTO public.seller_expenses (
    store_id, seller_id, title, category, amount_paise, expense_date, notes
  ) VALUES (
    p_store_id, v_actor_id, btrim(p_title), COALESCE(p_category, 'operations'), p_amount_paise, p_expense_date, p_notes
  ) RETURNING id INTO v_exp_id;

  INSERT INTO public.financial_ledger (
    store_id, seller_id, entry_type, payment_method, amount_paise, direction, reference_type, reference_id, notes
  ) VALUES (
    p_store_id, v_actor_id, 'operating_expense', p_payment_method, p_amount_paise, 'debit', 'seller_expense', v_exp_id::TEXT, p_title
  );

  RETURN v_exp_id;
END;
$$;

-- ----------------------------------------------------------------------------
-- 3. DYNAMIC SELLER ONBOARDING & SUPER ADMIN GOVERNANCE RPCs
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_apply_for_seller(
  p_seller_type TEXT,
  p_store_name TEXT,
  p_pickup_room TEXT,
  p_description TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_suspended BOOLEAN;
  v_app_id UUID;
  v_rec_id UUID;
  v_is_exempt BOOLEAN;
  v_fee INTEGER;
BEGIN
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF p_seller_type NOT IN ('business_seller', 'casual_seller', 'founder') THEN
    RAISE EXCEPTION 'Invalid seller type';
  END IF;

  SELECT is_suspended INTO v_suspended FROM public.profiles WHERE id = v_user_id;
  IF NOT FOUND OR v_suspended IS DISTINCT FROM FALSE THEN
    RAISE EXCEPTION 'Suspended or missing account';
  END IF;

  v_is_exempt := (p_seller_type IN ('founder', 'casual_seller'));
  v_fee := CASE WHEN v_is_exempt THEN 0 ELSE 4900 END;

  INSERT INTO public.seller_applications (
    applicant_id, store_name, seller_model, pickup_room, description, status, agreed_pricing_terms
  ) VALUES (
    v_user_id, btrim(p_store_name),
    CASE WHEN p_seller_type = 'founder' THEN 'founder' ELSE 'business_seller' END,
    btrim(p_pickup_room), COALESCE(p_description, ''), 'pending_approval', TRUE
  ) RETURNING id INTO v_app_id;

  INSERT INTO public.seller_activation_records (
    applicant_id, seller_type, application_status, activation_fee_paise, is_exempt,
    exemption_reason, activation_status
  ) VALUES (
    v_user_id, p_seller_type, 'pending', v_fee, v_is_exempt,
    CASE WHEN p_seller_type = 'founder' THEN 'Founder account exempt from ₹49 activation fee' ELSE NULL END,
    'pending_approval'
  ) RETURNING id INTO v_rec_id;

  RETURN jsonb_build_object('application_id', v_app_id, 'activation_record_id', v_rec_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_submit_activation_payment(
  p_payment_method TEXT,
  p_transaction_ref TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_rec RECORD;
BEGIN
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF p_payment_method NOT IN ('cash', 'upi_pickup') THEN RAISE EXCEPTION 'Invalid payment method'; END IF;

  SELECT * INTO v_rec
  FROM public.seller_activation_records
  WHERE applicant_id = v_user_id
    AND activation_status IN ('pending_payment', 'pending_verification')
  ORDER BY created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No pending activation payment found';
  END IF;

  UPDATE public.seller_activation_records
  SET activation_status = 'pending_verification',
      payment_method = p_payment_method,
      transaction_reference = NULLIF(btrim(COALESCE(p_transaction_ref, '')), ''),
      paid_at = NOW()
  WHERE id = v_rec.id;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_admin_review_seller_application(
  p_application_id UUID,
  p_decision TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin_id UUID := auth.uid();
  v_app RECORD;
BEGIN
  IF NOT public.is_super_admin_user() THEN
    RAISE EXCEPTION 'Super Admin MFA (aal2) required';
  END IF;
  IF p_decision NOT IN ('approved', 'rejected') THEN RAISE EXCEPTION 'Invalid decision'; END IF;

  SELECT * INTO v_app FROM public.seller_applications WHERE id = p_application_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Application not found'; END IF;
  IF v_app.applicant_id = v_admin_id THEN RAISE EXCEPTION 'Self-approval prohibited'; END IF;

  UPDATE public.seller_applications
  SET status = CASE WHEN p_decision = 'approved' THEN 'approved' ELSE 'rejected' END,
      reviewed_by = v_admin_id, reviewed_at = NOW(), updated_at = NOW()
  WHERE id = p_application_id;

  UPDATE public.seller_activation_records
  SET application_status = p_decision,
      activation_status = CASE
        WHEN p_decision = 'rejected' THEN 'rejected'
        WHEN is_exempt THEN 'exempt'
        ELSE 'pending_payment'
      END
  WHERE applicant_id = v_app.applicant_id AND application_status = 'pending';

  INSERT INTO public.audit_logs (actor_id, action, target_table, target_id, metadata)
  VALUES (v_admin_id, 'seller_application_' || p_decision, 'seller_applications', p_application_id::TEXT, '{}'::JSONB);
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_admin_verify_activation_payment(
  p_activation_record_id UUID
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin_id UUID := auth.uid();
  v_rec RECORD;
  v_app RECORD;
  v_store_id TEXT;
BEGIN
  IF NOT public.is_super_admin_user() THEN
    RAISE EXCEPTION 'Super Admin MFA (aal2) required';
  END IF;

  SELECT * INTO v_rec FROM public.seller_activation_records WHERE id = p_activation_record_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Activation record not found'; END IF;

  IF v_rec.activation_status = 'activated' THEN
    SELECT id INTO v_store_id FROM public.stores WHERE owner_id = v_rec.applicant_id LIMIT 1;
    RETURN v_store_id;
  END IF;

  UPDATE public.seller_activation_records
  SET activation_status = 'activated', verified_at = NOW(), activated_at = NOW(), verifying_admin_id = v_admin_id
  WHERE id = p_activation_record_id;

  UPDATE public.profiles
  SET role = CASE WHEN role IN ('super_admin', 'founder') THEN role ELSE 'business_seller' END,
      updated_at = NOW()
  WHERE id = v_rec.applicant_id;

  -- Automatically create or activate the seller's store if they don't already own one
  SELECT id INTO v_store_id FROM public.stores WHERE owner_id = v_rec.applicant_id LIMIT 1;
  IF v_store_id IS NULL THEN
    SELECT * INTO v_app
    FROM public.seller_applications
    WHERE applicant_id = v_rec.applicant_id
    ORDER BY created_at DESC
    LIMIT 1;

    v_store_id := lower(regexp_replace(COALESCE(NULLIF(btrim(v_app.store_name), ''), 'seller-store'), '[^a-zA-Z0-9]+', '-', 'g'))
                  || '-' || substr(v_rec.applicant_id::TEXT, 1, 4);

    INSERT INTO public.stores (
      id, owner_id, name, pickup_room, seller_model, approval_status, is_open, description
    ) VALUES (
      v_store_id,
      v_rec.applicant_id,
      COALESCE(NULLIF(btrim(v_app.store_name), ''), 'Campus Store'),
      COALESCE(NULLIF(btrim(v_app.pickup_room), ''), 'Campus Safe Pickup'),
      CASE WHEN v_rec.seller_type = 'founder' THEN 'founder' ELSE 'business_seller' END,
      'approved',
      TRUE,
      COALESCE(v_app.description, '')
    )
    ON CONFLICT (id) DO UPDATE SET
      owner_id = EXCLUDED.owner_id,
      approval_status = 'approved',
      updated_at = NOW();

    INSERT INTO public.store_categories (store_id, category_id)
    SELECT v_store_id, c.id
    FROM public.categories c
    WHERE c.is_enabled = TRUE
    ON CONFLICT DO NOTHING;
  ELSE
    UPDATE public.stores SET approval_status = 'approved', updated_at = NOW() WHERE id = v_store_id;
  END IF;

  INSERT INTO public.platform_activation_ledger (
    activation_record_id, applicant_id, entry_kind, amount_paise, payment_method, verified_by
  ) VALUES (
    v_rec.id, v_rec.applicant_id, CASE WHEN v_rec.is_exempt THEN 'exemption' ELSE 'activation_receipt' END,
    v_rec.activation_fee_paise, CASE WHEN v_rec.is_exempt THEN 'exempt' ELSE COALESCE(v_rec.payment_method, 'upi_pickup') END,
    v_admin_id
  );

  INSERT INTO public.notifications (user_id, kind, title, body)
  VALUES (v_rec.applicant_id, 'order_completed', 'Seller Account Activated', 'Your store is live! Open your Seller Portal from Profile.');

  INSERT INTO public.audit_logs (actor_id, action, target_table, target_id, metadata)
  VALUES (v_admin_id, 'seller_activated', 'seller_activation_records', p_activation_record_id::TEXT, jsonb_build_object('store_id', v_store_id));

  RETURN v_store_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_admin_create_store(
  p_name TEXT,
  p_owner_id UUID,
  p_pickup_room TEXT,
  p_seller_model TEXT DEFAULT 'business_seller',
  p_category_ids TEXT[] DEFAULT ARRAY['biscuits']
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin_id UUID := auth.uid();
  v_store_id TEXT;
  v_cat TEXT;
BEGIN
  IF NOT public.is_super_admin_user() THEN
    RAISE EXCEPTION 'Super Admin MFA (aal2) required';
  END IF;
  IF p_seller_model NOT IN ('founder', 'business_seller') THEN RAISE EXCEPTION 'Invalid seller model'; END IF;

  v_store_id := lower(regexp_replace(btrim(p_name), '[^a-zA-Z0-9]+', '-', 'g')) || '-' || substr(gen_random_uuid()::TEXT, 1, 4);

  INSERT INTO public.stores (id, owner_id, name, pickup_room, seller_model, approval_status, is_open)
  VALUES (v_store_id, p_owner_id, btrim(p_name), btrim(p_pickup_room), p_seller_model, 'approved', TRUE);

  FOREACH v_cat IN ARRAY p_category_ids LOOP
    INSERT INTO public.store_categories (store_id, category_id)
    VALUES (v_store_id, v_cat) ON CONFLICT DO NOTHING;
  END LOOP;

  INSERT INTO public.audit_logs (actor_id, action, target_table, target_id, metadata)
  VALUES (v_admin_id, 'store_created', 'stores', v_store_id, jsonb_build_object('owner_id', p_owner_id));

  RETURN v_store_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_admin_assign_store_owner(
  p_store_id TEXT,
  p_owner_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin_id UUID := auth.uid();
BEGIN
  IF NOT public.is_super_admin_user() THEN
    RAISE EXCEPTION 'Super Admin MFA (aal2) required';
  END IF;

  UPDATE public.stores SET owner_id = p_owner_id, updated_at = NOW() WHERE id = p_store_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Store not found'; END IF;

  INSERT INTO public.audit_logs (actor_id, action, target_table, target_id, metadata)
  VALUES (v_admin_id, 'store_owner_assigned', 'stores', p_store_id, jsonb_build_object('owner_id', p_owner_id));
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_admin_set_user_suspension(
  p_user_id UUID,
  p_suspended BOOLEAN,
  p_reason TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin_id UUID := auth.uid();
  v_target_role TEXT;
BEGIN
  IF NOT public.is_super_admin_user() THEN
    RAISE EXCEPTION 'Super Admin MFA (aal2) required';
  END IF;
  IF p_user_id = v_admin_id THEN RAISE EXCEPTION 'Cannot suspend own account'; END IF;

  SELECT role INTO v_target_role FROM public.profiles WHERE id = p_user_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'User not found'; END IF;
  IF v_target_role = 'super_admin' THEN RAISE EXCEPTION 'Cannot suspend super_admin'; END IF;

  UPDATE public.profiles
  SET is_suspended = p_suspended,
      suspension_reason = CASE WHEN p_suspended THEN p_reason ELSE NULL END,
      updated_at = NOW()
  WHERE id = p_user_id;

  INSERT INTO public.audit_logs (actor_id, action, target_table, target_id, metadata)
  VALUES (v_admin_id, CASE WHEN p_suspended THEN 'user_suspended' ELSE 'user_reactivated' END, 'profiles', p_user_id::TEXT, '{}'::JSONB);
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_seller_update_store_settings(
  p_store_id TEXT,
  p_is_open BOOLEAN,
  p_vacation_mode BOOLEAN,
  p_operating_hours TEXT,
  p_pickup_room TEXT,
  p_reopening_date DATE DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id UUID := auth.uid();
  v_store_owner UUID;
BEGIN
  IF v_actor_id IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  SELECT owner_id INTO v_store_owner FROM public.stores WHERE id = p_store_id;
  IF NOT FOUND OR v_store_owner IS DISTINCT FROM v_actor_id THEN
    RAISE EXCEPTION 'Unauthorized: only the current store owner can update settings';
  END IF;

  UPDATE public.stores
  SET is_open = p_is_open,
      vacation_mode = p_vacation_mode,
      operating_hours = COALESCE(NULLIF(btrim(p_operating_hours), ''), operating_hours),
      pickup_room = COALESCE(NULLIF(btrim(p_pickup_room), ''), pickup_room),
      reopening_date = p_reopening_date,
      updated_at = NOW()
  WHERE id = p_store_id;
END;
$$;

-- ----------------------------------------------------------------------------
-- 3b. PRODUCT IMAGE STORAGE BUCKET & OWNER-SCOPED RLS
-- ----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'product-images',
  'product-images',
  TRUE,
  2097152,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE SET
  public = TRUE,
  file_size_limit = 2097152,
  allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp'];

DROP POLICY IF EXISTS "product_images_public_read" ON storage.objects;
CREATE POLICY "product_images_public_read" ON storage.objects
  FOR SELECT USING (bucket_id = 'product-images');

DROP POLICY IF EXISTS "product_images_store_owner_insert" ON storage.objects;
CREATE POLICY "product_images_store_owner_insert" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'product-images'
    AND EXISTS (
      SELECT 1 FROM public.stores s
      WHERE s.id = (storage.foldername(name))[1]
        AND s.owner_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "product_images_store_owner_update" ON storage.objects;
CREATE POLICY "product_images_store_owner_update" ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'product-images'
    AND EXISTS (
      SELECT 1 FROM public.stores s
      WHERE s.id = (storage.foldername(name))[1]
        AND s.owner_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "product_images_store_owner_delete" ON storage.objects;
CREATE POLICY "product_images_store_owner_delete" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'product-images'
    AND EXISTS (
      SELECT 1 FROM public.stores s
      WHERE s.id = (storage.foldername(name))[1]
        AND s.owner_id = auth.uid()
    )
  );

-- ----------------------------------------------------------------------------
-- 3c. SAFE IDEMPOTENT REPAIR FOR INCONSISTENT ACTIVATED SELLERS (e.g. Candy Store)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  v_row RECORD;
  v_store_id TEXT;
BEGIN
  FOR v_row IN
    SELECT sa.applicant_id, sa.store_name, sa.pickup_room, sa.seller_model, sa.description
    FROM public.seller_applications sa
    JOIN public.seller_activation_records sar ON sar.applicant_id = sa.applicant_id
    WHERE sar.activation_status IN ('activated', 'exempt')
      AND NOT EXISTS (SELECT 1 FROM public.stores s WHERE s.owner_id = sa.applicant_id)
  LOOP
    v_store_id := lower(regexp_replace(COALESCE(NULLIF(btrim(v_row.store_name), ''), 'seller-store'), '[^a-zA-Z0-9]+', '-', 'g'))
                  || '-' || substr(v_row.applicant_id::TEXT, 1, 4);

    INSERT INTO public.stores (
      id, owner_id, name, pickup_room, seller_model, approval_status, is_open, description
    ) VALUES (
      v_store_id,
      v_row.applicant_id,
      v_row.store_name,
      v_row.pickup_room,
      v_row.seller_model,
      'approved',
      TRUE,
      COALESCE(v_row.description, '')
    )
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.store_categories (store_id, category_id)
    SELECT v_store_id, c.id FROM public.categories c WHERE c.is_enabled = TRUE
    ON CONFLICT DO NOTHING;

    UPDATE public.profiles
    SET role = CASE WHEN role IN ('super_admin', 'founder') THEN role ELSE 'business_seller' END
    WHERE id = v_row.applicant_id;
  END LOOP;
END $$;

-- ----------------------------------------------------------------------------
-- 4. LEAST-PRIVILEGE RPC EXECUTION GRANTS
-- ----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.rpc_seller_upsert_product(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, INTEGER, BOOLEAN, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_seller_upsert_product(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, INTEGER, BOOLEAN, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_seller_archive_product(TEXT, TEXT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_seller_archive_product(TEXT, TEXT, BOOLEAN) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_seller_add_stock_batch(TEXT, TEXT, TEXT, INTEGER, INTEGER, DATE, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_seller_add_stock_batch(TEXT, TEXT, TEXT, INTEGER, INTEGER, DATE, DATE) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_seller_adjust_stock(TEXT, TEXT, TEXT, INTEGER, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_seller_adjust_stock(TEXT, TEXT, TEXT, INTEGER, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_seller_add_expense(TEXT, TEXT, TEXT, INTEGER, TEXT, DATE, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_seller_add_expense(TEXT, TEXT, TEXT, INTEGER, TEXT, DATE, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_seller_record_offline_sale(TEXT, TEXT, INTEGER, INTEGER, TEXT, BOOLEAN, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_seller_record_offline_sale(TEXT, TEXT, INTEGER, INTEGER, TEXT, BOOLEAN, TEXT, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_apply_for_seller(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_apply_for_seller(TEXT, TEXT, TEXT, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_submit_activation_payment(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_submit_activation_payment(TEXT, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_seller_update_store_settings(TEXT, BOOLEAN, BOOLEAN, TEXT, TEXT, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_seller_update_store_settings(TEXT, BOOLEAN, BOOLEAN, TEXT, TEXT, DATE) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_admin_review_seller_application(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_admin_review_seller_application(UUID, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_admin_verify_activation_payment(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_admin_verify_activation_payment(UUID) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_admin_create_store(TEXT, UUID, TEXT, TEXT, TEXT[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_admin_create_store(TEXT, UUID, TEXT, TEXT, TEXT[]) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_admin_assign_store_owner(TEXT, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_admin_assign_store_owner(TEXT, UUID) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_admin_set_user_suspension(UUID, BOOLEAN, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_admin_set_user_suspension(UUID, BOOLEAN, TEXT) TO authenticated;

COMMIT;
