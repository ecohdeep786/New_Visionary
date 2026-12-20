BEGIN;
ALTER TABLE assignments ADD COLUMN materials JSONB NOT NULL DEFAULT '[]'::jsonb
  CHECK (jsonb_typeof(materials) = 'array' AND jsonb_array_length(materials) <= 6 AND octet_length(materials::text) <= 25000);
ALTER TABLE assignment_versions ADD COLUMN materials JSONB NOT NULL DEFAULT '[]'::jsonb
  CHECK (jsonb_typeof(materials) = 'array' AND jsonb_array_length(materials) <= 6 AND octet_length(materials::text) <= 25000);
COMMIT;
