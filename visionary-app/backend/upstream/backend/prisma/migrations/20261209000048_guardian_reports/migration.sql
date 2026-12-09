BEGIN;

CREATE TABLE guardian_links (
  id uuid PRIMARY KEY,
  learner_uid text NOT NULL REFERENCES persons(uid) ON DELETE CASCADE,
  learner_workspace text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  guardian_uid text REFERENCES persons(uid) ON DELETE CASCADE,
  guardian_workspace text REFERENCES workspaces(id) ON DELETE CASCADE,
  guardian_name text,
  reviewer_uid text,
  proof_ref text,
  verified_until timestamptz,
  consented_at timestamptz,
  consent_until timestamptz,
  learner_name text,
  period_from date,
  period_to date,
  revoked_at timestamptz,
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (guardian_uid IS DISTINCT FROM learner_uid),
  CHECK ((guardian_uid IS NULL) = (guardian_workspace IS NULL) AND (guardian_uid IS NULL) = (guardian_name IS NULL)),
  CHECK (guardian_name IS NULL OR octet_length(guardian_name) BETWEEN 1 AND 240),
  CHECK ((reviewer_uid IS NULL) = (proof_ref IS NULL) AND (reviewer_uid IS NULL) = (verified_until IS NULL)),
  CHECK (reviewer_uid IS NULL OR (guardian_uid IS NOT NULL AND reviewer_uid NOT IN (learner_uid, guardian_uid)
    AND proof_ref ~ '^proof_[[:alnum:]_-]{16,100}$' AND verified_until > created_at)),
  CHECK ((consented_at IS NULL) = (consent_until IS NULL) AND (consented_at IS NULL) = (learner_name IS NULL)
    AND (consented_at IS NULL) = (period_from IS NULL) AND (consented_at IS NULL) = (period_to IS NULL)),
  CHECK (consented_at IS NULL OR (verified_until IS NOT NULL AND consent_until > consented_at
    AND consent_until <= verified_until AND octet_length(learner_name) BETWEEN 1 AND 240
    AND period_to - period_from BETWEEN 0 AND 89))
);
CREATE INDEX guardian_links_learner_idx ON guardian_links(learner_uid, learner_workspace, created_at DESC, id DESC);
CREATE INDEX guardian_links_guardian_idx ON guardian_links(guardian_uid, guardian_workspace, created_at DESC, id DESC);

CREATE TABLE guardian_report_snapshots (
  id uuid PRIMARY KEY,
  link_id uuid NOT NULL REFERENCES guardian_links(id) ON DELETE CASCADE,
  period_from date NOT NULL,
  period_to date NOT NULL,
  lesson_count integer NOT NULL CHECK (lesson_count >= 0),
  passed_count integer NOT NULL CHECK (passed_count BETWEEN 0 AND lesson_count),
  review_count integer NOT NULL CHECK (review_count >= 0),
  captured_at timestamptz NOT NULL,
  CHECK (period_to - period_from BETWEEN 0 AND 89),
  UNIQUE (link_id, period_from, period_to),
  UNIQUE (link_id, id)
);

CREATE TABLE guardian_questions (
  id uuid PRIMARY KEY,
  link_id uuid NOT NULL,
  snapshot_id uuid NOT NULL,
  prompt text NOT NULL CHECK (prompt IN ('learning','practice','updates')),
  asked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY (link_id, snapshot_id) REFERENCES guardian_report_snapshots(link_id, id) ON DELETE CASCADE,
  UNIQUE (link_id, snapshot_id, id)
);
CREATE INDEX guardian_questions_snapshot_idx ON guardian_questions(link_id, snapshot_id, asked_at DESC, id DESC);

CREATE TABLE guardian_report_positions (
  uid text NOT NULL REFERENCES persons(uid) ON DELETE CASCADE,
  workspace_id text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  link_id uuid NOT NULL,
  snapshot_id uuid NOT NULL,
  section text NOT NULL CHECK (section IN ('learning','practice','updates')),
  scroll_top integer NOT NULL CHECK (scroll_top BETWEEN 0 AND 12000),
  prompt text CHECK (prompt IS NULL OR prompt IN ('learning','practice','updates')),
  question_id uuid,
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  PRIMARY KEY (uid, workspace_id),
  FOREIGN KEY (link_id, snapshot_id) REFERENCES guardian_report_snapshots(link_id, id) ON DELETE CASCADE,
  FOREIGN KEY (link_id, snapshot_id, question_id) REFERENCES guardian_questions(link_id, snapshot_id, id) ON DELETE CASCADE
);

CREATE TABLE guardian_notifications (
  id uuid PRIMARY KEY,
  link_id uuid NOT NULL REFERENCES guardian_links(id) ON DELETE CASCADE,
  snapshot_id uuid,
  event text NOT NULL CHECK (event IN ('shared','ended')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  read_at timestamptz,
  CHECK ((event = 'shared') = (snapshot_id IS NOT NULL)),
  FOREIGN KEY (link_id, snapshot_id) REFERENCES guardian_report_snapshots(link_id, id) ON DELETE CASCADE
);
CREATE INDEX guardian_notifications_link_idx ON guardian_notifications(link_id, created_at DESC, id DESC);

COMMIT;
