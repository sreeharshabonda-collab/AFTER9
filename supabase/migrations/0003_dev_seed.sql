-- ============================================================================
-- AK (Ammu Konu) — Phase 3 Configurable Development Seed
-- Contains ONLY the 2 approved stores and 5 products with clearly marked
-- test inventory (is_test_inventory = TRUE). Replace owner_id UUIDs with
-- real Supabase auth.users UUIDs before applying to a remote environment.
-- ============================================================================

-- Note: In remote Supabase, ensure owner profiles exist in auth.users & public.profiles first.
-- Replace these placeholder UUIDs via psql/Supabase SQL variables if running remotely:
--   biscuits_owner_id: '00000000-0000-0000-0000-000000000130'
--   maggi_owner_id:    '00000000-0000-0000-0000-000000000527'

INSERT INTO public.stores (id, owner_id, name, pickup_room, seller_model, is_open, description)
VALUES
  ('biscuits-store', '00000000-0000-0000-0000-000000000130', 'Biscuits Store', 'Room 130', 'business_seller', TRUE, 'Chocolate & cream biscuits'),
  ('maggi-store',    '00000000-0000-0000-0000-000000000527', 'Maggi Store',    'Room 527', 'business_seller', TRUE, 'Single & 6-piece packs')
ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  pickup_room = EXCLUDED.pickup_room,
  description = EXCLUDED.description;

INSERT INTO public.products (id, store_id, name, pack_info, price_paise, physical_stock, reserved_stock, is_active, is_test_inventory, image_src)
VALUES
  ('bourbon-100g',      'biscuits-store', 'Bourbon',               '100g',          2500, 12, 0, TRUE, TRUE, '/assets/bourbon-100g.jpg'),
  ('dark-fantasy-80g',  'biscuits-store', 'Dark Fantasy Biscuits', '80g',           2500, 10, 0, TRUE, TRUE, '/assets/dark-fantasy-80g.png'),
  ('oreo-125g',         'biscuits-store', 'Oreo',                  '125g',          3500,  8, 0, TRUE, TRUE, '/assets/oreo-125g.png'),
  ('maggi-single',      'maggi-store',    'Maggi Single Unit',     'Single pack',   1500, 20, 0, TRUE, TRUE, '/assets/maggi-single.png'),
  ('maggi-6-pack',      'maggi-store',    'Maggi 6-Piece Pack',    '6-piece pack',  9500,  6, 0, TRUE, TRUE, '/assets/maggi-6pack.jpg')
ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  pack_info = EXCLUDED.pack_info,
  price_paise = EXCLUDED.price_paise,
  image_src = EXCLUDED.image_src;

INSERT INTO public.inventory_batches (product_id, store_id, batch_label, initial_qty, remaining_qty, is_test_inventory)
VALUES
  ('bourbon-100g',     'biscuits-store', 'DEV-TEST-BATCH-01', 12, 12, TRUE),
  ('dark-fantasy-80g', 'biscuits-store', 'DEV-TEST-BATCH-01', 10, 10, TRUE),
  ('oreo-125g',        'biscuits-store', 'DEV-TEST-BATCH-01',  8,  8, TRUE),
  ('maggi-single',     'maggi-store',    'DEV-TEST-BATCH-01', 20, 20, TRUE),
  ('maggi-6-pack',     'maggi-store',    'DEV-TEST-BATCH-01',  6,  6, TRUE);
