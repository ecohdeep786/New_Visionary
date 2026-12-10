BEGIN;

ALTER TABLE resource_drafts ADD COLUMN checks JSONB NOT NULL DEFAULT '[]'::jsonb
  CHECK (jsonb_typeof(checks)='array' AND jsonb_array_length(checks)<=10);
ALTER TABLE assignments ADD COLUMN checks JSONB NOT NULL DEFAULT '[]'::jsonb
  CHECK (jsonb_typeof(checks)='array' AND jsonb_array_length(checks)<=10);
ALTER TABLE assignment_versions ADD COLUMN checks JSONB NOT NULL DEFAULT '[]'::jsonb
  CHECK (jsonb_typeof(checks)='array' AND jsonb_array_length(checks)<=10);

CREATE TABLE classwork_response_drafts (
  submission_id UUID NOT NULL,
  assignment_id UUID NOT NULL,
  assignment_version INTEGER NOT NULL,
  responses JSONB NOT NULL CHECK (jsonb_typeof(responses)='array' AND jsonb_array_length(responses)<=10
    AND octet_length(responses::text)<=12512),
  PRIMARY KEY (submission_id,assignment_version),
  FOREIGN KEY (submission_id,assignment_id) REFERENCES submissions(id,assignment_id) ON DELETE CASCADE,
  FOREIGN KEY (assignment_id,assignment_version) REFERENCES assignment_versions(assignment_id,version_no) ON DELETE CASCADE
);

ALTER TABLE submission_revisions ADD COLUMN responses JSONB NOT NULL DEFAULT '[]'::jsonb
  CHECK (jsonb_typeof(responses)='array' AND jsonb_array_length(responses)<=10 AND octet_length(responses::text)<=12512);
ALTER TABLE submission_revisions DROP CONSTRAINT submission_revisions_answer_check,
  ADD CONSTRAINT submission_revisions_answer_check CHECK (octet_length(answer)<=12000
    AND (octet_length(answer)>0 OR jsonb_array_length(responses)>0));

COMMIT;
