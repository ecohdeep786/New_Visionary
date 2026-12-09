BEGIN;

CREATE TABLE support_case_intakes (
  uid TEXT NOT NULL REFERENCES persons(uid) ON DELETE CASCADE,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL CHECK (revision > 0),
  value JSONB NOT NULL CHECK (jsonb_typeof(value) = 'object' AND octet_length(value::text) <= 14000),
  updated_at TIMESTAMPTZ(3) NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (uid,workspace_id)
);
CREATE INDEX support_case_intakes_workspace_idx ON support_case_intakes(workspace_id);

COMMIT;
