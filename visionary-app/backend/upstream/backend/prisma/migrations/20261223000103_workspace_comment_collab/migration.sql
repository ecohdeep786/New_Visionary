BEGIN;
-- Comment collaboration: assignment, mentions and lightweight reactions.
-- Additive only; existing comments keep empty mentions and no assignee.
ALTER TABLE "workspace_resource_comments"
  ADD COLUMN "assignee_uid" TEXT,
  ADD COLUMN "mentions" JSONB NOT NULL DEFAULT '[]',
  ADD CONSTRAINT "workspace_resource_comments_mentions_array" CHECK (jsonb_typeof("mentions") = 'array');
CREATE TABLE "workspace_resource_comment_reactions" (
  "comment_id" UUID NOT NULL,
  "uid" TEXT NOT NULL,
  "emoji" TEXT NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT "workspace_resource_comment_reactions_pkey" PRIMARY KEY ("comment_id", "uid", "emoji")
);
CREATE INDEX "workspace_resource_comment_reactions_comment_idx" ON "workspace_resource_comment_reactions"("comment_id");
ALTER TABLE "workspace_resource_comment_reactions"
  ADD CONSTRAINT "workspace_resource_comment_reactions_comment_id_fkey"
  FOREIGN KEY ("comment_id") REFERENCES "workspace_resource_comments"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
COMMIT;
