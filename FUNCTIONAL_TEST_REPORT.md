# FUNCTIONAL TEST REPORT — AK (Ammu Konu)

| Area | Test File / Verification | Status | Notes |
|---|---|---|---|
| **Shopping Bag Quantity & Checkout** | `bagQuantityRegression.test.ts` + Live Browser (`1440×900`) | **PASS** | 1 click = 1 unit (`₹25` → `₹50` → `₹75` → `-1` = `₹50` → +Oreo = `₹85`), persisted on reload |
| **8-Min Reservation & 7-Min Reminder** | `marketplaceEngine.test.ts`, `phase8WebsiteSecurity.test.ts` | **PASS** | Atomic reservations, multi-store split, oversell prevention, lazy tick expiry & in-website notifications |
| **Retail Seller Portal & Category Scoping** | `sellerPortal.test.ts`, `phase7DynamicMarketplace.test.ts` | **PASS** | Independent CRUD within assigned store & categories, `₹49` activation, price history |
| **One-Time Seller Thresholds (`₹500` / `₹19`)** | `phase6RetailAndOneTime.test.ts`, `phase8WebsiteSecurity.test.ts` | **PASS** | `< ₹500` auto-publishes (`₹0` fee); `≥ ₹500` edits/offers require admin approval (`₹19` on completion, `₹0` on cancel) |
| **AK Champions Leaderboard** | `phase7DynamicMarketplace.test.ts` | **PASS** | Excludes self-purchases, pending/refunded orders; respects `leaderboardOptIn` & aliases |
| **TypeScript & Production Bundle** | `tsc --noEmit` & `vite build` | **PASS** | 0 TS errors; chunked website-only build |
| **Remote Supabase OAuth & RLS SQL** | `0008` / `0009` migrations | **BLOCKED** | `.env` not configured in workspace |
