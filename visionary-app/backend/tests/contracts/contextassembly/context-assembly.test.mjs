/**
 * AI-15 (KAN-149) — AIRA P0–P3 context assembly and evidence-backed memory
 * observations behind the scoped conversation boundary.
 *
 * Proven here:
 *   1. P0: the constitution is IMMUTABLE — same-version conflicting overwrite
 *      refuses; every assembly stamps its version,
 *   2. P1: five-way context separation (role/workspace/purpose/language) —
 *      different contexts never see each other's facts,
 *   3. P2: bounded current-session history — older turns dropped and COUNTED,
 *   4. P3: only authorized retrieval sources enter; the scoped boundary denies
 *      strangers,
 *   5. grounding is NEVER dropped for a budget — the assembly ABSTAINS instead,
 *   6. insufficient evidence returns FEWER observations (never invented),
 *   7. provenance/correction/disable controls work; onboarding facts labeled,
 *   8. no automatic training (the assembly exposes no training write path).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const backendRoot = resolve(fileURLToPath(new URL('.', import.meta.url)), '../../../upstream/backend');
const req = createRequire(resolve(backendRoot, 'package.json'));

const { AiraContextAssembler } = req('./dist/src/contextassembly/context-assembly.js');
const { InMemoryContextStore } = req('./dist/src/contextassembly/context-assembly-lookups.js');

const OWNER = { uid: 'uid_learner_1', workspaceId: 'ws_personal', role: 'student', purpose: 'learning', language: 'en' };
const STRANGER = { uid: 'uid_stranger', workspaceId: 'ws_personal', role: 'student', purpose: 'learning', language: 'en' };
const CONV = 'conv_aira';

async function makeAssembler() {
  const store = new InMemoryContextStore();
  const svc = new AiraContextAssembler(store);
  const turns = Array.from({ length: 12 }, (_, i) => ({ turnId: `t${i + 1}`, role: i % 2 === 0 ? 'learner' : 'assistant', body: `turn ${i + 1}` }));
  store.seedConversation({ conversationId: CONV, owner: OWNER, turns });
  store.seedRetrievalSources(['src_ok_1', 'src_ok_2']);
  return { store, svc };
}

// ---------------------------------------------------------------------------

test('P0: the constitution is IMMUTABLE — same-version conflicting overwrite refuses; assemblies stamp the version', async () => {
  const { store, svc } = await makeAssembler();
  await svc.setConstitution({ version: 1, rules: ['Never invent syllabus coverage', 'Respect UID/workspace boundaries'] });
  await assert.rejects(
    () => svc.setConstitution({ version: 1, rules: ['Changed rules'] }),
    (e) => e.code === 'constitution_conflict',
    'same-version conflicting overwrite refused (immutability)',
  );
  // Idempotent re-set of identical content is fine.
  await svc.setConstitution({ version: 1, rules: ['Never invent syllabus coverage', 'Respect UID/workspace boundaries'] });

  const assembly = await svc.assemble({
    owner: OWNER, conversationId: CONV, budgetTokens: 10_000,
    requiredGroundingIds: [], approvedAuthoredFallback: ['authored:chapter-1'], maxHistoryTurns: 5,
  });
  assert.equal(assembly.constitutionVersion, 1, 'the assembly stamps its constitution version');
  void store;
});

test('P1: five-way context separation — different purpose/language/role never see each other\'s facts', async () => {
  const { store, svc } = await makeAssembler();
  store.seedFacts([
    { factId: 'f1', key: 'global|name', value: 'Learner', onboardingFact: true },
    { factId: 'f2', key: 'student|ws_personal|learning|en|goal', value: 'Master orbits', onboardingFact: false },
    { factId: 'f3', key: 'student|ws_personal|assessment|en|goal', value: 'Pass exam', onboardingFact: false },
    { factId: 'f4', key: 'student|ws_personal|learning|hi|goal', value: 'कक्षा 7 लक्ष्य', onboardingFact: false },
  ]);
  const learning = await svc.assemble({
    owner: OWNER, conversationId: CONV, budgetTokens: 10_000,
    requiredGroundingIds: [], approvedAuthoredFallback: ['authored:chapter-1'], maxHistoryTurns: 3,
  });
  const keys = learning.snapshot.map((f) => f.key);
  assert.ok(keys.includes('global|name'), 'global facts always visible');
  assert.ok(keys.includes('student|ws_personal|learning|en|goal'), 'own context facts visible');
  assert.ok(!keys.includes('student|ws_personal|assessment|en|goal'), 'assessment purpose does not leak into learning context');
  assert.ok(!keys.includes('student|ws_personal|learning|hi|goal'), 'Hindi context does not leak into the en context');
});

test('P2: bounded current-session history — older turns dropped and honestly COUNTED', async () => {
  const { svc } = await makeAssembler();
  const assembly = await svc.assemble({
    owner: OWNER, conversationId: CONV, budgetTokens: 10_000,
    requiredGroundingIds: [], approvedAuthoredFallback: ['authored:chapter-1'], maxHistoryTurns: 5,
  });
  assert.equal(assembly.history.length, 5);
  assert.equal(assembly.historyBound.included, 5);
  assert.equal(assembly.historyBound.dropped, 7, 'older turns dropped and counted, not hidden');
  assert.deepEqual(assembly.history.map((t) => t.turnId), ['t8', 't9', 't10', 't11', 't12'], 'the MOST RECENT turns are the included ones');
});

test('P2: zero or invalid turn limits never include conversation history', async () => {
  const { svc } = await makeAssembler();
  for (const approvedAuthoredFallback of [[], ['allowed']]) {
    for (const maxHistoryTurns of [0, -1, 0.5, NaN, Infinity, '2']) {
      const result = await svc.assemble({
        owner: OWNER, conversationId: CONV, budgetTokens: 100,
        requiredGroundingIds: [], approvedAuthoredFallback, maxHistoryTurns,
      });
      assert.deepEqual(result.history, []);
      assert.deepEqual(result.historyBound, { included: 0, dropped: 12 });
    }
  }
});

for (const change of [{ role: 'teacher' }, { purpose: 'assessment' }, { language: 'hi' }]) {
  test(`P2: a different ${Object.keys(change)[0]} cannot receive the saved conversation`, async () => {
    const { svc } = await makeAssembler();
    const input = { owner: { ...OWNER, ...change }, conversationId: CONV, budgetTokens: 100,
      requiredGroundingIds: [], approvedAuthoredFallback: ['allowed'], maxHistoryTurns: 2 };
    await assert.rejects(svc.assemble(input), { code: 'not_owner' });
    const authorized = await svc.assemble({ ...input, owner: OWNER });
    assert.deepEqual(authorized.history.map(turn => turn.turnId), ['t11', 't12']);
  });
}

test('P3: only authorized retrieval sources enter; the scoped boundary denies strangers', async () => {
  const { svc } = await makeAssembler();
  const assembly = await svc.assemble({
    owner: OWNER, conversationId: CONV, budgetTokens: 10_000,
    requiredGroundingIds: [], approvedAuthoredFallback: ['authored:chapter-1'], maxHistoryTurns: 3,
  });
  assert.deepEqual(assembly.retrievalSources, ['src_ok_1', 'src_ok_2'], 'only authorized sources');

  await assert.rejects(
    () => svc.assemble({
      owner: STRANGER, conversationId: CONV, budgetTokens: 10_000,
      requiredGroundingIds: [], approvedAuthoredFallback: [], maxHistoryTurns: 3,
    }),
    (e) => e.code === 'not_owner',
    'the scoped conversation boundary denies strangers',
  );
});

test('grounding is NEVER dropped for a budget: a tight budget ABSTAINS instead of truncating grounding', async () => {
  const { store, svc } = await makeAssembler();
  store.seedMemories([
    { observationId: 'obs_ground', content: 'x'.repeat(500), provenance: { sourceId: 'src_ok_1', reviewedRef: 'review-1' }, onboardingFact: false, layer: 'retrieval', disabled: false, supersededBy: null },
  ]);
  // Budget far below the required grounding size: ABSTAIN, never truncate.
  const abstained = await svc.assemble({
    owner: OWNER, conversationId: CONV, budgetTokens: 100,
    requiredGroundingIds: ['obs_ground'], approvedAuthoredFallback: [], maxHistoryTurns: 3,
  });
  assert.equal(abstained.groundingStatus, 'abstained');
  assert.equal(abstained.abstainReason, 'budget_would_drop_grounding');
  assert.equal(abstained.observations.length, 0, 'no ungrounded context ships');

  // With approved authored material available, the fallback satisfies grounding.
  const fallback = await svc.assemble({
    owner: OWNER, conversationId: CONV, budgetTokens: 100,
    requiredGroundingIds: ['obs_ground'], approvedAuthoredFallback: ['authored:chapter-1'], maxHistoryTurns: 3,
  });
  assert.equal(fallback.groundingStatus, 'grounded', 'approved authored material is the alternate grounding path');
});

test('insufficient evidence returns FEWER observations — never an invented one', async () => {
  const { store, svc } = await makeAssembler();
  store.seedMemories([]);
  const empty = await svc.assemble({
    owner: OWNER, conversationId: CONV, budgetTokens: 10_000,
    requiredGroundingIds: [], approvedAuthoredFallback: [], maxHistoryTurns: 3,
  });
  assert.equal(empty.groundingStatus, 'abstained');
  assert.equal(empty.abstainReason, 'insufficient_evidence');
  assert.equal(empty.observations.length, 0);
});

test('provenance/correction/disable controls work; onboarding facts labeled', async () => {
  const { store, svc } = await makeAssembler();
  store.seedMemories([
    { observationId: 'obs_1', content: 'Learner prefers visual examples', provenance: { sourceId: 'src_ok_1', reviewedRef: 'review-1' }, onboardingFact: false, layer: 'history', disabled: false, supersededBy: null },
    { observationId: 'obs_onboarding', content: 'Name: Learner', provenance: { sourceId: 'onboarding', reviewedRef: null }, onboardingFact: true, layer: 'fact', disabled: false, supersededBy: null },
    { observationId: 'obs_disabled', content: 'Outdated claim', provenance: { sourceId: 'src_ok_1', reviewedRef: null }, onboardingFact: false, layer: 'history', disabled: true, supersededBy: null },
    { observationId: 'obs_original', content: 'Original claim', provenance: { sourceId: 'src_ok_1', reviewedRef: 'review-2' }, onboardingFact: false, layer: 'history', disabled: false, supersededBy: null },
  ]);
  // Correction: the correction supersedes the original.
  const correction = await svc.correctMemory(OWNER, 'obs_original', 'Corrected claim');
  assert.equal(correction.observationId, 'obs_original_corr');

  const assembly = await svc.assemble({
    owner: OWNER, conversationId: CONV, budgetTokens: 10_000,
    requiredGroundingIds: [], approvedAuthoredFallback: ['authored:chapter-1'], maxHistoryTurns: 3,
  });
  const ids = assembly.observations.map((o) => o.observationId);
  assert.ok(!ids.includes('obs_disabled'), 'disabled memory excluded');
  assert.ok(!ids.includes('obs_original'), 'superseded original excluded');
  assert.ok(ids.includes('obs_original_corr'), 'the correction is present');
  const onboarding = assembly.observations.find((o) => o.observationId === 'obs_onboarding');
  assert.equal(onboarding.onboardingFact, true, 'onboarding facts labeled');
  for (const o of assembly.observations) {
    assert.ok(o.provenance.sourceId, 'every observation carries provenance');
  }
});

function memory(observationId, content) {
  return { observationId, content, provenance: { sourceId: 'src_ok_1', reviewedRef: 'review-1' },
    onboardingFact: false, layer: 'history', disabled: false, supersededBy: null };
}

async function observed(svc, owner = OWNER, conversationId = CONV) {
  const assembly = await svc.assemble({
    owner, conversationId, budgetTokens: 10_000, requiredGroundingIds: [],
    approvedAuthoredFallback: [], maxHistoryTurns: 3,
  });
  return assembly.observations.map(row => row.content);
}

test('only the current observation can be corrected, with older versions kept intact', async () => {
  const { store, svc } = await makeAssembler();
  store.seedMemories([memory('note', 'original')]);
  const first = await svc.correctMemory(OWNER, 'note', 'first correction');
  await assert.rejects(svc.correctMemory(OWNER, 'note', 'overwrite'), { code: 'unknown_memory' });
  const second = await svc.correctMemory(OWNER, first.observationId, 'second correction');
  assert.deepEqual(await observed(svc), ['second correction']);
  const rows = await store.memories(OWNER);
  assert.equal(rows.find(row => row.observationId === first.observationId).content, 'first correction');
  assert.equal(rows.find(row => row.observationId === first.observationId).supersededBy, second.observationId);
  await svc.disableMemory(OWNER, second.observationId);
  await assert.rejects(svc.correctMemory(OWNER, first.observationId, 'restore'), { code: 'unknown_memory' });
  assert.deepEqual(await observed(svc), []);
});

test('a saved original reference disables its correction chain and leaves unrelated IDs alone', async () => {
  const { store, svc } = await makeAssembler();
  store.seedMemories([memory('note', 'original'), memory('note_corr', 'unrelated')]);
  const first = await svc.correctMemory(OWNER, 'note', 'first correction');
  assert.notEqual(first.observationId, 'note_corr');
  await svc.correctMemory(OWNER, first.observationId, 'second correction');
  await svc.disableMemory(OWNER, 'note');
  assert.deepEqual(await observed(svc), ['unrelated']);
});

test('disabling a superseded memory prevents the current correction from surfacing', async () => {
  const { store, svc } = await makeAssembler();
  store.seedMemories([memory('note', 'original')]);
  const correction = await svc.correctMemory(OWNER, 'note', 'corrected');
  await svc.disableMemory(OWNER, 'note');
  assert.deepEqual(await observed(svc), []);
  await assert.rejects(svc.correctMemory(OWNER, correction.observationId, 'restore'), { code: 'unknown_memory' });
});

test('different owners and contexts cannot read or change another observation through its ID', async () => {
  const { store, svc } = await makeAssembler();
  store.seedMemories([memory('note', 'original')]);
  for (const owner of [STRANGER, { ...OWNER, workspaceId: 'second' }, { ...OWNER, purpose: 'assessment' },
    { ...OWNER, language: 'bn' }, { ...OWNER, role: 'teacher' }]) {
    store.seedConversation({ conversationId: 'other', owner, turns: [] });
    assert.deepEqual(await observed(svc, owner, 'other'), []);
    await assert.rejects(svc.correctMemory(owner, 'note', 'other'), { code: 'unknown_memory' });
    await assert.rejects(svc.disableMemory(owner, 'note'), { code: 'unknown_memory' });
  }
  store.seedMemories([memory('note', 'stranger')], STRANGER);
  await svc.disableMemory(STRANGER, 'note');
  assert.deepEqual(await observed(svc), ['original']);
});

test('two controllers correcting the same observation cannot overwrite each other', async () => {
  const { store, svc } = await makeAssembler();
  store.seedMemories([memory('note', 'original')]);
  const second = new AiraContextAssembler(store);
  const [accepted, rejected] = await Promise.allSettled([
    svc.correctMemory(OWNER, 'note', 'first'), second.correctMemory(OWNER, 'note', 'second'),
  ]);
  assert.equal(accepted.status, 'fulfilled');
  assert.equal(rejected.status, 'rejected');
  assert.equal(rejected.reason.code, 'unknown_memory');
  accepted.value.provenance.sourceId = 'changed via caller';
  const rows = await store.memories(OWNER);
  assert.equal(rows.find(row => row.content === 'first').provenance.sourceId, 'src_ok_1');
  assert.deepEqual(await observed(svc), ['first']);
});

for (const hasMemory of [true, false]) {
  test(`an in-flight request retains its authorized context with memory=${hasMemory}`, async () => {
    const { store, svc } = await makeAssembler();
    store.seedConversation({ conversationId: 'other', owner: STRANGER,
      turns: [{ turnId: 'private', role: 'learner', body: 'unrelated conversation' }] });
    store.seedMemories(hasMemory ? [memory('note', 'original')] : [], OWNER);
    store.seedMemories([memory('note', 'other')], STRANGER);
    const input = { owner: { ...OWNER }, conversationId: CONV, budgetTokens: 100,
      requiredGroundingIds: [], approvedAuthoredFallback: [], maxHistoryTurns: 1 };
    const pending = svc.assemble(input);
    await Promise.resolve();
    if (hasMemory) input.owner.uid = STRANGER.uid;
    else input.conversationId = 'other';
    const result = await pending;
    assert.deepEqual(result.observations.map(row => row.content), hasMemory ? ['original'] : []);
    assert.deepEqual(result.history.map(row => row.turnId), ['t12']);
    assert.equal(result.conversationId, CONV);
    assert.equal(result.groundingStatus, hasMemory ? 'grounded' : 'abstained');
  });
}

test('changing returned history cannot rewrite the next authorized history snapshot', async () => {
  const { svc } = await makeAssembler();
  const input = { owner: OWNER, conversationId: CONV, budgetTokens: 100,
    requiredGroundingIds: [], approvedAuthoredFallback: [], maxHistoryTurns: 1 };
  const result = await svc.assemble(input);
  result.history[0].body = 'caller mutation';
  assert.equal((await svc.assemble(input)).history[0].body, 'turn 12');
});

test('required grounding follows corrections once and uses the live content length', async () => {
  const { store, svc } = await makeAssembler();
  store.seedMemories([memory('note', 'a'), memory('other', 'unrelated')]);
  const first = await svc.correctMemory(OWNER, 'note', 'b');
  await svc.correctMemory(OWNER, first.observationId, 'long correction');
  const input = { owner: OWNER, conversationId: CONV, budgetTokens: 4,
    requiredGroundingIds: ['note', first.observationId], approvedAuthoredFallback: [], maxHistoryTurns: 1 };
  const pending = svc.assemble(input);
  input.requiredGroundingIds.length = 0;
  input.approvedAuthoredFallback.push('later');
  assert.equal((await pending).abstainReason, 'budget_would_drop_grounding');
  const original = { ...input, requiredGroundingIds: ['note', first.observationId], approvedAuthoredFallback: [] };
  assert.equal((await svc.assemble(original)).abstainReason, 'budget_would_drop_grounding');
  assert.equal((await svc.assemble({ ...original, budgetTokens: 15 })).groundingStatus, 'grounded');
  assert.equal((await svc.assemble({ ...original, approvedAuthoredFallback: ['allowed'] })).groundingStatus, 'grounded');
});

test('an unrelated observation cannot substitute for disabled, missing or circular required evidence', async () => {
  const { store, svc } = await makeAssembler();
  store.seedMemories([memory('note', 'original'), memory('other', 'unrelated'),
    { ...memory('cycle', 'circular'), supersededBy: 'cycle' }]);
  await svc.correctMemory(OWNER, 'note', 'corrected');
  await svc.disableMemory(OWNER, 'note');
  for (const id of ['note', 'missing', 'cycle']) {
    const input = { owner: OWNER, conversationId: CONV, budgetTokens: 100,
      requiredGroundingIds: [id], approvedAuthoredFallback: [], maxHistoryTurns: 1 };
    const result = await svc.assemble(input);
    assert.equal(result.abstainReason, 'insufficient_evidence');
    assert.deepEqual(result.observations, []);
    assert.equal((await svc.assemble({ ...input, approvedAuthoredFallback: ['allowed'] })).groundingStatus, 'grounded');
  }
});

test('no automatic training: the assembly exposes no training write path', async () => {
  const { svc } = await makeAssembler();
  const assembly = await svc.assemble({
    owner: OWNER, conversationId: CONV, budgetTokens: 10_000,
    requiredGroundingIds: [], approvedAuthoredFallback: ['authored:chapter-1'], maxHistoryTurns: 3,
  });
  const serialized = JSON.stringify(assembly);
  assert.equal(serialized.includes('training'), false, 'no training sink in the assembly result');
  // The service surface has no method that writes learner content to training.
  const methodNames = Object.getOwnPropertyNames(Object.getPrototypeOf(svc)).filter((n) => n !== 'constructor');
  assert.deepEqual(methodNames.sort(), ['assemble', 'correctMemory', 'disableMemory', 'setConstitution'], 'no training-write method exists');
});
