BEGIN;

-- CreateEnum
CREATE TYPE "ActivityStatus" AS ENUM ('NOT_STARTED', 'IN_PROGRESS', 'WAITING', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ActivityKind" AS ENUM ('LEARN', 'PRACTICE', 'BUILD', 'ASK', 'CLASSWORK', 'PREPARE', 'REVIEW', 'GUARDIAN_REPORT', 'CAREER', 'ORGANIZATION', 'SUPPORT');

-- AlterTable
ALTER TABLE "command_results" ADD COLUMN     "expectedRevision" INTEGER,
ADD COLUMN     "objectId" TEXT,
ADD COLUMN     "objectType" TEXT;

-- CreateTable
CREATE TABLE "activities" (
    "id" TEXT NOT NULL,
    "uid" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "kind" "ActivityKind" NOT NULL,
    "objectType" TEXT NOT NULL,
    "objectId" TEXT NOT NULL,
    "route" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "subtitle" TEXT,
    "status" "ActivityStatus" NOT NULL DEFAULT 'IN_PROGRESS',
    "currentStep" TEXT NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 0,
    "lastCheckpointId" TEXT,
    "lastOpenedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "activities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "activity_checkpoints" (
    "id" TEXT NOT NULL,
    "activityId" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "stepKey" TEXT NOT NULL,
    "position" JSONB NOT NULL,
    "draftRef" TEXT,
    "clientId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "activity_checkpoints_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "activity_drafts" (
    "id" TEXT NOT NULL,
    "activityId" TEXT NOT NULL,
    "uid" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "content" JSONB NOT NULL,
    "contentDigest" TEXT NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "activity_drafts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "activities_uid_workspaceId_status_updatedAt_id_idx" ON "activities"("uid", "workspaceId", "status", "updatedAt", "id");

-- CreateIndex
CREATE INDEX "activities_uid_workspaceId_kind_updatedAt_id_idx" ON "activities"("uid", "workspaceId", "kind", "updatedAt", "id");

-- CreateIndex
CREATE UNIQUE INDEX "activities_uid_workspaceId_kind_objectType_objectId_key" ON "activities"("uid", "workspaceId", "kind", "objectType", "objectId");

-- CreateIndex
CREATE INDEX "activity_checkpoints_activityId_createdAt_idx" ON "activity_checkpoints"("activityId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "activity_checkpoints_activityId_revision_key" ON "activity_checkpoints"("activityId", "revision");

-- CreateIndex
CREATE UNIQUE INDEX "activity_drafts_activityId_key" ON "activity_drafts"("activityId");

-- CreateIndex
CREATE INDEX "activity_drafts_uid_workspaceId_kind_idx" ON "activity_drafts"("uid", "workspaceId", "kind");

-- AddForeignKey
ALTER TABLE "activities" ADD CONSTRAINT "activities_uid_fkey" FOREIGN KEY ("uid") REFERENCES "persons"("uid") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activities" ADD CONSTRAINT "activities_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activity_checkpoints" ADD CONSTRAINT "activity_checkpoints_activityId_fkey" FOREIGN KEY ("activityId") REFERENCES "activities"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activity_drafts" ADD CONSTRAINT "activity_drafts_activityId_fkey" FOREIGN KEY ("activityId") REFERENCES "activities"("id") ON DELETE CASCADE ON UPDATE CASCADE;

COMMIT;
