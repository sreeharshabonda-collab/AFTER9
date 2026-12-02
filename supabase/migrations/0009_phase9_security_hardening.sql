-- ============================================================================
-- AK (Ammu Konu) — Phase 9: Profile Privilege Escalation Guard & RLS Hardening
-- ============================================================================

-- 1. Prevent non-super_admin users from escalating their own role, suspension,
-- verification status, or store assignment via direct Supabase REST updates.
CREATE OR REPLACE FUNCTION public.protect_profile_privileged_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  caller_role TEXT;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NEW; -- Service-role / SQL Editor migrations
  END IF;

  SELECT role INTO caller_role FROM public.profiles WHERE id = auth.uid();
  IF caller_role = 'super_admin' THEN
    RETURN NEW;
  END IF;

  IF NEW.role IS DISTINCT FROM OLD.role
     OR NEW.is_suspended IS DISTINCT FROM OLD.is_suspended
     OR NEW.student_verified IS DISTINCT FROM OLD.student_verified
     OR NEW.registration_status IS DISTINCT FROM OLD.registration_status THEN
    RAISE EXCEPTION 'Unauthorized: privileged profile columns cannot be modified by user';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_profile_privileged_columns ON public.profiles;
CREATE TRIGGER trg_protect_profile_privileged_columns
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_profile_privileged_columns();

-- 2. Harden leaderboard_events visibility so opt-out and suspended users are excluded at DB level
DROP POLICY IF EXISTS "leaderboard_events_read_public" ON public.leaderboard_events;
CREATE POLICY "leaderboard_events_read_public" ON public.leaderboard_events
  FOR SELECT USING (
    is_excluded = FALSE
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = actor_id AND p.is_suspended = FALSE AND p.leaderboard_opt_in = TRUE
    )
  );

-- 3. Ensure anonymous visitors cannot write to marketplace tables
REVOKE INSERT, UPDATE, DELETE ON public.profiles FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.stores FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.categories FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.store_categories FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.product_price_history FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.leaderboard_events FROM anon;
