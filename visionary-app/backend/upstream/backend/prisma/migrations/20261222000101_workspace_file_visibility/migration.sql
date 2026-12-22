BEGIN;
-- Hiding an entry changes only the signed-in person's view in this workspace.
-- The same shared item may be visible to several people at the same time.
CREATE TABLE workspace_file_dismissals (
  uid TEXT NOT NULL REFERENCES persons(uid) ON DELETE CASCADE ON UPDATE NO ACTION,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE ON UPDATE NO ACTION,
  area TEXT NOT NULL CHECK (area IN ('suggestions', 'shared')),
  item_id UUID NOT NULL REFERENCES workspace_items(id) ON DELETE CASCADE ON UPDATE NO ACTION,
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (uid, workspace_id, area, item_id)
);
CREATE INDEX workspace_file_dismissals_item ON workspace_file_dismissals(item_id);
CREATE INDEX workspace_file_dismissals_workspace ON workspace_file_dismissals(workspace_id);
COMMIT;
