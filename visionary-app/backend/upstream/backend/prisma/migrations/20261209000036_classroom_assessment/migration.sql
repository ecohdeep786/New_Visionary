BEGIN;

ALTER TABLE assignments ADD COLUMN due_date DATE,
  ADD COLUMN rubric JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD CONSTRAINT classroom_assignment_due_date CHECK (due_date BETWEEN DATE '0001-01-01' AND DATE '9999-12-31'),
  ADD CONSTRAINT classroom_assignment_rubric CHECK (CASE WHEN jsonb_typeof(rubric)='array'
    THEN jsonb_array_length(rubric)<=12 AND octet_length(rubric::text)<=16000 ELSE false END);

ALTER TABLE assignment_versions ADD COLUMN due_date DATE,
  ADD COLUMN rubric JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD CONSTRAINT classroom_published_due_date CHECK (due_date BETWEEN DATE '0001-01-01' AND DATE '9999-12-31'),
  ADD CONSTRAINT classroom_published_rubric CHECK (CASE WHEN jsonb_typeof(rubric)='array'
    THEN jsonb_array_length(rubric)<=12 AND octet_length(rubric::text)<=16000 ELSE false END);

ALTER TABLE submission_review_drafts ADD COLUMN rubric_scores JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD CONSTRAINT classroom_draft_rubric_scores CHECK (CASE WHEN jsonb_typeof(rubric_scores)='array'
    THEN jsonb_array_length(rubric_scores)<=12 AND octet_length(rubric_scores::text)<=1600 ELSE false END);

ALTER TABLE submission_reviews ADD COLUMN rubric_scores JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD CONSTRAINT classroom_released_rubric_scores CHECK (CASE WHEN jsonb_typeof(rubric_scores)='array'
    THEN jsonb_array_length(rubric_scores)<=12 AND octet_length(rubric_scores::text)<=1600
      AND (decision='graded' OR rubric_scores='[]'::jsonb) ELSE false END);

COMMIT;
