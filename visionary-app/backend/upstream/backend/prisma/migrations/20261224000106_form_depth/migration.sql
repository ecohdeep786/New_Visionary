BEGIN;
ALTER TABLE "workspace_form_responses"
  ADD COLUMN IF NOT EXISTS "feedback_released" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "reviewed_at" TIMESTAMPTZ(6),
  ADD COLUMN IF NOT EXISTS "reviewed_by" TEXT;
DROP INDEX IF EXISTS "workspace_form_responses_form_respondent_key";
CREATE INDEX IF NOT EXISTS "workspace_form_responses_respondent_idx"
  ON "workspace_form_responses" ("form_item_id", "respondent_uid", "submitted_at" DESC);
COMMIT;
