BEGIN;

CREATE TABLE organization_analytics_snapshots (
  id UUID PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  approval_id TEXT NOT NULL,
  cohort_id UUID,
  cohort_name TEXT,
  period_days INTEGER NOT NULL CHECK (period_days IN (7,30,90)),
  source TEXT NOT NULL CHECK (source IN ('all','cohorts','curriculum')),
  period_start TIMESTAMPTZ(3) NOT NULL,
  captured_at TIMESTAMPTZ(3) NOT NULL,
  source_revision TEXT NOT NULL CHECK (source_revision ~ '^[a-f0-9]{64}$'),
  metrics JSONB NOT NULL CHECK (jsonb_typeof(metrics)='object' AND octet_length(metrics::text)<=2000),
  activity JSONB NOT NULL CHECK (jsonb_typeof(activity)='array' AND jsonb_array_length(activity)<=90 AND octet_length(activity::text)<=16000),
  CHECK (period_start<=captured_at AND captured_at<period_start+period_days*INTERVAL '24 hours'),
  CHECK ((cohort_id IS NULL AND cohort_name IS NULL) OR
         (cohort_id IS NOT NULL AND cohort_name IS NOT NULL AND char_length(btrim(cohort_name)) BETWEEN 1 AND 120)),
  FOREIGN KEY (approval_id, workspace_id) REFERENCES institution_approvals(id, "workspaceId") ON DELETE NO ACTION,
  FOREIGN KEY (cohort_id, workspace_id) REFERENCES organization_cohorts(id, workspace_id) ON DELETE CASCADE
);

CREATE INDEX organization_analytics_snapshot_page
  ON organization_analytics_snapshots (workspace_id, approval_id, captured_at DESC, id DESC);

CREATE TABLE organization_analytics_positions (
  membership_id TEXT NOT NULL REFERENCES workspace_memberships(id) ON DELETE CASCADE,
  approval_id TEXT NOT NULL REFERENCES institution_approvals(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL CHECK (revision>=1),
  snapshot_id UUID REFERENCES organization_analytics_snapshots(id) ON DELETE CASCADE,
  detail TEXT NOT NULL CHECK (detail IN ('summary','activity')),
  history_after UUID REFERENCES organization_analytics_snapshots(id) ON DELETE CASCADE,
  activity_after DATE,
  PRIMARY KEY (membership_id,approval_id),
  CHECK (activity_after IS NULL OR (snapshot_id IS NOT NULL AND detail='activity'))
);

COMMIT;
