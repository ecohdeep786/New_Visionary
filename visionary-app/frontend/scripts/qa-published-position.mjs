import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { startCurriculumRealm } from './curriculum-realm.mjs';
import { liveIdentity, loginViaUi } from './qa-session.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const databaseUrl = process.env.DATA_TEST_DATABASE_URL;
assert.ok(databaseUrl, 'Use the disposable curriculum database.');
const evidence = await mkdtemp(join(tmpdir(), 'visionary-published-position-'));
const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
const report = { commit, environment: 'Compiled SSR, disposable PostgreSQL and Firebase emulators', checks: [], passed: false };
const note = message => { report.checks.push(message); console.log(message); };

const listeners = [];
for (let index = 0; index < 5; index++) {
  const listener = createServer();
  await new Promise((resolve, reject) => listener.once('error', reject).listen(0, '127.0.0.1', resolve));
  listeners.push(listener);
}
const [port, apiPort, authPort, firestorePort, hubPort] = listeners.map(listener => listener.address().port);
await Promise.all(listeners.map(listener => new Promise(resolve => listener.close(resolve))));
const base = 'http://127.0.0.1:' + port;
const published = '/api/account/learning/sessions/published';
const heading = 'Introduction to Rational Numbers';
const question = 'Which fraction equals 0.75?';
const practice = 'Which fraction equals 0.2?';
const password = 'Study-' + randomBytes(18).toString('hex');
const markup = html => html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
const button = (page, name) => page.getByRole('button', { name, exact: true });
const resumeLink = page => page.getByRole('link', { name: 'Resume study session', exact: true });
let realm, browser;

async function publish(revision) {
  const release = structuredClone(realm.bundles.get('cbse-secondary-2026-27.json').releases[0]);
  release.id = 'topic-position-cbse-r' + revision;
  release.revision = revision;
  const topic = release.subjects.flatMap(subject => subject.books).flatMap(book => book.chapters)
    .flatMap(chapter => chapter.topics).find(candidate => candidate.title === heading);
  assert.ok(topic, 'The verified outline must contain the practice topic.');
  topic.study = {
    version: 1, reviewReference: 'fixture-rational-numbers-v' + revision,
    sourceSection: 'Number Systems', answerKeySalt: randomBytes(32).toString('hex'),
    explanation: ['A rational number is a ratio of two integers with a nonzero denominator.'],
    checks: [{ id: 'decimal-check', strategy: 'worked_example', prompt: question, options: ['1/4', '3/4', '7/10'],
      answerIndex: 1, feedback: 'Seventy-five hundredths simplifies to three quarters.' }],
    practice: [{ id: 'decimal-practice', prompt: practice, options: ['1/5', '1/2', '2/5'], answerIndex: 0,
      feedback: 'Two tenths simplifies to one fifth.' }],
  };
  await realm.importCurriculumBundle(realm.f.db, { schemaVersion: 1, releases: [release] });
  const row = await realm.f.db.topicMaster.findFirst({ where: { title: heading,
    chapter: { book: { subject: { curriculumReleaseId: release.id } } } } });
  const edition = await realm.f.db.curriculumRelease.findUnique({ where: { id: release.id } });
  assert.ok(row && edition?.isCurrent);
  return { topicId: row.id, edition: edition.manifestDigest };
}

async function request(page, route, uid, body) {
  const headers = { Accept: 'application/json', 'X-Visionary-Account': uid };
  if (body === undefined) return page.request.get(base + route, { headers });
  const csrf = await page.request.get(base + '/api/auth/csrf');
  return page.request.post(base + route, { headers: { ...headers, Origin: base,
    'X-CSRF-Token': (await csrf.json()).token }, data: body });
}

async function expectStatus(response, status = 200) {
  const data = await response.json();
  assert.equal(response.status(), status, data.message ?? response.url());
  return data;
}

async function signedIn(email, viewport = { width: 1440, height: 950 }) {
  const context = await browser.newContext({ viewport, reducedMotion: 'reduce' });
  const page = await context.newPage();
  await loginViaUi(page, base, { email, password });
  const account = await (await page.request.get(base + '/api/auth/me?passive=1')).json();
  if (!account.onboarding_complete) {
    await expectStatus(await request(page, '/api/auth/onboarding', account.id, {
      full_name: 'Curriculum learner', age_band: 'adult', identity: 'student', education_stage: 'school',
      board: 'CBSE', grade_level: 'Class 9', subjects: ['Mathematics'], medium: 'English', preferred_language: 'en',
    }), 201);
    await expectStatus(await request(page, '/api/auth/onboarding/introduction', account.id, {}), 201);
    await expectStatus(await request(page, '/api/account/workspace/provision', account.id,
      { commandId: randomUUID(), payload: { source: 'manual' } }), 201);
  }
  await page.goto(base + '/dashboard/home', { waitUntil: 'domcontentloaded' });
  await page.locator('.workspace-shell').waitFor();
  const scope = await liveIdentity(page);
  assert.ok(scope?.personId && scope.workspaceId);
  return { page, uid: scope.personId, workspaceId: scope.workspaceId };
}

async function document(actor, path) {
  const response = await actor.page.request.get('http://127.0.0.1:' + apiPort + path, { headers: { Accept: 'text/html' } });
  assert.equal(response.status(), 200);
  assert.equal(response.headers()['x-visionary-revision'], commit);
  assert.match(response.headers()['cache-control'], /no-store/);
  return markup(await response.text());
}

const nodeRoute = topicId => '/dashboard/learn?' + new URLSearchParams({ node: topicId });
const positionRoute = (workspaceId, topic) => published + '/position?' + new URLSearchParams({ workspaceId, ...topic });
const readPosition = (actor, topic, workspace = actor.workspaceId) => request(actor.page, positionRoute(workspace, topic), actor.uid);

try {
  realm = await startCurriculumRealm({ root, workDir: evidence, databaseUrl, note, config: {
    base, apiPort, authHost: '127.0.0.1:' + authPort, firestoreHost: '127.0.0.1:' + firestorePort, hubPort,
    isolatedFrontendBuild: true, productionDocumentsCommit: commit,
  } });
  const topic = await publish(3);
  const path = nodeRoute(topic.topicId);
  const [learnerEmail, otherEmail] = Array.from({ length: 2 }, () => randomUUID() + '@example.test');
  for (const email of [learnerEmail, otherEmail]) await realm.admin.createUser({ email, password, emailVerified: true });
  browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--no-proxy-server'] });
  const reader = await signedIn(learnerEmail);
  const first = reader.page;
  const starts = [];
  first.on('request', req => { if (req.method() === 'POST' && new URL(req.url()).pathname === published) starts.push(req.url()); });
  assert.match(await document(reader, path), /Open study session/);
  assert.equal((await expectStatus(await readPosition(reader, topic))).saved, null);

  const statusRead = url => url.pathname === published + '/position';
  await first.goto(base + '/dashboard/learn');
  await first.route(statusRead, route => route.abort('failed'));
  await first.goto(base + path);
  await first.getByText('Your study position could not be checked.', { exact: true }).waitFor();
  assert.equal(await button(first, 'Open study session').count(), 0);
  await first.unroute(statusRead);
  await button(first, 'Try again').click();
  await button(first, 'Open study session').waitFor();
  assert.equal(starts.length, 0);

  await button(first, 'Open study session').click();
  await first.waitForURL(/\?session=/);
  const lessonPath = new URL(first.url()).pathname + new URL(first.url()).search;
  const sessionId = new URLSearchParams(lessonPath.split('?')[1]).get('session');
  await button(first, 'Check').click();
  await first.getByRole('group', { name: question }).waitFor();
  await first.getByRole('radio', { name: '3/4', exact: true }).check();
  await first.getByText('Saved to your account', { exact: true }).waitFor();
  assert.deepEqual((await expectStatus(await readPosition(reader, topic))).saved, { sessionId, step: 'check', practice: null });
  assert.equal(starts.length, 1);
  await first.context().close();
  note('A failed position read withheld the start action. Retry verified an empty topic, and the explicit action created one session.');

  const reopened = await signedIn(learnerEmail, { width: 390, height: 844 });
  const second = reopened.page;
  second.on('request', req => { if (req.method() === 'POST' && new URL(req.url()).pathname === published) starts.push(req.url()); });
  const serverTopic = await document(reopened, path);
  assert.match(serverTopic, /Saved at Check/);
  assert.match(serverTopic, /Resume study session/);
  assert.ok(serverTopic.includes('href="' + lessonPath + '"'));
  assert.doesNotMatch(serverTopic, /Open study session/);
  await second.goto(base + path);
  assert.equal(await resumeLink(second).getAttribute('href'), lessonPath);
  await second.screenshot({ path: join(evidence, 'topic-resume-phone.png'), animations: 'disabled' });
  await resumeLink(second).click();
  await second.getByRole('radio', { name: '3/4', exact: true }).waitFor();
  assert.equal(await second.getByRole('radio', { name: '3/4', exact: true }).isChecked(), true);
  assert.equal(starts.length, 1);
  note('A fresh sign-in received a link to the same saved Check step in the initial HTML. Following it restored the private answer and issued no session creation request.');

  await button(second, 'Submit answer').click();
  await second.getByRole('group', { name: practice }).waitFor();
  await second.getByRole('radio', { name: '1/5', exact: true }).check();
  await button(second, 'Check practice answer').click();
  await second.getByText('Two tenths simplifies to one fifth.', { exact: true }).waitFor();
  await button(second, 'Finish practice').click();
  await second.getByText('Practice complete.', { exact: true }).waitFor();
  assert.equal((await expectStatus(await readPosition(reopened, topic))).saved.practice, 'finished');
  assert.match(await document(reopened, path), /Practice set finished/);
  note('The topic displayed the server-confirmed completed practice set after assessment.');

  const other = await signedIn(otherEmail);
  assert.equal((await expectStatus(await readPosition(other, topic))).saved, null);
  await expectStatus(await readPosition(other, topic, reopened.workspaceId), 404);
  const guestTopic = await document(other, path);
  assert.match(guestTopic, /Open study session/);
  assert.ok(!guestTopic.includes(sessionId));

  const current = await publish(4);
  await expectStatus(await readPosition(reopened, topic), 404);
  await expectStatus(await readPosition(reopened, { ...current, edition: topic.edition }), 409);
  assert.equal((await expectStatus(await readPosition(reopened, current))).saved, null);
  assert.match(await document(reopened, nodeRoute(current.topicId)), /Open study session/);
  note('A different learner could not read the saved session. A new published edition had its own empty start state.');

  report.passed = true;
} finally {
  await writeFile(join(evidence, 'proof.json'), JSON.stringify(report, null, 2) + '\n');
  console.log('Evidence ' + evidence);
  await browser?.close();
  await realm?.close();
}
