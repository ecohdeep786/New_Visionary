import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import { setTimeout as delay } from 'node:timers/promises';
import { assertCloudSqlUrl } from '../data/migration-identities';
import { workspaceCloudSqlTarget } from '../workspaces/workspace-sql-target';
import { BuildCopilotAdapter } from './build-copilot-adapter';
import { BuildCopilotWorker } from './build-copilot-worker';

async function main() {
  const config = new ConfigService();
  const target = workspaceCloudSqlTarget(config);
  const role = target.environment === 'staging' ? 'visionary_staging_copilot_worker' : 'visionary_prod_copilot_worker';
  const url = assertCloudSqlUrl(config.get<string>('BUILD_COPILOT_WORKER_DATABASE_URL') ?? '', target);
  if (config.get('NODE_ENV') !== 'production' || decodeURIComponent(url.username) !== role ||
      url.searchParams.get('schema') !== 'product') throw Error('Invalid Build Copilot worker target.');
  const model = new BuildCopilotAdapter(config.get<string>('BUILD_MODEL_ORIGIN') ?? '');
  const db = new PrismaClient({ datasources: { db: { url: url.href } } });
  const worker = new BuildCopilotWorker(db, { role, schema: 'product', database: target.database }, model);
  const stop = new AbortController();
  const interrupt = () => stop.abort();
  process.once('SIGTERM', interrupt);
  process.once('SIGINT', interrupt);
  try {
    const until = Date.now() + 45_000;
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
  console.error(JSON.stringify({ event: 'build.copilot.worker_failed' }));
  process.exitCode = 1;
});
