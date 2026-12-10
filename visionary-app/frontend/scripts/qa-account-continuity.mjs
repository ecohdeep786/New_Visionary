import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { startCurriculumRealm } from './curriculum-realm.mjs';
import { liveIdentity, loginViaUi } from './qa-session.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const databaseUrl = process.env.DATA_TEST_DATABASE_URL;
assert.ok(databaseUrl, 'Use the disposable PostgreSQL test database.');
const workDir = await mkdtemp(join(tmpdir(), 'visionary-account-continuity-'));
const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
const proof = { commit, environment: 'Compiled SSR with disposable PostgreSQL and Firebase emulators', assertions: [], passed: false };
const note = value => { proof.assertions.push(value); console.log(value); };
const listeners = await Promise.all(Array.from({ length: 5 }, async () => {
  const listener = createServer();
  await new Promise((resolve, reject) => listener.once('error', reject).listen(0, '127.0.0.1', resolve));
  return listener;
}));
const [pagePort, apiPort, authPort, firestorePort, hubPort] = listeners.map(listener => listener.address().port);
await Promise.all(listeners.map(listener => new Promise(resolve => listener.close(resolve))));
const base = 'http://127.0.0.1:' + pagePort;
const password = 'Account-' + randomBytes(16).toString('hex');
const inbox = '/api/account/notifications';
const caseApi = '/api/account/support/cases';
const preference = '/api/account/preferences';
const notifications = '/dashboard/notifications?filter=all';
const settings = '/dashboard/settings';
const mac = { viewport: { width: 390, height: 844 },
  userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36' };
let realm, browser;

async function request(device, path, data, { status = 200, method = 'POST' } = {}) {
  const { page, uid } = device;
  const headers = { Accept: 'application/json', 'X-Visionary-Account': uid };
  const response = data === undefined ? await page.request.get(base + path, { headers }) : await page.request.fetch(base + path, {
    method, headers: { ...headers, Origin: base, 'X-CSRF-Token': (await (await page.request.get(base + '/api/auth/csrf')).json()).token }, data,
  });
  const body = await response.json();
  assert.equal(response.status(), status, path + ' ' + (body.message ?? ''));
  return body;
}
const command = (device, path, data = {}) => request(device, path, { version: 1, commandId: randomUUID(), ...data });
const classroom = (device, path, data) => command(device, '/api/workspaces/' + device.workspaceId + path, data);
const button = (page, name) => page.getByRole('button', { name, exact: true });
const heading = (page, name) => page.getByRole('heading', { name, exact: true });
const replyInput = page => page.getByRole('textbox', { name: 'Reply', exact: true });

async function signIn({ email, uid }, options) {
  const context = await browser.newContext(options);
  const page = await context.newPage();
  const hydrationErrors = [];
  const watch = message => {
    if (/hydration|react error #(?:418|423|425)/i.test(message)) hydrationErrors.push(message);
  };
  page.on('pageerror', error => watch(error.message));
  page.on('console', entry => { if (entry.type() === 'error') watch(entry.text()); });
  await loginViaUi(page, base, { email, password });
  return { email, uid, page, hydrationErrors };
}

async function account(role) {
  const uid = randomUUID();
  const email = uid + '@example.test';
  await realm.admin.createUser({ uid, email, password, emailVerified: true });
  const actor = await signIn({ email, uid });
  await request(actor, '/api/auth/onboarding', { full_name: 'Continuity ' + role, identity: role,
    age_band: 'adult', preferred_language: 'en', medium: 'English',
    ...(role === 'student' ? { education_stage: 'school', board: 'CBSE', grade_level: 'Class 9' }
      : { teacher_category: 'school', board: 'CBSE', teacher_role: 'subject_teacher' }) }, { status: 201 });
  await request(actor, '/api/auth/onboarding/introduction', {}, { status: 201 });
  await request(actor, '/api/account/workspace/provision', { commandId: randomUUID(), payload: { source: 'manual' } }, { status: 201 });
  await actor.page.goto(base + '/dashboard/home', { waitUntil: 'domcontentloaded' });
  await actor.page.locator('.workspace-shell').waitFor();
  const identity = await liveIdentity(actor.page);
  assert.equal(identity.personId, uid);
  return { ...actor, workspaceId: identity.workspaceId, workspaceName: identity.workspaceName };
}

async function document(page, path) {
  const response = await page.request.get('http://127.0.0.1:' + apiPort + path);
  assert.equal(response.status(), 200, path);
  assert.equal(response.headers()['x-visionary-revision'], commit);
  assert.match(response.headers()['cache-control'], /no-store/);
  return (await response.text()).replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
}

async function posted(page, path, action, method = 'POST') {
  const pending = page.waitForResponse(response =>
    new URL(response.url()).pathname === path && response.request().method() === method);
  await action();
  const response = await pending;
  const body = await response.json();
  assert.equal(response.status(), 200, path + ' ' + (body.message ?? ''));
  return { body, command: response.request().postDataJSON(), requestId: response.headers()['x-request-id'] };
}

async function verifyNotification(teacher, learner, alternate) {
  const { page } = teacher;
  const classTitle = 'Continuity class';
  const assignmentTitle = 'Explain the daily measurement';
  const privateAnswer = 'The reading went up by three units.';
  const baseline = await request(teacher, inbox + '/summary');
  const classroomRecord = await classroom(teacher, '/classes', { name: classTitle, subject: 'Physics' });
  const { classroom: created } = await request(teacher, '/api/workspaces/' + teacher.workspaceId + '/classes/' + classroomRecord.id);
  await classroom(learner, '/classes/join', { code: created.joinCode });
  const assignment = await classroom(teacher, '/classes/' + classroomRecord.id + '/assignments',
    { title: assignmentTitle, instructions: 'Explain your measurement.', maxPoints: 10 });
  await classroom(teacher, '/assignments/' + assignment.id + '/publish', { expectedRevision: assignment.revision });
  const submission = await classroom(learner, '/assignments/' + assignment.id + '/submissions');
  const draft = await classroom(learner, '/submissions/' + submission.id + '/draft',
    { expectedRevision: 1, answer: privateAnswer, step: 'review' });
  await classroom(learner, '/submissions/' + submission.id + '/revisions', { expectedRevision: draft.revision });

  const currentPreference = await request(teacher, preference);
  await request(teacher, preference, { version: 1, commandId: randomUUID(), expectedRevision: currentPreference.revision,
    payload: { lastWorkspaceId: alternate } }, { method: 'PATCH' });
  const second = await signIn(teacher, mac);
  for (const session of [teacher, second]) {
    const markup = await document(session.page, notifications);
    assert.ok(markup.includes(assignmentTitle) && !markup.includes(privateAnswer));
    assert.match(markup, /Ctrl K/);
    await session.page.goto(base + notifications, { waitUntil: 'domcontentloaded' });
    await session.page.getByRole('link', { name: 'Notifications · ' + (baseline.unread + 1) + ' unread', exact: true }).waitFor();
  }
  await second.page.waitForFunction(() => document.querySelector('.workspace-search-shortcut')?.textContent === '⌘K');
  for (const session of [teacher, second]) {
    await session.page.locator('.workspace-switcher').getByText('Shared continuity workspace', { exact: true }).waitFor();
  }
  const { items } = await request(teacher, inbox + '?filter=all');
  const matching = items.filter(item => item.assignmentTitle === assignmentTitle);
  assert.equal(matching.length, 1);
  const [item] = matching;
  assert.equal(item.readAt, null);
  await request(learner, inbox + '/' + item.id + '/read', { version: 1, commandId: randomUUID() }, { status: 404 });
  const open = button(page, 'Open assignment · ' + assignmentTitle);
  const marked = await posted(page, inbox + '/' + item.id + '/read', () => open.click());
  await page.waitForURL(base + item.href);
  const destination = new URL(page.url());
  assert.equal(destination.searchParams.get('submission'), submission.id);
  assert.equal(destination.searchParams.get('assignment'), assignment.id);
  await page.locator('.workspace-switcher').getByText(teacher.workspaceName, { exact: true }).waitFor();
  assert.equal((await request(teacher, preference)).lastWorkspaceId, teacher.workspaceId);
  await second.page.getByRole('listitem').filter({ has: heading(second.page, assignmentTitle) })
    .getByText('Assignment submitted', { exact: true }).waitFor({ timeout: 24000 });
  assert.equal((await request(second, inbox + '/summary')).unread, baseline.unread);
  proof.notification = { kind: item.kind, markRequestId: marked.requestId, submissionId: submission.id };
  note('An actual learner submission reached both teacher sessions. Opening it switched to the owning workspace and exact submission, and the second session updated its unread count.');
  return second;
}

async function verifySupport(teacher, second, outsider) {
  const { page } = teacher;
  const subject = 'Check my account continuity';
  const detail = 'I am checking the workspace where the assignment opened.';
  const reply = 'I verified the saved assignment in the original workspace.';
  await page.goto(base + '/dashboard/support?new=1', { waitUntil: 'domcontentloaded' });
  await page.getByLabel('Subject', { exact: true }).fill(subject);
  await page.getByRole('textbox', { name: 'Describe what happened', exact: true }).fill(detail);
  await page.getByText('Saved to your account', { exact: true }).waitFor();
  const opened = await posted(page, caseApi, () => button(page, 'Create case').click());
  const path = caseApi + '/' + opened.body.id;
  const route = '/dashboard/support?case=' + opened.body.id;
  await heading(page, subject).waitFor();
  await replyInput(page).fill(reply);
  await page.getByText('Saved to your account', { exact: true }).waitFor();
  assert.match(await document(second.page, route), /I verified the saved assignment in the original workspace\./);
  await second.page.goto(base + route, { waitUntil: 'domcontentloaded' });
  assert.equal(await replyInput(second.page).inputValue(), reply);
  await request(outsider, path, undefined, { status: 404 });

  let first;
  await page.route(url => url.pathname === path + '/messages', async route => {
    const written = await route.fetch();
    assert.equal(written.status(), 200);
    first = { body: await written.json(), command: route.request().postDataJSON() };
    await route.abort('failed');
  }, { times: 1 });
  await button(page, 'Send reply').click();
  await button(page, 'Retry sending reply').waitFor();
  assert.ok(first);
  await page.getByRole('region', { name: 'Messages', exact: true }).getByText(reply, { exact: true }).waitFor({ timeout: 24000 });
  await page.waitForFunction(() => document.querySelector('#support-case-reply')?.value === '');
  const newerDraft = 'A new, unsent follow-up from the second sign-in.';
  await second.page.waitForFunction(() => document.querySelector('#support-case-reply')?.value === '');
  const newer = await posted(second.page, path + '/draft', () => replyInput(second.page).fill(newerDraft));
  assert.equal(newer.command.text, newerDraft);
  await second.page.getByText('Saved to your account', { exact: true }).waitFor();
  const recovered = await posted(page, path + '/messages', () => button(page, 'Retry sending reply').click());
  assert.deepEqual(recovered.command, first.command);
  assert.deepEqual(recovered.body, first.body);
  await button(page, 'Retry sending reply').waitFor({ state: 'hidden' });
  const thread = await request(second, path);
  assert.deepEqual(thread.items.map(item => item.body), [detail, reply]);
  assert.equal(thread.draft.value.text, newerDraft);
  proof.support = { caseId: opened.body.id, replySequence: recovered.body.sequence, replayRequestId: recovered.requestId };
  note('Support restored the unsent reply in a fresh document. After the response dropped and the composer cleared, retry confirmed the original message and preserved the newer unsent draft.');
}

async function verifyProfile(teacher, outsider) {
  const profileRoute = '/dashboard/profile';
  const profileApi = '/api/auth/profile';
  const { page } = teacher;
  const name = 'Continuity teacher draft';
  await page.goto(base + profileRoute, { waitUntil: 'domcontentloaded' });
  const stage = await posted(page, profileApi, () => page.locator('#connected-display-name').fill(name), 'PATCH');
  assert.equal(stage.body.full_name, 'Continuity teacher');
  assert.equal(stage.body.display_name_draft.value.name, name);
  await page.locator('.settings-profile-form').getByText('Saved to your account', { exact: true }).waitFor();

  const fresh = await signIn(teacher, mac);
  assert.match(await document(fresh.page, profileRoute), /id="connected-display-name"[^>]*value="Continuity teacher draft"/);
  assert.doesNotMatch(await document(outsider.page, profileRoute), /Continuity teacher draft/);
  await request(teacher, profileApi, {
    display_name_edit: { ...stage.command.display_name_edit, payload: { draft: null } },
  }, { method: 'PATCH', status: 409 });
  await fresh.page.goto(base + profileRoute, { waitUntil: 'domcontentloaded' });
  const saveName = fresh.page.getByRole('button', { name: 'Save name', exact: true });
  let interrupted;
  await fresh.page.route('**/api/auth/profile', async route => {
    interrupted = route.request().postDataJSON();
    const response = await route.fetch();
    assert.equal(response.status(), 200);
    assert.equal((await response.json()).display_name_draft.value, null);
    await route.abort();
  });
  await saveName.click();
  await fresh.page.getByRole('alert').getByText('The change could not be confirmed. Try again.', { exact: true }).waitFor();
  await fresh.page.unroute('**/api/auth/profile');
  const applied = await posted(fresh.page, profileApi, () => saveName.click(), 'PATCH');
  assert.deepEqual(applied.command, interrupted);
  assert.equal(applied.body.full_name, name);
  assert.equal(applied.body.display_name_revision, 1);
  assert.equal(applied.body.display_name_draft.revision, stage.body.display_name_draft.revision + 1);
  assert.equal(applied.body.display_name_draft.value, null);
  await fresh.page.getByText('Display name saved to your account.', { exact: true }).waitFor();
  assert.deepEqual(fresh.hydrationErrors, []);
  proof.profile = { stageRevision: stage.body.display_name_draft.revision, finalRevision: applied.body.display_name_draft.revision,
    nameRevision: applied.body.display_name_revision, replayRequestId: applied.requestId };
  await fresh.page.screenshot({ path: join(workDir, 'profile-name-confirmed.png'), animations: 'disabled' });
  await fresh.page.context().close();
  note('The Profile draft opened in the first document of a fresh sign-in. The other account could not see it. A lost apply response replayed the same command and kept one approved name revision.');
}

async function verifySettings(teacher, alternate) {
  const { page } = teacher;
  const firstPaint = await document(page, settings);
  assert.match(firstPaint, /<select[^>]*\bid="settings-theme"[^>]*\bdisabled(?:=|[\s>])/);
  await page.goto(base + settings, { waitUntil: 'domcontentloaded' });
  await posted(page, preference, () => page.locator('#settings-theme').selectOption('dark'), 'PATCH');
  await page.locator('.workspace-shell[data-appearance="dark"]').waitFor();
  await posted(page, preference, () => page.getByRole('checkbox', { name: 'Reduce motion', exact: true }).check(), 'PATCH');
  await page.locator('.workspace-shell[data-motion=reduced]').waitFor();
  await posted(page, preference, () => page.locator('#settings-interface-language').selectOption('bn'), 'PATCH');
  await page.locator('.settings-page[lang=bn]').waitFor();
  await posted(page, preference, () => page.locator('#settings-default-workspace').selectOption(alternate), 'PATCH');
  await page.waitForFunction(id => document.querySelector('#settings-default-workspace')?.value === id, alternate);
  const fresh = await signIn(teacher, mac);
  const markup = await document(fresh.page, settings);
  assert.match(markup, /data-appearance="dark"/);
  assert.match(markup, /data-motion="reduced"/);
  assert.match(markup, /lang="bn"/);
  await fresh.page.goto(base + settings, { waitUntil: 'domcontentloaded' });
  await fresh.page.locator('.workspace-switcher').getByText('Shared continuity workspace', { exact: true }).waitFor();
  assert.equal(await fresh.page.locator('#settings-interface-language').inputValue(), 'bn');
  assert.equal(await fresh.page.locator('#settings-theme').inputValue(), 'dark');
  assert.equal(await fresh.page.locator('#settings-default-workspace').inputValue(), alternate);
  await fresh.page.locator('.workspace-shell[data-motion=reduced]').waitFor();
  assert.deepEqual(fresh.hydrationErrors, []);
  await fresh.page.screenshot({ path: join(workDir, 'same-account-settings.png'), animations: 'disabled' });
  const saved = await request(fresh, preference);
  assert.equal(saved.lastWorkspaceId, alternate);
  proof.settings = { revision: saved.revision, workspaceId: alternate, locale: saved.settings.interfaceLocale, viewport: mac.viewport };
  note('Theme, language, reduced motion and the authorized default workspace were restored in the first HTML and browser controls after a new sign-in.');
}

try {
  Object.assign(process.env, { DATA_CLASSROOM_ENABLED: 'true', DATA_NOTIFICATIONS_ENABLED: 'true',
    DATA_SUPPORT_CASES_ENABLED: 'true', DATA_WORKSPACE_SETTINGS_ENABLED: 'true' });
  realm = await startCurriculumRealm({ root, workDir, databaseUrl, note: () => console.log('Isolated account services ready.'),
    config: { base, apiPort, authHost: '127.0.0.1:' + authPort, firestoreHost: '127.0.0.1:' + firestorePort,
      hubPort, isolatedFrontendBuild: true, productionDocumentsCommit: commit } });
  const { admin, schema, runtimeRole, db } = realm.f;
  assert.match(schema, /^data02_[a-f0-9]{32}$/);
  assert.match(runtimeRole, /^data02r_[a-f0-9]{32}$/);
  const tables = ['notifications', 'notification_reads', 'support_cases', 'support_messages', 'support_drafts',
    'support_case_intakes', 'account_update_positions', 'account_update_commands'];
  await admin.$executeRawUnsafe('REVOKE ALL ON ' + tables.map(table => '"' + schema + '".' + table).join(', ') +
    ' FROM "' + runtimeRole + '"');
  const grants = await readFile(join(root, 'infrastructure/gcp/account-updates/grants.sql'), 'utf8');
  for (const sql of grants.replace(/^--.*$/gm, '').split(';').filter(statement => statement.trim())) {
    await admin.$executeRawUnsafe(sql.replaceAll('product.', '"' + schema + '".').replaceAll('WORKSPACE_ROLE', '"' + runtimeRole + '"'));
  }
  browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--no-proxy-server'] });
  const teacher = await account('teacher');
  const learner = await account('student');
  const alternate = randomUUID();
  await db.workspace.create({ data: { id: alternate, uid: learner.uid, name: 'Shared continuity workspace', slug: alternate, isPersonal: false } });
  await db.workspaceMembership.createMany({ data: [
    { workspaceId: alternate, uid: learner.uid, role: 'OWNER', source: 'direct' },
    { workspaceId: alternate, uid: teacher.uid, role: 'MEMBER', source: 'direct' },
  ] });
  const second = await verifyNotification(teacher, learner, alternate);
  await verifySupport(teacher, second, learner);
  await verifyProfile(teacher, learner);
  await verifySettings(teacher, alternate);
  assert.deepEqual(teacher.hydrationErrors, []);
  assert.deepEqual(second.hydrationErrors, []);
  proof.passed = true;
} finally {
  const output = join(workDir, 'proof.json');
  await writeFile(output, JSON.stringify(proof, null, 2) + '\n');
  console.log('Evidence ' + output);
  await browser?.close();
  await realm?.close();
}
