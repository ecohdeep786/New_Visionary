BEGIN;
-- Keep these columns and command receipts on rollback. Pause assignment writes
-- before reverting a reader or writer that cannot enforce a closed assignment.
ALTER TABLE assignments
  ADD COLUMN lifecycle_state TEXT NOT NULL DEFAULT 'open'
    CHECK (lifecycle_state IN ('open','closed','archived')),
  ADD COLUMN lifecycle_revision INTEGER NOT NULL DEFAULT 0 CHECK (lifecycle_revision >= 0),
  ADD CONSTRAINT assignments_lifecycle_published CHECK (lifecycle_state = 'open' OR current_version > 0);
COMMIT;
