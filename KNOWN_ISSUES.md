# KNOWN ISSUES & LIMITATIONS — AK (Ammu Konu)

1. **Remote Supabase `.env` Not Configured (Blocker for Live Auth/DB):** `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` are not set in the local workspace, so remote Google OAuth login, live PostgreSQL persistence, and RLS policies (`0008`–`0009`) have not been executed against a live Supabase project.
2. **In-Website Notifications Only:** Order updates, 7-minute reminders, and 8-minute expiry alerts display inside the website while it is open. Background delivery when the browser tab is closed is not configured.
3. **Server-Side Cron for 8-Minute Expiry:** Client-side `runMaintenanceTick` handles local/session ticks; production deployment must also enable `pg_cron` or a Supabase Edge Function for `expire_stale_reservations` so reservations expire even when all browser tabs close.
4. **Live Payments Disabled:** Cash on Pickup / UPI at Pickup are simulated only; no live payment gateway is enabled.
5. **Campus Membership Verification:** Google OAuth verifies Google identity, not college enrollment; campus domain restriction or student verification remains a pre-launch policy gate.
