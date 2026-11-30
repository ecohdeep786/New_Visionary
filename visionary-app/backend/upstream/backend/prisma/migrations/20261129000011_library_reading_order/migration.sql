-- Existing manifests receive a deterministic title/ID order until the next reviewed release.
ALTER TABLE library_entries ADD COLUMN position integer NOT NULL DEFAULT 0 CHECK (position >= 0);
