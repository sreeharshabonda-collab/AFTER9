-- ============================================================================
-- AK (Ammu Konu) — Phase 7: Dynamic Marketplace, Google OAuth Profiles,
-- Store-Category Permissions, Product Price History & AK Champions Leaderboard
-- ============================================================================

-- 1. Update PROFILES for automatic Google OAuth customer registration & leaderboard privacy
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS avatar_url TEXT,
  ADD COLUMN IF NOT EXISTS is_suspended BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS suspension_reason TEXT,
  ADD COLUMN IF NOT EXISTS leaderboard_opt_in BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS leaderboard_alias TEXT;

-- Remove obsolete pending customer approval default: new Google sign-ins are approved customers
ALTER TABLE public.profiles
  ALTER COLUMN registration_status SET DEFAULT 'approved',
  ALTER COLUMN student_verified SET DEFAULT TRUE;

-- Automatic profile creation on Supabase Google OAuth sign-up (1 UUID = 1 persistent identity)
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (
    id, display_name, campus_email, avatar_url, role, student_verified, registration_status
  ) VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', SPLIT_PART(NEW.email, '@', 1)),
    NEW.email,
    NEW.raw_user_meta_data->>'avatar_url',
    'student_buyer',
    TRUE,
    'approved'
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user();

-- 2. DYNAMIC CATEGORIES & STORE-CATEGORY PERMISSIONS
CREATE TABLE IF NOT EXISTS public.categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  icon_name TEXT NOT NULL DEFAULT 'package',
  image_url TEXT,
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.store_categories (
  store_id TEXT NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  category_id TEXT NOT NULL REFERENCES public.categories(id) ON DELETE CASCADE,
  assigned_by UUID REFERENCES public.profiles(id),
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (store_id, category_id)
);

-- Seed initial dynamic categories & assign to Biscuits Store & Maggi Store
INSERT INTO public.categories (id, name, icon_name, is_enabled)
VALUES
  ('biscuits', 'Biscuits & Cookies', 'cookie', TRUE),
  ('noodles', 'Instant Noodles', 'utensils', TRUE),
  ('snacks', 'Campus Snacks', 'package', TRUE)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.store_categories (store_id, category_id)
VALUES
  ('biscuits-store', 'biscuits'),
  ('maggi-store', 'noodles')
ON CONFLICT DO NOTHING;

-- 3. PRODUCT PRICE HISTORY (Maintains audit trail for independent retail price changes)
CREATE TABLE IF NOT EXISTS public.product_price_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id TEXT NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  store_id TEXT NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  old_price_paise INTEGER NOT NULL CHECK (old_price_paise > 0),
  new_price_paise INTEGER NOT NULL CHECK (new_price_paise > 0),
  changed_by UUID NOT NULL REFERENCES public.profiles(id),
  changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. LEADERBOARD EVENTS & MODERATION (AK Champions)
CREATE TABLE IF NOT EXISTS public.leaderboard_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_type TEXT NOT NULL CHECK (event_type IN ('buyer_checkout', 'retail_sale', 'resale_sale', 'product_unit_sold')),
  actor_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  product_id TEXT REFERENCES public.products(id) ON DELETE SET NULL,
  reference_id TEXT NOT NULL UNIQUE,
  units_count INTEGER NOT NULL DEFAULT 1 CHECK (units_count > 0),
  is_excluded BOOLEAN NOT NULL DEFAULT FALSE,
  exclusion_reason TEXT,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. PRODUCT REQUESTS & COMMUNITY VOTING
CREATE TABLE IF NOT EXISTS public.product_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  requester_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  category_id TEXT REFERENCES public.categories(id),
  max_budget_paise INTEGER CHECK (max_budget_paise > 0),
  votes_count INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- ROW LEVEL SECURITY (RLS)
-- ============================================================================
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.store_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_price_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leaderboard_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_requests ENABLE ROW LEVEL SECURITY;

CREATE POLICY "categories_read_all" ON public.categories FOR SELECT USING (TRUE);
CREATE POLICY "categories_admin_write" ON public.categories
  FOR ALL USING (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'super_admin'));

CREATE POLICY "store_categories_read_all" ON public.store_categories FOR SELECT USING (TRUE);
CREATE POLICY "store_categories_admin_write" ON public.store_categories
  FOR ALL USING (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'super_admin'));

CREATE POLICY "price_history_owner_or_admin" ON public.product_price_history
  FOR SELECT USING (
    EXISTS (SELECT 1 FROM public.stores s WHERE s.id = store_id AND s.owner_id = auth.uid())
    OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'super_admin')
  );

CREATE POLICY "leaderboard_events_read_public" ON public.leaderboard_events
  FOR SELECT USING (is_excluded = FALSE);

CREATE POLICY "product_requests_read_all" ON public.product_requests FOR SELECT USING (TRUE);
CREATE POLICY "product_requests_insert_own" ON public.product_requests
  FOR INSERT WITH CHECK (requester_id = auth.uid());
