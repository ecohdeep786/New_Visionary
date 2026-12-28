BEGIN;

CREATE TABLE organization_curriculum_assignments (
  id UUID PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  cohort_id UUID NOT NULL,
  approval_id TEXT NOT NULL,
  cohort_revision INTEGER NOT NULL CHECK (cohort_revision >= 1),
  -- Keep the verified reference when the independently managed catalogue withdraws a topic or release.
  release_id TEXT NOT NULL CHECK (release_id ~ '^[a-z0-9][a-z0-9-]{0,179}$'),
  topic_id TEXT NOT NULL CHECK (topic_id ~ '^[A-Za-z0-9_.:~-]{1,600}$'),
  source_digest TEXT NOT NULL CHECK (source_digest ~ '^[a-f0-9]{64}$'),
  topic_title TEXT NOT NULL CHECK (char_length(btrim(topic_title)) BETWEEN 1 AND 2000 AND octet_length(topic_title) <= 8000),
  release_revision INTEGER NOT NULL CHECK (release_revision >= 1),
  revision INTEGER NOT NULL DEFAULT 1,
  assigned_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  withdrawn_at TIMESTAMPTZ(3),
  CHECK ((revision=1 AND withdrawn_at IS NULL) OR (revision=2 AND withdrawn_at IS NOT NULL AND withdrawn_at >= assigned_at)),
  FOREIGN KEY (cohort_id, workspace_id) REFERENCES organization_cohorts(id, workspace_id) ON DELETE CASCADE,
  FOREIGN KEY (approval_id, workspace_id) REFERENCES institution_approvals(id, "workspaceId") ON DELETE NO ACTION
);

CREATE UNIQUE INDEX organization_curriculum_active_topic
  ON organization_curriculum_assignments (cohort_id, topic_id) WHERE withdrawn_at IS NULL;
CREATE INDEX organization_curriculum_workspace_page
  ON organization_curriculum_assignments (workspace_id, assigned_at DESC, id DESC);
CREATE INDEX organization_curriculum_cohort_page
  ON organization_curriculum_assignments (cohort_id, assigned_at DESC, id DESC);

CREATE TABLE organization_curriculum_editors (
  membership_id TEXT NOT NULL REFERENCES workspace_memberships(id) ON DELETE CASCADE,
  approval_id TEXT NOT NULL REFERENCES institution_approvals(id) ON DELETE CASCADE,
  draft_revision INTEGER NOT NULL DEFAULT 0 CHECK (draft_revision >= 0),
  draft JSONB CHECK (draft IS NULL OR jsonb_typeof(draft)='object' AND octet_length(draft::text) <= 2048),
  view_revision INTEGER NOT NULL DEFAULT 0 CHECK (view_revision >= 0),
  view JSONB CHECK (view IS NULL OR jsonb_typeof(view)='object' AND octet_length(view::text) <= 4096),
  PRIMARY KEY (membership_id, approval_id)
);

ALTER TABLE organization_audit_positions DROP CONSTRAINT organization_audit_positions_source_check,
  ADD CONSTRAINT organization_audit_positions_source_check CHECK (source IN ('all','membership','workspace','billing','curriculum'));

COMMIT;
