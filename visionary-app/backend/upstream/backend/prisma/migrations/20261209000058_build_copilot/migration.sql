BEGIN;

CREATE TABLE build_copilot_prompts (
  project_id text PRIMARY KEY REFERENCES build_projects(id) ON DELETE CASCADE,
  revision integer NOT NULL CHECK (revision > 0),
  prompt text NOT NULL CHECK (octet_length(prompt) <= 4000),
  last_command uuid NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE build_copilot_runs (
  run_id uuid PRIMARY KEY,
  project_id text NOT NULL REFERENCES build_projects(id) ON DELETE CASCADE,
  head_revision integer NOT NULL CHECK (head_revision >= 0),
  prompt_revision integer NOT NULL CHECK (prompt_revision > 0),
  prompt text NOT NULL CHECK (octet_length(prompt) BETWEEN 1 AND 4000),
  source_digest text NOT NULL CHECK (source_digest ~ '^[a-f0-9]{64}$'),
  command_digest text NOT NULL CHECK (command_digest ~ '^[a-f0-9]{64}$'),
  request_digest text NOT NULL CHECK (request_digest ~ '^[a-f0-9]{64}$'),
  adapter_version text NOT NULL CHECK (adapter_version ~ '^[a-zA-Z0-9._-]{1,100}$'),
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','ready','applied','failed','cancelled')),
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  progress jsonb CHECK (jsonb_typeof(progress) = 'object' AND octet_length(progress::text) <= 180000),
  apply_command uuid,
  applied_revision integer CHECK (applied_revision > 0),
  applied_digest text CHECK (applied_digest ~ '^[a-f0-9]{64}$'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK ((apply_command IS NOT NULL) = (status = 'applied') AND
    (applied_revision IS NOT NULL) = (status = 'applied') AND (applied_digest IS NOT NULL) = (status = 'applied')),
  CHECK (progress IS NULL OR status = 'running')
);

CREATE UNIQUE INDEX build_copilot_one_active ON build_copilot_runs (project_id) WHERE status IN ('queued','running');
CREATE INDEX build_copilot_history ON build_copilot_runs (project_id, created_at DESC, run_id DESC);

CREATE TABLE build_copilot_jobs (
  run_id uuid PRIMARY KEY REFERENCES build_copilot_runs(run_id) ON DELETE CASCADE,
  request jsonb NOT NULL CHECK (jsonb_typeof(request) = 'object' AND octet_length(request::text) <= 1350000),
  attempt integer NOT NULL DEFAULT 0 CHECK (attempt BETWEEN 0 AND 3),
  lease_token uuid,
  lease_until timestamptz,
  available_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK ((lease_token IS NULL) = (lease_until IS NULL))
);

CREATE INDEX build_copilot_job_queue ON build_copilot_jobs (available_at, run_id);

CREATE TABLE build_patch_proposals (
  run_id uuid PRIMARY KEY REFERENCES build_copilot_runs(run_id) ON DELETE CASCADE,
  digest text NOT NULL CHECK (digest ~ '^[a-f0-9]{64}$'),
  proposal jsonb NOT NULL CHECK (jsonb_typeof(proposal) = 'object' AND octet_length(proposal::text) <= 180000)
);

CREATE TABLE build_copilot_worker_health (
  id boolean PRIMARY KEY CHECK (id),
  adapter_version text NOT NULL CHECK (adapter_version ~ '^[a-zA-Z0-9._-]{1,100}$'),
  checked_at timestamptz NOT NULL
);

COMMIT;
