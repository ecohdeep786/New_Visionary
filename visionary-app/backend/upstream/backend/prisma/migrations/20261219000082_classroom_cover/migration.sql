BEGIN;
ALTER TABLE classrooms
  ADD COLUMN cover_design TEXT NOT NULL DEFAULT 'auto'
    CHECK (cover_design IN ('auto','book','physics','mathematics','biology','language','chemistry','history')),
  ADD COLUMN cover_tint TEXT NOT NULL DEFAULT 'auto'
    CHECK (cover_tint IN ('auto','blue','purple','green','orange')),
  ADD COLUMN cover_revision INTEGER NOT NULL DEFAULT 0 CHECK (cover_revision >= 0);
COMMIT;
