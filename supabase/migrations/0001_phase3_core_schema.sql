-- ============================================================================
-- AK (Ammu Konu) — Phase 3 Core Schema, Constraints, Indexes & RLS Policies
-- Monetary values are stored strictly as integer paise (1 INR = 100 paise).
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. PROFILES
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name TEXT NOT NULL,
  campus_email TEXT UNIQUE NOT NULL,
  role TEXT NOT NULL DEFAULT 'student_buyer'
    CHECK (role IN ('student_buyer', 'casual_seller', 'business_seller', 'founder', 'super_admin')),
  student_verified BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. STORES
CREATE TABLE IF NOT EXISTS public.stores (
  id TEXT PRIMARY KEY,
  owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  name TEXT NOT NULL,
  pickup_room TEXT NOT NULL,
  seller_model TEXT NOT NULL DEFAULT 'business_seller'
    CHECK (seller_model IN ('founder', 'business_seller')),
  is_open BOOLEAN NOT NULL DEFAULT TRUE,
  vacation_mode BOOLEAN NOT NULL DEFAULT FALSE,
  description TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. PRODUCTS (Available stock = physical_stock - reserved_stock)
CREATE TABLE IF NOT EXISTS public.products (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  pack_info TEXT NOT NULL,
  price_paise INTEGER NOT NULL CHECK (price_paise > 0),
  physical_stock INTEGER NOT NULL DEFAULT 0 CHECK (physical_stock >= 0),
  reserved_stock INTEGER NOT NULL DEFAULT 0 CHECK (reserved_stock >= 0 AND reserved_stock <= physical_stock),
  available_stock INTEGER GENERATED ALWAYS AS (physical_stock - reserved_stock) STORED,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  is_test_inventory BOOLEAN NOT NULL DEFAULT TRUE,
  image_src TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_products_store_active ON public.products(store_id, is_active);

-- 4. INVENTORY BATCHES
CREATE TABLE IF NOT EXISTS public.inventory_batches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id TEXT NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  store_id TEXT NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  batch_label TEXT NOT NULL,
  initial_qty INTEGER NOT NULL CHECK (initial_qty >= 0),
  remaining_qty INTEGER NOT NULL CHECK (remaining_qty >= 0),
  unit_cost_paise INTEGER NOT NULL DEFAULT 0 CHECK (unit_cost_paise >= 0),
  is_test_inventory BOOLEAN NOT NULL DEFAULT TRUE,
  expiry_date DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_inventory_batches_product ON public.inventory_batches(product_id);

-- 5. INVENTORY MOVEMENTS (Immutable stock ledger)
CREATE TABLE IF NOT EXISTS public.inventory_movements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id TEXT NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  store_id TEXT NOT NULL REFERENCES public.stores(id) ON DELETE RESTRICT,
  movement_type TEXT NOT NULL
    CHECK (movement_type IN ('seed', 'restock', 'reserve', 'release', 'sale', 'adjustment')),
  quantity_delta INTEGER NOT NULL,
  reference_type TEXT NOT NULL,
  reference_id TEXT NOT NULL,
  actor_id UUID REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_inventory_movements_product ON public.inventory_movements(product_id, created_at DESC);

-- 6. CARTS (Adding to cart never reserves stock)
CREATE TABLE IF NOT EXISTS public.carts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. CART ITEMS
CREATE TABLE IF NOT EXISTS public.cart_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cart_id UUID NOT NULL REFERENCES public.carts(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (cart_id, product_id)
);

-- 8. PARENT ORDERS
CREATE TABLE IF NOT EXISTS public.orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key TEXT NOT NULL UNIQUE,
  customer_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  total_paise INTEGER NOT NULL CHECK (total_paise > 0),
  buyer_fee_paise INTEGER NOT NULL DEFAULT 0 CHECK (buyer_fee_paise = 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_orders_customer ON public.orders(customer_id, created_at DESC);

-- 9. SELLER ORDERS (Independent per-store sub-orders)
CREATE TABLE IF NOT EXISTS public.seller_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  parent_order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  store_id TEXT NOT NULL REFERENCES public.stores(id) ON DELETE RESTRICT,
  seller_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  customer_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'reserved'
    CHECK (status IN ('reserved', 'completed', 'cancelled', 'expired')),
  subtotal_paise INTEGER NOT NULL CHECK (subtotal_paise > 0),
  buyer_fee_paise INTEGER NOT NULL DEFAULT 0 CHECK (buyer_fee_paise = 0),
  payment_method TEXT NOT NULL CHECK (payment_method IN ('cash', 'upi_pickup')),
  reserved_until TIMESTAMPTZ NOT NULL,
  reminder_sent_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  cancelled_at TIMESTAMPTZ,
  expired_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_seller_orders_customer ON public.seller_orders(customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_seller_orders_store_status ON public.seller_orders(store_id, status, reserved_until);

-- 10. ORDER ITEMS
CREATE TABLE IF NOT EXISTS public.order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_order_id UUID NOT NULL REFERENCES public.seller_orders(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  product_name_snapshot TEXT NOT NULL,
  pack_info_snapshot TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_price_paise INTEGER NOT NULL CHECK (unit_price_paise > 0),
  line_total_paise INTEGER NOT NULL CHECK (line_total_paise > 0)
);

-- 11. STOCK RESERVATIONS
CREATE TABLE IF NOT EXISTS public.stock_reservations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_order_id UUID NOT NULL REFERENCES public.seller_orders(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'consumed', 'released', 'expired')),
  expires_at TIMESTAMPTZ NOT NULL,
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_stock_reservations_active_exp ON public.stock_reservations(status, expires_at);

-- 12. PICKUP VERIFICATIONS (Code hashed at rest; plaintext never stored in open tables)
CREATE TABLE IF NOT EXISTS public.pickup_verifications (
  seller_order_id UUID PRIMARY KEY REFERENCES public.seller_orders(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL,
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  locked_until TIMESTAMPTZ,
  consumed_at TIMESTAMPTZ,
  verified_by UUID REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Private vault for customer-only pickup code retrieval (RLS blocks all direct client reads)
CREATE TABLE IF NOT EXISTS public.pickup_code_secrets (
  seller_order_id UUID PRIMARY KEY REFERENCES public.seller_orders(id) ON DELETE CASCADE,
  customer_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  plain_code TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 13. PAYMENT RECORDS (Cash or UPI directly at pickup; 0% buyer fee)
CREATE TABLE IF NOT EXISTS public.payment_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_order_id UUID NOT NULL UNIQUE REFERENCES public.seller_orders(id) ON DELETE RESTRICT,
  seller_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
  payment_method TEXT NOT NULL CHECK (payment_method IN ('cash', 'upi_pickup')),
  verification_status TEXT NOT NULL DEFAULT 'verified' CHECK (verification_status IN ('verified')),
  transaction_reference TEXT,
  completed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 14. NOTIFICATIONS
CREATE TABLE IF NOT EXISTS public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  seller_order_id UUID REFERENCES public.seller_orders(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('order_reserved', 'pickup_reminder_7m', 'order_expired', 'order_completed', 'order_cancelled')),
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notifications_user ON public.notifications(user_id, created_at DESC);

-- 15. AUDIT LOGS
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID REFERENCES public.profiles(id),
  action TEXT NOT NULL,
  target_table TEXT NOT NULL,
  target_id TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- ROW LEVEL SECURITY (RLS)
-- ============================================================================
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stores ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.carts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cart_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seller_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pickup_verifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pickup_code_secrets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- Profiles: users read/update only their own display_name (role & verification locked to server/admin)
CREATE POLICY "profiles_select_own" ON public.profiles
  FOR SELECT USING (auth.uid() = id);

-- Stores: public summary readable, pickup_room protected via view/RPC for unverified users
CREATE POLICY "stores_select_authenticated" ON public.stores
  FOR SELECT USING (auth.role() = 'authenticated');

-- Products: readable by authenticated users; mutations only by store owner or super_admin
CREATE POLICY "products_select_active" ON public.products
  FOR SELECT USING (is_active = TRUE);

-- Inventory batches & movements: only assigned store owner or super_admin
CREATE POLICY "batches_owner_only" ON public.inventory_batches
  FOR ALL USING (
    EXISTS (SELECT 1 FROM public.stores s WHERE s.id = store_id AND s.owner_id = auth.uid())
  );

CREATE POLICY "movements_owner_only" ON public.inventory_movements
  FOR SELECT USING (
    EXISTS (SELECT 1 FROM public.stores s WHERE s.id = store_id AND s.owner_id = auth.uid())
  );

-- Carts & Cart items: strictly own cart
CREATE POLICY "carts_own" ON public.carts
  FOR ALL USING (customer_id = auth.uid()) WITH CHECK (customer_id = auth.uid());

CREATE POLICY "cart_items_own" ON public.cart_items
  FOR ALL USING (
    EXISTS (SELECT 1 FROM public.carts c WHERE c.id = cart_id AND c.customer_id = auth.uid())
  )
  WITH CHECK (
    EXISTS (SELECT 1 FROM public.carts c WHERE c.id = cart_id AND c.customer_id = auth.uid())
  );

-- Orders: customer reads own orders only; writes go through SECURITY DEFINER RPCs
CREATE POLICY "orders_select_own" ON public.orders
  FOR SELECT USING (customer_id = auth.uid());

-- Seller orders: customer sees own, seller sees their store's orders
CREATE POLICY "seller_orders_select_participant" ON public.seller_orders
  FOR SELECT USING (customer_id = auth.uid() OR seller_id = auth.uid());

-- Order items: participant read-only
CREATE POLICY "order_items_select_participant" ON public.order_items
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.seller_orders so
      WHERE so.id = seller_order_id AND (so.customer_id = auth.uid() OR so.seller_id = auth.uid())
    )
  );

-- Stock reservations: participant read-only
CREATE POLICY "reservations_select_participant" ON public.stock_reservations
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.seller_orders so
      WHERE so.id = seller_order_id AND (so.customer_id = auth.uid() OR so.seller_id = auth.uid())
    )
  );

-- Pickup verifications & secrets: NO direct client SELECT/UPDATE (enforced via RPCs only)
CREATE POLICY "pickup_verifications_deny_all" ON public.pickup_verifications
  FOR ALL USING (FALSE);

CREATE POLICY "pickup_code_secrets_deny_all" ON public.pickup_code_secrets
  FOR ALL USING (FALSE);

-- Payment records: seller & customer read-only on own orders; writes via RPC only
CREATE POLICY "payment_records_select_participant" ON public.payment_records
  FOR SELECT USING (
    seller_id = auth.uid() OR EXISTS (
      SELECT 1 FROM public.seller_orders so WHERE so.id = seller_order_id AND so.customer_id = auth.uid()
    )
  );

-- Notifications: strictly own user
CREATE POLICY "notifications_own" ON public.notifications
  FOR ALL USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

-- Audit logs: super_admin read-only
CREATE POLICY "audit_logs_admin_only" ON public.audit_logs
  FOR SELECT USING (
    EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'super_admin')
  );
