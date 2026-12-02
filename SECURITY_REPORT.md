# SECURITY REPORT — AK (Ammu Konu)

## 1. Authentication & Session Security
- **Google OAuth (`src/lib/supabase.ts`):** Uses Supabase `signInWithOAuth({ provider: 'google' })` with minimal scopes (`openid email profile`), `prompt: 'select_account'`, and safe same-origin redirect (`window.location.origin + '/'`). Never stores passwords or requests Gmail access.
- **First-Visit Gate (`src/pages/LoginPage.tsx`, `src/App.tsx`):** Unauthenticated production visitors see only the Google Sign-In screen.
- **Demo Removal (`src/pages/ProfilePage.tsx`):** `Switch Demo Account` and `Reset Demo` are strictly gated to `import.meta.env.DEV && !isSupabaseConfigured`.

## 2. Authorization & Database RLS (`supabase/migrations/0008` & `0009`)
- **Super Admin:** Enforced via `role = 'super_admin'` in PostgreSQL RLS and `assertSuperAdmin()` in `MarketplaceEngine` (never frontend email comparisons).
- **Profile Privilege Escalation Guard:** `protect_profile_privileged_columns()` trigger in `0009_phase9_security_hardening.sql` blocks non-super-admins from altering `role`, `is_suspended`, `student_verified`, `registration_status`, or `owned_store_id`.
- **Store & Category Isolation:** `assertStoreOwner()` + `store.assignedCategories` prevent cross-store and unassigned-category writes.
- **Price & Pickup Tampering:** Checkout totals use authoritative backend product prices; pickup completion requires assigned seller + valid single-use 4-digit code (5-attempt lockout).

## 3. Dependency Vulnerability Scan
- `npm audit --omit=dev`: **0 vulnerabilities** (`PASS`).
