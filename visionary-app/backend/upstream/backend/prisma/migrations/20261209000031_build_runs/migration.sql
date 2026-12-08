BEGIN;

CREATE TABLE build_runs (
  project_id TEXT NOT NULL,
  run_id UUID NOT NULL,
  revision_no INTEGER NOT NULL,
  source_digest TEXT NOT NULL,
  content_digest TEXT NOT NULL CHECK (content_digest ~ '^[a-f0-9]{64}$'),
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','succeeded','failed','cancelled')),
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
  started_at TIMESTAMPTZ(6),
  finished_at TIMESTAMPTZ(6),
  attempt INTEGER NOT NULL DEFAULT 0 CHECK (attempt BETWEEN 0 AND 2),
  lease_token UUID,
  lease_ends_at TIMESTAMPTZ(6),
  event_no INTEGER NOT NULL DEFAULT 1 CHECK (event_no BETWEEN 1 AND 64),
  result_code TEXT CHECK (result_code IN ('ok','cancelled','time_limit','program_error','preview_limit',
    'worker_error','source_unavailable','access_revoked','queue_expired')),
  preview_html TEXT CHECK (octet_length(preview_html) <= 32768),
  PRIMARY KEY (project_id, run_id),
  FOREIGN KEY (project_id, revision_no) REFERENCES build_revisions(project_id, revision_no) ON DELETE CASCADE,
  FOREIGN KEY (project_id, source_digest) REFERENCES project_source_snapshots(project_id, digest) ON DELETE CASCADE,
  CHECK ((status='running' AND lease_token IS NOT NULL AND lease_ends_at IS NOT NULL AND attempt > 0)
    OR (status<>'running' AND lease_token IS NULL AND lease_ends_at IS NULL)),
  CHECK ((status IN ('succeeded','failed','cancelled')) = (finished_at IS NOT NULL AND result_code IS NOT NULL)),
  CHECK (status='succeeded' OR preview_html IS NULL)
);

CREATE INDEX build_runs_project_recent_idx ON build_runs(project_id, created_at DESC, run_id DESC);
CREATE INDEX build_runs_source_idx ON build_runs(project_id, source_digest);
CREATE INDEX build_runs_revision_idx ON build_runs(project_id, revision_no);
CREATE UNIQUE INDEX build_runs_single_active_idx ON build_runs(project_id) WHERE status IN ('queued','running');
CREATE INDEX build_runs_queue_idx ON build_runs(created_at, run_id) WHERE status IN ('queued','running');

CREATE TABLE build_run_events (
  project_id TEXT NOT NULL,
  run_id UUID NOT NULL,
  seq INTEGER NOT NULL CHECK (seq BETWEEN 1 AND 64),
  kind TEXT NOT NULL CHECK (kind IN ('status','stdout','stderr')),
  message TEXT NOT NULL CHECK (octet_length(message) <= 2048),
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (project_id, run_id, seq),
  FOREIGN KEY (project_id, run_id) REFERENCES build_runs(project_id, run_id) ON DELETE CASCADE
);

CREATE TABLE build_runner_health (
  profile TEXT PRIMARY KEY CHECK (profile='isolated-v1'),
  seen_at TIMESTAMPTZ(6) NOT NULL
);

COMMIT;
