# PROJECT_REQUIREMENTS.md

> **Status:** Phase 6 Final Business Model (Supersedes all earlier conflicting pricing, commission, subscription, and resale rules)  
> **Temporary Brand Name:** `AK (Ammu Konu)` — centrally configurable via `src/config/brand.ts`.

---

## 1. Final Pricing Policy

**CUSTOMERS: FREE.**  
**RETAIL SELLERS: ₹49 ONE-TIME REGISTRATION AND MANAGEMENT FEE.**  
**ONE-TIME SELLERS: FREE REGISTRATION, FREE SALES BELOW ₹500, AND ₹19 FOR EACH COMPLETED SALE OF ₹500 OR ABOVE.**  
**ZERO MONTHLY SUBSCRIPTIONS. ZERO PERCENTAGE COMMISSION. ZERO ADDITIONAL BUYER CHARGES. MANDATORY ADMIN APPROVAL.**

### Account Types & Exact Fees
1. **Customer:** Free registration (`₹0`). Pays product price only (`₹0` platform, convenience, management, or payment charges).
2. **Retail Seller:** One-time `₹49` (`4900` paise) activation fee after admin approval and payment verification (Founders exempt). `₹0` monthly subscription, `0%` commission, `₹0` per-transaction fee (never charged `₹19`). Reactivations do not recharge `₹49`.
3. **One-Time Seller:** Free registration (`₹0`). Maximum **1 active listing** at a time (counting pending, approved, published, and reserved). `0%` percentage commission. Fixed transaction fee calculated **only after a successfully completed sale** on the final mutually agreed price:
   - `final_sale_price_paise < 50000` (`< ₹500`): `₹0`
   - `final_sale_price_paise >= 50000` (`>= ₹500`): `₹19` (`1900` paise)
   - Cancelled, rejected, expired, withdrawn, or unsuccessful transactions: `₹0`
   - Upgrading from One-Time Seller to Retail Seller requires separate admin approval and the one-time `₹49` retail activation fee while preserving all previous listings, sales history, and fee records.

---

## 2. Centralized Admin Approval & Security

Super Admin approval is mandatory for customer registrations, student verification, retail seller applications, one-time seller applications, retail upgrades, new stores, new product listings, resale listings, major product/photo modifications, price changes, pickup location changes, and suspended account reactivations. Self-approval, privilege escalation, unapproved ordering, unapproved publishing, duplicate `₹49`/`₹19` charges, and buyer-side platform fees are strictly blocked at backend and RLS layers.

---

## 3. Initial Retail Stores & Interactive Shopping UI

- **Biscuits Store (Room 130):** Bourbon 100g (`₹25`), Dark Fantasy Biscuits 80g (`₹25`), Oreo 125g (`₹35`).
- **Maggi Store (Room 527):** Maggi Single Unit (`₹15`), Maggi 6-Piece Pack (`₹95`).
- Preserves the layered transparent shopping bag, realistic hand drag-and-drop, curved click-to-add flight animations, 8-minute retail stock reservations, 7th-minute reminder, 4-digit pickup codes, and advanced integer-paise accounting.


---

## Phase 7 Superseding Updates (Dynamic Marketplace, OAuth, Profile Security & AK Champions)
- **Automatic Customer Registration:** First-time Google OAuth login automatically creates an approved `student_buyer` profile (`registrationStatus = 'approved'`, `studentVerified = true`). Manual customer registration approval gates are removed.
- **Built-In One-Time Seller Capability:** Any non-suspended authenticated customer can post at most 1 active resale listing. Listings `< ₹500` (`< 50000` paise) auto-publish immediately (`₹0` fee). Listings `≥ ₹500` (`≥ 50000` paise)—including price edits or negotiated offers crossing `₹500`—require Super Admin approval and incur a `₹19` fee only upon completed handover.
- **Independent Retail Seller CRUD:** Activated Retail Sellers (`₹49` verified or Founder) manage their own store's products (Add, Edit, Price, Stock, Image, Hide, Archive, Restore) without admin approval, strictly scoped to their assigned `store` and `store.assignedCategories`. Price edits record `product_price_history` and never alter historical `order_items`.
- **AK Champions Leaderboard:** Driven strictly by completed transactions (1 `buyer_checkout` per `parentOrderId`, skipping self-purchases and refunded/excluded events) with `weekly`, `monthly`, and `all_time` filters and user `leaderboardOptIn` / `leaderboardAlias` privacy controls.
- **Super Admin Control Centre:** Protected by `role = 'super_admin'`, supporting dynamic User suspension/reactivation, Category CRUD, Store creation & category assignment, Leaderboard moderation, and Fee verification.


---

## Phase 8 — Website-Only Architecture & Launch Gates
- **Website-Only Delivery:** AK operates exclusively as a responsive browser-based website accessed via a shared URL. No installable PWA, service workers, offline caching, App Store/Play Store builds, or mandatory background push infrastructure are used.
- **In-Website Notification Centre:** Order updates, 7-minute pickup reminders, and 8-minute reservation expiry alerts are delivered through the in-website notification centre while the website is open (unless a separately supported background delivery mechanism is configured later).
- **Pre-Launch Payment & Access Gate:** Real payment gateway processing and public launch remain disabled until required store permissions, payment eligibility, and security verification are complete.
