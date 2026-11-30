CREATE TABLE build_projects (
  id TEXT PRIMARY KEY CHECK (id ~ '^prj_[0-9a-f-]{36}$'),
  owner_uid TEXT NOT NULL REFERENCES persons(uid) ON DELETE CASCADE,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  create_key TEXT NOT NULL CHECK (length(create_key) BETWEEN 1 AND 128),
  initial_title TEXT NOT NULL CHECK (length(initial_title) BETWEEN 1 AND 180),
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 180),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','in-progress','completed')),
  current_revision INTEGER NOT NULL DEFAULT 0 CHECK (current_revision >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (owner_uid, workspace_id, create_key)
);
CREATE INDEX build_projects_owner_list ON build_projects (owner_uid, workspace_id, id COLLATE "C");
CREATE TABLE build_revisions (
  project_id TEXT NOT NULL REFERENCES build_projects(id) ON DELETE CASCADE,
  revision_no INTEGER NOT NULL CHECK (revision_no >= 1),
  base_revision INTEGER NOT NULL CHECK (base_revision = revision_no - 1),
  save_key TEXT NOT NULL CHECK (length(save_key) BETWEEN 1 AND 128),
  payload_text TEXT NOT NULL CHECK (octet_length(payload_text) BETWEEN 1 AND 65536),
  content_digest TEXT NOT NULL CHECK (content_digest ~ '^[0-9a-f]{64}$'),
  restored_from INTEGER CHECK (restored_from BETWEEN 1 AND base_revision),
  saved_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (project_id, revision_no),
  UNIQUE (project_id, save_key),
  FOREIGN KEY (project_id, restored_from) REFERENCES build_revisions(project_id, revision_no)
);
