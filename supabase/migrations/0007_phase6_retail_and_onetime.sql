-- ============================================================================
-- AK (Ammu Konu) — Phase 6: Retail & One-Time Seller System
-- Adds exact ₹19 (>= ₹500) / ₹0 (< ₹500) one-time seller fee function,
-- resale_transactions, one_time_fee_records, and platform_expenses.
-- ============================================================================

-- 1. CENTRALIZED FEE FUNCTION (Integer paise)
CREATE OR REPLACE FUNCTION public.fn_calculate_one_time_seller_fee(p_final_price_paise INTEGER)
RETURNS INTEGER
LANGUAGE plpgsql
IMMUTABLE
AS $$
BEGIN
  IF p_final_price_paise IS NULL OR p_final_price_paise < 0 THEN
    RAISE EXCEPTION 'Invalid final sale price in paise';
  END IF;
  IF p_final_price_paise >= 50000 THEN
    RETURN 1900; -- Fixed ₹19
  END IF;
  RETURN 0; -- Free below ₹500
END;
$$;

-- 2. Extend CASUAL_RESALE_LISTINGS (One-Time Seller listings)
ALTER TABLE public.casual_resale_listings
  ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'electronics',
  ADD COLUMN IF NOT EXISTS missing_accessories TEXT NOT NULL DEFAULT 'None',
  ADD COLUMN IF NOT EXISTS withdrawn_at TIMESTAMPTZ;

ALTER TABLE public.casual_resale_listings
  DROP CONSTRAINT IF EXISTS casual_resale_listings_listing_status_check;
ALTER TABLE public.casual_resale_listings
  ADD CONSTRAINT casual_resale_listings_listing_status_check
  CHECK (listing_status IN ('active', 'reserved', 'sold', 'withdrawn', 'removed', 'archived'));

-- Enforce 1 active listing (counting pending, approved, published, reserved)
DROP INDEX IF EXISTS uq_casual_one_active_listing;
CREATE UNIQUE INDEX uq_onetime_one_active_listing
  ON public.casual_resale_listings(seller_id)
  WHERE listing_status IN ('active', 'reserved') AND approval_status IN ('pending', 'approved', 'changes_requested');

-- 3. Extend CASUAL_OFFERS for buyer withdrawal & full history
ALTER TABLE public.casual_offers
  ADD COLUMN IF NOT EXISTS history JSONB NOT NULL DEFAULT '[]'::JSONB,
  ADD COLUMN IF NOT EXISTS withdrawn_at TIMESTAMPTZ;

ALTER TABLE public.casual_offers
  DROP CONSTRAINT IF EXISTS casual_offers_status_check;
ALTER TABLE public.casual_offers
  ADD CONSTRAINT casual_offers_status_check
  CHECK (status IN ('pending', 'countered', 'accepted', 'rejected', 'withdrawn'));

-- 4. RESALE TRANSACTIONS (Separate from 8-minute snack reservations)
CREATE TABLE IF NOT EXISTS public.resale_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id UUID NOT NULL REFERENCES public.casual_resale_listings(id) ON DELETE RESTRICT,
  seller_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  buyer_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  final_agreed_paise INTEGER NOT NULL CHECK (final_agreed_paise > 0),
  buyer_fee_paise INTEGER NOT NULL DEFAULT 0 CHECK (buyer_fee_paise = 0),
  one_time_seller_fee_paise INTEGER NOT NULL DEFAULT 0 CHECK (one_time_seller_fee_paise IN (0, 1900)),
  payment_method TEXT NOT NULL CHECK (payment_method IN ('cash', 'upi_pickup')),
  pickup_location TEXT NOT NULL,
  pickup_appointment TEXT NOT NULL,
  pickup_code_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'reserved'
    CHECK (status IN ('reserved', 'completed', 'cancelled')),
  cancellation_reason TEXT,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Prevent multiple buyers from reserving/completing the same unique item simultaneously
CREATE UNIQUE INDEX IF NOT EXISTS uq_resale_single_active_tx
  ON public.resale_transactions(listing_id)
  WHERE status IN ('reserved', 'completed');

-- 5. ONE-TIME SELLER TRANSACTION FEE LEDGER (Prevents duplicate ₹19 charges)
CREATE TABLE IF NOT EXISTS public.one_time_fee_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  listing_id UUID NOT NULL REFERENCES public.casual_resale_listings(id) ON DELETE RESTRICT,
  transaction_id UUID NOT NULL UNIQUE REFERENCES public.resale_transactions(id) ON DELETE RESTRICT,
  final_selling_price_paise INTEGER NOT NULL CHECK (final_selling_price_paise > 0),
  fee_paise INTEGER NOT NULL CHECK (fee_paise IN (0, 1900)),
  payment_status TEXT NOT NULL DEFAULT 'not_applicable'
    CHECK (payment_status IN ('not_applicable', 'pending_payment', 'pending_verification', 'verified', 'exempt', 'refunded')),
  is_exempt BOOLEAN NOT NULL DEFAULT FALSE,
  exemption_reason TEXT,
  payment_method TEXT CHECK (payment_method IN ('cash', 'upi_pickup')),
  verified_at TIMESTAMPTZ,
  verifying_admin_id UUID REFERENCES public.profiles(id),
  receipt_reference TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. PLATFORM EXPENSES (For net platform income calculation)
CREATE TABLE IF NOT EXISTS public.platform_expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
  recorded_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- ROW LEVEL SECURITY (RLS)
-- ============================================================================
ALTER TABLE public.resale_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.one_time_fee_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_expenses ENABLE ROW LEVEL SECURITY;

CREATE POLICY "resale_tx_participant_or_admin" ON public.resale_transactions
  FOR SELECT USING (
    buyer_id = auth.uid() OR
    seller_id = auth.uid() OR
    EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'super_admin')
  );

CREATE POLICY "onetime_fee_owner_or_admin" ON public.one_time_fee_records
  FOR SELECT USING (
    seller_id = auth.uid() OR
    EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'super_admin')
  );

CREATE POLICY "platform_expenses_admin_only" ON public.platform_expenses
  FOR ALL USING (
    EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'super_admin')
  );
