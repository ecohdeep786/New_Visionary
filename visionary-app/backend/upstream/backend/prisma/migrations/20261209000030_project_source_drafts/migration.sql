BEGIN;

CREATE TABLE "project_drafts" (
  "project_id" TEXT PRIMARY KEY REFERENCES "build_projects"("id") ON DELETE CASCADE,
  "base_revision" INTEGER NOT NULL CHECK ("base_revision" >= 0),
  "revision" INTEGER NOT NULL CHECK ("revision" > 0),
  "manifest_digest" TEXT NOT NULL CHECK ("manifest_digest" ~ '^[a-f0-9]{64}$'),
  "source_files" JSONB NOT NULL CHECK (jsonb_typeof("source_files") = 'array'
      AND jsonb_array_length("source_files") <= 64 AND octet_length("source_files"::text) <= 1048576),
  "selected_path" TEXT,
  "selection_start" INTEGER NOT NULL DEFAULT 0 CHECK ("selection_start" BETWEEN 0 AND 8192),
  "selection_end" INTEGER NOT NULL DEFAULT 0 CHECK ("selection_end" BETWEEN "selection_start" AND 8192),
  "scroll_top" INTEGER NOT NULL DEFAULT 0 CHECK ("scroll_top" BETWEEN 0 AND 1000000),
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK ("selected_path" IS NOT NULL OR ("selection_start" = 0 AND "selection_end" = 0 AND "scroll_top" = 0))
);

CREATE TABLE "project_source_snapshots" (
  "project_id" TEXT NOT NULL REFERENCES "build_projects"("id") ON DELETE CASCADE,
  "digest" TEXT NOT NULL CHECK ("digest" ~ '^[a-f0-9]{64}$'),
  "source_files" JSONB NOT NULL CHECK (jsonb_typeof("source_files") = 'array'
      AND jsonb_array_length("source_files") <= 64 AND octet_length("source_files"::text) <= 1048576),
  PRIMARY KEY ("project_id", "digest")
);

CREATE TABLE "build_revision_sources" (
  "project_id" TEXT NOT NULL,
  "revision_no" INTEGER NOT NULL,
  "snapshot_digest" TEXT NOT NULL,
  "draft_revision" INTEGER CHECK ("draft_revision" > 0),
  PRIMARY KEY ("project_id", "revision_no"),
  FOREIGN KEY ("project_id", "revision_no") REFERENCES "build_revisions"("project_id", "revision_no") ON DELETE CASCADE,
  FOREIGN KEY ("project_id", "snapshot_digest") REFERENCES "project_source_snapshots"("project_id", "digest") ON DELETE CASCADE
);
CREATE INDEX "build_revision_sources_snapshot_idx" ON "build_revision_sources"("project_id", "snapshot_digest");

CREATE TABLE "project_draft_commands" (
  "project_id" TEXT NOT NULL REFERENCES "build_projects"("id") ON DELETE CASCADE,
  "command_id" TEXT NOT NULL,
  "payload_digest" TEXT NOT NULL CHECK ("payload_digest" ~ '^[a-f0-9]{64}$'),
  "revision" INTEGER NOT NULL CHECK ("revision" > 0),
  "manifest_digest" TEXT NOT NULL CHECK ("manifest_digest" ~ '^[a-f0-9]{64}$'),
  PRIMARY KEY ("project_id", "command_id")
);

COMMIT;
