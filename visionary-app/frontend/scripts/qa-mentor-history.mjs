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
const workDir = await mkdtemp(join(tmpdir(), 'visionary-mentor-history-'));
const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
const proof = { commit, environment: 'Compiled SSR, disposable PostgreSQL and Firebase emulators', passed: false, steps: [] };
const note = text => { proof.steps.push(text); console.log(text); };
const listeners = await Promise.all(Array.from({ length: 5 }, async () => {
  const listener = createServer();
  await new Promise((resolve, reject) => listener.once('error', reject).listen(0, '127.0.0.1', resolve));
  return listener;
}));
const [webPort, apiPort, authPort, firestorePort, hubPort] = listeners.map(listener => listener.address().port);
await Promise.all(listeners.map(listener => new Promise(resolve => listener.close(resolve))));
const base = 'http://127.0.0.1:' + webPort;
const password = 'History-' + randomBytes(16).toString('hex');
const pagePath = '/dashboard/personalization?view=earlier-mentor';
const transfer = '/api/account/migration/local';
const historyEndpoint = transfer + '/mentor-history';
const storageKey = 'visionary_mentor_v1';
let realm, browser;

async function request({ page, uid }, path, input, expected = 200) {
  const headers = { Accept: 'application/json', 'X-Visionary-Account': uid };
  const response = input === undefined ? await page.request.get(base + path, { headers }) : await page.request.post(base + path, {
    headers: { ...headers, Origin: base, 'X-CSRF-Token': (await (await page.request.get(base + '/api/auth/csrf')).json()).token }, data: input,
  });
  const payload = await response.json();
  assert.equal(response.status(), expected, path + ' ' + (payload.message ?? ''));
  return payload;
}

async function signIn(actor, options) {
  const page = await (await browser.newContext(options)).newPage();
  await loginViaUi(page, base, { email: actor.email, password });
  return { ...actor, page };
}

async function account(role) {
  const uid = randomUUID(), email = uid + '@example.test';
  await realm.admin.createUser({ uid, email, password, emailVerified: true });
  const actor = await signIn({ uid, email });
  await request(actor, '/api/auth/onboarding', { full_name: 'Earlier history ' + role, identity: role,
    age_band: 'adult', preferred_language: 'en', medium: 'English',
    ...(role === 'student' ? { education_stage: 'school', board: 'CBSE', grade_level: 'Class 9' }
      : { teacher_category: 'school', board: 'CBSE', teacher_role: 'subject_teacher' }) }, 201);
  await request(actor, '/api/auth/onboarding/introduction', {}, 201);
  await request(actor, '/api/account/workspace/provision', { commandId: randomUUID(), payload: { source: 'manual' } }, 201);
  await actor.page.goto(base + '/dashboard/home');
  await actor.page.locator('.workspace-shell').waitFor();
  const identity = await liveIdentity(actor.page);
  assert.equal(identity.personId, uid);
  assert.ok(identity.workspaceId);
  return { ...actor, workspaceId: identity.workspaceId, role };
}

function opaque(value) {
  let a = 2166136261, b = 3339675911;
  for (const char of value) {
    a = Math.imul(a ^ char.codePointAt(0), 16777619);
    b = Math.imul(b ^ char.codePointAt(0), 2246822519);
  }
  return 'ref-' + (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');
}

const button = (page, name) => page.getByRole('button', { name, exact: true });
const history = (actor, workspaceId = actor.workspaceId, expected = 200) => request(actor,
  historyEndpoint + '?' + new URLSearchParams({ workspaceId }), undefined, expected);
const change = (actor, action, expectedRevision, commandId = randomUUID(), workspaceId = actor.workspaceId, expected = 200) => request(actor,
  historyEndpoint + '/settings', { version: 1, workspaceId, commandId, expectedRevision, action }, expected);
const review = page => button(page, 'Review device records').click();
const originalCopy = page => page.evaluate(key => localStorage.getItem(key), storageKey);
const classroomPath = actor => '/api/workspaces/' + actor.workspaceId + '/classes';
async function classroom(teacher, name) {
  const { id } = await request(teacher, classroomPath(teacher), { version: 1, commandId: randomUUID(), name, subject: 'Science' });
  return (await request(teacher, classroomPath(teacher) + '/' + id)).classroom;
}
async function revoke(teacher, { classId }) {
  const base = classroomPath(teacher) + '/' + classId + '/roster';
  const { items } = await request(teacher, base);
  assert.equal(items.length, 1);
  return request(teacher, base + '/' + items[0].enrollmentId + '/revoke', { version: 1, commandId: randomUUID() });
}

try {
  Object.assign(process.env, { DATA_LOCAL_MIGRATION_ENABLED: 'true', DATA_WORKSPACE_SETTINGS_ENABLED: 'true', DATA_CLASSROOM_ENABLED: 'true' });
  realm = await startCurriculumRealm({ root, workDir, databaseUrl, config: { base, apiPort,
    authHost: '127.0.0.1:' + authPort, firestoreHost: '127.0.0.1:' + firestorePort, hubPort,
    isolatedFrontendBuild: true, productionDocumentsCommit: commit } });
  const { f } = realm;
  assert.match(f.schema, /^data02_[a-f0-9]{32}$/);
  const schema = '"' + f.schema + '"', role = '"' + f.runtimeRole + '"';
  await f.admin.$executeRawUnsafe('REVOKE ALL ON ' + ['mentor_history_settings','earlier_mentor_records']
    .map(table => schema + '.' + table).join(',') + ' FROM ' + role);
  const grants = await readFile(join(root, 'infrastructure/gcp/local-migration/mentor-history-grants.sql'), 'utf8');
  for (const sql of grants.replace(/^--.*$/gm, '').split(';').filter(statement => statement.trim())) {
    await f.admin.$executeRawUnsafe(sql.replaceAll('product.', schema + '.').replaceAll('WORKSPACE_ROLE', role));
  }
  const { checkMentorHistoryAccess } = backend.req('./dist/src/platform/production-readiness.js');
  await f.runtime.$transaction(checkMentorHistoryAccess);
  await assert.rejects(f.runtime.$executeRaw`DELETE FROM earlier_mentor_records`, /permission denied/i);
  await f.admin.$executeRawUnsafe('GRANT UPDATE (record) ON ' + schema + '.earlier_mentor_records TO ' + role);
  await assert.rejects(f.runtime.$transaction(checkMentorHistoryAccess), /Earlier Guide history is unavailable/);
  await f.admin.$executeRawUnsafe('REVOKE UPDATE (record) ON ' + schema + '.earlier_mentor_records FROM ' + role);
  note('The runtime can clear the memory content field. Edits to evidence and activity content and broad deletes are denied.');

  browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--no-proxy-server'] });
  const learner = await account('student');
  const teacher = await account('teacher');
  const matched = await classroom(teacher, 'Restored Science Class');
  const revokedDuringTransfer = await classroom(teacher, 'Previous Science Class');
  const unjoined = await classroom(teacher, 'Private Unjoined Class');
  for (const joined of [matched, revokedDuringTransfer]) {
    await request(learner, classroomPath(learner) + '/join',
      { version: 1, commandId: randomUUID(), code: joined.joinCode });
  }
  const roomPreview = transfer + '/mentor-classroom-preview?' + new URLSearchParams({ workspaceId: learner.workspaceId,
    classrooms: [matched.classId, unjoined.classId].join(',') });
  assert.deepEqual((await request(learner, roomPreview)).classrooms, [{ id: matched.classId, name: matched.name }]);
  await request(teacher, roomPreview, undefined, 404);
  const page = learner.page;
  const sourceId = learner.uid + ':student';
  const otherSource = teacher.uid + ':teacher';
  const at = new Date(Date.now() - 86400_000).toISOString();
  const evidence = { id: 'earlier-shadow-result', conceptId: 'light-and-shadows', sessionId: 'earlier-student-session',
    kind: 'practice', correct: 2, total: 3, verified: true, at, language: 'en', board: 'CBSE', classLevel: 'Class 9' };
  const linked = { ...evidence, id: 'earlier-class-result', conceptId: 'reflection-of-light', classId: matched.classId };
  const losingAccess = { ...evidence, id: 'earlier-revoked-result', conceptId: 'refraction-of-light', classId: revokedDuringTransfer.classId };
  const unmatched = { ...evidence, id: 'needs-class-mapping', classId: unjoined.classId };
  const eventId = opaque('outcome:' + evidence.id);
  const event = { id: eventId, user_id: opaque(learner.uid), workspace_id: opaque(sourceId), role: 'student',
    session_id: opaque(evidence.sessionId), concept_id: opaque(evidence.conceptId), app: 'PRACTICE', action: 'answer',
    input_type: 'selection', language: 'en', pedagogy_used: 'practice', verification_result: 'incorrect', timestamp: at, latency: 14 };
  const memory = { id: eventId, at, app: 'PRACTICE', action: 'answer', conceptId: evidence.conceptId };
  const ownSpace = { owner: learner.uid, role: 'student', evidence: [evidence, linked, losingAccess, unmatched],
    events: [event], memory: [memory], memoryEpoch: 0 };
  const otherSpace = { owner: teacher.uid, role: 'teacher', evidence: [{ ...evidence, id: 'other-teacher-record' }], events: [], memory: [], memoryEpoch: 0 };
  const database = { version: 2, people: [{ id: learner.uid, roles: ['student'] }, { id: teacher.uid, roles: ['teacher'] }],
    workspaces: [{ id: sourceId, personId: learner.uid, role: 'student' }, { id: otherSource, personId: teacher.uid, role: 'teacher' }],
    data: {}, relationships: [] };
  const original = JSON.stringify({ version: 1, spaces: { [sourceId]: ownSpace, [otherSource]: otherSpace } });
  await page.goto(base + '/dashboard/settings');
  await page.evaluate(({ database, storageKey, original }) => {
    localStorage.setItem('visionary_workspace_v2', JSON.stringify(database));
    localStorage.setItem(storageKey, original);
  }, { database, storageKey, original });
  await review(page);
  await page.getByText('Allow restoration to include the earlier Guide records from this device.', { exact: true }).waitFor();
  assert.deepEqual((await history(learner)).records, []);
  await history(teacher, learner.workspaceId, 404);
  await change(teacher, 'allow-restore', 0, randomUUID(), learner.workspaceId, 404);
  assert.equal(await originalCopy(page), original);

  await page.goto(base + pagePath);
  await button(page, 'Allow earlier Guide history').click();
  await page.getByText('Saved to your account', { exact: true }).waitFor();
  assert.equal((await history(learner)).settings.restoreEnabled, true);
  await page.goto(base + '/dashboard/settings');
  await review(page);
  await page.getByText('Reviewed earlier Guide records: 5', { exact: true }).waitFor();
  await page.getByText('Earlier classroom evidence · ' + matched.name + ', ' + revokedDuringTransfer.name, { exact: true }).waitFor();
  assert.equal(await page.getByText(unjoined.name, { exact: false }).count(), 0);
  await page.route('**/api/account/migration/local/status?*', route =>
    new URL(route.request().url()).searchParams.has('sourceDigest') ? route.abort('failed') : route.continue());
  await button(page, 'Move reviewed records').click();
  await page.getByText('The transfer was interrupted. Retry to continue. Your device copy is still here.', { exact: true }).waitFor();
  assert.equal(await originalCopy(page), original);
  assert.deepEqual((await history(learner)).records, []);
  await page.unroute('**/api/account/migration/local/status?*');

  const returned = await signIn(learner, { viewport: { width: 390, height: 844 } });
  const stopped = await change(returned, 'stop-restore', 1);
  assert.equal(stopped.settings.restoreEnabled, false);
  await button(page, 'Try again').click();
  await page.getByText('The server found a different transfer for this draft. Your device copy is still here.', { exact: true }).waitFor();
  assert.equal(await originalCopy(page), original);
  const renewedId = randomUUID();
  const renewed = await change(returned, 'allow-restore', stopped.settings.revision, renewedId);
  assert.equal(renewed.settings.restoreEnabled, true);
  assert.equal((await change(returned, 'allow-restore', stopped.settings.revision, renewedId)).replayed, true);
  await review(page);
  const commitRoute = '**/api/account/migration/local/*/commit';
  await page.route(commitRoute, async route => {
    await revoke(teacher, revokedDuringTransfer);
    await route.continue();
  });
  const replay = page.waitForResponse(response => response.url().endsWith('/batches') && response.ok());
  await button(page, 'Move reviewed records').click();
  assert.equal((await (await replay).json()).replayed, true);
  await page.getByText('The server found a different transfer for this draft. Your device copy is still here.', { exact: true }).waitFor();
  await page.unroute(commitRoute);
  assert.deepEqual((await history(learner)).records, []);
  assert.equal(await originalCopy(page), original);
  await review(page);
  await page.getByText('Reviewed earlier Guide records: 4', { exact: true }).waitFor();
  await button(page, 'Move reviewed records').click();
  await page.getByText('Saved 4 earlier Guide records to your account.', { exact: true }).waitFor();
  const remaining = JSON.parse(await originalCopy(page));
  assert.deepEqual(remaining.spaces[sourceId], { ...ownSpace, evidence: [losingAccess, unmatched], events: [], memory: [] });
  assert.deepEqual(remaining.spaces[otherSource], otherSpace);
  const stored = await history(returned);
  assert.deepEqual(stored.records.map(row => row.detail.kind).sort(), ['event', 'evidence', 'evidence', 'memory']);
  const earlierEvidence = stored.records.find(row => row.detail.id === 'evidence:' + evidence.id);
  const classEvidence = stored.records.find(row => row.detail.id === 'evidence:' + linked.id);
  assert.equal(classEvidence.detail.classId, matched.classId);
  assert.deepEqual(classEvidence.classroom, { id: matched.classId, name: matched.name });
  assert.equal(earlierEvidence.detail.conceptId, evidence.conceptId);
  await assert.rejects(f.runtime.$executeRaw`UPDATE earlier_mentor_records SET memory_record='{}'::jsonb
    WHERE id=${earlierEvidence.id}::uuid`, /constraint.*earlier_mentor_record_kind/i);
  note('Interrupted readback, stopping restoration, and a Classroom revocation after staging each kept the original bytes. The reviewed retry confirmed one copy of the still eligible records.');

  const document = await returned.page.request.get('http://127.0.0.1:' + apiPort + pagePath);
  assert.equal(document.status(), 200);
  assert.equal(document.headers()['x-visionary-revision'], commit);
  assert.match(document.headers()['cache-control'], /no-store/);
  const markup = (await document.text()).replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
  assert.match(markup, /Earlier learning evidence[\s\S]*light-and-shadows/);
  assert.match(markup, /2 of 3 recorded on the earlier device/);
  assert.match(markup, new RegExp('/dashboard/class/' + matched.classId + '[^>]*>Restored Science Class'));
  assert.doesNotMatch(markup, /other-teacher-record|needs-class-mapping|Private Unjoined Class|Previous Science Class/);
  await revoke(teacher, matched);
  const reopened = await history(returned);
  assert.equal(reopened.records.find(row => row.id === classEvidence.id).classroom, null);
  await request(returned, classroomPath(learner) + '/' + matched.classId, undefined, 404);
  await returned.page.goto(base + pagePath + '&kind=evidence');
  await returned.page.getByText('This classroom is no longer available here.', { exact: true }).waitFor();
  assert.equal(await returned.page.getByRole('link', { name: matched.name, exact: true }).count(), 0);
  assert.equal(await returned.page.getByText('Earlier learning evidence · reflection-of-light', { exact: false }).count(), 1);
  await returned.page.screenshot({ path: join(workDir, 'earlier-classroom-evidence-phone.png') });
  await returned.page.goto(base + pagePath + '&kind=memory');
  await returned.page.getByText('Earlier Guide memory', { exact: false }).last().waitFor();
  await returned.page.screenshot({ path: join(workDir, 'earlier-guide-privacy-phone.png') });
  await button(returned.page, 'Clear saved Guide memory').click();
  await button(returned.page, 'Confirm clearing Guide memory').click();
  await returned.page.getByText('Guide memory cleared.', { exact: true }).waitFor();
  assert.deepEqual((await history(learner)).records.map(row => row.detail.kind).sort(), ['event', 'evidence', 'evidence']);
  assert.equal(await f.db.$queryRaw`SELECT EXISTS(SELECT 1 FROM earlier_mentor_records WHERE memory_record IS NOT NULL) AS present`
    .then(rows => rows[0].present), false);
  const withRetiredMemory = JSON.stringify({ ...remaining, spaces: { ...remaining.spaces, [sourceId]: { ...remaining.spaces[sourceId], memory: [memory] } } });
  await page.evaluate(({ storageKey, withRetiredMemory }) => localStorage.setItem(storageKey, withRetiredMemory), { storageKey, withRetiredMemory });
  await page.reload();
  await review(page);
  await page.getByText('Some earlier Guide records need a separate review and stay on this device.', { exact: true }).waitFor();
  assert.equal(await button(page, 'Move reviewed records').count(), 0);
  note('The returning learner saw the verified classroom link in the first document. Revocation closed the link and preserved the learner’s private result. Clearing memory preserved earlier evidence and activity.');
  proof.passed = true;
} finally {
  await writeFile(join(workDir, 'receipt.json'), JSON.stringify(proof, null, 2) + '\n');
  console.log('Evidence ' + workDir);
  await browser?.close();
  await realm?.close();
}

