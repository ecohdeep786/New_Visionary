BEGIN;

CREATE TABLE notifications (
  id UUID PRIMARY KEY,
  uid TEXT NOT NULL REFERENCES persons(uid) ON DELETE CASCADE,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  submission_id UUID NOT NULL,
  submission_revision INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('classwork_submitted','classwork_returned','classwork_graded')),
  created_at TIMESTAMPTZ(3) NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (id,uid),
  UNIQUE (uid,submission_id,submission_revision,kind),
  FOREIGN KEY (submission_id,submission_revision) REFERENCES submission_revisions(submission_id,revision_no) ON DELETE CASCADE
);
CREATE INDEX notifications_account_idx ON notifications(uid,created_at DESC,id DESC);

CREATE TABLE notification_reads (
  notification_id UUID NOT NULL,
  uid TEXT NOT NULL,
  read_at TIMESTAMPTZ(3) NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (notification_id,uid),
  FOREIGN KEY (notification_id,uid) REFERENCES notifications(id,uid) ON DELETE CASCADE
);

CREATE TABLE support_cases (
  id UUID PRIMARY KEY,
  uid TEXT NOT NULL REFERENCES persons(uid) ON DELETE CASCADE,
  workspace_id TEXT REFERENCES workspaces(id) ON DELETE SET NULL,
  category TEXT NOT NULL CHECK (category IN ('account','workspace','learning','billing','other')),
  subject TEXT NOT NULL CHECK (octet_length(subject) BETWEEN 1 AND 180),
  request_id UUID NOT NULL UNIQUE,
  created_at TIMESTAMPTZ(3) NOT NULL DEFAULT clock_timestamp(),
  updated_at TIMESTAMPTZ(3) NOT NULL DEFAULT clock_timestamp(),
  closed_at TIMESTAMPTZ(3),
  UNIQUE (uid,id)
);
CREATE INDEX support_cases_account_idx ON support_cases(uid,updated_at DESC,id DESC);

CREATE TABLE support_messages (
  case_id UUID NOT NULL REFERENCES support_cases(id) ON DELETE CASCADE,
  sequence INTEGER NOT NULL CHECK (sequence >= 1),
  body TEXT NOT NULL CHECK (octet_length(body) BETWEEN 1 AND 6000),
  sent_at TIMESTAMPTZ(3) NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (case_id,sequence)
);

CREATE TABLE support_drafts (
  case_id UUID PRIMARY KEY REFERENCES support_cases(id) ON DELETE CASCADE,
  text TEXT NOT NULL CHECK (octet_length(text) <= 6000),
  revision INTEGER NOT NULL CHECK (revision >= 1),
  selection_start INTEGER NOT NULL CHECK (selection_start BETWEEN 0 AND 6000),
  selection_end INTEGER NOT NULL CHECK (selection_end BETWEEN selection_start AND 6000),
  scroll_top INTEGER NOT NULL CHECK (scroll_top BETWEEN 0 AND 1000000),
  updated_at TIMESTAMPTZ(3) NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE account_update_positions (
  uid TEXT NOT NULL REFERENCES persons(uid) ON DELETE CASCADE,
  surface TEXT NOT NULL CHECK (surface IN ('notifications','support')),
  revision INTEGER NOT NULL CHECK (revision >= 1),
  position JSONB NOT NULL CHECK (jsonb_typeof(position) = 'object' AND octet_length(position::text) <= 700),
  PRIMARY KEY (uid,surface)
);

CREATE TABLE account_update_commands (
  uid TEXT NOT NULL REFERENCES persons(uid) ON DELETE CASCADE,
  command_id UUID NOT NULL,
  request_digest TEXT NOT NULL CHECK (request_digest ~ '^[0-9a-f]{64}$'),
  receipt JSONB NOT NULL CHECK (jsonb_typeof(receipt) = 'object' AND octet_length(receipt::text) <= 500),
  PRIMARY KEY (uid,command_id)
);
COMMIT;
