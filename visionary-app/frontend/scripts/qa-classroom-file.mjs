// End-to-end regression. Only a disposable loopback database and emulated
// identities may be used. No accounts, links or browser storage are exported.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { startCurriculumRealm } from './curriculum-realm.mjs';
import { liveIdentity, loginViaUi } from './qa-session.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const databaseUrl = process.env.DATA_TEST_DATABASE_URL;
assert.ok(databaseUrl && ['127.0.0.1', 'localhost'].includes(new URL(databaseUrl).hostname) &&
  new URL(databaseUrl).pathname === '/visionary_data_test_kan42', 'Use a disposable loopback database.');
const workDir = await mkdtemp(join(tmpdir(), 'visionary-file-classwork-'));
const evidence = join(root, 'artifacts/research/visionary-file/classwork');
await mkdir(evidence, { recursive: true });
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
const report = { revision: git('rev-parse', 'HEAD'), dirty: !!git('status', '--porcelain', '--', 'frontend/src', 'backend/upstream/backend/src', 'frontend/scripts/qa-classroom-file.mjs'),
  environment: 'Local PostgreSQL, Firebase emulators, local private storage, Edge desktop and emulated touch',
  checks: [], captures: [], passed: false };
const note = check => { report.checks.push(check); console.log(check); };
const password = 'Class-' + randomBytes(18).toString('hex');
const offset = Number(process.env.CLASSWORK_FILE_OFFSET ?? 155);
assert.ok(Number.isSafeInteger(offset) && offset >= 0 && offset < 1000);
const base = 'http://127.0.0.1:' + (4320 + offset);
const button = (page, name) => page.getByRole('button', { name, exact: true });
const worksheet = 'Linear equations · Solve 3x + 4 = 19.';
const name = 'Private working title.txt';
const label = 'Practice worksheet';
let realm, browser;

async function capture(page, file) {
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: join(evidence, file), animations: 'disabled' });
  report.captures.push(file);
}
async function request({ page, uid }, path, data, status = 200) {
  const headers = { Accept: 'application/json', 'X-Visionary-Account': uid };
  const response = data === undefined ? await page.request.get(base + path, { headers }) :
    await page.request.post(base + path, { headers: { ...headers, Origin: base,
      'X-CSRF-Token': (await (await page.request.get(base + '/api/auth/csrf')).json()).token }, data });
  assert.equal(response.status(), status, 'HTTP ' + response.status() + ' at ' + path.split('?')[0].replace(/[\da-f-]{36}/g, '[id]'));
  return response.json();
}
const read = (actor, path, status) => request(actor, actor.root + path, undefined, status);
const write = (actor, path, fields = {}, status = 200) => request(actor, actor.root + path, {
  version: 1, commandId: randomUUID(), ...fields,
}, status);

async function signIn(role, fullName, touch = false) {
  const uid = randomUUID();
  const email = uid + '@example.test';
  await realm.admin.createUser({ uid, email, password, emailVerified: true });
  const page = await browser.newPage({ reducedMotion: 'reduce', hasTouch: touch,
    viewport: touch ? { width: 390, height: 844 } : { width: 1440, height: 940 } });
  page.setDefaultTimeout(20000);
  const actor = { uid, email, page };
  await loginViaUi(page, base, { email, password });
  await request(actor, '/api/auth/onboarding', { full_name: fullName, age_band: 'adult', identity: role,
    preferred_language: 'en', medium: 'English', board: 'CBSE',
    ...(role === 'teacher' ? { teacher_category: 'school', teacher_role: 'subject_teacher' }
      : { education_stage: 'school', grade_level: 'Class 9' }) }, 201);
  await request(actor, '/api/auth/onboarding/introduction', {}, 201);
  await request(actor, '/api/account/workspace/provision', { commandId: randomUUID(), payload: { source: 'manual' } }, 201);
  await page.goto(base + '/dashboard/home', { waitUntil: 'domcontentloaded' });
  await page.locator('.workspace-shell').waitFor();
  const me = await liveIdentity(page);
  assert.equal(me.personId, uid);
  assert.equal(me.role, role);
  assert.ok(me.workspaceId);
  return { ...actor, root: '/api/workspaces/' + me.workspaceId };
}

async function upload(page) {
  await page.locator('.workspace-apps-trigger').click();
  await page.getByRole('menuitem', { name: 'File', exact: true }).click();
  await page.locator('.files-new-button').click();
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'), page.getByRole('menuitem', { name: 'Upload file', exact: true }).click(),
  ]);
  await chooser.setFiles({ name, mimeType: 'text/plain', buffer: Buffer.from(worksheet) });
  await page.locator('.files-row-name').filter({ hasText: name }).waitFor();
}

async function exercise(teacher, student, outsider) {
  const tp = teacher.page, sp = student.page;
  const { id: classId } = await write(teacher, '/classes', { name: 'Class 9 Mathematics', subject: 'Mathematics' });
  const room = '/classes/' + classId;
  const { classroom } = await read(teacher, room);
  await write(student, '/classes/join', { code: classroom.joinCode });
  assert.equal((await read(teacher, room + '/roster')).items.length, 0);
  const pending = await read(teacher, room + '/join-requests');
  assert.equal(pending.items.length, 1);
  assert.equal((await write(teacher, room + '/join-requests', { enrollmentIds: [pending.items[0].enrollmentId] })).approved, 1);
  const draft = { title: 'Linear Equations', instructions: 'Solve the worksheet and show your reasoning.', maxPoints: 10 };
  const { id: assignmentId } = await write(teacher, room + '/assignments', draft);
  const assignment = '/assignments/' + assignmentId;
  const originalRoute = base + '/dashboard/class/' + classId + '?tab=assignments&assignment=' + assignmentId;
  await upload(tp);
  const { items: [file] } = await read(teacher, '/files?view=home&type=file');
  assert.equal(file.name, name);
  const filePath = '/files/items/' + file.id;
  const access = room + '/roster?file=' + file.id;
  const uses = '/classes/file-assignments?file=' + file.id;
  const reference = { classId, className: classroom.name, assignmentId, title: draft.title,
    draft: true, published: false, scheduled: false };
  assert.deepEqual((await read(teacher, uses)).items, []);
  await read(teacher, uses + '&role=teacher', 400);
  await read(teacher, '/classes/file-assignments?file=https://example.test/', 400);
  await read(teacher, '/classes/file-assignments?file=' + randomUUID(), 404);
  await read(student, uses, 404);
  await read(outsider, uses, 404);
  const original = { kind: 'file', title: label, content: file.id };
  const materials = [original];
  const enrollment = (await read(teacher, access)).items[0];
  assert.equal(enrollment.canOpen, false);
  assert.deepEqual(Object.keys(enrollment).sort(), ['canOpen', 'enrollmentId', 'name']);
  await read(student, access, 404);
  await read(outsider, access, 404);
  await read(outsider, assignment, 404);
  await write(teacher, room + '/assignments', { ...draft, materials: [{ ...original, content: 'https://example.test/' }] }, 400);
  await write(teacher, room + '/assignments', { ...draft, materials: [{ ...original, content: randomUUID() }] }, 409);
  note('The teacher uploaded through Connect. Only approved enrollments appeared in the File access check. Forged IDs and URLs were rejected.');

  await tp.goto(originalRoute);
  await button(tp, 'From File').click();
  const picker = tp.locator('dialog.v-material-sheet[open]');
  await picker.getByText(name, { exact: true }).click();
  await picker.getByText('Students with access · 0 of 1').waitFor();
  const manageAccess = picker.getByRole('link', { name: /Manage access/ });
  assert.equal(await manageAccess.getAttribute('href'), '/dashboard/files?item=' + file.id + '&share=1');
  assert.equal(await manageAccess.getAttribute('target'), '_blank');
  await picker.getByText('Who can open it?').click();
  await picker.getByText('Needs access', { exact: true }).waitFor();
  await capture(tp, '01-teacher-before-sharing.png');
  const desktop = tp.viewportSize();
  await tp.setViewportSize({ width: 320, height: 740 });
  await capture(tp, '01b-teacher-compact.png');
  assert.ok(await picker.evaluate(sheet => sheet.scrollWidth <= sheet.clientWidth), 'Picker overflow at 320 px');
  const attach = await button(picker, 'Attach original').boundingBox();
  assert.ok(attach && attach.y >= 0 && attach.y + attach.height <= 740, 'Primary action must stay visible on a narrow screen');
  await tp.setViewportSize(desktop);
  await button(picker, 'Review copy').press('Enter');
  assert.equal(await picker.getByLabel('Document text').inputValue(), worksheet);
  await button(picker, 'Back').press('Enter');
  await picker.getByLabel('Label for students').fill(label);
  const [saved] = await Promise.all([
    tp.waitForResponse(r => new URL(r.url()).pathname === teacher.root + assignment + '/draft' && r.request().method() === 'POST'),
    button(picker, 'Attach original').click(),
  ]);
  assert.equal(saved.status(), 200);
  await picker.waitFor({ state: 'hidden' });
  await tp.getByText('Saved to your account', { exact: true }).waitFor();
  const { draft: savedDraft } = await read(teacher, assignment);
  assert.deepEqual(savedDraft.materials, materials);
  assert.deepEqual((await read(teacher, uses)).items, [reference]);
  assert.equal((await read(teacher, filePath + '/shares')).shares.length, 0);
  await read(student, filePath, 404);
  note('The teacher reviewed the separate text copy, went back and attached the original. The saved draft contained only the classroom label and immutable File ID. The student still lacked access.');

  const expectedRevision = savedDraft.revision;
  await write(teacher, filePath + '/trash', {}, 201);
  await read(teacher, access, 409);
  await read(teacher, uses, 404);
  await write(teacher, assignment + '/draft', { ...draft, materials, expectedRevision }, 409);
  await write(teacher, assignment + '/publish', { expectedRevision }, 409);
  await read(student, assignment, 404);
  await write(teacher, filePath + '/restore', {}, 201);
  note('Trashing the original blocked the audience check, saving and publishing until the teacher restored it.');

  const [permissions] = await Promise.all([
    tp.context().waitForEvent('page'), tp.getByRole('link', { name: /Manage access/ }).click(),
  ]);
  const grant = permissions.getByRole('dialog').locator('.files-share-form');
  await grant.getByLabel('Share with a person').waitFor();
  assert.equal(new URL(permissions.url()).searchParams.get('item'), file.id);
  assert.equal(await grant.getByRole('combobox', { name: 'Access', exact: true }).inputValue(), 'viewer');
  await grant.getByLabel('Share with a person').fill(student.email);
  await button(grant, 'Share').click();
  await permissions.getByText(student.email, { exact: true }).waitFor();
  await permissions.close();
  await tp.bringToFront();
  assert.equal(tp.url(), originalRoute);
  assert.deepEqual((await read(teacher, assignment)).draft.materials, materials);
  const { shares } = await read(teacher, filePath + '/shares');
  assert.equal(shares.length, 1);
  assert.equal(shares[0].capability, 'viewer');
  assert.equal(shares[0].recipientEmail, student.email);
  await button(tp, 'Check access again').click();
  await tp.getByText('Students with access · 1 of 1').waitFor();
  await tp.getByText('Who can open it?').click();
  await tp.getByText('Can open', { exact: true }).waitFor();
  await capture(tp, '02-teacher-after-sharing.png');
  const [rechecked] = await Promise.all([
    tp.waitForResponse(r => r.url() === base + teacher.root + access && r.request().method() === 'GET'),
    button(tp, 'Publish version').click(),
  ]);
  assert.equal(rechecked.status(), 200);
  const confirm = tp.getByRole('dialog', { name: 'Publish assignment version?' });
  await confirm.getByText('Publishing does not grant access to the original files.').waitFor();
  await confirm.getByText(label, { exact: true }).waitFor();
  await confirm.getByText('Students with access · 1 of 1').waitFor();
  await capture(tp, '02b-teacher-publication.png');
  await button(confirm, 'Publish').click();
  await tp.getByText('Published version 1', { exact: true }).first().waitFor();
  const enrolled = await read(student, assignment);
  assert.deepEqual(enrolled.published.materials, materials);
  const publishedUse = { ...reference, draft: false, published: true };
  assert.deepEqual((await read(teacher, uses)).items, [publishedUse]);
  await read(student, uses, 404);
  await request(student, teacher.root + uses, undefined, 404);
  assert.ok(!JSON.stringify(enrolled).includes(name));
  assert.ok(!JSON.stringify(enrolled).includes(worksheet));
  assert.deepEqual((await read(teacher, filePath + '/shares')).shares, shares);
  await read(outsider, assignment, 404);
  await read(outsider, filePath, 404);
  note('Manage access opened the original in a new tab. A viewer grant changed the teacher’s audience check without losing the draft. Publication exposed no private filename or file bytes and changed no grants. The unrelated account was denied.');

  await sp.goto(originalRoute);
  const open = sp.getByRole('link', { name: /Practice worksheet.*Open original in Visionary File/ });
  await open.waitFor();
  assert.equal(await open.getAttribute('href'), '/dashboard/files?item=' + file.id);
  await capture(sp, '03-student-attachment.png');
  await open.tap();
  const preview = sp.locator('.files-preview-text').filter({ hasText: worksheet });
  await preview.first().waitFor();
  assert.equal(new URL(sp.url()).searchParams.get('item'), file.id);
  await capture(sp, '04-student-file.png');
  await sp.reload();
  await preview.first().waitFor();
  await sp.locator('.workspace-apps-trigger').tap();
  await sp.getByRole('menuitem', { name: 'Back to Classes', exact: true }).tap();
  await sp.waitForURL(originalRoute);
  await open.waitFor();
  await sp.locator('.workspace-apps-trigger').tap();
  await sp.getByRole('menuitem', { name: 'File', exact: true }).tap();
  await preview.first().waitFor();
  assert.equal(new URL(sp.url()).searchParams.get('item'), file.id);
  await sp.locator('.workspace-apps-trigger').tap();
  await sp.getByRole('menuitem', { name: 'Back to Classes', exact: true }).tap();
  await sp.waitForURL(originalRoute);
  await open.waitFor();
  note('A student opened the exact original from a 390 px touch session, refreshed, returned to the same assignment, resumed the original through Connect and returned again.');

  await write(teacher, filePath + '/shares/' + shares[0].id + '/revoke', {}, 201);
  assert.equal((await read(teacher, access)).items[0].canOpen, false);
  await read(student, filePath + '/content', 404);
  await Promise.all([sp.waitForResponse(r => new URL(r.url()).pathname === student.root + filePath && r.status() === 404), open.tap()]);
  await sp.getByText('This item is no longer available.', { exact: true }).first().waitFor();
  assert.equal(await sp.getByText(worksheet).count(), 0);
  assert.equal(await sp.getByText(name, { exact: true }).count(), 0);
  await capture(sp, '05-student-after-revocation.png');
  await write(teacher, room + '/roster/' + enrollment.enrollmentId + '/revoke');
  assert.equal((await read(teacher, access)).items.length, 0);
  await read(student, assignment, 404);
  note('After File revocation the access check, content request and attachment open agreed. Removing enrollment also denied the assignment itself.');

  const otherTeacher = await signIn('teacher', 'Other teacher');
  await write(teacher, filePath + '/shares', { email: otherTeacher.email, capability: 'viewer' }, 201);
  assert.equal((await read(otherTeacher, filePath)).item.id, file.id);
  await read(otherTeacher, uses, 404);
  await request(otherTeacher, teacher.root + uses, undefined, 404);
  const edit = await write(teacher, assignment + '/draft', { ...draft, materials, title: 'Updated title', expectedRevision });
  assert.deepEqual((await read(teacher, uses)).items, [{ ...publishedUse, draft: true, title: 'Updated title' }]);
  const detached = await write(teacher, assignment + '/draft', { ...draft, expectedRevision: edit.revision,
    title: 'Detached', materials: [{ kind: 'note', title: label, content: file.id }] });
  assert.deepEqual((await read(teacher, uses)).items, [publishedUse]);
  await write(teacher, assignment + '/publish', { expectedRevision: detached.revision });
  assert.deepEqual((await read(teacher, uses)).items, []);
  note('Only the owning teacher saw current assignment links. Another teacher with File view access was denied. Detaching the draft preserved the published link until republication. A matching note and an old version were excluded.');

  const scheduled = await write(teacher, room + '/assignments', { ...draft, materials,
    plan: { recipients: [], topic: '', dueTime: null, releaseAt: new Date(Date.now() + 86400000).toISOString() } });
  await write(teacher, '/assignments/' + scheduled.id + '/publish', { expectedRevision: scheduled.revision });
  assert.deepEqual((await read(teacher, uses)).items, [{ ...publishedUse, assignmentId: scheduled.id, scheduled: true }]);
  const ids = [scheduled.id];
  for (let i = 1; i <= 20; i++) {
    ids.push((await write(teacher, room + '/assignments', { ...draft, materials, title: 'Assignment ' + i })).id);
  }
  const firstPage = await read(teacher, uses);
  assert.equal(firstPage.nextAfter, firstPage.items[19].assignmentId);
  const lastPage = await read(teacher, uses + '&after=' + firstPage.nextAfter);
  assert.equal(lastPage.nextAfter, null);
  assert.deepEqual([...firstPage.items, ...lastPage.items].map(row => row.assignmentId), ids.sort());
  await write(teacher, room + '/manage', { action: 'archive', expectedRevision: classroom.managementRevision });
  assert.deepEqual((await read(teacher, uses)).items, []);
  note('The scheduled publication and twenty drafts paginated without repeats. Archiving the class removed the links.');
}

try {
  Object.assign(process.env, { DATA_CLASSROOM_ENABLED: 'true', DATA_WORKSPACE_SETTINGS_ENABLED: 'true' });
  realm = await startCurriculumRealm({ root, workDir, databaseUrl, note, config: {
    base, apiPort: 3120 + offset, hubPort: 44320 + offset,
    authHost: '127.0.0.1:' + (59320 + offset), firestoreHost: '127.0.0.1:' + (58320 + offset),
    isolatedFrontendBuild: true, syntheticFiles: true, productionDocumentsCommit: report.revision,
  } });
  browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--no-proxy-server'] });
  const teacher = await signIn('teacher', 'Class teacher');
  const student = await signIn('student', 'Class student', true);
  const outsider = await signIn('student', 'Other student');
  await exercise(teacher, student, outsider);
  report.passed = true;
} finally {
  await writeFile(join(evidence, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  await browser?.close();
  await realm?.close();
  await rm(workDir, { recursive: true, force: true });
}
