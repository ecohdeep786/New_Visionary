BEGIN;
-- Conversation/member preferences, unread markers and notification levels.
ALTER TABLE "workspace_conversation_members"
  ADD COLUMN IF NOT EXISTS "pinned" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "hidden_at" TIMESTAMPTZ(6),
  ADD COLUMN IF NOT EXISTS "notification_level" TEXT NOT NULL DEFAULT 'all',
  ADD COLUMN IF NOT EXISTS "muted_until" TIMESTAMPTZ(6),
  ADD COLUMN IF NOT EXISTS "marked_unread_at" TIMESTAMPTZ(6);
ALTER TABLE "workspace_conversation_members" ADD CONSTRAINT "workspace_conversation_members_notification_level_check" CHECK ("notification_level" IN ('all', 'mentions', 'off'));
-- Forward provenance for "Forwarded" presentation.
ALTER TABLE "workspace_messages" ADD COLUMN IF NOT EXISTS "forwarded_from_id" UUID;
ALTER TABLE "workspace_messages" ADD CONSTRAINT "workspace_messages_forwarded_from_fkey" FOREIGN KEY ("forwarded_from_id") REFERENCES "workspace_messages"("id") ON DELETE SET NULL ON UPDATE NO ACTION;
-- Multi-file message attachments. `workspace_messages.attachment_item_id` stays as the first/legacy attachment.
CREATE TABLE IF NOT EXISTS "workspace_message_attachments" (
    "message_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "workspace_message_attachments_pkey" PRIMARY KEY ("message_id", "item_id"),
    CONSTRAINT "workspace_message_attachments_message_fkey" FOREIGN KEY ("message_id") REFERENCES "workspace_messages"("id") ON DELETE CASCADE ON UPDATE NO ACTION
);
CREATE INDEX IF NOT EXISTS "workspace_message_attachments_message_idx" ON "workspace_message_attachments"("message_id");
-- Per-user message stars (Starred shortcut).
CREATE TABLE IF NOT EXISTS "workspace_message_stars" (
    "message_id" UUID NOT NULL,
    "uid" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT "workspace_message_stars_pkey" PRIMARY KEY ("message_id", "uid"),
    CONSTRAINT "workspace_message_stars_message_fkey" FOREIGN KEY ("message_id") REFERENCES "workspace_messages"("id") ON DELETE CASCADE ON UPDATE NO ACTION
);
CREATE INDEX IF NOT EXISTS "workspace_message_stars_uid_idx" ON "workspace_message_stars"("uid");
-- Conversation-wide pinned messages.
CREATE TABLE IF NOT EXISTS "workspace_message_pins" (
    "message_id" UUID NOT NULL,
    "pinned_by" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT "workspace_message_pins_pkey" PRIMARY KEY ("message_id"),
    CONSTRAINT "workspace_message_pins_message_fkey" FOREIGN KEY ("message_id") REFERENCES "workspace_messages"("id") ON DELETE CASCADE ON UPDATE NO ACTION
);
-- Thread follow + per-user read cursor for unread thread counts.
CREATE TABLE IF NOT EXISTS "workspace_thread_follows" (
    "message_id" UUID NOT NULL,
    "uid" TEXT NOT NULL,
    "following" BOOLEAN NOT NULL DEFAULT true,
    "last_read_at" TIMESTAMPTZ(6),
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT "workspace_thread_follows_pkey" PRIMARY KEY ("message_id", "uid"),
    CONSTRAINT "workspace_thread_follows_message_fkey" FOREIGN KEY ("message_id") REFERENCES "workspace_messages"("id") ON DELETE CASCADE ON UPDATE NO ACTION
);
COMMIT;

