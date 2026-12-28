BEGIN;
ALTER TABLE assignments ADD COLUMN plan JSONB NOT NULL DEFAULT '{"recipients":[],"topic":"","dueTime":null,"releaseAt":null}'::jsonb
  CHECK (jsonb_typeof(plan) = 'object' AND jsonb_typeof(plan->'recipients') = 'array'
    AND plan ?& ARRAY['recipients','topic','dueTime','releaseAt'] AND jsonb_array_length(plan->'recipients') <= 200);
-- Published versions never store recipient identifiers.
ALTER TABLE assignment_versions ADD COLUMN details JSONB NOT NULL DEFAULT '{"topic":"","dueTime":null}'::jsonb
  CHECK (jsonb_typeof(details) = 'object' AND NOT details ? 'recipients' AND NOT details ? 'releaseAt');
COMMIT;
