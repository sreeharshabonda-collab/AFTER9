-- ============================================================================
-- AK (Ammu Konu) — Phase 5 Advanced Accounting, Batch Costing,
-- Cash/UPI Ledgers, Offline Receivables (Appu), Refunds & BI
-- All monetary values stored strictly as integer paise.
-- ============================================================================

-- 1. Extend STORES with timezone & opening Cash/UPI balances
ALTER TABLE public.stores
  ADD COLUMN IF NOT EXISTS business_timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  ADD COLUMN IF NOT EXISTS opening_cash_paise INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS opening_upi_paise INTEGER NOT NULL DEFAULT 0;

-- 2. Extend INVENTORY_BATCHES with landed cost breakdown & invoice metadata
ALTER TABLE public.inventory_batches
  ADD COLUMN IF NOT EXISTS delivery_charge_paise INTEGER NOT NULL DEFAULT 0 CHECK (delivery_charge_paise >= 0),
  ADD COLUMN IF NOT EXISTS voucher_discount_paise INTEGER NOT NULL DEFAULT 0 CHECK (voucher_discount_paise >= 0),
  ADD COLUMN IF NOT EXISTS other_expense_paise INTEGER NOT NULL DEFAULT 0 CHECK (other_expense_paise >= 0),
  ADD COLUMN IF NOT EXISTS allocated_landed_cost_paise INTEGER NOT NULL DEFAULT 0 CHECK (allocated_landed_cost_paise >= 0),
  ADD COLUMN IF NOT EXISTS invoice_ref TEXT,
  ADD COLUMN IF NOT EXISTS receipt_url TEXT;

-- Extend inventory_movements for missing & return movements
ALTER TABLE public.inventory_movements
  DROP CONSTRAINT IF EXISTS inventory_movements_movement_type_check;
ALTER TABLE public.inventory_movements
  ADD CONSTRAINT inventory_movements_movement_type_check
  CHECK (movement_type IN (
    'seed', 'restock', 'reserve', 'release', 'sale', 'adjustment',
    'damage', 'expired_writeoff', 'missing', 'return', 'offline_sale'
  ));

-- 3. FINANCIAL LEDGER (Single auditable ledger; corrections via reversal_of_id)
CREATE TABLE IF NOT EXISTS public.financial_ledger (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id TEXT NOT NULL REFERENCES public.stores(id) ON DELETE RESTRICT,
  seller_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  entry_type TEXT NOT NULL CHECK (entry_type IN (
    'capital_contribution', 'purchase', 'online_sale', 'offline_sale',
    'cogs', 'operating_expense', 'cash_receipt', 'upi_receipt',
    'receivable_collection', 'inventory_loss', 'refund', 'return_reversal',
    'platform_fee_liability', 'owner_withdrawal', 'balance_adjustment'
  )),
  payment_method TEXT NOT NULL CHECK (payment_method IN ('cash', 'upi_pickup', 'non_cash')),
  amount_paise INTEGER NOT NULL CHECK (amount_paise >= 0),
  direction TEXT NOT NULL CHECK (direction IN ('credit', 'debit')),
  reference_type TEXT NOT NULL,
  reference_id TEXT NOT NULL,
  reversal_of_id UUID REFERENCES public.financial_ledger(id),
  notes TEXT,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_financial_ledger_store_date ON public.financial_ledger(store_id, occurred_at DESC);

-- 4. EXISTING OFFLINE RECEIVABLES (Appu — private to store owner)
CREATE TABLE IF NOT EXISTS public.offline_receivables (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id TEXT NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  seller_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  customer_identifier TEXT NOT NULL,
  original_date DATE NOT NULL,
  original_amount_paise INTEGER NOT NULL CHECK (original_amount_paise > 0),
  amount_received_paise INTEGER NOT NULL DEFAULT 0 CHECK (amount_received_paise >= 0 AND amount_received_paise <= original_amount_paise),
  outstanding_paise INTEGER GENERATED ALWAYS AS (original_amount_paise - amount_received_paise) STORED,
  settlement_date DATE,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.receivable_repayments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  receivable_id UUID NOT NULL REFERENCES public.offline_receivables(id) ON DELETE CASCADE,
  store_id TEXT NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  seller_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
  payment_method TEXT NOT NULL CHECK (payment_method IN ('cash', 'upi_pickup')),
  repaid_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. SALE REFUNDS & RETURNS (Prevents duplicate refunds via unique seller_order_id)
CREATE TABLE IF NOT EXISTS public.sale_refunds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id TEXT NOT NULL REFERENCES public.stores(id) ON DELETE RESTRICT,
  seller_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  seller_order_id UUID NOT NULL UNIQUE REFERENCES public.seller_orders(id) ON DELETE RESTRICT,
  refund_amount_paise INTEGER NOT NULL CHECK (refund_amount_paise > 0),
  cogs_reversed_paise INTEGER NOT NULL DEFAULT 0 CHECK (cogs_reversed_paise >= 0),
  payment_method TEXT NOT NULL CHECK (payment_method IN ('cash', 'upi_pickup')),
  reason TEXT NOT NULL,
  restock_returned BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- ROW LEVEL SECURITY (Strictly Store-Owner Scoped)
-- ============================================================================
ALTER TABLE public.financial_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.offline_receivables ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.receivable_repayments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sale_refunds ENABLE ROW LEVEL SECURITY;

CREATE POLICY "ledger_owner_only" ON public.financial_ledger
  FOR ALL USING (
    EXISTS (SELECT 1 FROM public.stores s WHERE s.id = store_id AND s.owner_id = auth.uid())
  );

CREATE POLICY "receivables_owner_only" ON public.offline_receivables
  FOR ALL USING (
    EXISTS (SELECT 1 FROM public.stores s WHERE s.id = store_id AND s.owner_id = auth.uid())
  );

CREATE POLICY "repayments_owner_only" ON public.receivable_repayments
  FOR ALL USING (
    EXISTS (SELECT 1 FROM public.stores s WHERE s.id = store_id AND s.owner_id = auth.uid())
  );

CREATE POLICY "refunds_owner_only" ON public.sale_refunds
  FOR ALL USING (
    EXISTS (SELECT 1 FROM public.stores s WHERE s.id = store_id AND s.owner_id = auth.uid())
  );
