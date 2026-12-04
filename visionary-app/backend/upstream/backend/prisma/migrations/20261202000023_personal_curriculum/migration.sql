-- Versioned, source-verified personal curriculum. This migration is additive:
-- legacy master rows are not deleted, reset, or promoted to official releases.
CREATE TABLE "curriculum_releases" (
  "id" TEXT NOT NULL,
  "selectionKey" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "academicYear" TEXT NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 1 CHECK ("revision" > 0),
  "medium" TEXT NOT NULL,
  "exam" TEXT,
  "state" TEXT,
  "status" TEXT NOT NULL DEFAULT 'candidate',
  "isCurrent" BOOLEAN NOT NULL DEFAULT false,
  "manifestDigest" TEXT NOT NULL,
  "publishedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "boardId" TEXT,
  "gradeId" TEXT,
  CONSTRAINT "curriculum_releases_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "curriculum_releases_boardId_fkey" FOREIGN KEY ("boardId") REFERENCES "board_master"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "curriculum_releases_gradeId_fkey" FOREIGN KEY ("gradeId") REFERENCES "grade_master"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "curriculum_release_identity" CHECK ("id" ~ '^[a-z0-9][a-z0-9-]{0,179}$'),
  CONSTRAINT "curriculum_release_digest" CHECK ("manifestDigest" ~ '^[a-f0-9]{64}$'),
  CONSTRAINT "curriculum_release_medium" CHECK ("medium" ~ '^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$'),
  CONSTRAINT "curriculum_release_status" CHECK ("status" IN ('candidate','published','retired')),
  CONSTRAINT "curriculum_release_kind" CHECK ("kind" IN ('school','exam','higher_ed','professional')),
  CONSTRAINT "curriculum_release_shape" CHECK (
    ("kind" = 'school' AND "boardId" IS NOT NULL AND "gradeId" IS NOT NULL AND "exam" IS NULL)
    OR ("kind" = 'exam' AND "exam" IS NOT NULL)
    OR ("kind" IN ('higher_ed','professional'))
  ),
  CONSTRAINT "curriculum_release_publication" CHECK (
    ("status" = 'published' AND "publishedAt" IS NOT NULL)
    OR ("status" IN ('candidate','retired') AND NOT "isCurrent")
  )
);

CREATE UNIQUE INDEX "curriculum_releases_selectionKey_academicYear_revision_key"
  ON "curriculum_releases"("selectionKey", "academicYear", "revision");
CREATE UNIQUE INDEX "curriculum_releases_manifestDigest_key"
  ON "curriculum_releases"("manifestDigest");
CREATE INDEX "curriculum_releases_selectionKey_status_isCurrent_idx"
  ON "curriculum_releases"("selectionKey", "status", "isCurrent");
CREATE INDEX "curriculum_releases_boardId_gradeId_medium_idx"
  ON "curriculum_releases"("boardId", "gradeId", "medium");
CREATE UNIQUE INDEX "curriculum_one_current_release"
  ON "curriculum_releases"("selectionKey") WHERE "isCurrent" AND "status" = 'published';

CREATE TABLE "curriculum_sources" (
  "id" TEXT NOT NULL,
  "provider" TEXT NOT NULL,
  "officialUrl" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "version" TEXT NOT NULL,
  "medium" TEXT NOT NULL,
  "verifiedOn" DATE NOT NULL,
  "sha256" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "curriculum_sources_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "curriculum_source_digest" CHECK ("sha256" ~ '^[a-f0-9]{64}$'),
  CONSTRAINT "curriculum_source_medium" CHECK ("medium" ~ '^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$'),
  CONSTRAINT "curriculum_source_url" CHECK ("officialUrl" ~ '^https://'),
  CONSTRAINT "curriculum_source_kind" CHECK ("kind" IN ('syllabus','textbook','exam-notification'))
);

CREATE UNIQUE INDEX "curriculum_sources_officialUrl_sha256_key"
  ON "curriculum_sources"("officialUrl", "sha256");

ALTER TABLE "subject_master"
  ADD COLUMN "curriculumReleaseId" TEXT,
  ADD COLUMN "sourceId" TEXT,
  ADD CONSTRAINT "subject_master_curriculumReleaseId_fkey"
    FOREIGN KEY ("curriculumReleaseId") REFERENCES "curriculum_releases"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "subject_master_sourceId_fkey"
    FOREIGN KEY ("sourceId") REFERENCES "curriculum_sources"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE UNIQUE INDEX "subject_master_curriculumReleaseId_name_key"
  ON "subject_master"("curriculumReleaseId", "name");
CREATE INDEX "subject_master_sourceId_idx" ON "subject_master"("sourceId");

ALTER TABLE "chapter_master" ADD COLUMN "sourceSection" TEXT;
ALTER TABLE "subject_master" ALTER COLUMN "gradeId" DROP NOT NULL;

CREATE TABLE "concept_prerequisites" (
  "conceptId" TEXT NOT NULL,
  "prerequisiteId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "concept_prerequisites_pkey" PRIMARY KEY ("conceptId", "prerequisiteId"),
  CONSTRAINT "concept_prerequisites_conceptId_fkey" FOREIGN KEY ("conceptId") REFERENCES "subtopic_master"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "concept_prerequisites_prerequisiteId_fkey" FOREIGN KEY ("prerequisiteId") REFERENCES "subtopic_master"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "concept_prerequisites_distinct" CHECK ("conceptId" <> "prerequisiteId")
);
CREATE INDEX "concept_prerequisites_prerequisiteId_idx" ON "concept_prerequisites"("prerequisiteId");

CREATE TABLE "curriculum_exam_rules" (
  "id" TEXT NOT NULL,
  "releaseId" TEXT NOT NULL,
  "conceptId" TEXT NOT NULL,
  "disposition" TEXT NOT NULL,
  "weightage" DECIMAL(5,2),
  "sourceSection" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "curriculum_exam_rules_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "curriculum_exam_rules_releaseId_fkey" FOREIGN KEY ("releaseId") REFERENCES "curriculum_releases"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "curriculum_exam_rules_conceptId_fkey" FOREIGN KEY ("conceptId") REFERENCES "subtopic_master"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "curriculum_exam_rule_disposition" CHECK ("disposition" IN ('included','excluded','advanced')),
  CONSTRAINT "curriculum_exam_rule_weightage" CHECK ("weightage" IS NULL OR "weightage" BETWEEN 0 AND 100)
);
CREATE UNIQUE INDEX "curriculum_exam_rules_releaseId_conceptId_key"
  ON "curriculum_exam_rules"("releaseId", "conceptId");

CREATE TABLE "curriculum_preparation_requests" (
  "id" TEXT NOT NULL,
  "uid" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "selectionKey" TEXT NOT NULL,
  "context" JSONB NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'open',
  "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "resolvedAt" TIMESTAMP(3),
  "releaseId" TEXT,
  CONSTRAINT "curriculum_preparation_requests_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "curriculum_preparation_requests_releaseId_fkey" FOREIGN KEY ("releaseId") REFERENCES "curriculum_releases"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "curriculum_preparation_status" CHECK ("status" IN ('open','ready')),
  CONSTRAINT "curriculum_preparation_context" CHECK (jsonb_typeof("context") = 'object'),
  CONSTRAINT "curriculum_preparation_resolution" CHECK (
    ("status" = 'open' AND "resolvedAt" IS NULL)
    OR ("status" = 'ready' AND "resolvedAt" IS NOT NULL AND "releaseId" IS NOT NULL)
  )
);
CREATE UNIQUE INDEX "curriculum_preparation_requests_uid_workspaceId_selectionKey_key"
  ON "curriculum_preparation_requests"("uid", "workspaceId", "selectionKey");
CREATE INDEX "curriculum_preparation_requests_status_requestedAt_idx"
  ON "curriculum_preparation_requests"("status", "requestedAt");
CREATE INDEX "curriculum_preparation_requests_releaseId_idx"
  ON "curriculum_preparation_requests"("releaseId");
