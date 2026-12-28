BEGIN;

CREATE TABLE career_goals (
  id UUID PRIMARY KEY,
  uid TEXT NOT NULL REFERENCES persons(uid) ON DELETE CASCADE,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL CHECK (revision >= 1),
  data JSONB NOT NULL CHECK (jsonb_typeof(data) = 'object' AND octet_length(data::text) <= 18000),
  updated_at TIMESTAMPTZ(3) NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX career_goals_scope_idx ON career_goals (uid, workspace_id, updated_at DESC, id DESC);

CREATE TABLE career_evidence (
  id UUID PRIMARY KEY,
  goal_id UUID NOT NULL REFERENCES career_goals(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('project','lesson')),
  source_id TEXT NOT NULL CHECK (length(source_id) BETWEEN 1 AND 160),
  source_revision TEXT NOT NULL CHECK (length(source_revision) BETWEEN 1 AND 256),
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 300),
  note TEXT NOT NULL CHECK (octet_length(note) <= 6000),
  created_at TIMESTAMPTZ(3) NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX career_evidence_goal_idx ON career_evidence (goal_id, created_at DESC, id DESC);

CREATE TABLE self_reviews (
  goal_id UUID PRIMARY KEY REFERENCES career_goals(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL CHECK (revision >= 1),
  body TEXT NOT NULL CHECK (octet_length(body) <= 12000),
  updated_at TIMESTAMPTZ(3) NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE portfolio_shares (
  id UUID PRIMARY KEY,
  goal_id UUID NOT NULL REFERENCES career_goals(id) ON DELETE CASCADE,
  recipient_uid TEXT NOT NULL REFERENCES persons(uid) ON DELETE CASCADE,
  project_id TEXT NOT NULL,
  project_revision INTEGER NOT NULL,
  snapshot_digest TEXT NOT NULL CHECK (snapshot_digest ~ '^[0-9a-f]{64}$'),
  snapshot JSONB NOT NULL CHECK (jsonb_typeof(snapshot) = 'object' AND octet_length(snapshot::text) <= 1150000),
  created_at TIMESTAMPTZ(3) NOT NULL DEFAULT clock_timestamp(),
  revoked_at TIMESTAMPTZ(3),
  FOREIGN KEY (project_id,project_revision) REFERENCES build_revisions(project_id,revision_no) ON DELETE CASCADE,
  CHECK (revoked_at IS NULL OR revoked_at >= created_at)
);
CREATE INDEX portfolio_shares_goal_idx ON portfolio_shares (goal_id, created_at DESC, id DESC);

CREATE TABLE career_commands (
  uid TEXT NOT NULL REFERENCES persons(uid) ON DELETE CASCADE,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  command_id UUID NOT NULL,
  request_digest TEXT NOT NULL CHECK (request_digest ~ '^[0-9a-f]{64}$'),
  receipt JSONB NOT NULL CHECK (jsonb_typeof(receipt) = 'object' AND octet_length(receipt::text) <= 500),
  PRIMARY KEY (uid,workspace_id,command_id)
);
COMMIT;
