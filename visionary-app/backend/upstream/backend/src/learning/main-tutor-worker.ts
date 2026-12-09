import 'reflect-metadata';
import { HttpException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaClient, type Prisma } from '@prisma/client';
import { setTimeout as delay } from 'node:timers/promises';
import { FirebaseAdminService } from '../auth/firebase/firebase-admin.service';
import { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import { assertCloudSqlUrl, quoteIdentifier } from '../data/migration-identities';
import { lessonTutorEnabled } from '../guide/intelligence-gateway';
import { PostgresOverviewStore } from '../overview/postgres-overview.store';
import { workspaceCloudSqlTarget } from '../workspaces/workspace-sql-target';
import { assertWorkspaceRuntimeIdentity } from '../workspaces/workspace-runtime-identity';
import { LearningWorkspaceAccess } from './learning-workspace-access';
import { PersonalCurriculumService } from './personal-curriculum.service';
import { PublishedLessonSource } from './published-lesson.source';
import { TutorIntelligenceAdapter } from './tutor-intelligence-adapter';
import { TutorWorker } from './tutor-worker';

export async function checkTutorWorkerAccess(tx: Prisma.TransactionClient) {
  const [access] = await tx.$queryRaw<{ allowed: boolean }[]>`
    WITH catalogue(name) AS (VALUES ('curriculum_releases'),('curriculum_sources'),('board_master'),('grade_master'),
      ('subject_master'),('book_master'),('chapter_master'),('topic_master'),('subtopic_master'),
      ('published_topic_studies'),('concept_prerequisites')),
    scope(name, column_name) AS (VALUES ('persons','uid'),('workspaces','id'),('workspaces','uid'),('workspaces','isPersonal'),
      ('workspace_memberships','uid'),('workspace_memberships','workspaceId'),('workspace_memberships','role'),
      ('deletion_tombstones','uid'),('deletion_tombstones','resourceType'),('deletion_tombstones','resourceId'))
    SELECT (SELECT bool_and(COALESCE(has_table_privilege(to_regclass(name), 'SELECT'), false)) FROM catalogue)
      AND (SELECT bool_and(COALESCE(has_column_privilege(to_regclass(name), column_name, 'SELECT'), false)) FROM scope)
      AND NOT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname=current_schema() AND c.relkind IN ('r','p')
          AND (has_table_privilege(c.oid, 'INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER') OR
            has_any_column_privilege(c.oid, 'INSERT,UPDATE,REFERENCES'))) AS allowed`;
  if (!access?.allowed) throw Error('The tutor worker SQL grants could not be confirmed.');
}

async function main() {
  const config = new ConfigService();
  if (config.get('NODE_ENV') !== 'production' || !lessonTutorEnabled(config)) throw Error();
  const schema = config.get<string>('DATA_WORKSPACE_SCHEMA') ?? '';
  const role = config.get<string>('TUTOR_WORKER_DATABASE_ROLE') ?? '';
  quoteIdentifier(schema);
  quoteIdentifier(role);
  const url = assertCloudSqlUrl(config.get<string>('TUTOR_WORKER_DATABASE_URL') ?? '', workspaceCloudSqlTarget(config));
  if (role === config.get('DATA_WORKSPACE_RUNTIME_ROLE') || decodeURIComponent(url.username) !== role ||
      url.searchParams.get('schema') !== schema) throw Error();
  const model = new TutorIntelligenceAdapter(config.get<string>('TUTOR_MODEL_ORIGIN') ?? '');
  const sql = new PrismaClient({ datasources: { db: { url: url.href } } });
  const identity = { role, schema, database: url.pathname.slice(1) };
  const firebase = new FirebaseAdminService(config);
  const accounts = new FirebaseProductService(firebase, config);
  const store = new PostgresOverviewStore(sql, identity, async () => {
    throw Error('The tutor worker reads personal lesson authorization only.');
  });
  const access = new LearningWorkspaceAccess(store);
  const catalogue = new PublishedLessonSource(new PersonalCurriculumService(accounts, store), config);
  const stop = new AbortController();
  const interrupt = () => stop.abort();
  process.once('SIGTERM', interrupt);
  process.once('SIGINT', interrupt);
  try {
    await sql.$transaction(async tx => {
      await assertWorkspaceRuntimeIdentity(tx, identity);
      await checkTutorWorkerAccess(tx);
    }, { timeout: 5000, maxWait: 3000 });
    await accounts.confirmDatabaseIdentity();
    const worker = new TutorWorker(accounts.getDatabase(), model, async ({ pin, input }) => {
      try {
        if (await access.currentScope(input.uid, input.workspaceId) !== 'personal') return false;
        await catalogue.confirm(input.uid, input.workspaceId, pin);
        return true;
      } catch (error) {
        if (error instanceof HttpException && [401, 403, 404, 409].includes(error.getStatus())) return false;
        throw error;
      }
    });
    const deadline = Date.now() + 44_000;
    let nextProbe = 0;
    let version: string | null = null;
    while (!stop.signal.aborted && Date.now() < deadline) {
      if (Date.now() >= nextProbe) {
        version = await worker.probe(stop.signal);
        nextProbe = Date.now() + 12_000;
      }
      if (Date.now() >= deadline || stop.signal.aborted) break;
      if (!await worker.runOne(version, stop.signal)) await delay(600, undefined, { signal: stop.signal }).catch(() => undefined);
    }
  } finally {
    process.off('SIGTERM', interrupt);
    process.off('SIGINT', interrupt);
    await Promise.allSettled([sql.$disconnect(), accounts.onModuleDestroy()]);
    await firebase.onModuleDestroy();
  }
}

if (require.main === module) void main().catch(() => {
  console.error(JSON.stringify({ event: 'learning.tutor.worker_failed' }));
  process.exitCode = 1;
});
