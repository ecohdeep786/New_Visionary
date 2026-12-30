const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { ProjectCopilot } = require('../upstream/backend/dist/src/projects/project-copilot.js');
const { ProjectRuns } = require('../upstream/backend/dist/src/projects/project-runs.js');
const { copilotRejectCommand, proposalDigest } = require('../upstream/backend/dist/src/projects/build-copilot.contract.js');
const { normalizeSources } = require('../upstream/backend/dist/src/projects/project-source-contract.js');

const conflict = e => e.getStatus?.() === 409;
const invalid = e => e.getStatus?.() === 400;
const unavailable = e => e.code === 'unavailable';
const manifest = normalizeSources([{ path: 'index.html', text: 'before' }]);

test('run observation refuses missing events and resumes only at a contiguous cursor', async () => {
  const runId = randomUUID(), scope = { uid: 'owner', workspaceId: 'personal', projectId: 'prj_' + randomUUID() };
  const events = Array.from({ length: 18 }, (_, i) => ({ seq: i + 1, created_at: new Date(), kind: 'status', message: 'Saved' }));
  let page = events.slice(0, 16);
  const tx = { async $queryRaw(sql) {
    return sql.join(' ').includes('FROM build_run_events') ? page :
      [{ run_id: runId, status: 'running', revision_no: 1, event_no: 18, created_at: new Date() }];
  } };
  const service = new ProjectRuns();
  const first = await service.events(tx, scope, runId, 0);
  assert.equal(first.nextAfter, 16);
  assert.equal(first.hasMore, true);
  for (page of [[], [events[17]], [events[16], events[16]], [events[16]]]) {
    await assert.rejects(service.events(tx, scope, runId, 16), { status: 503 });
  }
  page = events.slice(16);
  const next = await new ProjectRuns().events(tx, scope, runId, 16);
  assert.equal(next.nextAfter, 18);
  assert.equal(next.hasMore, false);
  await assert.rejects(service.events(tx, scope, runId, 19), { status: 409 });
});

// Exercise the real decision and presentation code without a worker or database.
function fixture(planOnly = false) {
  const copilot = new ProjectCopilot(), runId = randomUUID();
  const scope = { uid: 'owner', workspaceId: 'personal', projectId: 'prj_' + randomUUID(), headRevision: 1 };
  const proposal = { plan: { summary: 'Revise', steps: [{ title: 'Edit', detail: 'Make the heading clearer.' }] },
    changes: planOnly ? [] : [{ path: 'index.html', before: 'before', after: 'after' }] };
  const row = { runId, status: 'ready', revision: 4, projectRevision: 1, sourceDigest: manifest.digest,
    createdAt: new Date(), updatedAt: new Date(), prompt: 'My private instructions', progress: null,
    proposal, proposalDigest: proposalDigest(proposal), appliedRevision: null, applyCommand: null };
  const draft = { revision: 3, baseRevision: 1, manifest };
  const sources = {
    workingDraft: async () => draft,
    applyProposal: async (_tx, _scope, _saved, changes) => {
      draft.manifest = changes;
      return { revision: ++draft.revision, digest: changes.digest };
    },
  };
  const writes = [];
  const tx = {
    async $queryRaw(strings, ...values) {
      const query = strings.join('?');
      if (/FROM build_copilot_(worker_health|prompts)/.test(query)) return [];
      assert.match(query, /FROM build_copilot_runs r/);
      if (!values.includes(scope.projectId)) return [];
      if (query.includes('ORDER BY')) {
        assert.match(query, /build_patch_proposals/);
        return [{ ...row, dismissed: row.status === 'cancelled' && row.proposalDigest !== null }];
      }
      return values.includes(runId) ? [{ ...row }] : [];
    },
    async $executeRaw(strings, ...values) {
      const query = strings.join('?');
      assert.match(query, /^UPDATE build_copilot_runs/);
      assert.ok(values.includes(runId));
      if (query.includes("SET status='applied'")) {
        row.status = 'applied';
      } else {
        assert.match(query, /SET status='cancelled'/);
        assert.match(query, /WHERE.*status='ready'/s);
        assert.ok(values.includes(scope.projectId));
        if (row.status !== 'ready') return 0;
        row.status = 'cancelled';
      }
      writes.push(row.status);
      row.revision++;
      return 1;
    },
  };
  const command = { proposalDigest: row.proposalDigest };
  const reject = () => copilot.reject(tx, scope, runId, command);
  const apply = () => copilot.apply(tx, scope, sources, runId, { ...command, commandId: randomUUID(), expectedDraftRevision: 3 });
  return { row, tx, scope, copilot, writes, command, runId, reject, apply, draft, sources };
}

test('a dismissal names exactly the reviewed proposal and accepts no draft, verdict or account override', () => {
  const body = { version: 1, proposalDigest: 'a'.repeat(64) };
  assert.deepEqual(copilotRejectCommand(body), { proposalDigest: body.proposalDigest });
  for (const input of [undefined, null, {}, { ...body, version: 2 }, { ...body, proposalDigest: 'wrong' },
    { ...body, uid: 'other' }, { ...body, changes: [] }, { ...body, status: 'applied' }])
    assert.throws(() => copilotRejectCommand(input), invalid);
});

test('dismiss retains the proposal, hides the patch in reads and history, and replays once across devices', async () => {
  for (const planOnly of [false, true]) {
    const { tx, scope, runId, row, command, reject, apply, writes, draft, sources } = fixture(planOnly);
    const before = structuredClone({ proposal: row.proposal, draft });
    const otherDevice = new ProjectCopilot();
    const receipt = await reject();
    assert.deepEqual(receipt, { version: 1, uid: scope.uid, workspaceId: scope.workspaceId, projectId: scope.projectId,
      runId, ...command, status: 'cancelled', dismissed: true, revision: 5, replayed: false });
    assert.deepEqual(await otherDevice.reject(tx, scope, runId, command), { ...receipt, replayed: true });
    const state = await otherDevice.state(tx, scope, sources, null);
    assert.equal(state.canDismiss, true);
    assert.equal(state.items[0].dismissed, true);
    assert.equal(state.items[0].proposalDigest, undefined);
    const { run } = await otherDevice.read(tx, scope, runId, 4);
    assert.deepEqual(state.run, run);
    assert.equal(run.dismissed, true);
    assert.equal(run.status, 'cancelled');
    assert.equal(run.plan, null);
    assert.equal(run.proposalDigest, null);
    assert.deepEqual(run.changes, []);
    assert.equal((await otherDevice.read(tx, scope, runId, 5)).run, null);
    await assert.rejects(apply(), conflict);
    assert.deepEqual(writes, ['cancelled']);
    assert.deepEqual({ proposal: row.proposal, draft }, before);
  }
});

test('wrong project, wrong run, changed proposal, ordinary cancellation and competing decisions fail closed', async () => {
  const { tx, scope, runId, row, command, copilot, reject, apply, writes } = fixture();
  await assert.rejects(copilot.reject(tx, { ...scope, projectId: 'other' }, runId, command), unavailable);
  await assert.rejects(copilot.reject(tx, scope, randomUUID(), command), unavailable);
  await assert.rejects(copilot.cancel(tx, scope, runId), conflict);
  await assert.rejects(copilot.reject(tx, scope, runId, { proposalDigest: '0'.repeat(64) }), conflict);
  row.proposal.plan.summary = 'Different plan';
  await assert.rejects(reject(), e => e.code === 'integrity');
  row.proposal.plan.summary = 'Revise';
  assert.deepEqual(writes, []);
  await apply();
  await assert.rejects(reject(), conflict);
  assert.deepEqual(writes, ['applied']);
  for (const status of ['queued', 'running', 'failed', 'cancelled']) {
    const pending = fixture();
    Object.assign(pending.row, { status, proposal: null, proposalDigest: null });
    await assert.rejects(pending.reject(), conflict);
    if (status === 'cancelled') {
      const result = await pending.copilot.cancel(pending.tx, pending.scope, pending.runId);
      assert.equal(result.run.dismissed, undefined);
    }
    assert.deepEqual(pending.writes, []);
  }
});

test('a stale generation cancel after another device dismissed must refresh instead of replaying the wrong decision', async () => {
  const { tx, scope, runId, reject, row, writes } = fixture();
  const oldDevice = new ProjectCopilot();
  await reject();
  const saved = structuredClone(row);
  await assert.rejects(oldDevice.cancel(tx, scope, runId),
    error => conflict(error) && error.getResponse().code === 'copilot_conflict');
  assert.equal((await oldDevice.read(tx, scope, runId, 2)).run.dismissed, true);
  assert.deepEqual(row, saved);
  assert.deepEqual(writes, ['cancelled']);
});

test('a different draft blocks applying a suggestion but does not prevent dismissing it', async () => {
  const { draft, apply, reject, writes } = fixture();
  draft.manifest = normalizeSources([{ path: 'index.html', text: 'latest edit' }]);
  await assert.rejects(apply(), conflict);
  await reject();
  assert.equal(draft.manifest.files[0].text, 'latest edit');
  assert.deepEqual(writes, ['cancelled']);
});

test('every decision and retry requires current membership and the matching locked private project', async () => {
  const { PrivateProjectService } = require('../upstream/backend/dist/src/projects/project-service.js');
  const { tx, scope, runId, command, sources, copilot, writes } = fixture();
  const { uid, workspaceId, projectId } = scope;
  let authorized = true;
  const db = {
    $transaction: action => {
      let locked = false;
      return action({ ...tx, async $queryRaw(strings, ...values) {
        const query = strings.join('?');
        if (query.includes('FROM persons p')) return [{ uid }];
        if (query.includes('FROM workspaces WHERE')) return values.includes(workspaceId) ? [{ uid }] : [];
        if (query.includes('FROM workspace_memberships')) return [];
        if (query.includes('AS allowed')) return [{ allowed: authorized }];
        if (query.includes('FROM build_projects')) {
          assert.match(query, /owner_uid=.*workspace_id=.*FOR UPDATE/s);
          locked = [uid, workspaceId, projectId].every(id => values.includes(id));
          return locked ? [{ current_revision: 1 }] : [];
        }
        assert.ok(locked);
        return tx.$queryRaw(strings, ...values);
      } });
    },
  };
  const store = new PrivateProjectService(db, undefined, undefined, undefined, undefined, sources, undefined, undefined, copilot);
  const dismiss = (owner = { uid, workspaceId }, project = projectId) => store.rejectCopilot(project, owner, runId, command);
  await assert.rejects(dismiss({ uid: 'other', workspaceId }), unavailable);
  await assert.rejects(dismiss({ uid, workspaceId: 'different' }), unavailable);
  await assert.rejects(dismiss(undefined, 'prj_' + randomUUID()), unavailable);
  authorized = false;
  await assert.rejects(dismiss(), unavailable);
  assert.deepEqual(writes, []);
  authorized = true;
  assert.equal((await dismiss()).replayed, false);
  authorized = false;
  await assert.rejects(dismiss(), unavailable);
  assert.deepEqual(writes, ['cancelled']);
});

test('a lost conditional update cannot report a dismissal or change files', async () => {
  const { tx, reject, draft } = fixture();
  tx.$executeRaw = async () => 0;
  await assert.rejects(reject(), conflict);
  assert.equal(draft.revision, 3);
});

test('the controller requires current account, CSRF, feature admission and an active adult before dismissal', async () => {
  const { ProjectsController } = require('../upstream/backend/dist/src/projects/projects.controller.js');
  const { scope, tx, copilot, command, writes, runId } = fixture();
  const origin = 'http://localhost:5197', csrf = 'e'.repeat(64);
  const settings = { AUTH_PUBLIC_ORIGIN: origin, NODE_ENV: 'development', DATA_BUILD_PROJECTS_ENABLED: 'true',
    DATA_PROJECT_SOURCE_EDITOR_ENABLED: 'true', DATA_BUILD_COPILOT_ENABLED: 'true' };
  const profile = { age_band: 'adult', onboarding_complete: true };
  const calls = [];
  const controller = new ProjectsController({
    authenticate: async () => ({ uid: scope.uid }), me: async () => profile, rateLimit: async (...args) => calls.push(args),
  }, { get: key => settings[key] }, { openCopilot: async () => ({
    rejectCopilot(projectId, actor, run, input) {
      assert.deepEqual(actor, { uid: scope.uid, workspaceId: scope.workspaceId });
      return copilot.reject(tx, { ...actor, projectId }, run, input);
    },
  }) });
  const dismiss = (headers = {}, body = { version: 1, ...command }) => controller.rejectCopilot({
    cookies: { 'visionary-csrf': csrf },
    get: name => ({ Origin: origin, 'X-CSRF-Token': csrf, 'X-Visionary-Account': scope.uid, ...headers })[name],
  }, scope.workspaceId, scope.projectId, runId, body);
  await assert.rejects(dismiss({ 'X-CSRF-Token': '' }), { status: 403 });
  await assert.rejects(dismiss({ Origin: 'http://localhost:5198' }), { status: 403 });
  await assert.rejects(dismiss({ 'X-Visionary-Account': 'other' }), conflict);
  settings.DATA_BUILD_COPILOT_ENABLED = 'false';
  await assert.rejects(dismiss(), { status: 404 });
  settings.DATA_BUILD_COPILOT_ENABLED = 'true';
  profile.onboarding_complete = false;
  await assert.rejects(dismiss(), { status: 404 });
  profile.onboarding_complete = true;
  profile.age_band = 'minor';
  await assert.rejects(dismiss(), { status: 404 });
  profile.age_band = 'adult';
  assert.deepEqual(calls, []);
  await assert.rejects(dismiss({}, { version: 1, ...command, uid: scope.uid }), invalid);
  assert.deepEqual(writes, []);
  assert.equal((await dismiss()).dismissed, true);
  assert.deepEqual(calls.at(-1), ['project-copilot-command', scope.uid, 45]);
  assert.deepEqual(writes, ['cancelled']);
});
