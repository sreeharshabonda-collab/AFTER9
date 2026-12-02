-- ============================================================================
-- AK (AFTER9) — Phase 14 (CORRECTED — FOR MANUAL REVIEW, DO NOT AUTO-RUN)
-- Does NOT repeat already-executed `0013`, minimal `0014` (`carts`/`cart_items`),
-- or `0015` (`pgcrypto` `extensions.*`) migrations.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. PREVENT DIRECT TABLE BYPASS OF RPCs & GRANT LEAST-PRIVILEGE SELECT
-- ----------------------------------------------------------------------------
REVOKE INSERT, UPDATE, DELETE ON TABLE
  public.inventory_batches,
  public.offline_sales,
  public.seller_expenses,
  public.seller_applications,
  public.seller_activation_records
FROM PUBLIC, anon, authenticated;

GRANT SELECT, UPDATE ON TABLE public.notifications TO authenticated;
GRANT SELECT ON TABLE
  public.inventory_batches,
  public.inventory_movements,
  public.offline_sales,
  public.seller_expenses,
  public.financial_ledger,
  public.seller_applications,
  public.seller_activation_records,
  public.categories,
  public.store_categories,
  public.audit_logs,
  public.offline_receivables,
  public.receivable_repayments,
  public.marketplace_settings
TO authenticated;

-- Link activation records to the exact seller application & persist batch purchase_date
ALTER TABLE public.seller_activation_records
  ADD COLUMN IF NOT EXISTS application_id UUID REFERENCES public.seller_applications(id) ON DELETE SET NULL;

ALTER TABLE public.inventory_batches
  ADD COLUMN IF NOT EXISTS purchase_date DATE NOT NULL DEFAULT CURRENT_DATE;

-- Concurrency-safe uniqueness constraints
CREATE UNIQUE INDEX IF NOT EXISTS uq_one_active_seller_app_per_user
  ON public.seller_applications (applicant_id)
  WHERE status IN ('pending_approval', 'approved');

CREATE UNIQUE INDEX IF NOT EXISTS uq_one_store_per_owner
  ON public.stores (owner_id);

CREATE UNIQUE INDEX IF NOT EXISTS uq_one_activation_ledger_per_record
  ON public.platform_activation_ledger (activation_record_id);

-- ----------------------------------------------------------------------------
-- 2. SHARED AUTHORIZATION HELPER FOR SELLER RPCs
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_assert_active_store_owner(p_store_id TEXT)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id UUID := auth.uid();
  v_profile RECORD;
  v_store RECORD;
BEGIN
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT role, is_suspended INTO v_profile
  FROM public.profiles
  WHERE id = v_actor_id;

  IF NOT FOUND OR v_profile.is_suspended IS DISTINCT FROM FALSE THEN
    RAISE EXCEPTION 'Suspended or missing account';
  END IF;

  IF v_profile.role = 'super_admin' AND NOT public.is_super_admin_user() THEN
    RAISE EXCEPTION 'Super Admin MFA (aal2) verification required';
  END IF;

  SELECT id, owner_id, approval_status, seller_model INTO v_store
  FROM public.stores
  WHERE id = p_store_id;

  IF NOT FOUND OR v_store.owner_id IS DISTINCT FROM v_actor_id THEN
    RAISE EXCEPTION 'Unauthorized: only the current store owner can perform this action';
  END IF;

  IF v_store.approval_status IS DISTINCT FROM 'approved' THEN
    RAISE EXCEPTION 'Store is not approved';
  END IF;

  IF v_profile.role NOT IN ('super_admin', 'founder') AND v_store.seller_model IS DISTINCT FROM 'founder' THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.seller_activation_records sar
      WHERE sar.applicant_id = v_actor_id
        AND sar.activation_status IN ('activated', 'exempt')
    ) THEN
      RAISE EXCEPTION 'Seller activation (admin approval + ₹49 fee verification or exemption) is required';
    END IF;
  END IF;

  RETURN v_actor_id;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_assert_active_store_owner(TEXT) FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 3. SELLER PRODUCT, INVENTORY, EXPENSE & STORE SETTINGS RPCs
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
  v_actor_id UUID;
  v_prod_id TEXT;
BEGIN
  v_actor_id := public.fn_assert_active_store_owner(p_store_id);

  IF btrim(COALESCE(p_name, '')) = '' OR p_price_paise IS NULL OR p_price_paise <= 0 THEN
    RAISE EXCEPTION 'Product name and positive price required';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.store_categories sc
    JOIN public.categories c ON c.id = sc.category_id
    WHERE sc.store_id = p_store_id
      AND sc.category_id = p_category
      AND c.is_enabled = TRUE
  ) THEN
    RAISE EXCEPTION 'Category % is not enabled/assigned to this store', p_category;
  END IF;

  IF p_product_id IS NOT NULL AND btrim(p_product_id) <> '' THEN
    IF EXISTS (SELECT 1 FROM public.products WHERE id = btrim(p_product_id) AND store_id <> p_store_id) THEN
      RAISE EXCEPTION 'Unauthorized: product belongs to another store';
    END IF;
    v_prod_id := btrim(p_product_id);
  ELSE
    v_prod_id := lower(regexp_replace(p_name, '[^a-zA-Z0-9]+', '-', 'g')) || '-' || substr(gen_random_uuid()::TEXT, 1, 6);
  END IF;

  INSERT INTO public.products (
    id, store_id, name, description, category, pack_info,
    price_paise, low_stock_threshold, is_active, image_src
  ) VALUES (
    v_prod_id, p_store_id, btrim(p_name), COALESCE(p_description, ''), p_category,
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
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.fn_assert_active_store_owner(p_store_id);

  UPDATE public.products
  SET is_archived = p_archived,
      is_active = NOT p_archived,
      updated_at = NOW()
  WHERE id = p_product_id AND store_id = p_store_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Product not found in your store';
  END IF;

  RETURN TRUE;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_seller_add_stock_batch(
  p_store_id TEXT,
  p_product_id TEXT,
  p_batch_label TEXT,
  p_qty INTEGER,
  p_total_cost_paise INTEGER,
  p_purchase_date DATE DEFAULT CURRENT_DATE,
  p_expiry_date DATE DEFAULT NULL,
  p_payment_method TEXT DEFAULT 'cash',
  p_is_test_inventory BOOLEAN DEFAULT FALSE
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id UUID;
  v_unit_cost INTEGER;
  v_batch_id UUID;
BEGIN
  v_actor_id := public.fn_assert_active_store_owner(p_store_id);

  IF p_qty IS NULL OR p_qty <= 0 OR p_total_cost_paise IS NULL OR p_total_cost_paise < 0 THEN
    RAISE EXCEPTION 'Positive quantity and non-negative total cost required';
  END IF;

  IF p_payment_method NOT IN ('cash', 'upi_pickup', 'non_cash') THEN
    RAISE EXCEPTION 'Invalid payment method';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.products WHERE id = p_product_id AND store_id = p_store_id) THEN
    RAISE EXCEPTION 'Product not found in your store';
  END IF;

  v_unit_cost := ROUND(p_total_cost_paise::NUMERIC / p_qty)::INTEGER;

  INSERT INTO public.inventory_batches (
    product_id, store_id, batch_label, initial_qty, remaining_qty,
    unit_cost_paise, allocated_landed_cost_paise, purchase_date, is_test_inventory, expiry_date
  ) VALUES (
    p_product_id, p_store_id,
    COALESCE(NULLIF(btrim(p_batch_label), ''), 'BATCH-' || to_char(p_purchase_date, 'YYYYMMDD')),
    p_qty, p_qty, v_unit_cost, p_total_cost_paise, p_purchase_date,
    COALESCE(p_is_test_inventory, FALSE), p_expiry_date
  ) RETURNING id INTO v_batch_id;

  UPDATE public.products
  SET physical_stock = physical_stock + p_qty,
      is_test_inventory = COALESCE(p_is_test_inventory, FALSE),
      updated_at = NOW()
  WHERE id = p_product_id;

  INSERT INTO public.inventory_movements (
    product_id, store_id, movement_type, quantity_delta, reference_type, reference_id, actor_id
  ) VALUES (
    p_product_id, p_store_id, 'restock', p_qty, 'inventory_batch', v_batch_id::TEXT, v_actor_id
  );

  -- Record exact total cost paid in paise with actual purchase date
  INSERT INTO public.financial_ledger (
    store_id, seller_id, entry_type, payment_method, amount_paise, direction,
    reference_type, reference_id, occurred_at
  ) VALUES (
    p_store_id, v_actor_id, 'purchase', p_payment_method, p_total_cost_paise, 'debit',
    'inventory_batch', v_batch_id::TEXT,
    CASE WHEN p_purchase_date = CURRENT_DATE THEN NOW() ELSE p_purchase_date::TIMESTAMPTZ END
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
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id UUID;
  v_prod RECORD;
  v_next_physical INTEGER;
  v_to_consume INTEGER;
  v_batch RECORD;
  v_take INTEGER;
  v_loss_paise INTEGER := 0;
BEGIN
  v_actor_id := public.fn_assert_active_store_owner(p_store_id);

  IF p_movement_type NOT IN ('damage', 'expired_writeoff', 'missing', 'adjustment', 'return') THEN
    RAISE EXCEPTION 'Invalid movement type';
  END IF;
  IF p_qty_delta IS NULL OR p_qty_delta = 0 THEN
    RAISE EXCEPTION 'Non-zero quantity delta required';
  END IF;

  SELECT * INTO v_prod
  FROM public.products
  WHERE id = p_product_id AND store_id = p_store_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Product not found in store'; END IF;

  v_next_physical := v_prod.physical_stock + p_qty_delta;
  IF v_next_physical < v_prod.reserved_stock THEN
    RAISE EXCEPTION 'Cannot reduce physical stock below reserved stock';
  END IF;

  UPDATE public.products SET physical_stock = v_next_physical, updated_at = NOW() WHERE id = p_product_id;

  -- Synchronize inventory_batches and record inventory_loss on negative write-offs
  IF p_qty_delta < 0 THEN
    v_to_consume := ABS(p_qty_delta);
    FOR v_batch IN
      SELECT id, remaining_qty, unit_cost_paise
      FROM public.inventory_batches
      WHERE product_id = p_product_id AND remaining_qty > 0
      ORDER BY expiry_date ASC NULLS LAST, created_at ASC
      FOR UPDATE
    LOOP
      EXIT WHEN v_to_consume <= 0;
      v_take := LEAST(v_batch.remaining_qty, v_to_consume);
      UPDATE public.inventory_batches SET remaining_qty = remaining_qty - v_take WHERE id = v_batch.id;
      v_loss_paise := v_loss_paise + (v_take * v_batch.unit_cost_paise);
      v_to_consume := v_to_consume - v_take;
    END LOOP;

    IF p_movement_type IN ('damage', 'expired_writeoff', 'missing') AND v_loss_paise > 0 THEN
      INSERT INTO public.financial_ledger (
        store_id, seller_id, entry_type, payment_method, amount_paise, direction,
        reference_type, reference_id, notes
      ) VALUES (
        p_store_id, v_actor_id, 'inventory_loss', 'non_cash', v_loss_paise, 'debit',
        p_movement_type, p_product_id, p_notes
      );
    END IF;
  END IF;

  INSERT INTO public.inventory_movements (
    product_id, store_id, movement_type, quantity_delta, reference_type, reference_id, actor_id
  ) VALUES (
    p_product_id, p_store_id, p_movement_type, p_qty_delta, 'manual_adjustment', COALESCE(p_notes, p_movement_type), v_actor_id
  );

  RETURN TRUE;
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
  v_actor_id UUID;
  v_exp_id UUID;
BEGIN
  v_actor_id := public.fn_assert_active_store_owner(p_store_id);

  IF btrim(COALESCE(p_title, '')) = '' OR p_amount_paise IS NULL OR p_amount_paise <= 0 THEN
    RAISE EXCEPTION 'Title and positive amount required';
  END IF;
  IF p_payment_method NOT IN ('cash', 'upi_pickup') THEN
    RAISE EXCEPTION 'Invalid payment method';
  END IF;

  INSERT INTO public.seller_expenses (
    store_id, seller_id, title, category, amount_paise, expense_date, notes
  ) VALUES (
    p_store_id, v_actor_id, btrim(p_title), COALESCE(p_category, 'operations'), p_amount_paise, p_expense_date, p_notes
  ) RETURNING id INTO v_exp_id;

  INSERT INTO public.financial_ledger (
    store_id, seller_id, entry_type, payment_method, amount_paise, direction,
    reference_type, reference_id, notes, occurred_at
  ) VALUES (
    p_store_id, v_actor_id, 'operating_expense', p_payment_method, p_amount_paise, 'debit',
    'seller_expense', v_exp_id::TEXT, p_title, p_expense_date::TIMESTAMPTZ
  );

  RETURN v_exp_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_seller_record_offline_sale(
  p_store_id TEXT,
  p_product_id TEXT,
  p_quantity INTEGER,
  p_unit_price_paise INTEGER,
  p_payment_method TEXT,
  p_is_paid BOOLEAN DEFAULT TRUE,
  p_customer_label TEXT DEFAULT NULL,
  p_notes TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_seller_id UUID;
  v_prod RECORD;
  v_sale_id UUID;
  v_total_paise INTEGER;
  v_to_consume INTEGER;
  v_batch RECORD;
  v_take INTEGER;
  v_cogs_paise INTEGER := 0;
BEGIN
  v_seller_id := public.fn_assert_active_store_owner(p_store_id);

  IF p_quantity IS NULL OR p_quantity <= 0 OR p_unit_price_paise IS NULL OR p_unit_price_paise <= 0 THEN
    RAISE EXCEPTION 'Quantity and unit price must be positive';
  END IF;
  IF p_payment_method NOT IN ('cash', 'upi_pickup') THEN
    RAISE EXCEPTION 'Invalid payment method';
  END IF;

  SELECT * INTO v_prod FROM public.products WHERE id = p_product_id AND store_id = p_store_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Product not found in your store'; END IF;

  IF (v_prod.physical_stock - v_prod.reserved_stock) < p_quantity THEN
    RAISE EXCEPTION 'Insufficient available stock (cannot sell stock reserved for online orders)';
  END IF;

  v_total_paise := p_quantity * p_unit_price_paise;

  UPDATE public.products SET physical_stock = physical_stock - p_quantity, updated_at = NOW() WHERE id = p_product_id;

  v_to_consume := p_quantity;
  FOR v_batch IN
    SELECT id, remaining_qty, unit_cost_paise
    FROM public.inventory_batches
    WHERE product_id = p_product_id AND remaining_qty > 0
    ORDER BY expiry_date ASC NULLS LAST, created_at ASC
    FOR UPDATE
  LOOP
    EXIT WHEN v_to_consume <= 0;
    v_take := LEAST(v_batch.remaining_qty, v_to_consume);
    UPDATE public.inventory_batches SET remaining_qty = remaining_qty - v_take WHERE id = v_batch.id;
    v_cogs_paise := v_cogs_paise + (v_take * v_batch.unit_cost_paise);
    v_to_consume := v_to_consume - v_take;
  END LOOP;

  INSERT INTO public.offline_sales (
    store_id, seller_id, product_id, product_name_snapshot, quantity,
    unit_price_paise, total_paise, payment_method, is_paid, customer_label, notes
  ) VALUES (
    p_store_id, v_seller_id, p_product_id, v_prod.name, p_quantity,
    p_unit_price_paise, v_total_paise, p_payment_method, p_is_paid, p_customer_label, p_notes
  ) RETURNING id INTO v_sale_id;

  INSERT INTO public.inventory_movements (
    product_id, store_id, movement_type, quantity_delta, reference_type, reference_id, actor_id
  ) VALUES (
    p_product_id, p_store_id, 'offline_sale', -p_quantity, 'offline_sale', v_sale_id::TEXT, v_seller_id
  );

  INSERT INTO public.financial_ledger (
    store_id, seller_id, entry_type, payment_method, amount_paise, direction, reference_type, reference_id
  ) VALUES (
    p_store_id, v_seller_id, 'offline_sale', p_payment_method, v_total_paise, 'credit', 'offline_sale', v_sale_id::TEXT
  );

  IF p_is_paid THEN
    INSERT INTO public.financial_ledger (
      store_id, seller_id, entry_type, payment_method, amount_paise, direction, reference_type, reference_id
    ) VALUES (
      p_store_id, v_seller_id,
      CASE WHEN p_payment_method = 'cash' THEN 'cash_receipt' ELSE 'upi_receipt' END,
      p_payment_method, v_total_paise, 'credit', 'offline_sale', v_sale_id::TEXT
    );
  END IF;

  IF v_cogs_paise > 0 THEN
    INSERT INTO public.financial_ledger (
      store_id, seller_id, entry_type, payment_method, amount_paise, direction, reference_type, reference_id
    ) VALUES (
      p_store_id, v_seller_id, 'cogs', 'non_cash', v_cogs_paise, 'debit', 'offline_sale', v_sale_id::TEXT
    );
  END IF;

  RETURN v_sale_id;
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
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.fn_assert_active_store_owner(p_store_id);

  UPDATE public.stores
  SET is_open = p_is_open,
      vacation_mode = p_vacation_mode,
      operating_hours = COALESCE(NULLIF(btrim(p_operating_hours), ''), operating_hours),
      pickup_room = COALESCE(NULLIF(btrim(p_pickup_room), ''), pickup_room),
      reopening_date = p_reopening_date,
      updated_at = NOW()
  WHERE id = p_store_id;

  RETURN TRUE;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_seller_record_capital_or_withdrawal(
  p_store_id TEXT,
  p_kind TEXT,
  p_payment_method TEXT,
  p_amount_paise INTEGER,
  p_direction TEXT DEFAULT 'credit',
  p_notes TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id UUID := public.fn_assert_active_store_owner(p_store_id);
  v_direction TEXT;
  v_ledger_id UUID;
BEGIN
  IF p_kind NOT IN ('capital_contribution', 'owner_withdrawal', 'balance_adjustment') THEN
    RAISE EXCEPTION 'Invalid ledger entry kind';
  END IF;
  IF p_payment_method NOT IN ('cash', 'upi_pickup') THEN
    RAISE EXCEPTION 'Invalid payment method';
  END IF;
  IF p_amount_paise IS NULL OR p_amount_paise <= 0 THEN
    RAISE EXCEPTION 'Amount must be positive';
  END IF;

  v_direction := CASE
    WHEN p_kind = 'capital_contribution' THEN 'credit'
    WHEN p_kind = 'owner_withdrawal' THEN 'debit'
    WHEN p_direction IN ('credit', 'debit') THEN p_direction
    ELSE 'credit'
  END;

  INSERT INTO public.financial_ledger (
    store_id, seller_id, entry_type, payment_method, amount_paise, direction,
    reference_type, reference_id, notes, occurred_at
  ) VALUES (
    p_store_id, v_actor_id, p_kind, p_payment_method, p_amount_paise, v_direction,
    'owner_capital', gen_random_uuid()::TEXT, NULLIF(btrim(COALESCE(p_notes, '')), ''), NOW()
  ) RETURNING id INTO v_ledger_id;

  RETURN v_ledger_id;
END;
$$;

-- ----------------------------------------------------------------------------
-- 4. DYNAMIC SELLER ONBOARDING & SUPER ADMIN RPCs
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
  -- Retail seller onboarding only; one-time resale is free and does not create a retail store
  IF p_seller_type IS DISTINCT FROM 'business_seller' THEN
    RAISE EXCEPTION 'Only retail seller applications can use this workflow';
  END IF;
  IF btrim(COALESCE(p_store_name, '')) = '' OR btrim(COALESCE(p_pickup_room, '')) = '' THEN
    RAISE EXCEPTION 'Store name and pickup room are required';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('apply_seller'), hashtext(v_user_id::TEXT));

  SELECT is_suspended INTO v_suspended FROM public.profiles WHERE id = v_user_id;
  IF NOT FOUND OR v_suspended IS DISTINCT FROM FALSE THEN
    RAISE EXCEPTION 'Suspended or missing account';
  END IF;

  IF EXISTS (SELECT 1 FROM public.stores WHERE owner_id = v_user_id) THEN
    RAISE EXCEPTION 'Account already owns a retail store';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.seller_applications
    WHERE applicant_id = v_user_id AND status IN ('pending_approval', 'approved')
  ) THEN
    RAISE EXCEPTION 'An active or approved seller application already exists';
  END IF;

  v_is_exempt := FALSE;
  v_fee := 4900;

  INSERT INTO public.seller_applications (
    applicant_id, store_name, seller_model, pickup_room, description, status, agreed_pricing_terms
  ) VALUES (
    v_user_id, btrim(p_store_name), 'business_seller',
    btrim(p_pickup_room), COALESCE(p_description, ''), 'pending_approval', TRUE
  ) RETURNING id INTO v_app_id;

  INSERT INTO public.seller_activation_records (
    applicant_id, application_id, seller_type, application_status,
    activation_fee_paise, is_exempt, activation_status
  ) VALUES (
    v_user_id, v_app_id, p_seller_type, 'pending', v_fee, v_is_exempt, 'pending_approval'
  ) RETURNING id INTO v_rec_id;

  RETURN jsonb_build_object('application_id', v_app_id, 'activation_record_id', v_rec_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_submit_activation_payment(
  p_payment_method TEXT,
  p_transaction_ref TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_suspended BOOLEAN;
  v_rec RECORD;
BEGIN
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF p_payment_method NOT IN ('cash', 'upi_pickup') THEN RAISE EXCEPTION 'Invalid payment method'; END IF;

  SELECT is_suspended INTO v_suspended FROM public.profiles WHERE id = v_user_id;
  IF NOT FOUND OR v_suspended IS DISTINCT FROM FALSE THEN
    RAISE EXCEPTION 'Suspended or missing account';
  END IF;

  SELECT * INTO v_rec
  FROM public.seller_activation_records
  WHERE applicant_id = v_user_id
    AND application_status = 'approved'
    AND activation_status IN ('pending_payment', 'pending_verification')
  ORDER BY created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No approved pending activation payment found';
  END IF;

  UPDATE public.seller_activation_records
  SET activation_status = 'pending_verification',
      payment_method = p_payment_method,
      transaction_reference = NULLIF(btrim(COALESCE(p_transaction_ref, '')), ''),
      paid_at = NOW()
  WHERE id = v_rec.id;

  RETURN v_rec.id;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_admin_review_seller_application(
  p_application_id UUID,
  p_decision TEXT
)
RETURNS BOOLEAN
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
  IF v_app.status IS DISTINCT FROM 'pending_approval' THEN
    RAISE EXCEPTION 'Application has already been reviewed';
  END IF;

  UPDATE public.seller_applications
  SET status = p_decision, reviewed_by = v_admin_id, reviewed_at = NOW(), updated_at = NOW()
  WHERE id = p_application_id;

  UPDATE public.seller_activation_records
  SET application_status = p_decision,
      activation_status = CASE
        WHEN p_decision = 'rejected' THEN 'rejected'
        WHEN is_exempt THEN 'exempt'
        ELSE 'pending_payment'
      END
  WHERE application_id = p_application_id
     OR (application_id IS NULL AND applicant_id = v_app.applicant_id AND application_status = 'pending');

  INSERT INTO public.audit_logs (actor_id, action, target_table, target_id, metadata)
  VALUES (v_admin_id, 'seller_application_' || p_decision, 'seller_applications', p_application_id::TEXT, '{}'::JSONB);

  RETURN TRUE;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_admin_verify_activation_payment(
  p_activation_record_id UUID,
  p_category_ids TEXT[]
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
  v_applicant RECORD;
  v_store_id TEXT;
  v_cat TEXT;
  v_assigned_count INTEGER := 0;
BEGIN
  IF NOT public.is_super_admin_user() THEN
    RAISE EXCEPTION 'Super Admin MFA (aal2) required';
  END IF;

  IF p_category_ids IS NULL OR COALESCE(array_length(p_category_ids, 1), 0) = 0 THEN
    RAISE EXCEPTION 'At least one enabled category must be assigned';
  END IF;

  SELECT * INTO v_rec FROM public.seller_activation_records WHERE id = p_activation_record_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Activation record not found'; END IF;

  PERFORM pg_advisory_xact_lock(hashtext('activate_seller'), hashtext(v_rec.applicant_id::TEXT));

  IF v_rec.seller_type NOT IN ('business_seller', 'founder') THEN
    RAISE EXCEPTION 'Casual/one-time sellers cannot be activated as retail stores';
  END IF;
  IF v_rec.application_status IS DISTINCT FROM 'approved' THEN
    RAISE EXCEPTION 'Associated seller application is not approved';
  END IF;
  IF v_rec.activation_status NOT IN ('pending_verification', 'exempt') THEN
    RAISE EXCEPTION 'Activation record is not awaiting verification (status: %)', v_rec.activation_status;
  END IF;

  SELECT is_suspended INTO v_applicant FROM public.profiles WHERE id = v_rec.applicant_id FOR UPDATE;
  IF NOT FOUND OR v_applicant.is_suspended IS DISTINCT FROM FALSE THEN
    RAISE EXCEPTION 'Applicant account is suspended or missing';
  END IF;

  IF EXISTS (SELECT 1 FROM public.platform_activation_ledger WHERE activation_record_id = v_rec.id) THEN
    RAISE EXCEPTION 'Activation ledger entry already recorded';
  END IF;

  SELECT * INTO v_app
  FROM public.seller_applications
  WHERE (v_rec.application_id IS NOT NULL AND id = v_rec.application_id)
     OR (v_rec.application_id IS NULL AND applicant_id = v_rec.applicant_id AND status = 'approved')
  ORDER BY created_at DESC
  LIMIT 1;

  IF NOT FOUND OR v_app.applicant_id IS DISTINCT FROM v_rec.applicant_id OR v_app.status IS DISTINCT FROM 'approved' THEN
    RAISE EXCEPTION 'Valid approved seller application not found for applicant';
  END IF;

  UPDATE public.seller_activation_records
  SET activation_status = 'activated',
      application_id = COALESCE(application_id, v_app.id),
      verified_at = NOW(),
      activated_at = NOW(),
      verifying_admin_id = v_admin_id
  WHERE id = p_activation_record_id;

  UPDATE public.profiles
  SET role = CASE WHEN role IN ('super_admin', 'founder') THEN role ELSE 'business_seller' END,
      updated_at = NOW()
  WHERE id = v_rec.applicant_id;

  SELECT id INTO v_store_id FROM public.stores WHERE owner_id = v_rec.applicant_id LIMIT 1;
  IF v_store_id IS NULL THEN
    v_store_id := lower(regexp_replace(COALESCE(NULLIF(btrim(v_app.store_name), ''), 'seller-store'), '[^a-zA-Z0-9]+', '-', 'g'))
                  || '-' || substr(gen_random_uuid()::TEXT, 1, 6);

    INSERT INTO public.stores (
      id, owner_id, name, pickup_room, seller_model, approval_status, is_open, description
    ) VALUES (
      v_store_id,
      v_rec.applicant_id,
      btrim(v_app.store_name),
      btrim(v_app.pickup_room),
      CASE WHEN v_rec.seller_type = 'founder' THEN 'founder' ELSE 'business_seller' END,
      'approved',
      TRUE,
      COALESCE(v_app.description, '')
    );

    FOREACH v_cat IN ARRAY p_category_ids LOOP
      INSERT INTO public.store_categories (store_id, category_id)
      SELECT v_store_id, c.id FROM public.categories c WHERE c.id = v_cat AND c.is_enabled = TRUE
      ON CONFLICT DO NOTHING;
      IF FOUND THEN v_assigned_count := v_assigned_count + 1; END IF;
    END LOOP;

    IF v_assigned_count = 0 THEN
      RAISE EXCEPTION 'No valid enabled categories provided for store';
    END IF;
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
  p_category_ids TEXT[] DEFAULT NULL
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
  v_assigned_count INTEGER := 0;
BEGIN
  IF NOT public.is_super_admin_user() THEN
    RAISE EXCEPTION 'Super Admin MFA (aal2) required';
  END IF;
  IF p_seller_model NOT IN ('founder', 'business_seller') THEN RAISE EXCEPTION 'Invalid seller model'; END IF;
  IF p_category_ids IS NULL OR COALESCE(array_length(p_category_ids, 1), 0) = 0 THEN
    RAISE EXCEPTION 'At least one enabled category must be assigned';
  END IF;
  IF EXISTS (SELECT 1 FROM public.stores WHERE owner_id = p_owner_id) THEN
    RAISE EXCEPTION 'Owner already has an assigned store';
  END IF;

  v_store_id := lower(regexp_replace(btrim(p_name), '[^a-zA-Z0-9]+', '-', 'g')) || '-' || substr(gen_random_uuid()::TEXT, 1, 6);

  INSERT INTO public.stores (id, owner_id, name, pickup_room, seller_model, approval_status, is_open)
  VALUES (v_store_id, p_owner_id, btrim(p_name), btrim(p_pickup_room), p_seller_model, 'approved', TRUE);

  FOREACH v_cat IN ARRAY p_category_ids LOOP
    INSERT INTO public.store_categories (store_id, category_id)
    SELECT v_store_id, c.id FROM public.categories c WHERE c.id = v_cat AND c.is_enabled = TRUE
    ON CONFLICT DO NOTHING;
    IF FOUND THEN v_assigned_count := v_assigned_count + 1; END IF;
  END LOOP;

  IF v_assigned_count = 0 THEN
    RAISE EXCEPTION 'No valid enabled categories provided for store';
  END IF;

  UPDATE public.profiles
  SET role = CASE WHEN role IN ('super_admin', 'founder') THEN role ELSE 'business_seller' END,
      updated_at = NOW()
  WHERE id = p_owner_id;

  IF NOT EXISTS (
    SELECT 1 FROM public.seller_activation_records
    WHERE applicant_id = p_owner_id AND activation_status IN ('activated', 'exempt')
  ) THEN
    UPDATE public.seller_activation_records
    SET application_status = 'approved',
        is_exempt = TRUE,
        exemption_reason = 'Manual Super Admin store authorization',
        activation_status = 'exempt',
        verifying_admin_id = v_admin_id,
        verified_at = NOW(),
        activated_at = NOW()
    WHERE id = (
      SELECT id FROM public.seller_activation_records
      WHERE applicant_id = p_owner_id
      ORDER BY created_at DESC
      LIMIT 1
    );

    IF NOT FOUND THEN
      INSERT INTO public.seller_activation_records (
        applicant_id, seller_type, application_status, activation_fee_paise,
        is_exempt, exemption_reason, activation_status, verifying_admin_id, verified_at, activated_at
      ) VALUES (
        p_owner_id, p_seller_model, 'approved', 0,
        TRUE, 'Manual Super Admin store authorization', 'exempt', v_admin_id, NOW(), NOW()
      );
    END IF;
  END IF;

  INSERT INTO public.audit_logs (actor_id, action, target_table, target_id, metadata)
  VALUES (v_admin_id, 'store_created', 'stores', v_store_id, jsonb_build_object('owner_id', p_owner_id));

  RETURN v_store_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_admin_assign_store_owner(
  p_store_id TEXT,
  p_owner_id UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin_id UUID := auth.uid();
  v_seller_model TEXT;
BEGIN
  IF NOT public.is_super_admin_user() THEN
    RAISE EXCEPTION 'Super Admin MFA (aal2) required';
  END IF;

  UPDATE public.stores SET owner_id = p_owner_id, updated_at = NOW()
  WHERE id = p_store_id
  RETURNING seller_model INTO v_seller_model;
  IF NOT FOUND THEN RAISE EXCEPTION 'Store not found'; END IF;

  UPDATE public.profiles
  SET role = CASE WHEN role IN ('super_admin', 'founder') THEN role ELSE 'business_seller' END,
      updated_at = NOW()
  WHERE id = p_owner_id;

  IF NOT EXISTS (
    SELECT 1 FROM public.seller_activation_records
    WHERE applicant_id = p_owner_id AND activation_status IN ('activated', 'exempt')
  ) THEN
    UPDATE public.seller_activation_records
    SET application_status = 'approved',
        is_exempt = TRUE,
        exemption_reason = 'Manual Super Admin store authorization',
        activation_status = 'exempt',
        verifying_admin_id = v_admin_id,
        verified_at = NOW(),
        activated_at = NOW()
    WHERE id = (
      SELECT id FROM public.seller_activation_records
      WHERE applicant_id = p_owner_id
      ORDER BY created_at DESC
      LIMIT 1
    );

    IF NOT FOUND THEN
      INSERT INTO public.seller_activation_records (
        applicant_id, seller_type, application_status, activation_fee_paise,
        is_exempt, exemption_reason, activation_status, verifying_admin_id, verified_at, activated_at
      ) VALUES (
        p_owner_id, COALESCE(v_seller_model, 'business_seller'), 'approved', 0,
        TRUE, 'Manual Super Admin store authorization', 'exempt', v_admin_id, NOW(), NOW()
      );
    END IF;
  END IF;

  INSERT INTO public.audit_logs (actor_id, action, target_table, target_id, metadata)
  VALUES (v_admin_id, 'store_owner_assigned', 'stores', p_store_id, jsonb_build_object('owner_id', p_owner_id));

  RETURN TRUE;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_admin_set_user_suspension(
  p_user_id UUID,
  p_suspended BOOLEAN,
  p_reason TEXT DEFAULT NULL
)
RETURNS BOOLEAN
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

  RETURN TRUE;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_admin_create_category(
  p_name TEXT,
  p_slug TEXT DEFAULT NULL
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin_id UUID := auth.uid();
  v_cat_id TEXT;
BEGIN
  IF NOT public.is_super_admin_user() THEN
    RAISE EXCEPTION 'Super Admin MFA (aal2) required';
  END IF;
  IF btrim(COALESCE(p_name, '')) = '' THEN RAISE EXCEPTION 'Category name required'; END IF;

  v_cat_id := lower(regexp_replace(COALESCE(NULLIF(btrim(p_slug), ''), btrim(p_name)), '[^a-zA-Z0-9]+', '-', 'g'));

  INSERT INTO public.categories (id, name, icon_name, is_enabled)
  VALUES (v_cat_id, btrim(p_name), 'package', TRUE)
  ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, is_enabled = TRUE;

  INSERT INTO public.audit_logs (actor_id, action, target_table, target_id, metadata)
  VALUES (v_admin_id, 'category_created', 'categories', v_cat_id, '{}'::JSONB);

  RETURN v_cat_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_admin_toggle_category(
  p_category_id TEXT,
  p_is_enabled BOOLEAN
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_super_admin_user() THEN
    RAISE EXCEPTION 'Super Admin MFA (aal2) required';
  END IF;

  UPDATE public.categories SET is_enabled = p_is_enabled WHERE id = p_category_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Category not found'; END IF;
  RETURN TRUE;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_admin_set_store_category(
  p_store_id TEXT,
  p_category_id TEXT,
  p_assigned BOOLEAN
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_super_admin_user() THEN
    RAISE EXCEPTION 'Super Admin MFA (aal2) required';
  END IF;

  IF p_assigned THEN
    INSERT INTO public.store_categories (store_id, category_id)
    VALUES (p_store_id, p_category_id)
    ON CONFLICT DO NOTHING;
  ELSE
    DELETE FROM public.store_categories WHERE store_id = p_store_id AND category_id = p_category_id;
  END IF;
  RETURN TRUE;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_admin_set_emergency_closure(
  p_closed BOOLEAN,
  p_reason TEXT DEFAULT NULL
)
RETURNS BOOLEAN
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

  UPDATE public.marketplace_settings
  SET emergency_closed = p_closed,
      emergency_reason = CASE WHEN p_closed THEN p_reason ELSE NULL END,
      updated_by = v_admin_id,
      updated_at = NOW();

  INSERT INTO public.audit_logs (actor_id, action, target_table, target_id, metadata)
  VALUES (v_admin_id, 'emergency_closure_toggled', 'marketplace_settings', 'global', jsonb_build_object('closed', p_closed));

  RETURN TRUE;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_seller_add_receivable(
  p_store_id TEXT,
  p_customer_identifier TEXT,
  p_original_date DATE,
  p_original_amount_paise INTEGER,
  p_notes TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id UUID;
  v_rec_id UUID;
BEGIN
  v_actor_id := public.fn_assert_active_store_owner(p_store_id);
  IF btrim(COALESCE(p_customer_identifier, '')) = '' OR p_original_amount_paise <= 0 THEN
    RAISE EXCEPTION 'Customer identifier and positive amount required';
  END IF;

  INSERT INTO public.offline_receivables (
    store_id, seller_id, customer_identifier, original_date, original_amount_paise, notes
  ) VALUES (
    p_store_id, v_actor_id, btrim(p_customer_identifier), p_original_date, p_original_amount_paise, p_notes
  ) RETURNING id INTO v_rec_id;

  RETURN v_rec_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_seller_record_receivable_repayment(
  p_store_id TEXT,
  p_receivable_id UUID,
  p_amount_paise INTEGER,
  p_payment_method TEXT,
  p_notes TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id UUID;
  v_rec RECORD;
  v_rep_id UUID;
BEGIN
  v_actor_id := public.fn_assert_active_store_owner(p_store_id);
  IF p_amount_paise <= 0 OR p_payment_method NOT IN ('cash', 'upi_pickup') THEN
    RAISE EXCEPTION 'Positive amount and valid payment method required';
  END IF;

  SELECT * INTO v_rec
  FROM public.offline_receivables
  WHERE id = p_receivable_id AND store_id = p_store_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Receivable not found'; END IF;
  IF (v_rec.amount_received_paise + p_amount_paise) > v_rec.original_amount_paise THEN
    RAISE EXCEPTION 'Repayment exceeds outstanding balance';
  END IF;

  UPDATE public.offline_receivables
  SET amount_received_paise = amount_received_paise + p_amount_paise,
      settlement_date = CASE WHEN amount_received_paise + p_amount_paise = original_amount_paise THEN CURRENT_DATE ELSE settlement_date END
  WHERE id = p_receivable_id;

  INSERT INTO public.receivable_repayments (
    receivable_id, store_id, seller_id, amount_paise, payment_method, notes
  ) VALUES (
    p_receivable_id, p_store_id, v_actor_id, p_amount_paise, p_payment_method, p_notes
  ) RETURNING id INTO v_rep_id;

  INSERT INTO public.financial_ledger (
    store_id, seller_id, entry_type, payment_method, amount_paise, direction, reference_type, reference_id, notes
  ) VALUES (
    p_store_id, v_actor_id, 'receivable_collection', p_payment_method, p_amount_paise, 'credit', 'receivable_repayment', v_rep_id::TEXT, p_notes
  );

  RETURN v_rep_id;
END;
$$;

-- ----------------------------------------------------------------------------
-- 5. PRODUCT IMAGE STORAGE BUCKET & HARDENED OWNER-SCOPED RLS
-- ----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('product-images', 'product-images', TRUE, 2097152, ARRAY['image/jpeg', 'image/png', 'image/webp'])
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
      JOIN public.profiles p ON p.id = auth.uid()
      WHERE s.id = (storage.foldername(storage.objects.name))[1]
        AND s.owner_id = auth.uid()
        AND s.approval_status = 'approved'
        AND p.is_suspended = FALSE
        AND (p.role <> 'super_admin' OR public.is_super_admin_user())
        AND (
          p.role IN ('super_admin', 'founder')
          OR s.seller_model = 'founder'
          OR EXISTS (
            SELECT 1 FROM public.seller_activation_records sar
            WHERE sar.applicant_id = auth.uid()
              AND sar.activation_status IN ('activated', 'exempt')
          )
        )
    )
  );

DROP POLICY IF EXISTS "product_images_store_owner_update" ON storage.objects;
CREATE POLICY "product_images_store_owner_update" ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'product-images'
    AND EXISTS (
      SELECT 1 FROM public.stores s
      JOIN public.profiles p ON p.id = auth.uid()
      WHERE s.id = (storage.foldername(storage.objects.name))[1]
        AND s.owner_id = auth.uid()
        AND s.approval_status = 'approved'
        AND p.is_suspended = FALSE
        AND (p.role <> 'super_admin' OR public.is_super_admin_user())
        AND (
          p.role IN ('super_admin', 'founder')
          OR s.seller_model = 'founder'
          OR EXISTS (
            SELECT 1 FROM public.seller_activation_records sar
            WHERE sar.applicant_id = auth.uid()
              AND sar.activation_status IN ('activated', 'exempt')
          )
        )
    )
  )
  WITH CHECK (
    bucket_id = 'product-images'
    AND EXISTS (
      SELECT 1 FROM public.stores s
      JOIN public.profiles p ON p.id = auth.uid()
      WHERE s.id = (storage.foldername(storage.objects.name))[1]
        AND s.owner_id = auth.uid()
        AND s.approval_status = 'approved'
        AND p.is_suspended = FALSE
        AND (p.role <> 'super_admin' OR public.is_super_admin_user())
        AND (
          p.role IN ('super_admin', 'founder')
          OR s.seller_model = 'founder'
          OR EXISTS (
            SELECT 1 FROM public.seller_activation_records sar
            WHERE sar.applicant_id = auth.uid()
              AND sar.activation_status IN ('activated', 'exempt')
          )
        )
    )
  );

DROP POLICY IF EXISTS "product_images_store_owner_delete" ON storage.objects;
CREATE POLICY "product_images_store_owner_delete" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'product-images'
    AND EXISTS (
      SELECT 1 FROM public.stores s
      JOIN public.profiles p ON p.id = auth.uid()
      WHERE s.id = (storage.foldername(storage.objects.name))[1]
        AND s.owner_id = auth.uid()
        AND s.approval_status = 'approved'
        AND p.is_suspended = FALSE
        AND (p.role <> 'super_admin' OR public.is_super_admin_user())
        AND (
          p.role IN ('super_admin', 'founder')
          OR s.seller_model = 'founder'
          OR EXISTS (
            SELECT 1 FROM public.seller_activation_records sar
            WHERE sar.applicant_id = auth.uid()
              AND sar.activation_status IN ('activated', 'exempt')
          )
        )
    )
  );

-- ----------------------------------------------------------------------------
-- 6. SAFE IDEMPOTENT REPAIR FOR VERIFIED ACTIVATED SELLERS MISSING A STORE ROW
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  v_row RECORD;
  v_store_id TEXT;
BEGIN
  FOR v_row IN
    SELECT sa.applicant_id, sa.store_name, sa.pickup_room, sa.seller_model, sa.description
    FROM public.seller_applications sa
    JOIN public.seller_activation_records sar
      ON (sar.application_id = sa.id OR (sar.application_id IS NULL AND sar.applicant_id = sa.applicant_id))
    JOIN public.profiles p ON p.id = sa.applicant_id
    WHERE sa.status = 'approved'
      AND sa.seller_model IN ('business_seller', 'founder')
      AND sar.application_status = 'approved'
      AND sar.activation_status = 'activated'
      AND sar.seller_type IN ('business_seller', 'founder')
      AND p.is_suspended = FALSE
      AND NOT EXISTS (SELECT 1 FROM public.stores s WHERE s.owner_id = sa.applicant_id)
  LOOP
    v_store_id := lower(regexp_replace(COALESCE(NULLIF(btrim(v_row.store_name), ''), 'seller-store'), '[^a-zA-Z0-9]+', '-', 'g'))
                  || '-' || substr(gen_random_uuid()::TEXT, 1, 6);

    INSERT INTO public.stores (
      id, owner_id, name, pickup_room, seller_model, approval_status, is_open, description
    ) VALUES (
      v_store_id, v_row.applicant_id, v_row.store_name, v_row.pickup_room,
      v_row.seller_model, 'approved', TRUE, COALESCE(v_row.description, '')
    );

    UPDATE public.profiles
    SET role = CASE WHEN role IN ('super_admin', 'founder') THEN role ELSE 'business_seller' END,
        updated_at = NOW()
    WHERE id = v_row.applicant_id;
  END LOOP;

  -- Reconcile pre-existing approved store owners who lack an explicit activated/exempt state
  FOR v_row IN
    SELECT s.owner_id, s.seller_model
    FROM public.stores s
    JOIN public.profiles p ON p.id = s.owner_id
    WHERE s.approval_status = 'approved'
      AND s.seller_model = 'business_seller'
      AND p.is_suspended = FALSE
      AND NOT EXISTS (
        SELECT 1 FROM public.seller_activation_records sar
        WHERE sar.applicant_id = s.owner_id
          AND sar.activation_status IN ('activated', 'exempt')
      )
  LOOP
    UPDATE public.seller_activation_records
    SET application_status = 'approved',
        is_exempt = TRUE,
        exemption_reason = 'Pre-existing approved store owner authorization',
        activation_status = 'exempt',
        verified_at = NOW(),
        activated_at = NOW()
    WHERE id = (
      SELECT id FROM public.seller_activation_records
      WHERE applicant_id = v_row.owner_id
      ORDER BY created_at DESC
      LIMIT 1
    );

    IF NOT FOUND THEN
      INSERT INTO public.seller_activation_records (
        applicant_id, seller_type, application_status, activation_fee_paise,
        is_exempt, exemption_reason, activation_status, verified_at, activated_at
      ) VALUES (
        v_row.owner_id, 'business_seller', 'approved', 0,
        TRUE, 'Pre-existing approved store owner authorization', 'exempt', NOW(), NOW()
      );
    END IF;
  END LOOP;
END $$;

-- ----------------------------------------------------------------------------
-- 6b. RECONCILE ONLINE ORDER COMPLETION WITH BATCHES, COGS & FINANCIAL LEDGER
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_reconcile_online_order_batches_and_ledger()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_item RECORD;
  v_batch RECORD;
  v_to_consume INTEGER;
  v_take INTEGER;
  v_cogs_paise INTEGER := 0;
BEGIN
  IF OLD.status IS DISTINCT FROM 'completed' AND NEW.status = 'completed' THEN
    IF EXISTS (
      SELECT 1 FROM public.financial_ledger
      WHERE reference_type = 'seller_order' AND reference_id = NEW.id::TEXT
    ) THEN
      RETURN NEW;
    END IF;

    FOR v_item IN
      SELECT product_id, quantity
      FROM public.order_items
      WHERE seller_order_id = NEW.id
      ORDER BY product_id ASC
    LOOP
      v_to_consume := v_item.quantity;
      FOR v_batch IN
        SELECT id, remaining_qty, unit_cost_paise
        FROM public.inventory_batches
        WHERE product_id = v_item.product_id AND remaining_qty > 0
        ORDER BY expiry_date ASC NULLS LAST, created_at ASC
        FOR UPDATE
      LOOP
        EXIT WHEN v_to_consume <= 0;
        v_take := LEAST(v_batch.remaining_qty, v_to_consume);
        UPDATE public.inventory_batches SET remaining_qty = remaining_qty - v_take WHERE id = v_batch.id;
        v_cogs_paise := v_cogs_paise + (v_take * v_batch.unit_cost_paise);
        v_to_consume := v_to_consume - v_take;
      END LOOP;
    END LOOP;

    INSERT INTO public.financial_ledger (
      store_id, seller_id, entry_type, payment_method, amount_paise, direction,
      reference_type, reference_id, occurred_at
    ) VALUES (
      NEW.store_id, NEW.seller_id, 'online_sale', NEW.payment_method, NEW.subtotal_paise,
      'credit', 'seller_order', NEW.id::TEXT, COALESCE(NEW.completed_at, NOW())
    );

    INSERT INTO public.financial_ledger (
      store_id, seller_id, entry_type, payment_method, amount_paise, direction,
      reference_type, reference_id, occurred_at
    ) VALUES (
      NEW.store_id, NEW.seller_id,
      CASE WHEN NEW.payment_method = 'cash' THEN 'cash_receipt' ELSE 'upi_receipt' END,
      NEW.payment_method, NEW.subtotal_paise, 'credit', 'seller_order', NEW.id::TEXT,
      COALESCE(NEW.completed_at, NOW())
    );

    IF v_cogs_paise > 0 THEN
      INSERT INTO public.financial_ledger (
        store_id, seller_id, entry_type, payment_method, amount_paise, direction,
        reference_type, reference_id, occurred_at
      ) VALUES (
        NEW.store_id, NEW.seller_id, 'cogs', 'non_cash', v_cogs_paise,
        'debit', 'seller_order', NEW.id::TEXT, COALESCE(NEW.completed_at, NOW())
      );
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_reconcile_online_order_batches_and_ledger ON public.seller_orders;
CREATE TRIGGER trg_reconcile_online_order_batches_and_ledger
  AFTER UPDATE OF status ON public.seller_orders
  FOR EACH ROW EXECUTE FUNCTION public.fn_reconcile_online_order_batches_and_ledger();

-- ----------------------------------------------------------------------------
-- 7. LEAST-PRIVILEGE RPC EXECUTION GRANTS
-- ----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.rpc_seller_upsert_product(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, INTEGER, BOOLEAN, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_seller_upsert_product(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, INTEGER, BOOLEAN, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_seller_archive_product(TEXT, TEXT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_seller_archive_product(TEXT, TEXT, BOOLEAN) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_seller_add_stock_batch(TEXT, TEXT, TEXT, INTEGER, INTEGER, DATE, DATE, TEXT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_seller_add_stock_batch(TEXT, TEXT, TEXT, INTEGER, INTEGER, DATE, DATE, TEXT, BOOLEAN) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_seller_adjust_stock(TEXT, TEXT, TEXT, INTEGER, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_seller_adjust_stock(TEXT, TEXT, TEXT, INTEGER, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_seller_add_expense(TEXT, TEXT, TEXT, INTEGER, TEXT, DATE, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_seller_add_expense(TEXT, TEXT, TEXT, INTEGER, TEXT, DATE, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_seller_record_offline_sale(TEXT, TEXT, INTEGER, INTEGER, TEXT, BOOLEAN, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_seller_record_offline_sale(TEXT, TEXT, INTEGER, INTEGER, TEXT, BOOLEAN, TEXT, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_seller_update_store_settings(TEXT, BOOLEAN, BOOLEAN, TEXT, TEXT, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_seller_update_store_settings(TEXT, BOOLEAN, BOOLEAN, TEXT, TEXT, DATE) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_apply_for_seller(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_apply_for_seller(TEXT, TEXT, TEXT, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_submit_activation_payment(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_submit_activation_payment(TEXT, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_admin_review_seller_application(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_admin_review_seller_application(UUID, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_admin_verify_activation_payment(UUID, TEXT[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_admin_verify_activation_payment(UUID, TEXT[]) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_admin_create_store(TEXT, UUID, TEXT, TEXT, TEXT[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_admin_create_store(TEXT, UUID, TEXT, TEXT, TEXT[]) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_admin_assign_store_owner(TEXT, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_admin_assign_store_owner(TEXT, UUID) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_admin_set_user_suspension(UUID, BOOLEAN, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_admin_set_user_suspension(UUID, BOOLEAN, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_admin_create_category(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_admin_create_category(TEXT, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_admin_toggle_category(TEXT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_admin_toggle_category(TEXT, BOOLEAN) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_admin_set_store_category(TEXT, TEXT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_admin_set_store_category(TEXT, TEXT, BOOLEAN) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_admin_set_emergency_closure(BOOLEAN, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_admin_set_emergency_closure(BOOLEAN, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_seller_add_receivable(TEXT, TEXT, DATE, INTEGER, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_seller_add_receivable(TEXT, TEXT, DATE, INTEGER, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_seller_record_receivable_repayment(TEXT, UUID, INTEGER, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_seller_record_receivable_repayment(TEXT, UUID, INTEGER, TEXT, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_seller_record_capital_or_withdrawal(TEXT, TEXT, TEXT, INTEGER, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_seller_record_capital_or_withdrawal(TEXT, TEXT, TEXT, INTEGER, TEXT, TEXT) TO authenticated;

COMMIT;
