
BEGIN;

ALTER TABLE "local_migration_items" DROP CONSTRAINT "local_migration_items_kind_check";
ALTER TABLE "local_migration_items" ADD CONSTRAINT "local_migration_items_kind_check"
  CHECK ("kind" IN ('learningUnits', 'projectDrafts', 'guideConversations'));

ALTER TABLE "guide_conversations"
  ADD COLUMN "title" TEXT CHECK (length("title") BETWEEN 1 AND 180),
  ADD COLUMN "deviceFingerprint" TEXT,
  ADD CONSTRAINT "guide_conversations_device_identity_key" UNIQUE ("id", "deviceFingerprint"),
  ADD CONSTRAINT "guide_conversations_device_origin_check" CHECK (
    "deviceFingerprint" IS NULL OR ("deviceFingerprint" ~ '^sha256:[0-9a-f]{64}$'
      AND "title" IS NOT NULL AND "contextKind" IS NULL)
  );

CREATE TABLE "guide_device_turns" (
  "conversationId" TEXT NOT NULL,
  "deviceFingerprint" TEXT NOT NULL,
  "sequence" INTEGER NOT NULL CHECK ("sequence" BETWEEN 1 AND 200),
  "role" TEXT NOT NULL CHECK ("role" IN ('user', 'guide')),
  "text" TEXT NOT NULL CHECK (octet_length("text") BETWEEN 1 AND 12000),
  "createdAt" TIMESTAMP(3) NOT NULL,
  PRIMARY KEY ("conversationId", "sequence"),
  CONSTRAINT "guide_device_turns_import_fkey" FOREIGN KEY ("conversationId", "deviceFingerprint")
    REFERENCES "guide_conversations"("id", "deviceFingerprint") ON DELETE CASCADE ON UPDATE NO ACTION
);

COMMIT;
