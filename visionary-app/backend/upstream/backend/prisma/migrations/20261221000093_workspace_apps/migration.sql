BEGIN;
-- Workspace app domain content: shared native resource content, revisions, comments,
-- calendar, tasks, forms responses, messages, meetings and site publications.
CREATE TABLE "workspace_native_documents" (
    "item_id" UUID NOT NULL,
    "app" TEXT NOT NULL,
    "content" JSONB NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "updated_by" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT "workspace_native_documents_pkey" PRIMARY KEY ("item_id")
);

CREATE TABLE "workspace_resource_revisions" (
    "id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "revision" INTEGER NOT NULL,
    "content" JSONB NOT NULL,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT "workspace_resource_revisions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "workspace_resource_comments" (
    "id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "author_uid" TEXT NOT NULL,
    "block_id" TEXT,
    "kind" TEXT NOT NULL DEFAULT 'comment',
    "body" TEXT NOT NULL,
    "parent_id" UUID,
    "resolved_by" TEXT,
    "resolved_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT "workspace_resource_comments_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "workspace_calendar_events" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "created_by" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "location" TEXT NOT NULL DEFAULT '',
    "meeting_url" TEXT NOT NULL DEFAULT '',
    "starts_at" TIMESTAMPTZ(6) NOT NULL,
    "ends_at" TIMESTAMPTZ(6) NOT NULL,
    "all_day" BOOLEAN NOT NULL DEFAULT false,
    "timezone" TEXT NOT NULL DEFAULT 'UTC',
    "recurrence" JSONB,
    "recurrence_exceptions" JSONB NOT NULL DEFAULT '[]',
    "reminder_minutes" INTEGER,
    "source_kind" TEXT,
    "source_id" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT "workspace_calendar_events_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "workspace_event_attendees" (
    "event_id" UUID NOT NULL,
    "uid" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'invited',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT "workspace_event_attendees_pkey" PRIMARY KEY ("event_id","uid")
);

CREATE TABLE "workspace_tasks" (
    "id" UUID NOT NULL,
    "list_item_id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "parent_id" UUID,
    "title" TEXT NOT NULL,
    "notes" TEXT NOT NULL DEFAULT '',
    "due_at" TIMESTAMPTZ(6),
    "priority" INTEGER NOT NULL DEFAULT 4,
    "assigned_uid" TEXT,
    "assigned_email" TEXT,
    "completed_at" TIMESTAMPTZ(6),
    "completed_by" TEXT,
    "recurrence" TEXT,
    "position" INTEGER NOT NULL DEFAULT 0,
    "created_by" TEXT NOT NULL,
    "updated_by" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
    "deleted_at" TIMESTAMPTZ(6),
    CONSTRAINT "workspace_tasks_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "workspace_form_responses" (
    "id" UUID NOT NULL,
    "form_item_id" UUID NOT NULL,
    "respondent_uid" TEXT NOT NULL,
    "respondent_email" TEXT NOT NULL,
    "schema_revision" INTEGER NOT NULL,
    "schema_snapshot" JSONB NOT NULL,
    "answers" JSONB NOT NULL,
    "score" DOUBLE PRECISION,
    "submitted_at" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT "workspace_form_responses_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "workspace_conversations" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL DEFAULT '',
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT "workspace_conversations_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "workspace_conversation_members" (
    "conversation_id" UUID NOT NULL,
    "uid" TEXT NOT NULL,
    "email" TEXT NOT NULL DEFAULT '',
    "role" TEXT NOT NULL DEFAULT 'member',
    "muted" BOOLEAN NOT NULL DEFAULT false,
    "last_read_at" TIMESTAMPTZ(6),
    "joined_at" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
    "left_at" TIMESTAMPTZ(6),
    CONSTRAINT "workspace_conversation_members_pkey" PRIMARY KEY ("conversation_id","uid")
);

CREATE TABLE "workspace_messages" (
    "id" UUID NOT NULL,
    "conversation_id" UUID NOT NULL,
    "author_uid" TEXT NOT NULL,
    "body" TEXT NOT NULL DEFAULT '',
    "reply_to_id" UUID,
    "attachment_item_id" UUID,
    "edited_at" TIMESTAMPTZ(6),
    "deleted_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT "workspace_messages_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "workspace_message_reactions" (
    "message_id" UUID NOT NULL,
    "uid" TEXT NOT NULL,
    "emoji" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT "workspace_message_reactions_pkey" PRIMARY KEY ("message_id","uid","emoji")
);

CREATE TABLE "workspace_message_reports" (
    "id" UUID NOT NULL,
    "message_id" UUID NOT NULL,
    "reporter_uid" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'open',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT "workspace_message_reports_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "workspace_meetings" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "event_id" UUID,
    "host_uid" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "join_code" TEXT NOT NULL,
    "scheduled_at" TIMESTAMPTZ(6),
    "started_at" TIMESTAMPTZ(6),
    "ended_at" TIMESTAMPTZ(6),
    "status" TEXT NOT NULL DEFAULT 'scheduled',
    "waiting_room" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT "workspace_meetings_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "workspace_meeting_participants" (
    "meeting_id" UUID NOT NULL,
    "uid" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'participant',
    "state" TEXT NOT NULL DEFAULT 'invited',
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT "workspace_meeting_participants_pkey" PRIMARY KEY ("meeting_id","uid")
);

CREATE TABLE "workspace_site_publications" (
    "id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "revision" INTEGER NOT NULL,
    "slug" TEXT NOT NULL,
    "snapshot" JSONB NOT NULL,
    "visibility" TEXT NOT NULL DEFAULT 'private',
    "allowed_uids" JSONB NOT NULL DEFAULT '[]',
    "published_by" TEXT NOT NULL,
    "published_at" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
    "unpublished_at" TIMESTAMPTZ(6),
    CONSTRAINT "workspace_site_publications_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "workspace_native_documents_app_idx" ON "workspace_native_documents"("app");
CREATE UNIQUE INDEX "workspace_resource_revisions_item_revision_key" ON "workspace_resource_revisions"("item_id", "revision");
CREATE INDEX "workspace_resource_revisions_item_idx" ON "workspace_resource_revisions"("item_id", "created_at" DESC);
CREATE INDEX "workspace_resource_comments_item_idx" ON "workspace_resource_comments"("item_id", "created_at");
CREATE INDEX "workspace_calendar_events_workspace_idx" ON "workspace_calendar_events"("workspace_id", "starts_at");
CREATE INDEX "workspace_calendar_events_creator_idx" ON "workspace_calendar_events"("created_by", "starts_at");
CREATE INDEX "workspace_event_attendees_uid_idx" ON "workspace_event_attendees"("uid");
CREATE INDEX "workspace_tasks_list_idx" ON "workspace_tasks"("list_item_id", "deleted_at", "position");
CREATE INDEX "workspace_tasks_workspace_idx" ON "workspace_tasks"("workspace_id", "due_at");
CREATE INDEX "workspace_tasks_assigned_idx" ON "workspace_tasks"("assigned_uid", "completed_at");
CREATE UNIQUE INDEX "workspace_form_responses_form_respondent_key" ON "workspace_form_responses"("form_item_id", "respondent_uid");
CREATE INDEX "workspace_form_responses_form_idx" ON "workspace_form_responses"("form_item_id", "submitted_at");
CREATE INDEX "workspace_conversations_workspace_idx" ON "workspace_conversations"("workspace_id", "updated_at" DESC);
CREATE INDEX "workspace_conversation_members_uid_idx" ON "workspace_conversation_members"("uid", "left_at");
CREATE INDEX "workspace_messages_conversation_idx" ON "workspace_messages"("conversation_id", "created_at");
CREATE INDEX "workspace_message_reports_message_idx" ON "workspace_message_reports"("message_id");
CREATE UNIQUE INDEX "workspace_meetings_join_code_key" ON "workspace_meetings"("join_code");
CREATE INDEX "workspace_meetings_workspace_idx" ON "workspace_meetings"("workspace_id", "scheduled_at");
CREATE INDEX "workspace_meeting_participants_uid_idx" ON "workspace_meeting_participants"("uid");
CREATE INDEX "workspace_site_publications_slug_idx" ON "workspace_site_publications"("slug", "unpublished_at");
CREATE INDEX "workspace_site_publications_item_idx" ON "workspace_site_publications"("item_id", "published_at" DESC);

ALTER TABLE "workspace_native_documents" ADD CONSTRAINT "workspace_native_documents_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "workspace_items"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "workspace_resource_revisions" ADD CONSTRAINT "workspace_resource_revisions_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "workspace_items"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "workspace_resource_comments" ADD CONSTRAINT "workspace_resource_comments_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "workspace_items"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "workspace_event_attendees" ADD CONSTRAINT "workspace_event_attendees_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "workspace_calendar_events"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "workspace_tasks" ADD CONSTRAINT "workspace_tasks_list_item_id_fkey" FOREIGN KEY ("list_item_id") REFERENCES "workspace_items"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "workspace_form_responses" ADD CONSTRAINT "workspace_form_responses_form_item_id_fkey" FOREIGN KEY ("form_item_id") REFERENCES "workspace_items"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "workspace_conversation_members" ADD CONSTRAINT "workspace_conversation_members_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "workspace_conversations"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "workspace_messages" ADD CONSTRAINT "workspace_messages_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "workspace_conversations"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "workspace_message_reactions" ADD CONSTRAINT "workspace_message_reactions_message_id_fkey" FOREIGN KEY ("message_id") REFERENCES "workspace_messages"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "workspace_message_reports" ADD CONSTRAINT "workspace_message_reports_message_id_fkey" FOREIGN KEY ("message_id") REFERENCES "workspace_messages"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "workspace_meeting_participants" ADD CONSTRAINT "workspace_meeting_participants_meeting_id_fkey" FOREIGN KEY ("meeting_id") REFERENCES "workspace_meetings"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "workspace_site_publications" ADD CONSTRAINT "workspace_site_publications_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "workspace_items"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
COMMIT;
