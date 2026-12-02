-- ============================================================================
-- AFTER9 — Phase 16: Public Champions Leaderboard Read-Only RPC (CORRECTED)
-- Uses verified schema columns (products.image_src), excludes test
-- transactions, inactive products, and revoked stores, respects
-- profiles.leaderboard_opt_in + aliases (no personal identifiers), and
-- replaces purchase-frequency buyer rankings with community recognition.
-- ============================================================================

BEGIN;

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

  -- 1. Community Contributors (non-spending-based recognition from campus product requests & votes)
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

  -- 2. Top Retail Sellers (active approved stores only, excluding test transactions & opted-out sellers)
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
        SELECT 1
        FROM public.leaderboard_events le
        WHERE le.reference_id = so.id::TEXT
          AND le.is_excluded = TRUE
      )
      AND NOT EXISTS (
        SELECT 1
        FROM public.order_items oi
        JOIN public.products prod ON prod.id = oi.product_id
        WHERE oi.seller_order_id = so.id
          AND (
            prod.is_test_inventory = TRUE
            OR (
              EXISTS (
                SELECT 1 FROM public.inventory_batches ib
                WHERE ib.product_id = oi.product_id AND ib.is_test_inventory = TRUE
              )
              AND NOT EXISTS (
                SELECT 1 FROM public.inventory_batches ib2
                WHERE ib2.product_id = oi.product_id AND ib2.is_test_inventory = FALSE
              )
            )
          )
      )
    GROUP BY p.id, p.leaderboard_alias
    ORDER BY score DESC, display_name ASC
    LIMIT 10
  ) t;

  -- 3. Top One-Time Sellers (non-excluded resale events by opted-in, non-suspended users)
  SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::JSONB)
  INTO v_top_onetime_sellers
  FROM (
    SELECT
      COALESCE(NULLIF(btrim(p.leaderboard_alias), ''), 'Campus Reseller #' || upper(substr(p.id::TEXT, 1, 4))) AS display_name,
      SUM(le.units_count)::INTEGER AS score,
      BOOL_OR(p.id = v_user_id) AS is_me
    FROM public.leaderboard_events le
    JOIN public.profiles p ON p.id = le.actor_id
    WHERE le.event_type = 'resale_sale'
      AND le.is_excluded = FALSE
      AND le.occurred_at >= v_cutoff
      AND p.is_suspended = FALSE
      AND p.leaderboard_opt_in = TRUE
    GROUP BY p.id, p.leaderboard_alias
    ORDER BY score DESC, display_name ASC
    LIMIT 10
  ) t;

  -- 4. Popular Products (active products from approved stores, excluding test transactions)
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
      AND prod.is_test_inventory = FALSE
      AND NOT EXISTS (
        SELECT 1
        FROM public.leaderboard_events le
        WHERE le.reference_id = so.id::TEXT
          AND le.is_excluded = TRUE
      )
      AND NOT (
        EXISTS (
          SELECT 1 FROM public.inventory_batches ib
          WHERE ib.product_id = prod.id AND ib.is_test_inventory = TRUE
        )
        AND NOT EXISTS (
          SELECT 1 FROM public.inventory_batches ib2
          WHERE ib2.product_id = prod.id AND ib2.is_test_inventory = FALSE
        )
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

REVOKE ALL ON FUNCTION public.rpc_get_champions_leaderboard(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_get_champions_leaderboard(TEXT) TO authenticated;

COMMIT;
