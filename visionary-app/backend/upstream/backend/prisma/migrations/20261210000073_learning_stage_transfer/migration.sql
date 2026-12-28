BEGIN;

CREATE TABLE stage_profile_drafts (
  id uuid PRIMARY KEY,
  uid text NOT NULL REFERENCES persons(uid) ON DELETE CASCADE,
  workspace_id text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  original jsonb NOT NULL CHECK (jsonb_typeof(original) = 'object'),
  fields jsonb NOT NULL CHECK (jsonb_typeof(fields) = 'object'),
  revision integer NOT NULL DEFAULT 1 CHECK (revision >= 1),
  last_command_id uuid,
  last_fingerprint text,
  updated_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (uid, workspace_id)
);

CREATE TABLE stage_transitions (
  id uuid PRIMARY KEY,
  uid text NOT NULL REFERENCES persons(uid) ON DELETE CASCADE,
  workspace_id text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  recorded_at timestamptz(3) NOT NULL,
  original jsonb NOT NULL CHECK (jsonb_typeof(original) = 'object')
);
CREATE INDEX stage_transitions_owner_history_idx ON stage_transitions(uid, workspace_id, recorded_at DESC, id DESC);

ALTER TABLE local_migration_items DROP CONSTRAINT local_migration_items_kind_check;
ALTER TABLE local_migration_items ADD CONSTRAINT local_migration_items_kind_check CHECK (
  kind IN ('learningUnits','projectDrafts','guideConversations','classworkDrafts','classworkStudies',
    'reviewDrafts','seatRequests','preparationDrafts','planDeferrals','stageRecords')
);

COMMIT;
