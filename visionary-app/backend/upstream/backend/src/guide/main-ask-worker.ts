import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import { setTimeout as delay } from 'node:timers/promises';
import { assertCloudSqlUrl, quoteIdentifier } from '../data/migration-identities';
import { workspaceCloudSqlTarget } from '../workspaces/workspace-sql-target';
import { AskIntelligenceAdapter } from './ask-intelligence-adapter';
import { AskRunWorker } from './ask-run-worker';

async function main() {
  const config = new ConfigService();
  const schema = config.get<string>('DATA_WORKSPACE_SCHEMA') ?? '';
  const role = config.get<string>('GUIDE_WORKER_DATABASE_ROLE') ?? '';
  quoteIdentifier(schema);
  quoteIdentifier(role);
  const url = assertCloudSqlUrl(config.get<string>('GUIDE_WORKER_DATABASE_URL') ?? '', workspaceCloudSqlTarget(config));
  if (config.get('NODE_ENV') !== 'production' || role === config.get('DATA_WORKSPACE_RUNTIME_ROLE') ||
      decodeURIComponent(url.username) !== role || url.searchParams.get('schema') !== schema) throw Error();
  const model = new AskIntelligenceAdapter(config.get<string>('GUIDE_MODEL_ORIGIN') ?? '');
  const db = new PrismaClient({ datasources: { db: { url: url.href } } });
  const worker = new AskRunWorker(db, { role, schema, database: url.pathname.slice(1) }, model, config.get('DATA_CLASSROOM_ENABLED') === 'true');
  const stop = new AbortController();
  const interrupt = () => stop.abort();
  process.once('SIGTERM', interrupt);
  process.once('SIGINT', interrupt);
  try {
    const until = Date.now() + 44_000;
    let version: string | null = null;
    let nextProbe = 0;
    while (!stop.signal.aborted && Date.now() < until) {
      if (Date.now() >= nextProbe) {
        version = await worker.probe(stop.signal);
        nextProbe = Date.now() + 12_000;
      }
      if (Date.now() >= until) break;
      if (!await worker.runOne(version, stop.signal)) await delay(800, undefined, { signal: stop.signal }).catch(() => undefined);
    }
  } finally {
    process.off('SIGTERM', interrupt);
    process.off('SIGINT', interrupt);
    await db.$disconnect();
  }
}

void main().catch(() => {
  // The database URL, UID, source material, and response never go to worker logs.
  console.error(JSON.stringify({ event: 'guide.ask.worker_failed' }));
  process.exitCode = 1;
});
