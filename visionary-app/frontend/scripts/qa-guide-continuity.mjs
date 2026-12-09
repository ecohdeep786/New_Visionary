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
const evidence = await mkdtemp(join(tmpdir(), 'visionary-guide-'));
const commit = process.env.VISIONARY_GUIDE_QA_COMMIT ?? execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
assert.match(commit, /^[a-f0-9]{40}$/);
const result = { commit, environment: 'disposable PostgreSQL and Firebase emulators', passed: false, steps: [], screenshots: [] };
const password = 'Guide-' + randomBytes(16).toString('hex');
const desktop = { width: 1440, height: 950 };
const phone = { width: 390, height: 844 };
const note = step => { result.steps.push(step); console.log(step); };
const ask = '/dashboard/ask';
const textarea = page => page.getByRole('textbox', { name: 'Question draft' });
const saved = page => page.getByText('Draft saved to your account', { exact: true });
const command = (fields = {}) => ({ version: 1, commandId: randomUUID(), ...fields });
const guide = workspaceId => '/api/workspaces/' + workspaceId + '/guide/conversations';
let realm, browser;

async function api(page, path, account, body) {
  const headers = { 'X-Visionary-Account': account, Accept: 'application/json' };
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

async function workspace(page) {
  for (let attempt = 0; attempt < 48; attempt++) {
    const identity = await liveIdentity(page);
    if (identity?.personId && identity.workspaceId) return identity;
    await delay(250);
  }
  throw Error('A test account workspace did not become available.');
}

async function onboard(page, name) {
  await page.getByRole('button', { name: /I am a Learner/ }).click();
  const next = page.getByRole('button', { name: 'Continue', exact: true }).last();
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
  await page.getByRole('button', { name: 'Start using Visionary' }).click();
  await page.waitForURL(/\/dashboard\/home/);
  const identity = await workspace(page);
  const skip = page.getByRole('button', { name: 'Skip introduction' });
  if (await skip.isVisible()) await skip.click();
  return identity;
}

async function capture(page, name) {
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: join(evidence, name) });
  result.screenshots.push(name);
}

async function privileges(fixture) {
  const { checkGuideAccess } = backendFixture.req('./dist/src/platform/production-readiness.js');
  const schema = '"' + fixture.schema + '"';
  const role = '"' + fixture.runtimeRole + '"';
  const tables = ['guide_conversations', 'guide_drafts', 'guide_workspace_views', 'guide_turns', 'guide_runs', 'guide_run_events', 'guide_device_turns']
    .map(table => schema + '.' + table);
  await fixture.admin.$executeRawUnsafe('REVOKE ALL ON ' + tables.join(', ') + ' FROM ' + role);
  await fixture.admin.$executeRawUnsafe('REVOKE ALL ON ' + schema + '.command_results FROM ' + role);
  const grants = await readFile(join(root, 'infrastructure/gcp/guide/grants.sql'), 'utf8');
  for (const sql of grants.replace(/^--.*$/gm, '').split(';').filter(text => text.trim())) {
    await fixture.admin.$executeRawUnsafe(sql.replaceAll('product.', schema + '.').replaceAll('WORKSPACE_ROLE', role));
  }
  await fixture.runtime.$transaction(checkGuideAccess);
  await fixture.admin.$executeRawUnsafe('REVOKE UPDATE ("text") ON ' + tables[1] + ' FROM ' + role);
  await assert.rejects(fixture.runtime.$transaction(checkGuideAccess), /Guide continuity is unavailable/);
  await fixture.admin.$executeRawUnsafe('GRANT UPDATE ("text") ON ' + tables[1] + ' TO ' + role);
  note('Guide reads and writes use the reviewed narrow PostgreSQL grants.');
}

async function layout(page) {
  const region = page.getByRole('region', { name: 'Guide conversation' });
  for (const width of [320, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const check = await region.evaluate(element => ({
      overflow: element.scrollWidth > element.clientWidth + 1 || element.getBoundingClientRect().right > window.innerWidth + 1,
      undersized: [...element.querySelectorAll('button:not(:disabled), a.v-button')]
        .filter(control => control.getClientRects().length && Math.min(control.offsetWidth, control.offsetHeight) < 44)
        .map(control => control.getAttribute('aria-label') || control.textContent.trim()),
    }));
    assert.deepEqual(check, { overflow: false, undersized: [] }, 'Ask viewport ' + width);
  }
  await page.setViewportSize(desktop);
}

try {
  process.env.DATA_GUIDE_ENABLED = 'true';
  process.env.DATA_CONTINUITY_ENABLED = 'true';
  const offset = Number(process.env.GUIDE_QA_OFFSET ?? 0);
  assert.ok(Number.isInteger(offset) && offset >= 0 && offset <= 1000);
  realm = await startCurriculumRealm({ root, workDir: evidence, databaseUrl, note,
    config: { base: 'http://127.0.0.1:' + (4279 + offset), apiPort: 3079 + offset,
      authHost: '127.0.0.1:' + (59279 + offset), firestoreHost: '127.0.0.1:' + (58279 + offset),
      hubPort: 44279 + offset, isolatedFrontendBuild: true, productionDocumentsCommit: commit } });
  const email = randomUUID() + '@example.test', other = randomUUID() + '@example.test';
  for (const address of [email, other]) await realm.admin.createUser({ email: address, password, emailVerified: true });
  browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--no-proxy-server'] });
  const open = async (viewport, address) => {
    const context = await browser.newContext({ viewport, reducedMotion: 'reduce' });
    const page = await context.newPage();
    page.setDefaultTimeout(30000);
    await loginViaUi(page, realm.base, { email: address, password });
    return page;
  };
  const first = await open(desktop, email);
  const me = await onboard(first, 'Guide learner');
  const strangerPage = await open(desktop, other);
  const stranger = await onboard(strangerPage, 'Another learner');
  await privileges(realm.f);
  const second = await open(phone, email);
  assert.equal((await workspace(second)).personId, me.personId);
  assert.equal((await workspace(second)).workspaceId, me.workspaceId);

  const topic = await realm.f.db.topicMaster.findFirstOrThrow({ where: { title: 'Discovery of Cell' }, select: { id: true } });
  const preventFallback = await api(first, guide(me.workspaceId), me.personId, command({
    conversationId: randomUUID(), context: { kind: 'curriculum', id: topic.id + ':unavailable' },
  }));
  assert.equal(preventFallback.status, 404);
  const position = await api(first, '/api/account/learning/curriculum/progress', me.personId,
    command({ workspaceId: me.workspaceId, nodeId: topic.id, expectedRevision: 0 }));
  assert.equal(position.status, 201);
  await first.goto(realm.base + ask);
  await first.getByRole('heading', { name: 'Discovery of Cell' }).waitFor();
  await first.getByRole('button', { name: 'New conversation' }).click();
  await first.waitForURL(/\?conversation=/);
  const path = new URL(first.url()).pathname + new URL(first.url()).search;
  const id = new URL(first.url()).searchParams.get('conversation');
  const endpoint = guide(me.workspaceId) + '/' + id;
  const draft = 'Why did Robert Hooke call the spaces in cork cells?';
  await textarea(first).fill(draft);
  await textarea(first).press('Home');
  await textarea(first).press('Shift+End');
  await saved(first).waitFor();
  const confirmed = await api(first, endpoint, me.personId);
  assert.equal(confirmed.body.draft.text, draft);
  assert.equal(confirmed.body.draft.selectionStart, 0);
  assert.equal(confirmed.body.draft.selectionEnd, draft.length);
  assert.equal(confirmed.body.context.id, topic.id);
  const originalRevision = confirmed.body.draft.revision;
  await first.reload();
  await saved(first).waitFor();
  await second.goto(realm.base + path);
  await saved(second).waitFor();
  assert.equal(await textarea(second).inputValue(), draft);
  await second.waitForFunction(length => {
    const field = document.getElementById('guide-account-draft');
    return field && !field.readOnly && field.selectionStart === 0 && field.selectionEnd === length;
  }, draft.length);
  const document = await second.request.get('http://127.0.0.1:' + realm.apiPort + path);
  assert.equal(document.status(), 200);
  assert.match(document.headers()['cache-control'], /private, no-store/);
  assert.match(await document.text(), /<textarea[^>]*>Why did Robert Hooke call the spaces in cork cells\?<\/textarea>/);
  const home = await api(second, '/api/workspaces/' + me.workspaceId + '/continuity/next', me.personId);
  assert.equal(home.body.next.route, path);
  assert.equal(home.body.next.kind, 'ASK');
  await capture(second, 'guide-restored-phone.png');
  await layout(first);
  await capture(first, 'guide-restored-desktop.png');
  note('Fresh sign-in, server-rendered draft, selection, curriculum context and Home deep link match.');

  let allowSave, intercepted, allowReadback, readingLatest;
  const held = new Promise(resolve => { allowSave = resolve; });
  const seen = new Promise(resolve => { intercepted = resolve; });
  const heldReadback = new Promise(resolve => { allowReadback = resolve; });
  const seenReadback = new Promise(resolve => { readingLatest = resolve; });
  await second.route('**/guide/conversations/*/draft', async route => {
    intercepted();
    await held;
    await route.continue();
  });
  const secondText = 'How did the thin slice of cork help Hooke see its structure?';
  await textarea(second).fill(secondText);
  try {
    await Promise.race([seen, delay(10000).then(() => { throw Error('The second device did not attempt to save.'); })]);
    const firstEdit = await api(first, endpoint + '/draft', me.personId, command({
      expectedRevision: originalRevision, text: 'What did Hooke see through his microscope?', selectionStart: 0, selectionEnd: 0, scrollTop: 0,
    }));
    assert.equal(firstEdit.status, 200);
    await second.route(realm.base + endpoint, async route => {
      readingLatest();
      await heldReadback;
      await route.continue();
    });
    allowSave();
    await Promise.race([seenReadback, delay(10000).then(() => { throw Error('The phone did not check the latest draft.'); })]);
    assert.equal(await second.getByText('Saving your draft…', { exact: true }).isVisible(), true);
    assert.equal(await second.getByRole('button', { name: 'Keep my edit', exact: true }).isVisible(), false);
  } finally {
    allowSave();
    allowReadback();
  }
  await second.getByText('Your draft changed on another device.', { exact: true }).waitFor();
  assert.equal(await textarea(second).inputValue(), secondText);
  await second.unroute('**/guide/conversations/*/draft');
  await second.unroute(realm.base + endpoint);
  await capture(second, 'guide-conflict-phone.png');
  await second.getByRole('button', { name: 'Keep my edit' }).click();
  await saved(second).waitFor();
  assert.equal((await api(first, endpoint, me.personId)).body.draft.text, secondText);
  note('A stale device keeps its draft and confirms the latest revision before offering an explicit choice.');

  let accepted;
  await second.route('**/guide/conversations/*/draft', async route => {
    const response = await route.fetch();
    assert.equal(response.status(), 200);
    accepted = { body: route.request().postDataJSON(), receipt: await response.json() };
    await route.abort();
  });
  const finalText = 'What is the difference between the cork spaces and a living plant cell?';
  await textarea(second).fill(finalText);
  await second.getByText('Draft save could not be confirmed.', { exact: true }).waitFor();
  assert.ok(accepted);
  await second.unroute('**/guide/conversations/*/draft');
  const recovered = second.waitForResponse(response => response.url().endsWith('/draft') && response.ok());
  await second.getByRole('region', { name: 'Question draft', exact: true })
    .getByRole('button', { name: 'Try again', exact: true }).click();
  const receipt = await (await recovered).json();
  assert.equal(receipt.commandId, accepted.body.commandId);
  assert.equal(receipt.revision, accepted.receipt.revision);
  assert.equal(receipt.replayed, true);
  await saved(second).waitFor();
  const reused = await api(first, endpoint + '/draft', me.personId, { ...accepted.body, text: finalText + ' ' });
  assert.equal(reused.status, 409);
  note('A committed save with a lost HTTP response replays exactly once and confirms the saved data.');

  await second.context().setOffline(true);
  await second.getByText('Reconnect to save or refresh your conversations.', { exact: true }).waitFor();
  assert.equal(await textarea(second).inputValue(), finalText);
  assert.equal(await textarea(second).getAttribute('readonly'), '');
  await second.context().setOffline(false);
  await saved(second).waitFor();
  const capability = await api(first, '/api/system/intelligence/status', me.personId);
  assert.equal(capability.status, 200);
  assert.equal(capability.body.capabilities.length, 5);
  assert.ok(capability.body.capabilities.every(item => item.state === 'awaiting_model_runtime' && item.adapterVersion === null));
  const unavailable = await api(first, endpoint + '/turns', me.personId, command());
  assert.equal(unavailable.status, 503);
  assert.equal(unavailable.body.code, 'awaiting_model_runtime');
  const afterTurn = await api(first, endpoint, me.personId);
  assert.equal(afterTurn.body.draft.text, finalText);
  assert.deepEqual(afterTurn.body.turns, []);
  assert.equal(afterTurn.body.run, null);
  note('Offline shows the last saved draft. A disconnected model leaves the draft intact and creates no reply or run.');

  assert.equal((await api(strangerPage, endpoint, stranger.personId)).status, 404);
  const { id: shared } = await realm.f.db.workspace.create({
    data: { uid: me.personId, slug: randomUUID(), name: 'Guide QA shared workspace',
      memberships: { create: [
        { uid: me.personId, role: 'OWNER', source: 'direct' },
        { uid: stranger.personId, role: 'MEMBER', source: 'invitation' },
      ] } },
  });
  const sharedPath = guide(shared);
  const privateId = randomUUID();
  const sharedCreate = command({ conversationId: privateId });
  assert.equal((await api(first, sharedPath, me.personId, sharedCreate)).status, 200);
  assert.deepEqual((await api(strangerPage, sharedPath, stranger.personId)).body.items, []);
  assert.equal((await api(strangerPage, sharedPath + '/' + privateId, stranger.personId)).status, 404);
  assert.equal((await api(first, guide(me.workspaceId) + '/' + privateId, me.personId)).status, 404);
  const pendingMember = command({ conversationId: randomUUID() });
  assert.equal((await api(strangerPage, sharedPath, stranger.personId, pendingMember)).status, 200);
  await realm.f.db.workspaceMembership.deleteMany({ where: { workspaceId: shared, uid: stranger.personId } });
  assert.equal((await api(strangerPage, sharedPath, stranger.personId, pendingMember)).status, 404);
  assert.equal((await api(strangerPage, sharedPath, stranger.personId)).status, 404);
  note('Conversation IDs stay private in a shared workspace. Revocation blocks read and command replay.');

  await second.getByRole('button', { name: 'Archive conversation' }).click();
  await second.getByText('This conversation is archived.', { exact: true }).waitFor();
  assert.equal(await textarea(second).inputValue(), finalText);
  assert.equal((await api(first, guide(me.workspaceId), me.personId)).body.items.length, 0);
  const archived = await api(first, guide(me.workspaceId) + '?archived=1', me.personId);
  assert.equal(archived.body.items[0].id, id);
  const afterArchive = await api(first, endpoint + '/draft', me.personId, command({
    expectedRevision: receipt.revision, text: 'A later edit', selectionStart: 0, selectionEnd: 0, scrollTop: 0,
  }));
  assert.equal(afterArchive.status, 409);
  await capture(second, 'guide-archived-phone.png');
  note('Archiving preserves the readable context and draft while blocking further edits.');

  await first.context().close();
  await second.context().close();
  const older = randomUUID();
  const selectedName = 'Canopy observations % 01';
  await realm.f.db.guideConversation.createMany({ data: [
    ...Array.from({ length: 24 }, (_, index) => ({ id: index === 0 ? older : randomUUID(), uid: me.personId, workspaceId: me.workspaceId,
      title: 'Canopy observations % ' + String(index + 1).padStart(2, '0'),
      updatedAt: new Date(Date.UTC(2026, 11, 3, 10, index)) })),
    { id: randomUUID(), title: 'Canopy observations without a marker', uid: me.personId, workspaceId: me.workspaceId },
    { id: randomUUID(), title: selectedName, uid: stranger.personId, workspaceId: stranger.workspaceId },
  ] });
  await realm.f.db.guideTurn.createMany({ data: Array.from({ length: 18 }, (_, index) => ({
    conversationId: older, sequence: index + 1, role: 'user',
    text: 'Canopy note ' + (index + 1) + '\nI compared each reading with the previous observation.\n' +
      'I checked how the position of the branches changed the amount of light on each tray.\n'.repeat(5),
  })) });
  const readingDesktop = await open(desktop, email);
  const viewRoute = '/api/workspaces/' + me.workspaceId + '/guide/view';
  const historyFilter = readingDesktop.getByRole('searchbox', { name: 'Search conversations' });
  await readingDesktop.goto(realm.base + ask + '?history=1');
  await historyFilter.fill('Canopy observations %');
  await readingDesktop.getByLabel('Topic', { exact: true }).selectOption('general');
  await readingDesktop.getByRole('button', { name: 'Search', exact: true }).click();
  await readingDesktop.waitForURL(url => url.searchParams.get('search') === '1');
  await readingDesktop.getByRole('link', { name: 'Older conversations', exact: true }).click();
  await readingDesktop.getByRole('link', { name: new RegExp(selectedName) }).click();
  await readingDesktop.getByRole('link', { name: 'Older messages', exact: true }).click();
  await readingDesktop.waitForURL(url => url.searchParams.get('conversation') === older && url.searchParams.get('before') === '11');
  const olderMarker = new URL(readingDesktop.url()).searchParams.get('before');
  const messages = readingDesktop.getByRole('list', { name: 'Guide conversation', exact: true });
  const anchorMessage = messages.locator('[data-sequence="5"]');
  await anchorMessage.waitFor();
  await Promise.all([
    readingDesktop.waitForResponse(response => response.ok() &&
      response.url() === realm.base + viewRoute && response.request().method() === 'POST' &&
      response.request().postDataJSON()?.position?.anchor === 5),
    anchorMessage.evaluate(async message => {
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const list = message.parentElement;
      list.scrollTop += message.getBoundingClientRect().top - list.getBoundingClientRect().top + 13;
    }),
  ]);
  await readingDesktop.getByText('View saved to your account', { exact: true }).waitFor();
  const snapshot = (await api(readingDesktop, viewRoute, me.personId)).body.view.position;
  assert.equal(snapshot.q, 'Canopy observations %');
  assert.equal(snapshot.filter, 'general');
  assert.equal(snapshot.before, Number(olderMarker));
  assert.equal(snapshot.anchor, 5);
  assert.ok(!readingDesktop.url().includes('Canopy') && !readingDesktop.url().includes('q='));
  await readingDesktop.context().close();

  const readingPhone = await open(phone, email);
  const response = await readingPhone.goto(realm.base + ask);
  assert.match(await response.text(), /Canopy note 5/);
  const current = new URL(readingPhone.url());
  await readingPhone.waitForURL(url => url.searchParams.get('conversation') === older && url.searchParams.get('before') === olderMarker);
  assert.equal(await readingPhone.getByRole('searchbox', { name: 'Search conversations' }).inputValue(), snapshot.q);
  assert.equal(await readingPhone.getByLabel('Topic', { exact: true }).inputValue(), snapshot.filter);
  const resultList = readingPhone.getByRole('list', { name: 'Conversation results' });
  assert.equal(await resultList.getByRole('link').count(), 4);
  await readingPhone.waitForFunction(({ anchor, offset }) => {
    const message = document.querySelector('[data-sequence="' + anchor + '"]');
    return message && Math.abs(message.parentElement.getBoundingClientRect().top - message.getBoundingClientRect().top - offset) <= 2;
  }, snapshot);
  assert.equal(current.pathname, ask);
  await capture(readingPhone, 'guide-saved-reading-phone.png');
  await layout(readingPhone);
  await capture(readingPhone, 'guide-saved-reading-desktop.png');
  await readingPhone.getByRole('button', { name: 'Edit title', exact: true }).click();
  await readingPhone.getByRole('textbox', { name: 'Conversation title', exact: true }).fill('Canopy observations % Journal');
  await readingPhone.getByRole('button', { name: 'Save title', exact: true }).click();
  await readingPhone.getByRole('heading', { name: 'Canopy observations % Journal', exact: true }).waitFor();
  assert.equal((await api(strangerPage, viewRoute, stranger.personId)).status, 404);
  const ownViewRoute = '/api/workspaces/' + stranger.workspaceId + '/guide/view';
  const unseen = await api(strangerPage, ownViewRoute, stranger.personId);
  assert.equal(unseen.status, 200);
  assert.equal(unseen.body.view.revision, 0);
  assert.ok(!(await api(strangerPage, guide(stranger.workspaceId) + '?resume=1', stranger.personId)).body.items.some(item => item.id === older));
  note('A separate phone sign-in restored the saved title filter, older history page, exact message page and reading anchor. Search terms stayed out of the URL and a second account received its own view.');

  await strangerPage.goto(realm.base + ask + '?history=1');
  const emptySearch = strangerPage.getByRole('button', { name: 'Search', exact: true });
  await emptySearch.click();
  await emptySearch.click();
  assert.equal((await api(strangerPage, ownViewRoute, stranger.personId)).body.view.revision, 0);
  note('An empty history search stays usable and leaves the unchanged account view at revision zero.');
  result.passed = true;
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  await browser?.close();
  await writeFile(join(evidence, 'verification.json'), JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify({ evidence, passed: result.passed }));
  await realm?.close();
}
