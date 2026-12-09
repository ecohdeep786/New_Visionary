BEGIN;

ALTER TABLE local_migration_items DROP CONSTRAINT local_migration_items_kind_check;
ALTER TABLE local_migration_items ADD CONSTRAINT local_migration_items_kind_check
  CHECK (kind IN ('learningUnits', 'projectDrafts', 'guideConversations', 'classworkDrafts', 'classworkStudies'));

CREATE TABLE earlier_classroom_studies (
  id UUID PRIMARY KEY,
  uid TEXT NOT NULL REFERENCES persons(uid) ON DELETE CASCADE,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  source_id TEXT NOT NULL CHECK (source_id ~ '^[A-Za-z0-9:._~-]{1,180}$'),
  fingerprint TEXT NOT NULL CHECK (fingerprint ~ '^sha256:[a-f0-9]{64}$'),
  snapshot JSONB NOT NULL CHECK (jsonb_typeof(snapshot) = 'object' AND octet_length(snapshot::text) <= 229376),
  imported_at TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (uid, workspace_id, source_id)
);
CREATE INDEX earlier_classroom_studies_owner_index ON earlier_classroom_studies(uid, workspace_id, imported_at DESC, id DESC);

COMMIT;
