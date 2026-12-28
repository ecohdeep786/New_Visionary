// Run with Node from visionary-app after building backend/upstream/backend.
// Use only the disposable local DATA_TEST_DATABASE_URL and a free FILES_QA_OFFSET.
// The test creates isolated, verified synthetic accounts and a private object store.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { startCurriculumRealm } from './curriculum-realm.mjs';
import { fileSessions } from './file-sessions.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const databaseUrl = process.env.DATA_TEST_DATABASE_URL;
assert.ok(databaseUrl && new URL(databaseUrl).hostname === '127.0.0.1' &&
  new URL(databaseUrl).pathname === '/visionary_data_test_kan42', 'Expected a disposable local database.');
const offset = Number(process.env.FILES_QA_OFFSET ?? 260);
assert.ok(Number.isInteger(offset) && offset > 0 && offset < 1000);
const base = 'http://127.0.0.1:' + (4320 + offset);
const home = base + '/dashboard/files';
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
assert.equal(git('status', '--porcelain', '--', 'frontend/src', 'backend/upstream/backend/src'), '');
const commit = git('rev-parse', 'HEAD');
const workDir = await mkdtemp(join(tmpdir(), 'visionary-file-requests-'));
const evidence = join(root, 'artifacts/research/visionary-file/requests', commit.slice(0, 9) + '-' + Date.now());
await mkdir(evidence, { recursive: true });
const report = {
  commit, started: new Date(), environment: 'Local PostgreSQL and storage, Firebase emulators, Edge with touch',
  roles: [], screenshots: [], viewports: [], checks: [], browserErrors: [],
};
const note = message => { report.checks.push(message); console.log(message); };
const wide = { width: 1440, height: 900 };
const phone = { width: 390, height: 844 };
const emails = ['science.teacher', 'asha.student', 'ravi.student'].map(name => name + '@example.test');
const button = (target, name) => target.getByRole('button', { name, exact: true });
const row = (page, name) => page.locator('.files-row').filter({ has: page.getByText(name, { exact: true }) });
const line = (dialog, email) => dialog.locator('.file-requests li').filter({ hasText: email });
const itemPath = item => '/items/' + item.id;
const sortIds = items => items.map(item => item.id).sort();

async function files({ page, identity }, path, data, status = data ? 201 : 200) {
  const endpoint = base + '/api/workspaces/' + identity.workspaceId + '/files' + path;
  const headers = { Accept: 'application/json', 'X-Visionary-Account': identity.personId };
  if (data) {
    const csrf = await page.request.get(base + '/api/auth/csrf');
    headers['X-CSRF-Token'] = (await csrf.json()).token;
    headers.Origin = base;
  }
  const response = data
    ? await page.request.post(endpoint, { headers, data: { version: 1, commandId: randomUUID(), ...data } })
    : await page.request.get(endpoint, { headers });
  assert.equal(response.status(), status, 'Unexpected status on ' + path.replace(/[0-9a-f-]{36}/gi, 'id'));
  if (status >= 400) return;
  return response.headers()['content-type']?.includes('application/json') ? response.json() : response.text();
}

async function openRequests(page, keyboard = false) {
  const nav = button(page.locator('.files-nav'), 'Access requests');
  if (keyboard) {
    await nav.focus();
    await page.keyboard.press('Enter');
  } else if (await nav.isVisible()) {
    await nav.click();
  } else {
    await button(page, 'All locations').tap();
    await page.getByRole('menuitemradio', { name: 'Access requests', exact: true }).tap();
  }
  await page.waitForURL(url => url.searchParams.get('view') === 'requests' && !url.searchParams.has('item'));
  await page.getByRole('heading', { name: 'Access requests', level: 1, exact: true }).waitFor();
  if (keyboard) assert.equal(await nav.getAttribute('aria-current'), 'page');
}

async function expectItems(actor, expected) {
  const { page } = actor;
  assert.equal(new URL(page.url()).searchParams.get('view'), 'requests');
  for (const item of expected) await row(page, item.name).waitFor();
  if (!expected.length) await page.locator('.files-empty').waitFor();
  assert.deepEqual((await page.locator('.files-row-name').allTextContents()).sort(), expected.map(i => i.name).sort());
  assert.deepEqual(sortIds((await files(actor, '?view=requests')).items), sortIds(expected));
}

async function requestViaPhone(page, item, capability) {
  await page.goto(home + '?item=' + item.id);
  const panel = page.locator('.files-inspector');
  await button(panel, 'Request access').waitFor();
  assert.ok(!(await page.locator('body').innerText()).includes(item.name));
  await panel.getByLabel('Requested access').selectOption(capability);
  await button(panel, 'Request access').tap();
  await panel.getByText(/Request received/).waitFor();
}

async function review(page, item, keyboard = false) {
  const entry = row(page, item.name);
  const main = entry.locator('.files-row-main');
  await entry.getByRole('button', { name: /Review requests/i }).first().waitFor();
  if (keyboard) {
    await main.focus();
    await page.keyboard.press('Enter');
  } else {
    await main.tap();
  }
  const dialog = page.getByRole('dialog', { name: 'Review requests', exact: true });
  await dialog.getByText(item.name, { exact: true }).waitFor();
  await dialog.locator('.file-requests').waitFor();
  return dialog;
}

async function dismiss(page, dialog) {
  if (await dialog.isVisible()) {
    await page.locator('.files-dialog:not([aria-busy="true"])').waitFor();
    await page.keyboard.press('Escape');
  }
  await dialog.waitFor({ state: 'hidden' });
}

async function resolve(page, dialog, email, decision) {
  const request = line(dialog, email);
  await button(request, decision).click();
  await request.waitFor({ state: 'detached' });
  if (decision === 'Approve') await dialog.getByText('No pending requests', { exact: true }).waitFor();
  await page.locator('.files-dialog:not([aria-busy="true"])').waitFor();
  await button(dialog, 'Close').last().click();
  await dialog.waitFor({ state: 'hidden' });
}

let realm, browser, sessions, ownerPage;
async function captureLayout(page, label) {
  const { overflow, undersized } = await sessions.measureViewport(page);
  const dialog = page.locator('.files-dialog');
  const modalOverflow = await dialog.count() ? await dialog.evaluate(el => el.scrollWidth - el.clientWidth) : 0;
  report.viewports.push({ label, ...page.viewportSize(), overflow, undersized, modalOverflow });
  await sessions.capture(page, label + '.png');
  assert.equal(overflow, false, label + ' overflows the viewport');
  assert.ok(modalOverflow <= 1, label + ' has horizontal scrolling in the review dialog');
}

try {
  console.log('Evidence', evidence);
  process.env.DATA_WORKSPACE_SETTINGS_ENABLED = 'true';
  realm = await startCurriculumRealm({ root, workDir, databaseUrl, note, config: {
    base, apiPort: 3120 + offset, hubPort: 44320 + offset,
    authHost: '127.0.0.1:' + (59320 + offset), firestoreHost: '127.0.0.1:' + (58320 + offset),
    isolatedFrontendBuild: true, syntheticFiles: true, productionDocumentsCommit: commit,
  } });
  browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--no-proxy-server'] });
  report.browser = browser.version();
  const password = 'Requests-' + randomBytes(16).toString('hex');
  sessions = fileSessions({ browser, realm, evidence, report, password });
  for (const email of emails) await realm.admin.createUser({ email, password, emailVerified: true });
  const [owner, learner, peer] = await Promise.all([
    sessions.signInRole(wide, emails[0], 'Meera Rao', 'I am a Teacher'),
    sessions.signIn(phone, emails[1], 'Asha Sen'),
    sessions.signIn(wide, emails[2], 'Ravi Shah'),
  ]);
  for (const { page, identity } of [owner, learner, peer]) {
    page.setDefaultTimeout(18000);
    page.on('pageerror', error => report.browserErrors.push(error.message.slice(0, 150)));
    report.roles.push(identity.role);
  }
  assert.deepEqual(report.roles, ['teacher', 'student', 'student']);
  ownerPage = owner.page;
  const page = owner.page, mobile = learner.page;
  const bytes = 'Measure light levels at three depths.';
  const name = 'Lake observations.txt';
  const folder = (await files(owner, '/folders', { name: 'Field journals', parentId: null })).item;
  await files(owner, '/folders', { name: 'No requests for this folder', parentId: null });
  await page.goto(home + '?view=my');
  await row(page, folder.name).waitFor();
  await sessions.uploadFromMenu(page, { name, mimeType: 'text/plain', buffer: Buffer.from(bytes) });
  const upload = page.locator('.files-upload-panel');
  await upload.getByText('Uploaded', { exact: true }).waitFor();
  await button(upload, 'Done').click();
  const file = (await files(owner, '?view=my')).items.find(item => item.name === name);
  assert.ok(file, 'Teacher upload missing');
  const shares = item => files(owner, itemPath(item) + '/shares');
  await files(learner, itemPath(file) + '/content', null, 404);
  await files(learner, itemPath(folder) + '/children', null, 404);
  await requestViaPhone(mobile, file, 'commenter');
  await sessions.capture(mobile, '01-request-received.png');
  await requestViaPhone(mobile, folder, 'viewer');
  await files(peer, itemPath(file) + '/requests', { capability: 'editor' });
  const initial = (await shares(file)).requests;
  assert.equal(initial.length, 2);
  assert.equal((await shares(folder)).requests.length, 1);
  note('Viewer and commenter requests sent on a phone without revealing private names. A second learner requested editor access to the file.');

  await mobile.goto(home + '?view=my');
  await mobile.locator('.files-heading h1').waitFor();
  await openRequests(mobile);
  await expectItems(learner, []);
  const studentView = await mobile.locator('body').innerText();
  for (const secret of [file.name, folder.name, emails[2]]) assert.ok(!studentView.includes(secret));
  await files(learner, itemPath(file) + '/shares', null, 404);
  await files(learner, itemPath(file) + '/requests/' + initial[0].id + '/resolve', { decision: 'approve' }, 404);
  await captureLayout(mobile, '02-learner-no-management');
  note('Learner had no management rows, could not list pending requests or approve one, and saw no other learner identity.');

  await openRequests(page, true);
  await expectItems(owner, [folder, file]);
  await captureLayout(page, '03-owner-requests-wide');
  let dialog = await review(page, file, true);
  await line(dialog, emails[1]).getByText('Can comment', { exact: true }).waitFor();
  await line(dialog, emails[2]).getByText('Can edit', { exact: true }).waitFor();
  await captureLayout(page, '04-review-keyboard');
  await dismiss(page, dialog);
  assert.deepEqual(sortIds((await shares(file)).requests), sortIds(initial));
  assert.equal((await shares(file)).shares.length, 0);
  await files(learner, itemPath(file), null, 404);
  await expectItems(owner, [folder, file]);
  note('Keyboard navigation opened the review dialog and Escape kept both pending requests intact without granting access.');

  await page.setViewportSize(phone);
  await page.reload();
  await expectItems(owner, [folder, file]);
  await captureLayout(page, '05-owner-requests-phone');
  dialog = await review(page, file);
  await captureLayout(page, '06-review-phone');
  await resolve(page, dialog, emails[2], 'Deny');
  assert.deepEqual((await shares(file)).requests.map(request => request.recipientEmail), [emails[1]]);
  await files(peer, itemPath(file) + '/content', null, 404);
  await expectItems(owner, [folder, file]);
  await captureLayout(page, '07-file-still-pending');
  note('Deny left the second request pending. The denied learner still could not download the file.');

  dialog = await review(page, folder);
  await line(dialog, emails[1]).getByText('Can view', { exact: true }).waitFor();
  await resolve(page, dialog, emails[1], 'Approve');
  await row(page, folder.name).waitFor({ state: 'detached' });
  await expectItems(owner, [file]);
  assert.equal((await files(learner, itemPath(folder))).item.capability, 'viewer');
  assert.equal((await files(learner, itemPath(folder) + '/children')).items.length, 0);
  await files(learner, itemPath(file), null, 404);
  await captureLayout(page, '08-folder-resolved');
  note('The folder left the queue after the last decision. The learner could view its contents and still had no access to the separate file.');

  await page.setViewportSize(wide);
  dialog = await review(page, file, true);
  await resolve(page, dialog, emails[1], 'Approve');
  await row(page, file.name).waitFor({ state: 'detached' });
  await expectItems(owner, []);
  await page.reload();
  await expectItems(owner, []);
  await captureLayout(page, '09-owner-empty-wide');
  assert.equal((await shares(file)).requests.length, 0);
  assert.equal((await shares(folder)).requests.length, 0);
  assert.equal((await files(learner, itemPath(file))).item.capability, 'commenter');
  assert.equal(await files(learner, itemPath(file) + '/content'), bytes);
  await files(learner, itemPath(file) + '/rename', { name: 'Not editable.txt' }, 404);
  await files(peer, itemPath(file), null, 404);
  await files(peer, itemPath(folder), null, 404);
  await mobile.goto(home + '?item=' + file.id);
  const pane = mobile.locator('.files-inspector');
  await pane.locator('.files-preview-text').waitFor();
  assert.equal(await pane.locator('.files-preview-text').textContent(), bytes);
  assert.equal(await button(pane, 'Edit description').count(), 0);
  await button(pane, 'Preview').tap();
  await mobile.locator('.files-viewer-comment-form textarea').waitFor();
  await sessions.capture(mobile, '10-approved-commenter.png');
  note('No pending rows after refresh. Only the approved learner could preview the original bytes and comment. Renaming and the second learner remained blocked.');
  assert.deepEqual(report.browserErrors, []);
  report.passed = true;
} catch (error) {
  report.passed = false;
  report.error = error.message.slice(0, 800);
  if (ownerPage) await sessions.capture(ownerPage, 'interrupted-owner.png').catch(() => {});
  throw error;
} finally {
  report.finished = new Date();
  await writeFile(join(evidence, 'report.json'), JSON.stringify(report, null, 2));
  try { await browser?.close(); } finally {
    try { await realm?.close(); } finally {
      await rm(workDir, { recursive: true, force: true, maxRetries: 8, retryDelay: 300 });
    }
  }
}
