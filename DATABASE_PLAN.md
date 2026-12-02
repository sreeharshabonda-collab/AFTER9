# DATABASE_PLAN.md

> **Target Engine:** PostgreSQL (Supabase)  
> **Monetary Precision:** Integer paise (`1 INR = 100 paise`) across all tables.

---

## Migrations
1. `0001_phase3_core_schema.sql` — Core tables, stock constraints, and RLS.
2. `0002_phase3_atomic_rpcs.sql` — Atomic reservation, 8m expiry, 7m reminder, cancellation, and pickup verification RPCs.
3. `0003_dev_seed.sql` — 2 initial retail stores (`Biscuits Store — Room 130`, `Maggi Store — Room 527`) and 5 products.
4. `0004_phase4_seller_portal.sql` — `seller_applications`, `offline_sales`, `seller_expenses`, and batch/store extensions.
5. `0005_phase5_accounting_bi.sql` — `financial_ledger`, `offline_receivables`, `receivable_repayments`, `sale_refunds`.
6. `0006_master_update_governance.sql` — `customer_registrations`, `seller_activation_records`, `platform_activation_ledger`, `approval_requests`, `product_revisions`, `casual_resale_listings`, `casual_offers`, `complaints`, `marketplace_settings`.
7. `0007_phase6_retail_and_onetime.sql` — `fn_calculate_one_time_seller_fee(INTEGER)`, `resale_transactions`, `one_time_fee_records`, `platform_expenses`, and offer/listing extensions.


---

## Phase 7 Schema Additions (`supabase/migrations/0008_phase7_dynamic_marketplace.sql`)
- `handle_new_auth_user()` trigger on `auth.users` for automatic `student_buyer` profile provisioning
- `categories` & `store_categories` for Super Admin dynamic category management and store category scoping
- `product_price_history` for immutable retail price change tracking
- `leaderboard_events` for verified transaction-driven AK Champions rankings
- `product_requests` for student campus item requests
- RLS policies restricting profile updates, store/category writes, and `super_admin` operations
