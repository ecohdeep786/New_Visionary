BEGIN;

ALTER TABLE build_runner_health DROP CONSTRAINT build_runner_health_profile_check;
ALTER TABLE build_runner_health ADD CHECK (profile IN ('isolated-v1','interactive-v1'));

CREATE TABLE build_app_states (
  project_id text NOT NULL REFERENCES build_projects(id) ON DELETE CASCADE,
  target_kind text NOT NULL CHECK (target_kind IN ('runs','deployments')),
  target_id uuid NOT NULL,
  initial_digest text NOT NULL CHECK (initial_digest ~ '^[a-f0-9]{64}$'),
  revision integer NOT NULL CHECK (revision > 0),
  rendered_html text NOT NULL CHECK (octet_length(rendered_html) BETWEEN 1 AND 32768),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(project_id, target_kind, target_id)
);

CREATE TABLE build_app_commands (
  project_id text NOT NULL,
  target_kind text NOT NULL,
  target_id uuid NOT NULL,
  command_id uuid NOT NULL,
  command_digest text NOT NULL CHECK (command_digest ~ '^[a-f0-9]{64}$'),
  revision integer NOT NULL CHECK (revision > 0),
  PRIMARY KEY(project_id, target_kind, target_id, command_id),
  UNIQUE(project_id, target_kind, target_id, revision),
  FOREIGN KEY(project_id, target_kind, target_id)
    REFERENCES build_app_states(project_id, target_kind, target_id) ON DELETE CASCADE
);

COMMIT;
