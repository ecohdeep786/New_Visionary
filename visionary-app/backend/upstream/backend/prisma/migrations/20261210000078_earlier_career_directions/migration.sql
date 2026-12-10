BEGIN;

ALTER TABLE resources DROP CONSTRAINT resources_kind_check;
ALTER TABLE resources ADD CONSTRAINT resources_kind_check
  CHECK (kind IN ('teacher-lesson','career-direction','teaching-direction'));

CREATE TABLE career_direction_drafts (
  resource_id UUID PRIMARY KEY REFERENCES resources(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  original JSONB NOT NULL CHECK (jsonb_typeof(original) = 'object' AND octet_length(original::text) <= 54000),
  fingerprint TEXT NOT NULL CHECK (fingerprint ~ '^sha256:[a-f0-9]{64}$'),
  data JSONB NOT NULL CHECK (jsonb_typeof(data) = 'object' AND octet_length(data::text) <= 50000),
  confirmed_at TIMESTAMPTZ(3),
  converted_at TIMESTAMPTZ(3),
  updated_at TIMESTAMPTZ(3) NOT NULL DEFAULT clock_timestamp(),
  CHECK (converted_at IS NULL OR confirmed_at IS NOT NULL)
);

ALTER TABLE local_migration_items DROP CONSTRAINT local_migration_items_kind_check;
ALTER TABLE local_migration_items ADD CONSTRAINT local_migration_items_kind_check CHECK (
  kind IN ('learningUnits','projectDrafts','guideConversations','classworkDrafts','classworkStudies','reviewDrafts','seatRequests',
    'preparationDrafts','planDeferrals','stageRecords','mentorRecords','curriculumDrafts','careerDirections')
);

COMMIT;
