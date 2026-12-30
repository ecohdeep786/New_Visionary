/**
 * AI-07 (KAN-89) — atomic usage reservation, bounded context/tokens/tool
 * loops/attempts, measured usage ledger, terminal settlement and
 * ambiguous-timeout reconciliation without duplicate user debit.
 *
 * Proven here:
 *   1. reservation is ATOMIC: over-quota refuses; two concurrent reservations
 *      of the last unit — exactly one succeeds,
 *   2. bounds enforced BEFORE any spend: tokens/tool loops/attempts refuse
 *      with bound_exceeded,
 *   3. settlement is TERMINAL and idempotent: an ambiguous-timeout retry of the
 *      same settle converges to `duplicate` and NEVER debits twice,
 *   4. the ledger is MEASURED and append-only (reserved/settled/released with
 *      exact amounts),
 *   5. no cross-user leakage: another user's quota/reservations are untouched,
 *   6. wrong-user and unknown-reservation settles fail closed.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const backendRoot = resolve(fileURLToPath(new URL('.', import.meta.url)), '../../../upstream/backend');
const req = createRequire(resolve(backendRoot, 'package.json'));

const { UsageReservationService } = req('./dist/src/usagereservation/usage-reservation.js');
const { InMemoryUsageStore } = req('./dist/src/usagereservation/usage-reservation-lookups.js');

const OWNER = { uid: 'uid_learner_1', workspaceId: 'ws_personal' };
const OTHER = { uid: 'uid_stranger', workspaceId: 'ws_personal' };
const BOUNDS = { maxTokens: 1000, maxToolLoops: 3, maxAttempts: 5 };

async function makeService(quota = 1000) {
  const store = new InMemoryUsageStore();
  store.seedQuota(OWNER, quota);
  store.seedQuota(OTHER, 1000);
  return { store, svc: new UsageReservationService(store) };
}

test('reservation is ATOMIC: over-quota refuses; two concurrent reservations of the last unit — exactly one succeeds', async () => {
  const { store, svc } = await makeService(100);
  const r1 = await svc.reserve(OWNER, 60, BOUNDS);
  assert.equal(r1.reservedTokens, 60);
  assert.equal(store.balanceOf(OWNER), 40);

  // Exactly the remaining balance: this one succeeds.
  const r2 = await svc.reserve(OWNER, 40, BOUNDS);
  assert.equal(r2.reservedTokens, 40);
  assert.equal(store.balanceOf(OWNER), 0);

  // Over quota now: refused.
  await assert.rejects(() => svc.reserve(OWNER, 1, BOUNDS), (e) => e.code === 'insufficient_quota');

  // Concurrency: two reservations racing for the same last unit — from two
  // service instances over the same store (as two requests would).
  const store2 = new InMemoryUsageStore();
  store2.seedQuota(OWNER, 10);
  const svcA = new UsageReservationService(store2);
  const svcB = new UsageReservationService(store2);
  const [a, b] = await Promise.allSettled([svcA.reserve(OWNER, 10, BOUNDS), svcB.reserve(OWNER, 10, BOUNDS)]);
  const granted = [a, b].filter((r) => r.status === 'fulfilled');
  const refused = [a, b].filter((r) => r.status === 'rejected' && r.reason.code === 'insufficient_quota');
  assert.equal(granted.length, 1, 'exactly one reservation wins the last unit');
  assert.equal(refused.length, 1, 'the loser is refused with insufficient_quota');
  assert.equal(store2.balanceOf(OWNER), 0, 'no double deduction');
});

test('bounds enforced BEFORE any spend: tokens, tool loops, attempts refuse with bound_exceeded', async () => {
  const { store, svc } = await makeService();
  await assert.rejects(() => svc.reserve(OWNER, 1001, BOUNDS), (e) => e.code === 'bound_exceeded');
  assert.equal(store.balanceOf(OWNER), 1000, 'no spend happened on a bound refusal');

  // Tool loops and attempts are capped; the Nth+1 use refuses.
  for (let i = 0; i < BOUNDS.maxToolLoops; i++) svc.ensureWithinBound('toolLoop', i, BOUNDS);
  assert.throws(() => svc.ensureWithinBound('toolLoop', BOUNDS.maxToolLoops, BOUNDS), (e) => e.code === 'bound_exceeded');
  for (let i = 0; i < BOUNDS.maxAttempts; i++) svc.ensureWithinBound('attempt', i, BOUNDS);
  assert.throws(() => svc.ensureWithinBound('attempt', BOUNDS.maxAttempts, BOUNDS), (e) => e.code === 'bound_exceeded');
});

test('settlement is TERMINAL and idempotent: an ambiguous-timeout retry NEVER debits twice', async () => {
  const { store, svc } = await makeService(1000);
  const reservation = await svc.reserve(OWNER, 500, BOUNDS);
  assert.equal(store.balanceOf(OWNER), 500);

  // The settle call times out ambiguously after applying; the client retries
  // the SAME settle.
  const first = await svc.settle(OWNER, reservation.reservationId, 320);
  assert.deepEqual(first, { outcome: 'settled', usedTokens: 320, releasedTokens: 180 });
  assert.equal(store.balanceOf(OWNER), 680, '500 reserved − 320 used + 180 released');

  // The retry: converges to duplicate with NO second debit.
  const retry = await svc.settle(OWNER, reservation.reservationId, 320);
  assert.equal(retry.outcome, 'duplicate');
  assert.equal(store.balanceOf(OWNER), 680, 'balance unchanged by the retry — no duplicate user debit');
});

test('the ledger is MEASURED and append-only: reserved/settled/released entries with exact amounts', async () => {
  const { store, svc } = await makeService(1000);
  const reservation = await svc.reserve(OWNER, 500, BOUNDS);
  await svc.settle(OWNER, reservation.reservationId, 320);

  const ledger = await store.ledgerFor(OWNER);
  assert.deepEqual(ledger.map((e) => `${e.kind}:${e.amountTokens}`), ['reserved:500', 'settled:320', 'released:180'], 'measured amounts verbatim');
  const snapshot = JSON.stringify(ledger);

  const r2 = await svc.reserve(OWNER, 100, BOUNDS);
  await svc.settle(OWNER, r2.reservationId, 100);
  const ledger2 = await store.ledgerFor(OWNER);
  assert.equal(JSON.stringify(ledger2.slice(0, 3)), snapshot, 'earlier entries byte-stable (append-only)');
});

test('no cross-user leakage: another user\'s quota and ledger are untouched by this owner\'s activity', async () => {
  const { store, svc } = await makeService(1000);
  const reservation = await svc.reserve(OWNER, 400, BOUNDS);
  await svc.settle(OWNER, reservation.reservationId, 100);

  assert.equal(store.balanceOf(OTHER), 1000, 'other user quota untouched');
  const otherLedger = await store.ledgerFor(OTHER);
  assert.equal(otherLedger.length, 0, 'other user ledger untouched');
});

test('wrong-user and unknown-reservation settles fail closed; unused reservations release fully', async () => {
  const { store, svc } = await makeService(1000);
  const reservation = await svc.reserve(OWNER, 300, BOUNDS);

  const stranger = await svc.settle(OTHER, reservation.reservationId, 100);
  assert.equal(stranger.ok, false);
  assert.equal(stranger.reason, 'not_owner');

  const unknown = await svc.settle(OWNER, 'res_ghost', 100);
  assert.equal(unknown.ok, false);
  assert.equal(unknown.reason, 'unknown_reservation');

  // Fully unused reservation: settle with zero measured usage releases everything.
  const unused = await svc.settle(OWNER, reservation.reservationId, 0);
  assert.deepEqual(unused, { outcome: 'settled', usedTokens: 0, releasedTokens: 300 });
  assert.equal(store.balanceOf(OWNER), 1000, 'the full reservation was released without charge');
});

test('quota and ledger reject malformed bounds and amounts before mutation', async () => {
  const { store, svc } = await makeService(1000);
  const bad = { code: 'bound_exceeded' };
  for (const value of [-1, 1.5, NaN, Infinity, -Infinity, 2 ** 53, '4', null]) {
    await assert.rejects(svc.reserve(OWNER, value, BOUNDS), bad);
    for (const cap of Object.keys(BOUNDS)) {
      await assert.rejects(svc.reserve(OWNER, 1, { ...BOUNDS, [cap]: value }), bad);
    }
    for (const kind of ['toolLoop', 'attempt']) {
      assert.throws(() => svc.ensureWithinBound(kind, value, BOUNDS), bad);
    }
  }
  await assert.rejects(svc.reserve(OWNER, 0, BOUNDS), bad);
  assert.equal(store.balanceOf(OWNER), 1000);
  assert.deepEqual(await store.ledgerFor(OWNER), []);
  const hold = await svc.reserve(OWNER, 200, BOUNDS);
  for (const value of [-1, 1.5, 201, NaN, Infinity, '1', undefined]) {
    await assert.rejects(svc.settle(OWNER, hold.reservationId, value), bad);
  }
  assert.equal(store.balanceOf(OWNER), 800);
  assert.equal((await store.ledgerFor(OWNER)).length, 1);
  assert.equal((await svc.settle(OWNER, hold.reservationId, 0)).releasedTokens, 200);
});

test('concurrent settlements return the one measured result, even to the losing caller', async () => {
  const { store, svc } = await makeService(1000);
  const hold = await svc.reserve(OWNER, 400, BOUNDS);
  const results = await Promise.all([100, 250, 0].map(
    amount => new UsageReservationService(store).settle(OWNER, hold.reservationId, amount)
  ));
  assert.equal(results.filter(r => r.outcome === 'settled').length, 1);
  assert.equal(results.filter(r => r.outcome === 'duplicate').length, 2);
  const winner = results.find(r => r.outcome === 'settled');
  for (const r of results) assert.equal(r.usedTokens, winner.usedTokens);
  assert.equal(store.balanceOf(OWNER), 1000 - winner.usedTokens);
  const entries = await store.ledgerFor(OWNER);
  assert.deepEqual(entries.map(e => e.kind), ['reserved', 'settled', 'released']);
  assert.equal(entries[1].amountTokens, winner.usedTokens);
});

test('a failure while preparing a receipt cannot leave a debit without its ledger entry', async () => {
  const { store, svc } = await makeService(1000);
  const broken = new UsageReservationService(store, () => { throw Error('clock unavailable'); });
  await assert.rejects(broken.reserve(OWNER, 500, BOUNDS), /clock unavailable/);
  assert.equal(store.balanceOf(OWNER), 1000);
  assert.deepEqual(await store.ledgerFor(OWNER), []);
  const hold = await svc.reserve(OWNER, 500, BOUNDS);
  await assert.rejects(broken.settle(OWNER, hold.reservationId, 20), /clock unavailable/);
  assert.equal(store.balanceOf(OWNER), 500);
  assert.equal((await store.ledgerFor(OWNER)).length, 1);
  assert.equal((await svc.settle(OWNER, hold.reservationId, 20)).outcome, 'settled');
});

test('scope is a pair, stays fixed at call time and cannot be changed through a returned record', async () => {
  const { store, svc } = await makeService(1000);
  const first = { uid: 'a|b', workspaceId: 'c' };
  const second = { uid: 'a', workspaceId: 'b|c' };
  store.seedQuota(first, 80);
  store.seedQuota(second, 60);
  const mutable = { ...first };
  const pending = svc.reserve(mutable, 50, BOUNDS);
  Object.assign(mutable, second);
  const hold = await pending;
  assert.deepEqual(hold.owner, first);
  assert.equal(store.balanceOf(first), 30);
  assert.equal(store.balanceOf(second), 60);
  hold.owner.uid = 'changed';
  assert.deepEqual(await svc.settle(second, hold.reservationId, 5), { ok: false, reason: 'not_owner' });
  assert.equal((await svc.settle(first, hold.reservationId, 5)).usedTokens, 5);
  assert.equal(store.balanceOf(first), 75);
  assert.deepEqual(await store.ledgerFor(second), []);
  assert.equal((await store.ledgerFor(first)).length, 3);
});

test('retry a server run after losing the reservation or settlement response without a second debit', async () => {
  const { store, svc } = await makeService(1000);
  const restart = new UsageReservationService(store);
  const holds = await Promise.all([svc, restart].map(s => s.reserve(OWNER, 400, BOUNDS, 'run-1')));
  assert.equal(holds[0].reservationId, holds[1].reservationId);
  assert.equal(store.balanceOf(OWNER), 600);
  await assert.rejects(svc.reserve(OWNER, 300, BOUNDS, 'run-1'), { code: 'run_conflict' });
  const other = await svc.reserve(OTHER, 400, BOUNDS, 'run-1');
  assert.notEqual(other.reservationId, holds[0].reservationId);
  await svc.settle(OWNER, holds[0].reservationId, 100);
  const replay = await restart.reserve(OWNER, 400, BOUNDS, 'run-1');
  assert.equal(replay.status, 'settled');
  assert.equal(replay.settledUsedTokens, 100);
  assert.deepEqual(await restart.settle(OWNER, replay.reservationId, 20),
    { outcome: 'duplicate', usedTokens: 100, releasedTokens: 0 });
  assert.equal(store.balanceOf(OWNER), 900);
  assert.equal((await store.ledgerFor(OWNER)).length, 3);
});

test('a disabled attempt budget cannot reserve tokens and a zero tool budget still permits a plain response', async () => {
  const { store, svc } = await makeService(100);
  await assert.rejects(svc.reserve(OWNER, 25, { ...BOUNDS, maxAttempts: 0 }), { code: 'bound_exceeded' });
  assert.throws(() => svc.ensureWithinBound('unrecognized', 0, BOUNDS), { code: 'bound_exceeded' });
  assert.equal(store.balanceOf(OWNER), 100);
  assert.deepEqual(await store.ledgerFor(OWNER), []);
  await svc.reserve(OWNER, 25, { ...BOUNDS, maxAttempts: 1, maxToolLoops: 0 });
  assert.equal(store.balanceOf(OWNER), 75);
});

test('the local adapter applies the same run and workspace lengths as the durable ledger before reserving', async () => {
  const { store, svc } = await makeService(100);
  for (const actor of [{ ...OWNER, uid: 'a'.repeat(129) }, { ...OWNER, workspaceId: 'a'.repeat(161) }]) {
    await assert.rejects(svc.reserve(actor, 10, BOUNDS), { code: 'not_owner' });
  }
  await assert.rejects(svc.reserve(OWNER, 10, BOUNDS, 'a'.repeat(161)), { code: 'run_conflict' });
  assert.equal(store.balanceOf(OWNER), 100);
  assert.deepEqual(await store.ledgerFor(OWNER), []);
  const first = await svc.reserve(OWNER, 10, BOUNDS, 'a'.repeat(160));
  const again = await svc.reserve(OWNER, 10, BOUNDS, 'a'.repeat(160));
  assert.equal(first.reservationId, again.reservationId);
  assert.equal(store.balanceOf(OWNER), 90);
});

test('read each quota cap once before comparing the request', async () => {
  const { store, svc } = await makeService(1000);
  let reads = 0;
  const caps = { ...BOUNDS, get maxTokens() { return ++reads === 1 ? 1 : NaN; } };
  await assert.rejects(svc.reserve(OWNER, 50, caps), { code: 'bound_exceeded' });
  assert.equal(reads, 1);
  assert.equal(store.balanceOf(OWNER), 1000);
  assert.deepEqual(await store.ledgerFor(OWNER), []);
});

test('the store snapshots owner fields before deriving the balance and receipts', async () => {
  const { store } = await makeService(1000);
  let uids = 0;
  let workspaces = 0;
  const changing = {
    get uid() { return ++uids === 1 ? OWNER.uid : OTHER.uid; },
    get workspaceId() { return ++workspaces === 1 ? OWNER.workspaceId : 'different'; },
  };
  const hold = await store.reserve(changing, 'changing', 80, '2026-01-01T00:00:00.000Z');
  assert.deepEqual(hold.owner, OWNER);
  assert.equal(uids, 1);
  assert.equal(workspaces, 1);
  assert.equal(store.balanceOf(OWNER), 920);
  assert.equal(store.balanceOf(OTHER), 1000);
  assert.deepEqual((await store.ledgerFor(OWNER)).map(e => e.amountTokens), [80]);
  assert.equal((await store.settle(OWNER, hold.reservationId, 0, '2026-01-01T00:00:01.000Z')).releasedTokens, 80);
  assert.equal(store.balanceOf(OWNER), 1000);
});
