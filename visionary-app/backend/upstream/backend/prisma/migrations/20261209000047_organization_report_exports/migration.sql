BEGIN;

ALTER TABLE organization_analytics_snapshots ADD CONSTRAINT organization_analytics_snapshot_export_reference
  UNIQUE (id, workspace_id, approval_id, source_revision);

CREATE TABLE organization_report_exports (
  id TEXT PRIMARY KEY CHECK (id ~ '^[a-f0-9]{64}$'),
  snapshot_id UUID NOT NULL,
  workspace_id TEXT NOT NULL,
  approval_id TEXT NOT NULL,
  source_revision TEXT NOT NULL CHECK (source_revision ~ '^[a-f0-9]{64}$'),
  membership_id TEXT NOT NULL REFERENCES workspace_memberships(id) ON DELETE CASCADE,
  state TEXT NOT NULL DEFAULT 'queued' CHECK (state IN ('queued','processing','ready','failed')),
  requested_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  deadline_at TIMESTAMPTZ(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP + INTERVAL '30 minutes'),
  due_at TIMESTAMPTZ(3) DEFAULT CURRENT_TIMESTAMP,
  lease UUID,
  attempt INTEGER NOT NULL DEFAULT 0 CHECK (attempt BETWEEN 0 AND 3),
  generation TEXT CHECK (generation ~ '^[1-9][0-9]{0,18}$'),
  digest TEXT CHECK (digest ~ '^[a-f0-9]{64}$'),
  byte_size INTEGER CHECK (byte_size BETWEEN 1 AND 65536),
  download_until TIMESTAMPTZ(3),
  FOREIGN KEY (snapshot_id, workspace_id, approval_id, source_revision)
    REFERENCES organization_analytics_snapshots(id, workspace_id, approval_id, source_revision) ON DELETE CASCADE,
  CHECK (updated_at>=requested_at AND deadline_at>=requested_at),
  CHECK ((state IN ('queued','processing'))=(due_at IS NOT NULL)),
  CHECK ((state='processing')=(lease IS NOT NULL)),
  CHECK ((state='ready')=(generation IS NOT NULL) AND (state='ready')=(digest IS NOT NULL)
    AND (state='ready')=(byte_size IS NOT NULL) AND (state='ready')=(download_until IS NOT NULL)
    AND (download_until IS NULL OR download_until>updated_at))
);

CREATE INDEX organization_report_export_member_history
  ON organization_report_exports (membership_id, approval_id, snapshot_id, requested_at DESC, id DESC);
CREATE INDEX organization_report_export_snapshot ON organization_report_exports (snapshot_id);
CREATE INDEX organization_report_export_workspace_active
  ON organization_report_exports (workspace_id, deadline_at) WHERE state IN ('queued','processing');
CREATE INDEX organization_report_export_due
  ON organization_report_exports (due_at, id) WHERE state IN ('queued','processing');

COMMIT;
