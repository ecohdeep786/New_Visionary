import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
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
  await phone.page.getByRole('dialog', { name: 'Return for revision?' }).getByRole('button', { name: 'Confirm' }).click();
  await expectStatus(await returned);
  const learnerAfter = await expectStatus(await read(learner, detail));
  assert.equal(learnerAfter.draft.step, 'revise');
  assert.equal(learnerAfter.history[0].answer, learnerBefore.history[0].answer);
  assert.equal(learnerAfter.history[0].review.feedback, originalFeedback);
  await phone.page.context().close();
  note('Teacher review transfer matched the exact current submission and guarded a newer review and a foreign account. A lost write response replayed once, and a failed readback kept the device copy. A fresh teacher sign-in restored the exact private feedback and points in the production document. Returning work released the feedback and preserved the learner’s original submission.');
}

async function verifyPreparationTransfer({ teacher, teacherEmail, learner, learnerEmail, other, classId }) {
  const { page, uid, workspaceId } = teacher;
  const space = uid + ':teacher';
  const otherSpace = learner.uid + ':teacher';
  const key = 'visionary_resource_editor_v1';
  const id = 'new:lesson:tab:' + randomUUID();
  const savedAt = new Date().toISOString();
  const title = 'Earlier preparation for comparing fractions';
  const instructions = 'Shade both rectangles.\nCompare the two fractions and explain.';
  const firstQuestion = { id: randomUUID(), prompt: 'How did you choose a whole?' };
  const secondQuestion = { id: randomUUID(), prompt: 'What do your rectangles show?' };
  const checks = [firstQuestion, secondQuestion];
  const draft = { title, body: instructions, status: 'draft', audience: 'Personal', kind: 'lesson', checks };
  const original = { ...draft, id: randomUUID(), title: 'Earlier saved lesson', updatedAt: savedAt, checks: [] };
  const revision = JSON.stringify([original.updatedAt, original.title, original.body, original.status, original.audience, original.checks, null, null, null]);
  const retained = {
    [original.id]: { draft: { ...original, body: 'An edit from a stale saved revision.' }, baseRevision: revision.replace(original.title, 'An older title'), savedAt },
    'new:lesson': { draft: { ...draft, title: 'Lesson with conflicting question IDs', checks: [firstQuestion, { ...secondQuestion, id: firstQuestion.id }] }, savedAt },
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
  await text(page, '3 preparation drafts stay on this device.').waitFor();
  assert.deepEqual((await expectStatus(await read(teacher, prepApi))).items, []);
  assert.deepEqual(await deviceCopy(), store);
  const downloading = page.waitForEvent('download');
  await button(page, 'Download preparation draft backup').click();
  const archive = JSON.parse(await readFile(await (await downloading).path(), 'utf8'));
  const { 'new:goal': unmatchedTool, ...earlierLessons } = store.spaces[space];
  assert.deepEqual(unmatchedTool, retained['new:goal']);
  assert.deepEqual(archive.drafts, earlierLessons);
  assert.deepEqual(archive.resources, [original]);

  const readback = url => url.pathname.startsWith(pathFor(teacher, prepApi) + '/');
  await page.route(readback, route => route.abort('failed'));
  const applied = page.waitForResponse(response => response.url().endsWith('/batches'));
  await button(page, 'Move reviewed records').click();
  const response = await applied;
  const batchCommand = response.request().postDataJSON();
  assert.deepEqual(batchCommand.records, { preparationDrafts: [{ id, title, instructions, checks }] });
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
  assert.deepEqual(restored.draft.value, { title, instructions, curriculum: null, editorPosition: null, checks });
  assert.equal(restored.draft.revision, 1);
  const changed = structuredClone(batchCommand);
  changed.records.preparationDrafts[0].checks[0].prompt = 'A different question in a retry.';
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
  const firstHtml = markup(await document.text());
  assert.ok(firstHtml.includes(instructions));
  assert.ok(firstHtml.includes(firstQuestion.prompt) && firstHtml.includes(secondQuestion.prompt));
  await fresh.page.goto(settings, { waitUntil: 'domcontentloaded' });
  await fresh.page.getByRole('link', { name: 'Open the saved preparation draft', exact: true }).click();
  await fresh.page.waitForURL(base + path);
  const editor = fresh.page.getByRole('region', { name: 'Lesson draft', exact: true });
  assert.equal(await editor.getByRole('textbox', { name: 'Lesson instructions', exact: true }).inputValue(), instructions);
  assert.equal(await fresh.page.evaluate(key => localStorage.getItem(key), key), null);
  await fresh.page.screenshot({ path: join(evidence, 'restored-lesson-preparation.png'), animations: 'disabled' });

  const updatedChecks = [firstQuestion, { ...secondQuestion, prompt: 'Why do the rectangles need the same area?' }];
  const savedQuestion = fresh.page.waitForResponse(reply => reply.url().endsWith(detail) && reply.request().method() === 'POST');
  await editor.getByRole('textbox', { name: 'Question 2', exact: true }).fill(updatedChecks[1].prompt);
  assert.equal((await expectStatus(await savedQuestion)).revision, 2);
  await text(editor, 'Saved to your account').waitFor();
  assert.deepEqual((await expectStatus(await read(teacher, detail))).draft.value.checks, updatedChecks);
  const copied = fresh.page.waitForResponse(reply => reply.url().endsWith(detail + '/assignment') && reply.request().method() === 'POST');
  await editor.getByRole('combobox', { name: 'Choose a class', exact: true }).selectOption(classId);
  await button(editor, 'Create class assignment draft').click();
  const assignment = await expectStatus(await copied);
  const assignmentPath = '/assignments/' + assignment.id;
  await expectStatus(await read(learner, assignmentPath), 404);
  await button(fresh.page, 'Publish version').click();
  const publishedCommand = fresh.page.waitForResponse(reply => reply.url().endsWith(assignmentPath + '/publish'));
  await button(fresh.page.getByRole('dialog', { name: 'Publish assignment version?', exact: true }), 'Confirm').click();
  await expectStatus(await publishedCommand);
  const published = await expectStatus(await read(learner, assignmentPath));
  assert.equal(published.published.instructions, instructions);
  assert.deepEqual(published.published.checks, updatedChecks);
  await expectStatus(await read(other, assignmentPath), 404);

  const start = await write(learner, assignmentPath + '/submissions', {});
  const responsePath = '/submissions/' + start.id;
  const workPage = '/dashboard/class/' + classId + '?assignment=' + assignment.id + '&submission=' + start.id + '&step=respond';
  await expectStatus(await read(teacher, responsePath), 404);
  await write(learner, responsePath + '/draft', { answer: '', step: 'respond', expectedRevision: 1, responses: [] });
  await learner.page.goto(base + workPage);
  const originalResponses = [
    { questionId: firstQuestion.id, text: 'I used two paper strips of the same length.' },
    { questionId: secondQuestion.id, text: 'Equal rectangles let the shaded pieces represent equal parts.' },
  ];
  for (const [index, question] of updatedChecks.entries()) {
    const saved = learner.page.waitForResponse(reply => reply.url().endsWith(responsePath + '/draft'));
    await learner.page.getByRole('textbox', { name: question.prompt, exact: true }).fill(originalResponses[index].text);
    await expectStatus(await saved);
    await text(learner.page, 'Saved to your account').waitFor();
  }
  const beforeAdopt = await expectStatus(await read(learner, responsePath));
  assert.deepEqual(beforeAdopt.draft.responses, originalResponses);
  const revisedChecks = [firstQuestion, { ...secondQuestion, prompt: 'Explain why three quarters exceeds one half.' }];
  const revised = await write(teacher, assignmentPath + '/draft', { title, instructions, maxPoints: 10, checks: revisedChecks,
    expectedRevision: assignment.revision });
  await write(teacher, assignmentPath + '/publish', { expectedRevision: revised.revision });
  assert.deepEqual((await expectStatus(await read(learner, responsePath))).assignment.checks, updatedChecks);
  await write(learner, responsePath + '/adopt', { expectedRevision: beforeAdopt.draft.revision });
  const adopted = await expectStatus(await read(learner, responsePath));
  assert.equal(adopted.assignment.version, 2);
  assert.deepEqual(adopted.draft.responses, [originalResponses[0]]);
  assert.deepEqual(adopted.earlierResponseDraft, { assignmentVersion: 1, checks: updatedChecks, responses: originalResponses, hasEarlier: false });
  await expectStatus(await request(learner.page, pathFor(learner, responsePath + '/draft'), learner.uid,
    { version: 1, commandId: randomUUID(), expectedRevision: beforeAdopt.draft.revision, answer: '', step: 'respond', responses: originalResponses }), 409);
  await expectStatus(await request(learner.page, pathFor(learner, responsePath + '/revisions'), learner.uid,
    { version: 1, commandId: randomUUID(), expectedRevision: adopted.draft.revision }), 409);
  await expectStatus(await read(other, responsePath), 404);

  await write(learner, responsePath + '/draft', { answer: '', step: 'respond', expectedRevision: adopted.draft.revision });
  const student = await newDevice(learnerEmail, 'student', { width: 390, height: 844 });
  const studentDocument = await student.page.request.get(documents + workPage);
  assert.equal(studentDocument.status(), 200);
  assert.equal(studentDocument.headers()['x-visionary-revision'], commit);
  const studentHtml = markup(await studentDocument.text());
  assert.ok(studentHtml.includes(originalResponses[0].text) && studentHtml.includes(revisedChecks[1].prompt));
  await student.page.goto(base + workPage);
  assert.equal(await student.page.getByRole('textbox', { name: firstQuestion.prompt, exact: true }).inputValue(), originalResponses[0].text);
  await text(student.page, 'Earlier saved responses').click();
  await text(student.page, originalResponses[1].text).waitFor();
  const updated = student.page.waitForResponse(reply => reply.url().endsWith(responsePath + '/draft'));
  const newAnswer = 'Three of four equal parts covers a larger area than two of the same four parts.';
  await student.page.getByRole('textbox', { name: revisedChecks[1].prompt, exact: true }).fill(newAnswer);
  await expectStatus(await updated);
  await text(student.page, 'Saved to your account').waitFor();
  await student.page.screenshot({ path: join(evidence, 'reopened-written-responses.png'), animations: 'disabled' });
  await button(student.page, 'Review').click();
  await text(student.page, newAnswer).waitFor();
  await button(student.page, 'Submit response').click();
  const submitted = student.page.waitForResponse(reply => reply.url().endsWith(responsePath + '/revisions'));
  await button(student.page.getByRole('dialog', { name: 'Submit this response?', exact: true }), 'Confirm').click();
  await expectStatus(await submitted);
  const teacherView = await expectStatus(await read(teacher, responsePath));
  assert.equal(teacherView.draft, null);
  assert.equal(teacherView.earlierResponseDraft, undefined);
  assert.deepEqual(teacherView.history[0].responses, [originalResponses[0], { questionId: secondQuestion.id, text: newAnswer }]);
  await expectStatus(await read(teacher, responsePath + '?beforeVersion=2'), 404);
  const reviewDoc = await fresh.page.request.get(documents + workPage.replace('step=respond', 'step=review'));
  assert.equal(reviewDoc.status(), 200);
  const reviewHtml = markup(await reviewDoc.text());
  assert.ok(reviewHtml.includes(newAnswer));
  assert.ok(!reviewHtml.includes(originalResponses[1].text));
  const review = await write(teacher, responsePath + '/reviews',
    { expectedRevision: 0, submissionRevision: 1, feedback: 'Add one sentence about the size of each quarter.', points: null });
  await write(teacher, responsePath + '/return', { expectedRevision: review.revision, submissionRevision: 1 });
  const returned = await expectStatus(await read(student, responsePath));
  assert.equal(returned.draft.step, 'revise');
  assert.deepEqual(returned.draft.responses, teacherView.history[0].responses);
  const changedResponse = [originalResponses[0], { questionId: secondQuestion.id, text: newAnswer + ' Each quarter is the same size.' }];
  const revisionTwo = await write(student, responsePath + '/draft',
    { answer: '', step: 'review', expectedRevision: returned.draft.revision, responses: changedResponse });
  await write(student, responsePath + '/revisions', { expectedRevision: revisionTwo.revision });
  const final = await expectStatus(await read(teacher, responsePath));
  assert.deepEqual(final.history.map(row => row.responses), [changedResponse, teacherView.history[0].responses]);
  proof.writtenResponses = { publishedVersion: 2, restoredQuestions: checks.length, submittedRevisions: final.history.length,
    documentRequestId: studentDocument.headers()['x-request-id'], earlierDraftVersion: adopted.earlierResponseDraft.assignmentVersion };
  await student.page.context().close();
  await fresh.page.context().close();
  note('A teacher restored and edited earlier written questions, then published exactly that preparation as an assignment. A fresh learner sign-in reopened the answers. Adopting a changed prompt kept the earlier draft private and carried only the unchanged answer. The teacher saw two immutable submitted revisions and no earlier private drafts.');
}

async function verifySavedLessonTransfer(teacher, teacherEmail, other) {
  const { page, uid } = teacher;
  const key = 'visionary_workspace_v2';
  const editorKey = 'visionary_resource_editor_v1';
  const space = uid + ':teacher';
  const foreignSpace = other.uid + ':teacher';
  const lesson = { kind: 'lesson', audience: 'Personal', updatedAt: new Date().toISOString(), status: 'reviewed',
    id: randomUUID(), title: 'Fraction strips from coloured paper', body: 'Cut equal strips. Compare one half and two quarters.',
    checks: [{ id: randomUUID(), prompt: 'How do you know the two lengths match?' }] };
  const archived = { ...lesson, id: randomUUID(), title: 'Archived private lesson', status: 'archived' };
  const duplicate = { ...lesson, id: randomUUID(), title: 'Uncertain earlier lesson' };
  const delivered = { ...lesson, id: randomUUID(), title: 'Earlier assigned source', sourceSnapshot: { resourceId: randomUUID() } };
  const foreign = { ...lesson, id: randomUUID(), title: 'Unrelated teacher lesson' };
  const kept = [archived, duplicate, { ...duplicate, title: 'Another copy of the same ID' }, delivered];
  const workspace = { version: 2, people: [{ id: uid, roles: ['teacher'] }, { id: other.uid, roles: ['teacher'] }],
    workspaces: [{ id: space, personId: uid, role: 'teacher' }, { id: foreignSpace, personId: other.uid, role: 'teacher' }],
    data: { [space]: { resources: [lesson, ...kept] }, [foreignSpace]: { resources: [foreign] } }, relationships: [] };
  await page.evaluate(({ key, editorKey, workspace }) => {
    localStorage.setItem(key, JSON.stringify(workspace));
    localStorage.removeItem(editorKey);
  }, { key, editorKey, workspace });
  const copy = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)), key);
  const review = async () => {
    await button(page, 'Review device records').click();
    const list = page.getByRole('list', { name: 'Preparation drafts' });
    await text(list, lesson.title).waitFor();
    assert.equal(await list.getByRole('listitem').count(), 1);
    await text(page, '4 preparation drafts stay on this device.').waitFor();
  };
  await page.goto(settings, { waitUntil: 'domcontentloaded' });
  await review();
  const download = page.waitForEvent('download');
  await button(page, 'Download preparation draft backup').click();
  assert.deepEqual(JSON.parse(await readFile(await (await download).path(), 'utf8')),
    { version: 1, drafts: {}, resources: [lesson, ...kept] });

  const sourceId = 'saved-lesson:' + lesson.id;
  const prepApi = '/classroom/preparations';
  const interrupted = () => text(page, 'The transfer was interrupted. Retry to continue. Your device copy is still here.').waitFor();
  let applied;
  await page.route('**/api/account/migration/local/*/batches', async route => {
    assert.deepEqual(route.request().postDataJSON().records,
      { preparationDrafts: [{ id: sourceId, title: lesson.title, instructions: lesson.body, checks: lesson.checks }] });
    applied = await expectStatus(await route.fetch());
    await route.abort('failed');
  }, { times: 1 });
  await button(page, 'Move reviewed records').click();
  await interrupted();
  assert.deepEqual(await copy(), workspace);
  const objectId = applied?.mapping[sourceId];
  assert.ok(objectId);
  let committed;
  await page.route('**/api/account/migration/local/*/commit', async route => {
    committed = await expectStatus(await route.fetch());
    await route.abort('failed');
  }, { times: 1 });
  await button(page, 'Try again').click();
  await interrupted();
  assert.equal(committed.status, 'complete');
  assert.deepEqual(await copy(), workspace);
  await expectStatus(await read(other, prepApi + '/' + objectId), 404);

  const fresh = await newDevice(teacherEmail, 'teacher');
  const path = '/dashboard/prepare?lesson=' + objectId;
  const document = await fresh.page.request.get('http://127.0.0.1:' + apiPort + path);
  assert.equal(document.status(), 200);
  assert.equal(document.headers()['x-visionary-revision'], commit);
  const html = markup(await document.text());
  assert.ok(html.includes(lesson.body) && html.includes(lesson.checks[0].prompt) && !html.includes(foreign.title));
  await fresh.page.goto(base + path, { waitUntil: 'domcontentloaded' });
  await text(fresh.page, 'Saved to your account').waitFor();
  assert.equal(await fresh.page.getByRole('textbox', { name: 'Lesson instructions', exact: true }).inputValue(), lesson.body);
  await fresh.page.screenshot({ path: join(evidence, 'restored-saved-teacher-lesson.png'), animations: 'disabled' });
  const instructions = lesson.body + ' Ask students to check their prediction.';
  const detail = prepApi + '/' + objectId;
  const edited = await write(fresh, detail, { expectedRevision: 1, title: lesson.title, instructions,
    curriculum: null, editorPosition: null, checks: lesson.checks });
  assert.equal(edited.revision, 2);

  await button(page, 'Try again').click();
  await text(page, 'Moved one preparation draft to your account.').waitFor();
  assert.deepEqual(await copy(), { ...workspace, data: { ...workspace.data, [space]: { resources: kept } } });
  assert.equal((await expectStatus(await read(fresh, detail))).draft.value.instructions, instructions);
  assert.equal(await realm.f.db.auditEvent.count({ where: { operation: 'device_transfer.batch_applied', resourceId: applied.migrationId } }), 1);
  await fresh.page.context().close();
  proof.savedTeacherLesson = { restored: 1, retained: kept.length, retainedRevision: edited.revision,
    documentRequestId: document.headers()['x-request-id'] };
  note('A previously saved lesson moved into private Prepare with no editor backup. A fresh Teacher sign-in opened its original instructions and question in the first document. After the teacher edited it there, replay recovered the lost receipt and preserved the newer draft.');
}

async function confirmWrittenPosition(student, workPage, prompt, body, position, feedback) {
  const document = await student.page.request.get('http://127.0.0.1:' + apiPort + workPage);
  assert.equal(document.status(), 200);
  assert.equal(document.headers()['x-visionary-revision'], commit);
  assert.match(document.headers()['cache-control'], /no-store/);
  const html = markup(await document.text());
  assert.ok(html.includes(body));
  if (feedback) assert.ok(html.includes(feedback));
  await student.page.goto(base + workPage, { waitUntil: 'domcontentloaded' });
  const field = student.page.getByRole('textbox', { name: prompt, exact: true });
  const id = await field.getAttribute('id');
  await student.page.waitForFunction(({ id, position }) => {
    const field = document.getElementById(id);
    if (!field) return false;
    const view = field.closest('main').getBoundingClientRect();
    const bounds = field.getBoundingClientRect();
    return field.selectionStart === position.start && field.selectionEnd === position.end &&
      field.selectionDirection === position.direction && document.activeElement !== field &&
      Math.abs(field.scrollTop - Math.min(position.scrollTop, field.scrollHeight - field.clientHeight)) <= 1 &&
      bounds.bottom > view.top && bounds.top < view.bottom;
  }, { id, position });
  return document.headers()['x-request-id'];
}

async function verifyWrittenResponseTransfer({ teacher, learner, learnerEmail, other, classId }) {
  const { page, uid, workspaceId } = learner;
  const key = 'visionary_classwork_drafts_v1:' + uid;
  const otherKey = 'visionary_classwork_drafts_v1:' + other.uid;
  const assignmentKey = 'visionary_entity_Assignment';
  const instructions = 'Draw the two fractions using the same size whole.';
  const checks = [{ id: randomUUID(), prompt: 'Why should both models use the same whole?' },
    { id: randomUUID(), prompt: 'How can you compare the shaded areas?' }];
  const responses = [{ questionId: checks[0].id, text: 'The fractions compare parts of an equal whole.' },
    { questionId: checks[1].id, text: 'I split both wholes into four equal parts and compared the shaded quarters.' }];
  async function published(title) {
    const task = await write(teacher, '/classes/' + classId + '/assignments', { title, instructions, maxPoints: 10, checks });
    await write(teacher, '/assignments/' + task.id + '/publish', { expectedRevision: task.revision });
    return { id: task.id, class_id: classId, teacher_id: teacher.uid, title, description: instructions, points: 10, checks };
  }
  const assigned = await published('Written responses from the earlier Classroom');
  const sourceVersion = '2026-12-09T09:45:00.000Z';
  const exact = { ...assigned, source_version: sourceVersion,
    source_revision: JSON.stringify([sourceVersion, assigned.title, instructions, checks, null, null]) };
  const changed = await published('Assignment with a revised question');
  const earlierChanged = { ...changed, checks: [checks[0], { ...checks[1], prompt: 'Why do some fractions look different?' }] };
  const ambiguous = await published('Earlier responses with duplicate source records');
  const newer = await published('Assignment with a newer saved answer');
  const draft = { answers: { [checks[1].id]: responses[1].text, [checks[0].id]: responses[0].text }, playerStage: 'review' };
  const retained = { [changed.id]: draft, [ambiguous.id]: draft, [newer.id]: draft };
  const device = { [exact.id]: draft, ...retained };
  const otherDraft = JSON.stringify({ [exact.id]: { answers: { [checks[0].id]: 'Another account’s response.' } } });
  const sources = JSON.stringify([exact, earlierChanged, ambiguous, { ...ambiguous, description: 'Another copy of the assignment.' }, newer]);
  const start = await write(learner, '/assignments/' + exact.id + '/submissions', {});
  const workApi = '/submissions/' + start.id;
  const newerWork = await write(learner, '/assignments/' + newer.id + '/submissions', {});
  const newerApi = '/submissions/' + newerWork.id;
  const newerResponses = [{ questionId: checks[0].id, text: 'I saved a revised answer in my account.' }];
  await write(learner, newerApi + '/draft', { answer: '', step: 'respond', expectedRevision: 1, responses: newerResponses });
  await page.goto(settings);
  await page.evaluate(({ key, otherKey, assignmentKey, device, otherDraft, sources }) => {
    localStorage.setItem(key, JSON.stringify(device));
    localStorage.setItem(otherKey, otherDraft);
    localStorage.setItem(assignmentKey, sources);
  }, { key, otherKey, assignmentKey, device, otherDraft, sources });
  const get = key => page.evaluate(key => localStorage.getItem(key), key);
  const previewPath = '/classroom-preview?';
  async function review() {
    const pending = page.waitForResponse(reply => reply.url().includes(previewPath));
    await button(page, 'Review device records').click();
    const response = await pending;
    assert.equal(response.request().method(), 'GET');
    assert.equal(response.request().postData(), null);
    assert.ok(!response.url().includes('whole'));
    const match = (await expectStatus(response)).matches.find(item => item.id === exact.id);
    assert.match(match.writtenSourceFingerprint, /^sha256:[a-f0-9]{64}$/);
    const drafts = page.getByRole('list', { name: 'Classwork drafts', exact: true });
    await text(drafts, exact.title).waitFor();
    await text(drafts, '2 written answers').waitFor();
    assert.equal(await drafts.getByRole('listitem').count(), 1);
    await text(page, '3 classwork drafts stay on this device.').waitFor();
    return match;
  }
  await review();
  await page.evaluate(({ assignmentKey, sources }) => localStorage.setItem(assignmentKey, sources + ' '), { assignmentKey, sources });
  await button(page, 'Move reviewed records').click();
  await text(page, 'The drafts on this device changed. Review them again before moving.').waitFor();
  const pristine = await expectStatus(await read(learner, workApi));
  assert.equal(pristine.draft.revision, 1);
  assert.deepEqual(pristine.draft.responses, []);
  assert.equal(await get(key), JSON.stringify(device));
  await page.evaluate(({ assignmentKey, sources }) => localStorage.setItem(assignmentKey, sources), { assignmentKey, sources });
  const match = await review();
  const expected = { id: exact.id, classId, assignmentVersion: 1, answer: '', step: 'review',
    writtenSourceFingerprint: match.writtenSourceFingerprint, responses };
  let applied;
  await page.route('**/api/account/migration/local/*/batches', async route => {
    assert.deepEqual(route.request().postDataJSON().records, { classworkDrafts: [expected] });
    const reply = await route.fetch();
    assert.equal(reply.status(), 200);
    applied = await reply.json();
    await route.abort('failed');
  }, { times: 1 });
  await button(page, 'Move reviewed records').click();
  await text(page, 'The transfer was interrupted. Retry to continue. Your device copy is still here.').waitFor();
  assert.equal(applied.mapping[exact.id], start.id);
  assert.equal(await get(key), JSON.stringify(device));
  assert.equal(await get(otherKey), otherDraft);
  assert.equal(await get(assignmentKey), sources);
  const saved = await expectStatus(await read(learner, workApi));
  assert.equal(saved.draft.revision, 2);
  assert.deepEqual(saved.draft.responses, responses);
  await expectStatus(await read(teacher, workApi), 404);
  await expectStatus(await read(other, workApi), 404);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await review();
  const replay = page.waitForResponse(reply => reply.url().endsWith('/batches'));
  await button(page, 'Move reviewed records').click();
  assert.equal((await expectStatus(await replay)).replayed, true);
  await text(page, 'Moved one classwork draft to your account.').waitFor();
  assert.equal(await get(key), JSON.stringify(retained));
  assert.equal(await get(otherKey), otherDraft);
  assert.equal(await get(assignmentKey), sources);
  assert.equal(await realm.f.db.localMigrationItem.count({ where: { migrationId: applied.migrationId } }), 1);
  assert.deepEqual((await expectStatus(await read(learner, newerApi))).draft.responses, newerResponses);

  const student = await newDevice(learnerEmail, 'student', { width: 390, height: 844 });
  const workPage = '/dashboard/class/' + classId + '?' + new URLSearchParams({ assignment: exact.id, submission: start.id });
  const production = await student.page.request.get('http://127.0.0.1:' + apiPort + workPage);
  assert.equal(production.status(), 200);
  assert.equal(production.headers()['x-visionary-revision'], commit);
  assert.match(production.headers()['cache-control'], /no-store/);
  const html = markup(await production.text());
  for (const answer of responses) assert.ok(html.includes(answer.text));
  assert.equal(await student.page.evaluate(key => localStorage.getItem(key), key), null);
  await student.page.goto(base + workPage);
  await text(student.page, responses[0].text).waitFor();
  await student.page.screenshot({ path: join(evidence, 'restored-written-classwork.png'), animations: 'disabled' });
  await button(student.page, 'Respond').click();
  const targetQuestion = checks[1];
  const field = student.page.getByRole('textbox', { name: targetQuestion.prompt, exact: true });
  const expanded = responses[1].text + '\nBoth models use the same length and the same number of parts.'.repeat(12);
  await field.fill(expanded);
  const writePosition = student.page.waitForResponse(reply => {
    if (!reply.url().endsWith(workApi + '/draft') || reply.request().method() !== 'POST') return false;
    const position = reply.request().postDataJSON().responsePosition;
    return position?.questionId === targetQuestion.id && position.start === 5 && position.end === 13;
  });
  await field.evaluate(node => {
    node.setSelectionRange(5, 13, 'backward');
    node.scrollTop = 67;
    document.dispatchEvent(new Event('selectionchange'));
    node.dispatchEvent(new Event('scroll'));
  });
  const positionResponse = await writePosition;
  const positionCommand = positionResponse.request().postDataJSON();
  const position = positionCommand.responsePosition;
  const positionReceipt = await expectStatus(positionResponse);
  assert.equal(position.direction, 'backward');
  assert.ok(position.scrollTop > 0 && Number.isInteger(position.anchorOffset));
  const updatedResponses = [responses[0], { ...responses[1], text: expanded }];
  const written = (await expectStatus(await read(learner, workApi))).draft;
  assert.equal(written.revision, positionReceipt.revision);
  assert.deepEqual(written.responses, updatedResponses);
  assert.deepEqual(written.responsePosition, position);
  assert.equal(written.editorPosition, null);
  const commandPath = pathFor(learner, workApi + '/draft');
  const replayed = await expectStatus(await request(student.page, commandPath, learner.uid, positionCommand));
  assert.deepEqual(replayed, positionReceipt);
  await expectStatus(await request(student.page, commandPath, learner.uid, { ...positionCommand, responsePosition: { ...position, start: 4 } }), 409);
  const subsequent = { ...positionCommand, commandId: randomUUID(), expectedRevision: written.revision };
  await expectStatus(await request(student.page, commandPath, learner.uid,
    { ...subsequent, responsePosition: { ...position, end: expanded.length + 1 } }), 400);
  await expectStatus(await request(student.page, commandPath, learner.uid,
    { ...subsequent, responsePosition: { ...position, questionId: randomUUID(), start: 0, end: 0 } }), 409);
  assert.deepEqual((await expectStatus(await read(learner, workApi))).draft, written);

  const reopened = await newDevice(learnerEmail, 'student', { width: 390, height: 844 });
  const positionDocument = await confirmWrittenPosition(reopened, workPage, targetQuestion.prompt, expanded, position);
  await reopened.page.screenshot({ path: join(evidence, 'written-response-position.png'), animations: 'disabled' });
  await button(reopened.page, 'Review').click();
  await button(reopened.page, 'Submit response').click();
  const submitted = reopened.page.waitForResponse(reply => reply.url().endsWith(workApi + '/revisions'));
  await button(reopened.page.getByRole('dialog', { name: 'Submit this response?', exact: true }), 'Confirm').click();
  await expectStatus(await submitted);
  const sent = await expectStatus(await read(teacher, workApi));
  assert.deepEqual(sent.history[0].responses, updatedResponses);
  assert.ok(!JSON.stringify(sent).includes('responsePosition'));
  const feedback = 'Describe what would change if the two wholes were different sizes.';
  const reviewDraft = await write(teacher, workApi + '/reviews', { expectedRevision: 0, submissionRevision: 1, feedback, points: null });
  await write(teacher, workApi + '/return', { expectedRevision: reviewDraft.revision, submissionRevision: 1 });
  const returned = await expectStatus(await read(learner, workApi));
  assert.equal(returned.draft.step, 'revise');
  assert.deepEqual(returned.draft.responsePosition, position);
  assert.deepEqual(returned.history[0].responses, updatedResponses);
  assert.equal(returned.history[0].review.feedback, feedback);
  await reopened.page.goto(base + '/dashboard/home', { waitUntil: 'domcontentloaded' });
  const resume = await reopened.page.getByRole('link', { name: 'Continue classwork', exact: true }).getAttribute('href');
  const resumed = new URL(resume, base);
  assert.equal(resumed.searchParams.get('submission'), start.id);
  assert.equal(resumed.searchParams.get('step'), 'revise');
  const returnedDocument = await confirmWrittenPosition(reopened, resumed.pathname + resumed.search, targetQuestion.prompt, expanded, position, feedback);
  await reopened.page.screenshot({ path: join(evidence, 'returned-written-response-position.png'), animations: 'disabled' });
  await reopened.page.context().close();

  const readyToAdopt = (await expectStatus(await read(learner, newerApi))).draft;
  const oldPosition = { questionId: checks[0].id, start: 2, end: 6, direction: 'forward', scrollTop: 0, anchorOffset: null };
  const carriedPosition = await write(learner, newerApi + '/draft',
    { expectedRevision: readyToAdopt.revision, answer: '', step: 'respond', responses: newerResponses, responsePosition: oldPosition });
  const newerPath = '/assignments/' + newer.id;
  const previous = (await expectStatus(await read(teacher, newerPath))).draft;
  const edited = await write(teacher, newerPath + '/draft', { expectedRevision: previous.revision, title: newer.title, instructions,
    maxPoints: 10, checks: [{ ...checks[0], prompt: 'How can a single whole be represented?' }, checks[1]] });
  await write(teacher, newerPath + '/publish', { expectedRevision: edited.revision });
  assert.deepEqual((await expectStatus(await read(learner, newerApi))).draft.responsePosition, oldPosition);
  await write(learner, newerApi + '/adopt', { expectedRevision: carriedPosition.revision });
  const adopted = await expectStatus(await read(learner, newerApi));
  assert.equal(adopted.assignment.version, 2);
  assert.equal(adopted.draft.responsePosition, undefined);
  assert.deepEqual(adopted.earlierResponseDraft.responses, newerResponses);
  proof.writtenPosition = { positionDocument, returnedDocument, learnerRevision: written.revision,
    returnedStep: returned.draft.step, adoptedVersion: adopted.assignment.version };
  note('The written editor restored the selected question, text selection and scroll after a fresh sign-in and after the teacher returned the work. An adopted assignment with a changed question kept its earlier answer and cleared the old position.');

  const digest = value => 'sha256:' + createHash('sha256').update(JSON.stringify(value)).digest('hex');
  const wrongRecord = { ...expected, id: changed.id, writtenSourceFingerprint: digest([
    changed.id, classId, teacher.uid, changed.title, instructions, 10, earlierChanged.checks.map(({ id, prompt }) => [id, prompt]),
  ]) };
  const target = { sourceWorkspaceId: uid + ':student', targetWorkspaceId: workspaceId, role: 'student' };
  const batches = [{ batchIndex: 0, digest: digest([wrongRecord]), count: 1, kind: 'classworkDrafts' }];
  const sourceDigest = digest([1, uid, target, batches]);
  const begin = await expectStatus(await request(page, transfer + '/sessions', uid, { version: 1, commandId: randomUUID(),
    sourcePersonId: uid, sourceDigest, targets: [target], batches }), 201);
  await expectStatus(await request(page, transfer + '/' + begin.migrationId + '/batches', uid, { version: 1, commandId: randomUUID(),
    batchIndex: 0, sourceDigest, sourceWorkspaceId: target.sourceWorkspaceId, targetWorkspaceId: workspaceId,
    records: { classworkDrafts: [wrongRecord] } }), 409);
  assert.equal(await realm.f.db.classroomSubmission.count({ where: { assignmentId: changed.id, learnerUid: uid } }), 0);
  assert.equal(await get(key), JSON.stringify(retained));
  proof.writtenTransfer = { answers: responses.length, keptDeviceDrafts: Object.keys(retained).length, publishedVersion: 1,
    documentRequestId: production.headers()['x-request-id'], existingDraftRevision: saved.draft.revision };
  await student.page.context().close();
  note('The earlier written answers matched the exact published questions, survived a lost transfer response, and opened privately in the first document of a fresh sign-in. A changed local snapshot, conflicting sources, a different published question and newer server work kept their device drafts. The teacher received the typed answers only after the learner submitted them.');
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
  await verifyPreparationTransfer({ teacher, teacherEmail, learner, learnerEmail, other, classId: home.id });
  await verifyWrittenResponseTransfer({ teacher, learner, learnerEmail, other, classId: home.id });
  await verifySavedLessonTransfer(teacher, teacherEmail, other);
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
