BEGIN;

CREATE TABLE "guide_conversations" (
    "id" TEXT PRIMARY KEY,
    "uid" TEXT NOT NULL REFERENCES "persons"("uid") ON DELETE CASCADE ON UPDATE CASCADE,
    "workspaceId" TEXT NOT NULL REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "contextKind" TEXT CHECK ("contextKind" IN ('lesson', 'curriculum')),
    "contextId" TEXT,
    "sourceRevision" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "archivedAt" TIMESTAMP(3),
    CHECK (("contextKind" IS NULL AND "contextId" IS NULL AND "sourceRevision" IS NULL)
        OR ("contextKind" IS NOT NULL AND "contextId" IS NOT NULL AND "sourceRevision" IS NOT NULL))
);
CREATE INDEX "guide_conversations_owner_history_idx" ON "guide_conversations"("uid", "workspaceId", "updatedAt", "id");

CREATE TABLE "guide_drafts" (
    "conversationId" TEXT PRIMARY KEY REFERENCES "guide_conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "text" TEXT NOT NULL CHECK (length("text") <= 4000),
    "revision" INTEGER NOT NULL CHECK ("revision" > 0),
    "selectionStart" INTEGER NOT NULL CHECK ("selectionStart" BETWEEN 0 AND 4000),
    "selectionEnd" INTEGER NOT NULL CHECK ("selectionEnd" BETWEEN "selectionStart" AND 4000),
    "scrollTop" INTEGER NOT NULL CHECK ("scrollTop" BETWEEN 0 AND 1000000),
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "guide_runs" (
    "id" TEXT PRIMARY KEY,
    "conversationId" TEXT NOT NULL REFERENCES "guide_conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "status" TEXT NOT NULL CHECK ("status" IN ('pending', 'running', 'completed', 'failed', 'cancelled')),
    "adapterVersion" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE ("conversationId", "id")
);
CREATE UNIQUE INDEX "guide_runs_one_active_idx" ON "guide_runs"("conversationId") WHERE "status" IN ('pending', 'running');
CREATE INDEX "guide_runs_conversationId_createdAt_id_idx" ON "guide_runs"("conversationId", "createdAt", "id");

CREATE TABLE "guide_turns" (
    "conversationId" TEXT NOT NULL REFERENCES "guide_conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "sequence" INTEGER NOT NULL CHECK ("sequence" > 0),
    "role" TEXT NOT NULL CHECK ("role" IN ('user', 'guide')),
    "text" TEXT NOT NULL CHECK (octet_length("text") BETWEEN 1 AND 12000),
    "sources" JSONB NOT NULL DEFAULT '[]' CHECK (jsonb_typeof("sources") = 'array' AND octet_length("sources"::text) <= 4000),
    "runId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY ("conversationId", "sequence"),
    FOREIGN KEY ("conversationId", "runId") REFERENCES "guide_runs"("conversationId", "id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "guide_run_events" (
    "runId" TEXT NOT NULL REFERENCES "guide_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "sequence" INTEGER NOT NULL CHECK ("sequence" > 0),
    "state" TEXT NOT NULL CHECK ("state" IN ('pending', 'running', 'completed', 'failed', 'cancelled')),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY ("runId", "sequence")
);

COMMIT;
