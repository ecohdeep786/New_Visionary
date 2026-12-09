BEGIN;

ALTER TABLE classwork_drafts
  ADD COLUMN editor_position JSONB
    CHECK (jsonb_typeof(editor_position) = 'object' AND octet_length(editor_position::text) <= 256);

ALTER TABLE submission_review_drafts
  ADD COLUMN editor_position JSONB
    CHECK (jsonb_typeof(editor_position) = 'object' AND octet_length(editor_position::text) <= 256);

ALTER TABLE classwork_studies
  ADD COLUMN editor_position JSONB
    CHECK (jsonb_typeof(editor_position) = 'object' AND octet_length(editor_position::text) <= 256);

COMMIT;
