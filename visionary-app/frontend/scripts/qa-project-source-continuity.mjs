import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import backendFixture from '../../backend/tests/contracts/data-01/postgres-fixture.cjs';
import { startCurriculumRealm } from './curriculum-realm.mjs';
import { liveIdentity, loginViaUi } from './qa-session.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const databaseUrl = process.env.DATA_TEST_DATABASE_URL;
assert.ok(databaseUrl, 'Use the disposable PostgreSQL test database.');
const evidence = await mkdtemp(join(tmpdir(), 'visionary-build-sources-'));
const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
const result = { commit, environment: 'disposable PostgreSQL and Firebase emulators', passed: false, steps: [], screenshots: [] };
const password = 'Sources-' + randomBytes(16).toString('hex');
const desktops = { width: 1440, height: 950 };
const phones = { width: 390, height: 844 };
const build = '/dashboard/build';
const sourceNav = page => page.getByRole('region', { name: 'Source files' });
const code = (page, path) => page.getByRole('textbox', { name: 'Code in ' + path, exact: true });
const saved = page => page.getByText('File draft saved to your account', { exact: true });
const buttons = (page, name) => page.getByRole('button', { name, exact: true });
const zero = { start: 0, end: 0, scrollTop: 0 };
const projectDraft = { title: 'Study observations', body: 'A notebook for comparing cell structures.',
  milestones: [false, false, false], status: 'draft' };
const note = step => { result.steps.push(step); console.log(step); };
let realm, browser;

async function request(page, path, uid, body) {
  const headers = { 'X-Visionary-Account': uid, Accept: 'application/json' };
  if (body !== undefined) {
    const csrf = await page.request.get(realm.base + '/api/auth/csrf');
    assert.equal(csrf.status(), 200);
    headers.Origin = realm.base;
    headers['X-CSRF-Token'] = (await csrf.json()).token;
  }
  const response = body === undefined
    ? await page.request.get(realm.base + path, { headers })
    : await page.request.post(realm.base + path, { headers, data: body });
  return { status: response.status(), body: await response.json() };
}

async function waitForWorkspace(page) {
  for (let attempt = 0; attempt < 48; attempt++) {
    const identity = await liveIdentity(page).catch(error => {
      if (!String(error.message).includes('Execution context was destroyed')) throw error;
      return null;
    });
    if (identity?.personId && identity.workspaceId) return identity;
    await delay(250);
  }
  throw Error('A test account workspace did not become available.');
}

async function onboard(page, name) {
  await page.getByRole('button', { name: /I am a Learner/ }).click();
  const next = buttons(page, 'Continue').last();
  await next.click();
  await page.getByLabel('What should we call you?').fill(name);
  await page.getByLabel('Your age range').selectOption('adult');
  await next.click();
  await page.getByRole('button', { name: /^School\b/ }).click();
  await page.getByLabel('Preferred learning language').selectOption('English');
  await next.click();
  await page.getByLabel('School board').selectOption('CBSE');
  await page.getByLabel('Class', { exact: true }).selectOption('Class 9');
  await next.click();
  await buttons(page, 'Start using Visionary').click();
  await page.waitForURL(/\/dashboard\/home/);
  const identity = await waitForWorkspace(page);
  const skip = buttons(page, 'Skip introduction');
  if (await skip.isVisible()) await skip.click();
  return identity;
}

async function capture(page, name) {
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: join(evidence, name) });
  result.screenshots.push(name);
}

async function verifyGrants(fixture) {
  const schema = '"' + fixture.schema + '"';
  const role = '"' + fixture.runtimeRole + '"';
  const { verifyProjectSourceAccess } = backendFixture.req('./dist/src/projects/project-source-authority.js');
  const tables = ['project_drafts', 'project_source_snapshots', 'build_revision_sources', 'project_draft_commands']
    .map(table => schema + '.' + table);
  await fixture.admin.$executeRawUnsafe('REVOKE ALL ON ' + tables.join(', ') + ' FROM ' + role);
  const grants = await readFile(join(root, 'infrastructure/gcp/project-source-editor/grants.sql'), 'utf8');
  for (const sql of grants.replace(/^--.*$/gm, '').split(';').filter(line => line.trim())) {
    await fixture.admin.$executeRawUnsafe(sql.replaceAll('product.', schema + '.').replaceAll('PROJECT_ROLE', role));
  }
  await fixture.runtime.$transaction(verifyProjectSourceAccess);
  await fixture.admin.$executeRawUnsafe('GRANT UPDATE (source_files) ON ' + tables[1] + ' TO ' + role);
  await assert.rejects(fixture.runtime.$transaction(verifyProjectSourceAccess), /Project source drafts are unavailable/);
  await fixture.admin.$executeRawUnsafe('REVOKE UPDATE (source_files) ON ' + tables[1] + ' FROM ' + role);
  await fixture.runtime.$transaction(verifyProjectSourceAccess);
  note('The project role can save a draft and has no permission to alter an immutable source snapshot.');
}

function sourceCommand(view, operation) {
  return { version: 1, commandId: randomUUID(), expectedHeadRevision: view.headRevision, expectedDraftRevision: view.revision, ...operation };
}

async function saveInUi(page, path, text, select = false) {
  const response = page.waitForResponse(item => item.url().endsWith('/drafts') && item.request().method() === 'POST' && item.ok());
  await code(page, path).fill(text);
  if (select) {
    await code(page, path).press('Home');
    await code(page, path).press('Shift+End');
  }
  await response;
  await saved(page).waitFor();
}

async function createFile(page, path) {
  await buttons(page, 'New file').click();
  await page.getByLabel('File path', { exact: true }).fill(path);
  await buttons(page, 'Create file').click();
  await code(page, path).waitFor();
  await saved(page).waitFor();
}

try {
  process.env.DATA_CONTINUITY_ENABLED = 'true';
  const offset = Number(process.env.SOURCE_QA_OFFSET ?? 0);
  assert.ok(Number.isInteger(offset) && offset >= 0 && offset <= 1000);
  realm = await startCurriculumRealm({ root, workDir: evidence, databaseUrl, note,
    config: { base: 'http://127.0.0.1:' + (4280 + offset), apiPort: 3080 + offset,
      authHost: '127.0.0.1:' + (59280 + offset), firestoreHost: '127.0.0.1:' + (58280 + offset),
      hubPort: 44280 + offset, isolatedFrontendBuild: true, syntheticProjects: true, syntheticProjectSources: true,
      productionDocumentsCommit: commit } });
  await verifyGrants(realm.f);
  const email = randomUUID() + '@example.test';
  const other = randomUUID() + '@example.test';
  for (const address of [email, other]) await realm.admin.createUser({ email: address, password, emailVerified: true });
  browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--no-proxy-server'] });
  async function open(address, viewport) {
    const context = await browser.newContext({ viewport, reducedMotion: 'reduce' });
    const page = await context.newPage();
    page.setDefaultTimeout(30000);
    await loginViaUi(page, realm.base, { email: address, password });
    return page;
  }
  const first = await open(email, desktops);
  const me = await onboard(first, 'Source learner');
  const second = await open(email, phones);
  assert.equal((await waitForWorkspace(second)).workspaceId, me.workspaceId);
  const strangerPage = await open(other, desktops);
  const stranger = await onboard(strangerPage, 'Another learner');

  await first.goto(realm.base + build);
  await buttons(first, 'New project').click();
  await first.getByLabel('Project title').fill(projectDraft.title);
  await buttons(first, 'Create project').click();
  await first.waitForURL(/\?(?:project|artifact)=/);
  const location = new URL(first.url());
  const id = location.searchParams.get('project') ?? location.searchParams.get('artifact');
  const path = build + location.search;
  const base = '/api/workspaces/' + me.workspaceId + '/projects/' + id;
  const drafts = base + '/drafts';
  const mine = (endpoint, body) => request(first, endpoint, me.personId, body);
  const read = async suffix => {
    const response = await mine(drafts + (suffix ?? ''));
    assert.equal(response.status, 200);
    return response.body;
  };
  const html = '<main>\n  <h1>Study observations</h1>\n</main>';
  const initialJs = 'const lessonCount = 3;';
  await createFile(first, 'index.html');
  await saveInUi(first, 'index.html', html);
  await createFile(first, 'src/app.js');
  await saveInUi(first, 'src/app.js', initialJs, true);
  const unpublished = await read();
  assert.equal(unpublished.headRevision, 0);
  assert.equal(unpublished.changed, true);
  assert.deepEqual(unpublished.files.map(file => file.path), ['index.html', 'src/app.js']);
  assert.deepEqual(unpublished.selection, { start: 0, end: initialJs.length, scrollTop: 0 });
  assert.equal(unpublished.selectedPath, 'src/app.js');
  await second.goto(realm.base + path);
  await code(second, 'src/app.js').waitFor();
  await second.waitForFunction(length => {
    const field = document.getElementById('project-source-code');
    return field?.selectionStart === 0 && field.selectionEnd === length;
  }, initialJs.length);
  assert.equal(await code(second, 'src/app.js').inputValue(), initialJs);
  assert.equal((await read('?path=index.html')).file.text, html);
  const doc = await second.request.get('http://127.0.0.1:' + realm.apiPort + path);
  assert.equal(doc.status(), 200);
  assert.match(doc.headers()['cache-control'], /private, no-store/);
  assert.match(await doc.text(), /<textarea[^>]*>const lessonCount = 3;<\/textarea>/);
  await first.goto(realm.base + '/dashboard/home');
  const resume = await mine('/api/workspaces/' + me.workspaceId + '/continuity/next');
  assert.equal(resume.body.next.kind, 'BUILD');
  assert.match(resume.body.next.route, new RegExp(id));
  const home = await first.request.get('http://127.0.0.1:' + realm.apiPort + '/dashboard/home');
  const rendered = await home.text();
  assert.equal(home.status(), 200);
  const focusHeading = rendered.match(/id="student-next-step"[^>]*>([^<]+)/)?.[1];
  assert.ok(rendered.includes('href="' + resume.body.next.route.replaceAll('&', '&amp;') + '"'),
    'Home rendered ' + (focusHeading ?? 'without its student next action'));
  await first.goto(realm.base + path);
  await saved(first).waitFor();
  await capture(first, 'source-draft-desktop.png');
  for (const width of [320, 390, 768, 1024, 1440]) {
    await second.setViewportSize({ width, height: 900 });
    const layout = await sourceNav(second).evaluate(panel => ({
      overflow: panel.scrollWidth > panel.clientWidth + 1 || panel.getBoundingClientRect().right > window.innerWidth + 1,
      small: [...panel.querySelectorAll('button:not(:disabled)')]
        .filter(button => button.getClientRects().length && Math.min(button.offsetWidth, button.offsetHeight) < 44)
        .map(button => button.textContent.trim()),
    }));
    assert.deepEqual(layout, { overflow: false, small: [] }, 'Source editor width ' + width);
  }
  await second.setViewportSize(phones);
  await sourceNav(second).scrollIntoViewIfNeeded();
  await capture(second, 'source-draft-phone.png');
  note('A fresh browser restored two unpublished source files, the selected file and its range. SSR and Home opened the same project.');

  await buttons(first, 'Save').click();
  await first.getByText('Project saved.', { exact: true }).waitFor();
  const firstVersion = await mine(base);
  assert.equal(firstVersion.body.head.revisionNo, 1);
  assert.equal(firstVersion.body.head.manifest.sourceFilesDigest, unpublished.manifestDigest);
  await second.reload();
  await saved(second).waitFor();
  const working = await read();
  assert.equal(working.baseRevision, 1);
  let allow, intercepted;
  const held = new Promise(resolve => { allow = resolve; });
  const seen = new Promise(resolve => { intercepted = resolve; });
  const pattern = '**/projects/*/drafts';
  await second.route(pattern, async route => {
    if (route.request().method() !== 'POST') return route.continue();
    intercepted();
    await held;
    await route.continue();
  });
  const secondText = 'const lessonCount = 4;';
  const firstEdit = html.replace('Study observations', 'Cell comparison');
  await code(second, 'src/app.js').fill(secondText);
  try {
    await Promise.race([seen, delay(10000).then(() => { throw Error('The second browser did not attempt a draft save.'); })]);
    const changed = await mine(drafts, sourceCommand(working, { operation: 'write', path: 'index.html', text: firstEdit, selection: zero }));
    assert.equal(changed.status, 201);
  } finally { allow(); }
  await second.getByText('The file draft changed on another device.', { exact: true }).waitFor();
  await second.unroute(pattern);
  assert.equal(await code(second, 'src/app.js').inputValue(), secondText, 'The unsaved text keeps its original file.');
  await buttons(second, 'Keep my draft').click();
  await saved(second).waitFor();
  assert.equal((await read('?path=src%2Fapp.js')).file.text, secondText);
  assert.equal((await read('?path=index.html')).file.text, firstEdit);
  note('A stale save required a choice and keeping the edit preserved the other device’s file.');

  const bufferedText = 'const lessonCount = 12;';
  const newerText = 'const lessonCount = 6;';
  const editor = code(second, 'src/app.js');
  const beforeOffline = await read('?path=src%2Fapp.js');
  const offline = second.getByText('Reconnect to save your source files.', { exact: true });
  let releaseRead, startRead;
  const waitingForRead = new Promise(resolve => { startRead = resolve; });
  const holdRead = new Promise(resolve => { releaseRead = resolve; });
  let reconnectWrites = 0;
  await second.route(pattern, async route => {
    if (route.request().method() === 'POST') {
      reconnectWrites += 1;
    } else {
      startRead();
      await holdRead;
    }
    await route.continue();
  });
  try {
    await editor.fill(bufferedText);
    await second.context().setOffline(true);
    await offline.waitFor();
    assert.equal(await editor.inputValue(), bufferedText);
    assert.equal(await editor.getAttribute('readonly'), '');
    assert.equal(await saved(second).count(), 0);
    assert.ok(await second.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }))));
    const newer = await mine(drafts, sourceCommand(beforeOffline, {
      operation: 'write', path: 'src/app.js', text: newerText, selection: zero,
    }));
    assert.equal(newer.status, 201);
    await second.context().setOffline(false);
    await Promise.race([waitingForRead, delay(10000).then(() => { throw Error('Reconnect did not read the current source draft.'); })]);
    await second.getByText('Opening source files…', { exact: true }).waitFor();
    assert.equal(await editor.getAttribute('readonly'), '');
    assert.equal(await editor.inputValue(), bufferedText);
    assert.equal(await buttons(second, 'Save file draft').isEnabled(), false);
    releaseRead();

    await second.getByText('The file draft changed on another device.', { exact: true }).waitFor();
    assert.equal(await editor.inputValue(), bufferedText);
    assert.equal(await buttons(second, 'Save file draft').isEnabled(), false);
    await capture(second, 'source-reconnect-conflict.png');
    await buttons(second, 'Load latest').click();
    await saved(second).waitFor();
    assert.equal(await editor.inputValue(), newerText);
    assert.equal((await read('?path=src%2Fapp.js')).revision, newer.body.revision);
    assert.equal(reconnectWrites, 0);
    result.reconnect = { originalRevision: beforeOffline.revision, currentRevision: newer.body.revision, writes: reconnectWrites };
  } finally {
    releaseRead();
    await second.unroute(pattern);
  }
  note('Reconnecting held the edit read-only until the server answered, preserved the unsaved text and required a choice before further writes.');

  let accepted;
  await second.route(pattern, async route => {
    if (route.request().method() !== 'POST') return route.continue();
    const response = await route.fetch();
    assert.equal(response.status(), 201);
    accepted = { body: route.request().postDataJSON(), receipt: await response.json() };
    await route.abort();
  });
  const finalJs = 'const lessonCount = 5;';
  await code(second, 'src/app.js').fill(finalJs);
  await second.getByText('The file save could not be confirmed.', { exact: true }).waitFor();
  assert.ok(accepted);
  await second.unroute(pattern);
  const retry = second.waitForResponse(item => item.url().endsWith('/drafts') && item.request().method() === 'POST' && item.ok());
  await sourceNav(second).getByRole('button', { name: 'Try again', exact: true }).click();
  const replay = await (await retry).json();
  assert.equal(replay.replayed, true);
  assert.equal(replay.revision, accepted.receipt.revision);
  assert.equal(replay.commandId, accepted.body.commandId);
  await saved(second).waitFor();
  assert.equal((await mine(drafts, { ...accepted.body, text: accepted.body.text + '\n// Different content' })).status, 409);
  const latestDraft = await read();
  assert.equal((await mine(drafts, sourceCommand(latestDraft, { operation: 'create', path: 'SRC/other.js', text: '', selection: zero }))).status, 409);
  assert.equal((await mine(drafts, sourceCommand(latestDraft, { operation: 'create', path: 'src//other.js', text: '', selection: zero }))).status, 400);
  note('A dropped write response replays once, and conflicting or invalid paths leave the file tree intact.');

  const staleVersion = await mine(base + '/revisions', { commandId: randomUUID(), baseRevision: 1, draft: projectDraft,
    sourceDraft: { revision: working.revision, digest: working.manifestDigest } });
  assert.equal(staleVersion.status, 409);
  const legacy = await mine(base + '/revisions', { commandId: randomUUID(), baseRevision: 1, draft: projectDraft });
  assert.equal(legacy.status, 201);
  assert.equal(legacy.body.manifest.sourceFilesDigest, unpublished.manifestDigest);
  await second.reload();
  await second.getByText('Your source draft is based on an older project version.', { exact: true }).waitFor();
  await buttons(second, 'Keep draft changes').click();
  await saved(second).waitFor();
  const rebased = await read();
  assert.equal(rebased.baseRevision, 2);
  assert.equal(rebased.file.text, finalJs);
  await buttons(second, 'Compare with saved version').click();
  assert.equal(await sourceNav(second).locator('pre').innerText(), initialJs);
  await capture(second, 'source-compare-phone.png');
  await buttons(second, 'Save').click();
  await second.getByText('Project saved.', { exact: true }).waitFor();
  const version3 = await read('?revision=3&path=src%2Fapp.js');
  assert.equal(version3.file.text, finalJs);
  assert.equal(version3.manifestDigest, rebased.manifestDigest);
  const version1 = await read('?revision=1&path=src%2Fapp.js');
  assert.equal(version1.file.text, initialJs);
  assert.equal(version1.manifestDigest, unpublished.manifestDigest);
  const restored = await mine(base + '/restore', { commandId: randomUUID(), baseRevision: 3, fromRevision: 1 });
  assert.equal(restored.status, 201);
  assert.equal(restored.body.manifest.sourceFilesDigest, version1.manifestDigest);
  const clean = await read('?path=src%2Fapp.js');
  assert.equal(clean.baseRevision, 4);
  assert.equal(clean.file.text, initialJs);
  assert.equal(clean.changed, false);
  note('Version save, stale pin rejection, rebase, immutable version readback and restore preserve the exact source manifest.');

  const { PrivateProjectService } = backendFixture.req('./dist/src/projects/project-service.js');
  const originalRuntime = new PrivateProjectService(realm.f.runtime);
  const oldWrite = await originalRuntime.saveDraft({ projectId: id, owner: { uid: me.personId, workspaceId: me.workspaceId },
    saveId: randomUUID(), expectedBaseRevision: 4, payload: projectDraft });
  assert.equal(oldWrite.outcome, 'committed');
  assert.equal((await read('?revision=5&path=src%2Fapp.js')).manifestDigest, unpublished.manifestDigest);
  assert.equal((await request(strangerPage, drafts, stranger.personId)).status, 404);
  const shared = await realm.f.db.workspace.create({ data: { uid: me.personId, slug: randomUUID(), name: 'Source access fixture',
    memberships: { create: [{ uid: me.personId, role: 'OWNER', source: 'direct' }, { uid: stranger.personId, role: 'MEMBER', source: 'invitation' }] } } });
  const otherBase = '/api/workspaces/' + shared.id + '/projects';
  const another = await request(strangerPage, otherBase, stranger.personId, { commandId: randomUUID(), title: 'Private source project' });
  assert.equal(another.status, 201);
  const anotherDraft = otherBase + '/' + another.body.projectId + '/drafts';
  const anotherState = await request(strangerPage, anotherDraft, stranger.personId);
  assert.equal(anotherState.status, 200);
  const ownCommand = sourceCommand(anotherState.body, { operation: 'create', path: 'index.html', text: html, selection: zero });
  assert.equal((await request(strangerPage, anotherDraft, stranger.personId, ownCommand)).status, 201);
  assert.equal((await mine(anotherDraft)).status, 404);
  await realm.f.db.workspaceMembership.deleteMany({ where: { workspaceId: shared.id, uid: stranger.personId } });
  assert.equal((await request(strangerPage, anotherDraft, stranger.personId, ownCommand)).status, 404);
  assert.equal((await request(strangerPage, anotherDraft, stranger.personId)).status, 404);
  note('An older document-only writer inherits the exact files. Another account and a revoked workspace member cannot read or replay source drafts.');

  await second.goto(realm.base + path);
  const restoredFile = code(second, 'src/app.js');
  const fileInTree = buttons(second, 'src/app.js');
  await fileInTree.waitFor();
  if (!await restoredFile.isVisible()) await fileInTree.click();
  await restoredFile.waitFor();
  assert.equal(await restoredFile.inputValue(), initialJs);
  await second.getByRole('button', { name: 'Open account menu', exact: true }).click();
  await second.getByRole('menuitem', { name: /^Sign out(?: on all devices)?$/ }).click();
  await second.waitForURL('**/login');
  await loginViaUi(second, realm.base, { email: other, password });
  assert.equal((await waitForWorkspace(second)).personId, stranger.personId);
  assert.equal((await request(second, drafts, stranger.personId)).status, 404);

  await second.addInitScript(({ title, source }) => {
    const inspect = () => {
      if (document.body?.textContent.includes(title) ||
          document.getElementById('project-source-code')?.value.includes(source)) window.sourceVisibleAfterSwitch = true;
    };
    new MutationObserver(inspect).observe(document, { subtree: true, childList: true, characterData: true });
    window.addEventListener('pageshow', inspect);
  }, { title: projectDraft.title, source: initialJs });
  const privateDocument = await second.goto(realm.base + path);
  assert.doesNotMatch(await privateDocument.text(), /Study observations|const lessonCount/);
  await second.locator('.workspace-shell').waitFor();
  await second.waitForLoadState('networkidle');
  assert.equal(await sourceNav(second).count(), 0);
  assert.notEqual(await second.evaluate(() => window.sourceVisibleAfterSwitch), true);
  note('Signing out and changing accounts in the same browser denied the earlier project, with no source flash in the document or editor.');
  result.passed = true;
} catch (failure) {
  console.error(failure);
  process.exitCode = 1;
} finally {
  try {
    await browser?.close();
    await realm?.close();
  } catch (failure) {
    console.error(failure);
    result.passed = false;
    process.exitCode = 1;
  }
  await writeFile(join(evidence, 'verification.json'), JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify({ evidence, passed: result.passed }));
}
