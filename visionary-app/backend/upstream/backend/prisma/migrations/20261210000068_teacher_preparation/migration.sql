BEGIN;

CREATE TABLE resources (
  id UUID PRIMARY KEY,
  uid TEXT NOT NULL REFERENCES persons(uid) ON DELETE CASCADE,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind = 'teacher-lesson'),
  created_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX resources_owner_workspace ON resources(uid, workspace_id, id);

CREATE TABLE resource_drafts (
  resource_id UUID PRIMARY KEY REFERENCES resources(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  title TEXT NOT NULL CHECK (btrim(title) <> '' AND char_length(title) <= 180),
  instructions TEXT NOT NULL CHECK (octet_length(instructions) <= 12000),
  curriculum_link JSONB CHECK (curriculum_link IS NULL OR jsonb_typeof(curriculum_link) = 'object'),
  editor_position JSONB CHECK (editor_position IS NULL OR jsonb_typeof(editor_position) = 'object'),
  updated_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

COMMIT;
