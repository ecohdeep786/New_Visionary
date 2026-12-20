BEGIN;
CREATE TABLE classroom_work_marks (
  assignment_id UUID NOT NULL REFERENCES assignments(id) ON DELETE CASCADE,
  enrollment_id UUID NOT NULL REFERENCES classroom_enrollments(id) ON DELETE CASCADE,
  status TEXT CHECK (status IN ('missing','excused')),
  revision INTEGER NOT NULL CHECK (revision>0),
  PRIMARY KEY (assignment_id,enrollment_id)
);
CREATE INDEX classroom_work_marks_member_idx ON classroom_work_marks (enrollment_id);
COMMIT;
