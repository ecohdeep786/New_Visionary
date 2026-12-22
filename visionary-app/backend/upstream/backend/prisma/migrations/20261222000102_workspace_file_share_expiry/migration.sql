BEGIN;
-- Existing named grants stay open-ended. Redeemed links always use their
-- independent link deadline, never an additional recipient deadline.
ALTER TABLE workspace_item_shares
  ADD COLUMN expires_at TIMESTAMPTZ(3),
  ADD CONSTRAINT workspace_item_shares_direct_expiry CHECK (
    expires_at IS NULL OR (link_id IS NULL AND isfinite(expires_at))
  );
COMMIT;
