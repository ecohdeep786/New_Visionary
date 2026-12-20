BEGIN;
ALTER TABLE classrooms ADD COLUMN cover_photo TEXT NOT NULL DEFAULT ''
  CHECK (length(cover_photo) <= 16000);
COMMIT;
