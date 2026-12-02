# AFTER9 — Authoritative Database Schema & Migration Inventory

> **Important:** Never rerun or delete historical migrations (`0001`–`0013`). All schema changes must be forward-only.

## 1. Active Schema & Migration Lineage

| Migration | Status | Purpose / Notes |
|---|---|---|
| `0001_phase3_core_schema.sql` | Applied | Core tables (`profiles`, `stores`, `products`, `inventory_batches`, `inventory_movements`, `carts`, `cart_items`, `orders`, `seller_orders`, `order_items`, `stock_reservations`, `pickup_verifications`, `pickup_code_secrets`, `payment_records`, `notifications`, `audit_logs`) & initial RLS. |
| `0002_phase3_atomic_rpcs.sql` | Applied (Superseded in part) | Initial `rpc_expire_stale_reservations`, `rpc_trigger_seventh_minute_reminders`, `rpc_confirm_order` (superseded by `0015`), `rpc_get_my_pickup_code` & `rpc_cancel_seller_order` (superseded by `0013`), `rpc_complete_seller_order` (superseded by `0013` → `0015`). |
| `0003_dev_seed.sql` | Dev Seed Only | **Warning:** `inventory_batches` insert has no `ON CONFLICT`; rerunning duplicates `DEV-TEST-BATCH-01`. |
| `0004_phase4_seller_portal.sql` | Applied | `seller_applications`, `offline_sales`, `seller_expenses`, `monthly_billing_snapshots`, `rpc_seller_record_offline_sale`, store/product columns (`pickup_room`, `operating_hours`, `approval_status`, `low_stock_threshold`, `is_archived`, `category`). |
| `0005_phase5_accounting_bi.sql` | Applied | `financial_ledger`, `offline_receivables`, `receivable_repayments`, `sale_refunds`, `inventory_movements` constraint update. (No internal duplication.) |
| `0006_master_update_governance.sql` | Applied | `customer_registrations`, `seller_activation_records`, `platform_activation_ledger`, `approval_requests`, `product_revisions`, `casual_resale_listings`, `casual_offers`, `complaints`, `marketplace_settings`. |
| `0007_phase6_retail_and_onetime.sql` | Applied (Fee superseded) | `resale_transactions`, `one_time_fee_records`, `platform_expenses`. **Note:** `fn_calculate_one_time_seller_fee()` returned `1900` here and was superseded by `0012` (`0`). |
| `0008_phase7_dynamic_marketplace.sql` | Applied | `categories`, `store_categories`, `product_price_history`, `leaderboard_events`, `product_requests`, `handle_new_auth_user()` trigger, `leaderboard_opt_in DEFAULT TRUE`. |
| `0009_phase9_security_hardening.sql` | Applied | `protect_profile_privileged_columns()` trigger, `leaderboard_events_read_public` RLS, `anon` revokes. |
| `0010_phase10_admin_profiles_rls.sql` | Applied (Upgraded) | Initial `is_super_admin_user()` (`aal2` MFA) + `profiles_select_super_admin`. |
| `0011_optional_demo_cleanup.sql` | Optional / Unapplied | Read-only dependency audit + guarded `@ak.local` placeholder cleanup. |
| `0012_phase10_rls_and_free_resale.sql` | Applied | Hardened `is_super_admin_user()`, upgraded admin RLS policies to require `aal2`, revoked direct writes on `payment_records`/`audit_logs`/activation tables, replaced `fn_calculate_one_time_seller_fee()` with `0` (free resale). |
| `0013_biscuits_store_owner_and_pin_hardening.sql` | Applied | Assigned `biscuits-store` (`founder`) to `b9484893-2835-40e1-a2a1-73ce91d102fd`; hardened `rpc_get_my_pickup_code`, `rpc_cancel_seller_order`, `rpc_complete_seller_order`; updated `seller_orders`/`order_items`/`stock_reservations`/`payment_records` RLS to current `stores.owner_id`. |
| `0014_authenticated_table_grants_and_cart_rls.sql` | Minimal Cart Fix Applied; Full Seller/Admin RPCs Pending | Minimal `carts`/`cart_items` `GRANT`s executed in live DB; full `0014` also adds 12 Seller/Admin RPCs and preserves `notifications`/`inventory_*`/`audit_logs` `SELECT` grants. |
| `0015_pgcrypto_extensions_schema_fix.sql` | **Pending Manual Execution** | Qualifies `extensions.gen_random_bytes(4)`, `extensions.crypt(...)`, `extensions.gen_salt('bf')` in `rpc_confirm_order` and `rpc_complete_seller_order`. |

## 2. Authoritative Active RPCs & Guards
- `public.is_super_admin_user()` (`0012`): checks `auth.uid()`, `role = 'super_admin'`, `is_suspended = FALSE`, `auth.jwt() ->> 'aal' = 'aal2'`.
- `public.rpc_confirm_order(TEXT, TEXT)` (`0015`): `SECURITY DEFINER`, `extensions.gen_random_bytes(4)` + `extensions.crypt`/`gen_salt`, customer-scoped idempotency, `FOR UPDATE OF p`.
- `public.rpc_get_my_pickup_code(UUID)` (`0013`): customer-only (`customer_id = auth.uid()`), non-suspended.
- `public.rpc_complete_seller_order(UUID, TEXT, TEXT, TEXT)` (`0015`): current `stores.owner_id = auth.uid()`, `aal2` MFA if `super_admin`, `extensions.crypt`, persistent 5-attempt / 15-min lockout via structured JSONB.
- `public.rpc_cancel_seller_order(UUID)` (`0013`): customer or current `stores.owner_id`, releases `reserved_stock`.
- `public.rpc_seller_record_offline_sale(...)` (`0004`): current `stores.owner_id`, protects `reserved_stock`.
- `public.rpc_expire_stale_reservations()` & `public.rpc_trigger_seventh_minute_reminders()` (`0002`, locked down in `0012` from direct client execution).
