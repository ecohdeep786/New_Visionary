/**
 * LEARN-04 (KAN-70) — persist permitted goals/daily plans/review scheduling and
 * eligible discovery results with understandable reasons; a rebuilding
 * projection must not overwrite evidence.
 *
 * Proven here:
 *   1. goals are permitted only for released concepts; wrong users denied,
 *   2. daily plans rebuild deterministically from goals + due reviews, and
 *      every item carries an understandable reason,
 *   3. THE INVARIANT: a rebuilding projection must not overwrite evidence —
 *      the evidence ledger stays byte-identical across rebuilds,
 *   4. plan versions append and never rewrite past versions,
 *   5. review scheduling only from real due reasons; consumption never due,
 *   6. discovery returns only eligible released concepts with reasons.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const backendRoot = resolve(fileURLToPath(new URL('.', import.meta.url)), '../../../upstream/backend');
const req = createRequire(resolve(backendRoot, 'package.json'));

// This contract is outside the product build. Exercise the current source even
// when a previous build left unrelated files in dist.
req('ts-node').register({ project: resolve(backendRoot, 'tsconfig.json'), transpileOnly: true });
const { DailyPlanService } = req('./contracts/dailyplan/daily-plan.ts');
const { DailyPlanError } = req('./contracts/dailyplan/daily-plan-types.ts');
const { InMemoryPlanStore } = req('./contracts/dailyplan/daily-plan-lookups.ts');

const OWNER = { uid: 'uid_learner_1', workspaceId: 'ws_personal' };
const OTHER = { uid: 'uid_stranger', workspaceId: 'ws_personal' };
const TODAY = '2026-10-27';

function makeService(released = ['c_algebra', 'c_graphs'], due = []) {
  const store = new InMemoryPlanStore();
  const svc = new DailyPlanService(store, InMemoryPlanStore.eligibility(released), InMemoryPlanStore.reviewDue(due));
  return { store, svc };
}

// ---------------------------------------------------------------------------

test('goals are permitted only for released concepts; wrong users cannot see another learner\'s goals', async () => {
  const { store, svc } = makeService();
  const goal = await svc.setGoal(OWNER, 'goal_1', 'c_algebra', 'Master linear equations this week');
  assert.equal(goal.conceptId, 'c_algebra');

  await assert.rejects(
    () => svc.setGoal(OWNER, 'goal_2', 'c_unreleased', 'x'),
    (e) => e instanceof DailyPlanError && e.code === 'concept_not_eligible',
    'a goal may not target an unreleased concept',
  );

  const mine = await store.goalsFor(OWNER);
  const theirs = await store.goalsFor(OTHER);
  assert.equal(mine.length, 1);
  assert.equal(theirs.length, 0, 'goals are owner-scoped');
});

test('daily plans rebuild deterministically from goals + due reviews with understandable reasons', async () => {
  const { svc } = makeService(['c_algebra', 'c_graphs'], [{ conceptId: 'c_graphs', reason: 'assessed_not_passed_retry' }]);
  await svc.setGoal(OWNER, 'goal_1', 'c_algebra', 'Master linear equations this week');
  const plan = await svc.buildDailyPlan(OWNER, TODAY);

  assert.equal(plan.version, 1);
  assert.equal(plan.planDate, TODAY);
  const byOrigin = new Map(plan.items.map((i) => [i.origin, i]));
  assert.equal(byOrigin.get('goal').conceptId, 'c_algebra');
  assert.match(byOrigin.get('goal').reason, /Master linear equations/, 'goal reason is understandable');
  assert.equal(byOrigin.get('review').conceptId, 'c_graphs');
  assert.match(byOrigin.get('review').reason, /Review due — assessed_not_passed_retry/, 'review reason carries the evidence-derived why');
});

test('a rebuilding projection must not overwrite evidence: the ledger stays byte-identical across rebuilds', async () => {
  const { store, svc } = makeService();
  await svc.setGoal(OWNER, 'goal_1', 'c_algebra', 'Weekly goal');
  store.appendEvidence(`${OWNER.uid}|attempt|c_algebra|1`);
  store.appendEvidence(`${OWNER.uid}|assessed|c_algebra|pass`);
  const digestBefore = await store.evidenceDigest(OWNER);

  // Rebuild the plan twice — planning is read-only over evidence.
  await svc.buildDailyPlan(OWNER, TODAY);
  await svc.buildDailyPlan(OWNER, TODAY);

  const digestAfter = await store.evidenceDigest(OWNER);
  assert.equal(digestAfter, digestBefore, 'evidence untouched by plan rebuilds');
  assert.ok(await svc.evidenceUnchanged(OWNER, digestBefore));
});

test('plan versions append and never rewrite past versions', async () => {
  const { svc } = makeService(['c_algebra'], []);
  await svc.setGoal(OWNER, 'goal_1', 'c_algebra', 'Weekly goal');
  const v1 = await svc.buildDailyPlan(OWNER, TODAY);
  const v2 = await svc.buildDailyPlan(OWNER, TODAY);
  assert.equal(v1.version, 1);
  assert.equal(v2.version, 2, 'each rebuild appends the next version');

  const versions = await svc['store'].plansFor(OWNER, TODAY);
  assert.equal(versions.length, 2, 'both versions retained');
  assert.equal(versions[0].version, 1, 'earliest version unchanged');
  assert.deepEqual(versions[0].items, v1.items, 'v1 content byte-stable after v2 build');
});

test('review scheduling only from real due reasons; consumption-only or non-due concepts refused', async () => {
  const { svc } = makeService(['c_algebra', 'c_consumed'], [{ conceptId: 'c_algebra', reason: 'assessed_passed_refresh' }]);
  const review = await svc.scheduleReview(OWNER, 'c_algebra');
  assert.equal(review.conceptId, 'c_algebra');
  assert.equal(review.reason, 'assessed_passed_refresh', 'the reason travels from the projection');

  await assert.rejects(
    () => svc.scheduleReview(OWNER, 'c_consumed'),
    (e) => e instanceof DailyPlanError && e.code === 'review_not_due',
    'a concept with no due state (e.g. consumption only) is never scheduled',
  );
  await assert.rejects(
    () => svc.scheduleReview(OWNER, 'c_ghost'),
    (e) => e instanceof DailyPlanError && e.code === 'review_not_due',
  );
});

test('discovery returns only eligible released concepts, each with an understandable reason', async () => {
  const { svc } = makeService(['c_algebra', 'c_graphs']);
  const results = await svc.discover(OWNER, ['c_algebra', 'c_unreleased', 'c_graphs']);
  assert.deepEqual(results.map((r) => r.conceptId), ['c_algebra', 'c_graphs'], 'ineligible concepts filtered');
  for (const r of results) assert.match(r.reason, /Released source available/, 'every result explains why');
});

test('plans and reviews are owner-scoped: a stranger reads nothing of another learner', async () => {
  const { store, svc } = makeService(['c_algebra'], [{ conceptId: 'c_algebra', reason: 'self_review_follow_up' }]);
  await svc.setGoal(OWNER, 'goal_1', 'c_algebra', 'Weekly goal');
  await svc.buildDailyPlan(OWNER, TODAY);
  await svc.scheduleReview(OWNER, 'c_algebra');

  assert.equal((await store.plansFor(OTHER, TODAY)).length, 0);
  assert.equal((await store.reviewsFor(OTHER)).length, 0);
  assert.equal((await store.goalsFor(OTHER)).length, 0);
});

test('reusing a goal ID updates only the same learner in the same workspace', async () => {
  const { svc, store } = makeService();
  const school = { ...OWNER, workspaceId: 'school' };
  for (const [owner, target] of [[OWNER, 'first'], [OTHER, 'other'], [school, 'school'], [OWNER, 'updated']]) {
    await svc.setGoal(owner, 'same', 'c_algebra', target);
  }
  for (const [owner, target] of [[OWNER, 'updated'], [OTHER, 'other'], [school, 'school']]) {
    assert.deepEqual((await store.goalsFor(owner)).map(goal => goal.target), [target]);
    const plan = await svc.buildDailyPlan(owner, TODAY);
    assert.equal(plan.version, 1);
    assert.equal(plan.items[0].reason, 'Your goal: ' + target);
  }
});

test('missing learner or workspace identifiers fail before any planning action', async () => {
  const { svc } = makeService();
  for (const owner of [{ ...OWNER, uid: '' }, { ...OWNER, workspaceId: ' ' }, { uid: OWNER.uid }]) {
    await assert.rejects(svc.setGoal(owner, 'goal', 'c_algebra', 'test'), { code: 'not_owner' });
    await assert.rejects(svc.buildDailyPlan(owner, TODAY), { code: 'not_owner' });
    await assert.rejects(svc.scheduleReview(owner, 'c_algebra'), { code: 'not_owner' });
    await assert.rejects(svc.discover(owner, ['c_algebra']), { code: 'not_owner' });
  }
});

test('a workspace switch during a rebuild cannot move goals to the new workspace', async () => {
  const { svc, store } = makeService();
  await svc.setGoal(OWNER, 'goal', 'c_algebra', 'personal');
  const actor = { ...OWNER };
  const pending = svc.buildDailyPlan(actor, TODAY);
  actor.workspaceId = 'other';
  const plan = await pending;
  assert.deepEqual(plan.owner, OWNER);
  assert.deepEqual(await store.plansFor(actor, TODAY), []);
  assert.deepEqual(await store.plansFor(OWNER, TODAY), [plan]);
});

test('concurrent rebuilds each append one distinct version for the same day', async () => {
  const { svc, store } = makeService();
  const plans = await Promise.all(Array.from({ length: 4 }, () => svc.buildDailyPlan(OWNER, TODAY)));
  const saved = await store.plansFor(OWNER, TODAY);
  assert.deepEqual(saved.map(plan => plan.version), [1, 2, 3, 4]);
  assert.deepEqual(saved, plans.sort((a, b) => a.version - b.version));
  assert.equal(new Set(plans.map(plan => plan.planId)).size, 4);
});

test('a withdrawn concept is omitted from due reviews as well as goals', async () => {
  const due = [{ conceptId: 'c_graphs', reason: 'assessed_not_passed_retry' }];
  const { svc } = makeService(['c_algebra'], due);
  assert.deepEqual((await svc.buildDailyPlan(OWNER, TODAY)).items, []);
  await assert.rejects(svc.scheduleReview(OWNER, 'c_graphs'), { code: 'concept_not_eligible' });
});

test('a goal changed during the build invalidates the draft without a competing plan', async () => {
  const store = new InMemoryPlanStore();
  let update = true;
  const svc = new DailyPlanService(store, InMemoryPlanStore.eligibility(['c_algebra']), {
    async dueReviews() {
      if (update) {
        update = false;
        await svc.setGoal(OWNER, 'goal', 'c_algebra', 'new');
      }
      return [];
    },
  });
  await svc.setGoal(OWNER, 'goal', 'c_algebra', 'old');
  const plan = await svc.buildDailyPlan(OWNER, TODAY);
  assert.equal(plan.items[0].reason, 'Your goal: new');
  assert.deepEqual(await store.plansFor(OWNER, TODAY), [plan]);
});

test('losing a version race reloads the current due reviews and release eligibility', async () => {
  const store = new InMemoryPlanStore();
  const released = new Set(['old', 'new', 'withdrawn']);
  let due = ['old'];
  const svc = new DailyPlanService(store, {
    async isReleasedRevision(id) { return released.has(id); },
  }, {
    async dueReviews() { return due.map(conceptId => ({ conceptId, reason: 'assessed_passed_refresh' })); },
  });
  await svc.setGoal(OWNER, 'goal', 'withdrawn', 'was allowed');
  const save = store.savePlan.bind(store);
  store.savePlan = async (...args) => {
    store.savePlan = save;
    await svc.buildDailyPlan(OWNER, TODAY);
    released.delete('withdrawn');
    due = ['new', 'withdrawn'];
    return save(...args);
  };
  const result = await svc.buildDailyPlan(OWNER, TODAY);
  assert.equal(result.version, 2);
  assert.deepEqual(result.items.map(item => item.conceptId), ['new']);
  assert.deepEqual((await store.plansFor(OWNER, TODAY))[0].items.map(item => item.conceptId), ['withdrawn', 'old']);
});

test('exhausted retries explicitly fail instead of reporting another rebuild as a success', async () => {
  const { store, svc } = makeService();
  const winner = await svc.buildDailyPlan(OWNER, TODAY);
  let attempts = 0;
  store.savePlan = async () => {
    attempts++;
    return { ok: false, current: [winner] };
  };
  await assert.rejects(svc.buildDailyPlan(OWNER, TODAY), { code: 'plan_conflict' });
  assert.equal(attempts, 4);
  assert.deepEqual(await store.plansFor(OWNER, TODAY), [winner]);
});
