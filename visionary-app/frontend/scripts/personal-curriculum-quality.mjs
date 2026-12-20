import assert from 'node:assert/strict';
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { liveIdentity } from './qa-session.mjs';
import { startCurriculumRealm, curriculumRealmDefaults } from './curriculum-realm.mjs';

/* Synthetic integration only: real production frontend, Firebase emulators,
 * registered product controllers and disposable PostgreSQL. This is not cloud
 * acceptance. The harness owns and closes only its app, preview, schema and users. */
const root = fileURLToPath(new URL('../../', import.meta.url));
const frontend = path.join(root, 'frontend');
const stamp = new Date().toISOString();
const runName = `run-${stamp.replaceAll(':', '-').replaceAll('.', '-')}`;
const evidence = path.join(frontend, 'artifacts/curriculum-integration', runName);
await mkdir(evidence, { recursive: true });
const base = process.env.CURRICULUM_REVIEW_URL || 'http://127.0.0.1:4210';
const apiPort = Number(process.env.CURRICULUM_API_PORT || 3010);
process.env.DATA_TEST_DATABASE_URL ||= 'postgresql://postgres:visionlocal@127.0.0.1:5433/visionary_data_test_kan42?schema=public';
const receipt = {
  schemaVersion: 1, startedAt: stamp, base, projectId: process.env.CURRICULUM_PROJECT_ID || curriculumRealmDefaults.projectId, syntheticIntegration: true, cloudAcceptance: false,
  baseRevision: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(),
  source: 'Connected product and curriculum candidate in an isolated task worktree',
  referenceBasis: [
    'https://developer.apple.com/design/human-interface-guidelines/navigation-and-search — explicit ancestry and restored context',
    'https://developer.apple.com/design/human-interface-guidelines/layout — adaptive rows and progressive disclosure',
    'https://developer.apple.com/design/human-interface-guidelines/typography — Visionary product font and scalable text',
    'https://developer.apple.com/design/human-interface-guidelines/color — semantic neutral surfaces and action color',
    'https://developer.apple.com/design/human-interface-guidelines/feedback — truthful loading, error and unavailable states',
    'https://developer.apple.com/design/human-interface-guidelines/motion — restrained transitions and reduced motion',
    'https://developer.apple.com/design/human-interface-guidelines/writing — calm, specific state language',
    'https://developer.apple.com/design/human-interface-guidelines/accessibility — keyboard, 200% text, 44px controls, contrast and reduced motion',
  ],
  steps: [], pageErrors: [], coverage: { releases: 4, subjects: 8, books: 12, chapters: 114, topics: 428, concepts: 0 },
};
const password = `Curriculum#${randomBytes(12).toString('base64url')}`;
const accounts = [
  { key: 'cbse', name: 'Synthetic CBSE Learner', email: `curriculum-cbse-${Date.now()}@example.test`, board: 'CBSE', classLevel: 'Class 9', subjects: 'Science' },
  { key: 'cisce', name: 'Synthetic CISCE Learner', email: `curriculum-cisce-${Date.now()}@example.test`, board: 'CISCE', classLevel: 'Class 9', subjects: 'Mathematics' },
  { key: 'preparing', name: 'Synthetic Preparation Learner', email: `curriculum-preparing-${Date.now()}@example.test`, board: 'CBSE', classLevel: 'Class 11', subjects: '' },
];
let f, app, browser, realm, currentPage;
const apiLog = [];
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function step(name, detail) {
  receipt.steps.push({ name, ok: true, detail });
  console.log(`PASS ${name}${detail ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`);
}
async function api(page, route, identity) {
  return page.evaluate(async ({ route, identity }) => {
    const response = await fetch(route, { credentials: 'include', headers: { Accept: 'application/json', 'X-Visionary-Account': identity.personId } });
    return { status: response.status, cache: response.headers.get('cache-control'), body: await response.json() };
  }, { route, identity });
}
async function command(page, route, identity, body) {
  // A real command from the signed-in page: CSRF token, account header, JSON body.
  return page.evaluate(async ({ route, identity, body }) => {
    const csrf = await (await fetch('/api/auth/csrf', { credentials: 'include', headers: { Accept: 'application/json' } })).json();
    const response = await fetch(route, { method: 'POST', credentials: 'include', body: JSON.stringify(body),
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-CSRF-Token': csrf.token, 'X-Visionary-Account': identity.personId } });
    return { status: response.status, cache: response.headers.get('cache-control'), body: await response.json() };
  }, { route, identity, body });
}
async function signIn(page, account) {
  await page.goto(`${base}/login`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(800);
  if (new URL(page.url()).pathname.startsWith('/dashboard')) return;
  await page.getByRole('button', { name: 'Continue with Email' }).first().click();
  await page.locator('input[type="email"]').first().fill(account.email);
  await page.getByRole('button', { name: /continue|next/i }).last().click();
  await page.locator('input[type="password"]').first().fill(password);
  await page.getByRole('button', { name: /sign in/i }).last().click();
  await page.waitForURL(/\/(?:onboarding|dashboard)/, { timeout: 45_000 });
}
async function onboard(page, account) {
  if (new URL(page.url()).pathname !== '/onboarding') return;
  await page.getByRole('button', { name: /I am a Learner/ }).click();
  await page.getByRole('button', { name: 'Continue', exact: true }).last().click();
  await page.getByLabel('What should we call you?').fill(account.name);
  await page.getByLabel('Your age range').selectOption('adult');
  await page.getByRole('button', { name: 'Continue', exact: true }).last().click();
  await page.getByRole('button', { name: /^School\b/ }).click();
  await page.getByLabel('Preferred learning language').selectOption('English');
  await page.getByRole('button', { name: 'Continue', exact: true }).last().click();
  await page.getByLabel('School board').selectOption(account.board);
  await page.getByLabel('Class', { exact: true }).selectOption(account.classLevel);
  if (account.subjects) await page.getByLabel('Subjects or interests (optional)').fill(account.subjects);
  await page.getByRole('button', { name: 'Continue', exact: true }).last().click();
  await page.getByRole('button', { name: 'Start using Visionary' }).click();
  await page.waitForURL(/\/dashboard/, { timeout: 45_000 });
  await page.locator('.workspace-shell').waitFor({ timeout: 45_000 });
}
async function identityReady(page) {
  for (let attempt = 0; attempt < 40; attempt++) {
    const identity = await liveIdentity(page);
    if (identity?.personId && identity.workspaceId) return identity;
    await page.waitForTimeout(250);
  }
  throw Error('The server-owned personal workspace did not become ready.');
}
async function dismissIntroduction(page) {
  const close = page.getByRole('button', { name: 'Close introduction', exact: true });
  const visible = await close.waitFor({ state: 'visible', timeout: 8000 }).then(() => true, error => {
    if (error.name !== 'TimeoutError') throw error;
    return false;
  });
  if (visible) {
    await close.click();
    await close.waitFor({ state: 'detached', timeout: 15000 });
  }
}
async function openLearn(page, route = '/dashboard/learn') {
  await page.goto(`${base}${route}`, { waitUntil: 'domcontentloaded' });
  await page.locator('.personal-curriculum,.pc-preparing,.pc-state').waitFor({ timeout: 45_000 });
}
async function pageState(page) {
  return page.evaluate(() => ({ url: location.href,
    curriculum: document.querySelector('.personal-curriculum') ? 'ready' : document.querySelector('.pc-status')?.textContent || null,
    main: document.querySelector('#main')?.innerText.slice(0, 700) })).catch(() => 'unavailable');
}
async function keyboardActivate(locator) {
  // A between-view read may still be pending; never count against a loading state.
  const page = locator.page();
  await page.locator('.pc-status').waitFor({ state: 'detached', timeout: 45_000 }).catch(() => {});
  const count = await locator.count();
  if (count !== 1) throw Error(`Keyboard target must be unique (${count} found): ${JSON.stringify(await pageState(page))}`);
  await locator.focus(); await locator.press('Enter');
}
async function geometry(page, name) {
  const result = await page.evaluate(() => {
    const main = document.getElementById('main'), root = document.documentElement;
    const controls = [...main.querySelectorAll('a[href],button,summary')]
      .filter(node => node.offsetParent !== null && !node.disabled && node.getAttribute('aria-disabled') !== 'true').map(node => {
        const rect = node.getBoundingClientRect(); return { text: node.textContent.trim().slice(0, 70), width: rect.width, height: rect.height };
      });
    const navigation = document.querySelector('.workspace-bottom-nav');
    const navigationControls = navigation && getComputedStyle(navigation).display !== 'none'
      ? [...navigation.children].filter(node => node.getClientRects().length).map(node => {
        const item = node.getBoundingClientRect(), bar = navigation.getBoundingClientRect();
        const label = node.lastElementChild?.getBoundingClientRect();
        return { text: node.textContent.trim(), width: item.width, height: item.height,
          inside: item.left >= bar.left - 1 && item.right <= bar.right + 1,
          labelInside: !label || label.left >= item.left - 1 && label.right <= item.right + 1 };
      }) : [];
    return {
      documentOverflow: root.scrollWidth > innerWidth, mainOverflow: main.scrollWidth > main.clientWidth + 1,
      smallControls: controls.filter(control => Math.min(control.width, control.height) < 44),
      smallNavigationControls: navigationControls.filter(control => Math.min(control.width, control.height) < 44),
      navigationOverflow: navigationControls.filter(control => !control.inside || !control.labelInside),
      font: getComputedStyle(document.querySelector('.workspace-shell')).fontFamily,
      reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
      animations: [...main.querySelectorAll('*')].filter(node => getComputedStyle(node).animationName !== 'none').length,
    };
  });
  assert.equal(result.documentOverflow, false, `${name}: document overflow`);
  assert.equal(result.mainOverflow, false, `${name}: main overflow`);
  assert.deepEqual(result.smallControls, [], `${name}: sub-44px product controls`);
  assert.deepEqual(result.smallNavigationControls, [], `${name}: sub-44px navigation controls`);
  assert.deepEqual(result.navigationOverflow, [], `${name}: clipped or overlapping navigation labels`);
  assert.match(result.font, /Google Sans/);
  assert.equal(result.reducedMotion, true); assert.equal(result.animations, 0);
  receipt.steps.push({ name: `geometry:${name}`, ok: true, detail: result });
}
async function screenshot(page, name) {
  await page.screenshot({ path: path.join(evidence, `${name}.png`), fullPage: true });
}
async function runExistingReview(script, env) {
  // The API runs in this process: a synchronous child would freeze it and the
  // review's own sign-in could never be answered.
  const result = await new Promise(resolve => {
    const child = spawn(process.execPath, [path.join(frontend, 'scripts', script)], {
      cwd: frontend, env: { ...process.env, ...env }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    child.stdout.on('data', chunk => { output += chunk; }); child.stderr.on('data', chunk => { output += chunk; });
    const timer = setTimeout(() => spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }), 600_000);
    child.on('close', (code, signal) => { clearTimeout(timer); resolve({ code, signal, output }); });
  });
  await writeFile(path.join(evidence, `${script}.log`), result.output);
  assert.equal(result.code, 0, `${script} failed; see ${evidence}`);
  await step(`existing review:${script}`);
}

try {
  // The embedded design and settings reviews exercise the same non-ML
  // project, classroom and account controllers as the connected product.
  Object.assign(process.env, { DATA_WORKSPACE_SETTINGS_ENABLED: 'true', DATA_CLASSROOM_ENABLED: 'true',
    DATA_NOTIFICATIONS_ENABLED: 'true', DATA_SUPPORT_CASES_ENABLED: 'true' });
  realm = await startCurriculumRealm({ root, workDir: evidence, config: {
    base, apiPort,
    authHost: process.env.CURRICULUM_AUTH_HOST || curriculumRealmDefaults.authHost,
    firestoreHost: process.env.CURRICULUM_FIRESTORE_HOST || curriculumRealmDefaults.firestoreHost,
    hubPort: Number(process.env.CURRICULUM_HUB_PORT || curriculumRealmDefaults.hubPort),
    projectId: process.env.CURRICULUM_PROJECT_ID || curriculumRealmDefaults.projectId,
    isolatedFrontendBuild: true, syntheticProjects: true, syntheticConsents: true,
  }, databaseUrl: process.env.DATA_TEST_DATABASE_URL, note: step });
  ({ app, f } = realm);
  const { admin, bundles, importCurriculumBundle } = realm;
  for (const account of accounts) await admin.createUser({ email: account.email, password, emailVerified: true, displayName: account.name });
  await step('realm ready', { schema: f.schema, apiPort, releases: await f.db.curriculumRelease.count({ where: { isCurrent: true, status: 'published' } }) });

  browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--no-proxy-server'] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  const page = await context.newPage(); currentPage = page;
  page.setDefaultTimeout(30_000); page.on('pageerror', error => receipt.pageErrors.push(String(error).slice(0, 300)));
  // Ring buffer of API outcomes, kept only in a failed receipt to explain a state.
  page.on('response', response => {
    const url = new URL(response.url());
    if (!url.pathname.startsWith('/api/')) return;
    apiLog.push({ at: new Date().toISOString(), method: response.request().method(), path: url.pathname + url.search, status: response.status() });
    if (apiLog.length > 120) apiLog.shift();
  });

  const cbse = accounts[0];
  await signIn(page, cbse); await onboard(page, cbse);
  const cbseIdentity = await identityReady(page); cbse.identity = cbseIdentity;
  const me = await api(page, '/api/auth/me?passive=1', cbseIdentity);
  assert.equal(me.body.board, 'CBSE'); assert.equal(me.body.grade_level, 'Class 9'); assert.equal(me.body.medium, 'English');
  await step('CBSE onboarding saved by server', { uid: cbseIdentity.personId, workspaceId: cbseIdentity.workspaceId });
  const unscopedHistory = await api(page, '/api/account/learning/sessions?limit=1', cbseIdentity);
  assert.equal(unscopedHistory.status, 400, 'learning history requires an explicit workspace');
  const scopedHistory = await api(page, `/api/account/learning/sessions?limit=20&workspaceId=${encodeURIComponent(cbseIdentity.workspaceId)}`, cbseIdentity);
  assert.equal(scopedHistory.status, 200);
  assert.equal(scopedHistory.body.items.every(item => item.workspaceId === cbseIdentity.workspaceId), true);
  await step('learning history rejects unscoped reads and confirms its active workspace');

  const failedHomeReads = ['**/api/account/learning/history?*', '**/api/account/learning/practice?*', '**/api/workspaces/*/continuity/next'];
  for (const pattern of failedHomeReads) await page.route(pattern, route => route.abort('internetdisconnected'));
  await page.goto(`${base}/dashboard/home`, { waitUntil: 'domcontentloaded' });
  await dismissIntroduction(page);
  const failedHero = page.locator('.v-student-hero');
  await failedHero.getByRole('heading', { name: 'Learning state could not be checked.', exact: true }).waitFor();
  assert.equal(await page.getByText('No saved learning yet', { exact: false }).count(), 0);
  const recent = page.getByRole('region', { name: 'Recent learning', exact: true });
  await recent.getByRole('alert').getByText(/Saved learning could not be loaded/).waitFor();
  const sections = page.locator('.v-home-student-sections');
  assert.notEqual(await sections.getAttribute('data-history'), 'empty');
  assert.equal(await recent.locator('li, .v-home-practice-row').count(), 0);
  for (const pattern of failedHomeReads) await page.unroute(pattern);
  await failedHero.getByRole('button', { name: 'Try again', exact: true }).click();
  await failedHero.getByRole('heading', { name: 'Start learning', exact: true }).waitFor();
  const historyRead = page.waitForResponse(response => response.url().includes('/learning/history?') && response.ok());
  const practiceRead = page.waitForResponse(response => response.url().includes('/learning/practice?') && response.ok());
  await recent.getByRole('button', { name: 'Try again', exact: true }).click();
  await Promise.all([historyRead, practiceRead]);
  await page.locator('.v-home-student-sections[data-history="empty"]').waitFor();
  await recent.waitFor({state:'detached'});
  assert.equal(await page.locator('.v-home-practice-row').count(), 0);
  await step('Home failed reads never become empty records and retry reveals a genuine empty account');

  const startedSession = await command(page, '/api/account/learning/sessions', cbseIdentity, {
    version: 1, commandId: randomUUID(), workspaceId: cbseIdentity.workspaceId, conceptId: 'sample:fractions',
    sourceVersion: 'sample-v1', criteriaVersion: 'sample-v1', provider: 'authored-sample', sourceId: 'sample:fractions', maxFailedChecks: 3,
  });
  assert.equal(startedSession.status, 201);
  await openLearn(page);
  const historyOptions = page.locator('details.v-learning-options');
  if (await historyOptions.getAttribute('open') === null) await historyOptions.locator(':scope > summary').click();
  const history = page.locator('.v-saved-learning');
  await history.getByText('Fractions', { exact: true }).waitFor();
  assert.equal(await history.getByText('sample:fractions', { exact: true }).count(), 0);
  let close = history.getByRole('button', { name: 'Close session', exact: true });
  await close.focus(); await close.press('Enter');
  let confirm = history.getByRole('button', { name: 'Confirm close', exact: true });
  await confirm.waitFor();
  assert.equal(await confirm.evaluate(node => node === document.activeElement), true, 'opening confirmation focuses Confirm close');
  await history.getByRole('button', { name: 'Keep open', exact: true }).click();
  assert.equal(await close.evaluate(node => node === document.activeElement), true, 'cancelling restores the originating Close button');
  await close.press('Enter');
  confirm = history.getByRole('button', { name: 'Confirm close', exact: true });
  await confirm.press('Enter');
  await history.getByText('Learning session closed.', { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'saved-learning-heading', 'closed rows return focus to the history heading');
  close = history.getByRole('button', { name: 'Close session', exact: true });
  assert.equal(await close.count(), 0, 'a cancelled session has no second close action');
  await step('keyboard session close confirmation, cancellation and completion retain deterministic focus');

  await context.setOffline(true);
  await history.getByRole('button', { name: 'Refresh sessions', exact: true }).click();
  await history.getByText('Could not refresh. The sessions below are from the last successful check.', { exact: true }).waitFor();
  await history.getByText('Fractions', { exact: true }).waitFor();
  assert.equal(await history.getByText('sample:fractions', { exact: true }).count(), 0);
  assert.equal(await history.getByText('There are no saved learning sessions for this account yet.', { exact: true }).count(), 0);
  await context.setOffline(false);
  await history.getByRole('button', { name: 'Refresh sessions', exact: true }).click();
  await history.getByText('Could not refresh. The sessions below are from the last successful check.', { exact: true }).waitFor({ state: 'detached' });
  await step('offline history keeps last-confirmed rows visible instead of loading or empty states');

  // Direct loads can contain an SSR outline before the first browser read.
  await page.route('**/api/account/learning/curriculum/progress?*', route => route.abort('internetdisconnected'));
  await openLearn(page);
  const pc = page.locator('.personal-curriculum');
  const placeRecovery = pc.locator('.pc-place-recovery');
  await placeRecovery.waitFor();
  assert.match(await placeRecovery.innerText(), /Your saved place could not be checked/);
  assert.equal(await pc.locator('.pc-subjects > li').count(), 3, 'the outline remains usable during a saved-place outage');
  await page.unroute('**/api/account/learning/curriculum/progress?*');
  await placeRecovery.getByRole('button', { name: 'Try again', exact: true }).click();
  await placeRecovery.waitFor({ state: 'detached' });
  await step('curriculum remains usable during saved-place failure and restores continuity on retry');
  assert.equal(await pc.locator('.pc-subjects > li').count(), 3);
  assert.match(await pc.locator('.pc-subjects > li').first().innerText(), /Science/);
  assert.equal(await pc.locator('.pc-header-root .pc-context').innerText(), 'CBSE · Class 9 · 3 subjects · 2026-27 · English');
  const preferredSubject = pc.locator('.pc-subjects li').first();
  assert.match(await preferredSubject.innerText(), /Science[\s\S]*From your interests · 12 chapters/);
  assert.doesNotMatch(await preferredSubject.innerText(), /CBSE|1 books?/);
  assert.equal(await preferredSubject.locator('.v-subject-cover[data-subject="science"]').count(), 1);
  const scienceSubject = new URL(await pc.locator('.pc-subjects a').filter({ hasText: /^Science/ }).getAttribute('href'), base).searchParams.get('node');
  assert.equal(await pc.locator('.pc-continue').count(), 0, 'no place is offered before one is saved');
  await step('CBSE personalized subjects and interest priority');

  await context.setOffline(true);
  await keyboardActivate(pc.locator('.pc-subjects a').filter({ hasText: /^Science/ }));
  await page.getByText('Reconnect to check your curriculum.', { exact: true }).waitFor();
  // Hold the first uncached subject response during reconnection. The
  // pending state belongs to the new subject, never the stale overview.
  const outlineRead = url => url.pathname === '/api/account/learning/curriculum/node';
  const gate = Promise.withResolvers();
  await page.route(outlineRead, async route => { await gate.promise; await route.continue(); });
  try {
    await context.setOffline(false);
    await page.getByText('Checking your curriculum…', { exact: true }).waitFor({ timeout: 12000 });
    assert.equal(await pc.locator('.pc-subjects').count(), 0);
  } finally { gate.resolve(); }
  await pc.getByRole('heading', { name: 'Science', exact: true }).waitFor({ timeout: 45_000 });
  await page.unroute(outlineRead);
  await step('loading state precedes server-owned curriculum content');
  await step('offline navigation pauses and reconnects without stale content');

  const preview = pc.locator('.pc-chapter-list .pc-rows a');
  await preview.first().waitFor();
  assert.equal(await preview.count(), 12, 'every chapter in the single book is directly accessible');
  const cellInSubject = preview.filter({ has: page.getByText('Cell', { exact: true }) });
  const directCell = await cellInSubject.getAttribute('href');
  await keyboardActivate(cellInSubject);
  await pc.getByRole('heading', { name: 'Cell', exact: true }).waitFor();
  assert.equal(page.url(), new URL(directCell, base).href);
  await page.goBack();
  await cellInSubject.waitFor();
  await page.waitForFunction(href => document.activeElement?.getAttribute('href') === href, directCell);
  await step('single-book subject opens a chapter directly and Back restores the same row');

  // Hold the currently selected subject open while its dependent read changes.
  // Exercise an edition race without altering any published server data.
  const bookPath = await pc.locator('.pc-level .pc-rows a').first().getAttribute('href');
  const bookId = new URL(bookPath, base).searchParams.get('node');
  const bookRead = url => outlineRead(url) && url.searchParams.get('id') === bookId;
  await page.route(bookRead, async route => {
    const response = await route.fetch();
    const body = await response.json();
    body.release.manifestDigest = body.release.manifestDigest === '1'.repeat(64) ? '2'.repeat(64) : '1'.repeat(64);
    await route.fulfill({ response, json: body });
  });
  try {
    await page.reload({ waitUntil: 'domcontentloaded' });
    await pc.getByText('The outline changed. Refresh to see the current chapters.', { exact: true }).waitFor();
    assert.equal(await preview.count(), 0, 'a cross-edition index cannot be displayed');
    assert.equal(await pc.locator('.pc-level .pc-rows a').first().getAttribute('href'), bookPath);
  } finally { await page.unroute(bookRead); }
  await keyboardActivate(pc.locator('.pc-chapter-list').getByRole('button', { name: 'Try again' }));
  await cellInSubject.waitFor();
  assert.equal(await cellInSubject.getAttribute('href'), directCell);
  await step('a controlled edition mismatch hides the index and retry restores the exact chapter');
  await keyboardActivate(pc.locator('.pc-rows a').filter({ hasText: 'Science-Textbook' }));
  await pc.getByRole('heading', { name: 'Science-Textbook for class IX-NCERT Publication', exact: true }).waitFor();
  assert.doesNotMatch(await pc.innerText(), /Curriculum updated to release/);
  const cellInBook = pc.locator('.pc-level .pc-rows a').filter({ has: page.getByText('Cell', { exact: true }) });
  assert.equal(await cellInBook.getAttribute('href'), directCell, 'subject and book routes agree');
  await keyboardActivate(cellInBook);
  await pc.getByRole('heading', { name: 'Cell', exact: true }).waitFor();
  await pc.locator('.pc-row-ref').filter({ hasText: /^1\.1$/ }).first().waitFor();
  await pc.getByText('Discovery of Cell', { exact: true }).waitFor();
  assert.doesNotMatch(await pc.innerText(), /\b0 (topics|concepts)\b/);
  await keyboardActivate(pc.locator('.pc-rows a').filter({ has: page.getByText('Discovery of Cell', { exact: true }) }));
  await pc.getByRole('heading', { name: 'Discovery of Cell', exact: true }).waitFor();
  await pc.getByRole('heading', { name: 'Concepts are being curated' }).waitFor();
  assert.equal(await pc.locator('.pc-trail .pc-crumb').count(), 4);
  assert.match(await pc.locator('.pc-trail').innerText(), /Science.*Science-Textbook.*Cell.*Discovery of Cell/s);
  await step('keyboard-only subject → book → chapter → topic and honest empty concepts');

  const topicUrl = page.url();
  await page.reload({ waitUntil: 'domcontentloaded' });
  await pc.getByRole('heading', { name: 'Discovery of Cell', exact: true }).waitFor();
  await page.waitForFunction(() => document.activeElement?.id === 'pc-title');
  assert.equal(page.url(), topicUrl);
  await keyboardActivate(pc.locator('.pc-trail a').filter({ hasText: 'Cell' }));
  await pc.getByRole('heading', { name: 'Cell', exact: true }).waitFor();
  await page.waitForFunction(() => document.activeElement?.id === 'pc-title');
  await keyboardActivate(pc.locator('.pc-source summary'));
  assert.equal(await pc.locator('.pc-source').getAttribute('open'), '');
  await step('deep-link reload, full ancestry, source disclosure and focus restoration');

  /* Begin learning: the verified official document (the board's syllabus for
   * every published source) opens in its own tab and the server records the
   * place. No external navigation is allowed to leave the harness. */
  const nodeId = () => new URL(page.url()).searchParams.get('node');
  const chapterId = nodeId();
  const progressRoute = `/api/account/learning/curriculum/progress?workspaceId=${encodeURIComponent(cbseIdentity.workspaceId)}`;
  const initialPlace = await api(page, progressRoute, cbseIdentity);
  assert.equal(initialPlace.status, 200);
  assert.equal(initialPlace.body.progress, null);
  await context.route(url => url.origin !== base, route => route.request().isNavigationRequest() ? route.abort() : route.continue());
  // The link names what it opens; it never promises a textbook for a syllabus.
  const official = pc.getByRole('link', { name: /Read in the official syllabus/ });
  assert.equal((await pc.locator('.pc-start h3').innerText()).trim(), 'Official syllabus');
  assert.equal(await official.getAttribute('target'), '_blank'); assert.equal(await official.getAttribute('rel'), 'noopener noreferrer');
  assert.match(await official.getAttribute('href'), /^https:\/\//);
  async function openOfficial() {
    await official.focus();
    const [popup] = await Promise.all([context.waitForEvent('page'), official.press('Enter')]);
    await popup.close();
  }
  const scopedProgress = url => url.pathname + url.search === progressRoute;
  const releaseFirstRead = Promise.withResolvers();
  let firstRead = true;
  async function holdPreSaveRead(route) {
    if (!firstRead) return route.continue();
    firstRead = false;
    await releaseFirstRead.promise;
    await route.fulfill({ status: 200, json: initialPlace.body }).catch(() => {});
  }
  await page.route(scopedProgress, holdPreSaveRead);
  try {
    const initialRequest = page.waitForRequest(request => scopedProgress(new URL(request.url())));
    await page.reload({ waitUntil: 'domcontentloaded' });
    await initialRequest;
    await openOfficial();
    await pc.getByText(/Your place is saved to your account\./).waitFor();
  } finally {
    releaseFirstRead.resolve();
    await page.unroute(scopedProgress, holdPreSaveRead);
  }
  await openOfficial();
  await pc.getByText(/Your place is saved to your account\./).waitFor();
  const place = await api(page, progressRoute, cbseIdentity);
  assert.equal(place.status, 200); assert.equal(place.cache, 'no-store');
  assert.equal(place.body.progress.nodeId, chapterId); assert.equal(place.body.progress.kind, 'chapter');
  assert.deepEqual(place.body.progress.trail.map(item => item.title), ['Science', 'Science-Textbook for class IX-NCERT Publication', 'Cell']);
  const again = await command(page, '/api/account/learning/curriculum/progress', cbseIdentity, { version: 1, workspaceId: cbseIdentity.workspaceId, nodeId: chapterId });
  assert.equal(again.status, 201); assert.equal(again.body.progress.startedAt, place.body.progress.startedAt);
  for (const node of [scienceSubject, 'cisce-class9-2027-en-r2:subject:mathematics']) {
    const refused = await command(page, '/api/account/learning/curriculum/progress', cbseIdentity, { version: 1, workspaceId: cbseIdentity.workspaceId, nodeId: node });
    assert.equal(refused.status, node === scienceSubject ? 400 : 404);
  }
  assert.equal((await api(page, progressRoute, cbseIdentity)).body.progress.nodeId, chapterId);
  await step('beginning a chapter opens the official source and saves one server-owned place');

  await openLearn(page);
  const continueCard = pc.locator('.pc-continue');
  await continueCard.waitFor();
  assert.match(await continueCard.innerText(), /Continue where you left off[\s\S]*Cell[\s\S]*Science › Science-Textbook for class IX-NCERT Publication · Opened on/);
  assert.ok((await continueCard.getByRole('link', { name: 'Continue', exact: true }).getAttribute('href')).includes(encodeURIComponent(chapterId)));
  await page.goto(`${base}/dashboard/home`, { waitUntil: 'domcontentloaded' });
  // The first Home visit shows the product introduction once the account has
  // loaded; dismiss it as a user would before reading the page underneath.
  await dismissIntroduction(page);
  const hero = page.locator('.v-student-hero');
  await hero.getByRole('heading', { name: 'Cell', exact: true }).waitFor();
  // The subject is the source disclosure. The primary action still carries
  // the validated server node. Do not offer that node again in Recent.
  const source = hero.locator('.v-home-source summary');
  assert.equal((await source.innerText()).trim(), 'Science');
  await source.press('Enter');
  assert.ok((await hero.locator('.v-home-source-title').innerText()).includes(place.body.progress.trail.map(item => item.title).join(' › ')));
  await source.press('Enter');
  assert.equal(await hero.locator('.v-home-source-title').isVisible(), false);
  await page.locator('.v-home-recent [role="status"]').waitFor({ state: 'detached' });
  assert.equal(await page.locator('.v-home-recent-list a').evaluateAll((links, node) =>
    links.filter(link => new URL(link.href).searchParams.get('node') === node).length, chapterId), 0);
  const resume = hero.getByRole('link', { name: /^Continue/ });
  assert.ok((await resume.getAttribute('href')).includes(encodeURIComponent(chapterId)));
  await resume.click();
  await pc.getByRole('heading', { name: 'Cell', exact: true }).waitFor();
  await step('the saved place returns on Learn and Home and resumes the chapter');

  await keyboardActivate(pc.locator('.pc-rows a').filter({ has: page.getByText('Discovery of Cell', { exact: true }) }));
  await pc.getByRole('heading', { name: 'Discovery of Cell', exact: true }).waitFor();
  await official.focus();
  { const [popup] = await Promise.all([context.waitForEvent('page'), official.press('Enter')]); await popup.close(); }
  await pc.getByText(/Your place is saved to your account\./).waitFor();
  assert.notEqual(nodeId(), chapterId);
  assert.equal((await api(page, progressRoute, cbseIdentity)).body.progress.nodeId, nodeId());
  await step('a newer topic replaces the place without inventing progress');

  // This single account exercises several journeys back to back. Keep the
  // second group inside the controller's 90 reads per account per minute.
  const minute = Math.floor(Date.now() / 60000);
  const reads = apiLog.filter(entry => entry.path.startsWith('/api/account/learning/curriculum')
    && Math.floor(Date.parse(entry.at) / 60000) === minute);
  if (reads.length >= 32) await page.waitForTimeout((minute + 1) * 60000 - Date.now() + 250);

  const latestSession = await command(page, '/api/account/learning/sessions', cbseIdentity, {
    version: 1, commandId: randomUUID(), workspaceId: cbseIdentity.workspaceId, conceptId: 'different:newer',
    sourceVersion: 'sample-v1', criteriaVersion: 'sample-v1', provider: 'authored-sample', sourceId: 'sample:cube', maxFailedChecks: 3,
  });
  assert.equal(latestSession.status, 201);
  const askNodeId = nodeId();
  const failedGuideReads = ['**/api/account/learning/history?*', '**/api/account/learning/curriculum/progress?*'];
  for (const pattern of failedGuideReads) await page.route(pattern, route => route.abort('internetdisconnected'));
  await page.goto(`${base}/dashboard/ask`, { waitUntil: 'domcontentloaded' });
  const failedContext = page.locator('.guide-context-card');
  // The verified place may have arrived in the original HTML. A failed
  // refresh must mark it as stale and keep the exact confirmed title.
  const contextWarning = failedContext.getByRole('alert').filter({ hasText: 'Some saved learning could not be checked.' });
  await contextWarning.waitFor();
  const previousTitle = await failedContext.getByRole('heading').innerText();
  assert.ok(['Learning state could not be checked.', 'Discovery of Cell'].includes(previousTitle), 'unavailable or previously confirmed topic only');
  assert.equal(await page.getByText('Your lesson context appears here after you start learning.', { exact: true }).count(), 0);
  for (const pattern of failedGuideReads) await page.unroute(pattern);
  const verifiedPlace = page.waitForResponse(r => new URL(r.url()).pathname === '/api/account/learning/curriculum/progress' && r.ok());
  await failedContext.getByRole('button', { name: 'Try again', exact: true }).click();
  assert.equal((await (await verifiedPlace).json()).progress.nodeId, askNodeId);
  await contextWarning.waitFor({state:'detached'});
  await failedContext.getByRole('heading', { name: 'Discovery of Cell', exact: true }).waitFor();
  await step('Guide failed context reads stay honest and restore the real lesson on retry');
  const guideContext = page.locator('.guide-context-card');
  await guideContext.getByRole('heading', { name: 'Discovery of Cell', exact: true }).waitFor({ timeout: 45_000 });
  // The title is the final node. Its breadcrumb only needs the parent path.
  assert.equal(await guideContext.locator('.v-ask-detail').innerText(), 'Science › Science-Textbook for class IX-NCERT Publication › Cell');
  assert.equal((await guideContext.innerText()).split('Discovery of Cell').length, 2);
  await page.getByRole('status').filter({ hasText: 'Guide conversations are unavailable.' }).waitFor();
  assert.equal(await page.getByRole('textbox', { name: 'Message Visionary Guide', exact: true }).count(), 0);
  const guideContinue = guideContext.getByRole('link', { name: 'Continue', exact: true });
  assert.ok((await guideContinue.getAttribute('href')).includes(encodeURIComponent(askNodeId)));
  for (const [scheme, width] of [['light', 390], ['dark', 390], ['light', 1440]]) {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    await page.setViewportSize({ width, height: width === 1440 ? 1000 : 900 });
    await geometry(page, `ask-context-${scheme}-${width}`);
    await screenshot(page, `ask-context-${scheme}-${width}`);
  }
  await page.goto(`${base}/dashboard/ask?journey=fractions`, { waitUntil: 'domcontentloaded' });
  await guideContext.getByRole('heading', { name: 'Discovery of Cell', exact: true }).waitFor();
  assert.equal(await page.locator('.guide-example-card').count(), 0);
  await step('A legacy Guide URL still shows the verified learning context');

  await guideContinue.click();
  await pc.getByRole('heading', { name: 'Discovery of Cell', exact: true }).waitFor({ timeout: 45_000 });
  await step('Ask shares the real saved context, explains unavailability first and returns to the same topic');

  await page.goto(`${base}/dashboard/ask?learning=${encodeURIComponent(startedSession.body.sessionId)}`, { waitUntil: 'domcontentloaded' });
  await guideContext.getByRole('heading', { name: 'Fractions', exact: true }).waitFor();
  assert.equal(await guideContext.getByRole('heading', { name: 'Discovery of Cell', exact: true }).count(), 0);
  assert.equal(await guideContext.getByRole('heading', { name: 'Different', exact: true }).count(), 0);
  const requestedLesson = guideContext.getByRole('link', { name: 'Open lesson', exact: true });
  assert.ok((await requestedLesson.getAttribute('href')).includes(encodeURIComponent(startedSession.body.sessionId)));
  await requestedLesson.click();
  await page.locator('#resume-session-title').waitFor();
  assert.equal(await page.locator('#resume-session-title').innerText(), 'Fractions');
  await step('Guide resolves the exact older requested session instead of substituting the saved place or newer session');

  await page.goto(`${base}/dashboard/practice`, { waitUntil: 'domcontentloaded' });
  const practicePanel = page.locator('.v-practice-panel');
  await practicePanel.getByRole('heading', { name: 'No practice due', exact: true }).waitFor({ timeout: 45_000 });
  await practicePanel.getByText('Lessons appear here when it’s time to review them.', { exact: true }).waitFor();
  assert.equal(await practicePanel.getByRole('heading').count(), 1);
  assert.equal(await practicePanel.getByRole('link').count(), 1);
  assert.equal(await practicePanel.getByRole('link', { name: 'Continue learning' }).getAttribute('href'), '/dashboard/learn');
  await page.setViewportSize({ width: 320, height: 800 });
  await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
  await geometry(page, 'practice-empty-large-text');
  assert.equal(await practicePanel.evaluate(el => el.scrollWidth <= el.clientWidth + 1), true);
  await page.evaluate(() => { document.documentElement.style.fontSize = ''; });
  assert.equal(await page.getByRole('button', { name: 'Practice fractions', exact: true }).count(), 0);
  for (const [scheme, width] of [['light', 390], ['dark', 390], ['light', 1440]]) {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    await page.setViewportSize({ width, height: width === 1440 ? 1000 : 900 });
    await geometry(page, `practice-empty-${scheme}-${width}`);
    await screenshot(page, `practice-empty-${scheme}-${width}`);
  }
  await practicePanel.getByRole('link', { name: 'Continue learning', exact: true }).click();
  await pc.waitFor({ timeout: 45_000 });
  await step('Practice presents a confirmed empty state and Continue learning returns to the curriculum');

  // Start with a fresh cache. The previous visit established a real empty queue.
  await openLearn(page);
  await page.waitForLoadState('networkidle');
  await context.setOffline(true);
  await page.locator('#dashboard-navigation a[href="/dashboard/practice"]').click();
  // A trusted first tap after hydration must not try to extend the account while offline.
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.equal(await page.getByRole('button', { name: 'Retry loading account' }).count(), 0);
  await practicePanel.getByRole('heading', { name: 'Practice availability could not be checked.', exact: true }).waitFor();
  assert.equal(await practicePanel.getByRole('heading', { name: 'Checking your saved sessions…', exact: true }).count(), 0);
  assert.equal(await practicePanel.getByRole('heading', { name: 'No practice due', exact: true }).count(), 0);
  await context.setOffline(false);
  const retryPractice = practicePanel.getByRole('button', { name: 'Try again', exact: true });
  if (await retryPractice.isVisible()) {
    await retryPractice.click({ timeout: 1500 }).catch(error => {
      if (error.name !== 'TimeoutError') throw error;
    });
  }
  await practicePanel.getByRole('heading', { name: 'No practice due', exact: true }).waitFor({ timeout: 45_000 });
  await step('offline practice with no confirmed data is neither loading nor an empty queue');

  await openLearn(page, '/dashboard/learn?legacy=1&subject=Geometry');
  await pc.waitFor();
  assert.equal(await page.getByRole('button', { name: 'Try an example lesson', exact: true }).count(), 0);
  await openLearn(page, `/dashboard/learn/${encodeURIComponent(askNodeId)}`);
  await pc.getByRole('heading', { name: 'Discovery of Cell', exact: true }).waitFor();
  assert.equal(new URL(page.url()).searchParams.get('node'), askNodeId);
  await step('Old Learn links resolve to the official curriculum and its current topic address');
  await openLearn(page);
  await pc.waitFor();

  await page.emulateMedia({ colorScheme: 'light', forcedColors: 'none', reducedMotion: 'reduce' });
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await geometry(page, `root-light-${width}`); await screenshot(page, `root-light-${width}`);
  }
  await page.emulateMedia({ colorScheme: 'dark', forcedColors: 'none', reducedMotion: 'reduce' });
  await geometry(page, 'root-dark-390'); await screenshot(page, 'root-dark-390');
  await page.emulateMedia({ colorScheme: 'light', forcedColors: 'active', reducedMotion: 'reduce' });
  await geometry(page, 'root-forced-colors-390');
  const forced = await pc.locator('.pc-subjects a').first().evaluate(node => ({ border: getComputedStyle(node).borderStyle, width: getComputedStyle(node).borderTopWidth }));
  assert.equal(forced.border, 'solid'); assert.notEqual(forced.width, '0px');
  await screenshot(page, 'root-forced-colors-390');
  await page.emulateMedia({ forcedColors: 'none', reducedMotion: 'reduce' });
  await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
  await page.waitForFunction(() => document.querySelectorAll('.workspace-bottom-nav > *').length === 3);
  await geometry(page, 'root-200-text-390'); await screenshot(page, 'root-200-text-390');
  await page.setViewportSize({ width: 320, height: 900 });
  await page.waitForFunction(() => document.querySelectorAll('.workspace-bottom-nav > *').length === 3);
  await geometry(page, 'root-200-text-320'); await screenshot(page, 'root-200-text-320');
  await page.evaluate(() => document.documentElement.style.removeProperty('font-size'));
  await page.setViewportSize({ width: 640, height: 400 });
  await geometry(page, 'root-200-zoom-equivalent'); await screenshot(page, 'root-200-zoom-equivalent');
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await geometry(page, 'root-dark-desktop'); await screenshot(page, 'root-dark-desktop');
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await geometry(page, 'root-light-wide-1920'); await screenshot(page, 'root-light-wide-1920');
  await step('320/390/wide layouts, light/dark/forced-colors, 200% text/zoom, reduced motion, 44px and label geometry');

  const next = structuredClone(bundles.get('cbse-secondary-2026-27.json'));
  next.releases = [next.releases[0]];
  next.releases[0].id = next.releases[0].id.replace(/-r2$/, '-r3'); next.releases[0].revision = 3;
  await importCurriculumBundle(f.db, next);
  // TanStack Query re-reads on the document's visibility change, not on a window focus event.
  await page.evaluate(() => { window.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('focus')); });
  await pc.getByText(/Curriculum updated to release 2026-27 · Revision 3/).waitFor({ timeout: 45_000 });
  const retired = await api(page, progressRoute, cbseIdentity);
  assert.equal(retired.status, 200);
  assert.equal(retired.body.progress, null, 'a retired node leaves no saved place');
  await pc.locator('.pc-continue').waitFor({ state: 'detached', timeout: 45_000 });
  await step('current-release change is announced without browser-local curriculum data');

  const foreignId = 'cisce-class9-2027-en-r2:subject:mathematics';
  const foreign = await api(page, `/api/account/learning/curriculum/node?workspaceId=${encodeURIComponent(cbseIdentity.workspaceId)}&id=${encodeURIComponent(foreignId)}`, cbseIdentity);
  assert.equal(foreign.status, 404); assert.equal(foreign.cache, 'no-store');
  await openLearn(page, `/dashboard/learn?node=${encodeURIComponent(foreignId)}`);
  await page.getByRole('heading', { name: 'Curriculum selection unavailable' }).waitFor();
  await step('foreign board node is denied by API and rendered deep link');

  const nonPersonal = await f.db.workspace.create({ data: {
    uid: cbseIdentity.personId, name: 'Synthetic shared workspace', slug: `curriculum-shared-${Date.now()}`, isPersonal: false,
  } });
  const deniedWorkspace = await api(page, `/api/account/learning/curriculum?workspaceId=${encodeURIComponent(nonPersonal.id)}`, cbseIdentity);
  assert.equal(deniedWorkspace.status, 403); assert.equal(deniedWorkspace.cache, 'no-store');
  await page.route('**/api/account/learning/curriculum?**', async route => {
    const url = new URL(route.request().url()); url.searchParams.set('workspaceId', nonPersonal.id);
    await route.continue({ url: url.href });
  });
  await openLearn(page);
  await page.getByRole('heading', { name: 'Curriculum access unavailable' }).waitFor();
  await page.unroute('**/api/account/learning/curriculum?**');
  await openLearn(page); await pc.waitFor();
  await step('non-personal workspace denial is explicit and recoverable');

  await page.getByRole('button', { name: 'Open account menu', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  // Let the server sign-out finish; navigating earlier would keep the old session.
  await page.waitForURL(/\/login/, { timeout: 45_000 });
  const cisce = accounts[1];
  await signIn(page, cisce); await onboard(page, cisce); cisce.identity = await identityReady(page);
  assert.notEqual(cisce.identity.personId, cbseIdentity.personId, 'the CISCE journey must run as the new account');
  await openLearn(page);
  assert.equal(await pc.locator('.pc-subjects > li').count(), 1);
  assert.match(await pc.innerText(), /Mathematics/); assert.doesNotMatch(await pc.innerText(), /Science-Textbook/);
  assert.match(await pc.innerText(), /CISCE · Class 9 · 1 subject · 2027 examination · English/);
  // CISCE Class 9: Mathematics (51) is the single book; Pure Arithmetic is its first chapter.
  await keyboardActivate(pc.locator('.pc-subjects a').filter({ hasText: /^Mathematics/ }));
  await pc.getByRole('heading', { name: 'Mathematics', exact: true }).waitFor();
  await keyboardActivate(pc.locator('.pc-rows a').filter({ hasText: 'Mathematics (51)' }));
  await pc.getByRole('heading', { name: 'Mathematics (51) · Class IX · ICSE Year 2027', exact: true }).waitFor();
  await keyboardActivate(pc.locator('.pc-rows a').filter({ has: page.getByText('Pure Arithmetic', { exact: true }) }));
  await pc.getByRole('heading', { name: 'Pure Arithmetic', exact: true }).waitFor();
  await keyboardActivate(pc.locator('.pc-rows a').filter({ has: page.getByText('Rational and Irrational Numbers', { exact: true }) }));
  await pc.getByRole('heading', { name: 'Rational and Irrational Numbers', exact: true }).waitFor();
  await pc.getByRole('heading', { name: 'Concepts are being curated' }).waitFor();
  assert.equal(await pc.locator('.pc-trail .pc-crumb').count(), 4);
  assert.match(await pc.locator('.pc-trail').innerText(), /Mathematics.*Mathematics \(51\).*Pure Arithmetic.*Rational and Irrational Numbers/s);
  await step('account switch replaces CBSE data with contrasting CISCE hierarchy');

  await page.getByRole('button', { name: 'Open account menu', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  // Let the server sign-out finish; navigating earlier would keep the old session.
  await page.waitForURL(/\/login/, { timeout: 45_000 });
  const preparing = accounts[2];
  await signIn(page, preparing); await onboard(page, preparing); preparing.identity = await identityReady(page);
  assert.notEqual(preparing.identity.personId, cisce.identity.personId, 'the third journey must run as the new account');
  let failPreparation = true;
  await page.route('**/api/account/learning/curriculum/preparation', async route => {
    if (failPreparation) { failPreparation = false; await route.abort('internetdisconnected'); } else await route.continue();
  });
  await openLearn(page);
  await page.getByRole('heading', { name: 'We’re preparing your curriculum' }).waitFor();
  await page.getByText('The preparation request could not be saved. Try again when connected.').waitFor();
  await page.getByRole('button', { name: 'Save preparation request', exact: true }).click();
  await page.getByText('Preparation request saved. The verified curriculum will appear here when it is published.').waitFor();
  const saved = await f.db.curriculumPreparationRequest.findFirst({ where: { uid: preparing.identity.personId, workspaceId: preparing.identity.workspaceId } });
  assert.equal(saved.status, 'open'); assert.equal(Object.hasOwn(saved.context, 'chapters'), false);
  assert.equal(await f.db.curriculumPreparationRequest.count({ where: { uid: preparing.identity.personId, workspaceId: preparing.identity.workspaceId } }), 1);
  await page.setViewportSize({ width: 390, height: 900 });
  await screenshot(page, 'preparation-saved-390');
  await step('preparation failure/retry persists one honest server request');

  assert.deepEqual(receipt.pageErrors, []);
  await step('browser journeys complete with zero page errors');
  await context.close();

  const shared = { QA_EMAIL: cbse.email, QA_PASSWORD: password, CHROME_PATH: process.env.CHROME_PATH || '' };
  await runExistingReview('design-quality-review.mjs', {
    ...shared, DESIGN_REVIEW_URL: base, DESIGN_EVIDENCE_DIR: path.join(evidence, 'design'),
  });
  await runExistingReview('navigation-quality-review.mjs', {
    ...shared, NAVIGATION_REVIEW_URL: base, NAVIGATION_EVIDENCE_DIR: path.join(evidence, 'navigation'), NAVIGATION_SKIP_LOCALE: '1',
  });
  await runExistingReview('settings-quality-review.mjs', {
    QA_EMAIL: cisce.email, QA_PASSWORD: password, CHROME_PATH: process.env.CHROME_PATH || '',
    SETTINGS_REVIEW_URL: base, SETTINGS_EVIDENCE_DIR: path.join(evidence, 'settings'),
  });
  receipt.finishedAt = new Date().toISOString(); receipt.passed = true;
} catch (error) {
  receipt.finishedAt = new Date().toISOString(); receipt.passed = false; receipt.failure = String(error).slice(0, 3000);
  receipt.failureStack = String(error?.stack || '').slice(0, 2500);
  if (currentPage) {
    receipt.apiLog = apiLog; receipt.pageState = await pageState(currentPage);
    await currentPage.screenshot({ path: path.join(evidence, 'failure.png'), fullPage: true }).catch(() => {});
  }
  console.error(error);
  process.exitCode = 1;
} finally {
  await writeFile(path.join(evidence, 'receipt.json'), `${JSON.stringify(receipt, null, 2)}\n`);
  if (browser) await browser.close().catch(() => {});
  if (realm) await realm.close();
  console.log(`Evidence: ${evidence}`);
}
