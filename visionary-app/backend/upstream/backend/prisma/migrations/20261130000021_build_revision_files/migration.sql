ALTER TABLE build_revisions ADD COLUMN files_digest TEXT CHECK (files_digest ~ '^[a-f0-9]{64}$');
ALTER TABLE file_original_manifests ADD CONSTRAINT file_original_physical_generation
  UNIQUE (object_id, generation, storage_generation);

CREATE TABLE build_revision_files (
  project_id TEXT NOT NULL,
  revision_no INTEGER NOT NULL,
  object_id TEXT NOT NULL,
  generation INTEGER NOT NULL,
  storage_generation TEXT NOT NULL,
  file_name TEXT NOT NULL CHECK (length(file_name) BETWEEN 1 AND 255),
  PRIMARY KEY (project_id, revision_no, object_id, generation),
  FOREIGN KEY (project_id, revision_no) REFERENCES build_revisions(project_id, revision_no) ON DELETE CASCADE,
  FOREIGN KEY (object_id, generation, storage_generation)
    REFERENCES file_original_manifests(object_id, generation, storage_generation)
);
CREATE INDEX build_revision_files_retention ON build_revision_files(object_id, generation);
