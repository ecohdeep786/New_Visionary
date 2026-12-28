BEGIN;
-- Survives the item, parent, upload and account. Only storage coordinates
-- belong in the queue, never user names, addresses, tokens or file contents.
CREATE TABLE workspace_file_cleanup (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  backend TEXT NOT NULL CHECK (backend IN ('local', 'gcs')),
  action TEXT NOT NULL CHECK (action IN ('parts', 'original')),
  upload_id UUID,
  storage_key TEXT,
  digest TEXT,
  mime_type TEXT,
  size_bytes INTEGER NOT NULL CHECK (size_bytes BETWEEN 1 AND 26214400),
  available_at TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  UNIQUE (upload_id, action),
  CHECK ((action = 'parts' AND upload_id IS NOT NULL AND storage_key IS NULL)
    OR (action = 'original' AND (storage_key IS NOT NULL OR upload_id IS NOT NULL)
      AND digest IS NOT NULL AND mime_type IS NOT NULL))
);
CREATE INDEX workspace_file_cleanup_due ON workspace_file_cleanup (backend, action, available_at, id);
CREATE INDEX workspace_file_uploads_digest ON workspace_file_uploads (expected_digest, state);
CREATE INDEX workspace_items_storage_key ON workspace_items (storage_key);
CREATE INDEX workspace_item_revisions_storage_key ON workspace_item_revisions (storage_key);
COMMIT;
