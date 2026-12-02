# AK (Ammu Konu) — Owner & Super Admin Setup Guide

This guide explains how to configure Supabase Google OAuth, apply database migrations, bootstrap the initial Super Admin account, and operate the AK Campus Marketplace without editing source code.

## 1. Environment Variables

Create a `.env` file in the project root (never commit `.env` to Git):

```env
VITE_SUPABASE_URL=https://your-project-ref.supabase.co
VITE_SUPABASE_ANON_KEY=your-supabase-anon-key
```

## 2. Database Migrations

Apply all SQL migrations in `supabase/migrations/` in order (`0001` through `0008_phase7_dynamic_marketplace.sql`) via the Supabase SQL Editor or Supabase CLI (`supabase db push`).

Migration `0008_phase7_dynamic_marketplace.sql` configures:
- Automatic `student_buyer` profile creation on first Google OAuth login (`handle_new_auth_user()` trigger)
- Dynamic `categories` & `store_categories` authorization tables
- `product_price_history` audit trail
- `leaderboard_events` for AK Champions
- `product_requests` for student item requests
- Row Level Security (RLS) policies protecting profiles, stores, categories, and `super_admin` actions

## 3. Google OAuth Configuration (Supabase Auth)

1. In Google Cloud Console, create an OAuth 2.0 Web Client.
2. Add your Supabase callback URL (`https://<project-ref>.supabase.co/auth/v1/callback`) to Authorized Redirect URIs.
3. In Supabase Dashboard → **Authentication → Providers → Google**, enable Google and paste the Client ID and Client Secret.
4. Under **Authentication → URL Configuration**, add your production domain and `http://localhost:5173` to Redirect URLs.

## 4. Bootstrapping the Super Admin

1. Sign in once with your owner Google account so your profile row is created in `public.profiles`.
2. In the Supabase SQL Editor (service role), promote your exact user UUID:
   ```sql
   UPDATE public.profiles
   SET role = 'super_admin'
   WHERE id = '<YOUR-AUTH-USER-UUID>';
   ```
3. Never hardcode admin emails or role checks in frontend code; all admin privileges are enforced via `role = 'super_admin'` in PostgreSQL RLS and server-side checks.

## 5. Daily Operations via Super Admin Dashboard

Once signed in as `super_admin`:
- **All Users:** Suspend/reactivate accounts, revoke seller permissions, or view user profiles.
- **Categories & Stores:** Create categories, toggle active status, create retail stores, assign store owners, and assign authorized categories to each store.
- **Approvals & Fees:** Verify ₹49 Retail Seller activation fees, ₹19 One-Time Seller fees (for completed sales ≥ ₹500), and approve/reject One-Time listings priced ≥ ₹500.
- **AK Champions:** Toggle leaderboard categories (`Top Buyers`, `Top Retail Sellers`, `Top One-Time Sellers`, `Popular Products`) or hide/exclude entries.
