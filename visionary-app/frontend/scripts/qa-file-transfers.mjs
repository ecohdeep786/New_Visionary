import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { startCurriculumRealm } from './curriculum-realm.mjs';
import { fileSessions } from './file-sessions.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const databaseUrl = process.env.DATA_TEST_DATABASE_URL;
assert.ok(databaseUrl && ['127.0.0.1', 'localhost'].includes(new URL(databaseUrl).hostname) && new URL(databaseUrl).pathname === '/visionary_data_test_kan42', 'Use the disposable PostgreSQL test database.');
process.env.DATA_WORKSPACE_SETTINGS_ENABLED = 'true';
const evidence = join(root, 'artifacts/research/visionary-file/transfers');
const workDir = await mkdtemp(join(tmpdir(), 'visionary-workspace-files-qa-'));
await mkdir(evidence, { recursive: true });
const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
const password = 'Files-' + randomBytes(12).toString('hex');
const desktop = { width: 1440, height: 950 };
const phone = { width: 390, height: 844 };
const report = { commit, environment: 'disposable PostgreSQL, Firebase emulators and local private object store', checks: [], screenshots: [], viewports: [], roles: [] };
const note = message => { report.checks.push(message); console.log(message); };
let realm, browser;

try {
  const offset = Number(process.env.FILES_QA_OFFSET ?? 74);
  assert.ok(Number.isInteger(offset) && offset >= 0 && offset < 1000);
  realm = await startCurriculumRealm({ root, workDir, databaseUrl, note, config: {
    base: 'http://127.0.0.1:' + (4320 + offset), apiPort: 3120 + offset,
    authHost: '127.0.0.1:' + (59320 + offset), firestoreHost: '127.0.0.1:' + (58320 + offset),
    hubPort: 44320 + offset, isolatedFrontendBuild: true, syntheticFiles: true, productionDocumentsCommit: commit,
  } });
  const email = randomUUID() + '@example.test';
  await realm.admin.createUser({ email, password, emailVerified: true });
  browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--no-proxy-server'] });
  const { capture, signInRole, uploadFromMenu, measureViewport } = fileSessions({ evidence, report, password, browser, realm });
  const { page, identity } = await signInRole(desktop, email, 'Science Teacher', 'I am a Teacher');
  report.roles = ['teacher'];
  await page.addInitScript({ path: fileURLToPath(new URL('../node_modules/axe-core/axe.min.js', import.meta.url)) });
  const button = (target, name) => target.getByRole('button', { name, exact: true });
  const panel = page.locator('.files-upload-panel');
  const row = name => page.locator('.files-row').filter({ has: page.getByText(name, { exact: true }) });
  const inspector = page.locator('.files-inspector');
  const file = (name, buffer = Buffer.from('Field notes')) => ({ name, buffer, mimeType: 'text/plain' });
  const send = async (...args) => uploadFromMenu(page, file(...args));
  const done = async () => {
    await panel.getByText('Uploaded', { exact: true }).first().waitFor();
    await button(panel, 'Done').click();
    await panel.waitFor({ state: 'hidden' });
  };
  const integrity = async (name, bytes) => {
    await page.reload();
    await row(name).waitFor();
    assert.equal(await row(name).count(), 1);
    await row(name).locator('.files-row-main').click();
    await inspector.locator('.files-preview-text').waitFor();
    const [download] = await Promise.all([page.waitForEvent('download'), button(inspector, 'Download').click()]);
    assert.deepEqual(await readFile(await download.path()), bytes);
    await button(inspector, 'Close').click();
    await inspector.waitFor({ state: 'hidden' });
  };
  const audit = async (view, selector) => {
    const result = await page.evaluate(async target => {
      const { violations, incomplete, passes } = await window.axe.run(target, { runOnly: {
        type: 'tag', values: ['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa'],
      } });
      return { passes: passes.length, incomplete: incomplete.map(item => item.id), violations: violations.map(item => ({
        id: item.id, impact: item.impact, count: item.nodes.length, first: item.nodes.slice(0, 4).map(node => ({ target: node.target, failureSummary: node.failureSummary })),
      })) };
    }, selector);
    report.accessibility ??= {};
    report.accessibility[view] = result;
    note('Accessibility audit ' + view + ' recorded ' + result.violations.length + ' rule violations.');
  };
  await page.goto(realm.base + '/dashboard/files?view=my');
  await page.locator('.files-empty').waitFor();
  await audit('empty', '.v-files-page');
  const multi = Buffer.from('Solve x + 7 = 11.\n'.repeat(35000));
  const broken = 'Interrupted.txt';
  const partOffsets = [];
  page.on('request', req => { if (req.method() === 'PUT' && req.url().includes('/parts/')) partOffsets.push(Number(req.url().split('/').at(-1))); });
  await page.route('**/files/uploads/*/parts/524288', route => route.abort('failed'), { times: 1 });
  await send(broken, multi);
  await button(panel, 'Try again').waitFor();
  await capture(page, '01-disconnected.png');
  await button(panel, 'Try again').click();
  await done();
  await integrity(broken, multi);
  assert.deepEqual(partOffsets, [0, 524288, 524288]);
  report.partOffsets = [...partOffsets];
  note('The second part failed. Retry continued at the confirmed offset. Reload and download verified one byte-identical item.');
  const lost = 'Unconfirmed.txt', bytes = Buffer.from('One completed copy');
  await page.route('**/files/uploads/*/complete', async route => {
    assert.equal((await route.fetch()).status(), 201);
    await route.abort('failed');
  }, { times: 1 });
  await send(lost, bytes);
  await button(panel, 'Try again').click();
  await done();
  await integrity(lost, bytes);
  note('Dropped a real completion receipt after commit. Retry returned the original receipt and exactly one intact file.');
  await send(lost);
  await button(panel, 'Keep both').waitFor();
  await capture(page, '02-duplicate.png');
  await button(panel, 'Keep both').click();
  await done();
  await row(lost).nth(1).waitFor();
  await send(lost);
  await panel.getByText(/Several files have this name/).waitFor();
  assert.equal(await button(panel, 'Upload new version').count(), 0);
  await button(panel, 'Cancel upload').click();
  await button(panel, 'Done').click();
  assert.equal(await row(lost).count(), 2);
  note('Keeping both created two separate items. A third upload offered no ambiguous replacement. Cancel kept both originals.');
  const { db } = realm.f;
  const quotaId = randomUUID();
  await db.$executeRaw`INSERT INTO workspace_items(id, owner_uid, workspace_id, parent_id, kind, name, mime_type, size_bytes, current_revision, created_by, updated_by)
    VALUES (${quotaId}::uuid, ${identity.personId}, ${identity.workspaceId}, NULL, 'file', 'quota-fixture.bin', 'application/octet-stream',
      ${500 * 1024 * 1024}, 1, ${identity.personId}, ${identity.personId})`;
  try {
    await send('Quota.txt');
    await panel.getByText('There is not enough space. Free up storage, then try again.', { exact: true }).waitFor();
    await capture(page, '03-full.png');
  } finally {
    await db.$executeRaw`DELETE FROM workspace_items WHERE id = ${quotaId}::uuid`;
  }
  await button(panel, 'Try again').click();
  await done();
  await integrity('Quota.txt', Buffer.from('Field notes'));
  note('A temporary usage fixture reached the real server quota. Retry after freeing space produced one valid file.');
  let intercepted;
  const entered = new Promise(resolve => { intercepted = resolve; });
  await page.route('**/files/uploads/*/parts/0', route => { intercepted(route); }, { times: 1 });
  await send('Cancelled.txt');
  const held = await Promise.race([entered, delay(15000).then(() => null)]);
  assert.ok(held);
  const [cancelled] = await Promise.all([page.waitForResponse(r => r.url().endsWith('/cancel')), button(panel, 'Cancel upload').click()]);
  await held.abort().catch(() => undefined);
  assert.ok(cancelled.ok());
  await panel.getByText('Upload cancelled', { exact: true }).waitFor();
  await button(panel, 'Done').click();
  await page.reload();
  await row(broken).waitFor();
  assert.equal(await row('Cancelled.txt').count(), 0);
  note('Cancelled a paused multipart transfer. The service acknowledged cancellation and reloading showed no target file.');
  const bytesLimit = 25 * 1024 * 1024;
  const starts = [];
  const observeStart = req => {
    if (req.method() === 'POST' && req.url().endsWith('/files/uploads')) starts.push(req.postDataJSON().declaredSize);
  };
  page.on('request', observeStart);
  await send('Oversized.txt', Buffer.alloc(bytesLimit + 1, 65));
  await panel.getByText('Files must be 25 MB or smaller.', { exact: true }).waitFor();
  assert.deepEqual(starts, []);
  await capture(page, '03b-limit.png');
  await button(panel, 'Done').click();
  await send('Limit.txt', Buffer.alloc(bytesLimit, 65));
  await panel.getByText('Uploaded', { exact: true }).waitFor({ timeout: 120000 });
  await done();
  page.off('request', observeStart);
  assert.deepEqual(starts, [bytesLimit]);
  const [full] = await Promise.all([
    page.waitForEvent('download'),
    (async () => {
      await row('Limit.txt').getByRole('button', { name: /More actions/ }).click();
      await page.locator('.files-action-menu').getByRole('menuitem', { name: 'Download', exact: true }).click();
    })(),
  ]);
  assert.ok((await readFile(await full.path())).equals(Buffer.alloc(bytesLimit, 65)));
  const csrf = await (await page.request.get(realm.base + '/api/auth/csrf')).json();
  const oversized = await page.request.post(realm.base + '/api/workspaces/' + identity.workspaceId + '/files/uploads', {
    headers: { Origin: realm.base, 'X-CSRF-Token': csrf.token, 'X-Visionary-Account': identity.personId },
    data: { version: 1, commandId: randomUUID(), declaredSize: bytesLimit + 1, expectedDigest: 'a'.repeat(64),
      declaredType: 'text/plain', name: 'Oversized.txt', parentId: null, targetItemId: null },
  });
  assert.equal(oversized.status(), 400);
  assert.equal(await row('Oversized.txt').count(), 0);
  note('25 MiB round-tripped byte for byte. One additional byte was blocked before any upload request and rejected with 400 on the server.');

  await send(broken, Buffer.alloc(524289, 66));
  let pause;
  const atSecondPart = new Promise(resolve => { pause = resolve; });
  await page.route('**/files/uploads/*/parts/524288', route => { pause(route); }, { times: 1 });
  await button(panel, 'Upload new version').click();
  const part = await Promise.race([atSecondPart, delay(15000).then(() => null)]);
  assert.ok(part);
  const [aborted] = await Promise.all([page.waitForResponse(r => r.url().endsWith('/cancel')), button(panel, 'Cancel upload').click()]);
  await part.abort().catch(() => undefined);
  assert.ok(aborted.ok());
  await panel.getByText('Upload cancelled', { exact: true }).waitFor();
  await button(panel, 'Done').click();
  await integrity(broken, multi);
  await row(broken).locator('.files-row-main').click();
  await button(inspector, 'Manage versions').click();
  const history = page.getByRole('dialog');
  await history.locator('.files-versions-list li').first().waitFor();
  assert.equal(await history.locator('.files-versions-list li').count(), 1);
  assert.match(await history.locator('.files-versions-list li').innerText(), /Version 1/);
  await capture(page, '03c-canceled-replacement.png');
  await button(history, 'Done').click();
  await button(inspector, 'Close').click();
  note('Canceled a replacement after the first part. Reload showed revision one only and the prior bytes were intact.');

  await send('A-Unconfirmed.txt');
  await done();
  const search = page.getByRole('searchbox', { name: 'Search files and folders' });
  const searchPage = (q, sort) => page.waitForResponse(r => {
    const url = new URL(r.url());
    return r.ok() && url.pathname.endsWith('/files') && url.searchParams.get('q') === q && url.searchParams.get('sort') === sort;
  }).then(r => r.json());
  const run = async (q, sort, trigger) => {
    const [result] = await Promise.all([searchPage(q, sort), trigger()]);
    await page.locator('.files-row-name').first().filter({ hasText: result.items[0].name }).waitFor();
    return result.items;
  };
  const find = async term => { await search.fill(term); await search.press('Enter'); };
  const relevant = await run(lost, 'relevance', () => find(lost));
  assert.deepEqual(relevant.map(item => item.name), [lost, lost, 'A-Unconfirmed.txt']);
  const ordered = await run(lost, 'name', () => button(page.locator('.files-list-columns'), 'Name').click());
  assert.equal(ordered[0].name, 'A-Unconfirmed.txt');
  await page.locator('.files-toolbar').getByRole('button', { name: /Sort by$/ }).click();
  const back = await run(lost, 'relevance', () => page.getByRole('menuitemradio', { name: 'Relevance', exact: true }).click());
  assert.deepEqual(back.map(item => item.id), relevant.map(item => item.id));
  const changed = await run('A-Unconfirmed', 'relevance', () => find('A-Unconfirmed'));
  assert.deepEqual(changed.map(item => item.name), ['A-Unconfirmed.txt']);
  await button(page, 'Clear search').click();
  await row(broken).waitFor();
  note('Search ranked two exact titles first. Switching to Name and back restored the same identities and tie order. The next query showed only the new match.');
  await find('owner:me type:pdf no-such-worksheet');
  const empty = page.locator('.files-empty');
  await empty.getByText('No results', { exact: true }).waitFor();
  assert.equal(await page.locator('.files-filter-tag').count(), 3);
  await capture(page, '03d-empty-filter.png');
  await page.locator('.files-filter-tag').first().click();
  await empty.getByText('No files match these filters.', { exact: true }).waitFor();
  assert.equal(await page.locator('.files-filter-tag').count(), 2);
  await button(empty, 'Clear filters').click();
  await row(broken).waitFor();
  assert.equal(await page.locator('.files-filter-tag').count(), 0);
  assert.equal(await search.inputValue(), '');
  note('An empty query result kept three removable criteria. Clearing only the query exposed the filtered state. Clear filters recovered the full listing.');

  await uploadFromMenu(page, [file('First note.txt'), file('Unsupported.xyz'), file('Last note.txt')]);
  await panel.getByText('Uploaded', { exact: true }).nth(1).waitFor();
  await panel.getByText('This file type is not supported yet.', { exact: true }).waitFor();
  assert.equal(await panel.locator('.files-upload-row[data-status="error"]').count(), 1);
  await capture(page, '03e-mixed-transfer.png');
  await done();
  await page.reload();
  await row('First note.txt').waitFor();
  await row('Last note.txt').waitFor();
  assert.equal(await row('Unsupported.xyz').count(), 0);
  note('A single three-file selection kept both good uploads and identified the unsupported entry separately.');

  const folder = join(workDir, 'Grade 9');
  await mkdir(join(folder, 'Science'), { recursive: true });
  await writeFile(join(folder, 'Science', 'রসায়ন.txt'), 'पानी का सूत्र H₂O है।');
  await writeFile(join(folder, 'Readme.txt'), 'Revision');
  await button(page, 'New').click();
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('menuitem', { name: 'Upload folder', exact: true }).click()]);
  await chooser.setFiles(folder);
  await panel.getByText('Uploaded', { exact: true }).nth(1).waitFor();
  await done();
  await row('Grade 9').locator('.files-row-main').press('Enter');
  await row('Science').locator('.files-row-main').press('Enter');
  await integrity('রসায়ন.txt', Buffer.from('पानी का सूत्र H₂O है।'));
  note('The folder picker preserved nested paths and Unicode bytes. Keyboard navigation reopened the worksheet.');
  await page.goto(realm.base + '/dashboard/files?view=my');
  await row(broken).waitFor();
  await row('Grade 9').locator('.files-row-main').click();
  await row('Science').waitFor();
  const destination = page.url();
  const dropped = join(workDir, 'Drop note.txt');
  const droppedBytes = Buffer.from('दोबारा पढ़ें • আবার পড়ুন');
  const tree = join(workDir, 'Practice');
  await writeFile(dropped, droppedBytes);
  await mkdir(join(tree, 'Empty'), { recursive: true });
  await mkdir(join(tree, 'Nested'), { recursive: true });
  await writeFile(join(tree, 'Nested', 'Worksheet.txt'), droppedBytes);
  // Use Edge's drag input against actual temporary files. No DOM event or
  // DataTransfer is constructed in the page. OS pointer hardware is emulated.
  const browserInput = await page.context().newCDPSession(page);
  const surface = page.locator('.v-files-page');
  const bounds = await surface.boundingBox();
  const drag = type => browserInput.send('Input.dispatchDragEvent', {
    type, x: bounds.x + bounds.width / 2, y: bounds.y + 270,
    data: { items: [], files: [dropped, tree], dragOperationsMask: 1 },
  });
  await drag('dragEnter');
  await drag('dragOver');
  await surface.locator('.files-drop-overlay').waitFor({ timeout: 5000 });
  await capture(page, '04a-drop-target.png');
  await drag('drop');
  await browserInput.detach();
  await surface.locator('.files-drop-overlay').waitFor({ state: 'detached' });
  await panel.getByText('Uploaded', { exact: true }).nth(1).waitFor();
  await done();
  assert.equal(page.url(), destination);
  await integrity('Drop note.txt', droppedBytes);
  await row('Practice').locator('.files-row-main').click();
  await row('Empty').waitFor();
  await row('Nested').locator('.files-row-main').click();
  await integrity('Worksheet.txt', droppedBytes);
  note('Edge dropped one local file and a directory onto the active folder. The highlight cleared. One copy of each file and an empty subfolder survived reload with both downloads intact.');
  await page.goto(realm.base + '/dashboard/files?view=my');
  await row(broken).waitFor();
  await audit('populated', '.v-files-page');
  await row(broken).locator('.files-row-main').press('Enter');
  await inspector.locator('.files-preview-text').waitFor();
  await audit('inspector', '.files-inspector');
  await button(inspector, 'Share').click();
  const dialog = page.getByRole('dialog');
  await dialog.locator('#files-share-email').waitFor();
  await audit('sharing', '.files-dialog');
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  await button(inspector, 'Close').click();
  await page.locator('.files-header-settings').click();
  await dialog.locator('input[name="files-language"][value="hi"]').click();
  await page.waitForFunction(() => document.querySelector('.visionary-workspace')?.getAttribute('lang') === 'hi');
  await page.waitForFunction(() => !document.querySelector('input[name="files-language"][value="hi"]')?.disabled);
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  for (const width of [320, 375, 390, 430, 568, 768, 820, 1024, 1280, 1366, 1440, 1728, 1920]) {
    const viewport = { width, height: width === 568 ? 320 : width < 768 ? 844 : 950 };
    await page.setViewportSize(viewport);
    await delay(200);
    const check = await measureViewport(page);
    report.viewports.push({ ...viewport, ...check });
    if ([320,390,568,820,1440].includes(width)) await capture(page, 'hi-' + width + '.png');
  }
  await page.setViewportSize(phone);
  await row(lost).first().locator('.files-row-main').tap();
  await inspector.locator('.files-preview-text').waitFor();
  await capture(page, '04-hindi-inspector.png');
  await audit('Hindi phone inspector', '.files-inspector');
  assert.deepEqual(report.viewports.filter(check => check.overflow || check.undersized.length), []);
  note('Hindi on a populated folder at 13 sizes, including landscape. Tapped a file on a 390px touch viewport.');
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
