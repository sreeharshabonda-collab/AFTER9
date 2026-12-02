# ROLE & PERMISSIONS MATRIX — AK (Ammu Konu)

| Role | Access & Capabilities | Restrictions |
|---|---|---|
| **Unauthenticated Visitor** | Sees `LoginPage` (`Continue with Google`, Privacy & Terms) only | Cannot view protected marketplace pages, private pickup rooms, or seller/admin dashboards |
| **Customer (`student_buyer`)** | Auto-approved on first Google OAuth login; browse/buy (`₹0` buyer fee), view own orders/pickup codes, opt in/out of AK Champions, post 1 active One-Time resale listing (`< ₹500` auto-publishes at `₹0` fee; `≥ ₹500` requires admin approval & `₹19` on completed sale) | Cannot edit own `role`, `isSuspended`, or product prices; cannot mark own order paid/completed; max 1 active resale listing |
| **Retail Seller (`business_seller` / `founder`)** | Approved by Super Admin + `₹49` one-time fee (Founders exempt); independent product CRUD, stock/purchase recording, offline sales, and Business Portfolio within **assigned store & assigned categories only** | Cannot access or modify other stores, unassigned categories, or platform admin controls; `0%` commission, `₹0` monthly fee |
| **Suspended User (`isSuspended = true`)** | Restricted banner in Profile | Blocked from checkout, creating/editing resale listings, and profile updates |
| **Super Admin (`super_admin`)** | Marketplace-wide control: users, stores, categories, category assignments, `≥ ₹500` resale approvals, `₹49`/`₹19` fee verification, leaderboard moderation, complaints, audit logs, emergency closure | Assigned only via backend SQL on exact verified UUID + mandatory MFA |
