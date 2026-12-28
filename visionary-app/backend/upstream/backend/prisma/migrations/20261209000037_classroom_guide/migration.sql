BEGIN;

ALTER TABLE "guide_conversations" DROP CONSTRAINT "guide_conversations_contextKind_check";
ALTER TABLE "guide_conversations" ADD CONSTRAINT "guide_conversations_contextKind_check"
  CHECK ("contextKind" IN ('lesson', 'curriculum', 'classwork'));
ALTER TABLE "guide_conversations" ADD CONSTRAINT "guide_conversations_classwork_context_check"
  CHECK (CASE WHEN "contextKind" = 'classwork' THEN
    "contextId" ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    AND CASE WHEN "sourceRevision" ~ '^[1-9][0-9]{0,9}$' THEN "sourceRevision"::bigint <= 2147483647 ELSE false END
  ELSE true END);

CREATE UNIQUE INDEX "guide_conversations_active_classwork_version_idx"
  ON "guide_conversations" ("uid", "workspaceId", "contextId", "sourceRevision")
  WHERE "contextKind" = 'classwork' AND "archivedAt" IS NULL;

COMMIT;
