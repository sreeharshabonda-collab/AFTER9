# ROADMAP.md

> **Project:** AK (Ammu Konu) — Website-Only Campus Marketplace  
> **Architecture:** Responsive Browser Website (No PWA, No Installable Mobile App, No Service Workers)  
> **Policy:** Customers Free (Google OAuth Auto-Registration) • Retail Sellers ₹49 One-Time (Independent Category-Scoped CRUD) • One-Time Sellers Free & Auto-Publish (< ₹500) / Admin-Approved & ₹19 (>= ₹500) • Zero Subscriptions • Zero % Commission.

---

## Completed Phases
- **Phase 1:** Architecture, Design System & Customer Homepage
- **Phase 2:** Interactive Layered Transparent Shopping Bag, Hand Drag-and-Drop & Real Product Cutouts
- **Phase 3:** Persistent Database, 8-Minute Atomic Reservations & 4-Digit Pickup Verification
- **Phase 4:** Retail Seller Portal, Bulk Outer-Pack Conversion & Offline Sales
- **Phase 5:** Advanced Integer-Paise Accounting, FEFO Batch Costing, Appu Receivables, BI & CSV/Printable Reports
- **Phase 6:** Retail (`₹49` one-time) & One-Time Seller (`₹0` < ₹500 / `₹19` >= ₹500) System, Structured Price Negotiation & Platform Income Ledger
- **Phase 7:** Complete Dynamic Marketplace Management — Google OAuth Auto-Registration, Profile Security, Independent Category-Scoped Retail Product CRUD, `< ₹500` Auto-Published One-Time Selling, AK Champions Leaderboard & Super Admin Control Centre
- **Phase 8 (Current):** Website-Only Cleanup, Bundle Splitting (`React.lazy` + `manualChunks`), In-Website Notification Centre Documentation, Button/Form/Accessibility Audit & Security Regression Suite

## Pre-Launch Checklist (Before Enabling Live Public Access / Real Payments)
- [ ] Configure `.env` with live Supabase project & Google OAuth credentials (see `OWNER_SETUP.md`)
- [ ] Apply all SQL migrations (`0001`–`0008`) and verify RLS policies in Supabase
- [ ] Bootstrap the Super Admin UUID and verify store/category permissions
- [ ] Keep real payment gateways and public launch disabled until permissions, payment eligibility, and security verification are complete
- **Note on Notifications:** In-website notifications (order updates, 7-minute reminders, 8-minute expiry alerts) require the website to be open unless a separately supported background delivery mechanism is configured.
