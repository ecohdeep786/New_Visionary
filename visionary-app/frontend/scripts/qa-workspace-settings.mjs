import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import postgres from '../../backend/tests/contracts/data-01/postgres-fixture.cjs';
import { liveIdentity, loginViaUi } from './qa-session.mjs';

const origin = process.env.VISIONARY_SETTINGS_QA_ORIGIN || 'http://127.0.0.1:5207';
assert.match(origin, /^http:\/\/(127\.0\.0\.1|localhost):\d+$/);
const evidence = process.argv[2];
assert.ok(evidence, 'Provide an evidence directory.');
const commit = process.env.VISIONARY_SETTINGS_QA_COMMIT;
const learner = { email: process.env.VISIONARY_CLASSROOM_QA_LEARNER_EMAIL, password: process.env.VISIONARY_CLASSROOM_QA_LEARNER_PASSWORD };
const other = { email: process.env.VISIONARY_CLASSROOM_QA_TEACHER_EMAIL, password: process.env.VISIONARY_CLASSROOM_QA_TEACHER_PASSWORD };
for (const account of [learner, other]) assert.ok(account.email?.endsWith('@example.test') && account.password, 'Use disposable identities.');
assert.notEqual(learner.email, other.email);
const url = postgres.testUrl();
const schema = url.searchParams.get('schema');
assert.match(schema ?? '', /^data02_[a-f0-9]{32}$/);
assert.equal(url.username, 'data02m_' + schema.slice(7));
const db = postgres.client(url);
const [realm] = await db.$queryRaw`SELECT current_user AS role,current_schema() AS schema`;
assert.deepEqual(realm, { role: url.username, schema });

const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--no-proxy-server'] });
const record = { commit: commit ?? null, environment: 'Disposable PostgreSQL and Firebase with server-rendered pages', passed: false, checks: [] };
const mark = message => { record.checks.push(message); console.log(message); };
const settingsPath = '/dashboard/settings';
const prefs = '/api/account/preferences';
const workspacePath = id => '/api/workspaces/' + id;
const command = (revision, payload) => ({ version: 1, commandId: randomUUID(), expectedRevision: revision, payload });
const browserErrors = [];

async function device(credentials, mobile = false) {
  const page = await browser.newPage({ colorScheme: 'light', reducedMotion: 'no-preference',
    viewport: mobile ? { width: 400, height: 820 } : { width: 1440, height: 920 } });
  page.on('pageerror', error => browserErrors.push(error.message));
  await loginViaUi(page, origin, credentials);
  const me = await liveIdentity(page);
  assert.ok(me?.personId && me.email === credentials.email && me.workspaceId);
  return { page, me };
}

async function api(device, path, { method = 'GET', body, status = 200 } = {}) {
  const headers = { Accept: 'application/json', 'X-Visionary-Account': device.me.personId };
  if (method !== 'GET') {
    const csrf = await (await device.page.request.get(origin + '/api/auth/csrf')).json();
    Object.assign(headers, { 'X-CSRF-Token': csrf.token, Origin: origin });
  }
  const response = await device.page.request.fetch(origin + path, { method, headers, ...(body && { data: body }) });
  const result = await response.json();
  assert.equal(response.status(), status, path + ' ' + JSON.stringify(result.message ?? result.code ?? ''));
  return result;
}

async function serverPage(device, path) {
  const response = await device.page.goto(origin + path, { waitUntil: 'networkidle' });
  assert.equal(response.status(), 200, path);
  assert.match(response.headers()['cache-control'], /no-store/);
  if (commit) assert.ok(Object.values(response.headers()).includes(commit), 'Expected exact application commit.');
  return (await response.text()).replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
}

async function browserPatch(device, path, action, identify = () => true) {
  const posted = device.page.waitForResponse(response => response.url() === origin + path &&
    response.request().method() === 'PATCH' && identify(response.request().postDataJSON()?.payload), { timeout: 15000 });
  const [response] = await Promise.all([posted, action()]);
  const result = await response.json();
  assert.equal(response.status(), 200, path + ' ' + JSON.stringify(result.message ?? ''));
  return { result, body: response.request().postDataJSON() };
}

async function accountPatch(device, payload) {
  const current = await api(device, prefs);
  return api(device, prefs, { method: 'PATCH', body: command(current.revision, payload) });
}

let membershipId;
try {
  await mkdir(evidence, { recursive: true });
  const first = await device(learner);
  const outsider = await device(other);
  const personal = first.me.workspaceId;
  await accountPatch(first, { lastWorkspaceId: personal });
  await accountPatch(first, { interfaceLocale: 'en', theme: 'system', accent: null, reducedMotion: false, largerText: false,
    settingsSection: null, profileSection: null, planSection: null });
  const page = first.page;
  await serverPage(first, settingsPath);
  await browserPatch(first, prefs, () => page.getByLabel('Theme', { exact: true }).selectOption('dark'));
  await page.locator('.workspace-shell[data-appearance="dark"]').waitFor();
  assert.equal(await page.locator('.workspace-shell').evaluate(node => getComputedStyle(node).backgroundColor), 'rgb(0, 0, 0)');
  await browserPatch(first, prefs, () => page.locator('label.settings-accent-option').filter({ hasText: 'Green' }).click());
  await page.locator('.workspace-shell[data-accent=green]').waitFor();
  await browserPatch(first, prefs, () => page.getByRole('checkbox', { name: 'Reduce motion', exact: true }).click());
  await page.locator('.workspace-shell[data-motion=reduced]').waitFor();
  assert.equal(await page.locator('.workspace-search-trigger').evaluate(node => getComputedStyle(node).transitionDuration), '0s');
  await browserPatch(first, prefs, () => page.getByRole('checkbox', { name: 'Larger text', exact: true }).click());
  await page.locator('.workspace-shell[data-text-size=large]').waitFor();
  assert.equal(await page.locator('html').evaluate(node => getComputedStyle(node).fontSize), '18px');
  await browserPatch(first, prefs, () => page.getByRole('link', { name: 'Accessibility & Motion', exact: true }).click());

  const second = await device(learner, true);
  const restored = await serverPage(second, settingsPath);
  assert.match(restored, /data-appearance="dark"/);
  assert.match(restored, /data-accent="green"/);
  assert.match(restored, /data-motion="reduced"/);
  assert.match(restored, /data-text-size="large"/);
  assert.equal(await second.page.getByRole('link', { name: 'Accessibility & Motion', exact: true }).getAttribute('aria-current'), 'location');
  await second.page.waitForFunction(() => document.querySelector('main').scrollTop > 0);
  await second.page.emulateMedia({ colorScheme: 'dark' });
  await browserPatch(first, prefs, () => page.getByLabel('Theme', { exact: true }).selectOption('light'));
  assert.match(await serverPage(second, settingsPath), /data-appearance="light"/);
  assert.equal(await second.page.locator('.workspace-shell').evaluate(node => getComputedStyle(node).colorScheme), 'light');
  await browserPatch(first, prefs, () => page.getByLabel('Theme', { exact: true }).selectOption('dark'));
  mark('A second session restored the saved theme, accent, motion, text size and Settings section from SSR.');

  const id = 'wsp_' + randomUUID();
  const name = 'Settings rehearsal ' + id.slice(-6);
  await db.$transaction(async tx => {
    await tx.workspace.create({ data: { id, name, slug: id, uid: outsider.me.personId } });
    await tx.workspaceMembership.create({ data: { uid: outsider.me.personId, workspaceId: id, role: 'OWNER', source: 'synthetic-settings-check' } });
    membershipId = (await tx.workspaceMembership.create({ data: { uid: first.me.personId, workspaceId: id, role: 'MEMBER',
      source: 'synthetic-settings-check' } })).id;
  });
  const workspacePrefs = workspacePath(id) + '/preferences';
  await serverPage(first, settingsPath);
  await browserPatch(first, prefs, () => page.getByLabel('Choose workspace', { exact: true }).selectOption(id),
    payload => payload?.lastWorkspaceId === id);
  await page.waitForFunction(expected => document.querySelector('#settings-default-workspace')?.value === expected, id);
  await page.getByLabel('Display density', { exact: true }).waitFor();
  const prepared = await browserPatch(first, workspacePrefs, async () => {
    await page.getByLabel('Display density', { exact: true }).selectOption('compact');
    await page.getByLabel('Digest schedule', { exact: true }).selectOption('weekly');
  }, payload => payload?.draft?.digest === 'weekly');
  assert.equal(prepared.body.payload.draft.density, 'compact');
  const draft = await api(first, workspacePrefs);
  assert.deepEqual(draft.settings, { density: 'comfortable', digest: 'off' });
  assert.deepEqual(draft.draft, { density: 'compact', digest: 'weekly' });

  await serverPage(second, settingsPath);
  assert.equal(await second.page.getByLabel('Choose workspace', { exact: true }).inputValue(), id);
  assert.equal(await second.page.getByLabel('Display density', { exact: true }).inputValue(), 'compact');
  assert.equal(await second.page.getByLabel('Digest schedule', { exact: true }).inputValue(), 'weekly');
  const applied = await browserPatch(second, workspacePrefs, () => second.page.getByRole('button', { name: 'Apply workspace changes' }).click());
  const replay = await api(first, workspacePrefs, { method: 'PATCH', body: applied.body });
  assert.equal(replay.replayed, true);
  assert.equal(replay.revision, applied.result.revision);
  const current = await api(second, workspacePrefs);
  assert.deepEqual(current.settings, draft.draft);
  assert.equal(current.draft, null);
  await second.page.locator('.workspace-shell[data-density=compact]').waitFor();
  assert.deepEqual((await api(outsider, workspacePrefs)).settings, { density: 'comfortable', digest: 'off' });
  await api(outsider, workspacePath(personal) + '/preferences', { status: 404 });
  await api(first, workspacePrefs, { method: 'PATCH', status: 409,
    body: command(draft.revision, { draft: { density: 'comfortable', digest: 'daily' } }) });
  mark('The last workspace and unapplied draft restored in the second session. Replay was stable, stale writes failed and members kept separate preferences.');

  await db.workspaceMembership.delete({ where: { id: membershipId } });
  membershipId = undefined;
  await api(first, workspacePrefs, { status: 404 });
  assert.equal((await api(first, prefs)).lastWorkspaceId, null);
  await serverPage(second, settingsPath);
  assert.equal(await second.page.getByLabel('Choose workspace', { exact: true }).inputValue(), personal);
  mark('Revoking the selected membership removed access and restarted the account in its personal workspace.');

  const build = await api(first, workspacePath(personal) + '/projects', { method: 'POST', status: 201,
    body: { commandId: randomUUID(), title: 'Settings continuity ' + id.slice(-6) } });
  const started = await api(first, workspacePath(personal) + '/activities', { method: 'POST',
    body: { ...command(0, { kind: 'BUILD', objectType: 'project' }), workspaceId: personal, objectId: build.projectId } });
  const activity = started.activity.id;
  await browserPatch(first, prefs, () => serverPage(first, '/dashboard/build?' + new URLSearchParams({ artifact: build.projectId, activity })),
    payload => payload?.lastActivityId === activity);
  assert.equal((await api(second, prefs)).settings.lastActivityId, activity);
  const foreign = await api(outsider, prefs);
  await api(outsider, prefs, { method: 'PATCH', status: 404, body: command(foreign.revision, { lastActivityId: activity }) });
  mark('Opening owned Build work recorded the last activity. A different account could not adopt its identifier.');

  await serverPage(first, '/dashboard/profile');
  await browserPatch(first, prefs, () => page.locator('a[href*="section=learning"]').click());
  const profile = await serverPage(second, '/dashboard/profile');
  assert.match(profile, /href="[^"]*section=learning[^"]*"/);
  assert.equal(await second.page.locator('a[href*="section=learning"]').getAttribute('aria-current'), 'location');
  await accountPatch(first, { planSection: 'invoices' });
  assert.equal((await api(second, prefs)).settings.planSection, 'invoices');

  await serverPage(first, settingsPath);
  await browserPatch(first, prefs, () => page.getByLabel('Interface language', { exact: true }).selectOption('hi'));
  const localized = await serverPage(second, '/dashboard/personalization');
  assert.match(localized, /<html lang="hi">/);
  assert.match(localized, /वैयक्तिकरण/);
  assert.equal(await second.page.locator('#settings-interface-language').inputValue(), 'hi');
  mark('Profile section and interface language restored on a second device. Personalization rendered the saved locale before hydration.');
  assert.deepEqual(browserErrors, []);
  record.passed = true;
} finally {
  if (membershipId) await db.workspaceMembership.deleteMany({ where: { id: membershipId, source: 'synthetic-settings-check' } });
  await db.$disconnect();
  await writeFile(join(evidence, 'workspace-settings-proof.json'), JSON.stringify(record, null, 2) + '\n');
  await browser.close();
}
