/**
 * AI-09 (KAN-91) — remove raw private-text logging; classroom/NAT fairness,
 * provider 429/outage handling, and policy revocation honored mid-run.
 *
 * Proven here:
 *   1. NO raw private text in logs: every private string becomes a typed
 *      length-noting placeholder; the original content appears nowhere in the
 *      record (provable),
 *   2. classroom/NAT fairness: a shared egress window caps the aggregate rate —
 *      one learner cannot starve the classroom; exhausted windows refuse,
 *   3. provider 429/outage: honest refusals, no silent degradation,
 *   4. policy revocation mid-run stops the run: partial stays partial, no
 *      further provider work; an active policy keeps the run going.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const backendRoot = resolve(fileURLToPath(new URL('.', import.meta.url)), '../../../upstream/backend');
const req = createRequire(resolve(backendRoot, 'package.json'));

const { MlResilienceService } = req('./dist/contracts/mlresilience/ml-resilience.js');
const { InMemoryResilienceStore } = req('./dist/contracts/mlresilience/ml-resilience-lookups.js');

const CALLER = { uid: 'uid_learner_1', workspaceId: 'ws_class_9b', egressId: 'egress_classroom_1' };

const limits = { windowMs: 60000, aggregate: 3, perLearner: 1 };
async function makeService(now = () => 100, config = limits) {
  const store = new InMemoryResilienceStore(config, now);
  store.setPolicyActive(CALLER, true);
  return { store, svc: new MlResilienceService(store) };
}

// ---------------------------------------------------------------------------

test('NO raw private text in logs: private strings become typed length-noting placeholders, provably absent', async () => {
  const { svc } = await makeService();
  const rawQuery = 'Why does the moon change shape every night exactly?';
  const rawResponse = 'The moon reflects sunlight and orbits Earth, so we see different fractions illuminated.';
  const record = svc.redactForLog('ml.teaching_turn', {
    uid: 42,
    queryText: rawQuery,
    responseText: rawResponse,
  });

  // The placeholders note length, not content.
  assert.equal(record.fields.queryText, `learner_text:<len:${rawQuery.length}>`);
  assert.equal(record.fields.responseText, `learner_text:<len:${rawResponse.length}>`);
  assert.equal(Object.hasOwn(record.fields, 'uid'), false, 'identifiers are omitted even when numeric');

  // PROOF: the original private strings appear nowhere in the record.
  assert.equal(MlResilienceService.containsRawText(record, [rawQuery, rawResponse]), false, 'raw private text is provably absent from the log record');
});

test('log events and keys cannot carry text, forged lengths, nested values or account IDs', async () => {
  const { svc } = await makeService();
  const raw = 'learner "private"\ntext';
  const record = svc.redactForLog(raw, { [raw]: raw, uid: 123456, context: raw, queryText: { length: raw } });
  assert.equal(record.event, 'ml.unknown');
  assert.deepEqual(record.fields, {});
  assert.equal(MlResilienceService.containsRawText(record, [raw]), false);
  assert.equal(MlResilienceService.containsRawText({ ...record, event: raw }, [raw]), true);
  const nested = svc.redactForLog('ml.teaching_turn', { queryText: null, responseText: [raw], contextText: raw });
  assert.deepEqual(nested.fields, { contextText: `learner_text:<len:${raw.length}>` });
});

test('admission checks active authority for this user, workspace and egress before consuming a slot', async () => {
  const { svc, store } = await makeService();
  for (const change of [{ uid: 'other' }, { workspaceId: 'other' }, { egressId: 'other' }]) {
    await assert.rejects(svc.acquireProviderSlot({ ...CALLER, ...change }), { code: 'policy_revoked' });
  }
  store.setPolicyActive(CALLER, false);
  await assert.rejects(svc.acquireProviderSlot(CALLER), { code: 'policy_revoked' });
  assert.equal(store.usedInWindow(CALLER.egressId), 0);
});

test('simultaneous calls cannot monopolize NAT capacity or invent a second window', async () => {
  let now = 100;
  const { store, svc } = await makeService(() => now);
  const attempts = await Promise.allSettled(Array.from({ length: 16 }, (_, i) =>
    svc.acquireProviderSlot(CALLER, 'untrusted-' + i, 10000)));
  assert.equal(attempts.filter(a => a.status === 'fulfilled').length, 1);
  assert.ok(attempts.filter(a => a.status === 'rejected').every(a =>
    a.reason.code === 'egress_window_exhausted' && a.reason.retryAfterMs === 59900));
  const otherWorkspace = { ...CALLER, workspaceId: 'w2' };
  store.setPolicyActive(otherWorkspace, true);
  await assert.rejects(svc.acquireProviderSlot(otherWorkspace), { code: 'egress_window_exhausted' });
  const peer = { ...CALLER, uid: 'peer' };
  store.setPolicyActive(peer, true);
  await svc.acquireProviderSlot(peer);
  assert.equal(store.usedInWindow(CALLER.egressId), 2);
  now = 60000;
  await svc.acquireProviderSlot(CALLER);
  assert.equal(store.usedInWindow(CALLER.egressId), 1);
  now = 100;
  await assert.rejects(svc.acquireProviderSlot(CALLER), { code: 'egress_window_exhausted' });
});

test('ineligible budgets and invalid clocks never grant an unbounded window', async () => {
  for (const override of [{ windowMs: 0 }, { windowMs: Infinity }, { perLearner: 0 },
    { perLearner: 3 }, { aggregate: NaN }, { aggregate: 1.5 }]) {
    assert.throws(() => new InMemoryResilienceStore({ ...limits, ...override }, () => 0));
  }
  const { svc } = await makeService(() => NaN);
  await assert.rejects(svc.acquireProviderSlot(CALLER));
});

test('classroom/NAT fairness: a shared egress window caps the aggregate rate — one learner cannot starve the classroom', async () => {
  const { store, svc } = await makeService();
  // Three learners behind the same classroom egress each take one slot.
  const learners = ['uid_a', 'uid_b', 'uid_c'].map((uid) => ({ uid, workspaceId: 'ws_class_9b', egressId: 'egress_classroom_1' }));
  for (const learner of learners) {
    store.setPolicyActive(learner, true);
    await svc.acquireProviderSlot(learner);
  }
  assert.equal(store.usedInWindow('egress_classroom_1'), 3);

  // The window is exhausted for ANYONE behind that egress (fair aggregate cap).
  await assert.rejects(
    () => svc.acquireProviderSlot(learners[0]),
    (e) => e.code === 'egress_window_exhausted',
    'the shared window refuses honestly when exhausted',
  );
  // A different egress (another classroom/NAT) is unaffected — no cross-egress leakage.
  const otherEgress = { uid: 'uid_d', workspaceId: 'ws_class_9c', egressId: 'egress_classroom_2' };
  store.setPolicyActive(otherEgress, true);
  await svc.acquireProviderSlot(otherEgress);
  assert.equal(store.usedInWindow('egress_classroom_2'), 1);
});

test('provider 429/outage: honest refusals, no silent degradation', async () => {
  const { svc } = await makeService();
  assert.throws(() => svc.onProviderResponse(429), (e) => e.code === 'provider_rate_limited');
  assert.throws(() => svc.onProviderResponse(503), (e) => e.code === 'provider_outage');
  for (const status of [0, NaN, 200.5, 302, 403, 408, '200']) {
    assert.throws(() => svc.onProviderResponse(status), { code: 'provider_outage' });
  }
  // Success codes do not throw.
  assert.doesNotThrow(() => svc.onProviderResponse(200));
});

test('policy revocation mid-run stops the run: partial stays partial, no further work', async () => {
  const { store, svc } = await makeService();
  const partial = { answer: 'half-written explanation' };

  // Policy active: the checkpoint keeps the run going.
  let outcome = await svc.checkpointRun({ runId: 'run_1', caller: CALLER, partialBody: partial });
  assert.equal(outcome, null, 'active policy does not stop the run');

  // Policy revoked mid-run: the checkpoint stops the run honestly.
  store.setPolicyActive(CALLER, false);
  outcome = await svc.checkpointRun({ runId: 'run_1', caller: CALLER, partialBody: partial });
  assert.ok(outcome, 'revocation stops the run at the checkpoint');
  assert.equal(outcome.stopped, true);
  assert.equal(outcome.reason, 'policy_revoked');
  assert.equal(outcome.final, false, 'the partial is NEVER presented as final');
  assert.deepEqual(outcome.partialBody, partial);
  await assert.rejects(svc.acquireProviderSlot(CALLER), { code: 'policy_revoked' });
});
