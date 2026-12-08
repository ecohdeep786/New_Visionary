BEGIN;

CREATE TABLE classrooms (
  id UUID PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  teacher_uid TEXT NOT NULL REFERENCES persons(uid) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
  subject TEXT NOT NULL CHECK (length(subject) <= 100),
  join_code UUID NOT NULL UNIQUE,
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX classrooms_teacher_scope_idx ON classrooms(workspace_id,teacher_uid,id);

CREATE TABLE classroom_enrollments (
  id UUID NOT NULL UNIQUE,
  classroom_id UUID NOT NULL REFERENCES classrooms(id) ON DELETE CASCADE,
  learner_uid TEXT NOT NULL REFERENCES persons(uid) ON DELETE CASCADE,
  learner_workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  learner_name TEXT NOT NULL CHECK (length(learner_name) BETWEEN 1 AND 100),
  joined_at TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
  revoked_at TIMESTAMPTZ(6),
  PRIMARY KEY (classroom_id,learner_uid),
  UNIQUE (classroom_id,learner_uid,learner_workspace_id)
);
CREATE INDEX classroom_enrollments_learner_scope_idx ON classroom_enrollments(learner_workspace_id,learner_uid,classroom_id);

CREATE TABLE assignments (
  id UUID PRIMARY KEY,
  classroom_id UUID NOT NULL REFERENCES classrooms(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 180),
  instructions TEXT NOT NULL CHECK (octet_length(instructions) <= 12000),
  max_points INTEGER NOT NULL CHECK (max_points BETWEEN 1 AND 10000),
  draft_revision INTEGER NOT NULL DEFAULT 1 CHECK (draft_revision > 0),
  current_version INTEGER NOT NULL DEFAULT 0 CHECK (current_version >= 0),
  updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (classroom_id,id)
);

CREATE TABLE assignment_versions (
  assignment_id UUID NOT NULL REFERENCES assignments(id) ON DELETE CASCADE,
  version_no INTEGER NOT NULL CHECK (version_no > 0),
  draft_revision INTEGER NOT NULL CHECK (draft_revision > 0),
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 180),
  instructions TEXT NOT NULL CHECK (octet_length(instructions) BETWEEN 1 AND 12000),
  max_points INTEGER NOT NULL CHECK (max_points BETWEEN 1 AND 10000),
  published_at TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (assignment_id,version_no),
  UNIQUE (assignment_id,draft_revision)
);

CREATE TABLE submissions (
  id UUID PRIMARY KEY,
  classroom_id UUID NOT NULL,
  assignment_id UUID NOT NULL,
  learner_uid TEXT NOT NULL,
  learner_workspace_id TEXT NOT NULL,
  assignment_version INTEGER NOT NULL CHECK (assignment_version > 0),
  current_revision INTEGER NOT NULL DEFAULT 0 CHECK (current_revision >= 0),
  state TEXT NOT NULL DEFAULT 'draft' CHECK (state IN ('draft','submitted','returned','graded')),
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (assignment_id,learner_uid),
  UNIQUE (id,assignment_id),
  FOREIGN KEY (classroom_id,assignment_id) REFERENCES assignments(classroom_id,id) ON DELETE CASCADE,
  FOREIGN KEY (classroom_id,learner_uid,learner_workspace_id)
    REFERENCES classroom_enrollments(classroom_id,learner_uid,learner_workspace_id) ON DELETE CASCADE,
  FOREIGN KEY (assignment_id,assignment_version) REFERENCES assignment_versions(assignment_id,version_no) ON DELETE CASCADE,
  CHECK ((state='draft')=(current_revision=0))
);
CREATE INDEX submissions_scope_idx ON submissions(classroom_id,learner_uid,learner_workspace_id);

CREATE TABLE classwork_drafts (
  submission_id UUID PRIMARY KEY REFERENCES submissions(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0),
  answer TEXT NOT NULL DEFAULT '' CHECK (octet_length(answer) <= 12000),
  step TEXT NOT NULL DEFAULT 'understand' CHECK (step IN ('understand','respond','review','revise')),
  updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE submission_revisions (
  submission_id UUID NOT NULL,
  revision_no INTEGER NOT NULL CHECK (revision_no > 0),
  assignment_id UUID NOT NULL,
  assignment_version INTEGER NOT NULL CHECK (assignment_version > 0),
  answer TEXT NOT NULL CHECK (octet_length(answer) BETWEEN 1 AND 12000),
  submitted_at TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (submission_id,revision_no),
  FOREIGN KEY (submission_id,assignment_id) REFERENCES submissions(id,assignment_id) ON DELETE CASCADE,
  FOREIGN KEY (assignment_id,assignment_version) REFERENCES assignment_versions(assignment_id,version_no) ON DELETE CASCADE
);

CREATE TABLE submission_review_drafts (
  submission_id UUID NOT NULL,
  submission_revision INTEGER NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0),
  feedback TEXT NOT NULL DEFAULT '' CHECK (octet_length(feedback) <= 6000),
  points INTEGER CHECK (points BETWEEN 0 AND 10000),
  updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (submission_id,submission_revision),
  FOREIGN KEY (submission_id,submission_revision) REFERENCES submission_revisions(submission_id,revision_no) ON DELETE CASCADE
);

CREATE TABLE submission_reviews (
  submission_id UUID NOT NULL,
  submission_revision INTEGER NOT NULL,
  decision TEXT NOT NULL CHECK (decision IN ('returned','graded')),
  feedback TEXT NOT NULL CHECK (octet_length(feedback) <= 6000),
  points INTEGER CHECK (points BETWEEN 0 AND 10000),
  released_at TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (submission_id,submission_revision),
  FOREIGN KEY (submission_id,submission_revision) REFERENCES submission_revisions(submission_id,revision_no) ON DELETE CASCADE,
  CHECK ((decision='graded')=(points IS NOT NULL)),
  CHECK (decision<>'returned' OR octet_length(feedback)>0)
);

CREATE TABLE classroom_commands (
  uid TEXT NOT NULL REFERENCES persons(uid) ON DELETE CASCADE,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  command_id UUID NOT NULL,
  request_digest TEXT NOT NULL CHECK (request_digest ~ '^[a-f0-9]{64}$'),
  receipt JSONB NOT NULL CHECK (jsonb_typeof(receipt)='object' AND octet_length(receipt::text)<=2048),
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (uid,workspace_id,command_id)
);

COMMIT;
