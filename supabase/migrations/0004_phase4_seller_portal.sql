-- ============================================================================
-- AK (Ammu Konu) — Phase 4 Seller Portal, Advanced Inventory, Offline Sales,
-- Expenses, Store Settings & Seller Applications Migration
-- ============================================================================

-- 1. Extend STORES with operating settings, vacation reopening, and approval status
ALTER TABLE public.stores
  ADD COLUMN IF NOT EXISTS approval_status TEXT NOT NULL DEFAULT 'approved'
    CHECK (approval_status IN ('draft', 'pending_approval', 'approved', 'rejected', 'suspended')),
  ADD COLUMN IF NOT EXISTS reopening_date DATE,
  ADD COLUMN IF NOT EXISTS operating_hours TEXT NOT NULL DEFAULT '6:00 PM – 11:30 PM',
  ADD COLUMN IF NOT EXISTS low_stock_default_threshold INTEGER NOT NULL DEFAULT 3 CHECK (low_stock_default_threshold >= 0),
  ADD COLUMN IF NOT EXISTS notify_new_order BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS notify_low_stock BOOLEAN NOT NULL DEFAULT TRUE;

-- 2. Extend PRODUCTS with description, low_stock_threshold, archive flag, and category
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS description TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS low_stock_threshold INTEGER NOT NULL DEFAULT 3 CHECK (low_stock_threshold >= 0),
  ADD COLUMN IF NOT EXISTS is_archived BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'snacks';

-- 3. Extend INVENTORY_BATCHES for bulk conversion, supplier, batch, cost, and expiry tracking
ALTER TABLE public.inventory_batches
  ADD COLUMN IF NOT EXISTS supplier_name TEXT,
  ADD COLUMN IF NOT EXISTS purchase_date DATE NOT NULL DEFAULT CURRENT_DATE,
  ADD COLUMN IF NOT EXISTS batch_number TEXT,
  ADD COLUMN IF NOT EXISTS outer_packs INTEGER,
  ADD COLUMN IF NOT EXISTS units_per_pack INTEGER,
  ADD COLUMN IF NOT EXISTS total_cost_paise INTEGER NOT NULL DEFAULT 0 CHECK (total_cost_paise >= 0),
  ADD COLUMN IF NOT EXISTS damaged_qty INTEGER NOT NULL DEFAULT 0 CHECK (damaged_qty >= 0),
  ADD COLUMN IF NOT EXISTS expired_qty INTEGER NOT NULL DEFAULT 0 CHECK (expired_qty >= 0);

-- Extend inventory_movements movement_type constraint
ALTER TABLE public.inventory_movements
  DROP CONSTRAINT IF EXISTS inventory_movements_movement_type_check;
ALTER TABLE public.inventory_movements
  ADD CONSTRAINT inventory_movements_movement_type_check
  CHECK (movement_type IN ('seed', 'restock', 'reserve', 'release', 'sale', 'adjustment', 'damage', 'expired_writeoff', 'offline_sale'));

-- 4. SELLER APPLICATIONS (Registration & Admin Approval Workflow)
CREATE TABLE IF NOT EXISTS public.seller_applications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  applicant_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  store_name TEXT NOT NULL,
  seller_model TEXT NOT NULL DEFAULT 'business_seller'
    CHECK (seller_model IN ('founder', 'business_seller')),
  pickup_room TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'pending_approval', 'approved', 'rejected', 'suspended')),
  agreed_pricing_terms BOOLEAN NOT NULL DEFAULT FALSE,
  reviewed_by UUID REFERENCES public.profiles(id),
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. OFFLINE SALES (0% platform commission, protects reserved online stock)
CREATE TABLE IF NOT EXISTS public.offline_sales (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id TEXT NOT NULL REFERENCES public.stores(id) ON DELETE RESTRICT,
  seller_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  product_id TEXT NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  product_name_snapshot TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_price_paise INTEGER NOT NULL CHECK (unit_price_paise > 0),
  total_paise INTEGER NOT NULL CHECK (total_paise > 0),
  payment_method TEXT NOT NULL CHECK (payment_method IN ('cash', 'upi_pickup')),
  is_paid BOOLEAN NOT NULL DEFAULT TRUE,
  customer_label TEXT,
  notes TEXT,
  sold_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_offline_sales_store ON public.offline_sales(store_id, sold_at DESC);

-- 6. SELLER EXPENSES
CREATE TABLE IF NOT EXISTS public.seller_expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id TEXT NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  seller_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'operations',
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
  expense_date DATE NOT NULL DEFAULT CURRENT_DATE,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_seller_expenses_store ON public.seller_expenses(store_id, expense_date DESC);

-- 7. MONTHLY BILLING SNAPSHOTS (Prepares fields for Phase 6 billing without duplicate accounting)
CREATE TABLE IF NOT EXISTS public.monthly_billing_snapshots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id TEXT NOT NULL REFERENCES public.stores(id) ON DELETE RESTRICT,
  seller_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  billing_month DATE NOT NULL,
  seller_model TEXT NOT NULL CHECK (seller_model IN ('founder', 'business_seller')),
  completed_online_paise INTEGER NOT NULL DEFAULT 0 CHECK (completed_online_paise >= 0),
  offline_sales_paise INTEGER NOT NULL DEFAULT 0 CHECK (offline_sales_paise >= 0),
  calculated_fee_paise INTEGER NOT NULL DEFAULT 0 CHECK (calculated_fee_paise >= 0),
  vacation_waived BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'issued', 'settled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (store_id, billing_month)
);

-- ============================================================================
-- ROW LEVEL SECURITY (RLS) FOR PHASE 4 TABLES
-- ============================================================================
ALTER TABLE public.seller_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.offline_sales ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seller_expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.monthly_billing_snapshots ENABLE ROW LEVEL SECURITY;

CREATE POLICY "seller_apps_own_or_admin" ON public.seller_applications
  FOR ALL USING (
    applicant_id = auth.uid() OR
    EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'super_admin')
  );

CREATE POLICY "offline_sales_owner_only" ON public.offline_sales
  FOR ALL USING (
    EXISTS (SELECT 1 FROM public.stores s WHERE s.id = store_id AND s.owner_id = auth.uid())
  );

CREATE POLICY "seller_expenses_owner_only" ON public.seller_expenses
  FOR ALL USING (
    EXISTS (SELECT 1 FROM public.stores s WHERE s.id = store_id AND s.owner_id = auth.uid())
  );

CREATE POLICY "billing_snapshots_owner_or_admin" ON public.monthly_billing_snapshots
  FOR SELECT USING (
    seller_id = auth.uid() OR
    EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'super_admin')
  );

-- ============================================================================
-- SELLER PORTAL ATOMIC RPCs
-- ============================================================================

-- Record Offline Sale (0% commission, never touches reserved_stock)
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
  v_seller_id UUID := auth.uid();
  v_store RECORD;
  v_prod RECORD;
  v_sale_id UUID;
BEGIN
  IF p_quantity <= 0 OR p_unit_price_paise <= 0 THEN
    RAISE EXCEPTION 'Quantity and unit price must be positive';
  END IF;
  IF p_payment_method NOT IN ('cash', 'upi_pickup') THEN
    RAISE EXCEPTION 'Invalid payment method';
  END IF;

  SELECT * INTO v_store FROM public.stores WHERE id = p_store_id;
  IF v_store IS NULL OR v_store.owner_id <> v_seller_id THEN
    RAISE EXCEPTION 'Unauthorized: only the store owner can record offline sales';
  END IF;

  SELECT * INTO v_prod FROM public.products WHERE id = p_product_id AND store_id = p_store_id FOR UPDATE;
  IF v_prod IS NULL THEN
    RAISE EXCEPTION 'Product not found in your store';
  END IF;

  IF (v_prod.physical_stock - v_prod.reserved_stock) < p_quantity THEN
    RAISE EXCEPTION 'Insufficient available stock (cannot sell stock reserved for online orders)';
  END IF;

  UPDATE public.products
  SET physical_stock = physical_stock - p_quantity,
      updated_at = NOW()
  WHERE id = v_prod.id;

  INSERT INTO public.offline_sales (
    store_id, seller_id, product_id, product_name_snapshot, quantity,
    unit_price_paise, total_paise, payment_method, is_paid, customer_label, notes
  ) VALUES (
    p_store_id, v_seller_id, v_prod.id, v_prod.name, p_quantity,
    p_unit_price_paise, p_unit_price_paise * p_quantity, p_payment_method, p_is_paid, p_customer_label, p_notes
  ) RETURNING id INTO v_sale_id;

  INSERT INTO public.inventory_movements (
    product_id, store_id, movement_type, quantity_delta, reference_type, reference_id, actor_id
  ) VALUES (
    v_prod.id, p_store_id, 'offline_sale', -p_quantity, 'offline_sales', v_sale_id::TEXT, v_seller_id
  );

  INSERT INTO public.audit_logs (actor_id, action, target_table, target_id, metadata)
  VALUES (v_seller_id, 'offline_sale_recorded', 'offline_sales', v_sale_id::TEXT, jsonb_build_object('total_paise', p_unit_price_paise * p_quantity, 'is_paid', p_is_paid));

  RETURN v_sale_id;
END;
$$;
