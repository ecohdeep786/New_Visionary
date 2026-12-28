BEGIN;

-- A bounded, self-contained avatar carried with each classroom relationship so
-- rosters and gradebooks render the person without reading the identity store.
ALTER TABLE classrooms ADD COLUMN teacher_photo TEXT NOT NULL DEFAULT ''
  CHECK (length(teacher_photo) <= 16000);
ALTER TABLE classroom_enrollments ADD COLUMN learner_photo TEXT NOT NULL DEFAULT ''
  CHECK (length(learner_photo) <= 16000);

COMMIT;
