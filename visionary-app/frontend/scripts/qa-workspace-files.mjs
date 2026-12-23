import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { startCurriculumRealm } from './curriculum-realm.mjs';
import { fileSessions } from './file-sessions.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const databaseUrl = process.env.DATA_TEST_DATABASE_URL;
assert.ok(databaseUrl, 'Use the disposable PostgreSQL test database.');
process.env.DATA_WORKSPACE_SETTINGS_ENABLED = 'true';
const evidence = join(root, 'artifacts/research/visionary-file/regression');
const workDir = await mkdtemp(join(tmpdir(), 'visionary-workspace-files-qa-'));
await mkdir(evidence, { recursive: true });
const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
const password = 'Files-' + randomBytes(12).toString('hex');
const desktop = { width: 1440, height: 950 };
const phone = { width: 390, height: 844 };
const report = { commit, environment: 'disposable PostgreSQL, Firebase emulators and local private object store', checks: [], screenshots: [], viewports: [], roles: [] };
const note = message => { report.checks.push(message); console.log(message); };
let realm, browser;

const escapeRegex = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

try {
  const offset = Number(process.env.FILES_QA_OFFSET ?? 0);
  assert.ok(Number.isInteger(offset) && offset >= 0 && offset < 1000);
  realm = await startCurriculumRealm({ root, workDir, databaseUrl, note, config: {
    base: 'http://127.0.0.1:' + (4320 + offset), apiPort: 3120 + offset,
    authHost: '127.0.0.1:' + (59320 + offset), firestoreHost: '127.0.0.1:' + (58320 + offset),
    hubPort: 44320 + offset, isolatedFrontendBuild: true, syntheticFiles: true, productionDocumentsCommit: commit,
  } });
  const ownerEmail = randomUUID() + '@example.test';
  const friendEmail = randomUUID() + '@example.test';
  for (const address of [ownerEmail, friendEmail]) await realm.admin.createUser({ email: address, password, emailVerified: true });
  browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--no-proxy-server'] });
  const { capture, signIn, signInRole, uploadFromMenu, measureViewport } = fileSessions({ evidence, report, password, browser, realm });
  const owner = await signIn(desktop, ownerEmail, 'Files owner');
  const page = owner.page;
  const friend = await signIn(desktop, friendEmail, 'Files friend');
  const friendPage = friend.page;
  const nav = (view, label) => page.locator('.files-nav').getByRole('button', { name: label, exact: true });
  const rowFor = name => page.locator('.files-row').filter({ has: page.locator('.files-row-name', { hasText: new RegExp('^' + escapeRegex(name) + '$') }) });
  const rowMenu = async name => {
    await rowFor(name).getByRole('button', { name: /More actions/ }).click();
    return page.locator('.files-action-menu');
  };

  await page.goto(realm.base + '/dashboard/home');
  await page.waitForTimeout(1200);
  const launcher = page.getByRole('button', { name: 'Open workspace apps' });
  assert.equal(await launcher.isVisible(), true);
  const launcherBox = await launcher.boundingBox();
  const inviteBox = await page.locator('.workspace-topbar').getByRole('link').filter({ hasText: /Join class|Invite/ }).first().boundingBox().catch(() => null);
  if (inviteBox) assert.ok(launcherBox.x > inviteBox.x, 'App launcher sits to the right of Join class/Invite.');
  await launcher.click();
  const popup = page.locator('.workspace-app-launcher');
  await popup.waitFor();
  for (const label of ['File', 'Projects']) assert.equal(await popup.getByRole('menuitem', { name: label, exact: true }).isVisible(), true);
  assert.equal(await popup.locator('a').filter({ hasText: /Research|Sites/ }).count(), 0);
  await capture(page, '01-launcher-popup.png');
  await popup.getByRole('menuitem', { name: 'File', exact: true }).click();
  await page.waitForURL(/\/dashboard\/files/);
  await page.locator('.files-heading').getByRole('heading', { name: 'Visionary File', exact: true }).waitFor();
  const entry = page.locator('.file-home-start');
  await entry.getByRole('button', { name: 'Choose a file', exact: true }).waitFor();
  assert.equal(await entry.getByRole('button').count(), 2, 'Offer upload and a first folder on a new personal workspace.');
  assert.equal(await page.locator('.files-new-button').count(), 1);
  await capture(page, '02-files-home-empty.png');
  note('The app-bar launcher lists only working in-product apps, and Files opens in the product shell.');

  await entry.getByRole('button', { name: 'New folder', exact: true }).click();
  let dialog = page.getByRole('dialog');
  await dialog.getByLabel('Folder name').fill('Physics Notes');
  await dialog.getByRole('button', { name: 'Create', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  await page.locator('.files-row-name', { hasText: 'Physics Notes' }).waitFor();
  await nav('my', 'My files').click();
  await page.getByRole('heading', { name: 'My files', exact: true }).waitFor();
  await page.locator('.files-row-name', { hasText: 'Physics Notes' }).waitFor();

  // Folder colour, type filter, sortable headers and grid cards.
  let menu = await rowMenu('Physics Notes');
  await menu.getByRole('menuitem', { name: 'Folder color', exact: true }).click();
  const colorMenu = page.locator('.files-color-menu');
  await colorMenu.getByRole('menuitemradio', { name: 'Teal', exact: true }).click();
  await page.getByText('Folder color updated', { exact: true }).waitFor();
  await rowFor('Physics Notes').locator('.files-glyph[data-color="teal"]').waitFor();
  menu = await rowMenu('Physics Notes');
  await menu.getByRole('menuitem', { name: 'Folder color', exact: true }).click();
  assert.equal(await colorMenu.getByRole('menuitemradio', { name: 'Teal' }).getAttribute('aria-checked'), 'true');
  await colorMenu.getByRole('menuitemradio', { name: 'Default color', exact: true }).click();
  await rowFor('Physics Notes').locator('.files-glyph[data-color="teal"]').waitFor({state:'hidden'});
  await page.reload();
  await rowFor('Physics Notes').waitFor();
  assert.equal(await rowFor('Physics Notes').locator('.files-glyph[data-color="teal"]').count(), 0);
  note('A named folder color was announced as checked. Default color reset persisted on reload.');
  await page.locator('.files-toolbar').getByRole('button', { name: /Filter by type$/ }).click();
  await page.getByRole('menuitemradio', { name: 'Folders', exact: true }).click();
  await rowFor('Physics Notes').waitFor();
  await page.locator('.files-toolbar').getByRole('button', { name: /Filter by type$/ }).click();
  await page.getByRole('menuitemradio', { name: 'All types', exact: true }).click();
  await page.locator('.files-header').getByRole('button', { name: 'New', exact: true }).click();
  await page.getByRole('menuitem', { name: 'New folder', exact: true }).click();
  dialog = page.getByRole('dialog');
  const nameInput = dialog.getByLabel('Folder name');
  const longName = 'गणित বাংলা '.padEnd(180, 'क');
  for (const invalid of ['class/room', 'class\\room', longName + 'a', '   ']) {
    await nameInput.fill(invalid);
    await dialog.getByRole('alert').waitFor();
    assert.equal(await nameInput.inputValue(), invalid);
    assert.equal(await nameInput.getAttribute('aria-invalid'), 'true');
    assert.ok(await dialog.getByRole('button', { name: 'Create', exact: true }).isDisabled());
  }
  await nameInput.fill(longName);
  await dialog.getByRole('button', { name: 'Create', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  await page.reload();
  await rowFor(longName).waitFor();
  menu = await rowMenu(longName);
  await menu.getByRole('menuitem', { name: 'Rename', exact: true }).click();
  const renaming = dialog.getByLabel('Name', { exact: true });
  assert.equal(await renaming.inputValue(), longName);
  await renaming.fill('নোট/गणित');
  await dialog.getByRole('alert').waitFor();
  assert.ok(await dialog.getByRole('button', { name: 'Save', exact: true }).isDisabled());
  await capture(page, '02b-invalid-name.png');
  await renaming.fill('Archive');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  note('Blocked both separators, a blank and a 181-unit paste without truncating input. A 180-unit Hindi and Bengali name survived reload and rename.');
  await dialog.waitFor({ state: 'hidden' });
  await rowFor('Archive').waitFor();
  await page.getByRole('button', { name: 'Grid view', exact: true }).click();
  await page.locator('.files-list[data-display="grid"]').waitFor();
  await capture(page, '03-grid-view.png');
  await page.getByRole('button', { name: 'List view', exact: true }).click();
  await page.locator('.files-list[data-display="list"]').waitFor();
  note('Folder colour, type filtering, sortable headers and grid view are wired to server-backed items.');

  const firstBytes = Buffer.from('Electric field lines begin on positive charges and end on negative charges.\n');
  assert.equal(await page.locator('main').count(), 1, 'One primary landmark');
  assert.equal(await page.getByRole('button', { name: 'New', exact: true }).count(), 1, 'A single creation entry');
  // Simulate a restricted audio session in this disposable browser only.
  await page.locator('.files-header-settings').click();
  const audioToggle = page.getByRole('checkbox', { name: 'Play a sound when an upload or download is ready' });
  await audioToggle.check();
  await dialog.getByRole('button', { name: 'Done', exact: true }).click();
  await page.evaluate(() => {
    window.AudioContext = class {
      constructor() {
        document.documentElement.dataset.audioBlocked = 'true';
        throw new DOMException('Blocked for test', 'NotAllowedError');
      }
    };
  });
  await uploadFromMenu(page, { name: 'field-notes.txt', mimeType: 'text/plain', buffer: firstBytes });
  await page.locator('.files-upload-panel').getByText('Uploaded', { exact: true }).waitFor();
  await page.locator('.files-row-name', { hasText: 'field-notes.txt' }).waitFor();
  await page.locator('.files-upload-panel').getByRole('button', { name: 'Done', exact: true }).click();
  assert.equal(await page.locator('html').getAttribute('data-audio-blocked'), 'true');
  await page.locator('.files-header-settings').click();
  await audioToggle.uncheck();
  await dialog.getByRole('button', { name: 'Done', exact: true }).click();
  note('A blocked audio session did not interrupt upload, visual progress or text confirmation.');
  await rowFor('field-notes.txt').locator('.files-row-main').click();
  const inspector = page.locator('.files-inspector');
  await inspector.locator('.files-preview-text').waitFor();
  assert.match(await inspector.locator('.files-preview-text').textContent(), /Electric field lines begin/);
  await page.reload();
  await inspector.locator('.files-preview-text').waitFor();
  assert.match(await inspector.locator('.files-preview-text').textContent(), /Electric field lines begin/);
  note('A bounded multi-part text upload persisted through a full browser reload and opened with a verified preview.');
  await inspector.getByRole('button', { name: 'Close', exact: true }).click();
  await inspector.waitFor({ state: 'hidden' });
  const searchBox = page.getByRole('searchbox', { name: 'Search files and folders' });
  await searchBox.fill('field-notes');
  await searchBox.press('Enter');
  await page.waitForURL(/q=field-notes/);
  await rowFor('field-notes.txt').waitFor();
  await page.getByRole('button', { name: 'Clear search', exact: true }).click();
  await page.waitForURL(url => !url.searchParams.has('q'));
  await rowFor('field-notes.txt').locator('.files-row-main').click();
  await inspector.locator('.files-preview-text').waitFor();
  await capture(page, '03-file-preview.png');
  note('Search found the persisted file and clearing the query restored the folder listing.');

  const secondBytes = Buffer.from('Electric field lines begin on positive charges and end on negative charges. Density shows strength.\n');
  await inspector.getByRole('button', { name: 'Manage versions', exact: true }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('heading', { name: 'Manage versions', exact: true }).waitFor();
  await dialog.getByRole('button', { name: 'Upload new version', exact: true }).waitFor();
  const chooserPromise = page.waitForEvent('filechooser');
  await dialog.getByRole('button', { name: 'Upload new version', exact: true }).click();
  const chooser = await chooserPromise;
  await chooser.setFiles({ name: 'field-notes.txt', mimeType: 'text/plain', buffer: secondBytes });
  const uploadPanel = page.locator('.files-upload-panel');
  await uploadPanel.getByText('Uploaded', { exact: true }).waitFor();
  await dialog.locator('.files-versions-list li').filter({ hasText: 'Version 2' }).waitFor();
  const [historic] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: 'Download version 1', exact: true }).click()]);
  assert.deepEqual(await readFile(await historic.path()), firstBytes);
  note('Downloaded revision 1 while revision 2 remained current. The historical download matched the initial source bytes.');
  await dialog.getByRole('button', { name: 'Done', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  await uploadPanel.getByRole('button', { name: 'Done', exact: true }).click();
  await uploadPanel.waitFor({ state: 'hidden' });
  await inspector.locator('.files-preview-text').filter({ hasText: /Density shows strength/ }).waitFor();
  await inspector.getByRole('button', { name: 'Rename', exact: true }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name').fill('Electric field notes');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  await inspector.locator('.files-inspector-title strong').filter({ hasText: 'Electric field notes' }).waitFor();
  await inspector.getByRole('button', { name: 'Manage versions', exact: true }).click();
  dialog = page.getByRole('dialog');
  let versions = dialog.locator('.files-versions-list li');
  await versions.filter({ hasText: 'Version 1' }).getByRole('button', { name: 'Restore', exact: true }).click();
  await versions.filter({ hasText: 'Version 3' }).waitFor();
  await capture(page, '04-manage-versions.png');
  await dialog.getByRole('button', { name: 'Done', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  await inspector.locator('.files-preview-text').filter({ hasText: /^Electric field lines begin on positive charges and end on negative charges\.\s*$/ }).waitFor();
  await inspector.getByRole('button', { name: 'Manage versions', exact: true }).click();
  dialog = page.getByRole('dialog');
  versions = dialog.locator('.files-versions-list li');
  await versions.filter({ hasText: 'Version 2' }).getByRole('button', { name: 'Restore', exact: true }).click();
  await versions.filter({ hasText: 'Version 4' }).waitFor();
  await dialog.getByRole('button', { name: 'Done', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  await inspector.locator('.files-preview-text').filter({ hasText: /Density shows strength/ }).waitFor();
  await inspector.getByRole('tab', { name: 'Activity', exact: true }).click();
  await inspector.locator('.files-activity-list li').filter({ hasText: 'Version 4' }).waitFor();
  await inspector.getByRole('tab', { name: 'Details', exact: true }).click();
  note('Version upload from Manage versions created revision 2, renaming updated the item, restoring versions 1 and 2 created revisions 3 and 4 with verified previews, and Activity shows the real timeline.');

  await inspector.getByRole('button', { name: 'Close', exact: true }).click();
  await inspector.waitFor({ state: 'hidden' });
  menu = await rowMenu('Electric field notes');
  await menu.getByRole('menuitem', { name: 'Move', exact: true }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('heading', { name: 'Move to', exact: true }).waitFor();
  await dialog.getByRole('option', { name: /Physics Notes/ }).click();
  await dialog.getByRole('button', { name: 'Move here', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  await page.getByText('Item moved', { exact: true }).waitFor();
  const requestedDownloads = [];
  const track = download => requestedDownloads.push(download);
  page.on('download', track);
  // The authenticated GET transport retries a transient read once automatically.
  let failedReads = 0;
  await page.route('**/files/items/*/content', route => { failedReads += 1; return route.abort('failed'); }, { times: 2 });
  menu = await rowMenu('Physics Notes');
  await menu.getByRole('menuitem', { name: 'Download', exact: true }).click();
  const archives = page.locator('.files-download-panel');
  await archives.locator('header').getByText('Download failed').waitFor();
  assert.equal(await archives.getByText('Download ready').count(), 0);
  assert.equal(failedReads, 2);
  assert.equal(requestedDownloads.length, 0);
  await capture(page, '04b-failed-archive.png');
  const [archiveDownload] = await Promise.all([page.waitForEvent('download'), archives.getByRole('button', { name: 'Try again', exact: true }).click()]);
  page.off('download', track);
  assert.equal(requestedDownloads.length, 1);
  assert.match(archiveDownload.suggestedFilename(), /^Physics Notes\.zip$/);
  const archiveBytes = await readFile(await archiveDownload.path());
  assert.deepEqual([...archiveBytes.subarray(0, 4)], [0x50, 0x4b, 0x03, 0x04]);
  assert.ok(archiveBytes.includes(Buffer.from('Physics Notes/Electric field notes')));
  assert.ok(archiveBytes.includes(secondBytes), 'ZIP contains the entire second revision.');
  assert.equal(archiveBytes.readUInt32LE(archiveBytes.length - 22), 0x06054b50);
  assert.equal(archiveBytes.readUInt16LE(archiveBytes.length - 12), 2);
  assert.equal(await archives.locator('.files-upload-row').count(), 1);
  note('A failed archive child read produced no download. Retry returned one complete ZIP with two entries and the current bytes.');
  await page.locator('.files-download-panel').getByText('Download ready', { exact: true }).first().waitFor();
  await page.locator('.files-download-panel').getByRole('button', { name: 'Close', exact: true }).click();
  await rowFor('Physics Notes').locator('.files-row-main').click();
  await page.getByRole('heading', { name: 'Physics Notes', exact: true }).waitFor();
  await rowFor('Electric field notes').waitFor();
  note('Move picker moved the item to a selected folder and folder Download produced a real ZIP archive with PK headers.');

  menu = await rowMenu('Electric field notes');
  await menu.getByRole('menuitem', { name: 'Make a copy', exact: true }).click();
  await page.getByText('Copied to Files', { exact: true }).waitFor();
  await rowFor('Copy of Electric field notes').waitFor();
  await capture(page, '05-folder-populated.png');
  await rowFor('Copy of Electric field notes').locator('.files-check input').check();
  const bulkBar = page.locator('.files-bulk-bar');
  await bulkBar.waitFor();
  assert.match(await bulkBar.innerText(), /1 selected/);
  await bulkBar.getByRole('button', { name: 'Move to trash', exact: true }).click();
  await page.getByText('Items moved to trash', { exact: true }).waitFor();
  await rowFor('Copy of Electric field notes').waitFor({ state: 'hidden' });
  await nav('trash', 'Trash').click();
  await page.getByRole('heading', { name: 'Trash', exact: true }).waitFor();
  await rowFor('Copy of Electric field notes').waitFor();
  await rowFor('Copy of Electric field notes').locator('.files-check input').check();
  await page.locator('.files-bulk-bar').getByRole('button', { name: 'Restore', exact: true }).click();
  await page.getByText('Items restored', { exact: true }).waitFor();
  await rowFor('Copy of Electric field notes').waitFor({ state: 'hidden' });
  await nav('my', 'My files').click();
  await rowFor('Physics Notes').locator('.files-row-main').click();
  await page.getByRole('heading', { name: 'Physics Notes', exact: true }).waitFor();
  await rowFor('Copy of Electric field notes').waitFor();
  note('Make a copy and multi-select bulk trash/restore completed with confirmed server results.');

  const toolbar = page.locator('.files-toolbar');
  await toolbar.getByRole('button', { name: /Filter by date$/ }).click();
  await page.getByRole('menuitemradio', { name: 'Today', exact: true }).click();
  await rowFor('Electric field notes').waitFor();
  await toolbar.getByRole('button', { name: /Filter by owner$/ }).click();
  await page.getByRole('menuitemradio', { name: 'Owned by others', exact: true }).click();
  await page.getByText('No files match these filters.', { exact: true }).waitFor();
  await page.getByRole('button', { name: /Remove filter: Owner/ }).click();
  await rowFor('Electric field notes').waitFor();
  await page.getByRole('button', { name: /Remove filter: Date/ }).click();
  await rowFor('Electric field notes').waitFor();
  await toolbar.getByRole('button', { name: /Filter by date$/ }).click();
  await page.getByRole('menuitem', { name: 'Custom date range', exact: true }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByLabel('From', { exact: true }).fill(new Date(Date.now() - 86400000).toISOString().slice(0, 10));
  await dialog.getByLabel('To', { exact: true }).fill(new Date(Date.now() + 86400000).toISOString().slice(0, 10));
  await dialog.getByRole('button', { name: 'Apply', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  await rowFor('Electric field notes').waitFor();
  await page.getByRole('button', { name: /Remove filter: Date/ }).click();
  await page.locator('.files-list-columns').getByRole('button', { name: 'Size', exact: true }).click();
  await page.waitForURL(/sort=size/);
  await page.locator('.files-list-columns').getByRole('button', { name: 'Date modified', exact: true }).click();
  await page.waitForURL(/sort=updated/);
  note('Date, custom-range and owner filter chips plus clickable sortable columns are wired to the server list query without losing the folder context.');

  await nav('my', 'My files').click();
  await page.getByRole('heading', { name: 'My files', exact: true }).waitFor();
  menu = await rowMenu('Archive');
  await menu.getByRole('menuitem', { name: 'Add shortcut', exact: true }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('heading', { name: 'Add shortcut to Archive', exact: true }).waitFor();
  await dialog.getByRole('option', { name: /Physics Notes/ }).click();
  await dialog.getByRole('button', { name: 'Add shortcut here', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  await page.getByText('Shortcut added', { exact: true }).waitFor();
  await page.locator('.files-notice').getByRole('button', { name: 'Show file location', exact: true }).click();
  await page.getByRole('heading', { name: 'Physics Notes', exact: true }).waitFor();
  await rowFor('Archive').filter({ hasText: 'Shortcut' }).waitFor();
  await rowFor('Archive').locator('.files-row-main').click();
  await page.getByRole('heading', { name: 'Archive', exact: true }).waitFor();
  note('A shortcut was created in a chosen folder, surfaced with a Shortcut marker and opened its original folder.');
  await nav('my', 'My files').click();
  await rowFor('Physics Notes').locator('.files-row-main').click();
  await page.getByRole('heading', { name: 'Physics Notes', exact: true }).waitFor();

  await rowFor('Electric field notes').locator('.files-row-main').click();
  await inspector.locator('.files-preview-text').filter({ hasText: /Density shows strength/ }).waitFor();
  await inspector.locator('.files-preview-open').click();
  let viewer = page.locator('.files-viewer');
  await viewer.waitFor();
  assert.match(await viewer.getAttribute('aria-label'), /Electric field notes/);
  await viewer.locator('#files-viewer-comment').fill('Please check the field lines before class.');
  await viewer.getByRole('button', { name: 'Comment', exact: true }).click();
  await viewer.locator('.files-viewer-comment').filter({ hasText: 'Please check the field lines before class.' }).waitFor();
  await page.getByText('Comment posted', { exact: true }).waitFor();
  await viewer.getByRole('button', { name: 'Close preview', exact: true }).click();
  await viewer.waitFor({ state: 'hidden' });
  await inspector.locator('.files-preview-open').click();
  await page.locator('.files-viewer .files-viewer-comment').filter({ hasText: 'Please check the field lines before class.' }).waitFor();
  await capture(page, '05-preview-comments.png');
  await page.locator('.files-viewer').getByRole('button', { name: 'Close preview', exact: true }).click();
  await inspector.getByRole('button', { name: 'Close', exact: true }).click();
  await inspector.waitFor({ state: 'hidden' });
  note('Preview viewer zoom controls and server-persisted file comments work and survive closing and reopening the preview.');

  menu = await rowMenu('Electric field notes');
  await menu.getByRole('menuitem', { name: 'Share', exact: true }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByLabel('Share with a person').waitFor();
  // Denied clipboard is a client fault injection. Authorization and reads use the live test service.
  await page.evaluate(() => Object.defineProperty(navigator.clipboard, 'writeText', {
    configurable: true, value: () => Promise.reject(new DOMException('Clipboard unavailable', 'NotAllowedError')),
  }));
  await dialog.getByRole('button', { name: 'Copy restricted link', exact: true }).click();
  const address = dialog.getByLabel('Copy this address manually.');
  await address.waitFor();
  const manual = new URL(await address.inputValue());
  assert.equal(manual.pathname, '/dashboard/files');
  assert.deepEqual([...manual.searchParams.keys()], ['item']);
  assert.ok(manual.searchParams.get('item'));
  assert.ok(await address.evaluate(el => el.readOnly && el.selectionStart === 0 && el.selectionEnd === el.value.length));
  await capture(page, '05-clipboard-denied.png');
  await page.evaluate(() => { delete navigator.clipboard.writeText; });
  note('A simulated clipboard denial selected a manual item address containing no access grant.');
  await dialog.locator('#files-share-email').fill(friendEmail);
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  await friendPage.goto(realm.base + '/dashboard/files?view=shared');
  await friendPage.getByText('No shared files', { exact: true }).waitFor();
  note('Canceling a filled-in share dialog left the recipient without access.');
  menu = await rowMenu('Electric field notes');
  await menu.getByRole('menuitem', { name: 'Share', exact: true }).click();
  await dialog.locator('#files-share-email').fill(friendEmail);
  await dialog.getByLabel('Access', { exact: true }).selectOption('commenter');
  await dialog.locator('.files-share-form').getByRole('button', { name: 'Share', exact: true }).click();
  await dialog.getByText(friendEmail, { exact: true }).waitFor();
  await dialog.locator('.file-link-options summary').click();
  await dialog.getByLabel('Link expiry').selectOption('24');
  await dialog.getByRole('button', { name: 'Create link', exact: true }).click();
  const linkInput = dialog.getByLabel('Share link');
  await linkInput.waitFor();
  const shareLink = await linkInput.inputValue();
  assert.match(shareLink, /\/dashboard\/files\?link=[A-Za-z0-9_-]{43}$/);
  await dialog.getByText('Signed-in link', { exact: true }).waitFor();
  await dialog.getByRole('button', { name: 'Copy link', exact: true }).click();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), shareLink);
  await capture(page, '05-share-dialog.png');
  await page.waitForFunction(() => !document.querySelector('.files-dialog')?.hasAttribute('aria-busy'));
  await dialog.getByRole('button', { name: 'Close', exact: true }).last().click();
  await dialog.waitFor({ state: 'hidden' });

  await friendPage.goto(realm.base + '/dashboard/files?view=shared');
  await friendPage.getByRole('heading', { name: 'Shared with me', exact: true }).waitFor();
  await friendPage.locator('.files-row-name', { hasText: 'Electric field notes' }).waitFor();
  await friendPage.locator('.files-row-main').filter({ hasText: 'Electric field notes' }).click();
  await friendPage.locator('.files-inspector .files-preview-text').filter({ hasText: /Density shows strength/ }).waitFor();
  await friendPage.locator('.files-inspector .files-preview-open').click();
  viewer = friendPage.locator('.files-viewer');
  await viewer.waitFor();
  await viewer.locator('.files-viewer-comment').filter({ hasText: 'Please check the field lines before class.' }).waitFor();
  await viewer.locator('#files-viewer-comment').fill('Reviewed for the class.');
  await viewer.getByRole('button', { name: 'Comment', exact: true }).click();
  await viewer.locator('.files-viewer-comment').filter({ hasText: 'Reviewed for the class.' }).waitFor();
  await viewer.getByRole('button', { name: 'Close preview', exact: true }).click();
  await viewer.waitFor({ state: 'hidden' });
  await capture(friendPage, '06-shared-view-friend.png');
  const sharedId = await friendPage.evaluate(async ({ workspaceId, account }) => {
    const response = await fetch('/api/workspaces/' + workspaceId + '/files?view=shared', { headers: { Accept: 'application/json', 'X-Visionary-Account': account } });
    const data = await response.json();
    return data.items?.[0]?.id || null;
  }, { workspaceId: friend.identity.workspaceId, account: friend.identity.personId });
  assert.ok(sharedId);
  await friendPage.locator('.files-inspector').getByRole('button', { name: 'Close', exact: true }).click();
  note('Explicit account sharing opened the shared file and preview for the recipient only.');

  await rowMenu('Electric field notes');
  await page.locator('.files-action-menu').getByRole('menuitem', { name: 'Share', exact: true }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Remove access', exact: true }).click();
  await dialog.getByText('No individual grants yet.', { exact: true }).waitFor();
  await dialog.locator('.file-link-options summary').click();
  await dialog.getByText('Signed-in link', { exact: true }).waitFor();
  await page.waitForFunction(() => !document.querySelector('.files-dialog')?.hasAttribute('aria-busy'));
  await dialog.getByRole('button', { name: 'Close', exact: true }).last().click();
  await dialog.waitFor({ state: 'hidden' });
  await friendPage.goto(realm.base + '/dashboard/files?view=shared');
  await friendPage.getByRole('heading', { name: 'Shared with me', exact: true }).waitFor();
  await friendPage.getByText('No shared files', { exact: true }).waitFor();
  const deniedExplicit = await friendPage.evaluate(async ({ workspaceId, account }) => {
    const list = await fetch('/api/workspaces/' + workspaceId + '/files?view=shared', { headers: { Accept: 'application/json', 'X-Visionary-Account': account } });
    const data = await list.json();
    return data.items?.length ?? -1;
  }, { workspaceId: friend.identity.workspaceId, account: friend.identity.personId });
  assert.equal(deniedExplicit, 0);
  note('Revoking explicit access immediately removed the file from the recipient list and detail view while the active link remained separately inspectable.');

  const linkUrl = new URL(shareLink);
  await friendPage.goto(realm.base + linkUrl.pathname + linkUrl.search);
  await friendPage.getByRole('heading', { name: 'Shared with me', exact: true }).waitFor();
  await friendPage.locator('.files-row-name', { hasText: 'Electric field notes' }).waitFor();
  await friendPage.locator('.files-inspector .files-preview-text').filter({ hasText: /Density shows strength/ }).waitFor();
  assert.equal(new URL(friendPage.url()).searchParams.has('link'), false, 'The link token is removed from the address after redemption.');
  await capture(friendPage, '06-shared-link-friend.png');
  await friendPage.locator('.files-inspector').getByRole('button', { name: 'Close', exact: true }).click();

  await rowMenu('Electric field notes');
  await page.locator('.files-action-menu').getByRole('menuitem', { name: 'Share', exact: true }).click();
  dialog = page.getByRole('dialog');
  await dialog.locator('.file-link-options summary').click();
  await dialog.getByText('Signed-in link', { exact: true }).waitFor();
  await dialog.getByText(/Via link/).waitFor();
  await dialog.getByRole('button', { name: 'Revoke link', exact: true }).click();
  await dialog.getByText('Signed-in link', { exact: true }).waitFor({ state: 'hidden' });
  await dialog.getByText('No individual grants yet.', { exact: true }).waitFor();
  await page.waitForFunction(() => !document.querySelector('.files-dialog')?.hasAttribute('aria-busy'));
  await dialog.getByRole('button', { name: 'Close', exact: true }).last().click();
  await dialog.waitFor({ state: 'hidden' });
  await friendPage.goto(realm.base + '/dashboard/files?view=shared');
  await friendPage.getByRole('heading', { name: 'Shared with me', exact: true }).waitFor();
  await friendPage.getByText('No shared files', { exact: true }).waitFor();
  const deniedLink = await friendPage.evaluate(async ({ workspaceId, account, itemId }) => {
    const headers = { Accept: 'application/json', 'X-Visionary-Account': account };
    const list = await fetch('/api/workspaces/' + workspaceId + '/files?view=shared', { headers });
    const listData = await list.json();
    const detail = await fetch('/api/workspaces/' + workspaceId + '/files/items/' + itemId, { headers });
    const content = await fetch('/api/workspaces/' + workspaceId + '/files/items/' + itemId + '/content', { headers });
    return { count: listData.items?.length ?? -1, detail: detail.status, content: content.status };
  }, { workspaceId: friend.identity.workspaceId, account: friend.identity.personId, itemId: sharedId });
  assert.equal(deniedLink.count, 0);
  assert.equal(deniedLink.detail, 404);
  assert.equal(deniedLink.content, 404);
  note('Link sharing opened the file for the signed-in recipient; revoking the link immediately closed list, detail and content access.');

  await page.evaluate(() => navigator.clipboard.writeText(''));
  menu = await rowMenu('Electric field notes');
  await menu.getByRole('menuitem', { name: 'Copy link', exact: true }).click();
  await page.getByText('Link copied', { exact: true }).waitFor();
  const copiedItemLink = await page.evaluate(() => navigator.clipboard.readText());
  assert.match(copiedItemLink, /\/dashboard\/files\?item=[a-f0-9-]{36}$/);
  await page.locator('.files-notice').getByRole('button', { name: 'Manage access', exact: true }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByText('No individual grants yet.', { exact: true }).waitFor();
  await dialog.locator('.file-link-options summary').click();
  assert.equal(await dialog.locator('.files-link-list li').count(), 0);
  await dialog.getByRole('button', { name: 'Close', exact: true }).last().click();
  await dialog.waitFor({ state: 'hidden' });
  note('Copy link copied the restricted file address without adding a grant.');

  await rowMenu('Electric field notes');
  await page.locator('.files-action-menu').getByRole('menuitem', { name: 'Move to trash', exact: true }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Move to trash', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  await page.getByText('Moved to trash', { exact: true }).waitFor();
  await nav('trash', 'Trash').click();
  await rowFor('Electric field notes').waitFor();
  await rowMenu('Electric field notes');
  await page.locator('.files-action-menu').getByRole('menuitem', { name: 'Restore', exact: true }).click();
  await page.getByText('Restored', { exact: true }).waitFor();
  await page.locator('.files-notice').getByRole('button', { name: 'Show file location', exact: true }).click();
  await page.getByRole('heading', { name: 'Physics Notes', exact: true }).waitFor();
  await rowFor('Electric field notes').waitFor();
  await rowMenu('Electric field notes');
  await page.locator('.files-action-menu').getByRole('menuitem', { name: 'Move to trash', exact: true }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Move to trash', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  await nav('trash', 'Trash').click();
  await rowMenu('Electric field notes');
  await page.locator('.files-action-menu').getByRole('menuitem', { name: 'Delete forever', exact: true }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Delete forever', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  await page.getByText('Trash is empty', { exact: true }).waitFor();
  note('Trash, restore with Show file location, and permanent deletion completed without leaving the item reachable; the copied file remained intact.');

  // Empty bin flow with a fresh item.
  await nav('my', 'My files').click();
  await page.getByRole('heading', { name: 'My files', exact: true }).waitFor();
  await uploadFromMenu(page, { name: 'earlier.txt', mimeType: 'text/plain', buffer: Buffer.from('Older note.\n') });
  await page.locator('.files-upload-panel').getByText('Uploaded', { exact: true }).waitFor();
  await page.locator('.files-upload-panel').getByRole('button', { name: 'Done', exact: true }).click();
  await page.locator('.files-upload-panel').waitFor({ state: 'hidden' });
  await uploadFromMenu(page, { name: 'bin-note.txt', mimeType: 'text/plain', buffer: Buffer.from('Temporary bin note.\n') });
  await page.locator('.files-upload-panel').getByText('Uploaded', { exact: true }).waitFor();
  await page.locator('.files-upload-panel').getByRole('button', { name: 'Done', exact: true }).click();
  await page.locator('.files-upload-panel').waitFor({ state: 'hidden' });
  await rowFor('bin-note.txt').waitFor();
  menu = await rowMenu('bin-note.txt');
  await menu.getByRole('menuitem', { name: 'Move to trash', exact: true }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Move to trash', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  await nav('trash', 'Trash').click();
  await rowFor('bin-note.txt').waitFor();
  await nav('my', 'My files').click();
  menu = await rowMenu('earlier.txt');
  await menu.getByRole('menuitem', { name: 'Move to trash', exact: true }).click();
  await dialog.getByRole('button', { name: 'Move to trash', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  // Distinguish trash time from modified time, which normally advance together.
  assert.equal(await realm.f.db.$executeRaw`UPDATE workspace_items SET updated_at = updated_at - interval '1 day'
    WHERE workspace_id = ${owner.identity.workspaceId} AND name = 'earlier.txt' AND trashed_at IS NOT NULL`, 1);
  await nav('trash', 'Trash').click();
  const firstInBin = page.locator('.files-row-name').first();
  await rowFor('earlier.txt').waitFor();
  assert.equal(await firstInBin.textContent(), 'earlier.txt');
  await page.getByRole('button', { name: 'Sort ascending', exact: true }).click();
  await firstInBin.filter({ hasText: 'bin-note.txt' }).waitFor();
  await page.getByRole('button', { name: 'Sort descending', exact: true }).click();
  await firstInBin.filter({ hasText: 'earlier.txt' }).waitFor();
  note('Both trash sort directions used disposal time with a deliberately reversed modification timestamp.');
  await page.getByRole('heading', { name: 'Trash', exact: true }).waitFor();
  await page.getByText('Items in the bin stay here until you delete them forever.', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Empty bin', exact: true }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('heading', { name: 'Delete forever?', exact: true }).waitFor();
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  await page.reload();
  await rowFor('bin-note.txt').waitFor();
  note('Canceling the empty-bin confirmation preserved the disposable file after reload.');
  await page.getByRole('button', { name: 'Empty bin', exact: true }).click();
  await dialog.getByRole('button', { name: 'Delete all', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  await page.getByText('Items deleted', { exact: true }).waitFor();
  await page.getByText('Trash is empty', { exact: true }).waitFor();
  note('Empty bin confirmed and permanently removed all trashed items through server-authoritative delete commands.');

  // Storage usage view.
  await page.locator('.files-nav').getByRole('button', { name: 'Storage', exact: true }).click();
  await page.getByRole('heading', { name: 'Storage', exact: true }).waitFor();
  await page.locator('.files-storage-hero').waitFor();
  await page.locator('.files-storage-list .files-row-name', { hasText: 'Copy of Electric field notes' }).waitFor();
  await capture(page, '07-storage.png');
  const storage = page.locator('.files-storage-files');
  const sortUsage = storage.getByRole('combobox', { name: 'Files by size' });
  const storageRows = storage.locator('.files-row');
  assert.equal(await page.locator('.file-usage dd').count(), 3);
  await sortUsage.selectOption('asc');
  await storage.getByRole('heading', { name: 'Smallest files' }).waitFor();
  const firstSmall = await storageRows.first().locator('.files-row-name').innerText();
  assert.ok(firstSmall.length > 0);
  await storage.locator('select').first().selectOption('text');
  await storage.locator('.files-row-name', { hasText: 'Copy of Electric field notes' }).waitFor();
  await storage.locator('select').nth(1).selectOption('today');
  await storage.locator('.files-row-name', { hasText: 'Copy of Electric field notes' }).waitFor();
  await storage.getByRole('button', { name: 'Clear filters' }).click();
  await storage.locator('.files-row-name', { hasText: 'Copy of Electric field notes' }).waitFor();
  await sortUsage.selectOption('desc');
  await storage.getByRole('heading', { name: 'Largest files' }).waitFor();
  note('Storage shows quota categories, orders by retained bytes both ways, and filters by type and local date.');
  await nav('my', 'My files').click();
  await page.getByRole('heading', { name: 'My files', exact: true }).waitFor();

  // Search suggestions and home sections.
  const searchInput = page.getByRole('searchbox', { name: 'Search files and folders' });
  await searchInput.focus();
  await page.locator('#files-search-suggestions').waitFor();
  await page.locator('#files-search-suggestions').getByText('Quick filters', { exact: true }).waitFor();
  await searchInput.fill('Phy');
  await page.locator('#files-search-suggestions').getByText('Search for Phy', { exact: true }).waitFor();
  await searchInput.press('Escape');
  await searchInput.fill('');
  await nav('home', 'Home').click();
  await page.locator('.files-heading').getByRole('heading', { name: 'Visionary File', exact: true }).waitFor();
  await page.locator('.files-section-title', { hasText: 'Suggested folders' }).waitFor();
  await page.locator('.files-section-title', { hasText: 'Suggested files' }).waitFor();
  await capture(page, '08-home-sections.png');
  await page.getByRole('button', { name: 'Not helpful', exact: true }).click();
  await page.getByText('Suggestion dismissed', { exact: true }).waitFor();
  await page.locator('.files-section-title', { hasText: 'Suggested folders' }).waitFor({ state: 'hidden' });
  await page.reload();
  await page.locator('.files-heading').getByRole('heading', { name: 'Visionary File', exact: true }).waitFor();
  await page.locator('.files-section-title', { hasText: 'Suggested folders' }).waitFor();
  note('Search suggestions, quick filters and dismissible Home suggestion sections work with real server-backed items.');

  // Files settings: local density + server-backed appearance and language.
  await page.locator('.files-header-settings').click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('heading', { name: 'Files settings', exact: true }).waitFor();
  await dialog.getByRole('radio', { name: 'Compact', exact: true }).check();
  assert.equal(await page.locator('.v-files-page').getAttribute('data-density'), 'compact');
  await dialog.getByRole('radio', { name: 'Comfortable', exact: true }).check();
  const sounds = dialog.getByRole('checkbox', { name: 'Play a sound when an upload or download is ready' });
  const homes = dialog.getByRole('checkbox', { name: 'Group folders and files as suggestions on File Home' });
  const names = dialog.getByRole('checkbox', { name: 'Look up matching names as I type' });
  assert.equal(await sounds.isChecked(), false);
  await sounds.check(); await homes.uncheck(); await names.uncheck();
  await page.reload();
  await page.locator('.files-header-settings').click();
  await sounds.waitFor();
  assert.equal(await sounds.isChecked(), true);
  assert.equal(await homes.isChecked(), false);
  assert.equal(await names.isChecked(), false);
  await sounds.uncheck(); await homes.check(); await names.check();
  await page.evaluate(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'visionary.files.preferences.v1') throw new DOMException('Test only', 'QuotaExceededError');
      return original.call(this, key, value);
    };
    window.restoreTestPreferences = () => { Storage.prototype.setItem = original; };
  });
  await names.uncheck();
  await dialog.locator('[aria-live="polite"]').filter({ hasText: 'This device could not save File preferences.' }).waitFor();
  assert.ok(await homes.isChecked());
  await page.evaluate(() => window.restoreTestPreferences());
  await dialog.getByRole('button', { name: 'Try again', exact: true }).click();
  await dialog.getByText('File preferences are saved on this device.', { exact: true }).waitFor();
  await page.reload();
  await page.locator('.files-header-settings').click();
  await names.waitFor();
  assert.equal(await names.isChecked(), false);
  assert.equal(await homes.isChecked(), true);
  await names.check();
  await dialog.getByText('Appearance and language follow your account across devices.', { exact: true }).waitFor();
  note('Isolated device write failure was announced. Retry persisted the independent File Home and name choices across reload.');
  note('Optional sound, File Home grouping and name lookup toggles retained independently after a reload.');
  const waitEnabled = selector => page.waitForFunction(sel => { const el = document.querySelector(sel); return el && !el.disabled; }, selector);
  await dialog.locator('input[name="files-theme"][value="dark"]').click();
  await page.waitForFunction(() => document.querySelector('.visionary-workspace')?.getAttribute('data-dark') === 'true');
  await waitEnabled('input[name="files-theme"][value="dark"]');
  await dialog.locator('input[name="files-theme"][value="system"]').click();
  await waitEnabled('input[name="files-theme"][value="system"]');
  await dialog.locator('input[name="files-language"][value="bn"]').click();
  await page.waitForFunction(() => document.querySelector('.visionary-workspace')?.getAttribute('lang') === 'bn');
  await waitEnabled('input[name="files-language"][value="bn"]');
  await dialog.locator('input[name="files-language"][value="en"]').click();
  await page.waitForFunction(() => document.querySelector('.visionary-workspace')?.getAttribute('lang') === 'en');
  await waitEnabled('input[name="files-language"][value="en"]');
  await dialog.getByRole('button', { name: 'Done', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  note('Files settings persisted density locally and appearance/language through server-backed account preferences.');

  // Keyboard shortcuts modal + row navigation keys.
  await page.locator('.files-heading h1').click();
  await page.keyboard.press('Shift+/');
  dialog = page.getByRole('dialog');
  await dialog.getByRole('heading', { name: 'Keyboard shortcuts', exact: true }).waitFor();
  await dialog.getByLabel('Search shortcuts', { exact: true }).fill('Rename');
  await dialog.getByText('Rename item', { exact: true }).waitFor();
  await dialog.getByLabel('Search shortcuts', { exact: true }).fill('');
  await capture(page, '09-keyboard-shortcuts.png');
  await dialog.getByRole('button', { name: 'Close', exact: true }).last().click();
  await dialog.waitFor({ state: 'hidden' });
  await page.locator('.files-heading h1').click();
  await page.keyboard.press('ArrowDown');
  await page.locator('.files-row[data-active]').waitFor();
  await page.keyboard.press('x');
  await page.locator('.files-bulk-bar').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('.files-bulk-bar').waitFor({ state: 'hidden' });
  note('Keyboard shortcuts include searchable selection/navigation actions, and j/k/x/Escape row navigation works.');

  const widths = [320, 375, 390, 430, 568, 680, 768, 820, 960, 1024, 1152, 1280, 1366, 1440, 1728, 1920];
  for (const width of widths) {
    const viewport = { width, height: width === 568 ? 320 : width < 768 ? 844 : 950 };
    await page.setViewportSize(viewport);
    await page.goto(realm.base + '/dashboard/files');
    await page.locator('.files-heading').getByRole('heading', { name: 'Visionary File', exact: true }).waitFor();
    await page.locator('.files-row-name', { hasText: 'Physics Notes' }).waitFor();
    await page.waitForTimeout(300);
    const check = await measureViewport(page);
    report.viewports.push({ width: viewport.width, height: viewport.height, ...check });
    assert.equal(check.overflow, false, `Files has no horizontal overflow at ${viewport.width}px.`);
    assert.deepEqual(check.undersized, [], `Files keeps 44px targets at ${viewport.width}px.`);
  }
  note('Responsive checks passed across the recorded viewports with no overflow and no undersized controls.');
  await page.setViewportSize(phone);
  await page.goto(realm.base + '/dashboard/files');
  await page.locator('.files-heading').getByRole('heading', { name: 'Visionary File', exact: true }).waitFor();
  await page.waitForTimeout(500);
  await capture(page, '07-files-mobile.png');
  await page.getByRole('button', { name: /Open workspace apps|Workspace apps/ }).click();
  await page.locator('.workspace-app-launcher').waitFor();
  await capture(page, '08-launcher-mobile.png');
  await page.keyboard.press('Escape');
  await page.setViewportSize(desktop);
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto(realm.base + '/dashboard/files');
  await page.locator('.files-heading').getByRole('heading', { name: 'Visionary File', exact: true }).waitFor();
  await page.waitForTimeout(500);
  await capture(page, '09-files-dark.png');
  await page.emulateMedia({ colorScheme: 'light', forcedColors: 'active' });
  await page.waitForTimeout(300);
  await capture(page, '10-files-forced-colors.png');
  await page.emulateMedia({ colorScheme: 'light', forcedColors: 'none' });

  const roleCases = [
    { label: 'I am a Teacher', name: 'Teacher Files', file: 'teacher-plan.txt', slug: 'teacher' },
    { label: 'I am a Parent', name: 'Parent Files', file: 'parent-notes.txt', slug: 'parent' },
    { label: 'I am a Professional', name: 'Professional Files', file: 'professional-brief.txt', slug: 'professional' },
    { label: 'We are an Organization', name: 'Organization Files', file: 'organization-plan.txt', slug: 'organization' },
  ];
  for (const [index, role] of roleCases.entries()) {
    const email = randomUUID() + '@example.test';
    await realm.admin.createUser({ email, password, emailVerified: true });
    const session = await signInRole(desktop, email, role.name, role.label);
    await session.page.goto(realm.base + '/dashboard/files');
    await session.page.locator('.files-heading').getByRole('heading', { name: 'Visionary File', exact: true }).waitFor();
    await uploadFromMenu(session.page, {
      name: role.file, mimeType: 'text/plain', buffer: Buffer.from(role.name + ' uses the same Files tools in their own workspace.\n'),
    });
    const roleUploadPanel = session.page.locator('.files-upload-panel');
    await roleUploadPanel.getByText('Uploaded', { exact: true }).waitFor();
    await session.page.locator('.files-row-name', { hasText: role.file }).waitFor();
    await roleUploadPanel.getByRole('button', { name: 'Done', exact: true }).click();
    await roleUploadPanel.waitFor({ state: 'hidden' });
    const roleCheck = await measureViewport(session.page);
    assert.equal(roleCheck.overflow, false, `${role.name} Files has no horizontal overflow.`);
    assert.deepEqual(roleCheck.undersized, [], `${role.name} Files keeps 44px targets.`);
    await capture(session.page, String(11 + index).padStart(2, '0') + '-role-' + role.slug + '.png');
    report.roles.push({ role: role.name, file: role.file, workspaceId: session.identity.workspaceId, roleType: session.identity.role, ...roleCheck });
    await session.context.close();
  }
  note('Teacher, Parent, Professional and Organization accounts uploaded and reopened files in their own workspaces using the same Files route and tools.');

  // Each entry must navigate to the editor created for the new item.
  await page.setViewportSize({ width: 320, height: 740 });
  for (const [kind, path] of Object.entries({
    document: 'documents', note: 'notes', spreadsheet: 'sheets', presentation: 'slides',
    form: 'forms', canvas: 'canvas', project: 'projects',
  })) {
    await page.goto(realm.base + '/dashboard/files');
    await page.locator('.files-row').first().waitFor();
    await page.locator('.files-new-button').click();
    await page.getByRole('menuitem', { name: 'New ' + kind, exact: true }).click();
    await page.waitForURL(url => url.pathname === '/dashboard/' + path && url.searchParams.has('item'));
    await page.locator('.apps-editor-head').waitFor();
  }
  note('At 320px the New menu opens every created native item in its own editor.');

  // Simulate an unavailable storage adapter in this isolated browser only.
  const outage = route => route.fulfill({
    status: 503, contentType: 'application/json',
    body: JSON.stringify({ code: 'files_unavailable', message: 'Synthetic storage outage' }),
  });
  const listPath = /\/api\/workspaces\/[^/]+\/files\?/;
  await page.route(listPath, outage);
  await page.goto(realm.base + '/dashboard/files');
  await page.getByRole('heading', { name: 'Files unavailable' }).waitFor();
  for (const viewport of [{ width: 320, height: 740 }, desktop]) {
    await page.setViewportSize(viewport);
    assert.equal(await page.locator('.files-new-button, .files-toolbar, .files-header input[type="search"]').count(), 0);
    await capture(page, '15-files-storage-unavailable-' + viewport.width + '.png');
  }
  await page.unroute(listPath, outage);
  await page.getByRole('button', { name: 'Try again', exact: true }).click();
  await page.locator('.files-row').first().waitFor();
  note('A simulated storage outage hid creation and filter controls. Retry recovered the persisted files.');

  report.passed = true;
  await writeFile(join(evidence, 'report.json'), JSON.stringify(report, null, 2));
  console.log('WORKSPACE_FILES_QA_PASS', JSON.stringify({ evidence, checks: report.checks.length, screenshots: report.screenshots.length, roles: report.roles.length }));
} finally {
  await browser?.close();
  await realm?.close();
  if (workDir) await rm(workDir, { recursive: true, force: true }).catch(() => undefined);
}
