BEGIN;

ALTER TABLE "guide_conversations" DROP CONSTRAINT "guide_conversations_contextKind_check";
ALTER TABLE "guide_conversations" ADD CONSTRAINT "guide_conversations_contextKind_check"
  CHECK ("contextKind" IN ('lesson', 'curriculum', 'classwork', 'career'));
ALTER TABLE "guide_conversations" ADD CONSTRAINT "guide_conversations_career_context_check"
  CHECK (CASE WHEN "contextKind" = 'career' THEN
    "contextId" ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    AND "sourceRevision" ~ '^[a-f0-9]{64}$'
  ELSE true END);

CREATE UNIQUE INDEX "guide_conversations_active_career_goal_idx"
  ON "guide_conversations" ("uid", "workspaceId", "contextId", "sourceRevision")
  WHERE "contextKind" = 'career' AND "archivedAt" IS NULL;

-- The worker reads only the current direction fingerprint and the goal's owner and workspace.
ALTER TABLE career_goals ADD COLUMN mentoring_source_revision text GENERATED ALWAYS AS (
  CASE WHEN jsonb_typeof(data->'title')='string' AND jsonb_typeof(data->'category')='string'
    AND jsonb_typeof(data->'skill')='string' AND jsonb_typeof(data->'outcome')='string'
  THEN encode(sha256(decode(replace((
    '["career-mentoring-v1"]'::jsonb || (data->'title') || (data->'category') ||
      (data->'skill') || (data->'outcome')
  )::text, chr(92), chr(92)||chr(92)), 'escape')), 'hex')
  ELSE NULL END
) STORED;

COMMIT;
