BEGIN;
CREATE TABLE teacher_comment_banks (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  uid TEXT NOT NULL REFERENCES persons(uid) ON DELETE CASCADE,
  comments JSONB NOT NULL CHECK (jsonb_typeof(comments) = 'array' AND jsonb_array_length(comments) <= 24),
  revision INTEGER NOT NULL CHECK (revision > 0),
  PRIMARY KEY (workspace_id, uid)
);
COMMIT;
