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
assert.ok(databaseUrl && ['127.0.0.1', 'localhost'].includes(new URL(databaseUrl).hostname) && new URL(databaseUrl).pathname === '/visionary_data_test_kan42', 'Use the disposable PostgreSQL test database.');
process.env.DATA_WORKSPACE_SETTINGS_ENABLED = 'true';
const evidence = join(root, 'artifacts/research/visionary-file/visibility');
const workDir = await mkdtemp(join(tmpdir(), 'visionary-workspace-files-qa-'));
await mkdir(evidence, { recursive: true });
const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
const password = 'Files-' + randomBytes(12).toString('hex');
const desktop = { width: 1440, height: 950 };
const report = { commit, environment: 'disposable PostgreSQL, Firebase emulators and local private object store', checks: [], screenshots: [], viewports: [], roles: [] };
const note = message => { report.checks.push(message); console.log(message); };
let realm, browser;

try {
  const offset = Number(process.env.FILES_QA_OFFSET ?? 78);
  assert.ok(Number.isInteger(offset) && offset >= 0 && offset < 1000);
  realm = await startCurriculumRealm({ root, workDir, databaseUrl, note, config: {
    base: 'http://127.0.0.1:' + (4320 + offset), apiPort: 3120 + offset,
    authHost: '127.0.0.1:' + (59320 + offset), firestoreHost: '127.0.0.1:' + (58320 + offset),
    hubPort: 44320 + offset, isolatedFrontendBuild: true, syntheticFiles: true, productionDocumentsCommit: commit,
  } });
  browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--no-proxy-server'] });
  const { capture, signInRole, signIn, uploadFromMenu, measureViewport } = fileSessions({ evidence, report, password, browser, realm });
  const owner = randomUUID() + '@example.test', recipient = randomUUID() + '@example.test';
  for (const email of [owner, recipient]) await realm.admin.createUser({ email, password, emailVerified: true });
  const [teacher, student] = await Promise.all([signInRole(desktop, owner, 'Chemistry Teacher', 'I am a Teacher'), signIn(desktop, recipient, 'Science Student')]);
  const { page, identity } = teacher, learner = student.page;
  report.roles = ['teacher', 'student'];
  const button = (target, name) => target.getByRole('button', { name, exact: true });
  const row = (target, name) => target.locator('.files-row').filter({ has: target.getByText(name, { exact: true }) });
  const menu = async (target, item, action) => {
    await row(target, item).getByRole('button', { name: /More actions/ }).click();
    await target.getByRole('menuitem', { name: action, exact: true }).click();
  };
  const home = realm.base + '/dashboard/files';
  const search = target => target.getByRole('searchbox', { name: 'Search files and folders' });
  await page.goto(home);
  await page.locator('.files-empty').waitFor();
  const name = 'Revision.txt';
  await uploadFromMenu(page, { name, mimeType: 'text/plain', buffer: Buffer.from('Light bends at the interface.') });
  await button(page.locator('.files-upload-panel'), 'Done').click();
  await menu(page, name, 'Hide this suggestion');
  await row(page, name).waitFor({ state: 'hidden' });
  await button(page.locator('.files-notice'), 'Undo').click();
  await row(page, name).waitFor();
  await menu(page, name, 'Hide this suggestion');
  await row(page, name).waitFor({ state: 'hidden' });
  await page.reload();
  await page.locator('.files-empty').waitFor();
  await search(page).fill('Revis');
  await page.locator('.file-suggestion-name').getByText(name, { exact: true }).waitFor();
  await capture(page, '01-search.png');
  await page.locator('.file-suggestion-name').getByText(name, { exact: true }).click();
  await page.locator('.files-preview-text').waitFor();
  await button(page.locator('.files-inspector'), 'Close').click();
  await page.reload();
  await row(page, name).waitFor();
  note('A single Home suggestion could be hidden, undone, hidden across reload, found by name and restored on opening.');
  await menu(page, name, 'Share');
  const dialog = page.getByRole('dialog');
  await dialog.locator('#files-share-email').fill(recipient);
  await button(dialog.locator('.files-share-form'), 'Share').click();
  await dialog.getByText(recipient, { exact: true }).waitFor();
  await page.waitForFunction(() => !document.querySelector('.files-dialog')?.hasAttribute('aria-busy'));
  await button(dialog, 'Close').last().click();
  await learner.goto(home + '?view=shared');
  await menu(learner, name, 'Hide from Shared with me');
  await learner.getByText('No shared files', { exact: true }).waitFor();
  await capture(learner, '02-hidden.png');
  await learner.reload();
  await learner.getByText('No shared files', { exact: true }).waitFor();
  await page.reload();
  await row(page, name).waitFor();
  await search(learner).fill('type:text owner:others interface');
  await search(learner).press('Enter');
  await row(learner, name).waitFor();
  assert.equal(new URL(learner.url()).searchParams.get('type'), 'text');
  assert.equal(new URL(learner.url()).searchParams.get('owner'), 'others');
  await capture(learner, '03-content-filters.png');
  await row(learner, name).locator('.files-row-main').press('Enter');
  await learner.locator('.files-preview-text').waitFor();
  await learner.goto(home + '?view=shared');
  await row(learner, name).waitFor();
  note('A shared item stayed hidden after reload for the learner alone. A scoped search found its content and reopening restored visibility.');
  const uid = identity.personId, wid = identity.workspaceId;
  await realm.f.db.$executeRaw`WITH folders AS (
    INSERT INTO workspace_items(id, owner_uid, workspace_id, parent_id, kind, name, size_bytes, current_revision, created_by, updated_by)
    SELECT gen_random_uuid(), ${uid}, ${wid}, NULL, 'folder', 'Unit ' || lpad(n::text, 3, '0'), 0, 1, ${uid}, ${uid} FROM generate_series(1,240) n RETURNING id, name
  ) INSERT INTO workspace_item_revisions(id,item_id,revision,kind,name,size_bytes,created_by)
    SELECT gen_random_uuid(), id, 1, 'folder', name, 0, ${uid} FROM folders`;
  const began = Date.now();
  await page.goto(home + '?view=my');
  await row(page, 'Unit 001').waitFor();
  report.firstPageMs = Date.now() - began;
  await button(page, 'Select loaded items').click();
  await page.locator('.files-bulk-bar').getByText(/60 selected/).waitFor();
  await button(page, 'Clear selection').click();
  const rows = page.locator('.files-list .files-row');
  for (const count of [120,180,240,241]) {
    await button(page, 'Load more').click();
    await rows.nth(count - 1).waitFor({ state: 'attached' });
  }
  assert.equal(await rows.count(), 241);
  assert.equal(new Set(await rows.locator('.files-row-name').allTextContents()).size, 241);
  await menu(page, 'Unit 001', 'Move');
  const submit = button(dialog, 'Move here');
  const folderSearch = dialog.getByRole('searchbox', { name: 'Search folders' });
  const option = term => dialog.getByRole('option').filter({ hasText: term });
  assert.equal(await submit.isEnabled(), false, 'Current location cannot be submitted');
  await folderSearch.fill('Unit 001');
  await option('Unit 001').waitFor();
  assert.equal(await option('Unit 001').isEnabled(), false, 'Self move is disabled');
  await folderSearch.fill('not a destination');
  await dialog.getByText('No results', { exact: true }).waitFor();
  await dialog.getByRole('tab', { name: 'Starred' }).click();
  await folderSearch.fill('unit 240');
  await option('Unit 240').waitFor();
  assert.equal(await dialog.getByRole('tab', { name: 'All locations' }).getAttribute('aria-selected'), 'true');
  await folderSearch.press('ArrowDown');
  assert.equal(await option('Unit 240').evaluate(el => document.activeElement === el), true);
  await page.keyboard.press('Enter');
  await dialog.getByText('Only you have access.').waitFor();
  assert.ok(await submit.isEnabled());
  await capture(page, '06-destination-240.png');
  await button(dialog, 'Cancel').click();
  await dialog.waitFor({ state: 'hidden' });
  assert.equal(await rows.count(), 241);
  note('The move dialog disabled self and current, found folder 240 from Starred, announced no results, accepted keyboard selection and left all items in place on Cancel.');
  const treeStart = Date.now();
  await button(page.locator('.file-tree'), 'Folders').click();
  const last = page.locator('.file-tree-branches').getByRole('treeitem', { name: 'Unit 240', exact: true });
  await last.waitFor({ state: 'attached' });
  report.twoTreePagesMs = Date.now() - treeStart;
  await last.press('Enter');
  await page.getByRole('heading', { name: 'Unit 240', exact: true }).waitFor();
  await capture(page, '04-folder-navigation.png');
  await page.goBack();
  await row(page, 'Unit 001').waitFor();
  await page.goForward();
  await page.getByRole('heading', { name: 'Unit 240', exact: true }).waitFor();
  await button(page.locator('.files-breadcrumbs'), 'My files').click();
  await row(page, 'Unit 001').waitFor();
  await page.locator('.files-header-settings').click();
  await dialog.getByLabel('Show folders first').check();
  await button(dialog, 'Done').click();
  await page.reload();
  await row(page, 'Unit 001').waitFor();
  assert.equal(await rows.first().locator('.files-row-name').innerText(), 'Unit 001');
  await capture(page, '05-large-folder.png');
  for (const width of [320, 390, 568, 820, 1280, 1440]) {
    const viewport = { width, height: width === 568 ? 320 : width < 768 ? 844 : 950 };
    await page.setViewportSize(viewport);
    const check = await measureViewport(page);
    report.viewports.push({ ...viewport, ...check });
    assert.equal(check.overflow, false);
    assert.deepEqual(check.undersized, []);
  }
  note('241 unique items across five list pages and two folder pages. Checked selection scope, keyboard, history, breadcrumbs, folders-first and six viewport sizes.');
  report.passed = true;
} catch (error) {
  for (const [i, context] of (browser?.contexts() ?? []).entries()) {
    const target = context.pages()[0];
    if (target && new URL(target.url()).pathname.startsWith('/dashboard')) {
      await target.screenshot({ path: join(evidence, 'debug-' + i + '.png') }).catch(() => undefined);
    }
  }
  throw error;
} finally {
  await writeFile(join(evidence, 'journey.json'), JSON.stringify(report, null, 2));
  await browser?.close();
  await realm?.close();
  if (realm) await rm(workDir, { recursive: true, force: true }).catch(() => undefined);
}
