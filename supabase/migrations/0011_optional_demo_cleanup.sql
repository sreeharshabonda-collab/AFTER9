-- ============================================================================
-- AK (Ammu Konu) — Optional Demo Placeholder Cleanup (DO NOT RUN UNTIL VERIFIED)
-- Separated from 0010 MFA/RLS migration. Checks all foreign-key dependencies
-- before deleting any @ak.local dev placeholder account.
-- ============================================================================

-- Step A (Read-Only Dependency Audit): Run this first to see which @ak.local
-- accounts still own stores or have order/ledger references.
SELECT
  p.id,
  p.campus_email,
  (SELECT COUNT(*) FROM public.stores s WHERE s.owner_id = p.id) AS store_refs,
  (SELECT COUNT(*) FROM public.orders o WHERE o.customer_id = p.id) AS order_refs,
  (SELECT COUNT(*) FROM public.seller_orders so WHERE so.seller_id = p.id OR so.customer_id = p.id) AS seller_order_refs,
  (SELECT COUNT(*) FROM public.inventory_movements im WHERE im.actor_id = p.id) AS movement_refs,
  (SELECT COUNT(*) FROM public.financial_ledger fl WHERE fl.seller_id = p.id) AS ledger_refs,
  (SELECT COUNT(*) FROM public.offline_sales os WHERE os.seller_id = p.id) AS offline_sale_refs,
  (SELECT COUNT(*) FROM public.audit_logs al WHERE al.actor_id = p.id) AS audit_refs
FROM public.profiles p
WHERE p.campus_email LIKE '%@ak.local';

-- Step B (Guarded Cleanup): Only deletes @ak.local placeholders with ZERO references.
-- Preserves maggi-store placeholder until Nokia's real Google UUID is assigned.
DELETE FROM public.profiles p
WHERE p.campus_email LIKE '%@ak.local'
  AND NOT EXISTS (SELECT 1 FROM public.stores s WHERE s.owner_id = p.id)
  AND NOT EXISTS (SELECT 1 FROM public.orders o WHERE o.customer_id = p.id)
  AND NOT EXISTS (SELECT 1 FROM public.seller_orders so WHERE so.seller_id = p.id OR so.customer_id = p.id)
  AND NOT EXISTS (SELECT 1 FROM public.inventory_movements im WHERE im.actor_id = p.id)
  AND NOT EXISTS (SELECT 1 FROM public.financial_ledger fl WHERE fl.seller_id = p.id)
  AND NOT EXISTS (SELECT 1 FROM public.offline_sales os WHERE os.seller_id = p.id)
  AND NOT EXISTS (SELECT 1 FROM public.seller_applications sa WHERE sa.applicant_id = p.id)
  AND NOT EXISTS (SELECT 1 FROM public.seller_activation_records sar WHERE sar.applicant_id = p.id)
  AND NOT EXISTS (SELECT 1 FROM public.platform_activation_ledger pal WHERE pal.applicant_id = p.id)
  AND NOT EXISTS (SELECT 1 FROM public.approval_requests ar WHERE ar.applicant_id = p.id)
  AND NOT EXISTS (SELECT 1 FROM public.audit_logs al WHERE al.actor_id = p.id)
  AND NOT EXISTS (SELECT 1 FROM public.complaints c WHERE c.reporter_id = p.id)
  AND NOT EXISTS (SELECT 1 FROM public.resale_transactions rt WHERE rt.seller_id = p.id OR rt.buyer_id = p.id)
  AND NOT EXISTS (SELECT 1 FROM public.one_time_fee_records otf WHERE otf.seller_id = p.id)
  AND NOT EXISTS (SELECT 1 FROM public.platform_expenses pe WHERE pe.recorded_by = p.id)
  AND NOT EXISTS (SELECT 1 FROM public.product_price_history pph WHERE pph.changed_by = p.id)
  AND NOT EXISTS (SELECT 1 FROM public.leaderboard_events le WHERE le.actor_id = p.id)
  AND NOT EXISTS (SELECT 1 FROM public.product_requests pr WHERE pr.requester_id = p.id);

DELETE FROM auth.users u
WHERE u.email LIKE '%@ak.local'
  AND NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = u.id);
