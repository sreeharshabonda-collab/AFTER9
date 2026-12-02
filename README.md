# AK (Ammu Konu) — Campus Self-Pickup Marketplace

**CUSTOMERS: FREE · GOOGLE OAUTH AUTO-REGISTRATION · RETAIL SELLERS: ₹49 ONE-TIME (INDEPENDENT CATEGORY-SCOPED CRUD) · ONE-TIME SELLERS: AUTO-PUBLISH < ₹500 (₹0) / ADMIN-APPROVED ≥ ₹500 (₹19 FEE ON COMPLETION) · AK CHAMPIONS LEADERBOARD**

## Overview
AK (Ammu Konu) is a website-only, responsive browser-based single-campus self-pickup marketplace built with React, TypeScript, Vite, Tailwind CSS, Motion, and Supabase/PostgreSQL. Customers access the full marketplace directly via a shared website URL without installing any app or PWA.

> **Notifications & Launch Note:** In-website notifications require the website to be open unless a separately supported background delivery mechanism is configured. Real payments and public launch remain disabled until required permissions, payment eligibility, and security verification are complete.

## Phase 7 Highlights
- **Automatic Customer Registration:** First-time Google OAuth sign-in provisions an approved `student_buyer` profile automatically.
- **Built-In One-Time Selling:** Any non-suspended authenticated customer can post 1 active resale listing. Listings `< ₹500` auto-publish at `₹0` fee; listings `≥ ₹500` require Super Admin approval and incur a `₹19` fee only on completed sale.
- **Dynamic Retail Seller Management:** Activated Retail Sellers independently add, edit, reprice, restock, hide, archive, and restore products within their assigned store and Super Admin-assigned categories—with zero admin approval delay.
- **AK Champions Leaderboard:** Weekly, Monthly, and All-Time rankings for Top Buyers, Top Retail Sellers, Top One-Time Sellers, and Popular Products, with opt-out and nickname privacy controls.
- **Super Admin Control Centre:** Manage users, categories, stores, category assignments, approvals, ₹49/₹19 fees, leaderboard moderation, and emergency closures from the UI. See [OWNER_SETUP.md](OWNER_SETUP.md) for deployment setup.

## Local Development
```bash
npm install
npm run dev       # Start local dev server (http://localhost:5173)
npm test          # Run Vitest suite
npm run typecheck # Run TypeScript compiler check
npm run build     # Build production bundle
```
