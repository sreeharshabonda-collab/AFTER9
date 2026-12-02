-- ============================================================================
-- AK (AFTER9) — Phase 12 (Applied: Minimal Cart Permissions Fix)
-- Grants table-level privileges on `public.carts` and `public.cart_items`
-- to `authenticated` while scoping RLS policies strictly to own cart.
-- Seller/Admin RPCs, Storage bucket, and store repair live in 0016.
-- ============================================================================

BEGIN;

REVOKE ALL ON TABLE public.carts, public.cart_items FROM PUBLIC, anon;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.carts, public.cart_items TO authenticated;

DROP POLICY IF EXISTS "carts_own" ON public.carts;
CREATE POLICY "carts_own" ON public.carts
  FOR ALL TO authenticated
  USING (customer_id = auth.uid())
  WITH CHECK (customer_id = auth.uid());

DROP POLICY IF EXISTS "cart_items_own" ON public.cart_items;
CREATE POLICY "cart_items_own" ON public.cart_items
  FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.carts c
      WHERE c.id = cart_id AND c.customer_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.carts c
      WHERE c.id = cart_id AND c.customer_id = auth.uid()
    )
  );

COMMIT;
