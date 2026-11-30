ALTER TABLE build_projects ADD CONSTRAINT build_projects_identity UNIQUE (id,owner_uid,workspace_id);
ALTER TABLE file_uploads ADD CONSTRAINT file_uploads_identity UNIQUE (id,uid,"workspaceId");

CREATE TABLE project_file_uploads (
  upload_id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  owner_uid TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  command_id TEXT NOT NULL CHECK (command_id ~ '^[a-zA-Z0-9_-]{1,128}$'),
  UNIQUE (project_id, command_id),
  FOREIGN KEY (project_id, owner_uid, workspace_id)
    REFERENCES build_projects(id, owner_uid, workspace_id) ON DELETE CASCADE,
  FOREIGN KEY (upload_id, owner_uid, workspace_id)
    REFERENCES file_uploads(id, uid, "workspaceId") ON DELETE CASCADE
);
