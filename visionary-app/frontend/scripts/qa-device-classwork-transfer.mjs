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
  const grants = await Promise.all(['classroom/grants.sql', 'local-migration/grants.sql', 'local-migration/study-grants.sql']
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

async function verifyEarlierStudy(learner, freshSignIn, teacher, other) {
  const { page, uid, workspaceId } = learner;
  const key = 'visionary_classwork_study_v1:' + uid;
  const legacyWorkspace = uid + ':student';
  const sourceId = 'legacy-fractions-rehearsal';
  const assignmentTitle = 'Rehearsing fraction models';
  const savedQuestion = 'Why do four quarters cover the same area as one whole?';
  const sourceRevision = JSON.stringify([2, assignmentTitle, 'Teacher-only edition text', [], 10, null]);
  const question = { id: 'fraction-models-a', prompt: 'Which fractions cover the same area?', options: ['Two quarters and one half', 'One quarter and one half'] };
  const attempt = { question, questionRevision: 'b'.repeat(64), round: 1, index: 1, correct: false, at: '2026-12-08T10:30:00.000Z' };
  const valid = { sourceRevision, questionDraft: savedQuestion, position: 1, round: 2,
    attempts: [attempt, { ...attempt, round: 2, index: 0, correct: true, at: '2026-12-08T10:32:00.000Z' }] };
  const malformed = { ...valid, position: -1 };
  const otherWorkspace = { [sourceId]: { ...valid, questionDraft: 'Question from a separate workspace' } };
  const original = JSON.stringify({
    [legacyWorkspace]: { [sourceId]: valid, unsupported: malformed },
    [uid + ':professional']: otherWorkspace,
  });
  const expectedAfter = { [legacyWorkspace]: { unsupported: malformed }, [uid + ':professional']: otherWorkspace };
  const storage = () => page.evaluate(key => localStorage.getItem(key), key);
  const archivePath = '/dashboard/classes?view=earlier-study';
  const apiPath = (actor, study) => transfer + '/classroom-studies?' +
    new URLSearchParams({ workspaceId: actor.workspaceId, ...(study ? { study } : {}) });
  const readArchive = (actor, study) => request(actor.page, apiPath(actor, study), actor.uid);

  await page.evaluate(({ key, original }) => localStorage.setItem(key, original), { key, original });
  await page.goto(settings, { waitUntil: 'domcontentloaded' });
  await button(page, 'Review device records').click();
  const reviewed = page.getByRole('list', { name: 'Earlier private study' });
  await text(reviewed, assignmentTitle).waitFor();
  assert.equal(await reviewed.getByRole('listitem').count(), 1);
  await text(page, 'Some earlier study is still in its original copy.').waitFor();
  assert.deepEqual((await expectStatus(await readArchive(learner))).items, []);
  const download = page.waitForEvent('download');
  await button(page, 'Download earlier study backup').click();
  assert.deepEqual(JSON.parse(await readFile(await (await download).path(), 'utf8')),
    { [legacyWorkspace]: { [sourceId]: valid, unsupported: malformed } });

  let applied;
  await page.route('**/api/account/migration/local/*/batches', async route => {
    applied = await expectStatus(await route.fetch());
    const sent = route.request().postData();
    assert.ok(sent.includes(savedQuestion));
    assert.ok(!sent.includes('Teacher-only edition text') && !sent.includes(otherWorkspace[sourceId].questionDraft));
    await route.abort('failed');
  }, { times: 1 });
  await button(page, 'Move reviewed records').click();
  const interruption = 'The transfer was interrupted. Retry to continue. Your device copy is still here.';
  await text(page, interruption).waitFor();
  assert.equal(await storage(), original);
  const studyId = applied?.mapping[sourceId];
  assert.ok(studyId);
  const { item } = await expectStatus(await readArchive(learner, studyId));
  assert.equal(item.snapshot.question, savedQuestion);
  assert.equal(item.snapshot.position, valid.position);
  assert.equal(item.snapshot.round, valid.round);
  assert.equal(item.snapshot.questions.length, 1);
  assert.deepEqual(item.snapshot.attempts.map(({ selection, correct }) => [selection, correct]), [[1, false], [0, true]]);

  // The committed batch alone does not authorize cleanup. The client also needs its owning-store readback.
  const studyReadback = url => url.pathname === transfer + '/classroom-studies' && url.searchParams.get('study') === studyId;
  let deniedReads = 0;
  await page.route(studyReadback, route => {
    deniedReads++;
    return route.abort('failed');
  });
  const retry = page.waitForResponse(res => res.url().includes(transfer) && res.url().endsWith('/batches'));
  await button(page, 'Try again').click();
  const replay = await expectStatus(await retry);
  assert.equal(replay.replayed, true);
  assert.deepEqual(replay.mapping, applied.mapping);
  await text(page, interruption).waitFor();
  await page.unroute(studyReadback);
  assert.ok(deniedReads > 0);
  assert.equal(await storage(), original);
  const pending = transfer + '/status?' + new URLSearchParams({ workspaceId, sourceDigest: applied.sourceDigest });
  assert.equal((await expectStatus(await request(page, pending, uid))).transfer.status, 'in_progress');

  await button(page, 'Try again').click();
  await text(page, 'Saved one earlier study to your account.').waitFor();
  assert.deepEqual(JSON.parse(await storage()), expectedAfter);
  const confirmed = (await expectStatus(await request(page, pending, uid))).transfer;
  assert.equal(confirmed.status, 'complete');
  assert.equal(confirmed.studyId, studyId);
  assert.deepEqual((await expectStatus(await readArchive(freshSignIn))).items.map(row => row.id), [studyId]);
  assert.deepEqual((await expectStatus(await readArchive(other))).items, []);
  await expectStatus(await readArchive(other, studyId), 404);
  await expectStatus(await request(other.page, apiPath(learner, studyId), other.uid), 404);
  await expectStatus(await readArchive(teacher, studyId), 404);

  const detailPath = archivePath + '&study=' + studyId;
  assert.equal(await page.getByRole('link', { name: 'Open earlier private study', exact: true }).getAttribute('href'), detailPath);
  const classroom = await freshSignIn.page.goto(base + '/dashboard/classes', { waitUntil: 'domcontentloaded' });
  assert.ok(markup(await classroom.text()).includes('Earlier private study'));
  await freshSignIn.page.getByRole('link', { name: 'Earlier private study', exact: true }).click();
  await freshSignIn.page.getByRole('link', { name: assignmentTitle, exact: true }).click();
  const questionField = freshSignIn.page.getByRole('textbox', { name: 'Saved question' });
  await questionField.waitFor();
  assert.equal(await questionField.inputValue(), savedQuestion);
  assert.equal(await freshSignIn.page.evaluate(key => localStorage.getItem(key), key), null);
  const document = await freshSignIn.page.request.get('http://127.0.0.1:' + apiPort + detailPath);
  assert.equal(document.status(), 200);
  assert.equal(document.headers()['x-visionary-revision'], commit);
  assert.match(document.headers()['cache-control'], /no-store/);
  const html = markup(await document.text());
  for (const value of [assignmentTitle, savedQuestion, 'Saved at question 2, round 3', question.prompt,
    'Recorded as correct', 'Recorded as incorrect']) assert.ok(html.includes(value), value);
  const deniedDocument = await other.page.request.get('http://127.0.0.1:' + apiPort + detailPath);
  assert.ok(!markup(await deniedDocument.text()).includes(savedQuestion));
  await freshSignIn.page.screenshot({ path: join(evidence, 'earlier-private-study.png'), animations: 'disabled' });
  note('Earlier Classroom study survived an interrupted batch response and readback. A fresh sign-in restored the exact question, position and rehearsal answers in SSR. Other accounts were denied and unmatched copies stayed available.');
  return detailPath;
}

async function verifyTeacherTransfer({ teacher, teacherEmail, learner, classId, assignmentId, submissionId, newerAssignmentId, newerSubmissionId }) {
  const { page, uid, workspaceId } = teacher;
  const originalFeedback = 'Compare the units in both diagrams.\nExplain which whole you used.';
  const saved = { attempt: 1, grade: '7', feedback: originalFeedback };
  const retained = { [randomUUID()]: { attempt: 2, grade: '', feedback: 'An unmatched review.' } };
  const key = 'visionary_review_drafts_v1:' + uid + ':teacher:' + assignmentId;
  const newerKey = 'visionary_review_drafts_v1:' + uid + ':teacher:' + newerAssignmentId;
  const foreignKey = 'visionary_review_drafts_v1:' + learner.uid + ':teacher:' + assignmentId;
  const originalBytes = JSON.stringify({ [submissionId]: saved, ...retained });
  const newerBytes = JSON.stringify({ [newerSubmissionId]: { ...saved, feedback: 'The earlier review must not replace newer work.' } });
  const foreignBytes = JSON.stringify({ [submissionId]: { ...saved, feedback: 'A different account draft.' } });
  const detail = '/submissions/' + submissionId;
  const newerDetail = '/submissions/' + newerSubmissionId;
  for (const path of [detail, newerDetail]) {
    const work = await expectStatus(await read(learner, path));
    await write(learner, path + '/revisions', { expectedRevision: work.draft.revision });
  }
  const newerFeedback = 'A newer review from another signed-in browser.';
  await write(teacher, newerDetail + '/reviews', { submissionRevision: 1, expectedRevision: 0, feedback: newerFeedback, points: 8 });
  await page.evaluate(({ uid, entries }) => {
    const workspace = { id: uid + ':teacher', personId: uid, role: 'teacher' };
    localStorage.setItem('visionary_workspace_v2', JSON.stringify({ version: 2, people: [{ id: uid, roles: ['teacher'] }],
      workspaces: [workspace], data: {}, relationships: [] }));
    for (const [key, value] of entries) localStorage.setItem(key, value);
  }, { uid, entries: [[key, originalBytes], [newerKey, newerBytes], [foreignKey, foreignBytes]] });
  const preview = (workspaceId, id) => transfer + '/teacher-review-preview?' + new URLSearchParams({ workspaceId, submissions: id });
  const matches = await expectStatus(await request(page, preview(workspaceId, submissionId), uid));
  assert.equal(matches.matches[0].assignmentId, assignmentId);
  assert.ok(!Object.hasOwn(matches.matches[0], 'feedback'));
  await expectStatus(await request(learner.page, preview(learner.workspaceId, submissionId), learner.uid), 404);
  const outsiderEmail = randomUUID() + '@example.test';
  await realm.admin.createUser({ email: outsiderEmail, password, emailVerified: true });
  const outsider = await newDevice(outsiderEmail, 'teacher');
  assert.deepEqual((await expectStatus(await request(outsider.page, preview(outsider.workspaceId, submissionId), outsider.uid))).matches, []);
  await expectStatus(await request(outsider.page, preview(workspaceId, submissionId), outsider.uid), 404);
  assert.equal((await read(outsider, detail)).status(), 404);
  await outsider.page.context().close();

  const readDeviceCopy = key => page.evaluate(key => localStorage.getItem(key), key);
  const failed = () => text(page, 'The transfer was interrupted. Retry to continue. Your device copy is still here.').waitFor();
  const batchPath = '**/api/account/migration/local/*/batches';
  async function review() {
    await button(page, 'Review device records').click();
    const list = page.getByRole('list', { name: 'Teacher review drafts' });
    await text(list, 'Explain equivalent fractions').waitFor();
    assert.equal(await list.getByRole('listitem').count(), 1);
    await text(list, '7 draft points').waitFor();
    await text(page, '2 teacher drafts stay on this device.').waitFor();
  }
  await page.goto(settings, { waitUntil: 'domcontentloaded' });
  await review();
  assert.equal((await expectStatus(await read(teacher, detail))).reviewDraft.revision, 0);
  const download = page.waitForEvent('download');
  await button(page, 'Download teacher review draft backup').click();
  const archive = JSON.parse(await readFile(await (await download).path(), 'utf8'));
  assert.deepEqual(archive.drafts, { [key]: originalBytes, [newerKey]: newerBytes });

  let lostReceipt, lostCommand, lostStatus;
  await page.route(batchPath, async route => {
    lostCommand = route.request().postDataJSON();
    const written = await route.fetch();
    lostReceipt = await written.json();
    lostStatus = written.status();
    await route.abort('failed');
  }, { times: 1 });
  await button(page, 'Move reviewed records').click();
  await failed();
  assert.equal(lostStatus, 200, lostReceipt?.message);
  assert.equal(lostReceipt.mapping[submissionId], submissionId);
  assert.equal(await readDeviceCopy(key), originalBytes);
  const changed = structuredClone(lostCommand);
  changed.records.reviewDrafts[0].feedback = 'A changed replay.';
  await expectStatus(await request(page, transfer + '/' + lostReceipt.migrationId + '/batches', uid, changed), 409);
  const learnerBefore = await expectStatus(await read(learner, detail));
  assert.equal(learnerBefore.reviewDraft, null);
  assert.equal(learnerBefore.history[0].review, null);

  await page.reload({ waitUntil: 'domcontentloaded' });
  await review();
  const readback = url => url.pathname === pathFor(teacher, detail);
  let deniedReads = 0;
  await page.route(readback, route => {
    deniedReads++;
    return route.abort('failed');
  });
  const replayResponse = page.waitForResponse(response => response.url().endsWith('/batches'));
  await button(page, 'Move reviewed records').click();
  const replayed = await expectStatus(await replayResponse);
  assert.deepEqual(replayed.mapping, lostReceipt.mapping);
  assert.equal(replayed.replayed, true);
  await failed();
  await page.unroute(readback);
  assert.ok(deniedReads > 0);
  assert.equal(await readDeviceCopy(key), originalBytes);
  await button(page, 'Try again').click();
  await text(page, 'Moved one teacher review draft to your account.').waitFor();
  assert.deepEqual(JSON.parse(await readDeviceCopy(key)), retained);
  assert.equal(await readDeviceCopy(newerKey), newerBytes);
  assert.equal(await readDeviceCopy(foreignKey), foreignBytes);
  assert.equal((await expectStatus(await read(teacher, newerDetail))).reviewDraft.feedback, newerFeedback);
  const applied = await realm.f.db.localMigrationItem.findMany({ where: { migrationId: lostReceipt.migrationId } });
  assert.equal(applied.length, 1);
  assert.equal(applied[0].objectId, submissionId);
  assert.equal(await realm.f.db.auditEvent.count({ where: { operation: 'device_transfer.batch_applied', resourceId: lostReceipt.migrationId } }), 1);

  const phone = await newDevice(teacherEmail, 'teacher', { width: 390, height: 844 });
  const home = await phone.page.request.get('http://127.0.0.1:' + apiPort + '/dashboard/settings');
  assert.equal(home.status(), 200);
  const document = markup(await home.text());
  assert.ok(document.includes('Moved one teacher review draft to your account.') && document.includes('Open the saved review draft'));
  const reviewPath = '/dashboard/class/' + classId + '?' + new URLSearchParams({ tab: 'review', assignment: assignmentId, submission: submissionId, step: 'review' });
  const response = await phone.page.request.get('http://127.0.0.1:' + apiPort + reviewPath);
  assert.equal(response.status(), 200);
  assert.equal(response.headers()['x-visionary-revision'], commit);
  assert.match(response.headers()['cache-control'], /no-store/);
  assert.match(markup(await response.text()), /Compare the units in both diagrams/);
  await phone.page.goto(settings, { waitUntil: 'domcontentloaded' });
  await phone.page.getByRole('link', { name: 'Open the saved review draft', exact: true }).click();
  await phone.page.waitForURL(base + reviewPath);
  assert.equal(await phone.page.getByRole('textbox', { name: 'Feedback', exact: true }).inputValue(), originalFeedback);
  assert.equal(await phone.page.getByRole('spinbutton', { name: 'Points', exact: true }).inputValue(), '7');
  await phone.page.screenshot({ path: join(evidence, 'resumed-teacher-review.png'), animations: 'disabled' });
  const returned = phone.page.waitForResponse(response => new URL(response.url()).pathname === pathFor(teacher, detail + '/return'));
  await button(phone.page, 'Return for revision').click();
  await expectStatus(await returned);
  const learnerAfter = await expectStatus(await read(learner, detail));
  assert.equal(learnerAfter.draft.step, 'revise');
  assert.equal(learnerAfter.history[0].answer, learnerBefore.history[0].answer);
  assert.equal(learnerAfter.history[0].review.feedback, originalFeedback);
  await phone.page.context().close();
  note('Teacher review transfer matched the exact current submission and guarded a newer review and a foreign account. A lost write response replayed once, and a failed readback kept the device copy. A fresh teacher sign-in restored the exact private feedback and points in the production document. Returning work released the feedback and preserved the learner’s original submission.');
}

async function verifyPreparationTransfer({ teacher, teacherEmail, learner, classId }) {
  const { page, uid, workspaceId } = teacher;
  const space = uid + ':teacher';
  const otherSpace = learner.uid + ':teacher';
  const key = 'visionary_resource_editor_v1';
  const id = 'new:lesson:tab:' + randomUUID();
  const savedAt = new Date().toISOString();
  const title = 'Earlier preparation for comparing fractions';
  const instructions = 'Shade both rectangles.\nCompare the two fractions and explain.';
  const draft = { title, body: instructions, status: 'draft', audience: 'Personal', kind: 'lesson' };
  const original = { ...draft, id: randomUUID(), title: 'Earlier saved lesson', updatedAt: savedAt };
  const revision = JSON.stringify([original.updatedAt, original.title, original.body, original.status, original.audience, null, null, null, null]);
  const retained = {
    [original.id]: { draft: { ...original, body: 'An edit from a stale saved revision.' }, baseRevision: revision.replace(original.title, 'An older title'), savedAt },
    'new:lesson': { draft: { ...draft, title: 'Lesson with earlier checks', checks: [{ id: randomUUID(), prompt: 'How did you choose a whole?' }] }, savedAt },
    'new:goal': { draft: { kind: 'goal', title: 'Another workspace tool', body: 'Keep in its source.' }, savedAt },
  };
  const foreign = { 'new:lesson': { draft: { ...draft, title: 'Another account’s older preparation' }, savedAt } };
  const store = { version: 1, spaces: { [space]: { [id]: { draft, savedAt }, ...retained }, [otherSpace]: foreign } };
  const workspace = { version: 2, people: [{ id: uid, roles: ['teacher'] }],
    workspaces: [{ id: space, personId: uid, role: 'teacher' }], data: { [space]: { resources: [original] } }, relationships: [] };
  await page.evaluate(({ key, store, workspace }) => {
    localStorage.setItem('visionary_workspace_v2', JSON.stringify(workspace));
    localStorage.setItem(key, JSON.stringify(store));
  }, { key, store, workspace });
  const deviceCopy = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)), key);
  const prepApi = '/classroom/preparations';
  const interruption = () => text(page, 'The transfer was interrupted. Retry to continue. Your device copy is still here.').waitFor();
  await page.goto(settings, { waitUntil: 'domcontentloaded' });
  await button(page, 'Review device records').click();
  await text(page.getByRole('list', { name: 'Preparation drafts' }), title).waitFor();
  await text(page, '2 preparation drafts stay on this device.').waitFor();
  assert.deepEqual((await expectStatus(await read(teacher, prepApi))).items, []);
  assert.deepEqual(await deviceCopy(), store);
  const downloading = page.waitForEvent('download');
  await button(page, 'Download preparation draft backup').click();
  const archive = JSON.parse(await readFile(await (await downloading).path(), 'utf8'));
  const { 'new:goal': unmatchedTool, ...earlierLessons } = store.spaces[space];
  assert.deepEqual(unmatchedTool, retained['new:goal']);
  assert.deepEqual(archive.drafts, earlierLessons);

  const readback = url => url.pathname.startsWith(pathFor(teacher, prepApi) + '/');
  await page.route(readback, route => route.abort('failed'));
  const applied = page.waitForResponse(response => response.url().endsWith('/batches'));
  await button(page, 'Move reviewed records').click();
  const response = await applied;
  const batchCommand = response.request().postDataJSON();
  assert.deepEqual(batchCommand.records, { preparationDrafts: [{ id, title, instructions }] });
  const batch = await expectStatus(response);
  const objectId = batch.mapping[id];
  assert.ok(objectId);
  await interruption();
  assert.deepEqual(await deviceCopy(), store);
  const statusPath = transfer + '/status?' + new URLSearchParams({ workspaceId, sourceDigest: batch.sourceDigest });
  assert.equal((await expectStatus(await request(page, statusPath, uid))).transfer.status, 'in_progress');
  await page.unroute(readback);
  const detail = prepApi + '/' + objectId;
  const restored = await expectStatus(await read(teacher, detail));
  assert.deepEqual(restored.draft.value, { title, instructions, curriculum: null, editorPosition: null });
  assert.equal(restored.draft.revision, 1);
  const changed = structuredClone(batchCommand);
  changed.records.preparationDrafts[0].instructions = 'Different content in a retry.';
  await expectStatus(await request(page, transfer + '/' + batch.migrationId + '/batches', uid, changed), 409);

  let commitStatus, savedReceipt;
  await page.route('**/api/account/migration/local/*/commit', async route => {
    const saved = await route.fetch();
    commitStatus = saved.status();
    savedReceipt = await saved.json();
    await route.abort('failed');
  }, { times: 1 });
  await button(page, 'Try again').click();
  await interruption();
  assert.equal(commitStatus, 200, savedReceipt?.message);
  assert.equal(savedReceipt.status, 'complete');
  assert.deepEqual(await deviceCopy(), store);
  await button(page, 'Try again').click();
  await text(page, 'Moved one preparation draft to your account.').waitFor();
  assert.deepEqual(await deviceCopy(), { version: 1, spaces: { [space]: retained, [otherSpace]: foreign } });
  const confirmed = (await expectStatus(await request(page, statusPath, uid))).transfer;
  assert.equal(confirmed.preparationId, objectId);
  assert.equal(confirmed.receiptDigest, savedReceipt.receiptDigest);
  assert.deepEqual((await expectStatus(await read(teacher, prepApi))).items.map(item => item.id), [objectId]);
  assert.equal(await realm.f.db.auditEvent.count({ where: { operation: 'device_transfer.batch_applied', resourceId: batch.migrationId } }), 1);

  await expectStatus(await request(learner.page, pathFor(teacher, detail), learner.uid), 404);
  const otherEmail = randomUUID() + '@example.test';
  await realm.admin.createUser({ email: otherEmail, password, emailVerified: true });
  const outsider = await newDevice(otherEmail, 'teacher');
  await expectStatus(await read(outsider, detail), 404);
  await outsider.page.context().close();
  const fresh = await newDevice(teacherEmail, 'teacher', { width: 390, height: 844 });
  const path = '/dashboard/prepare?lesson=' + objectId;
  const documents = 'http://127.0.0.1:' + apiPort;
  const settingsDoc = await fresh.page.request.get(documents + '/dashboard/settings');
  assert.equal(settingsDoc.status(), 200);
  assert.match(markup(await settingsDoc.text()), /Open the saved preparation draft/);
  const document = await fresh.page.request.get(documents + path);
  assert.equal(document.status(), 200);
  assert.equal(document.headers()['x-visionary-revision'], commit);
  assert.match(document.headers()['cache-control'], /no-store/);
  assert.ok(markup(await document.text()).includes(instructions));
  await fresh.page.goto(settings, { waitUntil: 'domcontentloaded' });
  await fresh.page.getByRole('link', { name: 'Open the saved preparation draft', exact: true }).click();
  await fresh.page.waitForURL(base + path);
  const editor = fresh.page.getByRole('region', { name: 'Lesson draft', exact: true });
  assert.equal(await editor.getByRole('textbox', { name: 'Lesson instructions', exact: true }).inputValue(), instructions);
  assert.equal(await fresh.page.evaluate(key => localStorage.getItem(key), key), null);
  await fresh.page.screenshot({ path: join(evidence, 'restored-lesson-preparation.png'), animations: 'disabled' });

  const assignment = await write(fresh, detail + '/assignment', { classId, expectedRevision: 1 });
  const assignmentPath = '/assignments/' + assignment.id;
  await expectStatus(await read(learner, assignmentPath), 404);
  await write(fresh, assignmentPath + '/publish', { expectedRevision: assignment.revision });
  const published = await expectStatus(await read(learner, assignmentPath));
  assert.equal(published.published.instructions, instructions);
  await fresh.page.context().close();
  note('An earlier teaching draft restored exact instructions in a fresh signed-in server-rendered Prepare page. Failed readback and a lost receipt kept local copies until confirmation. Replay created one lesson. Other accounts were denied. Only an explicit class publication delivered the instructions to its learner.');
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
  const earlierStudy = await verifyEarlierStudy(learner, deviceB, teacher, other);
  await verifyTeacherTransfer({ teacher, teacherEmail, learner, classId: home.id, assignmentId: freshId, submissionId: submission,
    newerAssignmentId: emptyId, newerSubmissionId: openEmpty.id });
  await verifyPreparationTransfer({ teacher, teacherEmail, learner, classId: home.id });
  proof.passed = true;
  proof.preview = base + earlierStudy;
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
