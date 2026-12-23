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
import { loginViaUi } from './qa-session.mjs';
import { verifyFileNavigation } from './qa-file-navigation.mjs';
import { verifyFileMoveSuggestion } from './qa-file-suggestion.mjs';
import { verifyFileFinder } from './qa-file-finder.mjs';
import { verifyFileRetention } from './qa-file-retention.mjs';
import { verifyOfficePreview } from './qa-office-preview.mjs';
import { verifyFileExpiry } from './qa-file-expiry.mjs';
import { verifyFileAnchors } from './qa-file-anchors.mjs';
import { verifyFileHome } from './qa-file-home.mjs';
import { fileSessions } from './file-sessions.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const databaseUrl = process.env.DATA_TEST_DATABASE_URL;
assert.ok(databaseUrl && ['127.0.0.1', 'localhost'].includes(new URL(databaseUrl).hostname) && new URL(databaseUrl).pathname === '/visionary_data_test_kan42', 'Use the disposable PostgreSQL test database.');
process.env.DATA_WORKSPACE_SETTINGS_ENABLED = 'true';
process.env.DATA_CLASSROOM_ENABLED = 'true';
const before = process.env.FILE_BASELINE === '1';
const evidence = join(root, 'artifacts/research/visionary-file', before ? 'before' : process.env.FILE_HOME_FINISH === '1' ? 'home-finish' : process.env.FILE_HOME_PREVIEW === '1' ? 'home-preview' : process.env.FILE_HOME_SUBJECTS === '1' ? 'home-subjects' : process.env.FILE_HOME_UPDATES === '1' ? 'home-cards' : process.env.FILE_HOME_DESIGN === '1' ? 'home-design' : 'after');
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
  const offset = Number(process.env.FILES_QA_OFFSET ?? 72);
  assert.ok(Number.isInteger(offset) && offset >= 0 && offset < 1000);
  realm = await startCurriculumRealm({ root, workDir, databaseUrl, note, config: {
    base: 'http://127.0.0.1:' + (4320 + offset), apiPort: 3120 + offset,
    authHost: '127.0.0.1:' + (59320 + offset), firestoreHost: '127.0.0.1:' + (58320 + offset),
    hubPort: 44320 + offset, isolatedFrontendBuild: true, syntheticFiles: true, productionDocumentsCommit: commit,
  } });
  const outsiderEmail = randomUUID() + '@example.test';
  const ownerEmail = randomUUID() + '@example.test';
  const friendEmail = randomUUID() + '@example.test';
  for (const address of [ownerEmail, friendEmail, outsiderEmail]) await realm.admin.createUser({ email: address, password, emailVerified: true });
  browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--no-proxy-server'] });
  const { capture, signIn, signInRole, uploadFromMenu, measureViewport } = fileSessions({ evidence, report, password, browser, realm });
  const [teacher, student, unrelated] = await Promise.all([
    signInRole(desktop, ownerEmail, 'Maths Teacher', 'I am a Teacher'),
    signIn(desktop, friendEmail, 'Maths Learner'),
    signIn(phone, outsiderEmail, 'Other Learner'),
  ]);
  report.roles = ['teacher', 'student', 'unrelated student'];
  const button = (target, name) => target.getByRole('button', { name, exact: true });
  const inFile = (target, name) => target.locator('.files-row').filter({ has: target.locator('.files-row-name', { hasText: new RegExp('^' + escapeRegex(name) + '$') }) });
  const clickItem = (target, name) => inFile(target, name).locator('.files-row-main').click();
  async function launch(target, who) {
    const opener = target.getByRole('button', { name: /Open workspace apps/ });
    const start = Date.now();
    await opener.press('ArrowDown');
    const launchFile = target.getByRole('menuitem', { name: before ? 'Files' : 'File', exact: true });
    await launchFile.waitFor();
    await capture(target, who + '-connect.png');
    await launchFile.press('Enter');
    await target.locator('.files-empty').waitFor();
    report[who + 'InitialMsIncludingCapture'] = Date.now() - start;
    await capture(target, who + '-empty.png');
  }
  const page = teacher.page, learner = student.page, other = unrelated.page;
  const row = name => inFile(page, name);
  const dialog = page.getByRole('dialog');
  const inspector = page.locator('.files-inspector');
  const newFolder = async name => {
    await button(page, 'New').click();
    await page.getByRole('menuitem', { name: 'New folder', exact: true }).click();
    await dialog.getByLabel('Folder name').fill(name);
    await button(dialog, 'Create').click();
    await dialog.waitFor({ state: 'hidden' });
    await clickItem(page, name);
    await page.getByRole('heading', { name, exact: true }).waitFor();
  };
  await Promise.all([launch(page, 'teacher'), launch(learner, 'student'), launch(other, 'unrelated')]);
  note('Three isolated accounts opened File with the keyboard through Connect.');
  await newFolder('Class 9 Mathematics');
  await newFolder('Linear Equations');
  const originalName = 'Worksheet 9B - 1222.txt';
  const name = 'Linear equations practice.txt';
  const bytes = Buffer.from('Class 9 Mathematics\n\n1. Solve 2x + 7 = 15.\n2. Explain each step.\n\nसमीकरण हल करें।\n');
  const upload = async (title, buffer) => {
    await uploadFromMenu(page, { name: title, mimeType: 'text/plain', buffer });
    await page.locator('.files-upload-panel').getByText('Uploaded', { exact: true }).first().waitFor();
    await button(page.locator('.files-upload-panel'), 'Done').click();
  };
  await upload(originalName, bytes);
  await clickItem(page, originalName);
  await inspector.locator('.files-preview-text').waitFor();
  await button(inspector, 'Rename').click();
  await dialog.getByLabel('Name', { exact: true }).fill(name);
  await button(dialog, 'Save').click();
  await inspector.getByText(name, { exact: true }).first().waitFor();
  await button(inspector, 'Star').click();
  await button(inspector, 'Remove star').waitFor();
  await page.reload();
  await inspector.locator('.files-preview-text').waitFor();
  assert.equal(await inspector.locator('.files-preview-text').textContent(), bytes.toString());
  await button(inspector, 'Remove star').waitFor();
  assert.match(await page.locator('.files-breadcrumbs').innerText(), /Class 9 Mathematics/);
  const id = new URL(page.url()).searchParams.get('item');
  const downloadCheck = async () => {
    const [download] = await Promise.all([page.waitForEvent('download'), button(inspector, 'Download').click()]);
    assert.deepEqual(await readFile(await download.path()), bytes);
  };
  await downloadCheck();
  await capture(page, 'teacher-worksheet.png');
  await button(inspector, 'Share').click();
  await dialog.getByLabel('Share with a person').waitFor();
  await capture(page, 'teacher-share.png');
  await dialog.locator('#files-share-email').fill(friendEmail);
  await button(dialog.locator('.files-share-form'), 'Share').click();
  await dialog.getByText(friendEmail, { exact: true }).waitFor();
  if (!before) await verifyFileExpiry({ page, id, friendEmail, capture, note });
  else await button(dialog, 'Close').last().click();
  async function studentView(label) {
    await button(learner.locator('.files-nav'), label).click();
    if (!before) await learner.getByRole('heading', { name: label === 'Home' ? 'Visionary File' : label, exact: true }).waitFor();
  }
  const personalRow = inFile(learner, name);
  if (!before) {
    await studentView('Recent');
    await learner.locator('.files-empty').waitFor();
    assert.equal(await personalRow.count(), 0);
    await studentView('Home');
    await personalRow.locator('.files-row-sub').filter({ hasText: 'Shared with you' }).waitFor();
    assert.equal(await personalRow.locator('.files-star').getAttribute('aria-pressed'), 'false');
    await capture(learner, 'student-suggestion.png');
    note('Shared worksheet explained its origin on File Home. The teacher’s star and open did not transfer to the recipient.');
  }
  await studentView('Shared with me');
  if (!before) {
    await personalRow.waitFor();
    assert.equal(await personalRow.count(), 1);
    const clickStar = async (label, confirmation) => {
      await button(personalRow, label + ' ' + name).press('Enter');
      await learner.locator('.files-notice[role=status]').getByText(confirmation, { exact: true }).waitFor();
    };
    await clickStar('Star', 'Added to Starred');
    await studentView('Starred');
    await personalRow.waitFor();
    await learner.reload();
    await personalRow.waitFor();
    assert.equal(await personalRow.locator('.files-star').getAttribute('aria-pressed'), 'true');
    await clickStar('Remove star', 'Removed from Starred');
    await learner.locator('.files-empty').waitFor();
    await studentView('Shared with me');
    await clickStar('Star', 'Added to Starred');
    note('Student starred by keyboard, reopened Starred after reload, removed and reinstated the star. A status region confirmed both changes.');
  }
  await clickItem(learner, name);
  const received = learner.locator('.files-inspector');
  await received.locator('.files-preview-text').waitFor();
  assert.equal(await received.locator('.files-preview-text').textContent(), bytes.toString());
  assert.equal(await button(received, 'Rename').count(), 0);
  await capture(learner, 'student-worksheet.png');
  if (!before) {
    await button(received, 'Close').click();
    await studentView('Recent');
    await learner.locator('.files-recent-group').getByRole('heading', { name: 'Today', exact: true }).waitFor();
    await personalRow.waitFor();
    await capture(learner, 'student-recent.png');
    await studentView('Home');
    const resume = learner.locator('.file-home-continue');
    await resume.getByText(name, { exact: true }).waitFor();
    await capture(learner, 'student-continue.png');
    await resume.getByRole('button', { name: /^Preview/ }).press('Enter');
    await learner.locator('.files-viewer-text').waitFor();
    assert.equal(await learner.locator('.files-viewer-text').textContent(), bytes.toString());
    await button(learner.locator('.files-viewer'), 'Close preview').click();
    await learner.locator('.files-viewer').waitFor({ state: 'hidden' });
    note('Student resumed the exact worksheet from the personal continuation with Enter and read the original text.');
    if (!await learner.locator('.files-inspector .files-preview-text').isVisible()) await clickItem(learner, name);
    await received.locator('.files-preview-text').waitFor();
    note('Student opened a shared file and found it under Today in Recent.');
  }
  await button(received, 'Preview').click();
  const viewer = learner.locator('.files-viewer');
  await viewer.locator('.files-viewer-text').waitFor();
  await capture(learner, 'student-preview.png');
  report.viewerCanWriteComments = await viewer.locator('textarea').isVisible();
  note('Teacher created nested folders, uploaded, renamed, starred, refreshed and downloaded identical bytes. Student opened the shared original.');
  if (!before) {
    assert.equal(report.viewerCanWriteComments, false);
    const request = async (actor, path, data, expected = 200) => {
      const headers = { Accept: 'application/json', 'X-Visionary-Account': actor.identity.personId };
      const url = realm.base + '/api/workspaces/' + actor.identity.workspaceId + path;
      const api = actor.page.request;
      const response = data === undefined ? await api.get(url, { headers })
        : await api.post(url, { headers: { ...headers, Origin: realm.base, 'X-CSRF-Token': (await (await api.get(realm.base + '/api/auth/csrf')).json()).token },
            data: { version: 1, commandId: randomUUID(), ...data } });
      assert.ok([expected].flat().includes(response.status()), path.replace(/[a-f0-9-]{36}/g, '[id]') + ' returned ' + response.status());
      return response.json();
    };
    const itemPath = '/files/items/' + id;
    await request(student, itemPath + '/rename', { name: 'disallowed.txt' }, [403, 404]);
    assert.equal((await request(teacher, itemPath)).item.name, name);
    const room = '/classes/' + (await request(teacher, '/classes', { name: 'Class 9 Mathematics', subject: 'Mathematics' })).id;
    await request(student, '/classes/join', { code: (await request(teacher, room)).classroom.joinCode });
    assert.equal((await request(teacher, room + '/join-requests', {})).approved, 1);
    const assignment = '/assignments/' + (await request(teacher, room + '/assignments', {
      title: 'Linear Equations', instructions: 'Explain each step.', maxPoints: 10,
      materials: [{ kind: 'file', title: 'Practice worksheet', content: id }],
    })).id;
    const draft = (await request(teacher, assignment)).draft;
    assert.equal(draft.materials[0].content, id);
    await request(teacher, assignment + '/publish', { expectedRevision: draft.revision });
    await verifyFileHome({ teacher, student, request, room, name, id, desktop, phone, base: realm.base, capture, note });
    await verifyFileFinder({teacher, student, request, room, name, id, desktop, phone, base: realm.base, capture, note, ownerEmail, friendEmail});
    await verifyFileMoveSuggestion({teacher, student, request, desktop, phone, base: realm.base, capture, note, friendEmail});
    await verifyFileNavigation({ teacher, student, request, desktop, phone, base: realm.base, capture, note });
    const roomUrl = realm.base + '/dashboard/class/' + room.split('/').at(-1) + '?tab=assignments&assignment=' + assignment.split('/').at(-1);
    await learner.setViewportSize(phone);
    await learner.goto(roomUrl);
    const attachment = learner.getByRole('link', { name: /Practice worksheet.*Open original in Visionary File/ });
    await attachment.tap();
    await received.locator('.files-preview-text').waitFor();
    await capture(learner, 'student-original.png');
    await learner.locator('.workspace-apps-trigger').tap();
    await learner.getByRole('menuitem', { name: 'Back to Classes', exact: true }).tap();
    await learner.waitForURL(roomUrl);
    await attachment.waitFor();
    await learner.locator('.workspace-apps-trigger').tap();
    await learner.getByRole('menuitem', { name: 'File', exact: true }).tap();
    await received.locator('.files-preview-text').waitFor();
    assert.equal(new URL(learner.url()).searchParams.get('item'), id);
    await learner.setViewportSize(desktop);
    await button(received, 'Preview').click();
    await viewer.locator('.files-viewer-text').waitFor();
    note('Teacher approved enrollment and published the original. A viewer could not rename. Learner used touch to return to the class and reopen the same item.');
    await page.reload();
    const linked = inspector.locator('.file-assignments a').first();
    await linked.waitFor();
    assert.equal(await linked.getAttribute('href'), roomUrl.slice(realm.base.length));
    await linked.scrollIntoViewIfNeeded();
    await capture(page, 'teacher-linked-class.png');
    await linked.click();
    await page.waitForURL(roomUrl);
    await page.locator('.workspace-apps-trigger').click();
    await page.getByRole('menuitem', { name: 'File', exact: true }).click();
    await inspector.locator('.files-preview-text').waitFor();
    assert.equal(new URL(page.url()).searchParams.get('item'), id);
    note('Teacher opened the linked assignment from the original and resumed the original through Connect.');
    await button(inspector, 'Edit description').click();
    const description = 'Practice before Thursday';
    await inspector.getByLabel('Description', { exact: true }).fill(description);
    await button(inspector, 'Save').click();
    await inspector.getByText(description, { exact: true }).waitFor();
    await button(inspector, 'Share').click();
    await button(dialog, 'Copy restricted link').click();
    await dialog.getByText('Link copied', { exact: true }).waitFor();
    const restricted = await page.evaluate(() => navigator.clipboard.readText());
    assert.equal(restricted, realm.base + '/dashboard/files?item=' + id);
    await other.goto(restricted);
    const denial = 'This item is no longer available.';
    await other.getByText(denial, { exact: true }).waitFor();
    assert.ok(!(await other.locator('body').innerText()).includes(name));
    await request(unrelated, itemPath, undefined, 404);
    await request(unrelated, itemPath + '/content', undefined, 404);
    assert.equal((await request(unrelated, '/files?view=home&q=' + encodeURIComponent(name))).items.length, 0);
    await capture(other, 'outsider-denied.png');
    await button(other, 'Request access').tap();
    await other.getByText('Request received. Try opening the file again later.', { exact: true }).waitFor();
    await dialog.locator('.file-requests').getByText(outsiderEmail, { exact: true }).waitFor();
    await button(dialog, 'Deny').click();
    await dialog.locator('.file-requests').waitFor({ state: 'hidden' });
    await request(unrelated, itemPath, undefined, 404);
    note('Unrelated account received no search result, no private title or bytes from a restricted address or direct read. Teacher denied an access request.');
    const role = dialog.getByLabel('Access for ' + friendEmail);
    await role.selectOption('commenter');
    await viewer.locator('textarea').fill('Can I show both methods?');
    await button(viewer, 'Comment').click();
    await viewer.locator('.files-viewer-comment').filter({ hasText: 'Can I show both methods?' }).waitFor();
    await capture(learner, 'student-commenter.png');
    await role.selectOption('editor');
    await learner.waitForResponse(async response => new URL(response.url()).pathname.endsWith(itemPath) && response.ok() && (await response.json()).capabilities.edit);
    await button(viewer, 'Close preview').click();
    await button(received, 'Rename').waitFor();
    await button(received, 'Preview').click();
    await viewer.locator('.files-viewer-text').waitFor();
    const revoked = Date.now();
    await button(dialog, 'Remove access').click();
    await dialog.getByText('No individual grants yet.', { exact: true }).waitFor();
    await received.getByText(denial, { exact: true }).waitFor();
    report.revocationMs = Date.now() - revoked;
    assert.equal(await viewer.count(), 0);
    assert.equal(await received.locator('.files-preview-text').count(), 0);
    await request(student, itemPath + '/content', undefined, 404);
    await capture(learner, 'student-after-revoke.png');
    const learnerFiles = new URL(learner.url());
    for (const view of ['recent', 'starred']) {
      await learner.goto(learnerFiles.origin + learnerFiles.pathname + '?view=' + view);
      await learner.locator('.files-empty').waitFor();
      assert.equal(await personalRow.count(), 0);
    }
    note('A revoked worksheet was absent from the recipient’s Recent and Starred lists.');
    await page.bringToFront();
    await button(dialog.locator('.files-dialog-actions'), 'Close').click();
    await dialog.waitFor({ state: 'hidden' });
    await button(inspector, 'Close').click();
    note('Commenter posted a comment. Editor controls appeared after promotion. Revocation closed the open preview and blocked the next read.');
    await row(name).locator('.files-row-main').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Move', exact: true }).click();
    await dialog.getByRole('option', { name: /Class 9 Mathematics/ }).filter({ hasNotText: 'Linear Equations' }).click();
    await button(dialog, 'Move here').click();
    await page.getByText('Item moved', { exact: true }).waitFor();
    await button(page.locator('.files-nav'), 'Home').click();
    const search = page.getByRole('searchbox', { name: 'Search files and folders' });
    await search.fill('Explain each step');
    await search.press('Enter');
    await row(name).waitFor();
    await capture(page, 'teacher-content-search.png');
    await row(name).locator('.files-row-main').press('Shift+F10');
    await page.getByRole('menuitem', { name: 'Move to trash', exact: true }).click();
    await dialog.locator('.file-assignments a').first().waitFor();
    await capture(page, 'teacher-trash-warning.png');
    await button(dialog, 'Move to trash').click();
    await page.getByText('Moved to trash', { exact: true }).waitFor();
    await button(page.locator('.files-nav'), 'Trash').click();
    await clickItem(page, name);
    await button(inspector, 'Restore').click();
    await page.getByText('Restored', { exact: true }).waitFor();
    await button(page.locator('.files-notice'), 'Show file location').click();
    await page.getByRole('heading', { name: 'Class 9 Mathematics', exact: true }).waitFor();
    const restored = page.url();
    await page.locator('header button[aria-label*="ccount" i]').last().click();
    await page.getByRole('menuitem', { name: /^Sign out(?: on all devices)?$/ }).click();
    await page.waitForURL(url => !url.pathname.startsWith('/dashboard'));
    await loginViaUi(page, realm.base, { email: ownerEmail, password });
    await page.goto(restored);
    await clickItem(page, name);
    await inspector.getByText(description, { exact: true }).waitFor();
    await button(inspector, 'Remove star').waitFor();
    assert.equal(new URL(page.url()).searchParams.get('item'), id);
    await downloadCheck();
    await capture(page, 'teacher-restored.png');
    note('Moved using the context menu, found by body text, trashed using Shift+F10, restored, signed out and back in, verified identity, metadata and identical downloaded bytes.');

    for (const actor of [teacher, student]) {
      await verifyFileRetention({ actor, request, uploadFromMenu, desktop, phone, capture, note });
    }
    await verifyFileAnchors({ page, uploadFromMenu, capture, note });
    await verifyOfficePreview({ page, uploadFromMenu, capture, note });
    await verifyOfficePreview({ page: learner, uploadFromMenu, capture, note });
  }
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
