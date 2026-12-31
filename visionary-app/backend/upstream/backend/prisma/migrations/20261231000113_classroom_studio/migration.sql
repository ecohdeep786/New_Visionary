BEGIN;
ALTER TABLE classrooms ADD COLUMN trashed BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN studio_groups JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN studio_revision INTEGER NOT NULL DEFAULT 0,
  ADD CONSTRAINT classrooms_archive_before_trash CHECK (NOT trashed OR archived);
CREATE TABLE classroom_drops (
  id UUID PRIMARY KEY,
  classroom_id UUID NOT NULL REFERENCES classrooms(id) ON DELETE CASCADE,
  sender UUID REFERENCES classroom_enrollments(id) ON DELETE CASCADE,
  recipients JSONB NOT NULL,
  filename TEXT NOT NULL CHECK (char_length(filename) BETWEEN 1 AND 128),
  payload BYTEA CHECK (octet_length(payload) BETWEEN 1 AND 1048576),
  shared_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX classroom_drops_available ON classroom_drops (classroom_id,shared_at DESC) WHERE payload IS NOT NULL;
COMMIT;
