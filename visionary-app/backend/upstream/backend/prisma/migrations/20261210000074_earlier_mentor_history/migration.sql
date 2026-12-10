BEGIN;

CREATE TABLE mentor_history_settings (
  uid text NOT NULL REFERENCES persons(uid) ON DELETE CASCADE,
  workspace_id text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  restore_enabled boolean NOT NULL DEFAULT false,
  revision integer NOT NULL CHECK (revision > 0),
  memory_cleared_at timestamptz(3),
  last_command_id uuid NOT NULL,
  last_fingerprint text NOT NULL CHECK (last_fingerprint ~ '^sha256:[a-f0-9]{64}$'),
  PRIMARY KEY (uid, workspace_id)
);

CREATE TABLE earlier_mentor_records (
  id uuid PRIMARY KEY,
  uid text NOT NULL REFERENCES persons(uid) ON DELETE CASCADE,
  workspace_id text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  source_id text NOT NULL CHECK (source_id ~ '^(evidence|event|memory):[A-Za-z0-9:._~-]{1,170}$'),
  kind text NOT NULL CHECK (kind IN ('evidence','event','memory')),
  recorded_at timestamptz(3) NOT NULL,
  confirmed_at timestamptz(3),
  record jsonb NOT NULL CHECK (jsonb_typeof(record) = 'object' AND octet_length(record::text) <= 4096
    AND record->>'kind' IS NOT DISTINCT FROM kind AND record->>'id' IS NOT DISTINCT FROM source_id),
  UNIQUE (uid, workspace_id, source_id)
);
CREATE INDEX earlier_mentor_records_owner_history_idx
  ON earlier_mentor_records(uid, workspace_id, recorded_at DESC, id DESC);
CREATE VIEW earlier_mentor_memory AS
  SELECT id,uid,workspace_id FROM earlier_mentor_records WHERE kind='memory';

ALTER TABLE local_migration_items DROP CONSTRAINT local_migration_items_kind_check;
ALTER TABLE local_migration_items ADD CONSTRAINT local_migration_items_kind_check CHECK (
  kind IN ('learningUnits','projectDrafts','guideConversations','classworkDrafts','classworkStudies',
    'reviewDrafts','seatRequests','preparationDrafts','planDeferrals','stageRecords','mentorRecords')
);

COMMIT;
