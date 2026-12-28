BEGIN;

CREATE TABLE "local_migrations" (
    "id" TEXT PRIMARY KEY,
    "uid" TEXT NOT NULL REFERENCES "persons"("uid") ON DELETE CASCADE ON UPDATE CASCADE,
    "workspaceId" TEXT NOT NULL REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "sourceWorkspaceId" TEXT NOT NULL,
    "role" TEXT NOT NULL CHECK ("role" IN ('student', 'professional')),
    "sourceDigest" TEXT NOT NULL CHECK ("sourceDigest" ~ '^sha256:[a-f0-9]{64}$'),
    "commandId" TEXT NOT NULL,
    "manifest" JSONB NOT NULL CHECK (jsonb_typeof("manifest") = 'array'),
    "commitCommandId" TEXT,
    "receiptDigest" TEXT CHECK ("receiptDigest" ~ '^sha256:[a-f0-9]{64}$'),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    CONSTRAINT "local_migrations_consistent_receipt" CHECK (
        ("commitCommandId" IS NULL AND "receiptDigest" IS NULL AND "completedAt" IS NULL) OR
        ("commitCommandId" IS NOT NULL AND "receiptDigest" IS NOT NULL AND "completedAt" IS NOT NULL)
    )
);
CREATE UNIQUE INDEX "local_migrations_uid_sourceDigest_key" ON "local_migrations"("uid", "sourceDigest");
CREATE UNIQUE INDEX "local_migrations_uid_commandId_key" ON "local_migrations"("uid", "commandId");
CREATE INDEX "local_migrations_uid_workspaceId_createdAt_idx" ON "local_migrations"("uid", "workspaceId", "createdAt");

CREATE TABLE "local_migration_batches" (
    "migrationId" TEXT NOT NULL REFERENCES "local_migrations"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "batchIndex" INTEGER NOT NULL CHECK ("batchIndex" >= 0 AND "batchIndex" < 8),
    "commandId" TEXT NOT NULL,
    "appliedAt" TIMESTAMP(3),
    PRIMARY KEY ("migrationId", "batchIndex")
);
CREATE UNIQUE INDEX "local_migration_batches_migrationId_commandId_key" ON "local_migration_batches"("migrationId", "commandId");

CREATE TABLE "local_migration_items" (
    "migrationId" TEXT NOT NULL REFERENCES "local_migrations"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "batchIndex" INTEGER NOT NULL,
    "sourceId" TEXT NOT NULL,
    "kind" TEXT NOT NULL CHECK ("kind" = 'learningUnits'),
    "objectId" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL CHECK ("fingerprint" ~ '^sha256:[a-f0-9]{64}$'),
    PRIMARY KEY ("migrationId", "kind", "sourceId"),
    FOREIGN KEY ("migrationId", "batchIndex") REFERENCES "local_migration_batches"("migrationId", "batchIndex") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "local_migration_items_migrationId_batchIndex_idx" ON "local_migration_items"("migrationId", "batchIndex");

COMMIT;
