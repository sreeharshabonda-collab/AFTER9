-- ============================================================================
-- AFTER9 — Phase 17: Fix stores_approval_status_check for Seller Removal
-- 0004_phase4_seller_portal.sql created stores.approval_status before 0006,
-- so 0006's ADD COLUMN IF NOT EXISTS did not add 'revoked' to the CHECK.
-- This migration updates stores_approval_status_check to allow 'revoked'.
-- ============================================================================

BEGIN;

ALTER TABLE public.stores
  DROP CONSTRAINT IF EXISTS stores_approval_status_check;

ALTER TABLE public.stores
  ADD CONSTRAINT stores_approval_status_check
  CHECK (
    approval_status IN (
      'draft',
      'pending',
      'pending_approval',
      'approved',
      'rejected',
      'changes_requested',
      'suspended',
      'revoked'
    )
  );

COMMIT;
