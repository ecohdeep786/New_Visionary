import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { chromium } from 'playwright-core';
import { startCurriculumRealm } from './curriculum-realm.mjs';
import { liveIdentity, loginViaUi } from './qa-session.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const databaseUrl = process.env.DATA_TEST_DATABASE_URL;
assert.ok(databaseUrl, 'Use a disposable PostgreSQL test database.');
const workDir = await mkdtemp(join(tmpdir(), 'visionary-signed-in-perf-'));
const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
const samples = Number(process.env.VISIONARY_PERF_SAMPLES ?? 3);
assert.ok(Number.isInteger(samples) && samples >= 1 && samples <= 5, 'Use one to five cold loads per role.');
const listeners = await Promise.all(Array.from({ length: 5 }, async () => {
  const listener = createServer();
  await new Promise((resolve, reject) => listener.once('error', reject).listen(0, '127.0.0.1', resolve));
  return listener;
}));
const [webPort, apiPort, authPort, firestorePort, hubPort] = listeners.map(listener => listener.address().port);
await Promise.all(listeners.map(listener => new Promise(resolve => listener.close(resolve))));
const base = 'http://127.0.0.1:' + webPort;
const origin = 'http://127.0.0.1:' + apiPort;
const home = '/dashboard/home';
const password = 'Synthetic-' + randomBytes(16).toString('hex');
const projectTitle = 'Summarize the experiment';
const profiles = {
  student: { education_stage: 'school', board: 'CBSE', grade_level: 'Class 9', medium: 'English' },
  teacher: { teacher_category: 'school', board: 'CBSE', medium: 'English', teacher_role: 'subject_teacher' },
  parent: { parent_relation: 'guardian', child_stage: 'school', board: 'CBSE', grade_level: 'Class 9', medium: 'English' },
  professional: { career_goal: 'Prepare a portfolio', medium: 'English' },
  organization: { org_type: 'school', org_name: 'Performance test school', org_board: 'CBSE', org_medium: ['English'] },
};
const phone = { viewport: { width: 412, height: 823 }, deviceScaleFactor: 1.75, isMobile: true, hasTouch: true };
const throttle = { offline: false, latency: 150, downloadThroughput: 1_600_000 / 8, uploadThroughput: 675_000 / 8 };
const budgets = { lcpMs: 2500, labInteractionMs: 200, cls: 0.1, routeGzipBytes: 250_000,
  activityReadP95Ms: 400, checkpointP95Ms: 600, homeNextP95Ms: 500 };
const report = {
  commit, environment: 'Loopback production HTTP and compiled SSR, disposable PostgreSQL and Firebase emulators',
  phone, throttle, cpuSlowdown: 4, samplesPerRole: samples, budgets, roles: {}, api: {}, misses: [],
};
let realm, browser;

async function json(actor, path, { data, expected = 200, url = origin } = {}) {
  const headers = { Accept: 'application/json', 'X-Visionary-Account': actor.uid };
  const response = data === undefined ? await actor.page.request.get(url + path, { headers })
    : await actor.page.request.post(url + path, { headers: { ...headers, Origin: base, 'X-CSRF-Token': actor.csrf }, data });
  const body = await response.json();
  assert.equal(response.status(), expected, path + ' ' + (body.message ?? ''));
  assert.match(response.headers()['cache-control'], /no-store/);
  return body;
}

async function account(role) {
  const uid = randomUUID();
  const email = uid + '@example.test';
  await realm.admin.createUser({ uid, email, password, emailVerified: true });
  const context = await browser.newContext();
  const page = await context.newPage();
  await loginViaUi(page, base, { email, password });
  const csrf = (await (await page.request.get(base + '/api/auth/csrf')).json()).token;
  assert.ok(csrf);
  const actor = { uid, role, context, page, csrf };
  const create = (path, data) => json(actor, path, { data, url: base, expected: 201 });
  await create('/api/auth/onboarding', { identity: role, full_name: 'Performance ' + role, age_band: 'adult',
    preferred_language: 'en', ...profiles[role] });
  await create('/api/auth/onboarding/introduction', {});
  await create('/api/account/workspace/provision', { commandId: randomUUID(), payload: { source: 'manual' } });
  await page.goto(base + home, { waitUntil: 'domcontentloaded' });
  await page.locator('.workspace-shell').waitFor();
  const identity = await liveIdentity(page);
  assert.equal(identity?.role, role);
  assert.ok(identity.workspaceId);
  return { ...actor, workspaceId: identity.workspaceId };
}

function observeVitals() {
  let lcp = null;
  let cls = 0, sessionShift = 0, sessionStart = -Infinity, previousShift = -Infinity;
  const interactions = new Map();
  const observe = (type, callback, options) => {
    if (!PerformanceObserver.supportedEntryTypes.includes(type)) return;
    new PerformanceObserver(list => list.getEntries().forEach(callback)).observe({ type, buffered: true, ...options });
  };
  observe('largest-contentful-paint', entry => {
    lcp = { time: entry.startTime, element: entry.element?.tagName ?? null };
  });
  observe('layout-shift', entry => {
    if (entry.hadRecentInput) return;
    if (entry.startTime - sessionStart >= 5000 || entry.startTime - previousShift >= 1000) {
      sessionStart = entry.startTime;
      sessionShift = 0;
    }
    sessionShift += entry.value;
    previousShift = entry.startTime;
    cls = Math.max(cls, sessionShift);
  });
  const interaction = entry => {
    const key = entry.interactionId || entry.startTime;
    if (entry.duration <= (interactions.get(key)?.duration ?? -1)) return;
    interactions.set(key, {
      type: entry.name, duration: entry.duration, inputDelayMs: Math.round(entry.processingStart - entry.startTime),
      processingMs: Math.round(entry.processingEnd - entry.processingStart),
      presentationMs: Math.max(0, Math.round(entry.startTime + entry.duration - entry.processingEnd)),
    });
  };
  observe('event', entry => { if (entry.interactionId) interaction(entry); }, { durationThreshold: 16 });
  observe('first-input', interaction);
  window.visionaryLabVitals = () => {
    const slowestInteraction = [...interactions.values()].sort((left, right) => right.duration - left.duration)[0] ?? null;
    return {
      lcpMs: lcp ? Math.round(lcp.time) : null, lcpElement: lcp?.element ?? null,
      cls: Number(cls.toFixed(4)), labInteractionMs: slowestInteraction?.duration ?? null,
      interactionSamples: interactions.size, slowestInteraction,
    };
  };
}

async function phoneVisit(actor) {
  const context = await browser.newContext({ ...phone, storageState: actor.storageState });
  try {
    await context.addInitScript(observeVitals);
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const devtools = await context.newCDPSession(page);
    await devtools.send('Network.enable');
    await devtools.send('Network.setCacheDisabled', { cacheDisabled: true });
    await devtools.send('Network.emulateNetworkConditions', throttle);
    await devtools.send('Emulation.setCPUThrottlingRate', { rate: report.cpuSlowdown });
    const response = await page.goto(origin + home, { waitUntil: 'networkidle', timeout: 45_000 });
    assert.equal(response.status(), 200);
    assert.equal(response.headers()['x-visionary-revision'], commit);
    assert.match(response.headers()['cache-control'], /private, no-store/);
    const rawHtml = await response.text();
    const html = rawHtml.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
    assert.match(html, new RegExp('data-role="' + actor.role + '"'));
    if (actor.role === 'student') assert.match(html, new RegExp(projectTitle));
    assert.doesNotMatch(rawHtml, /GoogleSansFlex-Regular\.woff2|\/landing-preload\.js/);
    assert.ok(rawHtml.indexOf('rel="stylesheet"') > 0);
    assert.ok(rawHtml.indexOf('rel="stylesheet"') < rawHtml.indexOf('type="module"'));
    await page.locator('.workspace-shell[data-role="' + actor.role + '"]').waitFor();
    await page.locator('#visionary-server-state').waitFor({ state: 'detached' });
    const network = await page.evaluate(() => {
      const resources = performance.getEntriesByType('resource');
      const assets = resources.filter(entry => /\.(js|css)$/.test(new URL(entry.name).pathname));
      const totals = { jsWireBytes: 0, cssWireBytes: 0, jsDecodedBytes: 0, cssDecodedBytes: 0 };
      for (const entry of assets) {
        const type = new URL(entry.name).pathname.endsWith('.css') ? 'css' : 'js';
        totals[type + 'WireBytes'] += entry.encodedBodySize;
        totals[type + 'DecodedBytes'] += entry.decodedBodySize;
      }
      const fonts = resources.filter(entry => new URL(entry.name).pathname.endsWith('.woff2'));
      return { ...totals, fontWireBytes: fonts.reduce((total, font) => total + font.encodedBodySize, 0),
        latinProductFont: fonts.some(font => new URL(font.name).pathname.includes('GoogleSans-Latin-')),
        fullProductFont: fonts.some(font => /\/fonts\/GoogleSans-(Regular|Medium|Bold)\.woff2$/.test(new URL(font.name).pathname)),
        fcpMs: Math.round(performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? 0),
        ttfbMs: Math.round(performance.getEntriesByType('navigation')[0].responseStart) };
    });
    const navigation = page.locator('button[aria-controls="mobile-workspace-navigation"]');
    await navigation.tap();
    const dialog = page.locator('#mobile-workspace-navigation');
    await dialog.waitFor();
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    await page.waitForFunction(() => document.activeElement?.matches('button[aria-controls="mobile-workspace-navigation"]'));
    await navigation.tap();
    await dialog.waitFor();
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    await page.waitForFunction(() => document.activeElement?.matches('button[aria-controls="mobile-workspace-navigation"]'));
    // Event Timing entries are delivered after paint.
    const vitals = await page.evaluate(async () => {
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return window.visionaryLabVitals();
    });
    assert.ok(vitals.lcpMs > 0, 'Expected a real LCP candidate.');
    assert.ok(vitals.interactionSamples > 0, 'Expected a real user interaction.');
    assert.deepEqual(errors, [], 'The server-rendered Home hydrated without a browser error.');
    assert.ok(network.latinProductFont, 'The product should use the Latin subset for this English fixture.');
    assert.ok(!network.fullProductFont, 'English Home should avoid the full font download.');
    if (actor.role === 'student' && !report.phoneNavigationVerified) {
      await navigation.tap();
      await dialog.waitFor();
      assert.ok(await dialog.evaluate(element => element.matches(':modal')));
      await page.keyboard.press('Tab');
      assert.ok(await dialog.evaluate(element => element.contains(document.activeElement)));
      await page.touchscreen.tap(phone.viewport.width - 4, phone.viewport.height / 2);
      await dialog.waitFor({ state: 'hidden' });
      await page.waitForFunction(() => document.activeElement?.matches('button[aria-controls="mobile-workspace-navigation"]'));
      await navigation.tap();
      await dialog.waitFor();
      await Promise.all([
        page.waitForURL(origin + '/dashboard/learn'),
        dialog.getByRole('link', { name: 'Learn', exact: true }).tap(),
      ]);
      await dialog.waitFor({ state: 'hidden' });
      await page.waitForFunction(() => document.activeElement?.id === 'main');
      report.phoneNavigationVerified = true;
    }
    if (actor.role === 'student' && !report.fullFontFallbackVerified) {
      const fallback = page.waitForResponse(response => new URL(response.url()).pathname === '/fonts/GoogleSans-Regular.woff2');
      const loaded = await page.evaluate(async () => (await document.fonts.load('400 16px "Google Sans"', 'गणित')).length);
      assert.equal((await fallback).status(), 200);
      assert.ok(loaded, 'The original font should still render non-Latin text.');
      report.fullFontFallbackVerified = true;
    }
    return { ...vitals, ...network };
  } finally {
    await context.close();
  }
}

async function verifyLessonSaveLayout(student) {
  const measured = [];
  for (const width of [320, 390]) {
    const context = await browser.newContext({ ...phone, viewport: { width, height: 844 }, storageState: student.storageState });
    try {
      const page = await context.newPage();
      const actor = { ...student, page };
      const sessions = '/api/account/learning/sessions';
      const lesson = await json(actor, sessions, { expected: 201, data: {
        version: 1, workspaceId: actor.workspaceId, commandId: randomUUID(),
        sourceVersion: 'qa-published-v1', criteriaVersion: 'qa-rubric-v1',
        conceptId: 'parts-of-a-whole', provider: 'Curriculum provider', sourceId: 'curriculum:fractions',
      } });
      const lessonPath = sessions + '/' + lesson.sessionId + '/resume?workspaceId=' + actor.workspaceId;
      await page.goto(base + '/dashboard/learn?' + new URLSearchParams({ session: lesson.sessionId }), { waitUntil: 'networkidle' });
      const actions = page.locator('[data-lesson-anchor="lesson-actions"]');
      const status = actions.getByRole('status');
      const save = actions.getByRole('button', { name: 'Save my place', exact: true });
      await save.scrollIntoViewIfNeeded();
      await page.evaluate(() => document.fonts.ready);
      const geometry = () => actions.evaluate(element => {
        const row = element.getBoundingClientRect(), button = element.querySelector('button').getBoundingClientRect();
        return { height: Math.round(row.height), buttonTop: Math.round(button.top - row.top),
          buttonWidth: Math.round(button.width), buttonHeight: Math.round(button.height) };
      });
      const pending = Promise.withResolvers();
      await page.route('**/resume/checkpoints', async route => {
        await pending.promise;
        await route.continue();
      }, { times: 1 });
      const before = await geometry();
      try {
        await save.tap();
        await status.getByText('Saving…', { exact: true }).waitFor();
        assert.deepEqual(await geometry(), before, 'The save must keep its layout while the request is pending.');
      } finally {
        pending.resolve();
      }
      await status.getByText('Saved to your account', { exact: true }).waitFor();
      assert.deepEqual(await geometry(), before, 'Confirmation must keep the same layout.');
      await page.route('**/resume/checkpoints', route => route.abort(), { times: 1 });
      await save.tap();
      const retry = actions.getByRole('button', { name: 'Retry saving position', exact: true });
      await retry.waitFor();
      assert.deepEqual(await geometry(), before, 'The retry and its recovery notice must keep the same layout.');
      await retry.tap();
      await status.getByText('Saved to your account', { exact: true }).waitFor();
      assert.deepEqual(await geometry(), before);
      const result = await json(actor, lessonPath);
      assert.ok(result.resume?.revision > 0);
      measured.push({ width, ...before, stableDuringSaveAndRetry: true, readBackRevision: result.resume.revision });
    } finally {
      await context.close();
    }
  }
  return measured;
}

const workspace = actor => '/api/workspaces/' + actor.workspaceId;
const nextPath = actor => workspace(actor) + '/continuity/next';
function percentile(values, quantile) {
  return [...values].sort((a, b) => a - b)[Math.ceil(values.length * quantile) - 1];
}

async function measureApi(label, budget, run, count = 24) {
  const timings = [];
  for (let index = 0; index < count; index++) {
    const start = performance.now();
    await run(index);
    timings.push(Math.round(performance.now() - start));
  }
  const p95Ms = percentile(timings, 0.95);
  const result = { p95Ms, medianMs: percentile(timings, 0.5), maximumMs: Math.max(...timings), samples: count, budget };
  if (p95Ms > budget) report.misses.push(label);
  return result;
}

try {
  Object.assign(process.env, { DATA_CONTINUITY_ENABLED: 'true', DATA_CLASSROOM_ENABLED: 'true' });
  realm = await startCurriculumRealm({ root, workDir, databaseUrl, config: { base, apiPort,
    authHost: '127.0.0.1:' + authPort, firestoreHost: '127.0.0.1:' + firestorePort, hubPort,
    isolatedFrontendBuild: true, productionDocumentsCommit: commit, syntheticProjects: true } });
  browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--no-proxy-server'] });
  report.browserVersion = browser.version();
  const actors = await Promise.all(Object.keys(profiles).map(account));
  console.log('Provisioned and signed in with all five synthetic roles.');
  const student = actors[0];
  const projects = workspace(student) + '/projects';
  const { projectId: objectId } = await json(student, projects, { data: { commandId: randomUUID(), title: projectTitle }, expected: 201 });
  assert.ok(objectId);
  await json(student, projects + '/' + objectId + '/revisions', { expected: 201,
    data: { commandId: randomUUID(), baseRevision: 0, draft: { title: projectTitle, body: 'Keep one worked example.',
      status: 'in-progress', milestones: [false, false, false] } } });
  const activities = workspace(student) + '/activities';
  const envelope = (expectedRevision, payload) =>
    ({ version: 1, commandId: randomUUID(), expectedRevision, workspaceId: student.workspaceId, objectId, payload });
  const opened = await json(student, activities, { data: envelope(0, { kind: 'BUILD', objectType: 'project' }) });
  const activityPath = activities + '/' + opened.activity.id;
  let revision = opened.revision, latestPosition;
  async function checkpoint(index) {
    latestPosition = { anchor: 'version-history', scrollY: index };
    const saved = await json(student, activityPath + '/checkpoints',
      { data: envelope(revision, { stepKey: 'history', position: latestPosition }) });
    assert.equal(saved.revision, revision + 1);
    revision = saved.revision;
  }
  await checkpoint(0);
  assert.equal((await json(student, nextPath(student))).next?.kind, 'BUILD');
  report.api.activityRead = await measureApi('activity read', budgets.activityReadP95Ms, async () => {
    const activity = await json(student, activityPath);
    assert.equal(activity.revision, revision);
    assert.deepEqual(activity.checkpoint.position, latestPosition);
  });
  report.api.checkpoint = await measureApi('checkpoint', budgets.checkpointP95Ms, index => checkpoint(index + 1));
  assert.equal((await json(student, activityPath)).revision, revision);
  report.api.homeNext = {};
  for (const actor of actors) report.api.homeNext[actor.role] = await measureApi('Home next ' + actor.role, budgets.homeNextP95Ms,
    async () => {
      const homeNext = await json(actor, nextPath(actor));
      assert.ok(Object.hasOwn(homeNext, 'next'));
      if (actor === student) assert.equal(homeNext.next?.kind, 'BUILD');
    });

  console.log('Measured authenticated activity reads, checkpoint commits, and Home next actions.');
  const assets = join(workDir, 'frontend-dist', 'assets');
  report.largestJsGzip = { bytes: 0, file: null };
  for (const file of (await readdir(assets)).filter(name => name.endsWith('.js'))) {
    const bytes = gzipSync(await readFile(join(assets, file))).length;
    if (bytes > report.largestJsGzip.bytes) report.largestJsGzip = { bytes, file };
    if (bytes > budgets.routeGzipBytes) report.misses.push('JavaScript budget ' + file);
  }
  for (const actor of actors) {
    actor.storageState = await actor.context.storageState();
    await actor.context.close();
    report.roles[actor.role] = { coldLoads: [] };
  }
  for (let sample = 0; sample < samples; sample++) {
    for (const actor of actors) {
      const result = await phoneVisit(actor);
      report.roles[actor.role].coldLoads.push(result);
      console.log(actor.role, 'cold visit', sample + 1, JSON.stringify(result));
    }
  }
  for (const [role, result] of Object.entries(report.roles)) {
    for (const metric of ['lcpMs', 'cls', 'labInteractionMs']) {
      result[metric] = percentile(result.coldLoads.map(load => load[metric]), 0.5);
      if (result[metric] > budgets[metric]) report.misses.push(role + ' ' + metric);
    }
  }
  report.lessonSaveLayout = await verifyLessonSaveLayout(student);
  report.measured = true;
  if (process.env.VISIONARY_ENFORCE_PERF === '1') assert.deepEqual(report.misses, [], 'Signed-in performance exceeded the lab budget.');
} catch (error) {
  report.error = error.message;
  throw error;
} finally {
  try {
    await browser?.close();
    await realm?.close();
  } finally {
    const output = process.env.VISIONARY_PERF_REPORT || join(workDir, 'performance.json');
    await writeFile(output, JSON.stringify(report, null, 2) + '\n');
    console.log('Performance evidence:', output);
  }
}
