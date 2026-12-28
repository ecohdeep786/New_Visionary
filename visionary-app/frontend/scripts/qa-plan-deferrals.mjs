import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import backend from '../../backend/tests/contracts/data-02/postgres-fixture.cjs';
import { startCurriculumRealm } from './curriculum-realm.mjs';
import { liveIdentity, loginViaUi } from './qa-session.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const databaseUrl = process.env.DATA_TEST_DATABASE_URL;
assert.ok(databaseUrl, 'Use the disposable PostgreSQL test database.');
const workDir = await mkdtemp(join(tmpdir(), 'visionary-plan-deferrals-'));
const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
const proof = { commit, environment: 'Compiled SSR, disposable PostgreSQL and Firebase emulators', passed: false, steps: [] };
const note = value => { proof.steps.push(value); console.log(value); };
const listeners = await Promise.all(Array.from({ length: 5 }, async () => {
  const listener = createServer();
  await new Promise((resolve, reject) => listener.once('error', reject).listen(0, '127.0.0.1', resolve));
  return listener;
}));
const [webPort, apiPort, authPort, firestorePort, hubPort] = listeners.map(listener => listener.address().port);
await Promise.all(listeners.map(listener => new Promise(resolve => listener.close(resolve))));
const base = 'http://127.0.0.1:' + webPort;
const password = 'Plans-' + randomBytes(16).toString('hex');
const home = '/dashboard/home';
const settings = '/dashboard/settings';
const transfer = '/api/account/migration/local';
const storageKey = 'visionary_daily_deferrals_v1';
const day = offset => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
const viewport = { width: 390, height: 844 };
let realm, browser;

async function request({ page, uid }, path, data, expected = 200) {
  const headers = { Accept: 'application/json', 'X-Visionary-Account': uid };
  const response = data === undefined ? await page.request.get(base + path, { headers }) : await page.request.post(base + path, {
    headers: { ...headers, Origin: base, 'X-CSRF-Token': (await (await page.request.get(base + '/api/auth/csrf')).json()).token }, data,
  });
  const payload = await response.json();
  assert.equal(response.status(), expected, path + ' ' + (payload.message ?? ''));
  return payload;
}

async function signIn({ uid, email }, options) {
  const page = await (await browser.newContext(options)).newPage();
  await loginViaUi(page, base, { email, password });
  return { uid, email, page };
}

async function account(role) {
  const uid = randomUUID(), email = uid + '@example.test';
  await realm.admin.createUser({ uid, email, password, emailVerified: true });
  const actor = await signIn({ uid, email });
  await request(actor, '/api/auth/onboarding', { full_name: 'Plan ' + role, identity: role,
    age_band: 'adult', preferred_language: 'en', medium: 'English',
    ...(role === 'student' ? { education_stage: 'school', board: 'CBSE', grade_level: 'Class 9' }
      : { teacher_category: 'school', board: 'CBSE', teacher_role: 'subject_teacher' }) }, 201);
  await request(actor, '/api/auth/onboarding/introduction', {}, 201);
  await request(actor, '/api/account/workspace/provision', { commandId: randomUUID(), payload: { source: 'manual' } }, 201);
  await actor.page.goto(base + home, { waitUntil: 'networkidle' });
  await actor.page.locator('.workspace-shell').waitFor();
  const identity = await liveIdentity(actor.page);
  assert.equal(identity?.personId, uid);
  assert.ok(identity.workspaceId);
  return { ...actor, workspaceId: identity.workspaceId };
}

async function document(page, path) {
  const response = await page.request.get('http://127.0.0.1:' + apiPort + path);
  assert.equal(response.status(), 200, path);
  assert.equal(response.headers()['x-visionary-revision'], commit);
  assert.match(response.headers()['cache-control'], /no-store/);
  return (await response.text()).replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
}

const workspacePath = actor => '/api/workspaces/' + actor.workspaceId;
const classCommand = (actor, path, payload) => request(actor, workspacePath(actor) + path, {
  version: 1, commandId: randomUUID(), ...payload,
});
const button = (page, name) => page.getByRole('button', { name, exact: true });
const error = page => page.getByRole('alert').filter({ hasText: 'The change could not be confirmed. Try again.' });
const key = assignment => 'classwork:' + assignment.id;
const heading = (page, name) => page.getByRole('heading', { name, exact: true });

async function verifyStageTransfer(student, stranger, teacher, classroom) {
  const { page } = student;
  const source = student.uid + ':student';
  const stagePath = '/dashboard/profile?view=learning-stage';
  const profileApi = transfer + '/stage-profile';
  const draftKey = 'visionary_stage_editor_v1:' + source;
  const historyKey = 'visionary_stage_transitions_v1';
  const before = { stage: 'school', board: 'CBSE', classLevel: 'Class 8', subjects: ['Mathematics'] };
  const after = { ...before, classLevel: 'Class 9' };
  const fields = { stage: 'school', board: 'CBSE', classLevel: 'Class 10 draft', institution: '', exam: '', subjectsText: 'Mathematics' };
  const at = new Date(Date.now() - 86400_000).toISOString();
  const transition = { id: randomUUID(), personId: student.uid, from: before, to: after, state: 'applied', policy: 'AUTO',
    trigger: 'user-declared', actor: student.uid, reason: 'Earlier Class 9 study update', notifiedAt: at, appliedAt: at,
    diff: { unitsKept: 2, planStepsKept: 1, openClassworkKept: 0, dueDatesRetained: true } };
  const needsProof = { ...transition, id: randomUUID(), trigger: 'teacher-promotion', actor: teacher.uid, reason: 'Earlier classroom promotion' };
  const promote = { ...transition, id: randomUUID(), trigger: 'teacher-promotion', actor: teacher.uid,
    from: after, to: { ...after, classLevel: '10' }, classScope: { classId: classroom.classId },
    reason: 'Earlier continuation to Class 10' };
  const prior = await classCommand(teacher, '/classes', { name: 'Previous plan classroom', subject: 'Science' });
  const old = (await request(teacher, workspacePath(teacher) + '/classes/' + prior.id)).classroom;
  await classCommand(student, '/classes/join', { code: old.joinCode });
  const revoked = { ...promote, id: randomUUID(), classScope: { classId: old.classId }, reason: 'Promotion from a revoked classroom' };
  const forgedTeacher = { ...promote, id: randomUUID(), actor: stranger.uid, reason: 'Wrong classroom teacher' };
  const mismatchedOrganization = { ...promote, id: randomUUID(), classScope: { ...promote.classScope, organizationEmail: 'school@example.test' },
    reason: 'Wrong classroom workspace type' };
  const foreign = { ...transition, id: randomUUID(), personId: stranger.uid, actor: stranger.uid, reason: 'Another account stage' };
  const history = [transition, promote, revoked, needsProof, forgedTeacher, mismatchedOrganization, foreign];
  const originalDraft = JSON.stringify({ version: 1, personId: student.uid, base: JSON.stringify(after), fields });
  const originalHistory = JSON.stringify({ version: 1, transitions: history });
  const profileRead = profileApi + '?workspaceId=' + student.workspaceId;
  const roomPreview = { version: 1, workspaceId: student.workspaceId, records: [promote, forgedTeacher, mismatchedOrganization].map(row => ({
    id: row.id, promotion: { classId: row.classScope.classId, teacherUid: row.actor, organization: Boolean(row.classScope.organizationEmail) },
  })) };
  assert.deepEqual((await request(student, profileApi + '/classroom-preview', roomPreview)).matches,
    [{ sourceId: promote.id, classId: classroom.classId, name: classroom.name }]);
  await request(teacher, profileApi + '/classroom-preview', roomPreview, 404);
  await request(stranger, profileApi + '/classroom-preview', roomPreview, 404);
  const revoke = async classId => {
    const roster = '/classes/' + classId + '/roster';
    const { items } = await request(teacher, workspacePath(teacher) + roster);
    assert.equal(items.length, 1);
    await classCommand(teacher, roster + '/' + items[0].enrollmentId + '/revoke', {});
  };

  await page.goto(base + settings);
  await page.evaluate(({ draftKey, historyKey, originalDraft, originalHistory }) => {
    localStorage.setItem(draftKey, originalDraft);
    localStorage.setItem(historyKey, originalHistory);
  }, { draftKey, historyKey, originalDraft, originalHistory });
  await button(page, 'Review device records').click();
  await page.getByText('Reviewed learning-stage records: 4', { exact: true }).waitFor();
  await page.getByText('Earlier classroom promotions · ' + classroom.name + ', ' + old.name, { exact: true }).waitFor();
  await page.getByText('Unconfirmed learning-stage records stay on this device.', { exact: true }).waitFor();
  assert.equal(await realm.f.db.stageProfileDraft.count({ where: { uid: student.uid } }), 0);

  await page.route('**/api/account/migration/local/status?*', route =>
    new URL(route.request().url()).searchParams.has('sourceDigest') ? route.abort('failed') : route.continue());
  await button(page, 'Move reviewed records').click();
  await page.getByText('The transfer was interrupted. Retry to continue. Your device copy is still here.', { exact: true }).waitFor();
  assert.deepEqual(await page.evaluate(({ draftKey, historyKey }) =>
    [localStorage.getItem(draftKey), localStorage.getItem(historyKey)], { draftKey, historyKey }), [originalDraft, originalHistory]);
  assert.deepEqual((await request(student, profileRead)).transitions, []);
  await page.unroute('**/api/account/migration/local/status?*');
  const commitRoute = '**/api/account/migration/local/*/commit';
  await page.route(commitRoute, async route => {
    await revoke(old.classId);
    await route.continue();
  });
  const retry = page.waitForResponse(response => response.url().endsWith('/batches') && response.ok());
  await button(page, 'Try again').click();
  assert.equal((await (await retry).json()).replayed, true);
  await page.getByText('The server found a different transfer for this draft. Your device copy is still here.', { exact: true }).waitFor();
  await page.unroute(commitRoute);
  assert.deepEqual((await request(student, profileRead)).transitions, []);
  assert.equal(await page.evaluate(key => localStorage.getItem(key), historyKey), originalHistory);
  await button(page, 'Review device records').click();
  await page.getByText('Reviewed learning-stage records: 3', { exact: true }).waitFor();
  await button(page, 'Move reviewed records').click();
  await page.getByText('Saved 3 learning-stage records to your account.', { exact: true }).waitFor();
  assert.equal(await page.evaluate(key => localStorage.getItem(key), draftKey), null);
  assert.deepEqual(await page.evaluate(key => JSON.parse(localStorage.getItem(key)).transitions, historyKey), history.slice(2));
  const receipt = await request(student, transfer + '/status?workspaceId=' + student.workspaceId);
  assert.equal(receipt.transfer.counts.stageRecords, 3);
  assert.equal(await realm.f.db.stageTransition.count({ where: { uid: student.uid, confirmation: { isNot: null } } }), 2);
  assert.equal(await realm.f.db.stageTransition.count({ where: { uid: student.uid, confirmation: null } }), 1);
  const profile = await request(student, profileRead);
  const restored = profile.transitions.find(row => row.trigger === 'teacher-promotion');
  assert.deepEqual(restored.classroom, { id: classroom.classId, name: classroom.name });
  assert.equal(restored.verification, 'unverified');
  assert.equal(Object.hasOwn(restored, 'promotion'), false);

  const fresh = await signIn(student, { viewport });
  const html = await document(fresh.page, stagePath);
  assert.ok(html.includes('Class 10 draft'), 'The initial Profile document omitted the saved draft.');
  assert.ok(html.includes('Earlier Class 9 study update'), 'The initial Profile document omitted the earlier stage record.');
  assert.ok(html.includes('Evidence unverified'), 'The earlier record did not disclose its verification state.');
  assert.match(html, new RegExp('/dashboard/class/' + classroom.classId + '[^>]*>' + classroom.name));
  assert.match(html, /Earlier continuation to Class 10/);
  assert.doesNotMatch(html, /Another account stage|Promotion from a revoked classroom|Wrong classroom teacher|Wrong classroom workspace type/);
  assert.equal((await request(student, '/api/auth/me?passive=1')).grade_level, 'Class 9');
  for (const other of [stranger, teacher]) {
    await request(other, profileApi + '?workspaceId=' + student.workspaceId, undefined, 404);
  }
  assert.doesNotMatch(await document(stranger.page, stagePath), /Earlier Class 9 study update|Class 10 draft/);
  await fresh.page.goto(base + stagePath);
  const response = fresh.page.waitForResponse(response => response.url().endsWith('/stage-profile/draft') && response.ok());
  await fresh.page.getByRole('textbox', { name: 'Class level', exact: true }).fill('Class 10 edited draft');
  const saved = await response;
  const body = saved.request().postDataJSON();
  assert.equal((await saved.json()).draft.revision, 2);
  await fresh.page.getByText('Saved to your account', { exact: true }).waitFor();
  await request(student, profileApi + '/draft', body);
  await request(student, profileApi + '/draft', { ...body, fields: { ...fields, classLevel: 'Changed replay' } }, 409);
  await request(student, profileApi + '/draft', { ...body, commandId: randomUUID() }, 409);
  assert.match(await document(page, stagePath), /Class 10 edited draft/);
  const verified = await request(student, transfer + '/status?workspaceId=' + student.workspaceId + '&sourceDigest=' + receipt.transfer.sourceDigest);
  assert.equal(verified.copiedStageRecords.length, 3);
  assert.equal(verified.transfer.receiptDigest, receipt.transfer.receiptDigest);
  assert.equal((await request(student, '/api/auth/me?passive=1')).grade_level, 'Class 9');
  await fresh.page.screenshot({ path: join(workDir, 'student-stage-phone.png') });
  await revoke(classroom.classId);
  await request(fresh, workspacePath(student) + '/classes/' + classroom.classId, undefined, 404);
  const unlinked = (await request(fresh, profileRead)).transitions.find(row => row.id === restored.id);
  assert.equal(unlinked.classroom, null);
  assert.equal(unlinked.reason, restored.reason);
  assert.doesNotMatch(await document(fresh.page, stagePath), new RegExp('/dashboard/class/' + classroom.classId));
  await fresh.page.context().close();
  proof.stages = { restoredRecords: 3, draftRevision: 2, originalReceiptVerified: true, currentClass: 'Class 9', classAccessRevoked: true };
  note('Teacher, class and enrollment checks rejected a mismatched promotion. Revocation during confirmation kept the device copy. The remaining draft and two eligible transitions reopened in the first Profile document. A later revocation removed the class link and preserved the earlier result and current Class 9 profile.');
}

try {
  Object.assign(process.env, {
    DATA_CLASSROOM_ENABLED: 'true', DATA_LOCAL_MIGRATION_ENABLED: 'true', DATA_PLAN_DEFERRALS_ENABLED: 'true',
    DATA_WORKSPACE_SETTINGS_ENABLED: 'true',
  });
  realm = await startCurriculumRealm({ root, workDir, databaseUrl, config: { base, apiPort,
    authHost: '127.0.0.1:' + authPort, firestoreHost: '127.0.0.1:' + firestorePort, hubPort,
    isolatedFrontendBuild: true, productionDocumentsCommit: commit } });
  const { f } = realm;
  const schema = '"' + f.schema + '"', role = '"' + f.runtimeRole + '"';
  await f.admin.$executeRawUnsafe('REVOKE ALL ON ' + schema + '.plan_deferrals FROM ' + role);
  const grants = await readFile(join(root, 'infrastructure/gcp/plan-deferrals/grants.sql'), 'utf8');
  for (const sql of grants.replace(/^--.*$/gm, '').split(';').filter(line => line.trim())) {
    await f.admin.$executeRawUnsafe(sql.replaceAll('product.', schema + '.').replaceAll('WORKSPACE_ROLE', role));
  }
  const { verifyPlanDeferralAccess } = backend.req('./dist/src/continuity/plan-deferrals.service.js');
  await f.runtime.$transaction(verifyPlanDeferralAccess);
  await f.admin.$executeRawUnsafe('GRANT UPDATE (day) ON ' + schema + '.plan_deferrals TO ' + role);
  await assert.rejects(f.runtime.$transaction(verifyPlanDeferralAccess), /Daily plan deferrals are unavailable/);
  await f.admin.$executeRawUnsafe('REVOKE UPDATE (day) ON ' + schema + '.plan_deferrals FROM ' + role);

  await f.admin.$executeRawUnsafe('REVOKE ALL ON ' + ['stage_profile_drafts', 'stage_transitions', 'stage_transition_confirmations']
    .map(table => schema + '.' + table).join(',') + ' FROM ' + role);
  const stageGrants = await readFile(join(root, 'infrastructure/gcp/local-migration/stage-grants.sql'), 'utf8');
  for (const sql of stageGrants.replace(/^--.*$/gm, '').split(';').filter(line => line.trim())) {
    await f.admin.$executeRawUnsafe(sql.replaceAll('product.', schema + '.').replaceAll('WORKSPACE_ROLE', role));
  }
  const { checkStageTransferAccess } = backend.req('./dist/src/platform/production-readiness.js');
  await f.runtime.$transaction(checkStageTransferAccess);
  await f.admin.$executeRawUnsafe('GRANT UPDATE (original) ON ' + schema + '.stage_profile_drafts TO ' + role);
  await assert.rejects(f.runtime.$transaction(checkStageTransferAccess), /Learning-stage transfer is unavailable/);
  await f.admin.$executeRawUnsafe('REVOKE UPDATE (original) ON ' + schema + '.stage_profile_drafts FROM ' + role);
  await f.admin.$executeRawUnsafe('GRANT UPDATE (original) ON ' + schema + '.stage_transitions TO ' + role);
  await assert.rejects(f.runtime.$transaction(checkStageTransferAccess), /Learning-stage transfer is unavailable/);
  await f.admin.$executeRawUnsafe('REVOKE UPDATE (original) ON ' + schema + '.stage_transitions FROM ' + role);

  browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--no-proxy-server'] });
  const teacher = await account('teacher');
  const student = await account('student');
  const stranger = await account('student');
  const first = student.page;
  const classRoom = await classCommand(teacher, '/classes', { name: 'Daily plan classroom', subject: 'Science' });
  const { classroom } = await request(teacher, workspacePath(teacher) + '/classes/' + classRoom.id);
  await classCommand(student, '/classes/join', { code: classroom.joinCode });
  async function publish(title) {
    const assignment = await classCommand(teacher, '/classes/' + classRoom.id + '/assignments',
      { title, instructions: 'Write a short observation.', maxPoints: 10, dueDate: day(0) });
    await classCommand(teacher, '/assignments/' + assignment.id + '/publish', { expectedRevision: assignment.revision });
    return assignment;
  }
  const expired = await publish('Review an earlier measurement');
  const existing = await publish('Read the legacy measurement');
  const live = await publish('Explain the next measurement');
  const homeApi = workspacePath(student) + '/continuity/next';
  const deferralsApi = workspacePath(student) + '/continuity/deferrals';
  const original = await request(student, homeApi);
  assert.equal(original.next.title, 'Explain the next measurement');
  assert.equal(original.next.reminder.stepKey, key(live));
  assert.equal(original.next.reminder.day, day(0));
  await first.goto(base + home);
  await heading(first, 'Explain the next measurement').waitFor();

  let attempt;
  await first.route('**/continuity/deferrals', async route => {
    const written = await route.fetch();
    attempt = { body: route.request().postDataJSON(), status: written.status(), receipt: await written.json(),
      requestId: written.headers()['x-request-id'] };
    await route.abort('failed');
  });
  await button(first, 'Remove from today’s plan').click();
  await error(first).waitFor();
  assert.equal(attempt.status, 201);
  assert.equal(attempt.receipt.replayed, false);
  await first.unroute('**/continuity/deferrals');
  const second = await signIn(student, { viewport });
  const initial = await document(second.page, home);
  assert.doesNotMatch(initial, /Explain the next measurement/);
  assert.match(initial, /Read the legacy measurement/);
  const response = first.waitForResponse(item => new URL(item.url()).pathname === deferralsApi && item.request().method() === 'POST');
  await error(first).getByRole('button', { name: 'Try again', exact: true }).click();
  const replay = await response;
  assert.equal(replay.status(), 201);
  assert.deepEqual(replay.request().postDataJSON(), attempt.body);
  assert.equal((await replay.json()).replayed, true);
  await first.getByRole('status').filter({ hasText: 'Removed from today’s plan' }).waitFor();
  await request(student, deferralsApi, { ...attempt.body, stepKey: key(existing) }, 409);
  await request(student, deferralsApi, { ...attempt.body, commandId: randomUUID(), stepKey: key(expired), day: day(-1) }, 409);
  await request(stranger, deferralsApi, { ...attempt.body, commandId: randomUUID() }, 404);
  await request(student, workspacePath(student) + '/assignments/' + live.id);
  assert.equal(await f.db.planDeferral.count({ where: { uid: student.uid } }), 1);
  proof.defer = { appliedRequest: attempt.requestId, replayRequest: replay.headers()['x-request-id'], day: attempt.body.day };
  note('A fresh sign-in rendered the updated plan after a dropped response. Retrying used the same command. The assignment remained available in Classroom.');

  const source = student.uid + ':student';
  const copies = [
    { workspaceId: source, stepId: key(existing), day: day(0) },
    { workspaceId: source, stepId: key(expired), day: day(-1) },
    { workspaceId: stranger.uid + ':student', stepId: key(expired), day: day(0) },
    { workspaceId: source, stepId: 'unrecognized:' + expired.id, day: day(0) },
  ];
  const sourceBytes = JSON.stringify({ version: 1, deferred: copies });
  await first.goto(base + settings);
  await first.evaluate(({ workspace, uid, key, bytes }) => {
    localStorage.setItem('visionary_workspace_v2', JSON.stringify({ version: 2, people: [{ id: uid, roles: ['student'] }],
      workspaces: [{ id: workspace, personId: uid, role: 'student' }], data: { [workspace]: {} }, relationships: [] }));
    localStorage.setItem(key, bytes);
  }, { workspace: source, uid: student.uid, key: storageKey, bytes: sourceBytes });
  await button(first, 'Review device records').click();
  await first.getByText('Reviewed plan deferrals: 2', { exact: true }).waitFor();
  assert.equal(await f.db.planDeferral.count({ where: { uid: student.uid } }), 1);
  await first.route('**/api/account/migration/local/status?*', route =>
    new URL(route.request().url()).searchParams.has('sourceDigest') ? route.abort('failed') : route.continue());
  await button(first, 'Move reviewed records').click();
  await first.getByText('The transfer was interrupted. Retry to continue. Your device copy is still here.', { exact: true }).waitFor();
  assert.equal(await first.evaluate(key => localStorage.getItem(key), storageKey), sourceBytes);
  await first.unroute('**/api/account/migration/local/status?*');
  const retry = first.waitForResponse(item => item.url().endsWith('/batches') && item.ok());
  await button(first, 'Try again').click();
  const replayed = await retry;
  assert.equal((await replayed.json()).replayed, true);
  await first.getByText('Saved plan deferrals to your account.', { exact: true }).waitFor();
  assert.deepEqual(await first.evaluate(key => JSON.parse(localStorage.getItem(key)).deferred, storageKey), copies.slice(2));
  const migrated = await document(second.page, home);
  assert.doesNotMatch(migrated, /Explain the next measurement|Read the legacy measurement/);
  assert.match(migrated, /Review an earlier measurement/);
  assert.equal(await f.db.planDeferral.count({ where: { uid: student.uid } }), 3);
  assert.equal(await f.db.planDeferral.count({ where: { uid: stranger.uid } }), 0);
  const transferStatus = await request(student, transfer + '/status?workspaceId=' + student.workspaceId);
  assert.equal(transferStatus.transfer.counts.planDeferrals, 2);
  proof.transfer = { replayRequest: replayed.headers()['x-request-id'], count: 2, today: day(0), previousDay: day(-1) };
  await second.page.goto(base + home, { waitUntil: 'networkidle' });
  await heading(second.page, 'Review an earlier measurement').waitFor();
  await second.page.screenshot({ path: join(workDir, 'student-plan-phone.png') });
  const opened = await classCommand(student, '/assignments/' + live.id + '/submissions', {});
  await classCommand(student, '/submissions/' + opened.id + '/draft', {
    expectedRevision: 1, answer: 'I measured the length twice.', step: 'respond',
  });
  const resumed = await request(student, homeApi);
  assert.equal(resumed.next.kind, 'CLASSWORK');
  assert.equal(resumed.next.submissionId, opened.id);
  assert.equal(resumed.next.reminder, undefined);
  await first.waitForLoadState('networkidle');
  note('Settings reviewed two owned records. Readback failure kept the original bytes. Replay moved two exact records and left the foreign and unmatched copies. A previous day’s deferral left today’s reminder visible.');
  await verifyStageTransfer(student, stranger, teacher, classroom);
  proof.passed = true;
} catch (failure) {
  console.error(failure);
  process.exitCode = 1;
} finally {
  try {
    await browser?.close();
    await realm?.close();
  } catch (failure) {
    console.error(failure);
    proof.passed = false;
    process.exitCode = 1;
  }
  await writeFile(join(workDir, 'proof.json'), JSON.stringify(proof, null, 2) + '\n');
  console.log('Evidence ' + join(workDir, 'proof.json'));
}
