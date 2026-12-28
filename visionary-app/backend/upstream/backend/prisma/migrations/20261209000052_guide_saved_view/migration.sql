BEGIN;

ALTER TABLE guide_conversations ADD COLUMN "titleRevision" INTEGER NOT NULL DEFAULT 0
  CHECK ("titleRevision" >= 0);

CREATE TABLE guide_workspace_views (
  uid TEXT NOT NULL REFERENCES persons(uid) ON DELETE CASCADE ON UPDATE CASCADE,
  "workspaceId" TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE ON UPDATE CASCADE,
  revision INTEGER NOT NULL CHECK (revision > 0),
  position JSONB NOT NULL CHECK (jsonb_typeof(position) = 'object' AND octet_length(position::text) <= 1024),
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(uid, "workspaceId")
);
CREATE INDEX guide_workspace_views_workspace_idx ON guide_workspace_views("workspaceId");

COMMIT;
