BEGIN;
-- Additive fields supporting meeting room chat and hand raising while media transport stays blocked.
ALTER TABLE "workspace_meeting_participants" ADD COLUMN "hand_raised" BOOLEAN NOT NULL DEFAULT false;
CREATE TABLE "workspace_meeting_messages" (
  "id" UUID NOT NULL,
  "meeting_id" UUID NOT NULL,
  "author_uid" TEXT NOT NULL,
  "email" TEXT NOT NULL DEFAULT '',
  "body" TEXT NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT "workspace_meeting_messages_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "workspace_meeting_messages_meeting_idx" ON "workspace_meeting_messages"("meeting_id", "created_at");
ALTER TABLE "workspace_meeting_messages" ADD CONSTRAINT "workspace_meeting_messages_meeting_id_fkey" FOREIGN KEY ("meeting_id") REFERENCES "workspace_meetings"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
COMMIT;
