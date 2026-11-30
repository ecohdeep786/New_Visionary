CREATE TABLE file_original_objects (
  id TEXT PRIMARY KEY CHECK (length(id) BETWEEN 1 AND 160),
  uid TEXT NOT NULL,
  workspace_id TEXT
);
CREATE TABLE file_original_manifests (
  object_id TEXT NOT NULL REFERENCES file_original_objects(id),
  generation INTEGER NOT NULL CHECK (generation >= 1),
  upload_id TEXT UNIQUE NOT NULL CHECK (upload_id ~ '^file_[a-f0-9-]{36}$'),
  upload_revision INTEGER NOT NULL CHECK (upload_revision >= 1),
  bucket TEXT NOT NULL,
  digest TEXT NOT NULL CHECK (digest ~ '^[a-f0-9]{64}$'),
  size INTEGER NOT NULL CHECK (size BETWEEN 1 AND 26214400),
  content_type TEXT NOT NULL,
  object_name TEXT UNIQUE NOT NULL CHECK (object_name = 'file-02/originals/' || upload_id || '/' || digest),
  storage_generation TEXT CHECK (storage_generation ~ '^[1-9][0-9]{0,18}$' AND storage_generation::numeric <= 9223372036854775807),
  scanned_at TIMESTAMPTZ,
  scanner_id TEXT,
  state TEXT NOT NULL CHECK (state IN ('reserved','ready','collecting','collected')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  touched_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  cleanup_after TIMESTAMPTZ,
  PRIMARY KEY (object_id,generation),
  CHECK (state <> 'ready' OR (storage_generation IS NOT NULL AND scanned_at IS NOT NULL AND length(scanner_id) > 0 AND scanner_id IS NOT NULL))
);
CREATE INDEX file_original_collection ON file_original_manifests (state,cleanup_after,touched_at);
CREATE TABLE file_original_references (
  object_id TEXT NOT NULL,
  generation INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('revision','submission','source','hold','download','export')),
  attached_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  retired_at TIMESTAMPTZ,
  reference_id TEXT NOT NULL CHECK (length(reference_id) BETWEEN 1 AND 180),
  PRIMARY KEY (object_id,generation,kind,reference_id),
  FOREIGN KEY (object_id,generation) REFERENCES file_original_manifests(object_id,generation)
);
