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
  const skip = page.getByRole('button', { name: 'Skip introduction' });
  for (let attempt = 0; attempt < 16; attempt++) {
    if (await skip.isVisible().catch(() => false)) { await skip.click(); await page.waitForTimeout(800); return; }
    await page.waitForTimeout(500);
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
  realm = await startCurriculumRealm({ root, workDir: evidence, config: {
    base, apiPort,
    authHost: process.env.CURRICULUM_AUTH_HOST || curriculumRealmDefaults.authHost,
    firestoreHost: process.env.CURRICULUM_FIRESTORE_HOST || curriculumRealmDefaults.firestoreHost,
    hubPort: Number(process.env.CURRICULUM_HUB_PORT || curriculumRealmDefaults.hubPort),
    projectId: process.env.CURRICULUM_PROJECT_ID || curriculumRealmDefaults.projectId,
    isolatedFrontendBuild: true,
  }, databaseUrl: process.env.DATA_TEST_DATABASE_URL, note: step });
  ({ app, f } = realm);
  const { admin, bundles, importCurriculumBundle } = realm;
  for (const account of accounts) await admin.createUser({ email: account.email, password, emailVerified: true, displayName: account.name });
  await step('realm ready', { schema: f.schema, apiPort, migrations: 35, releases: 4 });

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

  const failedHomeReads = ['**/api/account/learning/sessions?*', '**/api/account/learning/practice?*', '**/api/workspaces/*/continuity/next'];
  for (const pattern of failedHomeReads) await page.route(pattern, route => route.abort('internetdisconnected'));
  await page.goto(`${base}/dashboard/home`, { waitUntil: 'domcontentloaded' });
  await dismissIntroduction(page);
  const failedHero = page.locator('.v-student-hero');
  await failedHero.getByRole('heading', { name: 'Learning state could not be checked.', exact: true }).waitFor();
  assert.equal(await page.getByText('No saved learning yet', { exact: false }).count(), 0);
  assert.deepEqual((await page.locator('.v-student-stat strong').allInnerTexts()).map(value => value.trim()), ['—', '—', '—', '—']);
  for (const pattern of failedHomeReads) await page.unroute(pattern);
  await failedHero.getByRole('button', { name: 'Try again', exact: true }).click();
  await failedHero.getByRole('heading', { name: 'Start learning', exact: true }).waitFor();
  await page.locator('.v-student-stats').getByRole('button', { name: 'Try again', exact: true }).click();
  await page.getByText('No saved learning yet', { exact: false }).waitFor();
  await page.locator('.v-student-stat').filter({ hasText: 'Practice due' }).locator('strong').getByText('0', { exact: true }).waitFor();
  assert.deepEqual((await page.locator('.v-student-stat strong').allInnerTexts()).map(value => value.trim()), ['0', '0', '0', '0']);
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
  await history.getByText('sample:fractions', { exact: true }).waitFor();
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
  await history.getByText('sample:fractions', { exact: true }).waitFor();
  assert.equal(await history.getByText('There are no saved learning sessions for this account yet.', { exact: true }).count(), 0);
  await context.setOffline(false);
  await history.getByRole('button', { name: 'Refresh sessions', exact: true }).click();
  await history.getByText('Could not refresh. The sessions below are from the last successful check.', { exact: true }).waitFor({ state: 'detached' });
  await step('offline history keeps last-confirmed rows visible instead of loading or empty states');

  let delayed = true;
  await page.route('**/api/account/learning/curriculum?**', async route => { if (delayed) { delayed = false; await delay(600); } await route.continue(); });
  await page.route('**/api/account/learning/curriculum/progress?*', route => route.abort('internetdisconnected'));
  const firstLoad = page.goto(`${base}/dashboard/learn`, { waitUntil: 'domcontentloaded' });
  await page.getByText('Checking your curriculum…', { exact: true }).waitFor();
  await firstLoad; await page.locator('.personal-curriculum').waitFor({ timeout: 45_000 });
  await step('loading state precedes server-owned curriculum content');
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
  assert.match(await pc.innerText(), /Curriculum release 2026-27 · English/);
  assert.match(await pc.innerText(), /1 book · 12 chapters/); assert.doesNotMatch(await pc.innerText(), /1 books/);
  const scienceSubject = new URL(await pc.locator('.pc-subjects a').filter({ hasText: /^Science/ }).getAttribute('href'), base).searchParams.get('node');
  assert.equal(await pc.locator('.pc-continue').count(), 0, 'no place is offered before one is saved');
  await step('CBSE personalized subjects and interest priority');

  await context.setOffline(true);
  await keyboardActivate(pc.locator('.pc-subjects a').filter({ hasText: /^Science/ }));
  await page.getByText('Reconnect to check your curriculum.', { exact: true }).waitFor();
  await context.setOffline(false);
  await pc.getByRole('heading', { name: 'Science', exact: true }).waitFor({ timeout: 45_000 });
  await step('offline navigation pauses and reconnects without stale content');

  await keyboardActivate(pc.locator('.pc-rows a').filter({ hasText: 'Science-Textbook' }));
  await pc.getByRole('heading', { name: 'Science-Textbook for class IX-NCERT Publication', exact: true }).waitFor();
  assert.doesNotMatch(await pc.innerText(), /Curriculum updated to release/);
  await keyboardActivate(pc.locator('.pc-rows a').filter({ hasText: /^Cell/ }));
  await pc.getByRole('heading', { name: 'Cell', exact: true }).waitFor();
  assert.match(await pc.innerText(), /Derived outline reference: 1\.1/);
  assert.match(await pc.innerText(), /Discovery of Cell[\s\S]{0,80}0 concepts/); assert.doesNotMatch(await pc.innerText(), /0 topics/);
  await keyboardActivate(pc.locator('.pc-rows a').filter({ hasText: /^Discovery of Cell/ }));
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
  assert.equal(initialPlace.body.revision, 0);
  await context.route(url => url.origin !== base, route => route.request().isNavigationRequest() ? route.abort() : route.continue());
  // The link names what it opens; it never promises a textbook for a syllabus.
  const official = pc.getByRole('link', { name: /Read in the official syllabus/ });
  assert.equal((await pc.locator('.pc-start h3').innerText()).trim(), 'Start with the official syllabus');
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
  assert.equal(place.body.revision, 1);
  assert.deepEqual(place.body.progress.trail.map(item => item.title), ['Science', 'Science-Textbook for class IX-NCERT Publication', 'Cell']);
  const saveRoute = '/api/account/learning/curriculum/progress';
  const chapterCommand = { version: 1, workspaceId: cbseIdentity.workspaceId, nodeId: chapterId,
    commandId: randomUUID(), expectedRevision: place.body.revision };
  const again = await command(page, saveRoute, cbseIdentity, chapterCommand);
  assert.equal(again.status, 201); assert.equal(again.body.progress.startedAt, place.body.progress.startedAt);
  assert.equal(again.body.revision, place.body.revision);
  for (const node of [scienceSubject, 'cisce-class9-2027-en-r2:subject:mathematics']) {
    const refused = await command(page, saveRoute, cbseIdentity, { ...chapterCommand, nodeId: node, commandId: randomUUID() });
    assert.equal(refused.status, node === scienceSubject ? 400 : 404);
  }
  assert.equal((await api(page, progressRoute, cbseIdentity)).body.progress.nodeId, chapterId);
  await step('beginning a chapter opens the official source and saves one server-owned place');

  await openLearn(page);
  const continueCard = pc.locator('.pc-continue');
  await continueCard.waitFor();
  assert.match(await continueCard.innerText(), /Continue where you left off[\s\S]*Cell[\s\S]*Science › Science-Textbook for class IX-NCERT Publication › Cell/);
  assert.ok((await continueCard.getByRole('link', { name: 'Cell', exact: true }).getAttribute('href')).includes(encodeURIComponent(chapterId)));
  await page.goto(`${base}/dashboard/home`, { waitUntil: 'domcontentloaded' });
  // The first Home visit shows the product introduction once the account has
  // loaded; dismiss it as a user would before reading the page underneath.
  await dismissIntroduction(page);
  const hero = page.locator('.v-student-hero');
  await hero.getByRole('heading', { name: 'Cell', exact: true }).waitFor();
  assert.match(await hero.innerText(), /Continue where you left off/);
  const resume = hero.getByRole('link', { name: /^Continue/ });
  assert.ok((await resume.getAttribute('href')).includes(encodeURIComponent(chapterId)));
  await resume.click();
  await pc.getByRole('heading', { name: 'Cell', exact: true }).waitFor();
  await step('the saved place returns on Learn and Home and resumes the chapter');

  await keyboardActivate(pc.locator('.pc-rows a').filter({ hasText: /^Discovery of Cell/ }));
  await pc.getByRole('heading', { name: 'Discovery of Cell', exact: true }).waitFor();
  await official.focus();
  { const [popup] = await Promise.all([context.waitForEvent('page'), official.press('Enter')]); await popup.close(); }
  await pc.getByText(/Your place is saved to your account\./).waitFor();
  assert.notEqual(nodeId(), chapterId);
  const latestPlace = await api(page, progressRoute, cbseIdentity);
  assert.equal(latestPlace.body.progress.nodeId, nodeId());
  assert.equal(latestPlace.body.revision, 2);
  const stale = await command(page, saveRoute, cbseIdentity, { ...chapterCommand, commandId: randomUUID() });
  assert.equal(stale.status, 409);
  assert.equal(stale.body.currentRevision, latestPlace.body.revision);
  const replayed = await command(page, saveRoute, cbseIdentity, chapterCommand);
  assert.equal(replayed.status, 201);
  assert.equal(replayed.body.replayed, true);
  assert.equal(replayed.body.revision, place.body.revision);
  assert.equal((await api(page, progressRoute, cbseIdentity)).body.progress.nodeId, nodeId());
  await step('a stale save and an earlier replay preserve the newer topic');

  let saveRejected = false;
  await page.route('**/api/account/learning/curriculum/progress', async route => {
    saveRejected = true;
    await route.fulfill({ status: 503, json: {
      code: 'curriculum_place_unconfirmed', message: 'Your saved place could not be confirmed.',
    } });
  }, { times: 1 });
  const refreshedPlace = page.waitForResponse(response =>
    saveRejected && response.status() === 200 && new URL(response.url()).pathname === saveRoute &&
    response.request().method() === 'GET');
  { const [popup] = await Promise.all([context.waitForEvent('page'), official.press('Enter')]); await popup.close(); }
  await refreshedPlace;
  await pc.getByText(/Your place is saved to your account\./).waitFor();
  assert.equal(await pc.getByRole('button', { name: 'Replace saved place' }).count(), 0);
  await step('a successful place refresh supersedes an earlier repair error');

  const latestSession = await command(page, '/api/account/learning/sessions', cbseIdentity, {
    version: 1, commandId: randomUUID(), workspaceId: cbseIdentity.workspaceId, conceptId: 'different:newer',
    sourceVersion: 'sample-v1', criteriaVersion: 'sample-v1', provider: 'authored-sample', sourceId: 'sample:cube', maxFailedChecks: 3,
  });
  assert.equal(latestSession.status, 201);
  const askNodeId = nodeId();
  const failedGuideReads = ['**/api/account/learning/sessions?*', '**/api/account/learning/curriculum/progress?*'];
  for (const pattern of failedGuideReads) await page.route(pattern, route => route.abort('internetdisconnected'));
  await page.goto(`${base}/dashboard/ask`, { waitUntil: 'domcontentloaded' });
  const failedContext = page.locator('.guide-context-card');
  await failedContext.getByRole('heading', { name: 'Learning state could not be checked.', exact: true }).waitFor();
  assert.equal(await page.getByText('Your lesson context appears here after you start learning.', { exact: true }).count(), 0);
  for (const pattern of failedGuideReads) await page.unroute(pattern);
  await failedContext.getByRole('button', { name: 'Try again', exact: true }).click();
  await failedContext.getByRole('heading', { name: 'Discovery of Cell', exact: true }).waitFor();
  await step('Guide failed context reads stay honest and restore the real lesson on retry');
  const guideContext = page.locator('.guide-context-card');
  await guideContext.getByRole('heading', { name: 'Discovery of Cell', exact: true }).waitFor({ timeout: 45_000 });
  assert.match(await guideContext.innerText(), /Science › Science-Textbook for class IX-NCERT Publication › Cell › Discovery of Cell/);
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
  await guideContext.getByRole('heading', { name: 'Sample', exact: true }).waitFor();
  assert.equal(await guideContext.getByRole('heading', { name: 'Discovery of Cell', exact: true }).count(), 0);
  assert.equal(await guideContext.getByRole('heading', { name: 'Different', exact: true }).count(), 0);
  const requestedLesson = guideContext.getByRole('link', { name: 'Open lesson', exact: true });
  assert.ok((await requestedLesson.getAttribute('href')).includes(encodeURIComponent(startedSession.body.sessionId)));
  await requestedLesson.click();
  await page.locator('#resume-session-title').waitFor();
  assert.equal(await page.locator('#resume-session-title').innerText(), 'Sample');
  await step('Guide resolves the exact older requested session instead of substituting the saved place or newer session');

  await page.goto(`${base}/dashboard/practice`, { waitUntil: 'domcontentloaded' });
  const practicePanel = page.locator('.v-practice-panel');
  await practicePanel.getByRole('heading', { name: 'No practice due', exact: true }).waitFor({ timeout: 45_000 });
  assert.match(await practicePanel.innerText(), /Finish a lesson check to unlock practice\./);
  assert.equal(await page.getByRole('button', { name: 'Practice fractions', exact: true }).count(), 0);
  for (const [scheme, width] of [['light', 390], ['dark', 390], ['light', 1440]]) {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    await page.setViewportSize({ width, height: width === 1440 ? 1000 : 900 });
    await geometry(page, `practice-empty-${scheme}-${width}`);
    await screenshot(page, `practice-empty-${scheme}-${width}`);
  }
  await practicePanel.getByRole('link', { name: 'Start learning', exact: true }).click();
  await pc.waitFor({ timeout: 45_000 });
  await step('Practice presents an honest empty state and Start learning returns to the curriculum');

  await context.setOffline(true);
  await page.locator('#dashboard-navigation a[href="/dashboard/practice"]').click();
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
  assert.equal((await api(page, progressRoute, cbseIdentity)).body.progress, null, 'a retired node leaves no saved place');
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
  assert.match(await pc.innerText(), /Curriculum release 2027 examination · English/);
  // CISCE Class 9: Mathematics (51) is the single book; Pure Arithmetic is its first chapter.
  await keyboardActivate(pc.locator('.pc-subjects a').filter({ hasText: /^Mathematics/ }));
  await pc.getByRole('heading', { name: 'Mathematics', exact: true }).waitFor();
  await keyboardActivate(pc.locator('.pc-rows a').filter({ hasText: 'Mathematics (51)' }));
  await pc.getByRole('heading', { name: 'Mathematics (51) · Class IX · ICSE Year 2027', exact: true }).waitFor();
  await keyboardActivate(pc.locator('.pc-rows a').filter({ hasText: /^Pure Arithmetic/ }));
  await pc.getByRole('heading', { name: 'Pure Arithmetic', exact: true }).waitFor();
  await keyboardActivate(pc.locator('.pc-rows a').filter({ hasText: /^Rational and Irrational Numbers/ }));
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
