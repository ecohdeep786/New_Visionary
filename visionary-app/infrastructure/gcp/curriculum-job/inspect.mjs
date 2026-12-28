import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function relationExists(name) {
  const rows = await prisma.$queryRaw`SELECT to_regclass(${'product.' + name}) IS NOT NULL AS present`;
  return rows[0].present === true;
}

try {
  const target = await prisma.$queryRaw`SELECT current_database() AS database, current_schema() AS schema, current_user AS role`;
  const tables = await prisma.$queryRaw`SELECT table_name AS name FROM information_schema.tables WHERE table_schema = 'product' ORDER BY table_name`;
  const result = { target: target[0], tables: tables.map(row => row.name) };

  if (await relationExists('_visionary_migrations')) {
    result.domainMigrations = await prisma.$queryRaw`SELECT version, name, status, "appliedAt" FROM product."_visionary_migrations" ORDER BY sequence`;
  }
  if (await relationExists('_prisma_migrations')) {
    result.prismaMigrations = await prisma.$queryRaw`SELECT migration_name AS name, finished_at AS "finishedAt", rolled_back_at AS "rolledBackAt" FROM product."_prisma_migrations" ORDER BY started_at`;
  }

  if (await relationExists('curriculum_releases')) {
    const counts = await prisma.$queryRaw`SELECT
      (SELECT count(*) FROM product.curriculum_releases)::int AS releases,
      (SELECT count(*) FROM product.curriculum_releases WHERE "isCurrent" AND status = 'published')::int AS "currentReleases",
      (SELECT count(*) FROM product.curriculum_sources)::int AS sources,
      (SELECT count(*) FROM product.subject_master WHERE "curriculumReleaseId" IS NOT NULL)::int AS subjects,
      (SELECT count(*) FROM product.book_master b JOIN product.subject_master s ON s.id = b."subjectId" WHERE s."curriculumReleaseId" IS NOT NULL)::int AS books,
      (SELECT count(*) FROM product.chapter_master c JOIN product.book_master b ON b.id = c."bookId" JOIN product.subject_master s ON s.id = b."subjectId" WHERE s."curriculumReleaseId" IS NOT NULL)::int AS chapters,
      (SELECT count(*) FROM product.topic_master t JOIN product.chapter_master c ON c.id = t."chapterId" JOIN product.book_master b ON b.id = c."bookId" JOIN product.subject_master s ON s.id = b."subjectId" WHERE s."curriculumReleaseId" IS NOT NULL)::int AS topics,
      (SELECT count(*) FROM product.subtopic_master n JOIN product.topic_master t ON t.id = n."topicId" JOIN product.chapter_master c ON c.id = t."chapterId" JOIN product.book_master b ON b.id = c."bookId" JOIN product.subject_master s ON s.id = b."subjectId" WHERE s."curriculumReleaseId" IS NOT NULL)::int AS concepts,
      (SELECT count(*) FROM product.curriculum_exam_rules)::int AS "examRules",
      (SELECT count(*) FROM product.curriculum_preparation_requests)::int AS "preparationRequests"`;
    result.curriculum = counts[0];
    result.releases = await prisma.$queryRaw`SELECT id, "selectionKey", "academicYear", revision, medium, status, "isCurrent", "manifestDigest" FROM product.curriculum_releases ORDER BY "selectionKey", "academicYear", revision`;
  }

  result.runtimeGrants = await prisma.$queryRaw`SELECT c.relname AS table,
    has_table_privilege('visionary_staging_runtime', c.oid, 'SELECT') AS select,
    has_table_privilege('visionary_staging_runtime', c.oid, 'INSERT') AS insert,
    has_table_privilege('visionary_staging_runtime', c.oid, 'UPDATE') AS update,
    has_table_privilege('visionary_staging_runtime', c.oid, 'DELETE') AS delete
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'product' AND c.relkind = 'r' AND c.relname IN
      ('curriculum_releases', 'curriculum_sources', 'curriculum_exam_rules', 'concept_prerequisites',
       'board_master', 'grade_master', 'subject_master', 'book_master', 'chapter_master', 'topic_master',
       'subtopic_master', 'curriculum_preparation_requests') ORDER BY c.relname`;

  console.log(JSON.stringify(result, null, 2));
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Curriculum inspection failed.');
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
