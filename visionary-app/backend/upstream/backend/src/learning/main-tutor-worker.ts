import 'reflect-metadata';
import { HttpException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import { setTimeout as delay } from 'node:timers/promises';
import { FirebaseAdminService } from '../auth/firebase/firebase-admin.service';
import { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import { assertCloudSqlUrl, quoteIdentifier } from '../data/migration-identities';
import { lessonTutorEnabled } from '../guide/intelligence-gateway';
import { PostgresOverviewStore } from '../overview/postgres-overview.store';
import { workspaceCloudSqlTarget } from '../workspaces/workspace-sql-target';
import { LearningWorkspaceAccess } from './learning-workspace-access';
import { PersonalCurriculumService } from './personal-curriculum.service';
import { PublishedLessonSource } from './published-lesson.source';
import { TutorIntelligenceAdapter } from './tutor-intelligence-adapter';
import { TutorWorker } from './tutor-worker';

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
  const firebase = new FirebaseAdminService(config);
  const accounts = new FirebaseProductService(firebase, config);
  const store = new PostgresOverviewStore(sql, { role, schema, database: url.pathname.slice(1) }, async () => {
    throw Error('The tutor worker reads personal lesson authorization only.');
  });
  const access = new LearningWorkspaceAccess(store);
  const catalogue = new PublishedLessonSource(new PersonalCurriculumService(accounts, store), config);
  const stop = new AbortController();
  const interrupt = () => stop.abort();
  process.once('SIGTERM', interrupt);
  process.once('SIGINT', interrupt);
  try {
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
