BEGIN;

CREATE TABLE curriculum_drafts (
  id uuid PRIMARY KEY,
  uid text NOT NULL REFERENCES persons(uid) ON DELETE CASCADE,
  workspace_id text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  original jsonb NOT NULL CHECK (jsonb_typeof(original)='object' AND octet_length(original::text)<=4096),
  labels jsonb NOT NULL CHECK (jsonb_typeof(labels)='object' AND octet_length(labels::text)<=2048),
  revision integer NOT NULL DEFAULT 1 CHECK (revision>=1),
  confirmed_at timestamptz(3),
  updated_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_command_id uuid,
  last_fingerprint text CHECK (last_fingerprint ~ '^sha256:[a-f0-9]{64}$')
);
CREATE INDEX curriculum_drafts_owner_idx ON curriculum_drafts(uid,workspace_id,id);

ALTER TABLE local_migration_items DROP CONSTRAINT local_migration_items_kind_check;
ALTER TABLE local_migration_items ADD CONSTRAINT local_migration_items_kind_check CHECK (
  kind IN ('learningUnits','projectDrafts','guideConversations','classworkDrafts','classworkStudies',
    'reviewDrafts','seatRequests','preparationDrafts','planDeferrals','stageRecords','mentorRecords','curriculumDrafts')
);

COMMIT;
