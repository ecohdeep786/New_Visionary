BEGIN;
ALTER TABLE classrooms ADD COLUMN code_revision INTEGER NOT NULL DEFAULT 0 CHECK (code_revision >= 0);
COMMIT;
