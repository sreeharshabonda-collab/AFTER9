-- ============================================================================
-- AFTER9 — Phase 18: Resale Persistence, Image Upload, Owner/Admin Removal
-- & Champions Leaderboard Fix
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. RESALE TABLE GRANTS & STORAGE POLICIES (resale/<uid>/...)
-- ----------------------------------------------------------------------------
REVOKE INSERT, UPDATE, DELETE ON TABLE
  public.casual_resale_listings,
  public.casual_offers
FROM PUBLIC, anon, authenticated;

GRANT SELECT ON TABLE
  public.casual_resale_listings,
  public.casual_offers
TO authenticated;

DROP POLICY IF EXISTS "resale_images_owner_insert" ON storage.objects;
CREATE POLICY "resale_images_owner_insert" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'product-images'
    AND (storage.foldername(storage.objects.name))[1] = 'resale'
    AND (storage.foldername(storage.objects.name))[2] = auth.uid()::TEXT
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.is_suspended = FALSE
    )
  );

DROP POLICY IF EXISTS "resale_images_owner_or_admin_delete" ON storage.objects;
CREATE POLICY "resale_images_owner_or_admin_delete" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'product-images'
    AND (storage.foldername(storage.objects.name))[1] = 'resale'
    AND (
      (storage.foldername(storage.objects.name))[2] = auth.uid()::TEXT
      OR public.is_super_admin_user()
    )
  );

-- ----------------------------------------------------------------------------
-- 2. RESALE RPCs (No admin approval required; owner/admin-only removal)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_resale_create_listing(
  p_title TEXT,
  p_description TEXT,
  p_category TEXT,
  p_condition TEXT,
  p_defect_disclosure TEXT,
  p_missing_accessories TEXT,
  p_pricing_mode TEXT,
  p_price_paise INTEGER,
  p_image_src TEXT,
  p_pickup_zone TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_suspended BOOLEAN;
  v_listing_id UUID;
BEGIN
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  SELECT is_suspended INTO v_suspended FROM public.profiles WHERE id = v_user_id;
  IF NOT FOUND OR v_suspended IS DISTINCT FROM FALSE THEN
    RAISE EXCEPTION 'Suspended or missing account';
  END IF;

  IF btrim(COALESCE(p_title, '')) = '' OR btrim(COALESCE(p_pickup_zone, '')) = '' THEN
    RAISE EXCEPTION 'Title and pickup location are required';
  END IF;
  IF p_price_paise IS NULL OR p_price_paise <= 0 THEN
    RAISE EXCEPTION 'Price must be positive';
  END IF;
  IF p_condition NOT IN ('new', 'like_new', 'good', 'fair') THEN
    RAISE EXCEPTION 'Invalid condition';
  END IF;
  IF p_pricing_mode NOT IN ('fixed', 'negotiable') THEN
    RAISE EXCEPTION 'Invalid pricing mode';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.casual_resale_listings
    WHERE seller_id = v_user_id
      AND listing_status IN ('active', 'reserved')
  ) THEN
    RAISE EXCEPTION 'You already have an active resale listing. Remove or complete it first.';
  END IF;

  INSERT INTO public.casual_resale_listings (
    seller_id, title, description, category, condition,
    defect_disclosure, missing_accessories, pricing_mode,
    price_paise, image_src, pickup_zone,
    approval_status, listing_status
  ) VALUES (
    v_user_id,
    btrim(p_title),
    COALESCE(NULLIF(btrim(p_description), ''), 'Campus resale item'),
    COALESCE(NULLIF(btrim(p_category), ''), 'electronics'),
    p_condition,
    COALESCE(NULLIF(btrim(p_defect_disclosure), ''), 'None'),
    COALESCE(NULLIF(btrim(p_missing_accessories), ''), 'None'),
    p_pricing_mode,
    p_price_paise,
    COALESCE(NULLIF(btrim(p_image_src), ''), ''),
    btrim(p_pickup_zone),
    'approved',
    'active'
  ) RETURNING id INTO v_listing_id;

  RETURN v_listing_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_resale_remove_listing(
  p_listing_id UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_suspended BOOLEAN;
  v_listing RECORD;
BEGIN
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  SELECT is_suspended INTO v_suspended FROM public.profiles WHERE id = v_user_id;
  IF NOT FOUND OR v_suspended IS DISTINCT FROM FALSE THEN
    RAISE EXCEPTION 'Suspended or missing account';
  END IF;

  SELECT * INTO v_listing
  FROM public.casual_resale_listings
  WHERE id = p_listing_id
  FOR UPDATE;

  IF NOT FOUND THEN RAISE EXCEPTION 'Resale listing not found'; END IF;

  IF v_listing.seller_id IS DISTINCT FROM v_user_id AND NOT public.is_super_admin_user() THEN
    RAISE EXCEPTION 'Unauthorized: only the person who listed this item or a Super Admin can remove it';
  END IF;

  UPDATE public.casual_resale_listings
  SET listing_status = 'removed',
      withdrawn_at = NOW()
  WHERE id = p_listing_id;

  UPDATE public.casual_offers
  SET status = 'rejected'
  WHERE listing_id = p_listing_id
    AND status IN ('pending', 'countered');

  RETURN TRUE;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_resale_place_offer(
  p_listing_id UUID,
  p_offered_paise INTEGER
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_suspended BOOLEAN;
  v_listing RECORD;
  v_offer_id UUID;
BEGIN
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  SELECT is_suspended INTO v_suspended FROM public.profiles WHERE id = v_user_id;
  IF NOT FOUND OR v_suspended IS DISTINCT FROM FALSE THEN
    RAISE EXCEPTION 'Suspended or missing account';
  END IF;

  IF p_offered_paise IS NULL OR p_offered_paise <= 0 THEN
    RAISE EXCEPTION 'Offer amount must be positive';
  END IF;

  SELECT * INTO v_listing
  FROM public.casual_resale_listings
  WHERE id = p_listing_id
  FOR UPDATE;

  IF NOT FOUND OR v_listing.listing_status IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION 'Listing is no longer active';
  END IF;
  IF v_listing.seller_id = v_user_id THEN
    RAISE EXCEPTION 'You cannot place an offer on your own listing';
  END IF;

  INSERT INTO public.casual_offers (
    listing_id, buyer_id, offered_paise, status, history
  ) VALUES (
    p_listing_id, v_user_id, p_offered_paise, 'pending',
    jsonb_build_array(jsonb_build_object('actor', 'buyer', 'amountPaise', p_offered_paise, 'atMs', (extract(epoch from now()) * 1000)::BIGINT))
  ) RETURNING id INTO v_offer_id;

  RETURN v_offer_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_resale_respond_offer(
  p_offer_id UUID,
  p_action TEXT,
  p_counter_paise INTEGER DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_offer RECORD;
  v_listing RECORD;
BEGIN
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF p_action NOT IN ('accept', 'reject', 'counter') THEN
    RAISE EXCEPTION 'Invalid offer action';
  END IF;

  SELECT * INTO v_offer FROM public.casual_offers WHERE id = p_offer_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Offer not found'; END IF;

  SELECT * INTO v_listing FROM public.casual_resale_listings WHERE id = v_offer.listing_id FOR UPDATE;
  IF NOT FOUND OR v_listing.seller_id IS DISTINCT FROM v_user_id THEN
    RAISE EXCEPTION 'Only the listing owner can respond to offers';
  END IF;

  IF p_action = 'accept' THEN
    UPDATE public.casual_offers SET status = 'accepted' WHERE id = p_offer_id;
    UPDATE public.casual_offers SET status = 'rejected' WHERE listing_id = v_listing.id AND id <> p_offer_id AND status IN ('pending', 'countered');
    UPDATE public.casual_resale_listings SET listing_status = 'reserved' WHERE id = v_listing.id;
  ELSIF p_action = 'reject' THEN
    UPDATE public.casual_offers SET status = 'rejected' WHERE id = p_offer_id;
  ELSE
    IF p_counter_paise IS NULL OR p_counter_paise <= 0 THEN
      RAISE EXCEPTION 'Positive counter amount required';
    END IF;
    UPDATE public.casual_offers
    SET status = 'countered',
        counter_paise = p_counter_paise,
        history = COALESCE(history, '[]'::JSONB) || jsonb_build_array(jsonb_build_object('actor', 'seller', 'amountPaise', p_counter_paise, 'atMs', (extract(epoch from now()) * 1000)::BIGINT))
    WHERE id = p_offer_id;
  END IF;

  RETURN TRUE;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_resale_withdraw_offer(
  p_offer_id UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_offer RECORD;
BEGIN
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  SELECT * INTO v_offer FROM public.casual_offers WHERE id = p_offer_id FOR UPDATE;
  IF NOT FOUND OR v_offer.buyer_id IS DISTINCT FROM v_user_id THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;
  UPDATE public.casual_offers SET status = 'withdrawn', withdrawn_at = NOW() WHERE id = p_offer_id;
  RETURN TRUE;
END;
$$;

-- ----------------------------------------------------------------------------
-- 3. FIX CHAMPIONS LEADERBOARD RPC (don't exclude products with legacy default)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_get_champions_leaderboard(
  p_period TEXT DEFAULT 'weekly'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_cutoff TIMESTAMPTZ;
  v_community_contributors JSONB;
  v_top_retail_sellers JSONB;
  v_top_onetime_sellers JSONB;
  v_popular_products JSONB;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_period NOT IN ('weekly', 'monthly', 'all_time') THEN
    RAISE EXCEPTION 'Invalid period';
  END IF;

  v_cutoff := CASE
    WHEN p_period = 'weekly' THEN NOW() - INTERVAL '7 days'
    WHEN p_period = 'monthly' THEN NOW() - INTERVAL '30 days'
    ELSE '-infinity'::TIMESTAMPTZ
  END;

  -- 1. Community Contributors
  SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::JSONB)
  INTO v_community_contributors
  FROM (
    SELECT
      COALESCE(NULLIF(btrim(p.leaderboard_alias), ''), 'Campus Champion #' || upper(substr(p.id::TEXT, 1, 4))) AS display_name,
      SUM(GREATEST(1, pr.votes_count))::INTEGER AS score,
      BOOL_OR(p.id = v_user_id) AS is_me
    FROM public.product_requests pr
    JOIN public.profiles p ON p.id = pr.requester_id
    WHERE pr.created_at >= v_cutoff
      AND p.is_suspended = FALSE
      AND p.leaderboard_opt_in = TRUE
    GROUP BY p.id, p.leaderboard_alias
    ORDER BY score DESC, display_name ASC
    LIMIT 10
  ) t;

  -- 2. Top Retail Sellers (approved stores, opted-in sellers, excluding explicit test batches)
  SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::JSONB)
  INTO v_top_retail_sellers
  FROM (
    SELECT
      COALESCE(NULLIF(btrim(p.leaderboard_alias), ''), 'Campus Seller #' || upper(substr(p.id::TEXT, 1, 4))) AS display_name,
      COUNT(DISTINCT so.id)::INTEGER AS score,
      BOOL_OR(p.id = v_user_id) AS is_me
    FROM public.seller_orders so
    JOIN public.stores s ON s.id = so.store_id
    JOIN public.profiles p ON p.id = so.seller_id
    WHERE so.status = 'completed'
      AND COALESCE(so.completed_at, so.created_at) >= v_cutoff
      AND s.approval_status = 'approved'
      AND p.is_suspended = FALSE
      AND p.leaderboard_opt_in = TRUE
      AND NOT EXISTS (
        SELECT 1 FROM public.leaderboard_events le
        WHERE le.reference_id = so.id::TEXT AND le.is_excluded = TRUE
      )
      AND NOT EXISTS (
        SELECT 1
        FROM public.order_items oi
        WHERE oi.seller_order_id = so.id
          AND EXISTS (SELECT 1 FROM public.inventory_batches ib WHERE ib.product_id = oi.product_id AND ib.is_test_inventory = TRUE)
          AND NOT EXISTS (SELECT 1 FROM public.inventory_batches ib2 WHERE ib2.product_id = oi.product_id AND ib2.is_test_inventory = FALSE)
      )
    GROUP BY p.id, p.leaderboard_alias
    ORDER BY score DESC, display_name ASC
    LIMIT 10
  ) t;

  -- 3. Top One-Time Sellers (completed resale transactions + resale_sale events)
  SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::JSONB)
  INTO v_top_onetime_sellers
  FROM (
    SELECT
      COALESCE(NULLIF(btrim(p.leaderboard_alias), ''), 'Campus Reseller #' || upper(substr(p.id::TEXT, 1, 4))) AS display_name,
      COUNT(*)::INTEGER AS score,
      BOOL_OR(p.id = v_user_id) AS is_me
    FROM public.resale_transactions rt
    JOIN public.profiles p ON p.id = rt.seller_id
    WHERE rt.completed_at >= v_cutoff
      AND p.is_suspended = FALSE
      AND p.leaderboard_opt_in = TRUE
    GROUP BY p.id, p.leaderboard_alias
    ORDER BY score DESC, display_name ASC
    LIMIT 10
  ) t;

  -- 4. Popular Products (active products from approved stores, excluding explicit test batches)
  SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::JSONB)
  INTO v_popular_products
  FROM (
    SELECT
      prod.id AS product_id,
      prod.name,
      prod.image_src,
      SUM(oi.quantity)::INTEGER AS units_sold
    FROM public.order_items oi
    JOIN public.seller_orders so ON so.id = oi.seller_order_id
    JOIN public.stores s ON s.id = so.store_id
    JOIN public.products prod ON prod.id = oi.product_id
    WHERE so.status = 'completed'
      AND COALESCE(so.completed_at, so.created_at) >= v_cutoff
      AND s.approval_status = 'approved'
      AND prod.is_active = TRUE
      AND prod.is_archived = FALSE
      AND NOT EXISTS (
        SELECT 1 FROM public.leaderboard_events le
        WHERE le.reference_id = so.id::TEXT AND le.is_excluded = TRUE
      )
      AND NOT (
        EXISTS (SELECT 1 FROM public.inventory_batches ib WHERE ib.product_id = prod.id AND ib.is_test_inventory = TRUE)
        AND NOT EXISTS (SELECT 1 FROM public.inventory_batches ib2 WHERE ib2.product_id = prod.id AND ib2.is_test_inventory = FALSE)
      )
    GROUP BY prod.id, prod.name, prod.image_src
    ORDER BY units_sold DESC, prod.name ASC
    LIMIT 10
  ) t;

  RETURN jsonb_build_object(
    'community_contributors', v_community_contributors,
    'top_retail_sellers', v_top_retail_sellers,
    'top_onetime_sellers', v_top_onetime_sellers,
    'popular_products', v_popular_products
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_resale_create_listing(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_resale_create_listing(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, TEXT, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_resale_remove_listing(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_resale_remove_listing(UUID) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_resale_place_offer(UUID, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_resale_place_offer(UUID, INTEGER) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_resale_respond_offer(UUID, TEXT, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_resale_respond_offer(UUID, TEXT, INTEGER) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_resale_withdraw_offer(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_resale_withdraw_offer(UUID) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_get_champions_leaderboard(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_get_champions_leaderboard(TEXT) TO authenticated;

COMMIT;
