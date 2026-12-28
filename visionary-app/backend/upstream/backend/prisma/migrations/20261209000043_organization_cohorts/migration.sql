BEGIN;

CREATE TABLE organization_cohorts (
  id UUID PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  approval_id TEXT NOT NULL,
  name TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 120 AND octet_length(name) <= 480),
  purpose TEXT NOT NULL CHECK (char_length(purpose) <= 1000 AND octet_length(purpose) <= 4000),
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  created_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  archived_at TIMESTAMPTZ(3),
  UNIQUE (id, workspace_id),
  FOREIGN KEY (approval_id, workspace_id) REFERENCES institution_approvals(id, "workspaceId") ON DELETE NO ACTION
);

CREATE UNIQUE INDEX organization_cohorts_active_name
  ON organization_cohorts (workspace_id, lower(name)) WHERE archived_at IS NULL;
CREATE INDEX organization_cohorts_workspace_page
  ON organization_cohorts (workspace_id, created_at DESC, id DESC);

CREATE TABLE organization_cohort_members (
  cohort_id UUID NOT NULL,
  workspace_id TEXT NOT NULL,
  member_uid TEXT NOT NULL,
  added_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (cohort_id, member_uid),
  FOREIGN KEY (cohort_id, workspace_id) REFERENCES organization_cohorts(id, workspace_id) ON DELETE CASCADE,
  FOREIGN KEY (member_uid, workspace_id) REFERENCES workspace_memberships(uid, "workspaceId") ON DELETE CASCADE
);

CREATE INDEX organization_cohort_members_membership
  ON organization_cohort_members (member_uid, workspace_id);

CREATE TABLE organization_cohort_editors (
  membership_id TEXT NOT NULL REFERENCES workspace_memberships(id) ON DELETE CASCADE,
  approval_id TEXT NOT NULL REFERENCES institution_approvals(id) ON DELETE CASCADE,
  draft_revision INTEGER NOT NULL DEFAULT 0 CHECK (draft_revision >= 0),
  draft_name TEXT NOT NULL DEFAULT '' CHECK (char_length(draft_name) <= 120 AND octet_length(draft_name) <= 480),
  draft_purpose TEXT NOT NULL DEFAULT '' CHECK (char_length(draft_purpose) <= 1000 AND octet_length(draft_purpose) <= 4000),
  draft_cohort_id UUID,
  draft_base_revision INTEGER,
  view_revision INTEGER NOT NULL DEFAULT 0 CHECK (view_revision >= 0),
  view_status TEXT NOT NULL DEFAULT 'active' CHECK (view_status IN ('active', 'archived', 'all')),
  view_search TEXT NOT NULL DEFAULT '' CHECK (char_length(view_search) <= 80 AND octet_length(view_search) <= 320),
  view_after UUID,
  view_cohort_id UUID,
  PRIMARY KEY (membership_id, approval_id),
  CHECK ((draft_cohort_id IS NULL AND draft_base_revision IS NULL) OR
         (draft_cohort_id IS NOT NULL AND draft_base_revision IS NOT NULL AND draft_base_revision >= 1))
);

COMMIT;
