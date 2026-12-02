-- ============================================================================
-- AK (Ammu Konu) — Phase 10: Operation-Specific RLS Hardening, MFA Enforcement
-- Across All Admin Policies, RPC Grants & Free One-Time Resale Policy
-- ============================================================================

-- 1. Ensure is_super_admin_user() enforces role = 'super_admin', active, and aal2 MFA
CREATE OR REPLACE FUNCTION public.is_super_admin_user()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = auth.uid()
      AND p.role = 'super_admin'
      AND p.is_suspended = FALSE
      AND COALESCE(auth.jwt()->>'aal', 'aal1') = 'aal2'
  );
$$;

REVOKE ALL ON FUNCTION public.is_super_admin_user() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_super_admin_user() TO authenticated;

-- 2. Replace broad FOR ALL policies with operation-specific SELECT/INSERT/UPDATE/DELETE

-- 2a. categories
DROP POLICY IF EXISTS "categories_read_all" ON public.categories;
DROP POLICY IF EXISTS "categories_admin_write" ON public.categories;

CREATE POLICY "categories_select_auth" ON public.categories
  FOR SELECT TO authenticated USING (TRUE);
CREATE POLICY "categories_admin_insert" ON public.categories
  FOR INSERT TO authenticated WITH CHECK (public.is_super_admin_user());
CREATE POLICY "categories_admin_update" ON public.categories
  FOR UPDATE TO authenticated USING (public.is_super_admin_user()) WITH CHECK (public.is_super_admin_user());
CREATE POLICY "categories_admin_delete" ON public.categories
  FOR DELETE TO authenticated USING (public.is_super_admin_user());

-- 2b. store_categories
DROP POLICY IF EXISTS "store_categories_read_all" ON public.store_categories;
DROP POLICY IF EXISTS "store_categories_admin_write" ON public.store_categories;

CREATE POLICY "store_categories_select_auth" ON public.store_categories
  FOR SELECT TO authenticated USING (TRUE);
CREATE POLICY "store_categories_admin_insert" ON public.store_categories
  FOR INSERT TO authenticated WITH CHECK (public.is_super_admin_user());
CREATE POLICY "store_categories_admin_update" ON public.store_categories
  FOR UPDATE TO authenticated USING (public.is_super_admin_user()) WITH CHECK (public.is_super_admin_user());
CREATE POLICY "store_categories_admin_delete" ON public.store_categories
  FOR DELETE TO authenticated USING (public.is_super_admin_user());

-- 2c. platform_expenses (admin-only per operation)
DROP POLICY IF EXISTS "platform_expenses_admin_only" ON public.platform_expenses;

CREATE POLICY "platform_expenses_admin_select" ON public.platform_expenses
  FOR SELECT TO authenticated USING (public.is_super_admin_user());
CREATE POLICY "platform_expenses_admin_insert" ON public.platform_expenses
  FOR INSERT TO authenticated WITH CHECK (public.is_super_admin_user());
CREATE POLICY "platform_expenses_admin_update" ON public.platform_expenses
  FOR UPDATE TO authenticated USING (public.is_super_admin_user()) WITH CHECK (public.is_super_admin_user());
CREATE POLICY "platform_expenses_admin_delete" ON public.platform_expenses
  FOR DELETE TO authenticated USING (public.is_super_admin_user());

-- 2d. seller_applications (prevent applicant self-approval!)
DROP POLICY IF EXISTS "seller_apps_own_or_admin" ON public.seller_applications;

CREATE POLICY "seller_apps_select_own_or_admin" ON public.seller_applications
  FOR SELECT TO authenticated
  USING (applicant_id = auth.uid() OR public.is_super_admin_user());

CREATE POLICY "seller_apps_insert_own_pending" ON public.seller_applications
  FOR INSERT TO authenticated
  WITH CHECK (
    applicant_id = auth.uid()
    AND status IN ('draft', 'pending_approval')
    AND reviewed_by IS NULL
    AND reviewed_at IS NULL
  );

CREATE POLICY "seller_apps_update_admin_only" ON public.seller_applications
  FOR UPDATE TO authenticated
  USING (public.is_super_admin_user())
  WITH CHECK (public.is_super_admin_user());

CREATE POLICY "seller_apps_delete_admin_only" ON public.seller_applications
  FOR DELETE TO authenticated
  USING (public.is_super_admin_user());

-- 3. Upgrade remaining admin SELECT policies to require aal2 MFA (public.is_super_admin_user())
DROP POLICY IF EXISTS "audit_logs_admin_only" ON public.audit_logs;
CREATE POLICY "audit_logs_admin_only" ON public.audit_logs
  FOR SELECT TO authenticated USING (public.is_super_admin_user());

DROP POLICY IF EXISTS "activation_ledger_admin_only" ON public.platform_activation_ledger;
CREATE POLICY "activation_ledger_admin_only" ON public.platform_activation_ledger
  FOR SELECT TO authenticated USING (public.is_super_admin_user());

DROP POLICY IF EXISTS "cust_reg_own_or_admin" ON public.customer_registrations;
CREATE POLICY "cust_reg_own_or_admin" ON public.customer_registrations
  FOR SELECT TO authenticated USING (user_id = auth.uid() OR public.is_super_admin_user());

DROP POLICY IF EXISTS "activation_own_or_admin" ON public.seller_activation_records;
CREATE POLICY "activation_own_or_admin" ON public.seller_activation_records
  FOR SELECT TO authenticated USING (applicant_id = auth.uid() OR public.is_super_admin_user());

DROP POLICY IF EXISTS "approval_requests_own_or_admin" ON public.approval_requests;
CREATE POLICY "approval_requests_own_or_admin" ON public.approval_requests
  FOR SELECT TO authenticated USING (applicant_id = auth.uid() OR public.is_super_admin_user());

DROP POLICY IF EXISTS "product_revisions_owner_or_admin" ON public.product_revisions;
CREATE POLICY "product_revisions_owner_or_admin" ON public.product_revisions
  FOR SELECT TO authenticated USING (seller_id = auth.uid() OR public.is_super_admin_user());

DROP POLICY IF EXISTS "casual_listings_approved_or_owner" ON public.casual_resale_listings;
CREATE POLICY "casual_listings_approved_or_owner" ON public.casual_resale_listings
  FOR SELECT TO authenticated USING (
    (approval_status = 'approved' AND listing_status = 'active')
    OR seller_id = auth.uid()
    OR public.is_super_admin_user()
  );

DROP POLICY IF EXISTS "complaints_own_or_admin" ON public.complaints;
CREATE POLICY "complaints_own_or_admin" ON public.complaints
  FOR SELECT TO authenticated USING (reporter_id = auth.uid() OR public.is_super_admin_user());

DROP POLICY IF EXISTS "resale_tx_participant_or_admin" ON public.resale_transactions;
CREATE POLICY "resale_tx_participant_or_admin" ON public.resale_transactions
  FOR SELECT TO authenticated USING (buyer_id = auth.uid() OR seller_id = auth.uid() OR public.is_super_admin_user());

DROP POLICY IF EXISTS "onetime_fee_owner_or_admin" ON public.one_time_fee_records;
CREATE POLICY "onetime_fee_owner_or_admin" ON public.one_time_fee_records
  FOR SELECT TO authenticated USING (seller_id = auth.uid() OR public.is_super_admin_user());

-- 4. Revoke direct INSERT/UPDATE on payment/activation/audit tables from authenticated
-- (forces all activation & fee mutations through SECURITY DEFINER / admin-only paths)
REVOKE INSERT, UPDATE, DELETE ON public.seller_activation_records FROM authenticated, anon;
REVOKE INSERT, UPDATE, DELETE ON public.platform_activation_ledger FROM authenticated, anon;
REVOKE INSERT, UPDATE, DELETE ON public.one_time_fee_records FROM authenticated, anon;
REVOKE INSERT, UPDATE, DELETE ON public.payment_records FROM authenticated, anon;
REVOKE INSERT, UPDATE, DELETE ON public.audit_logs FROM authenticated, anon;

-- Lock background maintenance RPCs to service_role/postgres only
REVOKE ALL ON FUNCTION public.rpc_expire_stale_reservations() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rpc_trigger_seventh_minute_reminders() FROM PUBLIC, anon, authenticated;

-- 5. Update one-time seller fee function to free resale policy (₹0; preserves historical rows)
CREATE OR REPLACE FUNCTION public.fn_calculate_one_time_seller_fee(p_final_price_paise INTEGER)
RETURNS INTEGER
LANGUAGE plpgsql
IMMUTABLE
AS $$
BEGIN
  IF p_final_price_paise IS NULL OR p_final_price_paise < 0 THEN
    RAISE EXCEPTION 'Invalid final sale price in paise';
  END IF;
  RETURN 0; -- Free resale policy
END;
$$;
