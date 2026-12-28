BEGIN;

-- Keep the last view under the exact membership and institution approval that opened it.
CREATE TABLE organization_audit_positions (
  membership_id TEXT PRIMARY KEY REFERENCES workspace_memberships(id) ON DELETE CASCADE,
  approval_id TEXT NOT NULL REFERENCES institution_approvals(id),
  revision INTEGER NOT NULL CHECK (revision >= 1),
  period_days INTEGER NOT NULL CHECK (period_days IN (7, 30, 90)),
  source TEXT NOT NULL CHECK (source IN ('all', 'membership', 'workspace')),
  page_cursor TEXT CHECK (length(page_cursor) <= 577),
  event_id TEXT CHECK (length(event_id) BETWEEN 1 AND 128),
  updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX organization_audit_workspace_page_idx ON audit_events ("workspaceId", "createdAt" DESC, id DESC)
  WHERE "workspaceId" IS NOT NULL;

COMMIT;
