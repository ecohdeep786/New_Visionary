BEGIN;
-- Additive fields supporting Messages conversation descriptions and per-member stars.
ALTER TABLE "workspace_conversations" ADD COLUMN "description" TEXT NOT NULL DEFAULT '';
ALTER TABLE "workspace_conversation_members" ADD COLUMN "starred" BOOLEAN NOT NULL DEFAULT false;
COMMIT;
