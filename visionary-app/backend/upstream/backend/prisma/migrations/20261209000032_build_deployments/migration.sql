BEGIN;

CREATE TABLE build_deployment_reviews (
  project_id TEXT NOT NULL,
  review_id UUID NOT NULL,
  run_id UUID NOT NULL,
  revision_no INTEGER NOT NULL CHECK (revision_no > 0),
  head_revision INTEGER NOT NULL CHECK (head_revision >= revision_no),
  revision_title TEXT NOT NULL CHECK (length(revision_title) BETWEEN 1 AND 180),
  source_digest TEXT NOT NULL,
  content_digest TEXT NOT NULL CHECK (content_digest ~ '^[a-f0-9]{64}$'),
  artifact_digest TEXT NOT NULL CHECK (artifact_digest ~ '^[a-f0-9]{64}$'),
  expected_deployment_id UUID,
  rollback_of UUID CHECK (rollback_of IS NULL OR rollback_of <> expected_deployment_id),
  reviewed_at TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
  expires_at TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp() + INTERVAL '15 minutes',
  PRIMARY KEY (project_id, review_id),
  FOREIGN KEY (project_id, revision_no) REFERENCES build_revisions(project_id, revision_no) ON DELETE CASCADE,
  FOREIGN KEY (project_id, source_digest) REFERENCES project_source_snapshots(project_id, digest) ON DELETE CASCADE,
  CHECK (rollback_of IS NULL OR expected_deployment_id IS NOT NULL),
  CHECK (expires_at > reviewed_at AND expires_at <= reviewed_at + INTERVAL '16 minutes')
);

CREATE TABLE build_deployments (
  project_id TEXT NOT NULL,
  deployment_id UUID NOT NULL,
  review_id UUID NOT NULL,
  ordinal INTEGER NOT NULL CHECK (ordinal > 0),
  artifact_html TEXT NOT NULL CHECK (octet_length(artifact_html) BETWEEN 1 AND 32768),
  deployed_at TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (project_id, deployment_id),
  UNIQUE (project_id, review_id),
  UNIQUE (project_id, ordinal),
  FOREIGN KEY (project_id, review_id) REFERENCES build_deployment_reviews(project_id, review_id) ON DELETE CASCADE
);

CREATE INDEX build_deployment_reviews_recent_idx ON build_deployment_reviews(project_id, reviewed_at DESC);
CREATE INDEX build_deployment_reviews_revision_idx ON build_deployment_reviews(project_id, revision_no);
CREATE INDEX build_deployment_reviews_source_idx ON build_deployment_reviews(project_id, source_digest);

COMMIT;
