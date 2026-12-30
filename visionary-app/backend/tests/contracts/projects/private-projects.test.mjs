/**
 * BUILD-01 (KAN-75) â€” private projects, immutable revisions/manifests,
 * conditional draft saves, history and restore-as-new-revision with
 * actor/workspace ownership.
 *
 * Proven here:
 *   1. projects are private and owner-scoped (wrong actor/workspace denied),
 *   2. conditional draft saves: revision-fenced; stale bases refused with
 *      visible local preservation and the current revision for rebase,
 *   3. revisions are immutable with SHA-256 manifests; history is append-only
 *      and byte-stable; tampered payloads are detectable,
 *   4. duplicate saves are idempotent by save id,
 *   5. restore-as-new-revision: restoring appends a new revision recording
 *      restoredFrom; history never rewrites.
 */
import test from 'node:test';
import { createHash, randomUUID } from 'node:crypto';
import { quarantine } from '../data-files/upload-fixture.mjs';
import { fakePrivateBucket } from '../data-files/original-fixture.mjs';
import roleFixture from '../data-01/postgres-fixture.cjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import fixture from '../data-02/postgres-fixture.cjs';
import { completedLesson } from '../../fixtures/connected-journey.mjs';

const { PrivateProjectService } = fixture.req('./dist/src/projects/project-service.js');
const { canonicalMigrations, registerMigration } = fixture.req('./dist/src/data/migration-registry.js');
const { MigrationRunner } = fixture.req('./dist/src/data/migration-runner.js');
const OWNER = { uid: 'uid_builder_1', workspaceId: 'ws_personal' };
const OTHER = { uid: 'uid_stranger', workspaceId: 'ws_personal' };
async function insertHistoricalProject(db, title, key) {
  const id = 'prj_' + randomUUID();
  await db.$executeRaw`INSERT INTO build_projects(id,owner_uid,workspace_id,create_key,initial_title,title)
    VALUES (${id},${OWNER.uid},${OWNER.workspaceId},${key},${title},${title})`;
  return id;
}
async function makeService(t) {
  const env = await fixture.stagingDatabase();
  t.after(() => env.close());
  const { db, runtime, schema, runtimeRole } = env;
  await new MigrationRunner(env.store(), canonicalMigrations(fixture.backend)).applyAll();
  const sql = readFileSync(
    new URL('../../../../infrastructure/gcp/project-api/grants.sql', import.meta.url),
    'utf8',
  );
  for (const g of sql.split('\n').filter((line) => line.startsWith('GRANT '))) {
    await db.$executeRawUnsafe(
      g.replaceAll('product', '"' + schema + '"').replace('PROJECT_ROLE', '"' + runtimeRole + '"'),
    );
  }
  await db.person.createMany({ data: [{ uid: OWNER.uid }, { uid: OTHER.uid }] });
  for (const id of ['ws_personal', 'ws_other']) {
    await db.workspace.create({ data: { id, uid: OWNER.uid, name: 'Workspace', slug: id } });
  }
  await db.workspaceMembership.create({
    data: { workspaceId: OWNER.workspaceId, uid: OTHER.uid, role: 'MEMBER', source: 'direct' },
  });
  const svc = new PrivateProjectService(runtime);
  const project = await svc.createProject(OWNER, 'Solar system model', 'create1');
  return { ...env, svc, project };
}

test('KAN-73 two product clients resume assessed work in a private SQL project after conflicts, failure and session expiry', async t => {
  const { db, runtime } = await makeService(t);
  const { first, device, reference, replaceEdition, withdraw } = await completedLesson(OWNER, async () => new PrivateProjectService(runtime));
  const project = await first.projects.create('rows-build', 'Make equal rows', reference);
  const id = project.projectId;
  assert.equal(project.learningOrigin.brief.objective, 'Equal rows');
  assert.equal(project.learningOrigin.brief.practiceCount, 1);
  const command = (baseRevision, body) => ({ commandId: randomUUID(), baseRevision,
    draft: { title: 'Make equal rows', body, milestones: [true, false, false], status: 'in-progress', reviewVersion: 1 } });
  const initial = command(0, 'Two rows of five.');
  assert.equal((await first.projects.save(id, initial)).outcome, 'committed');
  const second = device();
  const reopened = await second.projects.current(id);
  assert.deepEqual(reopened.project.learningOrigin, project.learningOrigin);
  assert.equal(reopened.head.payload.body, initial.draft.body);
  const resumed = await second.lesson(reopened.project.learningOrigin.sessionId).read();
  assert.equal(resumed.session.sourceVersion, reference.sourceRevision);
  assert.equal(resumed.practice.question, null);
  assert.equal((await second.projects.save(id, initial)).outcome, 'duplicate');

  // Only this test's isolated schema is changed. Force an actual insert failure
  // and verify the transaction rolled back before retrying the same command.
  const edits = [command(1, 'Five per row.'), command(1, 'Ten in all.')];
  await db.$executeRawUnsafe('ALTER TABLE build_revisions ADD CONSTRAINT test_interrupted_save CHECK (revision_no <> 2) NOT VALID');
  try {
    await assert.rejects(first.projects.save(id, edits[0]), { status: 503 });
    assert.deepEqual(await second.projects.current(id), reopened);
  } finally {
    await db.$executeRawUnsafe('ALTER TABLE build_revisions DROP CONSTRAINT test_interrupted_save');
  }
  const clients = [first, second];
  const race = await Promise.allSettled(clients.map((client, i) => client.projects.save(id, edits[i])));
  const winner = race.findIndex(r => r.status === 'fulfilled');
  assert.ok(winner >= 0);
  assert.equal(race[1 - winner].reason?.status, 412);
  assert.equal((await second.projects.current(id)).head.payload.body, edits[winner].draft.body);
  const retry = command(2, edits[1 - winner].draft.body);
  first.expire();
  await assert.rejects(first.projects.save(id, retry), { status: 401 });
  await assert.rejects(first.lesson(reference.sessionId).read(), { status: 401 });
  assert.equal((await second.projects.current(id)).head.revisionNo, 2);
  assert.equal((await second.projects.save(id, retry)).revisionNo, 3);
  replaceEdition();
  await assert.rejects(second.lesson(reference.sessionId).read(), { status: 409 });
  await assert.rejects(second.projects.create('rows-after-change', 'Old edition', reference), { status: 409 });
  withdraw();
  await assert.rejects(second.lesson(reference.sessionId).read(), { status: 409 });
  await assert.rejects(second.projects.create('rows-after-withdrawal', 'Unavailable', reference), { status: 409 });
  assert.equal((await device().projects.current(id)).head.payload.body, retry.draft.body);
});

test('project creation pins a verified lesson and preserves its receipt across independent reads and retries', async (t) => {
  const { db, runtime, svc, project } = await makeService(t);
  const reference = { sessionId: '74e2fe24-696c-4751-bf48-f3ee710d6ea0', sourceRevision: 'a'.repeat(64) };
  const lesson = { ...reference, resolveOrigin: async () => ({ title: 'Discovery of Cell' }) };
  const secondary = new PrivateProjectService(runtime);
  const [a, b] = await Promise.all([
    svc.createProject(OWNER, 'Microscope journal', 'study-project', lesson),
    secondary.createProject(OWNER, 'Microscope journal', 'study-project', lesson),
  ]);
  assert.deepEqual(a, b);
  const expected = { ...reference, title: 'Discovery of Cell' };
  assert.deepEqual(a.learningOrigin, expected);
  assert.equal(project.learningOrigin, undefined);
  const lostSource = { ...lesson, resolveOrigin: async () => assert.fail('A confirmed command must replay its original receipt') };
  assert.deepEqual(await secondary.createProject(OWNER, 'Microscope journal', 'study-project', lostSource), a);
  await assert.rejects(svc.createProject(OWNER, 'Microscope journal', 'study-project'), { code: 'command_conflict' });
  await assert.rejects(svc.createProject(OWNER, 'Microscope journal', 'study-project',
    { ...lostSource, sourceRevision: 'b'.repeat(64) }), { code: 'command_conflict' });
  await assert.rejects(secondary.createProject(OWNER, 'Microscope journal', 'new-study-project',
    { ...lesson, resolveOrigin: async () => { throw Error('Source unavailable'); } }), /Source unavailable/);
  assert.deepEqual((await secondary.current(a.projectId, OWNER)).project.learningOrigin, expected);
  await assert.rejects(secondary.current(a.projectId, OTHER), { code: 'unavailable' });
  const list = await secondary.list(OWNER);
  assert.equal(list.items.length, 2);
  assert.deepEqual(list.items.find(item => item.projectId === a.projectId)?.learningOrigin, expected);
  await assert.rejects(runtime.$executeRaw`UPDATE build_projects SET learning_origin=NULL WHERE id=${a.projectId}`);
  await assert.rejects(db.$executeRaw`UPDATE build_projects SET learning_origin='{"title":"Unverified"}'::jsonb WHERE id=${a.projectId}`);
  const brief = { objective: expected.title, criteriaVersion: 'published-study-v1', rubric: 'apply-review-v1',
    practiceCount: 2, evidenceDigest: 'b'.repeat(64) };
  const guided = await svc.createProject(OWNER, 'Guided journal', 'guided-project', {
    ...lesson, resolveOrigin: async () => ({ title: expected.title, brief }),
  });
  assert.deepEqual(guided.learningOrigin, { ...expected, brief });
  assert.deepEqual(await secondary.createProject(OWNER, 'Guided journal', 'guided-project', lostSource), guided);
  assert.deepEqual((await secondary.current(guided.projectId, OWNER)).project.learningOrigin, guided.learningOrigin);
  await assert.rejects(secondary.current(guided.projectId, OTHER), { code: 'unavailable' });
  for (const change of [{ objective: 'Different topic' }, { rubric: 'old' }, { practiceCount: 0 },
    { evidenceDigest: null }, { answerIndex: 2 }, { mastered: true }]) {
    const value = JSON.stringify({ ...expected, brief: { ...brief, ...change } });
    await assert.rejects(db.$executeRaw`UPDATE build_projects SET learning_origin=${value}::jsonb WHERE id=${guided.projectId}`);
  }
});

test('Build reopens pending proposals and ordered run events under the project role after a restart', async t => {
  const { db, runtime, schema, runtimeRole, project: { projectId } } = await makeService(t);
  const { ProjectSources } = fixture.req('./dist/src/projects/project-sources.js');
  const { ProjectRuns } = fixture.req('./dist/src/projects/project-runs.js');
  const { ProjectCopilot } = fixture.req('./dist/src/projects/project-copilot.js');
  const { buildProposal, proposalDigest } = fixture.req('./dist/src/projects/build-copilot.contract.js');
  const { emptySourceManifest } = fixture.req('./dist/src/projects/project-source-contract.js');
  for (const feature of ['project-source-editor', 'build-worker', 'build-copilot']) {
    const sql = readFileSync(new URL('../../../../infrastructure/gcp/' + feature + '/grants.sql', import.meta.url), 'utf8');
    const grants = (sql.match(/^GRANT [^;]+;/gm) ?? []).filter(statement => statement.endsWith(' TO PROJECT_ROLE;'));
    assert.ok(grants.length);
    for (const grant of grants) await db.$executeRawUnsafe(
      grant.replaceAll('product.', '"' + schema + '".').replace('PROJECT_ROLE', '"' + runtimeRole + '"'));
  }
  const reopen = () => new PrivateProjectService(runtime, undefined, undefined, undefined, undefined,
    new ProjectSources(), new ProjectRuns(), undefined, new ProjectCopilot());
  const first = reopen();
  // A deterministic worker result isolates the durable contract from model availability.
  const proposal = buildProposal({ plan: { summary: 'Start', steps: [{ title: 'Create', detail: 'Create the first page' }] },
    changes: [{ path: 'index.html', before: null, after: '<h1>Garden</h1>' }] });
  const digest = proposalDigest(proposal);
  async function ready(target = projectId) {
    const id = randomUUID();
    await db.$executeRaw`INSERT INTO build_copilot_runs
      (run_id,project_id,head_revision,prompt_revision,prompt,source_digest,command_digest,request_digest,adapter_version,status,revision)
      VALUES (${id}::uuid,${target},0,1,'Page',${emptySourceManifest.digest},${'c'.repeat(64)},${'d'.repeat(64)},'test','ready',3)`;
    await db.$executeRaw`INSERT INTO build_patch_proposals(run_id,digest,proposal)
      VALUES (${id}::uuid,${digest},${JSON.stringify(proposal)}::jsonb)`;
    return id;
  }
  const [accept, dismiss, stale] = [await ready(), await ready(), await ready()];
  const initial = await first.copilotState(projectId, OWNER, accept);
  assert.equal(initial.run.status, 'ready');
  assert.equal(initial.run.proposalDigest, digest);
  const next = reopen();
  assert.deepEqual((await next.readCopilot(projectId, OWNER, accept, 2)).run, initial.run);
  assert.equal((await next.readCopilot(projectId, OWNER, accept, 3)).run, null);
  await assert.rejects(next.readCopilot(projectId, OWNER, accept, 4), { status: 409 });
  const decision = { commandId: randomUUID(), expectedDraftRevision: 0, proposalDigest: digest };
  await assert.rejects(next.applyCopilot(projectId, OTHER, accept, decision), { code: 'unavailable' });
  await assert.rejects(next.applyCopilot(projectId, { ...OWNER, workspaceId: 'ws_other' }, accept, decision), { code: 'unavailable' });
  const reject = { proposalDigest: digest };
  assert.equal((await first.rejectCopilot(projectId, OWNER, dismiss, reject)).replayed, false);
  assert.equal((await next.rejectCopilot(projectId, OWNER, dismiss, reject)).replayed, true);
  await assert.rejects(next.applyCopilot(projectId, OWNER, dismiss, decision), { status: 409 });
  const applied = await first.applyCopilot(projectId, OWNER, accept, decision);
  assert.equal(applied.revision, 1);
  assert.deepEqual(await reopen().applyCopilot(projectId, OWNER, accept, decision), { ...applied, replayed: true });
  await assert.rejects(next.applyCopilot(projectId, OWNER, stale, { ...decision, commandId: randomUUID(), expectedDraftRevision: 1 }), { status: 409 });
  const saved = await next.saveDraft({ projectId, owner: OWNER, saveId: 'build-version', expectedBaseRevision: 0,
    payload: { title: 'Garden', body: 'A page', milestones: [true, false, false], status: 'in-progress' },
    sourcePin: { revision: 1, digest: applied.manifestDigest } });
  assert.equal(saved.outcome, 'committed');
  await assert.rejects(next.applyCopilot(projectId, OWNER, stale, { ...decision, commandId: randomUUID(), expectedDraftRevision: 2 }), { status: 409 });
  await db.$executeRaw`INSERT INTO build_runner_health(profile,seen_at) VALUES ('isolated-v1',clock_timestamp())`;
  const runId = randomUUID(), start = { runId, projectRevision: 1, sourceDigest: applied.manifestDigest };
  const queued = await first.startRun(projectId, OWNER, start);
  assert.equal(queued.run.status, 'queued');
  assert.deepEqual(await next.startRun(projectId, OWNER, start), queued);
  const before = await first.runEvents(projectId, OWNER, runId, 0);
  assert.deepEqual(before.events.map(e => e.seq), [1]);
  assert.equal((await next.cancelRun(projectId, OWNER, runId)).run.status, 'cancelled');
  const recovered = await reopen().runEvents(projectId, OWNER, runId, before.nextAfter);
  assert.deepEqual(recovered.events.map(e => e.seq), [2]);
  assert.equal(recovered.hasMore, false);
  assert.equal((await first.cancelRun(projectId, OWNER, runId)).run.eventCursor, 2);
  assert.deepEqual((await next.runEvents(projectId, OWNER, runId, 2)).events, []);
  await assert.rejects(next.runEvents(projectId, OWNER, runId, 3), { status: 409 });
  await assert.rejects(next.runEvents(projectId, OTHER, runId, 0), { code: 'unavailable' });
  await db.$executeRaw`DELETE FROM build_run_events WHERE project_id=${projectId} AND run_id=${runId}::uuid AND seq=1`;
  await assert.rejects(reopen().runEvents(projectId, OWNER, runId, 0), { status: 503 });
  const member = await first.createProject(OTHER, 'Member draft', 'member-proposal');
  const pending = await ready(member.projectId);
  assert.equal((await first.readCopilot(member.projectId, OTHER, pending, null)).run.status, 'ready');
  await db.workspaceMembership.deleteMany({ where: { uid: OTHER.uid, workspaceId: OTHER.workspaceId } });
  await assert.rejects(reopen().applyCopilot(member.projectId, OTHER, pending, decision), { code: 'unavailable' });
  await assert.rejects(next.readCopilot(member.projectId, OTHER, pending, null), { code: 'unavailable' });
  assert.equal((await db.projectDraft.count({ where: { projectId: member.projectId } })), 0);
});

test('migration 55 retains earlier project revisions and requires review on a populated database', async (t) => {
  const env = await fixture.stagingDatabase();
  t.after(() => env.close());
  const all = canonicalMigrations(fixture.backend);
  const before = all.filter(m => m.version < 55);
  await new MigrationRunner(env.store(), before).applyAll();
  await env.db.person.create({ data: { uid: OWNER.uid } });
  await env.db.workspace.create({ data: { id: OWNER.workspaceId, uid: OWNER.uid, name: 'Existing', slug: 'retained' } });
  const projectId = await insertHistoricalProject(env.db, 'Existing draft', 'prior');
  const { encodePayload } = fixture.req('./dist/src/projects/project-lookups.js');
  const payload = { title: 'Existing draft', body: 'A prior revision.' };
  const original = encodePayload(payload);
  const digest = createHash('sha256').update(original).digest('hex');
  await env.db.$executeRaw`INSERT INTO build_revisions(project_id,revision_no,base_revision,save_key,payload_text,content_digest)
    VALUES(${projectId},1,0,'first',${original},${digest})`;
  await env.db.$executeRaw`UPDATE build_projects SET current_revision=1 WHERE id=${projectId}`;
  const migration = all.find(item => item.version === 55);
  const unreviewed = registerMigration({
    ...migration,
    statements: [...migration.statements, 'ALTER TABLE build_projects ADD COLUMN unreviewed TEXT'],
  });
  await assert.rejects(new MigrationRunner(env.store(), [...before, unreviewed]).applyAll(), /NON_EMPTY_STAGING_DENIED/);

  // Only the reviewed migration can upgrade the retained project. Exercise the
  // actual runner and its ledger instead of applying the SQL by hand.
  const runner = new MigrationRunner(env.store(), all);
  assert.equal((await runner.applyAll()).applied, all.length - before.length);
  assert.equal((await runner.applyAll()).applied, 0);
  assert.equal((await runner.verify()).consistent, true);
  const stored = await new PrivateProjectService(env.db).current(projectId, OWNER);
  assert.equal(stored.project.learningOrigin, undefined);
  assert.deepEqual(stored.head.payload, payload);
  assert.equal(stored.head.manifest.contentDigest, digest);
  assert.ok(PrivateProjectService.verifyManifest(stored.head));
});

// ---------------------------------------------------------------------------

test('projects are private and owner-scoped: wrong uid and wrong workspace denied before anything persists', async (t) => {
  const { svc, project } = await makeService(t);
  const stranger = await svc.saveDraft({
    projectId: project.projectId,
    owner: OTHER,
    saveId: 's1',
    payload: { x: 1 },
    expectedBaseRevision: 0,
  });
  assert.equal(stranger.ok, false);
  assert.equal(stranger.reason, 'not_owner');
  assert.equal(stranger.preservedLocal, true);

  const wrongWs = await svc.saveDraft({
    projectId: project.projectId,
    owner: { uid: OWNER.uid, workspaceId: 'ws_other' },
    saveId: 's1',
    payload: { x: 1 },
    expectedBaseRevision: 0,
  });
  assert.equal(wrongWs.reason, 'not_owner');

  const strangerHistory = await svc.history(project.projectId, OTHER);
  assert.equal(strangerHistory.ok, false);
  assert.equal(strangerHistory.reason, 'not_owner');
});

test('conditional draft saves: revision-fenced; stale base refused with visible preservation and rebase revision', async (t) => {
  const { svc, project } = await makeService(t);
  const first = await svc.saveDraft({
    projectId: project.projectId,
    owner: OWNER,
    saveId: 's1',
    payload: { slide: 1 },
    expectedBaseRevision: 0,
  });
  assert.equal(first.outcome, 'committed');
  assert.equal(first.revisionNo, 1);

  // Stale base (0 already consumed).
  const stale = await svc.saveDraft({
    projectId: project.projectId,
    owner: OWNER,
    saveId: 's2',
    payload: { slide: 2 },
    expectedBaseRevision: 0,
  });
  assert.equal(stale.ok, false);
  assert.equal(stale.reason, 'revision_conflict');
  assert.equal(stale.preservedLocal, true);
  assert.equal(stale.currentRevision, 1, 'current revision returned for rebase');

  // Rebased save commits.
  const rebased = await svc.saveDraft({
    projectId: project.projectId,
    owner: OWNER,
    saveId: 's2',
    payload: { slide: 2 },
    expectedBaseRevision: 1,
  });
  assert.equal(rebased.outcome, 'committed');
  assert.equal(rebased.revisionNo, 2);
});

test('revisions are immutable with SHA-256 manifests; history is append-only and byte-stable; tampering detectable', async (t) => {
  const { svc, project } = await makeService(t);
  await svc.saveDraft({
    projectId: project.projectId,
    owner: OWNER,
    saveId: 's1',
    payload: { slide: 1 },
    expectedBaseRevision: 0,
  });
  await svc.saveDraft({
    projectId: project.projectId,
    owner: OWNER,
    saveId: 's2',
    payload: { slide: 2 },
    expectedBaseRevision: 1,
  });

  let history = await svc.history(project.projectId, OWNER);
  assert.equal(history.length, 2);
  const snapshot = JSON.stringify(history);
  for (const rev of history) {
    assert.ok(PrivateProjectService.verifyManifest(rev), 'manifest digest matches payload');
  }

  await svc.saveDraft({
    projectId: project.projectId,
    owner: OWNER,
    saveId: 's3',
    payload: { slide: 3 },
    expectedBaseRevision: 2,
  });
  history = await svc.history(project.projectId, OWNER);
  assert.equal(history.length, 3, 'append-only growth');
  assert.equal(JSON.stringify(history.slice(0, 2)), snapshot, 'earlier revisions byte-stable');

  // Tampering detection: mutate a payload copy, digest no longer matches.
  const tampered = { ...history[0], payload: { slide: 999 } };
  assert.equal(
    PrivateProjectService.verifyManifest(tampered),
    false,
    'tampered payload detected by manifest digest',
  );
});

test('duplicate saves are idempotent by save id: same revision returned, no duplicate row', async (t) => {
  const { svc, project } = await makeService(t);
  const first = await svc.saveDraft({
    projectId: project.projectId,
    owner: OWNER,
    saveId: 'save_retry',
    payload: { doc: 'v1' },
    expectedBaseRevision: 0,
  });
  assert.equal(first.outcome, 'committed');
  const replay = await svc.saveDraft({
    projectId: project.projectId,
    owner: OWNER,
    saveId: 'save_retry',
    payload: { doc: 'v1' },
    expectedBaseRevision: 0,
  });
  assert.equal(replay.outcome, 'duplicate');
  assert.equal(replay.revisionNo, first.revisionNo);
  const history = await svc.history(project.projectId, OWNER);
  assert.equal(history.length, 1, 'no duplicate revision row');
});

test('restore-as-new-revision: restoring an earlier revision appends a NEW revision recording restoredFrom; history never rewrites', async (t) => {
  const { svc, project } = await makeService(t);
  await svc.saveDraft({
    projectId: project.projectId,
    owner: OWNER,
    saveId: 's1',
    payload: { doc: 'v1' },
    expectedBaseRevision: 0,
  });
  await svc.saveDraft({
    projectId: project.projectId,
    owner: OWNER,
    saveId: 's2',
    payload: { doc: 'v2' },
    expectedBaseRevision: 1,
  });
  await svc.saveDraft({
    projectId: project.projectId,
    owner: OWNER,
    saveId: 's3',
    payload: { doc: 'v3' },
    expectedBaseRevision: 2,
  });
  const before = await svc.history(project.projectId, OWNER);
  const beforeSnapshot = JSON.stringify(before);

  const restored = await svc.restore({
    projectId: project.projectId,
    owner: OWNER,
    saveId: 'restore_1',
    fromRevisionNo: 1,
    expectedBaseRevision: 3,
  });
  assert.equal(restored.outcome, 'committed');
  assert.equal(restored.revisionNo, 4, 'restore APPENDS a new revision');
  assert.equal(restored.manifest.restoredFrom, 1, 'manifest records the restore provenance');

  const history = await svc.history(project.projectId, OWNER);
  assert.equal(history.length, 4);
  assert.equal(JSON.stringify(history.slice(0, 3)), beforeSnapshot, 'history never rewritten by restore');
  assert.deepEqual(history[3].payload, { doc: 'v1' }, 'restored content matches the source revision');
  assert.ok(PrivateProjectService.verifyManifest(history[3]), 'restored revision manifest intact');

  await assert.rejects(
    () =>
      svc.restore({
        projectId: project.projectId,
        owner: OWNER,
        saveId: 'restore_2',
        fromRevisionNo: 99,
        expectedBaseRevision: 4,
      }),
    (e) => e.code === 'unknown_revision',
  );
});

test('a retried creation, save and restore retain one receipt across callers', async (t) => {
  const { svc, project, runtime } = await makeService(t);
  const second = new PrivateProjectService(runtime);
  const replay = await second.createProject(OWNER, 'Solar system model', 'create1');
  assert.equal(replay.projectId, project.projectId);
  await assert.rejects(second.createProject(OWNER, 'Different title', 'create1'), {
    code: 'command_conflict',
  });
  const change = { projectId: project.projectId, owner: OWNER, expectedBaseRevision: 0 };
  const payload = { doc: 'First', nested: { z: 3, a: 1 } };
  const [first, another] = await Promise.all([
    svc.saveDraft({ ...change, saveId: 'first', payload }),
    second.saveDraft({ ...change, saveId: 'writer2', payload: { doc: 'Other' } }),
  ]);
  assert.equal([first, another].filter((r) => r.outcome === 'committed').length, 1);
  assert.equal(
    [first, another].filter((r) => r.reason === 'revision_conflict' && r.currentRevision === 1).length,
    1,
  );
  const lost = await svc.current(project.projectId, OWNER);
  const original = structuredClone(lost.head.payload);
  lost.head.payload.doc = 'Edited outside the store';
  payload.doc = 'Edited outside the store';
  assert.deepEqual((await second.current(project.projectId, OWNER)).head.payload, original);
  const same = await second.saveDraft({ ...change, saveId: lost.head.saveId, payload: original });
  assert.equal(same.outcome, 'duplicate');
  await assert.rejects(
    second.saveDraft({ ...change, saveId: lost.head.saveId, payload: { doc: 'Different' } }),
    { code: 'command_conflict' },
  );
  const restore = {
    projectId: project.projectId,
    owner: OWNER,
    expectedBaseRevision: 1,
    fromRevisionNo: 1,
    saveId: 'restore',
  };
  const [a, b] = await Promise.all([svc.restore(restore), second.restore(restore)]);
  assert.deepEqual([a.outcome, b.outcome].sort(), ['committed', 'duplicate']);
  assert.equal(a.revisionNo, b.revisionNo);
  await assert.rejects(second.restore({ ...restore, fromRevisionNo: 2 }), { code: 'command_conflict' });
  assert.equal((await svc.history(project.projectId, OWNER)).length, 2);
});

test('private reads, writes and command replay stop after workspace membership is lost', async (t) => {
  const { svc, db, runtime } = await makeService(t);
  const privateProject = await svc.createProject(OTHER, 'Member draft', 'create1');
  assert.deepEqual(
    (await svc.list(OTHER)).items.map((p) => p.projectId),
    [privateProject.projectId],
  );
  await assert.rejects(svc.current(privateProject.projectId, OWNER), { code: 'unavailable' });
  await db.workspaceMembership.deleteMany({ where: { uid: OTHER.uid, workspaceId: OTHER.workspaceId } });
  for (const action of [
    () => svc.current(privateProject.projectId, OTHER),
    () => svc.list(OTHER),
    () => svc.createProject(OTHER, 'Member draft', 'create1'),
    () =>
      svc.saveDraft({
        owner: OTHER,
        projectId: privateProject.projectId,
        saveId: 'draft',
        expectedBaseRevision: 0,
        payload: { doc: 'private' },
      }),
  ]) {
    await assert.rejects(action(), { code: 'unavailable' });
  }
  const [priv] =
    await runtime.$queryRaw`SELECT has_table_privilege(current_user,'build_revisions','DELETE') AS remove,
    has_any_column_privilege(current_user,'build_revisions','UPDATE') AS rewrite`;
  assert.deepEqual(priv, { remove: false, rewrite: false });
});

test('v18 preserves populated v17 data and refuses broad default project access', async (t) => {
  const env = await fixture.stagingDatabase();
  t.after(() => env.close());
  const all = canonicalMigrations(fixture.backend).filter((m) => m.version <= 18);
  await new MigrationRunner(
    env.store(),
    all.filter((m) => m.version <= 17),
  ).applyAll();
  await env.db.person.create({ data: { uid: 'already-present' } });
  const before = await env.db.$queryRaw`SELECT * FROM "_visionary_migrations" ORDER BY sequence`;
  const ddl = 'ALTER DEFAULT PRIVILEGES IN SCHEMA "' + env.schema + '" ';
  await env.db.$executeRawUnsafe(ddl + 'GRANT SELECT ON TABLES TO "' + env.runtimeRole + '"');
  const runner = new MigrationRunner(env.store(), all);
  await assert.rejects(runner.applyAll(), /PRIVATE_PROJECT_RUNTIME_GRANTS_DENIED/);
  await env.db.$executeRawUnsafe(ddl + 'REVOKE SELECT ON TABLES FROM "' + env.runtimeRole + '"');
  assert.equal((await runner.applyAll()).applied, 1);
  assert.deepEqual(
    before,
    await env.db.$queryRaw`SELECT * FROM "_visionary_migrations" WHERE version<=17 ORDER BY sequence`,
  );
  assert.ok(await env.db.person.findUnique({ where: { uid: 'already-present' } }));
});

test('KAN-73 the project capability read advertises supported criteria only to eligible accounts', async () => {
  const { FirebaseProductController } = fixture.req('./dist/src/auth/firebase-product/firebase-product.controller.js');
  let adult = true, enabled = true;
  const accounts = {
    authenticate: async () => ({ uid: OWNER.uid }),
    me: async () => ({ id: OWNER.uid, onboarding_complete: true, age_band: adult ? 'adult' : 'minor' }),
  };
  const config = { get: name => ({ AUTH_PUBLIC_ORIGIN: 'https://fixture.visionary.example',
    DATA_BUILD_PROJECTS_ENABLED: String(enabled) })[name] };
  const auth = new FirebaseProductController(accounts, config);
  const read = (uid = OWNER.uid) => auth.me({
    get: name => name === 'X-Visionary-Account' ? uid : undefined,
    cookies: { '__Host-visionary-session': 'session', '__Host-visionary-device': 'device' },
  }, '1', undefined, '1');
  assert.equal((await read()).workspace_features.private_project_review_version, 1);
  await assert.rejects(read(OTHER.uid), error => error.status === 409);
  adult = false;
  assert.equal((await read()).workspace_features.private_project_review_version, undefined);
  adult = true;
  enabled = false;
  assert.equal((await read()).workspace_features.private_project_review_version, undefined);
});

test('the registered controller derives ownership from the session and fences conflicting editor saves', async (t) => {
  const { svc } = await makeService(t);
  const { ProjectsController } = fixture.req('./dist/src/projects/projects.controller.js');
  const host = 'https://fixture.visionary.example';
  const token = '1'.repeat(64);
  const headers = { Origin: host, 'X-Visionary-Account': OWNER.uid, 'X-CSRF-Token': token };
  const req = {
    get: (name) => headers[name],
    cookies: {
      '__Host-visionary-session': 'session',
      '__Host-visionary-device': 'device',
      '__Host-visionary-csrf': token,
    },
  };
  let authCount = 0,
    eligible = true;
  const accounts = {
    me: async () => ({ onboarding_complete: true, age_band: eligible ? 'adult' : 'minor' }),
    authenticate: async (cookie, device) => {
      assert.equal(cookie, 'session');
      assert.equal(device, 'device');
      authCount++;
      return { uid: OWNER.uid };
    },
    rateLimit: async () => {},
  };
  const config = { get: (name) => ({ AUTH_PUBLIC_ORIGIN: host, DATA_BUILD_PROJECTS_ENABLED: 'true' })[name] };
  const controller = new ProjectsController(accounts, config, { open: async () => svc });
  const ws = OWNER.workspaceId;
  const project = await controller.create(req, ws, { commandId: 'editor-create', title: 'My draft' });
  assert.equal(project.learningOrigin, undefined);
  const lesson = { sessionId: randomUUID(), sourceRevision: 'a'.repeat(64) };
  const pin = { releaseId: 'edition', topicId: 'cells', title: 'Cells', digest: lesson.sourceRevision };
  const source = { async readResume(uid, workspaceId, sessionId) {
    assert.deepEqual({ uid, workspaceId }, OWNER);
    assert.equal(sessionId, lesson.sessionId);
    return { session: { uid, workspaceId, sessionId, title: pin.title, status: 'active', publishedTopic: pin, revision: 2,
      phase: 'check_passed', concept: { conceptId: 'published-topic:' + pin.digest, sourceId: pin.releaseId,
        sourceVersion: pin.digest, criteriaVersion: 'published-study-v1' } },
      lastAssessment: { passed: true, id: randomUUID(), checkId: 'cells-1' },
      publishedLesson: { pin, study: { practiceTotal: 1 } },
      practice: { round: 1, total: 1, question: null },
      practiceEvidence: [{ questionId: 'practice-1', passed: true, assessedAt: new Date().toISOString() }] };
  } };
  let permitted = true;
  const access = { withOwner(uid, workspaceId, operation) {
    if (!permitted) throw new (fixture.req('@nestjs/common').NotFoundException)();
    return operation();
  } };
  const guidedController = new ProjectsController(accounts, config, { open: async () => svc }, source, access);
  const creation = { title: 'Cell model', commandId: 'lesson-brief', lesson };
  await assert.rejects(guidedController.create(req, ws, { ...creation, lesson: { ...lesson, brief: {} } }), { status: 400 });
  await assert.rejects(guidedController.create(req, ws, { ...creation, lesson: { ...lesson, sourceRevision: 'f'.repeat(64) } }), { status: 409 });
  const linked = await guidedController.create(req, ws, creation);
  assert.equal(linked.learningOrigin.brief.objective, pin.title);
  assert.deepEqual(await guidedController.create(req, ws, creation), linked);
  assert.deepEqual((await controller.getProject(req, ws, linked.projectId)).project.learningOrigin, linked.learningOrigin);
  permitted = false;
  await assert.rejects(guidedController.create(req, ws, creation), { status: 404 });
  const draft = {
    title: 'Renamed draft',
    body: 'A private note',
    milestones: [true, false, false],
    status: 'in-progress',
  };
  const cmd = { commandId: 'editor-save', baseRevision: 0, draft };
  const reviewed = await controller.create(req, ws, { commandId: 'review-start', title: 'Exhibit' });
  const reviewSave = { commandId: 'review-1', baseRevision: 0,
    draft: { ...draft, title: 'Exhibit', status: 'completed', milestones: [true, true, true], reviewVersion: 1 } };
  for (const change of [{ reviewVersion: 2 }, { mastered: true }, { review: { kind: 'assessed' } },
      { milestones: [true, false, true] }]) {
    await assert.rejects(controller.save(req, ws, reviewed.projectId, {
      ...reviewSave, draft: { ...reviewSave.draft, ...change },
    }), { status: 400 });
  }
  assert.equal((await controller.getProject(req, ws, reviewed.projectId)).head, null);
  const done = await controller.save(req, ws, reviewed.projectId, reviewSave);
  assert.equal((await controller.save(req, ws, reviewed.projectId, reviewSave)).outcome, 'duplicate');
  const firstReview = (await controller.getProject(req, ws, reviewed.projectId)).head.payload;
  assert.equal(firstReview.review.kind, 'self-review');
  assert.equal(firstReview.review.version, 1);
  assert.deepEqual(firstReview.review.criteria, ['Define the idea and success criteria',
    'Create and check your artifact', 'Reflect on evidence and limitations']);
  assert.equal(firstReview.mastered, undefined);
  await controller.save(req, ws, reviewed.projectId, { commandId: 'review-2', baseRevision: 1,
    draft: { ...reviewSave.draft, status: 'in-progress', milestones: [true, false, false] } });
  const restored = await controller.restore(req, ws, reviewed.projectId, { commandId: 'review-3', baseRevision: 2, fromRevision: 1 });
  assert.equal(restored.revisionNo, 3);
  assert.equal(restored.manifest.contentDigest, done.manifest.contentDigest);
  const versions = (await controller.history(req, ws, reviewed.projectId)).items;
  assert.deepEqual(versions.map(item => item.revisionNo), [1, 2, 3]);
  assert.deepEqual(versions[0].payload, firstReview);
  assert.deepEqual(versions[2].payload, firstReview);
  assert.equal(versions[1].payload.status, 'in-progress');
  await controller.save(req, ws, project.projectId, cmd);
  assert.equal((await controller.save(req, ws, project.projectId, cmd)).outcome, 'duplicate');
  assert.deepEqual((await controller.getProject(req, ws, project.projectId)).head.payload, draft);
  assert.equal(
    (await controller.list(req, ws, undefined, 'Renamed', 'in-progress')).items[0].projectId,
    project.projectId,
  );
  assert.equal((await controller.history(req, ws, project.projectId)).items.length, 1);
  for (let baseRevision = 1; baseRevision < 30; baseRevision++) {
    await controller.save(req, ws, project.projectId, {
      ...cmd,
      commandId: 'page-' + baseRevision,
      baseRevision,
    });
  }
  const fullPage = await controller.history(req, ws, project.projectId);
  assert.equal(fullPage.items.length, 30);
  assert.equal(fullPage.next, null);
  await controller.save(req, ws, project.projectId, { ...cmd, commandId: 'page-30', baseRevision: 30 });
  assert.equal((await controller.history(req, ws, project.projectId)).next, 30);
  assert.deepEqual(
    (await controller.history(req, ws, project.projectId, '30')).items.map((r) => r.revisionNo),
    [31],
  );
  const originalReceipt = await controller.create(req, ws, { commandId: 'editor-create', title: 'My draft' });
  assert.equal(originalReceipt.currentRevision, 0);
  assert.equal(originalReceipt.title, 'My draft');
  await assert.rejects(
    controller.save(req, ws, project.projectId, { ...cmd, commandId: 'different' }),
    (e) => e.status === 412,
  );
  await assert.rejects(
    controller.create(req, ws, { commandId: 'other', title: 'Fake owner', uid: OTHER.uid }),
    (e) => e.status === 400,
  );
  headers['X-Visionary-Account'] = OTHER.uid;
  await assert.rejects(controller.list(req, ws), (e) => e.status === 409);
  headers['X-Visionary-Account'] = OWNER.uid;
  headers.Origin = 'https://other.example';
  await assert.rejects(
    controller.create(req, ws, { commandId: 'other', title: 'Draft' }),
    (e) => e.status === 403,
  );
  eligible = false;
  headers.Origin = host;
  await assert.rejects(controller.getProject(req, ws, project.projectId), (e) => e.status === 404);
  assert.ok(authCount > 5);
});

test('project credentials with update access to creation receipts cannot open the service', async (t) => {
  const { db, runtime, schema, runtimeRole } = await makeService(t);
  const { verifyProjectAuthority } = fixture.req('./dist/src/projects/product-projects.js');
  const [{ database }] = await runtime.$queryRaw`SELECT current_database() AS database`;
  const check = () => verifyProjectAuthority(runtime, runtimeRole, database, schema);
  await check();
  for (const immutable of ['initial_title', 'create_key', 'learning_origin']) {
    await db.$executeRawUnsafe('GRANT UPDATE(' + immutable + ') ON build_projects TO "' + runtimeRole + '"');
    await assert.rejects(check(), /Invalid project database authority/);
    await db.$executeRawUnsafe(
      'REVOKE UPDATE(' + immutable + ') ON build_projects FROM "' + runtimeRole + '"',
    );
    await check();
  }
});

test('device Build drafts and saved history import and replay using the deployed project grants', async (t) => {
  const { db, runtime, schema, runtimeRole, svc } = await makeService(t);
  const { DeviceProjectTransfer } = fixture.req('./dist/src/migration/device-project-transfer.js');
  const { migrationDigest, migrationObjectId } = fixture.req('./dist/src/migration/local-migration.contract.js');
  const sql = readFileSync(
    new URL('../../../../infrastructure/gcp/project-api/continuity-grants.sql', import.meta.url),
    'utf8',
  );
  for (const grant of sql.replace(/^--.*$/gm, '').split(';').filter((line) => line.trim())) {
    await db.$executeRawUnsafe(
      grant.replaceAll('product', '"' + schema + '"').replace('PROJECT_ROLE', '"' + runtimeRole + '"'),
    );
  }
  await db.workspace.update({ where: { id: OWNER.workspaceId }, data: { isPersonal: true } });
  await db.workspaceMembership.create({ data: { ...OWNER, role: 'OWNER', source: 'direct' } });
  const transfer = new DeviceProjectTransfer({ get: () => 'true' }, { continuityConnection: () => runtime });
  const saved = { title: 'Water level', body: 'Original notes', milestones: [true, false, false], status: 'draft' };
  const savedAt = '2026-12-01T15:00:00.000Z';
  const draft = {
    id: 'project-1',
    artifactId: 'project-1',
    originalTitle: saved.title,
    savedAt,
    base: { payload: saved, savedAt },
    draft: { ...saved, body: 'New working notes', status: 'in-progress' },
  };
  const id = migrationObjectId(OWNER.uid, OWNER.uid + ':student', draft.id, 'projectDrafts');
  const item = { id, draft, fingerprint: migrationDigest(draft) };
  await transfer.import(OWNER, item);
  await transfer.import(OWNER, item);
  await transfer.readback(OWNER, [item]);
  const versions = await runtime.buildRevision.findMany({ where: { projectId: id } });
  assert.equal(versions.length, 1);
  assert.equal(JSON.parse(versions[0].payloadText).body, saved.body);
  const savedCopy = { ...draft, id: 'saved-project:second-project', artifactId: 'second-project', draft: saved, history: [
    { savedAt: '2026-11-17T15:00:00.000Z', body: 'Rough sketch' },
    { savedAt: '2026-11-19T15:00:00.000Z', body: 'First measurements' },
  ] };
  const savedId = migrationObjectId(OWNER.uid, OWNER.uid + ':student', savedCopy.id, 'projectDrafts');
  const savedItem = { id: savedId, draft: savedCopy, fingerprint: migrationDigest(savedCopy) };
  await transfer.import(OWNER, savedItem);
  await transfer.readback(OWNER, [savedItem]);
  const restored = await svc.history(savedId, OWNER);
  assert.deepEqual(restored.map(row => [row.revisionNo, row.payload]), [
    ...savedCopy.history.map((row, index) => [index + 1, { body: row.body, deviceSavedAt: row.savedAt, deviceTextOnly: true }]),
    [3, { ...saved, deviceSavedAt: savedAt }],
  ]);
  const activity = await runtime.activity.findFirst({ where: { ...OWNER, objectId: savedId } });
  const working = await runtime.activityDraft.findFirst({ where: { ...OWNER, activityId: activity.id } });
  assert.deepEqual(working.content, { ...saved, sourceRevision: 3 });
  await assert.rejects(svc.restore({ projectId: savedId, owner: OWNER, saveId: 'restore-text-only',
    expectedBaseRevision: 3, fromRevisionNo: 1 }), { code: 'invalid_project' });
  await svc.saveDraft({ projectId: savedId, owner: OWNER, saveId: 'new-account-edit',
    expectedBaseRevision: 3, payload: { ...saved, body: 'My newer account edit' } });
  await transfer.import(OWNER, savedItem);
  await transfer.readback(OWNER, [savedItem]);
  const afterReplay = await svc.history(savedId, OWNER);
  assert.deepEqual(afterReplay.slice(0, 3), restored);
  assert.equal(afterReplay[3].payload.body, 'My newer account edit');
  await assert.rejects(transfer.import(OWNER, { ...savedItem, fingerprint: migrationDigest({ ...savedCopy, history: [] }) }),
    (error) => error.getStatus() === 409);
  const foreign = { uid: OTHER.uid, workspaceId: 'ws_transfer_foreign' };
  await db.workspace.create({ data: { id: foreign.workspaceId, uid: foreign.uid,
    name: 'Other workspace', slug: foreign.workspaceId, isPersonal: true } });
  await db.workspaceMembership.create({ data: { ...foreign, role: 'OWNER', source: 'direct' } });
  const unknown = { ...item, id: migrationObjectId(OWNER.uid, OWNER.uid + ':student', 'unknown', 'projectDrafts') };
  for (const candidate of [item, savedItem, unknown]) {
    await assert.rejects(transfer.readback(foreign, [candidate]), (error) => error.getStatus() === 404);
  }
  await db.$executeRawUnsafe('REVOKE SELECT ("isPersonal") ON workspaces FROM "' + runtimeRole + '"');
  await assert.rejects(transfer.readback(OWNER, [item]), (error) => error.getStatus() === 503);
});

const uploadMetadata = {
  name: 'My notes.txt',
  declaredType: 'text/plain',
  declaredSize: 5,
  expectedDigest: '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824',
};

async function grantProjectUploads({ db, schema, runtimeRole }) {
  const sql = readFileSync(new URL('../../../../infrastructure/gcp/project-api/upload-intent-grants.sql', import.meta.url), 'utf8');
  for (const line of sql.split('\n').filter((s) => s.startsWith('GRANT '))) {
    await db.$executeRawUnsafe(line.replaceAll('product', '"' + schema + '"').replace('PROJECT_ROLE', '"' + runtimeRole + '"'));
  }
}

test('concurrent project upload commands reserve one file and resume its server progress after restart', async (t) => {
  const env = await makeService(t);
  await grantProjectUploads(env);
  const { svc, runtime, project, db } = env;
  const begin = (metadata) => svc.beginUpload(project.projectId, OWNER, 'start1', metadata);
  const [a, b] = await Promise.all([begin(uploadMetadata), begin(uploadMetadata)]);
  assert.deepEqual(a, b);
  assert.equal(a.state, 'uploading');
  assert.equal(a.bytesReceived, 0);
  assert.equal(await db.fileUpload.count(), 1);
  await assert.rejects(begin({ ...uploadMetadata, name: 'different.txt' }), { code: 'command_conflict' });
  await assert.rejects(svc.beginUpload(project.projectId, OWNER, 'bad', { ...uploadMetadata, expectedDigest: [uploadMetadata.expectedDigest] }), { code: 'invalid_intent' });
  assert.equal(await db.fileUpload.count(), 1);
  const restarted = new PrivateProjectService(runtime);
  assert.deepEqual(await restarted.uploadProgress(project.projectId, OWNER, a.uploadId), a);
  await db.$executeRaw`UPDATE file_uploads SET state='UPLOADING', "bytesReceived"=5, revision=1 WHERE id=${a.uploadId}`;
  assert.equal((await restarted.beginUpload(project.projectId, OWNER, 'start1', uploadMetadata)).bytesReceived, 5);
  // A failure between the two writes must leave no orphan upload.
  await db.$executeRawUnsafe('REVOKE INSERT(upload_id,project_id,owner_uid,workspace_id,command_id) ON project_file_uploads FROM "' + env.runtimeRole + '"');
  await assert.rejects(svc.beginUpload(project.projectId, OWNER, 'new', uploadMetadata));
  assert.equal(await db.fileUpload.count(), 1);
});

test('project upload authority follows the current owner, project and membership on every resume', async (t) => {
  const env = await makeService(t);
  await grantProjectUploads(env);
  const { svc, db, project, runtime } = env;
  const memberProject = await svc.createProject(OTHER, 'My project', 'member1');
  const second = await svc.createProject(OTHER, 'My other project', 'member2');
  const upload = await svc.beginUpload(memberProject.projectId, OTHER, 'start1', uploadMetadata);
  await assert.rejects(svc.uploadProgress(second.projectId, OTHER, upload.uploadId), { code: 'unavailable' });
  await assert.rejects(svc.uploadProgress(memberProject.projectId, OWNER, upload.uploadId), { code: 'unavailable' });
  await assert.rejects(svc.uploadProgress(memberProject.projectId, { ...OTHER, workspaceId: 'ws_other' }, upload.uploadId), { code: 'unavailable' });
  await assert.rejects(svc.beginUpload(project.projectId, OTHER, 'start1', uploadMetadata), { code: 'unavailable' });
  await assert.rejects(db.$executeRaw`UPDATE project_file_uploads SET project_id=${project.projectId} WHERE upload_id=${upload.uploadId}`, /foreign key/i);
  await assert.rejects(runtime.$executeRaw`UPDATE project_file_uploads SET project_id=${second.projectId} WHERE upload_id=${upload.uploadId}`, /permission denied/i);
  await assert.rejects(runtime.$executeRaw`UPDATE file_uploads SET state='READY' WHERE id=${upload.uploadId}`, /permission denied/i);
  await db.workspaceMembership.deleteMany({ where: { uid: OTHER.uid, workspaceId: OTHER.workspaceId } });
  await assert.rejects(svc.uploadProgress(memberProject.projectId, OTHER, upload.uploadId), { code: 'unavailable' });
  await assert.rejects(svc.beginUpload(memberProject.projectId, OTHER, 'start1', uploadMetadata), { code: 'unavailable' });
});

test('the student receipt distinguishes scanned bytes from an owner-matched promoted original', async (t) => {
  const env = await makeService(t);
  await grantProjectUploads(env);
  const { svc, project, db } = env;
  const { uploadId } = await svc.beginUpload(project.projectId, OWNER, 'start1', uploadMetadata);
  const progress = () => svc.uploadProgress(project.projectId, OWNER, uploadId);
  await db.$executeRaw`UPDATE file_uploads SET state='READY', "bytesReceived"="declaredSize", digest="expectedDigest",
    revision=2, "sniffedType"="declaredType", "scanResult"='clean' WHERE id=${uploadId}`;
  assert.equal((await progress()).state, 'checking');
  await db.$executeRaw`INSERT INTO file_original_objects(id,uid,workspace_id) VALUES (${uploadId},${OTHER.uid},${OWNER.workspaceId})`;
  await db.$executeRaw`INSERT INTO file_original_manifests(object_id,generation,upload_id,upload_revision,bucket,digest,size,content_type,
    object_name,state,storage_generation,scanner_id,scanned_at) VALUES (${uploadId},1,${uploadId},2,'fixture',${uploadMetadata.expectedDigest},5,'text/plain',
    ${'file-02/originals/' + uploadId + '/' + uploadMetadata.expectedDigest},'ready','1','fixture',clock_timestamp())`;
  assert.equal((await progress()).state, 'unavailable');
  await db.$executeRaw`UPDATE file_original_objects SET uid=${OWNER.uid} WHERE id=${uploadId}`;
  assert.equal((await progress()).state, 'unavailable');
  await db.$executeRaw`UPDATE file_original_manifests SET scanner_id='ClamAV/1.5.5/28196' WHERE upload_id=${uploadId}`;
  assert.equal((await progress()).state, 'ready');
  await db.$executeRaw`UPDATE file_original_manifests SET state='collecting' WHERE upload_id=${uploadId}`;
  assert.equal((await progress()).state, 'unavailable');
  await db.$executeRaw`UPDATE file_uploads SET state='REJECTED', "scanResult"=NULL WHERE id=${uploadId}`;
  assert.equal((await progress()).state, 'rejected');
});

test('project upload associations migrate on a populated v18 database without giving general runtime access', async (t) => {
  const env = await fixture.stagingDatabase();
  t.after(() => env.close());
  const all = canonicalMigrations(fixture.backend).filter((m) => m.version <= 19);
  await new MigrationRunner(env.store(), all.filter((m) => m.version <= 18)).applyAll();
  await env.db.person.create({ data: { uid: OWNER.uid } });
  await env.db.workspace.create({ data: { id: OWNER.workspaceId, uid: OWNER.uid, name: 'Existing', slug: 'existing' } });
  const projectId = await insertHistoricalProject(env.db, 'Existing project', 'prior');
  const receipts = () => env.db.$queryRaw`SELECT * FROM "_visionary_migrations" WHERE version<=18 ORDER BY sequence`;
  const before = await receipts();
  const defaults = 'ALTER DEFAULT PRIVILEGES IN SCHEMA "' + env.schema + '" ';
  await env.db.$executeRawUnsafe(defaults + 'GRANT SELECT ON TABLES TO "' + env.runtimeRole + '"');
  const runner = new MigrationRunner(env.store(), all);
  await assert.rejects(runner.applyAll(), /PROJECT_UPLOAD_RUNTIME_GRANTS_DENIED/);
  await env.db.$executeRawUnsafe(defaults + 'REVOKE SELECT ON TABLES FROM "' + env.runtimeRole + '"');
  assert.equal((await runner.applyAll()).applied, 1);
  assert.equal((await runner.applyAll()).applied, 0);
  assert.deepEqual(await receipts(), before);
  const [project] = await env.db.$queryRaw`SELECT title FROM build_projects WHERE id=${projectId}`;
  assert.equal(project.title, 'Existing project');
  assert.equal((await env.db.$queryRaw`SELECT COUNT(*)::int AS n FROM project_file_uploads`)[0].n, 0);
});

async function transferFixture(t) {
  const env = await makeService(t);
  await grantProjectUploads(env);
  const sql = readFileSync(new URL('../../../../infrastructure/gcp/project-api/upload-transfer-grants.sql', import.meta.url), 'utf8');
  for (const grant of sql.split('\n').filter((line) => line.startsWith('GRANT '))) {
    await env.db.$executeRawUnsafe(grant.replaceAll('product', '"' + env.schema + '"').replace('PROJECT_ROLE', '"' + env.runtimeRole + '"'));
  }
  const { verifyProjectUploadAuthority } = fixture.req('./dist/src/projects/project-upload-authority.js');
  await verifyProjectUploadAuthority(env.runtime);
  const storage = quarantine();
  return { ...env, storage, transfer: new PrivateProjectService(env.runtime, storage.store), verifyProjectUploadAuthority };
}

test('project parts survive a lost storage response, resume on a new service and verify the whole file', async (t) => {
  const { project, runtime, storage, transfer, db, runtimeRole, verifyProjectUploadAuthority } = await transferFixture(t);
  const id = project.projectId;
  const bytes = Buffer.alloc(524293, 65);
  const meta = { ...uploadMetadata, declaredSize: bytes.length, expectedDigest: createHash('sha256').update(bytes).digest('hex') };
  const file = await transfer.beginUpload(id, OWNER, 'resumable', meta);
  const restarted = new PrivateProjectService(runtime, storage.store);
  const part = bytes.subarray(0, file.chunkBytes);
  storage.dropResponse();
  await assert.rejects(transfer.appendUpload(id, OWNER, file.uploadId, 0, part));
  assert.equal((await restarted.listUploads(id, OWNER)).items[0].bytesReceived, 0);
  const committed = await restarted.appendUpload(id, OWNER, file.uploadId, 0, part);
  assert.equal(committed.bytesReceived, part.length);
  assert.deepEqual(await restarted.appendUpload(id, OWNER, file.uploadId, 0, part), committed);
  assert.equal(storage.objects.size, 1);
  const another = await transfer.createProject(OWNER, 'Other private work', 'other');
  const tail = bytes.subarray(part.length);
  await assert.rejects(restarted.appendUpload(another.projectId, OWNER, file.uploadId, part.length, tail), {code:'not_found'});
  await assert.rejects(restarted.cancelUpload(id, OTHER, file.uploadId), {code:'not_found'});
  await assert.rejects(restarted.appendUpload(id, OWNER, file.uploadId, 0, Buffer.alloc(part.length, 66)), {code:'part_mismatch'});
  await restarted.appendUpload(id, OWNER, file.uploadId, part.length, tail);
  assert.equal((await restarted.completeUpload(id, OWNER, file.uploadId)).state, 'checking');
  assert.equal((await restarted.completeUpload(id, OWNER, file.uploadId)).state, 'checking');
  assert.equal((await db.fileUpload.findUniqueOrThrow({where:{id:file.uploadId}})).state, 'SCANNING');
  const { uploadId } = await transfer.beginUpload(id, OWNER, 'bad-digest', { ...uploadMetadata, expectedDigest: '0'.repeat(64) });
  await transfer.appendUpload(id, OWNER, uploadId, 0, Buffer.from('hello'));
  assert.equal((await transfer.completeUpload(id, OWNER, uploadId)).state, 'rejected');
  await db.$executeRawUnsafe('GRANT UPDATE("scanResult") ON file_uploads TO "' + runtimeRole + '"');
  await assert.rejects(verifyProjectUploadAuthority(runtime), /Invalid project upload database authority/);
});

test('revoking membership during a private object write prevents a committed part and blocks recovery', async (t) => {
  const { runtime, db, storage, transfer } = await transferFixture(t);
  const project = await transfer.createProject(OTHER, 'Member-owned', 'member');
  const id = project.projectId;
  const { uploadId } = await transfer.beginUpload(id, OTHER, 'notes', uploadMetadata);
  const late = new PrivateProjectService(runtime, {
    ...storage.store,
    put: async (...args) => {
      const stored = await storage.store.put(...args);
      await db.workspaceMembership.deleteMany({ where: { uid: OTHER.uid, workspaceId: OTHER.workspaceId } });
      return stored;
    },
    read: (...args) => storage.store.read(...args),
  });
  await assert.rejects(late.appendUpload(id, OTHER, uploadId, 0, Buffer.from('hello')));
  assert.equal((await db.fileUpload.findUniqueOrThrow({where:{id:uploadId}})).bytesReceived, 0);
  await assert.rejects(transfer.listUploads(id, OTHER), {code:'unavailable'});
  await assert.rejects(transfer.completeUpload(id, OTHER, uploadId), {code:'not_found'});
});

test('registered project upload routes enforce current identity, CSRF, binary bounds and private resumable offsets', async (t) => {
  const { transfer, project, storage } = await transferFixture(t);
  const { Module, UnauthorizedException } = fixture.req('@nestjs/common');
  const { NestFactory } = fixture.req('@nestjs/core');
  const { ConfigService } = fixture.req('@nestjs/config');
  const { ProjectsController } = fixture.req('./dist/src/projects/projects.controller.js');
  const { ProductProjects } = fixture.req('./dist/src/projects/product-projects.js');
  const { FirebaseProductService } = fixture.req('./dist/src/auth/firebase-product/firebase-product.service.js');
  const { LearningService } = fixture.req('./dist/src/learning/learning.service.js');
  const { LearningWorkspaceAccess } = fixture.req('./dist/src/learning/learning-workspace-access.js');
  const host = 'https://fixture.visionary.example', token = '3'.repeat(64);
  let enabled = true;
  const accounts = {
    authenticate: async (session, device) => { if (session !== 'current' || device !== 'bound') throw new UnauthorizedException(); return {uid:OWNER.uid}; },
    me: async () => ({onboarding_complete:true, age_band:'adult'}), rateLimit: async () => {},
  };
  const config = {get: (key) => ({ AUTH_PUBLIC_ORIGIN:host, DATA_BUILD_PROJECTS_ENABLED:'true', DATA_PROJECT_UPLOADS_ENABLED:String(enabled) })[key]};
  class UploadModule {}
  Module({controllers:[ProjectsController], providers:[
    {provide:FirebaseProductService,useValue:accounts}, {provide:ConfigService,useValue:config},
    {provide:ProductProjects,useValue:{open:async()=>transfer, openUploads:async()=>transfer}},
    {provide:LearningService,useValue:{}}, {provide:LearningWorkspaceAccess,useValue:{}},
  ]})(UploadModule);
  const app = await NestFactory.create(UploadModule,{logger:false,bodyParser:false});
  app.use(fixture.req('express').json({limit:'24kb'}));
  app.use(fixture.req('cookie-parser')()); app.setGlobalPrefix('api'); await app.listen(0,'127.0.0.1');
  t.after(() => app.close());
  const root = (await app.getUrl()) + '/api/workspaces/' + OWNER.workspaceId + '/projects/' + project.projectId + '/assets/uploads';
  const headers = { Origin:host, Cookie:'__Host-visionary-session=current; __Host-visionary-device=bound; __Host-visionary-csrf='+token,
    'X-CSRF-Token':token, 'X-Visionary-Account':OWNER.uid };
  const json = (suffix, value, extra={}) => fetch(root+suffix,{method:'POST',headers:{...headers,'Content-Type':'application/json',...extra},body:JSON.stringify(value)});
  const created = await json('', {commandId:'browser',...uploadMetadata});
  assert.equal(created.status,201); assert.equal(created.headers.get('cache-control'),'no-store');
  const file = await created.json(), item='/'+file.uploadId;
  const savedDownload = root.replace('/assets/uploads', '/revisions/1/files/' + file.uploadId);
  // Only an explicit POST can request private bytes. No read or metadata route is registered.
  for (const method of ['HEAD','GET']) assert.equal((await fetch(savedDownload, {method, headers})).status,404);
  const confirmDownload = (extra = {}) => fetch(savedDownload, {
    method:'POST', headers:{...headers,'Content-Type':'application/json',...extra},
    body:JSON.stringify({confirmed:true, confirmationId:randomUUID(), policy:'review-v1'}),
  });
  assert.equal((await confirmDownload()).status,404); // New capability is off by default.
  assert.equal((await confirmDownload({'X-CSRF-Token':''})).status,403);
  assert.equal((await confirmDownload({Cookie:'__Host-visionary-csrf='+token})).status,401);
  assert.equal((await confirmDownload({'X-Visionary-Account':OTHER.uid})).status,409);

  const part = (body, extra={}, offset='0') => fetch(root+item+'/parts/'+offset,{method:'PUT',headers:{...headers,'Content-Type':'application/octet-stream',...extra},body});
  assert.equal((await part('hello',{Cookie:''})).status,403);
  assert.equal((await part('hello',{'X-Visionary-Account':OTHER.uid})).status,409);
  assert.equal((await part('hello',{Origin:'https://wrong.example'})).status,403);
  assert.equal((await part('hello',{'Content-Type':'text/plain'})).status,415);
  assert.equal((await part('hello',{'Content-Encoding':'gzip'})).status,415);
  assert.equal((await part('helloo')).status,413);
  assert.equal((await part('hi')).status,400);
  for (const [body,status] of [['excess',413],['hi',400]]) {
    const bodyStream = new Blob([body]).stream();
    const response = await fetch(root+item+'/parts/0',{method:'PUT',headers:{...headers,'Content-Type':'application/octet-stream'},body:bodyStream,duplex:'half'});
    assert.equal(response.status,status);
  }
  assert.equal((await part('hello',{},'1')).status,409);
  assert.equal(storage.objects.size,0);
  assert.equal((await part('hello')).status,200);
  assert.equal((await part('hello')).status,200);
  assert.equal((await (await json(item+'/complete',{})).json()).state,'checking');
  assert.equal((await (await fetch(root+item,{headers})).json()).bytesReceived,5);
  assert.equal((await (await fetch(root,{headers})).json()).items.length,1);
  assert.equal((await (await json(item+'/cancel',{})).json()).state,'cancelled');
  assert.equal((await json(item+'/complete',{})).status,409);
  assert.equal((await json('',{commandId:'bad',...uploadMetadata,uid:OTHER.uid})).status,400);
  enabled=false;
  assert.equal((await fetch(root,{headers})).status,404);
});

async function withInspectionWorker(env, fn) {
  const name = env.schema.replace(/^data02_/, 'inspector_');
  assert.match(name, /^inspector_[a-f0-9]{32}$/);
  const role = '"' + name + '"';
  const url = new URL(env.config.runtimeUrl);
  url.username = name;
  const worker = roleFixture.client(url.href);
  await env.admin.$executeRawUnsafe('CREATE ROLE ' + role + " LOGIN PASSWORD 'synthetic-local-only'");
  try {
    const grants = readFileSync(new URL('../../../../infrastructure/gcp/upload-worker/grants.sql', import.meta.url), 'utf8');
    for (const g of grants.split('\n').filter((s) => s.startsWith('GRANT '))) {
      await env.db.$executeRawUnsafe(g.replaceAll('product', '"' + env.schema + '"').replace('WORKER_ROLE', role));
    }
    await fn(worker);
  } finally {
    await worker.$disconnect();
    await env.admin.$executeRawUnsafe('DROP OWNED BY ' + role);
    await env.admin.$executeRawUnsafe('DROP ROLE ' + role);
  }
}

test('a missed wake recovers under the worker role, fences older leases, and promotes one original', async (t) => {
  const env = await transferFixture(t);
  const { ProjectInspectionQueue, PostgresFileStore, UploadService, ManifestService, PostgresManifestStore } = fixture.req('./dist/src/file');
  const { db, project, runtime, storage } = env;
  let wakes = 0;
  const svc = new PrivateProjectService(runtime, storage.store, async () => { wakes++; throw Error('offline'); });
  const {uploadId} = await svc.beginUpload(project.projectId,OWNER,'notes',uploadMetadata);
  await svc.appendUpload(project.projectId,OWNER,uploadId,0,Buffer.from('hello'));
  for(let i=0;i<2;i++) assert.equal((await svc.completeUpload(project.projectId,OWNER,uploadId)).state,'checking');
  assert.equal(wakes, 1);
  await withInspectionWorker(env, async (worker) => {
    const queue = new ProjectInspectionQueue(worker);
    const claims = (await Promise.all([queue.claim(), queue.claim()])).filter(Boolean);
    assert.equal(claims.length,1);
    const first = claims[0];
    assert.equal(first.uploadId,uploadId);
    const scanner = {identity:'ClamAV/1.5.5/28196',scan:async () => 'clean'};
    const uploads = (claim) => new UploadService(new PostgresFileStore(worker,claim), storage.store, scanner);
    await uploads(first).scan(uploadId,OWNER.uid);
    assert.equal((await svc.uploadProgress(project.projectId,OWNER,uploadId)).state,'checking');
    const original = fakePrivateBucket();
    const promote = (claim) => new ManifestService(new PostgresManifestStore(worker,claim),uploads(claim),original.originals)
      .promote(OWNER.uid,uploadId,claim.objectId);
    // Lose the worker after the original was written and before its SQL receipt committed.
    original.state.afterPut = async () => { throw Error('response lost'); };
    await assert.rejects(promote(first), /response lost/);
    original.state.afterPut = undefined;
    // A project owns its file even while a promotion retry is still pending.
    const collector = new PostgresManifestStore(db);
    const cutoff = () => new Date(Date.now()+1000);
    assert.equal(await collector.claimCollection('originals-qa',cutoff()), null);
    await db.$executeRaw`UPDATE project_upload_inspections SET available_at=clock_timestamp()-interval '1 second' WHERE upload_id=${uploadId}`;
    const next = await queue.claim();
    assert.equal(next.objectId,first.objectId);
    assert.notEqual(next.leaseToken,first.leaseToken);
    assert.equal(await queue.settle(first,true),false);
    await assert.rejects(promote(first),{code:'not_found'});
    const manifest = await promote(next);
    assert.equal(manifest.state,'ready');
    assert.equal(original.files.size,1);
    // The worker disappears after promoting the immutable original, before acknowledging the lease.
    await db.$executeRaw`UPDATE project_upload_inspections SET available_at=clock_timestamp()-interval '1 second' WHERE upload_id=${uploadId}`;
    assert.equal(await queue.settle(next,true),false);
    assert.deepEqual(await Promise.all([queue.claim(),collector.claimCollection('originals-qa',cutoff())]),[null,null]);
    const [settled]=await db.$queryRaw`SELECT state,lease_token,available_at FROM project_upload_inspections WHERE upload_id=${uploadId}`;
    assert.deepEqual(settled,{state:'done',lease_token:null,available_at:null});
    assert.equal(await queue.claim(),null);
    assert.equal((await svc.uploadProgress(project.projectId,OWNER,uploadId)).state,'ready');
    await assert.rejects(worker.$executeRaw`UPDATE project_file_uploads SET owner_uid=owner_uid WHERE upload_id=${uploadId}`,/permission denied/);
    await assert.rejects(runtime.$executeRaw`UPDATE project_upload_inspections SET attempt=1 WHERE upload_id=${uploadId}`,/permission denied/);
    await db.$executeRaw`DELETE FROM build_projects WHERE id=${project.projectId}`;
    const maintenance = new ManifestService(collector,uploads(next),original.originals);
    assert.deepEqual(await maintenance.collectUnattached(cutoff(),1),{collected:1,pending:0});
    assert.equal(original.files.size,0);
    assert.ok(original.deleted.includes(manifest.storageGeneration));
  });
});

test('inspection retries stop at the sixth attempt and withdrawn workspace membership prevents dispatch', async (t) => {
  const env = await transferFixture(t);
  const { ProjectInspectionQueue } = fixture.req('./dist/src/file');
  const { db, transfer, project } = env;
  async function submit(id,owner) {
    const {uploadId} = await transfer.beginUpload(id,owner,'notes',uploadMetadata);
    await transfer.appendUpload(id,owner,uploadId,0,Buffer.from('hello'));
    await transfer.completeUpload(id,owner,uploadId);
    return uploadId;
  }
  const memberProject = await transfer.createProject(OTHER,'My notes','other');
  await submit(memberProject.projectId,OTHER);
  await db.workspaceMembership.deleteMany({where:{uid:OTHER.uid,workspaceId:OTHER.workspaceId}});
  await withInspectionWorker(env, async (worker) => {
    const queue = new ProjectInspectionQueue(worker);
    assert.equal(await queue.claim(),null);
    const id = await submit(project.projectId,OWNER);
    for(let n=1;n<=6;n++) {
      const claim = await queue.claim();
      assert.equal(claim.uploadId,id);
      assert.equal(await queue.settle(claim,false),true);
      assert.equal(await queue.claim(),null);
      if(n<6) await db.$executeRaw`UPDATE project_upload_inspections SET available_at=clock_timestamp()-interval '1 second' WHERE upload_id=${id}`;
    }
    assert.equal((await transfer.uploadProgress(project.projectId,OWNER,id)).state,'unavailable');
  });
});

test('v20 preserves populated v19 project file bindings and refuses unsafe default grants', async (t) => {
  const env=await fixture.stagingDatabase();
  t.after(() => env.close());
  const all=canonicalMigrations(fixture.backend);
  await new MigrationRunner(env.store(),all.filter(m=>m.version<=19)).applyAll();
  await env.db.person.create({data:{uid:OWNER.uid}});
  await env.db.workspace.create({data:{id:OWNER.workspaceId,uid:OWNER.uid,slug:'old',name:'Existing workspace'}});
  const projectId=await insertHistoricalProject(env.db,'Existing draft','draft');
  const {UploadService,PostgresFileStore}=fixture.req('./dist/src/file');
  const oldUploads = new UploadService(new PostgresFileStore(env.db),quarantine().store);
  const {id}=await oldUploads.createIntent({...OWNER,...uploadMetadata});
  await oldUploads.appendChunk(id,OWNER.uid,0,Buffer.from('hello'));
  await oldUploads.verify(id,OWNER.uid);
  await env.db.$executeRaw`INSERT INTO project_file_uploads(upload_id,project_id,owner_uid,workspace_id,command_id) VALUES(${id},${projectId},${OWNER.uid},${OWNER.workspaceId},'existing')`;
  const ledger=()=>env.db.$queryRaw`SELECT * FROM "_visionary_migrations" WHERE version<=19 ORDER BY sequence`;
  const before=await ledger();
  const defaults='ALTER DEFAULT PRIVILEGES IN SCHEMA "'+env.schema+'" ';
  await env.db.$executeRawUnsafe(defaults+'GRANT SELECT ON TABLES TO "'+env.runtimeRole+'"');
  const runner=new MigrationRunner(env.store(),all.filter(m => m.version <= 20));
  await assert.rejects(runner.applyAll(),/PRIVATE_INSPECTION_QUEUE_GRANTS_DENIED/);
  await env.db.$executeRawUnsafe(defaults+'REVOKE SELECT ON TABLES FROM "'+env.runtimeRole+'"');
  assert.equal((await runner.applyAll()).applied,1);
  assert.equal((await runner.applyAll()).applied,0);
  assert.deepEqual(await ledger(),before);
  const {ProjectInspectionQueue}=fixture.req('./dist/src/file');
  await withInspectionWorker(env,async worker=>assert.equal((await new ProjectInspectionQueue(worker).claim()).uploadId,id));
});

test('cancellation during an in-flight part prevents a late storage write from resuming the upload', async (t) => {
  const { transfer, project, storage, runtime } = await transferFixture(t);
  const { uploadId } = await transfer.beginUpload(project.projectId,OWNER,'stop',uploadMetadata);
  const started = Promise.withResolvers();
  const resume = Promise.withResolvers();
  const slow = new PrivateProjectService(runtime,{
    put: async (...args) => { started.resolve(); await resume.promise; return storage.store.put(...args); },
    read: (...args) => storage.store.read(...args),
  });
  const pending = slow.appendUpload(project.projectId,OWNER,uploadId,0,Buffer.from('hello'));
  await started.promise;
  try {
    assert.equal((await transfer.cancelUpload(project.projectId,OWNER,uploadId)).state,'cancelled');
  } finally { resume.resolve(); }
  await assert.rejects(pending);
  const row = await transfer.uploadProgress(project.projectId,OWNER,uploadId);
  assert.equal(row.state,'cancelled');
  assert.equal(row.bytesReceived,0);
});

test('saved versions retain the selected physical generation, survive restore and fence failed writes', async t => {
  const env = await transferFixture(t);
  const {db, runtime, transfer, project, storage} = env;
  const id = project.projectId;
  const { ProjectInspectionQueue, PostgresFileStore, UploadService, ManifestService, PostgresManifestStore } = fixture.req('./dist/src/file');
  const originals = fakePrivateBucket();
  const policy = 'qa-dl-v1';
  const readerSql = readFileSync(new URL('../../../../infrastructure/gcp/project-api/download-grants.sql', import.meta.url), 'utf8');
  const { verifyDownloadReader } = fixture.req('./dist/src/projects/product-projects.js');
  await assert.rejects(verifyDownloadReader(runtime), /Download permission binding unavailable/);
  const applyReaderGrant = async () => {
    for (const grant of readerSql.split('\n').filter(line => line.startsWith('GRANT '))) {
      await db.$executeRawUnsafe(grant.replaceAll('product','"'+env.schema+'"').replace('PROJECT_ROLE','"'+env.runtimeRole+'"'));
    }
  };
  await applyReaderGrant();
  await assert.rejects(verifyDownloadReader(runtime), /Download permission binding unavailable/);
  const routine = readFileSync(new URL('../../../../infrastructure/gcp/project-api/saved-download-once.sql', import.meta.url), 'utf8')
    .replaceAll('product.', '"' + env.schema + '".').replace('PROJECT_ROLE', '"' + env.runtimeRole + '"');
  await db.$transaction(async tx => {
    await tx.$executeRawUnsafe(routine.match(/CREATE OR REPLACE FUNCTION[\s\S]+?\$once\$;/)[0]);
    for (const statement of routine.match(/^(?:REVOKE ALL|GRANT EXECUTE).+;$/gm)) await tx.$executeRawUnsafe(statement);
  });
  await verifyDownloadReader(runtime);
  // Compare a routine reporting grant with the narrower saved-file reader.
  await db.$executeRawUnsafe('GRANT SELECT ON consent_grants TO "' + env.runtimeRole + '"');
  await assert.rejects(verifyDownloadReader(runtime), /Download permission binding unavailable/);
  await db.$executeRawUnsafe('REVOKE SELECT ON consent_grants FROM "' + env.runtimeRole + '"');
  await applyReaderGrant();
  await verifyDownloadReader(runtime);
  const editor = new PrivateProjectService(runtime, undefined, undefined, originals.originals, policy);
  const payload = {title:'My notes',body:'Look again.',milestones:[false,false,false],status:'draft'};
  const save = (saveId, expectedBaseRevision, fileIds) => editor.saveDraft({projectId:id,owner:OWNER,saveId,expectedBaseRevision,payload,fileIds});
  const {uploadId} = await transfer.beginUpload(id,OWNER,'file',uploadMetadata);
  await assert.rejects(save('early',0,[uploadId]),{code:'file_unavailable'});
  await transfer.appendUpload(id,OWNER,uploadId,0,Buffer.from('hello'));
  await transfer.completeUpload(id,OWNER,uploadId);
  await withInspectionWorker(env, async worker => {
    const queue = new ProjectInspectionQueue(worker);
    const claim = await queue.claim();
    assert.equal(claim.uploadId,uploadId);
    const scanner = {identity:'ClamAV/1.5.5/28196',scan:async () => 'clean'};
    const uploads = new UploadService(new PostgresFileStore(worker,claim),storage.store,scanner);
    await uploads.scan(uploadId,OWNER.uid);
    const manifests = new ManifestService(new PostgresManifestStore(worker,claim),uploads,originals.originals);
    const file = await manifests.promote(OWNER.uid,uploadId,claim.objectId);
    await queue.settle(claim,true);
    const second = await editor.createProject(OWNER,'Second project','another');
    await assert.rejects(editor.saveDraft({projectId:second.projectId,owner:OWNER,saveId:'foreign',expectedBaseRevision:0,payload,fileIds:[uploadId]}),e => e.code === 'file_unavailable' && !e.file);
    assert.equal((await editor.current(second.projectId,OWNER)).head,null);
    assert.equal((await save('selected',0,[uploadId])).outcome,'committed');
    assert.equal((await save('selected',0,[uploadId])).outcome,'duplicate');
    await assert.rejects(save('selected',0,[]),{code:'command_conflict'});
    await assert.rejects(save('selected',0,undefined),{code:'command_conflict'});
    const initial = (await editor.current(id,OWNER)).head;
    assert.equal(initial.files[0].name,uploadMetadata.name);
    assert.equal(initial.files[0].storageGeneration,file.storageGeneration);
    assert.ok(BigInt(file.storageGeneration)>BigInt(Number.MAX_SAFE_INTEGER));
    assert.ok(PrivateProjectService.verifyManifest(initial));
    assert.equal(PrivateProjectService.verifyManifest({...initial,files:[]}),false);
    assert.equal((await save('legacy-client',1,undefined)).manifest.filesDigest,initial.manifest.filesDigest);
    assert.equal((await save('remove',2,[])).outcome,'committed');
    assert.equal((await editor.current(id,OWNER)).head.files,undefined);
    const stale = await save('stale',2,[uploadId]);
    assert.equal(stale.reason,'revision_conflict');
    const restore = {projectId:id,owner:OWNER,saveId:'restore',expectedBaseRevision:3,fromRevisionNo:1};
    const unavailable = new PrivateProjectService(runtime,undefined,undefined,{generation:async () => null});
    await assert.rejects(unavailable.restore(restore),{code:'file_unavailable',file:{uploadId,name:uploadMetadata.name}});
    assert.equal((await editor.current(id,OWNER)).project.currentRevision,3);
    const count = await db.$queryRaw`SELECT count(*)::int AS n FROM build_revision_files WHERE project_id=${id} AND revision_no=4`;
    assert.equal(count[0].n,0);
    assert.equal((await editor.restore(restore)).outcome,'committed');
    assert.equal((await editor.restore(restore)).outcome,'duplicate');
    const history = await editor.history(id,OWNER);
    assert.deepEqual(history.map(r=>r.files?.map(f=>f.storageGeneration)??[]),[[file.storageGeneration],[file.storageGeneration],[],[file.storageGeneration]]);
    assert.equal((await editor.history(id,OTHER)).ok,false);
    await assert.rejects(runtime.$executeRaw`UPDATE build_revision_files SET file_name='new' WHERE project_id=${id}`,/permission denied/i);
    await assert.rejects(runtime.$executeRaw`DELETE FROM build_revision_files WHERE project_id=${id}`,/permission denied/i);
    // The historical version retains its physical original even after the live project upload binding disappears.
    await db.$executeRaw`DELETE FROM project_file_uploads WHERE upload_id=${uploadId}`;
    const gc = new PostgresManifestStore(db);
    assert.equal(await gc.claimCollection('originals-qa',new Date(Date.now()+1000)),null);
    assert.equal((await editor.current(id,OWNER)).head.files[0].storageGeneration,file.storageGeneration);
    assert.equal((await editor.restore({...restore,saveId:'retained',expectedBaseRevision:4})).outcome,'committed');
    const allowed = async () => {};
    let downloadEditor = editor;
    let edition = policy;
    const decision = () => ({ confirmed: true, confirmationId: randomUUID(), policy: edition });
    const fetchSaved = (version, actor = OWNER, confirm = allowed, body = decision()) =>
      downloadEditor.downloadFile(id, actor, version, uploadId, confirm, undefined, body);
    await assert.rejects(fetchSaved(1, OWNER, allowed, null), {code:'download_permission'});
    const grant = (key, resourceId, extra={}) => db.consentGrant.create({data:{id:key,uid:OWNER.uid,purpose:'downloads',
      resourceId, version:policy, consentVersion:policy, ...extra}});
    await grant('other-file','other');
    await grant('wrong-version',uploadId,{consentVersion:'obsolete'});
    await grant('expired',null,{expiresAt:new Date(0)});
    await grant('another-purpose',uploadId,{purpose:'document_sharing'});
    await grant('other-person',uploadId,{uid:OTHER.uid});
    await assert.rejects(fetchSaved(1, OWNER, allowed, { ...decision(), policy:'obsolete' }), {code:'download_permission'});
    await grant('specific',uploadId);
    await assert.rejects(fetchSaved(1, OWNER, allowed, null), {code:'download_permission'});
    const once = decision();
    assert.equal(Buffer.from(await fetchSaved(1, OWNER, allowed, once)).toString(), 'hello');
    await assert.rejects(fetchSaved(1, OWNER, allowed, once), {code:'download_permission'});
    await assert.rejects(fetchSaved(5, OWNER, allowed, once), {code:'download_permission'});
    assert.equal(Buffer.from(await fetchSaved(5)).toString(), 'hello');
    await assert.rejects(fetchSaved(3), {code:'unavailable'});
    await assert.rejects(fetchSaved(1, OTHER), {code:'unavailable'});
    await assert.rejects(fetchSaved(1, {...OWNER, workspaceId:'ws_other'}), {code:'unavailable'});
    await assert.rejects(editor.downloadFile(second.projectId,OWNER,1,uploadId,allowed,undefined,decision()), {code:'unavailable'});
    await assert.rejects(fetchSaved(1, OWNER, async () => { throw Error('Session revoked'); }), /Session revoked/);
    const {WorkspaceRepository} = fixture.req('./dist/src/workspaces/workspace.repository.js');
    const consent = new WorkspaceRepository(db);
    await db.consentGrant.delete({where:{id:'expired'}}); // Replace only the disposable account-level setup.
    await grant('account',null);
    // An account-level permission cannot substitute for a revoked file-scoped delivery.
    const permissionId = body => 'once_' + createHash('sha256').update(JSON.stringify([OWNER.uid,body.confirmationId])).digest('hex');
    const withdrawn = decision();
    await assert.rejects(fetchSaved(1, OWNER, () => consent.revokeConsent(OWNER.uid,permissionId(withdrawn)), withdrawn), {code:'download_permission'});
    await assert.rejects(fetchSaved(1, OWNER, allowed, withdrawn), {code:'download_permission'});
    assert.equal(Buffer.from(await fetchSaved(1)).toString(), 'hello');
    const nextPolicy = 'qa-dl-v2';
    edition = nextPolicy;
    downloadEditor = new PrivateProjectService(runtime,undefined,undefined,originals.originals,nextPolicy);
    await grant('new-edition',uploadId,{version:nextPolicy,consentVersion:nextPolicy});
    const expiring = decision();
    await assert.rejects(fetchSaved(1, OWNER, async () => {
      await db.consentGrant.update({where:{id:permissionId(expiring)},data:{expiresAt:new Date(0)}});
    }, expiring), {code:'download_permission'});
    const objectTestPolicy = 'qa-dl-v3';
    edition = objectTestPolicy;
    await grant('object-test',uploadId,{version:objectTestPolicy,consentVersion:objectTestPolicy});
    downloadEditor = new PrivateProjectService(runtime,undefined,undefined,originals.originals,objectTestPolicy);
    const invalidOriginal = new PrivateProjectService(runtime,undefined,undefined,{
      generation: async () => file.storageGeneration,
      read: async () => { const {ManifestError} = fixture.req('./dist/src/file/manifest-types.js'); throw new ManifestError('missing_original'); },
    }, objectTestPolicy);
    await assert.rejects(invalidOriginal.downloadFile(id,OWNER,1,uploadId,allowed,undefined,decision()),{code:'unavailable'});

    // Withdraw the project after storage returns but before delivery. A fresh SQL check must refuse the bytes.
    await assert.rejects(fetchSaved(1, OWNER, async () => {
      await db.$executeRaw`DELETE FROM build_projects WHERE id=${id}`;
    }), {code:'unavailable'});
    assert.equal((await gc.claimCollection('originals-qa',new Date(Date.now()+1000))).storageGeneration,file.storageGeneration);
  });
});

test('v21 preserves a populated v20 text revision and rejects broad reader access to file history', async t => {
  const env = await fixture.stagingDatabase();
  t.after(() => env.close());
  const all = canonicalMigrations(fixture.backend).filter(m => m.version <= 21);
  await new MigrationRunner(env.store(),all.filter(m=>m.version<=20)).applyAll();
  await env.db.person.create({data:{uid:OWNER.uid}});
  await env.db.workspace.create({data:{id:OWNER.workspaceId,uid:OWNER.uid,slug:'existing',name:'Existing'}});
  const projectId = await insertHistoricalProject(env.db,'Existing','original');
  const text = JSON.stringify({body:'Original writing',title:'Existing'});
  const hash = createHash('sha256').update(text).digest('hex');
  await env.db.$executeRaw`INSERT INTO build_revisions(project_id,revision_no,base_revision,save_key,payload_text,content_digest)
    VALUES(${projectId},1,0,'first',${text},${hash})`;
  await env.db.$executeRaw`UPDATE build_projects SET current_revision=1 WHERE id=${projectId}`;
  const priorLedger=()=>env.db.$queryRaw`SELECT * FROM "_visionary_migrations" WHERE version<=20 ORDER BY sequence`;
  const before=await priorLedger();
  const defaults='ALTER DEFAULT PRIVILEGES IN SCHEMA "'+env.schema+'" ';
  await env.db.$executeRawUnsafe(defaults+'GRANT SELECT ON TABLES TO "'+env.runtimeRole+'"');
  const runner = new MigrationRunner(env.store(),all);
  await assert.rejects(runner.applyAll(),/PRIVATE_REVISION_FILE_GRANTS_DENIED/);
  await env.db.$executeRawUnsafe(defaults+'REVOKE SELECT ON TABLES FROM "'+env.runtimeRole+'"');
  assert.equal((await runner.applyAll()).applied,1);
  assert.equal((await runner.applyAll()).applied,0);
  assert.deepEqual(await priorLedger(),before);
  const [head]=await env.db.$queryRaw`SELECT payload_text,content_digest,files_digest FROM build_revisions
    WHERE project_id=${projectId} AND revision_no=1`;
  assert.equal(head.payload_text,text);
  assert.equal(head.content_digest,hash);
  assert.equal(head.files_digest,null);
  assert.equal((await env.db.$queryRaw`SELECT COUNT(*)::int AS n FROM build_revision_files WHERE project_id=${projectId}`)[0].n,0);
});

test('large private history pages fit their byte budget and resume with the last returned revision', () => {
  const {projectHistoryPage} = fixture.req('./dist/src/projects/project-lookups.js');
  const {selectedFileIds} = fixture.req('./dist/src/projects/revision-files.js');
  const ids=Array.from({length:101},(_,i)=>'file_'+String(i).padStart(8,'0')+'-0000-0000-0000-000000000000');
  assert.equal(selectedFileIds(ids.slice(0,100)).length,100);
  assert.throws(()=>selectedFileIds(ids),{code:'invalid_project'});
  assert.throws(()=>selectedFileIds([ids[0],ids[0]]),{code:'invalid_project'});
  const rows=Array.from({length:31},(_,i)=>({revisionNo:i+1,payload:{body:'x'.repeat(16384)},
    files:ids.slice(0,100).map(uploadId=>({uploadId,name:'ন'.repeat(180)}))}));
  const first=projectHistoryPage(rows);
  assert.ok(first.items.length>1 && first.items.length<30);
  assert.ok(Buffer.byteLength(JSON.stringify(first))<=1048576);
  assert.equal(first.next,first.items.at(-1).revisionNo);
  const second=projectHistoryPage(rows.filter(row=>row.revisionNo>first.next));
  assert.equal(second.items[0].revisionNo,first.next+1);
});

test('a text-only workspace can replay a lost save acknowledgement beyond the first version', async t => {
  const {project,svc,runtime} = await makeService(t);
  const [privileges] = await runtime.$queryRaw`SELECT has_any_column_privilege(current_user,'file_original_manifests','SELECT') AS originals`;
  assert.equal(privileges.originals,false);
  const command = (base,body) => ({projectId:project.projectId,owner:OWNER,expectedBaseRevision:base,saveId:'text-'+base,payload:{body}});
  await svc.saveDraft(command(0,'First'));
  const second = command(1,'Second');
  const committed = await svc.saveDraft(second);
  assert.equal(committed.outcome,'committed');
  const replayed = await svc.saveDraft(second);
  assert.equal(replayed.outcome,'duplicate');
  assert.equal(replayed.revisionNo,2);
  assert.deepEqual(replayed.manifest,committed.manifest);
});


test('private file delivery caps buffered transfers until finish or disconnect, then frees capacity', async () => {
  const { EventEmitter } = await import('node:events');
  const { SavedFileDelivery } = fixture.req('./dist/src/projects/saved-file-delivery.js');
  const admission = new SavedFileDelivery();
  class Response extends EventEmitter {
    destroyed = false;
    destroy() { this.destroyed = true; this.emit('close'); }
  }
  const responses = Array.from({length: 3}, () => new Response());
  const file = async () => Uint8Array.of(9, 8);
  const stream = await admission.send(responses[0], file);
  assert.deepEqual(stream.getHeaders(), {type:'application/octet-stream', disposition:'attachment', length:2});
  const reading = admission.send(responses[1], signal => new Promise((_, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), {once:true});
  }));
  await assert.rejects(admission.send(responses[2], file), error => error.getStatus() === 429);
  responses[1].emit('close');
  await assert.rejects(reading, {name:'AbortError'});
  await admission.send(responses[2], file);
  responses[0].emit('finish');
  responses[0].emit('close');
  await assert.rejects(admission.send(responses[0], async () => {throw Error('Storage unavailable');}), /Storage unavailable/);
  await admission.send(responses[0], file);
  await assert.rejects(admission.send(responses[1], file), error => error.getStatus() === 429);
  responses[2].emit('close');
  responses[0].emit('finish');
  const deadline = new AbortController(), slow = new Response();
  const buffered = await admission.send(slow, file, deadline.signal);
  deadline.abort();
  assert.equal(slow.destroyed,true);
  assert.equal(buffered.getStream().destroyed,true);
  const live = new Response();
  await admission.send(live, file);
  await admission.send(new Response(), file);
  live.emit('finish');

});
