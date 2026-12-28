BEGIN;
-- Additive fields supporting Tasks stars and labels.
ALTER TABLE "workspace_tasks" ADD COLUMN "starred" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "workspace_tasks" ADD COLUMN "labels" JSONB NOT NULL DEFAULT '[]';
COMMIT;
