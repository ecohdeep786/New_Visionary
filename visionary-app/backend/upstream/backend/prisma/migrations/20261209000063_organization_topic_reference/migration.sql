BEGIN;

ALTER TABLE organization_curriculum_assignments
  DROP CONSTRAINT organization_curriculum_assignments_topic_id_check,
  ADD CONSTRAINT organization_curriculum_topic_reference_check
    CHECK (char_length(topic_id) BETWEEN 1 AND 600 AND topic_id ~ '^[A-Za-z0-9_.:~-]+$');

COMMIT;
