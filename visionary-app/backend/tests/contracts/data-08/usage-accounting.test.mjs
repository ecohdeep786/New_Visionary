import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fixture from '../data-02/postgres-fixture.cjs';

const { req, backend, stagingDatabase } = fixture;
const { PrismaClient } = req('@prisma/client');
const { MigrationRunner } = req('./dist/src/data/migration-runner.js');
const { canonicalMigrations } = req('./dist/src/data/migration-registry.js');
const { UsageReservationService } = req('./dist/src/usagereservation/usage-reservation.js');
const { PostgresUsageStore } = req('./dist/src/usagereservation/postgres-usage-store.js');
const limits = { maxTokens: 1000, maxAttempts: 1, maxToolLoops: 0 };

test('KAN-89 concurrent reservations, lost responses and measured settlement use one restricted SQL ledger', async t => {
  const f = await stagingDatabase();
  const { db, runtime, runtimeRole, schema } = f;
  const second = new PrismaClient({ datasources: { db: { url: f.config.runtimeUrl } } });
  t.after(async () => { await second.$disconnect(); await f.close(); });
  const history = canonicalMigrations(backend);
  await new MigrationRunner(f.store(), history.filter(m => m.version < 110)).applyAll();
  const person = await db.person.create({ data: { uid: 'usage-owner' } });
  await new MigrationRunner(f.store(), history).applyAll();
  assert.deepEqual(await db.person.findUniqueOrThrow({ where: { uid: person.uid } }), person);
  assert.deepEqual(await db.$queryRaw`SELECT uid FROM ai_usage_budgets`, []);
  await db.$executeRawUnsafe(`GRANT SELECT, UPDATE (available, revision) ON "${schema}".ai_usage_budgets TO "${runtimeRole}"`);
  await db.$executeRawUnsafe(`GRANT SELECT, INSERT ON "${schema}".ai_usage_events TO "${runtimeRole}"`);
  const owner = { uid: 'usage-owner', workspaceId: 'usage-workspace' };
  const stranger = { uid: 'other', workspaceId: owner.workspaceId };
  const elsewhere = { uid: owner.uid, workspaceId: 'other' };
  const a = new PostgresUsageStore(runtime), b = new PostgresUsageStore(second);
  const one = new UsageReservationService(a), two = new UsageReservationService(b);
  const run = randomUUID();
  const reserve = (svc, amount = 600, key = run) => svc.reserve(owner, amount, limits, key);
  const balance = async () => Number((await db.$queryRaw`SELECT available FROM ai_usage_budgets
    WHERE uid=${owner.uid} AND workspace_id=${owner.workspaceId}`)[0].available);

  await assert.rejects(reserve(one), { code: 'insufficient_quota' });
  await db.$executeRaw`INSERT INTO ai_usage_budgets (uid, workspace_id, allocation, available, enabled)
    VALUES (${owner.uid}, ${owner.workspaceId}, 1000, 1000, true), (${stranger.uid}, ${stranger.workspaceId}, 500, 500, true)`;
  await assert.rejects(runtime.$executeRaw`UPDATE ai_usage_budgets SET allocation=2000`);
  const [left, right] = await Promise.all([reserve(one), reserve(two)]);
  assert.deepEqual(left, right);
  assert.equal(await balance(), 400);
  assert.equal((await a.ledgerFor(owner)).length, 1);
  await assert.rejects(reserve(one, 601), { code: 'run_conflict' });
  await assert.rejects(reserve(two, 401, randomUUID()), { code: 'insufficient_quota' });
  await assert.rejects(two.settle(owner, left.reservationId, 601), { code: 'bound_exceeded' });
  for (const other of [stranger, elsewhere]) {
    assert.equal((await two.settle(other, left.reservationId, 0)).ok, false);
    assert.deepEqual(await b.ledgerFor(other), []);
  }
  // An unknown provider outcome leaves the original hold in place. Only a
  // confirmed measurement may settle it, even if the worker restarts.
  const restarted = new UsageReservationService(new PostgresUsageStore(second));
  assert.deepEqual(await reserve(restarted), left);
  const settle = (svc, used) => svc.settle(owner, left.reservationId, used);
  const replies = await Promise.all([settle(one, 120), settle(restarted, 190)]);
  assert.deepEqual(replies.map(r => r.outcome).sort(), ['duplicate', 'settled']);
  const charged = replies[0].usedTokens;
  assert.equal(replies[1].usedTokens, charged);
  assert.equal(await balance(), 1000 - charged);
  assert.deepEqual(await settle(two, 0), { outcome: 'duplicate', usedTokens: charged, releasedTokens: 0 });
  assert.equal((await reserve(two)).settledUsedTokens, charged);
  const events = await b.ledgerFor(owner);
  assert.deepEqual(events.map(e => [e.kind, e.amountTokens]), [['reserved', 600], ['settled', charged], ['released', 600 - charged]]);
  await assert.rejects(runtime.$executeRaw`DELETE FROM ai_usage_events`);
  await assert.rejects(runtime.$executeRaw`UPDATE ai_usage_events SET amount=0`);

  // Two distinct runs cannot spend the same remaining capacity.
  const race = await Promise.allSettled([reserve(one, 700, randomUUID()), reserve(two, 700, randomUUID())]);
  assert.equal(race.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal(race.find(r => r.status === 'rejected').reason.code, 'insufficient_quota');
  const cancel = race.find(r => r.status === 'fulfilled').value.reservationId;
  await db.$executeRaw`UPDATE ai_usage_budgets SET enabled=false WHERE uid=${owner.uid}`;
  await assert.rejects(reserve(one, 1, randomUUID()), { code: 'insufficient_quota' });
  await db.$executeRawUnsafe("ALTER TABLE ai_usage_events ADD CONSTRAINT interrupt_refund CHECK (kind <> 'released') NOT VALID");
  try {
    await assert.rejects(two.settle(owner, cancel, 0));
    assert.equal(await balance(), 1000 - charged - 700);
    assert.equal((await a.ledgerFor(owner)).length, 4);
  } finally {
    await db.$executeRawUnsafe('ALTER TABLE ai_usage_events DROP CONSTRAINT interrupt_refund');
  }
  assert.equal((await two.settle(owner, cancel, 0)).releasedTokens, 700);
  assert.equal((await one.settle(owner, cancel, 0)).releasedTokens, 0);
  assert.equal(await balance(), 1000 - charged);
  assert.deepEqual((await a.ledgerFor(owner)).slice(0, 3), events);
});
