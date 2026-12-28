BEGIN;
ALTER TABLE classrooms
  ADD COLUMN management_revision INTEGER NOT NULL DEFAULT 0 CHECK (management_revision >= 0),
  ADD COLUMN submission_alerts BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN archived BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN sort_rank BIGINT NOT NULL DEFAULT 0;
CREATE INDEX classrooms_directory_idx ON classrooms(workspace_id, teacher_uid, archived, sort_rank, id);
COMMIT;
