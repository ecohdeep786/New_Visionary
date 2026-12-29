import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { inspectDomain, workloads, verifyRecovery } from './domain-index-review.mjs';

const { stagingDatabase, req, backend } = createRequire(import.meta.url)('../data-02/postgres-fixture.cjs');
const { MigrationRunner } = req('./dist/src/data/migration-runner.js');
const { canonicalMigrations } = req('./dist/src/data/migration-registry.js');
const { Prisma } = req('@prisma/client');

test('DATA-01 · current physical authority, selective plans and failed revocation recovery', async t => {
  const fixture = await stagingDatabase();
  try {
    const registry = canonicalMigrations(backend);
    const runner = new MigrationRunner(fixture.store(), registry);
    assert.equal((await runner.applyAll()).applied, registry.length);
    const db = fixture.db;
    const query = (...args) => db.$queryRawUnsafe(...args);
    const report = await inspectDomain(query, Prisma.dmmf.datamodel.models);
    const plans = await workloads(query, sql => db.$executeRawUnsafe(sql));
    t.diagnostic(JSON.stringify({ models: report.models, foreignKeys: report.relations,
      reviewCandidates: report.review.length, plans }));
    await verifyRecovery(query, work => db.$transaction(tx => work((...args) => tx.$queryRawUnsafe(...args))));
    assert.equal((await runner.applyAll()).applied, 0);
    const [retained] = await query(`SELECT count(*)::int AS n FROM workspace_items WHERE workspace_id='w-4'`);
    assert.equal(retained.n, 104);
  } finally {
    await fixture.close();
  }
});
