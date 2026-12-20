BEGIN;

ALTER TABLE classrooms ALTER COLUMN join_code TYPE TEXT USING join_code::text;
ALTER TABLE classrooms ADD COLUMN teacher_name TEXT NOT NULL DEFAULT 'Teacher'
  CHECK (length(teacher_name) BETWEEN 1 AND 100);
ALTER TABLE classrooms ADD COLUMN teacher_device TEXT NOT NULL DEFAULT 'laptop'
  CHECK (teacher_device IN ('laptop','tablet','phone','desktop'));

-- Convert each existing code to a distinct 8-digit code. 7919 is coprime with
-- 100000000, so the randomly ordered row position maps one-to-one into the
-- eight-digit space without exposing classroom creation order.
UPDATE classrooms c
SET join_code = lpad((((n.position * 7919) + 12345678) % 100000000)::text, 8, '0')
FROM (
  SELECT id, row_number() OVER (ORDER BY random()) AS position
  FROM classrooms
) n
WHERE c.id = n.id;

ALTER TABLE classrooms ADD CONSTRAINT classrooms_join_code_short
  CHECK (join_code ~ '^[0-9]{8}$');

ALTER TABLE classroom_enrollments ADD COLUMN status TEXT NOT NULL DEFAULT 'active'
  CHECK (status IN ('active','pending'));
ALTER TABLE classroom_enrollments ADD COLUMN device TEXT NOT NULL DEFAULT 'laptop'
  CHECK (device IN ('laptop','tablet','phone','desktop'));
CREATE INDEX classroom_enrollments_class_status_idx
  ON classroom_enrollments(classroom_id,status,id);

COMMIT;
