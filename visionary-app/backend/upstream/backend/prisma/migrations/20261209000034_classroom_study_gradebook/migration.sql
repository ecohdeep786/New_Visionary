BEGIN;

ALTER TABLE assignments ADD COLUMN practice_questions JSONB NOT NULL DEFAULT '[]'
  CHECK (jsonb_typeof(practice_questions)='array' AND jsonb_array_length(practice_questions)<=8
    AND octet_length(practice_questions::text)<=14000);
ALTER TABLE assignment_versions ADD COLUMN practice_questions JSONB NOT NULL DEFAULT '[]'
  CHECK (jsonb_typeof(practice_questions)='array' AND jsonb_array_length(practice_questions)<=8
    AND octet_length(practice_questions::text)<=14000);

CREATE TABLE classwork_studies (
  submission_id UUID NOT NULL,
  assignment_id UUID NOT NULL,
  assignment_version INTEGER NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision>0),
  question TEXT NOT NULL DEFAULT '' CHECK (octet_length(question)<=8000),
  mode TEXT NOT NULL DEFAULT 'question' CHECK (mode IN ('question','practice')),
  position INTEGER NOT NULL DEFAULT 0 CHECK (position BETWEEN 0 AND 7),
  round INTEGER NOT NULL DEFAULT 0 CHECK (round>=0),
  selected_option INTEGER CHECK (selected_option BETWEEN 0 AND 3),
  updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (submission_id,assignment_version),
  FOREIGN KEY (submission_id,assignment_id) REFERENCES submissions(id,assignment_id) ON DELETE CASCADE,
  FOREIGN KEY (assignment_id,assignment_version) REFERENCES assignment_versions(assignment_id,version_no) ON DELETE CASCADE
);

CREATE TABLE classwork_study_attempts (
  submission_id UUID NOT NULL,
  assignment_version INTEGER NOT NULL,
  position INTEGER NOT NULL CHECK (position BETWEEN 0 AND 7),
  round INTEGER NOT NULL CHECK (round>=0),
  selected_option INTEGER NOT NULL CHECK (selected_option BETWEEN 0 AND 3),
  correct BOOLEAN NOT NULL,
  attempted_at TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (submission_id,assignment_version,position,round),
  FOREIGN KEY (submission_id,assignment_version) REFERENCES classwork_studies(submission_id,assignment_version) ON DELETE CASCADE
);
CREATE INDEX classwork_study_attempts_recent_idx ON classwork_study_attempts(submission_id,assignment_version,round DESC);

CREATE TABLE classroom_gradebook_preferences (
  classroom_id UUID NOT NULL REFERENCES classrooms(id) ON DELETE CASCADE,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  uid TEXT NOT NULL REFERENCES persons(uid) ON DELETE CASCADE,
  assignment_id UUID,
  status TEXT NOT NULL DEFAULT 'all' CHECK (status IN ('all','submitted','returned','graded')),
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision>0),
  updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (classroom_id,workspace_id,uid),
  FOREIGN KEY (classroom_id,assignment_id) REFERENCES assignments(classroom_id,id) ON DELETE CASCADE
);
CREATE INDEX submissions_gradebook_status_idx ON submissions(classroom_id,state,id);

COMMIT;
