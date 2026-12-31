BEGIN;
-- Deletion retains only a revision marker so an old browser cannot restore
-- deleted plans. A workspace deletion removes the marker as well.
CREATE TABLE teacher_lesson_history (
  uid TEXT NOT NULL CHECK (length(uid) BETWEEN 1 AND 128),
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  thread_id UUID NOT NULL,
  revision INTEGER NOT NULL CHECK (revision > 0),
  snapshot JSONB CHECK (snapshot IS NULL OR (jsonb_typeof(snapshot)='object' AND octet_length(snapshot::text)<=262144)),
  updated_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (workspace_id, uid, thread_id)
);
COMMIT;
