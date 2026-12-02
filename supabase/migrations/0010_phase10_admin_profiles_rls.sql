-- ============================================================================
-- AK (Ammu Konu) — Phase 10: Admin Profiles RLS & Mandatory MFA Enforcement
-- Least-privilege SECURITY DEFINER helper with mandatory aal2 MFA for super_admin.
-- Demo account cleanup is intentionally separated into 0011_optional_demo_cleanup.sql.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.is_super_admin_user()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = auth.uid()
      AND p.role = 'super_admin'
      AND p.is_suspended = FALSE
      AND COALESCE(auth.jwt()->>'aal', 'aal1') = 'aal2'
  );
$$;

REVOKE ALL ON FUNCTION public.is_super_admin_user() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_super_admin_user() FROM anon;
GRANT EXECUTE ON FUNCTION public.is_super_admin_user() TO authenticated;

DROP POLICY IF EXISTS "profiles_select_admin" ON public.profiles;
CREATE POLICY "profiles_select_admin" ON public.profiles
  FOR SELECT USING (public.is_super_admin_user());
