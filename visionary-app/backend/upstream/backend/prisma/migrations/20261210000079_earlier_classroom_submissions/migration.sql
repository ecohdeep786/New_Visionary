BEGIN;

CREATE TABLE earlier_classroom_submissions (
  id UUID PRIMARY KEY,
  uid TEXT NOT NULL REFERENCES persons(uid) ON DELETE CASCADE,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  source_id UUID NOT NULL,
  classroom_id UUID NOT NULL,
  assignment_id UUID NOT NULL,
  assignment_version INTEGER NOT NULL CHECK (assignment_version > 0),
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 180),
  fingerprint TEXT NOT NULL CHECK (fingerprint ~ '^sha256:[a-f0-9]{64}$'),
  snapshot JSONB NOT NULL CHECK (jsonb_typeof(snapshot) = 'object' AND octet_length(snapshot::text) <= 229376),
  imported_at TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
  confirmed_at TIMESTAMPTZ(6),
  CONSTRAINT earlier_classroom_submissions_source_key UNIQUE (uid, workspace_id, source_id),
  CONSTRAINT earlier_classroom_submissions_assignment_key UNIQUE (uid, workspace_id, assignment_id)
);
CREATE INDEX earlier_classroom_submissions_owner_idx
  ON earlier_classroom_submissions(uid, workspace_id, imported_at DESC, id DESC);

ALTER TABLE local_migration_items DROP CONSTRAINT local_migration_items_kind_check;
ALTER TABLE local_migration_items ADD CONSTRAINT local_migration_items_kind_check CHECK (
  kind IN ('learningUnits','projectDrafts','guideConversations','classworkDrafts','classworkStudies','reviewDrafts','seatRequests',
    'preparationDrafts','planDeferrals','stageRecords','mentorRecords','curriculumDrafts','careerDirections','classworkSubmissions')
);

COMMIT;
