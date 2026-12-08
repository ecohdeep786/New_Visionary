BEGIN;

CREATE TABLE billing_seat_drafts (
  membership_id TEXT PRIMARY KEY REFERENCES workspace_memberships(id) ON DELETE CASCADE,
  approval_id TEXT NOT NULL REFERENCES institution_approvals(id),
  revision INTEGER NOT NULL CHECK (revision >= 1),
  seat_count TEXT NOT NULL CHECK (seat_count ~ '^[0-9]{0,6}$'),
  purpose TEXT NOT NULL CHECK (char_length(purpose) <= 1000 AND octet_length(purpose) <= 4000),
  updated_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE billing_seat_requests (
  id UUID PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  approval_id TEXT NOT NULL,
  requested_by TEXT REFERENCES persons(uid) ON DELETE SET NULL,
  seats INTEGER NOT NULL CHECK (seats BETWEEN 1 AND 100000),
  purpose TEXT NOT NULL CHECK (btrim(purpose) <> '' AND char_length(purpose) <= 1000 AND octet_length(purpose) <= 4000),
  submitted_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  withdrawn_at TIMESTAMPTZ(3) CHECK (withdrawn_at >= submitted_at),
  FOREIGN KEY (approval_id, workspace_id) REFERENCES institution_approvals(id, "workspaceId") ON DELETE NO ACTION
);

CREATE UNIQUE INDEX billing_seat_requests_open_workspace ON billing_seat_requests (workspace_id)
  WHERE withdrawn_at IS NULL;
CREATE INDEX billing_seat_requests_history ON billing_seat_requests (workspace_id, submitted_at DESC, id DESC)
  WHERE withdrawn_at IS NOT NULL;

ALTER TABLE organization_audit_positions DROP CONSTRAINT organization_audit_positions_source_check,
  ADD CONSTRAINT organization_audit_positions_source_check CHECK (source IN ('all', 'membership', 'workspace', 'billing'));

COMMIT;
