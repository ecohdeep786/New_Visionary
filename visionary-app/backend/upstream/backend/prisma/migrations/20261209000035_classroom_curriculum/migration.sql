BEGIN;

-- Keep the pin even if the catalog withdraws the topic or release.
ALTER TABLE assignments ADD COLUMN curriculum_link JSONB,
  ADD CONSTRAINT classroom_assignment_curriculum_link CHECK (
    curriculum_link IS NULL OR (
      jsonb_typeof(curriculum_link)='object' AND curriculum_link ?& ARRAY['releaseId','topicId','digest']
      AND jsonb_typeof(curriculum_link->'releaseId')='string' AND curriculum_link->>'releaseId' ~ '^[a-z0-9][a-z0-9-]{0,179}$'
      AND jsonb_typeof(curriculum_link->'topicId')='string' AND length(curriculum_link->>'topicId') BETWEEN 1 AND 600
      AND curriculum_link->>'topicId' ~ '^[A-Za-z0-9_.:~-]+$'
      AND jsonb_typeof(curriculum_link->'digest')='string' AND curriculum_link->>'digest' ~ '^[a-f0-9]{64}$'
      AND octet_length(curriculum_link::text)<=1000
    )
  );

ALTER TABLE assignment_versions ADD COLUMN curriculum_link JSONB,
  ADD CONSTRAINT classroom_published_curriculum_link CHECK (
    curriculum_link IS NULL OR (
      jsonb_typeof(curriculum_link)='object' AND curriculum_link ?& ARRAY['releaseId','topicId','digest']
      AND jsonb_typeof(curriculum_link->'releaseId')='string' AND curriculum_link->>'releaseId' ~ '^[a-z0-9][a-z0-9-]{0,179}$'
      AND jsonb_typeof(curriculum_link->'topicId')='string' AND length(curriculum_link->>'topicId') BETWEEN 1 AND 600
      AND curriculum_link->>'topicId' ~ '^[A-Za-z0-9_.:~-]+$'
      AND jsonb_typeof(curriculum_link->'digest')='string' AND curriculum_link->>'digest' ~ '^[a-f0-9]{64}$'
      AND octet_length(curriculum_link::text)<=1000
    )
  );

CREATE INDEX classroom_published_curriculum_lookup_idx ON assignment_versions(assignment_id,version_no)
  WHERE curriculum_link IS NOT NULL;

COMMIT;
