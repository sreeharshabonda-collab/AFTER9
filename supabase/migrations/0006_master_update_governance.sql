-- ============================================================================
-- AK (Ammu Konu) — Master Requirement Update Migration (0006)
-- Removes recurring fees/commissions on future transactions, adds centralized
-- Super Admin approvals, ₹49 one-time seller activation, product revisions,
-- casual seller resale marketplace, complaints, and emergency closure.
-- Preserves all historical financial and operational records.
-- ============================================================================

-- 1. Extend PROFILES with registration approval workflow
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS registration_status TEXT NOT NULL DEFAULT 'pending_approval'
    CHECK (registration_status IN ('visitor', 'pending_approval', 'approved', 'rejected', 'changes_requested', 'suspended')),
  ADD COLUMN IF NOT EXISTS rejection_reason TEXT,
  ADD COLUMN IF NOT EXISTS hostel_block TEXT;

-- 2. Extend PRODUCTS with listing approval workflow
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS approval_status TEXT NOT NULL DEFAULT 'approved'
    CHECK (approval_status IN ('draft', 'pending', 'approved', 'rejected', 'changes_requested', 'suspended', 'revoked'));

-- 3. CUSTOMER REGISTRATIONS
CREATE TABLE IF NOT EXISTS public.customer_registrations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  display_name TEXT NOT NULL,
  campus_email TEXT NOT NULL,
  hostel_block TEXT,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected', 'changes_requested')),
  decision_reason TEXT,
  reviewed_by UUID REFERENCES public.profiles(id),
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. SELLER ACTIVATION RECORDS (One-time ₹49 fee; prevents duplicate charges)
CREATE TABLE IF NOT EXISTS public.seller_activation_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  applicant_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  seller_type TEXT NOT NULL CHECK (seller_type IN ('business_seller', 'casual_seller', 'founder')),
  application_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (application_status IN ('draft', 'pending', 'approved', 'rejected', 'changes_requested', 'suspended', 'revoked')),
  activation_fee_paise INTEGER NOT NULL DEFAULT 4900 CHECK (activation_fee_paise IN (0, 4900)),
  is_exempt BOOLEAN NOT NULL DEFAULT FALSE,
  exemption_reason TEXT,
  activation_status TEXT NOT NULL DEFAULT 'pending_approval'
    CHECK (activation_status IN (
      'not_applicable', 'pending_approval', 'pending_payment',
      'pending_verification', 'verified', 'activated', 'rejected', 'refunded', 'exempt'
    )),
  payment_method TEXT CHECK (payment_method IN ('cash', 'upi_pickup')),
  transaction_reference TEXT,
  paid_at TIMESTAMPTZ,
  verified_at TIMESTAMPTZ,
  verifying_admin_id UUID REFERENCES public.profiles(id),
  receipt_reference TEXT UNIQUE,
  activated_at TIMESTAMPTZ,
  refund_status TEXT CHECK (refund_status IN ('none', 'requested', 'refunded')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Prevent duplicate ₹49 activation charges per applicant
CREATE UNIQUE INDEX IF NOT EXISTS uq_one_active_activation_per_seller
  ON public.seller_activation_records(applicant_id)
  WHERE activation_status IN ('pending_verification', 'verified', 'activated', 'exempt');

-- 5. PLATFORM ACTIVATION FEE LEDGER (Strictly separate from seller product sales; no auto-distribution)
CREATE TABLE IF NOT EXISTS public.platform_activation_ledger (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  activation_record_id UUID NOT NULL REFERENCES public.seller_activation_records(id) ON DELETE RESTRICT,
  applicant_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  entry_kind TEXT NOT NULL CHECK (entry_kind IN ('activation_receipt', 'exemption', 'refund')),
  amount_paise INTEGER NOT NULL CHECK (amount_paise >= 0),
  payment_method TEXT CHECK (payment_method IN ('cash', 'upi_pickup', 'exempt')),
  receipt_reference TEXT,
  verified_by UUID REFERENCES public.profiles(id),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. CENTRALIZED APPROVAL REQUESTS
CREATE TABLE IF NOT EXISTS public.approval_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category TEXT NOT NULL CHECK (category IN (
    'customer_registration', 'business_seller_application', 'casual_seller_application',
    'activation_fee_verification', 'new_store_request', 'new_product_request',
    'product_modification', 'price_change', 'resale_listing',
    'pickup_location_change', 'account_reactivation'
  )),
  applicant_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  target_id TEXT NOT NULL,
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('draft', 'pending', 'approved', 'rejected', 'changes_requested', 'suspended', 'revoked')),
  decision_reason TEXT,
  decided_by UUID REFERENCES public.profiles(id),
  decided_at TIMESTAMPTZ,
  history JSONB NOT NULL DEFAULT '[]'::JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_approval_requests_status ON public.approval_requests(category, status, created_at DESC);

-- 7. PRODUCT REVISIONS (Preserves previously approved live version until admin approves)
CREATE TABLE IF NOT EXISTS public.product_revisions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id TEXT NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  store_id TEXT NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  seller_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  proposed_name TEXT NOT NULL,
  proposed_description TEXT NOT NULL,
  proposed_price_paise INTEGER NOT NULL CHECK (proposed_price_paise > 0),
  proposed_image_src TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected', 'changes_requested')),
  decision_reason TEXT,
  reviewed_by UUID REFERENCES public.profiles(id),
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. CASUAL SELLER RESALE MARKETPLACE (Max 1 active listing; 0% commission; ₹0 subscription)
CREATE TABLE IF NOT EXISTS public.casual_resale_listings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  condition TEXT NOT NULL CHECK (condition IN ('new', 'like_new', 'good', 'fair')),
  defect_disclosure TEXT NOT NULL DEFAULT 'None',
  pricing_mode TEXT NOT NULL CHECK (pricing_mode IN ('fixed', 'negotiable')),
  price_paise INTEGER NOT NULL CHECK (price_paise > 0),
  image_src TEXT NOT NULL,
  pickup_zone TEXT NOT NULL,
  approval_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (approval_status IN ('draft', 'pending', 'approved', 'rejected', 'changes_requested', 'suspended', 'revoked')),
  listing_status TEXT NOT NULL DEFAULT 'active'
    CHECK (listing_status IN ('active', 'sold', 'removed', 'archived')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_casual_one_active_listing
  ON public.casual_resale_listings(seller_id)
  WHERE listing_status = 'active';

CREATE TABLE IF NOT EXISTS public.casual_offers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id UUID NOT NULL REFERENCES public.casual_resale_listings(id) ON DELETE CASCADE,
  buyer_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  offered_paise INTEGER NOT NULL CHECK (offered_paise > 0),
  counter_paise INTEGER CHECK (counter_paise > 0),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'countered', 'accepted', 'rejected')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. COMPLAINTS & DISPUTES + MARKETPLACE SETTINGS
CREATE TABLE IF NOT EXISTS public.complaints (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_review', 'resolved', 'dismissed')),
  resolution_notes TEXT,
  resolved_by UUID REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.marketplace_settings (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  emergency_closed BOOLEAN NOT NULL DEFAULT FALSE,
  emergency_reason TEXT,
  activation_fee_paise INTEGER NOT NULL DEFAULT 4900,
  updated_by UUID REFERENCES public.profiles(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.marketplace_settings (id, emergency_closed, activation_fee_paise)
VALUES (1, FALSE, 4900)
ON CONFLICT (id) DO NOTHING;

-- ============================================================================
-- ROW LEVEL SECURITY (Centralized Super Admin + Owner Isolation)
-- ============================================================================
ALTER TABLE public.customer_registrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seller_activation_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_activation_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.approval_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.casual_resale_listings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.casual_offers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.complaints ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketplace_settings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "cust_reg_own_or_admin" ON public.customer_registrations
  FOR SELECT USING (
    user_id = auth.uid() OR
    EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'super_admin')
  );

CREATE POLICY "activation_own_or_admin" ON public.seller_activation_records
  FOR SELECT USING (
    applicant_id = auth.uid() OR
    EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'super_admin')
  );

CREATE POLICY "activation_ledger_admin_only" ON public.platform_activation_ledger
  FOR SELECT USING (
    EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'super_admin')
  );

CREATE POLICY "approval_requests_own_or_admin" ON public.approval_requests
  FOR SELECT USING (
    applicant_id = auth.uid() OR
    EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'super_admin')
  );

CREATE POLICY "product_revisions_owner_or_admin" ON public.product_revisions
  FOR SELECT USING (
    seller_id = auth.uid() OR
    EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'super_admin')
  );

CREATE POLICY "casual_listings_approved_or_owner" ON public.casual_resale_listings
  FOR SELECT USING (
    (approval_status = 'approved' AND listing_status = 'active') OR
    seller_id = auth.uid() OR
    EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'super_admin')
  );

CREATE POLICY "casual_offers_participant" ON public.casual_offers
  FOR SELECT USING (
    buyer_id = auth.uid() OR
    EXISTS (SELECT 1 FROM public.casual_resale_listings l WHERE l.id = listing_id AND l.seller_id = auth.uid())
  );

CREATE POLICY "complaints_own_or_admin" ON public.complaints
  FOR SELECT USING (
    reporter_id = auth.uid() OR
    EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'super_admin')
  );

CREATE POLICY "marketplace_settings_read_all" ON public.marketplace_settings
  FOR SELECT USING (TRUE);
