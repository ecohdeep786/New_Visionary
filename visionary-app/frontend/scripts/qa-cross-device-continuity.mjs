import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { liveIdentity, loginViaUi } from './qa-session.mjs';
import { startCurriculumRealm } from './curriculum-realm.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const databaseUrl = process.env.DATA_TEST_DATABASE_URL;
assert.ok(databaseUrl, 'Set DATA_TEST_DATABASE_URL to the disposable local PostgreSQL realm.');
const evidence = await mkdtemp(join(tmpdir(), 'visionary-continuity-browser-'));
const receipt = {
  commit: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(),
  environment: 'local PostgreSQL with Firebase Auth and Firestore emulators',
  browserProfiles: [{ width: 1440, height: 900 }, { width: 390, height: 844 }],
  steps: [],
};
const password = 'QA-' + randomBytes(16).toString('hex');
const email = 'continuity-' + randomUUID() + '@example.test';
const objectId = 'prj_' + randomUUID();
let realm, browser;
process.env.DATA_CONTINUITY_ENABLED = 'true';

function record(step, result) {
  receipt.steps.push({ step, ...result });
  console.log(step, JSON.stringify(result));
}

async function runEntryAudits() {
  const pendingEmail = 'continuity-onboarding-' + randomUUID() + '@example.test';
  await realm.admin.createUser({ email: pendingEmail, password, emailVerified: true });
  const auditEnv = {
    ...process.env, QA_EMAIL: email, QA_PASSWORD: password, QA_ONBOARDING_EMAIL: pendingEmail,
    NAVIGATION_REVIEW_URL: realm.base, NAVIGATION_EVIDENCE_DIR: join(evidence, 'navigation'),
    FONT_REVIEW_URL: realm.base, FONT_EVIDENCE_DIR: join(evidence, 'fonts'),
    DESIGN_REVIEW_URL: realm.base, DESIGN_EVIDENCE_DIR: join(evidence, 'design'),
  };
  const audits = { navigation: 'navigation-quality-review.mjs', fonts: 'font-surface-review.mjs',
    design: 'design-quality-review.mjs' };
  const reports = await Promise.all(Object.entries(audits).map(([name, script]) => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [join(root, 'frontend', 'scripts', script)], {
      cwd: join(root, 'frontend'), env: auditEnv, stdio: 'inherit', windowsHide: true,
    });
    child.once('error', reject);
    child.once('close', status => resolve({ name, status }));
  })));
  for (const report of reports) record('Frontend QA ' + report.name, { exitCode: report.status });
  if (reports.some(report => report.status !== 0)) process.exitCode = 1;
}

async function api(page, route, uid, body, { token = true } = {}) {
  return page.evaluate(async ({ route, uid, body, token }) => {
    const headers = { Accept: 'application/json', 'X-Visionary-Account': uid };
    if (body) {
      headers['Content-Type'] = 'application/json';
      if (token) {
        const csrf = await fetch('/api/auth/csrf', { cache: 'no-store', credentials: 'same-origin' });
        headers['X-CSRF-Token'] = (await csrf.json()).token;
      }
    }
    const response = await fetch(route, { method: body ? 'POST' : 'GET', headers, cache: 'no-store',
      credentials: 'same-origin', ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: response.status, cache: response.headers.get('cache-control'),
      requestId: response.headers.get('x-request-id'), body: await response.json() };
  }, { route, uid, body, token });
}

async function identityReady(page) {
  for (let attempt = 0; attempt < 40; attempt++) {
    const identity = await liveIdentity(page);
    if (identity?.personId && identity.workspaceId) return identity;
    await page.waitForTimeout(250);
  }
  const status = await page.evaluate(async () => {
    const response = await fetch('/api/auth/me?passive=1', { credentials: 'same-origin' });
    return { authStatus: response.status, route: location.pathname };
  });
  throw Error('The server account workspace did not become ready: ' + JSON.stringify(status));
}

async function onboard(page) {
  assert.equal(new URL(page.url()).searchParams.get('setupRole'), 'student');
  const learner = page.getByRole('button', { name: /I am a Learner/ });
  assert.equal(await learner.getAttribute('aria-pressed'), 'true', 'The public persona is selected without bypassing consent.');
  await page.screenshot({ path: join(evidence, 'student-role-confirmation.png') });
  const next = page.getByRole('button', { name: 'Continue', exact: true }).last();
  await next.click();
  await page.getByLabel('What should we call you?').fill('Continuity learner');
  await page.getByLabel('Your age range').selectOption('adult');
  await next.click();
  await page.getByRole('button', { name: /^School\b/ }).click();
  await page.getByLabel('Preferred learning language').selectOption('English');
  await next.click();
  await page.getByLabel('School board').selectOption('CBSE');
  await page.getByLabel('Class', { exact: true }).selectOption('Class 9');
  await next.click();
  await page.getByRole('button', { name: 'Start using Visionary' }).click();
  await page.waitForURL(/\/dashboard\/home/, { timeout: 45_000 });
  await page.locator('.workspace-shell').waitFor();
}

try {
  realm = await startCurriculumRealm({ root, workDir: evidence, databaseUrl, note: record,
    config: { base: 'http://127.0.0.1:4216', apiPort: 3016, authHost: '127.0.0.1:59146',
      firestoreHost: '127.0.0.1:58146', hubPort: 44146, isolatedFrontendBuild: true } });
  await realm.admin.createUser({ email, password, emailVerified: true, displayName: 'Continuity learner' });
  browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--no-proxy-server'] });
  const a = await browser.newContext({ viewport: receipt.browserProfiles[0], reducedMotion: 'reduce' });
  const b = await browser.newContext({ viewport: receipt.browserProfiles[1], reducedMotion: 'reduce' });
  const first = await a.newPage(), second = await b.newPage();
  for (const page of [first, second]) page.setDefaultTimeout(40_000);

  await first.goto(realm.base + '/student');
  const register = first.getByRole('link', { name: 'Create a free account' }).first();
  assert.equal(await register.getAttribute('href'), '/register?setupRole=student');
  await register.click();
  await first.getByRole('main').getByRole('link', { name: 'Sign in', exact: true }).click();
  await first.waitForURL(/\/login\?setupRole=student$/);
  await first.getByRole('button', { name: 'Continue with Email' }).first().click();
  await first.locator('input[type="email"]').first().fill(email);
  await first.getByRole('button', { name: /continue|next/i }).last().click();
  await first.locator('input[type="password"]').first().fill(password);
  await first.getByRole('button', { name: /sign in/i }).last().click();
  await first.waitForURL(/\/onboarding/);
  await onboard(first);
  const identity = await identityReady(first);
  const { personId: uid, workspaceId } = identity;
  const introduction = first.getByRole('button', { name: 'Skip introduction' });
  await introduction.waitFor();
  await first.screenshot({ path: join(evidence, 'student-home.png') });
  await introduction.click();
  await introduction.waitFor({ state: 'hidden' });
  assert.equal((await api(first, '/api/auth/me?passive=1', uid)).body.getting_started_complete, true);
  record('Student page → sign in → suggested role → account Home', { status: 'passed',
    screenshots: ['student-role-confirmation.png', 'student-home.png'] });

  await loginViaUi(second, realm.base, { email, password });
  assert.equal((await identityReady(second)).workspaceId, workspaceId);
  await realm.f.db.buildProject.create({ data: { id: objectId, ownerUid: uid, workspaceId,
    createKey: randomUUID(), initialTitle: 'Browser QA project', title: 'Browser QA project' } });
  const activityRoot = '/api/workspaces/' + encodeURIComponent(workspaceId) + '/activities';
  const envelope = (expectedRevision, payload) =>
    ({ version: 1, commandId: randomUUID(), expectedRevision, workspaceId, objectId, payload });

  const ensure = envelope(0, { kind: 'BUILD', objectType: 'project' });
  assert.equal((await api(first, activityRoot, uid, ensure, { token: false })).status, 403);
  const created = await api(first, activityRoot, uid, ensure);
  assert.equal(created.status, 200, created.body.message);
  assert.equal(created.cache, 'no-store');
  const activity = activityRoot + '/' + created.body.activity.id;
  const initial = await api(second, activity, uid);
  assert.equal(initial.body.checkpoint.id, created.body.checkpoint.id);

  const checkpoint = envelope(created.body.revision, { stepKey: 'history', position: { anchor: 'version-history', scrollY: 400 } });
  const saved = await api(first, activity + '/checkpoints', uid, checkpoint);
  assert.equal(saved.status, 200, saved.body.message);
  await a.close();
  await second.reload();
  const readBack = await api(second, activity, uid);
  assert.equal(readBack.body.revision, saved.body.revision);
  assert.deepEqual(readBack.body.checkpoint.position, checkpoint.payload.position);
  const replay = await api(second, activity + '/checkpoints', uid, checkpoint);
  assert.equal(replay.body.replayed, true);
  assert.equal(replay.body.checkpoint.id, saved.body.checkpoint.id);
  const stale = await api(second, activity + '/checkpoints', uid, envelope(created.body.revision, checkpoint.payload));
  assert.equal(stale.status, 409);
  assert.equal(stale.body.currentRevision, saved.body.revision);
  record('Activity read after profile A closes and profile B reloads', { revision: readBack.body.revision,
    requestId: readBack.requestId, replay: replay.body.replayed, staleStatus: stale.status });

  const complete = await api(second, activity + '/complete', uid, envelope(readBack.body.revision, {}));
  assert.equal(complete.status, 200, complete.body.message);
  assert.equal((await api(second, activity, uid)).body.activity.status, 'COMPLETED');
  if (process.argv.includes('--entry-audits')) await runEntryAudits();
  await realm.f.db.workspaceMembership.delete({ where: { uid_workspaceId: { uid, workspaceId } } });
  const revoked = await api(second, activity, uid);
  assert.equal(revoked.status, 404);
  record('Completion readback and membership revocation', { revision: complete.body.revision, revokedStatus: revoked.status });
  receipt.apiContinuityPassed = true;
  receipt.passed = process.exitCode !== 1;
} finally {
  await browser?.close();
  await realm?.close();
  await writeFile(join(evidence, 'receipt.json'), JSON.stringify(receipt, null, 2) + '\n');
  console.log('Evidence:', join(evidence, 'receipt.json'));
}
