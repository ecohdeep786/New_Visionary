BEGIN;
-- No seed credits or application grants. Allocate only on a verified
-- entitlement. Disable new reservations on rollback and retain all receipts.
CREATE TABLE ai_usage_budgets (
  uid TEXT NOT NULL CHECK (length(btrim(uid)) BETWEEN 1 AND 128),
  workspace_id TEXT NOT NULL CHECK (length(btrim(workspace_id)) BETWEEN 1 AND 160),
  allocation BIGINT NOT NULL CHECK (allocation BETWEEN 0 AND 9007199254740991),
  available BIGINT NOT NULL CHECK (available BETWEEN 0 AND allocation),
  revision BIGINT NOT NULL DEFAULT 0 CHECK (revision >= 0),
  enabled BOOLEAN NOT NULL DEFAULT false,
  PRIMARY KEY (uid, workspace_id)
);
CREATE TABLE ai_usage_events (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  position BIGINT NOT NULL CHECK (position > 0),
  run_id TEXT NOT NULL CHECK (length(btrim(run_id)) BETWEEN 1 AND 160),
  reservation_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('reserved','settled','released')),
  amount BIGINT NOT NULL CHECK (amount BETWEEN 0 AND 9007199254740991 AND (kind = 'settled' OR amount > 0)),
  created_at TIMESTAMPTZ(3) NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY (uid, workspace_id) REFERENCES ai_usage_budgets(uid, workspace_id) ON DELETE RESTRICT ON UPDATE NO ACTION
);
CREATE UNIQUE INDEX ai_usage_position ON ai_usage_events(uid, workspace_id, position);
CREATE UNIQUE INDEX ai_usage_run_kind ON ai_usage_events(uid, workspace_id, run_id, kind);
CREATE UNIQUE INDEX ai_usage_reservation_kind ON ai_usage_events(uid, workspace_id, reservation_id, kind);
COMMIT;
