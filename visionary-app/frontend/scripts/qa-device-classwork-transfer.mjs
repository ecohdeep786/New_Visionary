import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import fixture from '../../backend/tests/contracts/data-02/postgres-fixture.cjs';
import { startCurriculumRealm } from './curriculum-realm.mjs';
import { liveIdentity, loginViaUi } from './qa-session.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const databaseUrl = process.env.DATA_TEST_DATABASE_URL;
assert.ok(databaseUrl, 'Use a disposable PostgreSQL database.');
const evidence = await mkdtemp(join(tmpdir(), 'visionary-classwork-transfer-'));
const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
const proof = { commit, environment: 'Compiled SSR, disposable PostgreSQL and Firebase emulators', assertions: [], passed: false };
const note = message => { proof.assertions.push(message); console.log(message); };
const listeners = [];
for (let index = 0; index < 5; index++) {
  const listener = createServer();
  await new Promise((resolve, reject) => listener.once('error', reject).listen(0, '127.0.0.1', resolve));
  listeners.push(listener);
}
const [port, apiPort, authPort, firestorePort, hubPort] = listeners.map(listener => listener.address().port);
await Promise.all(listeners.map(listener => new Promise(resolve => listener.close(resolve))));

const base = 'http://127.0.0.1:' + port;
const transfer = '/api/account/migration/local';
const settings = base + '/dashboard/settings';
const evidenceFile = join(evidence, 'proof.json');
const password = 'Classroom-' + randomBytes(18).toString('hex');
const markup = html => html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
const button = (page, name) => page.getByRole('button', { name, exact: true });
const text = (page, name) => page.getByText(name, { exact: true });
let realm, browser;

async function request(page, path, uid, body) {
  const headers = { Accept: 'application/json', 'X-Visionary-Account': uid };
  if (body === undefined) return page.request.get(base + path, { headers });
  const csrf = await page.request.get(base + '/api/auth/csrf');
  return page.request.post(base + path, {
    headers: { ...headers, 'X-CSRF-Token': (await csrf.json()).token, Origin: base }, data: body,
  });
}

async function expectStatus(response, status = 200) {
  const result = await response.json();
  assert.equal(response.status(), status, result.message ?? response.url());
  return result;
}

async function newDevice(email, role, viewport = { width: 1440, height: 950 }) {
  const context = await browser.newContext({ viewport, reducedMotion: 'reduce' });
  const page = await context.newPage();
  await loginViaUi(page, base, { email, password });
  const profile = await (await page.request.get(base + '/api/auth/me?passive=1')).json();
  if (!profile.onboarding_complete) {
    const onboarding = role === 'teacher'
      ? { full_name: 'Classroom teacher', age_band: 'adult', identity: role, teacher_category: 'school',
        board: 'CBSE', medium: 'English', teacher_role: 'subject_teacher', preferred_language: 'en' }
      : { full_name: 'Classroom learner', age_band: 'adult', identity: role, education_stage: 'higher_ed', subjects: ['Mathematics'],
        institution_type: 'college', degree_program: 'B.Sc', department: 'Science', semester: 'Semester 1',
        career_goal: 'research', preferred_language: 'en' };
    await expectStatus(await request(page, '/api/auth/onboarding', profile.id, onboarding), 201);
    await expectStatus(await request(page, '/api/auth/onboarding/introduction', profile.id, {}), 201);
    await expectStatus(await request(page, '/api/account/workspace/provision', profile.id,
      { commandId: randomUUID(), payload: { source: 'manual' } }), 201);
  }
  await page.goto(base + '/dashboard/home', { waitUntil: 'domcontentloaded' });
  await page.locator('.workspace-shell').waitFor();
  const identity = await liveIdentity(page);
  assert.ok(identity?.personId && identity.workspaceId, 'The disposable account needs a personal workspace.');
  assert.equal(identity.role, role);
  const actor = { page, uid: identity.personId, workspaceId: identity.workspaceId };
  await expectStatus(await read(actor, '/classes'));
  return actor;
}

const pathFor = (actor, path) => '/api/workspaces/' + actor.workspaceId + path;
const read = (actor, path) => request(actor.page, pathFor(actor, path), actor.uid);
const write = async (actor, path, input) => expectStatus(await request(actor.page, pathFor(actor, path), actor.uid,
  { version: 1, commandId: randomUUID(), ...input }));

async function narrowAccess(f) {
  const { verifyClassroomAccess } = fixture.req('./dist/src/classroom/classroom-database.js');
  const { checkLocalMigrationAccess } = fixture.req('./dist/src/platform/production-readiness.js');
  assert.match(f.schema, /^data02_[a-f0-9]{32}$/);
  assert.match(f.runtimeRole, /^data02r_[a-f0-9]{32}$/);
  const prefix = '"' + f.schema + '".';
  const role = '"' + f.runtimeRole + '"';
  const grants = await Promise.all(['classroom/grants.sql', 'local-migration/grants.sql']
    .map(file => readFile(join(root, 'infrastructure/gcp', file), 'utf8')));
  const relations = [...new Set(grants.flatMap(sql => [...sql.matchAll(/product\.([a-z_]+)/g)].map(match => match[1])))];
  const shared = new Set(['persons', 'workspaces', 'workspace_memberships', 'deletion_tombstones', 'audit_events']);
  const scoped = relations.filter(name => !shared.has(name));
  await f.admin.$executeRawUnsafe('REVOKE ALL ON ' + scoped.map(name => prefix + name).join(', ') + ' FROM ' + role);
  await f.admin.$executeRawUnsafe('REVOKE INSERT ON ' + prefix + 'audit_events FROM ' + role);
  for (const sql of grants) {
    for (const statement of sql.replace(/^--.*$/gm, '').split(';').filter(part => part.trim())) {
      await f.admin.$executeRawUnsafe(statement.replaceAll('product.', prefix).replaceAll('WORKSPACE_ROLE', role));
    }
  }
  await f.runtime.$transaction(verifyClassroomAccess);
  await f.runtime.$transaction(tx => checkLocalMigrationAccess(tx, false, false, true));
  return { classwork: prefix + 'classwork_drafts', role };
}

try {
  Object.assign(process.env, { DATA_LOCAL_MIGRATION_ENABLED: 'true', DATA_CLASSROOM_ENABLED: 'true' });
  realm = await startCurriculumRealm({ root, workDir: evidence, databaseUrl, note,
    config: { base, apiPort, authHost: '127.0.0.1:' + authPort, firestoreHost: '127.0.0.1:' + firestorePort, hubPort,
      isolatedFrontendBuild: true, productionDocumentsCommit: commit } });
  const { classwork, role } = await narrowAccess(realm.f);
  const [teacherEmail, learnerEmail, otherEmail] = Array.from({ length: 3 }, () => randomUUID() + '@example.test');
  for (const email of [teacherEmail, learnerEmail, otherEmail]) await realm.admin.createUser({ email, password, emailVerified: true });
  browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--no-proxy-server'] });
  const teacher = await newDevice(teacherEmail, 'teacher');
  const learner = await newDevice(learnerEmail, 'student');
  const other = await newDevice(otherEmail, 'student');
  const { page, uid, workspaceId } = learner;
  const home = await write(teacher, '/classes', { name: 'Mathematics workshop', subject: 'Mathematics' });
  const classRoute = '/classes/' + home.id;
  const { classroom } = await expectStatus(await read(teacher, classRoute));
  await write(learner, '/classes/join', { code: classroom.joinCode });

  async function assignment(title, publish = true) {
    const task = await write(teacher, classRoute + '/assignments',
      { title, instructions: 'Explain how you know the fractions are equal.', maxPoints: 10 });
    if (publish) await write(teacher, '/assignments/' + task.id + '/publish', { expectedRevision: task.revision });
    return task.id;
  }
  const freshId = await assignment('Explain equivalent fractions');
  const emptyId = await assignment('Compare fraction models');
  const conflictId = await assignment('Draw a fraction number line');
  const unpublishedId = await assignment('Unpublished teacher draft', false);
  const start = id => write(learner, '/assignments/' + id + '/submissions', {});
  const openEmpty = await start(emptyId);
  const openConflict = await start(conflictId);
  const cloudAnswer = 'A newer response saved from another browser.';
  await write(learner, '/submissions/' + openConflict.id + '/draft',
    { answer: cloudAnswer, step: 'respond', expectedRevision: 1 });

  const fresh = { text: 'Two quarters cover the same length as one half.\nThe whole stays the same.', playerStage: 'review' };
  const restored = { text: 'The two strips have the same shaded area.', playerStage: 'respond' };
  const retained = {
    [conflictId]: { text: 'An earlier response from this browser.', playerStage: 'respond' },
    [unpublishedId]: { text: 'A response with no published edition.', playerStage: 'review' },
    [randomUUID()]: { text: 'An unmatched draft.', answers: { checkpoint: 'Keep the original question reference.' } },
  };
  const deviceDrafts = { [freshId]: fresh, [emptyId]: restored, ...retained };
  const key = 'visionary_classwork_drafts_v1:' + uid;
  const otherKey = 'visionary_classwork_drafts_v1:' + other.uid;
  const neighbor = JSON.stringify({ [freshId]: { text: 'Another account response.' } });
  await page.evaluate(({ key, otherKey, neighbor, uid, otherUid, deviceDrafts }) => {
    const people = [uid, otherUid].map(id => ({ id, roles: ['student'] }));
    const workspaces = [uid, otherUid].map(personId => ({ id: personId + ':student', personId, role: 'student' }));
    localStorage.setItem('visionary_workspace_v2', JSON.stringify({ version: 2, people, workspaces, relationships: [], data: {} }));
    localStorage.setItem(key, JSON.stringify(deviceDrafts));
    localStorage.setItem(otherKey, neighbor);
  }, { key, otherKey, neighbor, uid, otherUid: other.uid, deviceDrafts });

  const preview = id => transfer + '/classroom-preview?' + new URLSearchParams({ workspaceId: id, assignments: freshId });
  assert.deepEqual((await expectStatus(await request(other.page, preview(other.workspaceId), other.uid))).matches, []);
  await expectStatus(await request(other.page, preview(workspaceId), other.uid), 404);
  await expectStatus(await request(teacher.page, preview(teacher.workspaceId), teacher.uid), 404);
  const requests = [];
  page.on('request', req => {
    if (req.url().includes(transfer)) requests.push({ url: req.url(), method: req.method(), body: req.postData() });
  });
  async function review() {
    await button(page, 'Review device records').click();
    const drafts = page.getByRole('list', { name: 'Classwork drafts' });
    await text(drafts, 'Explain equivalent fractions').waitFor();
    await text(drafts, 'Compare fraction models').waitFor();
    assert.equal(await drafts.getByRole('listitem').count(), 2);
  }
  await page.goto(settings, { waitUntil: 'domcontentloaded' });
  await review();
  await text(page, '3 classwork drafts stay on this device.').waitFor();
  assert.ok(requests.some(event => event.url.includes('/classroom-preview?')));
  assert.ok(requests.every(event => event.method === 'GET' && event.body === null && !event.url.includes('quarters')));
  await page.screenshot({ path: join(evidence, 'review-classwork.png'), animations: 'disabled' });
  note('Review sent assignment references only. It listed the enrolled published assignments and kept conflicting and unmatched responses on the device.');

  const f = realm.f;
  const move = () => button(page, 'Move reviewed records').click();
  const batch = () => page.waitForResponse(res => res.url().includes(transfer) && res.url().endsWith('/batches'));
  const interrupted = () => text(page, 'The transfer was interrupted. Retry to continue. Your device copy is still here.').waitFor();
  await f.admin.$executeRawUnsafe('REVOKE INSERT ON ' + classwork + ' FROM ' + role);
  try {
    const failure = batch();
    await move();
    await expectStatus(await failure, 503);
    await interrupted();
    const [missing] = await f.db.$queryRaw`SELECT count(*)::integer AS count FROM submissions WHERE assignment_id=${freshId}::uuid`;
    assert.equal(missing.count, 0);
    assert.equal(await f.db.localMigrationBatch.count(), 0);
  } finally {
    await f.admin.$executeRawUnsafe('GRANT INSERT ON ' + classwork + ' TO ' + role);
  }

  let initial;
  await page.route('**/api/account/migration/local/*/batches', async route => {
    const response = await route.fetch();
    initial = await response.json();
    await route.abort('failed');
  }, { times: 1 });
  await button(page, 'Try again').click();
  await interrupted();
  assert.ok(initial?.mapping[freshId]);
  assert.equal(await page.evaluate(key => localStorage.getItem(key), key), JSON.stringify(deviceDrafts));
  await page.reload({ waitUntil: 'domcontentloaded' });
  await text(page, 'A transfer was started. Review this device to continue.').waitFor();
  await review();
  const replay = batch();
  await move();
  const receipt = await expectStatus(await replay);
  assert.equal(receipt.replayed, true);
  assert.deepEqual(receipt.mapping, initial.mapping);
  await text(page, 'Moved 2 classwork drafts to your account.').waitFor();
  assert.deepEqual(JSON.parse(await page.evaluate(key => localStorage.getItem(key), key)), retained);
  assert.equal(await page.evaluate(key => localStorage.getItem(key), otherKey), neighbor);
  const ledger = await f.db.localMigrationItem.findMany({ where: { migrationId: initial.migrationId } });
  assert.equal(ledger.length, 2);
  assert.equal(ledger.find(item => item.sourceId === emptyId)?.objectId, openEmpty.id);
  assert.equal(await f.db.auditEvent.count({ where: { resourceId: initial.migrationId, operation: 'device_transfer.batch_applied' } }), 2);
  assert.equal((await expectStatus(await read(learner, '/submissions/' + openConflict.id))).draft.answer, cloudAnswer);
  note('A rejected write rolled back Classroom and the ledger together. A lost acknowledgement replayed the same draft. The transfer reused the empty draft and preserved other saved work.');

  const submission = initial.mapping[freshId];
  const detail = '/submissions/' + submission;
  assert.equal((await read(teacher, detail)).status(), 404);
  assert.equal((await read(other, detail)).status(), 404);
  const deviceB = await newDevice(learnerEmail, 'student', { width: 390, height: 844 });
  const restoredWork = await expectStatus(await read(deviceB, detail));
  assert.equal(restoredWork.draft.answer, fresh.text);
  assert.equal(restoredWork.draft.step, fresh.playerStage);
  assert.deepEqual(restoredWork.submission, { submissionId: submission, state: 'draft', revision: 0 });
  assert.equal(restoredWork.assignment.version, 1);
  const resume = '/dashboard/class/' + home.id + '?' + new URLSearchParams({ assignment: freshId, submission });
  const response = await deviceB.page.goto(base + resume, { waitUntil: 'domcontentloaded' });
  assert.equal(response.status(), 200);
  assert.match(response.headers()['cache-control'], /no-store/);
  assert.ok(markup(await response.text()).includes('Two quarters cover the same length as one half.'));
  const productionDocument = await deviceB.page.request.get('http://127.0.0.1:' + apiPort + resume);
  assert.equal(productionDocument.status(), 200);
  assert.equal(productionDocument.headers()['x-visionary-revision'], commit);
  assert.match(productionDocument.headers()['cache-control'], /no-store/);
  assert.ok(markup(await productionDocument.text()).includes('Two quarters cover the same length as one half.'));
  assert.equal(await deviceB.page.evaluate(key => localStorage.getItem(key), key), null);
  await deviceB.page.screenshot({ path: join(evidence, 'resumed-classwork.png'), animations: 'disabled' });
  const settingsResponse = await deviceB.page.goto(settings, { waitUntil: 'domcontentloaded' });
  assert.ok(markup(await settingsResponse.text()).includes('Moved 2 classwork drafts to your account.'));
  note('A separate browser opened the exact private response and Review step from the server. The receipt was server-rendered, and the teacher and other learner were denied draft access.');
  await button(page, 'Review device records').click();
  await text(page, '3 classwork drafts stay on this device.').waitFor();
  const downloading = page.waitForEvent('download');
  await button(page, 'Download classwork draft backup').click();
  const backup = await downloading;
  assert.deepEqual(JSON.parse(await readFile(await backup.path(), 'utf8')), retained);
  proof.passed = true;
  proof.preview = base + resume;
  await writeFile(evidenceFile, JSON.stringify(proof, null, 2) + '\n');
  console.log('Evidence ' + evidenceFile);
  const keepOpen = process.env.CLASSWORK_PREVIEW_ACCESS_FILE;
  if (keepOpen) {
    await writeFile(keepOpen, JSON.stringify({ email: learnerEmail, password, url: proof.preview }));
    console.log('Preview ready at ' + proof.preview);
    await browser.close();
    browser = null;
    await new Promise(resolve => { process.once('SIGINT', resolve); process.once('SIGTERM', resolve); });
  }
} finally {
  if (!proof.passed) await writeFile(evidenceFile, JSON.stringify(proof, null, 2) + '\n');
  await browser?.close();
  await realm?.close();
}
