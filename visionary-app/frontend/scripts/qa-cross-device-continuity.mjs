import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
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
let realm, browser;
const recentHttpErrors = [];
process.env.DATA_CONTINUITY_ENABLED = 'true';

function observe(page) {
  page.on('response', response => {
    if (response.status() < 400) return;
    recentHttpErrors.push({ path: new URL(response.url()).pathname, status: response.status() });
    if (recentHttpErrors.length > 20) recentHttpErrors.shift();
  });
  return page;
}

function record(step, result) {
  receipt.steps.push({ step, ...result });
  console.log(step, JSON.stringify(result));
}

// Multiple profiles intentionally reload the same account more often than one
// learner. Pace groups of independent scenarios against its real minute quota.
function nextAccountWindow() {
  return delay(60_100 - Date.now() % 60_000);
}

async function waitForLesson(page, expected = page.locator('#resume-session-title')) {
  const retry = page.getByRole('button', { name: 'Retry workspace', exact: true });
  await expected.or(retry).first().waitFor();
  if (await retry.isVisible()) {
    await page.getByRole('alert').filter({ hasText: 'Too many requests' }).waitFor();
    await nextAccountWindow();
    await retry.click();
  }
  await expected.waitFor();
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
  function audit(name, script, env = auditEnv) {
    return new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [join(root, 'frontend', 'scripts', script)], {
        cwd: join(root, 'frontend'), env, stdio: 'inherit', windowsHide: true,
      });
      child.once('error', reject);
      child.once('close', status => resolve({ name, status }));
    });
  }
  const reports = await Promise.all([audit('fonts', 'font-surface-review.mjs'), audit('design', 'design-quality-review.mjs')]);
  // The navigation checks change the test account's server language. Finish
  // the English layout measurements before switching that account across locales.
  await nextAccountWindow();
  reports.push(await audit('navigation', 'navigation-quality-review.mjs', { ...auditEnv, NAVIGATION_LOCALE_SWITCH: '1' }));
  for (const report of reports) record('Frontend QA ' + report.name, { exitCode: report.status });
  if (reports.some(report => report.status !== 0)) process.exitCode = 1;
}

async function api(page, route, uid, body, { token = true, method = body ? 'POST' : 'GET' } = {}) {
  return page.evaluate(async ({ route, uid, body, token, method }) => {
    const headers = { Accept: 'application/json', 'X-Visionary-Account': uid };
    if (body) {
      headers['Content-Type'] = 'application/json';
      if (token) {
        const csrf = await fetch('/api/auth/csrf', { cache: 'no-store', credentials: 'same-origin' });
        headers['X-CSRF-Token'] = (await csrf.json()).token;
      }
    }
    const response = await fetch(route, { method, headers, cache: 'no-store',
      credentials: 'same-origin', ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: response.status, cache: response.headers.get('cache-control'),
      requestId: response.headers.get('x-request-id'), body: await response.json() };
  }, { route, uid, body, token, method });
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
  const portOffset = Number(process.env.CONTINUITY_QA_PORT_OFFSET ?? 0);
  assert.ok(Number.isInteger(portOffset) && portOffset >= 0 && portOffset <= 1000, 'Use a continuity test port offset from 0 to 1000.');
  realm = await startCurriculumRealm({ root, workDir: evidence, databaseUrl, note: record,
    config: { base: 'http://127.0.0.1:' + (4216 + portOffset), apiPort: 3016 + portOffset,
      authHost: '127.0.0.1:' + (59146 + portOffset), firestoreHost: '127.0.0.1:' + (58146 + portOffset),
      hubPort: 44146 + portOffset, isolatedFrontendBuild: true, syntheticProjects: true, productionDocumentsCommit: receipt.commit } });
  await realm.admin.createUser({ email, password, emailVerified: true, displayName: 'Continuity learner' });
  browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--no-proxy-server'] });
  const a = await browser.newContext({ viewport: receipt.browserProfiles[0], reducedMotion: 'reduce' });
  const b = await browser.newContext({ viewport: receipt.browserProfiles[1], reducedMotion: 'reduce' });
  const first = observe(await a.newPage()), second = observe(await b.newPage());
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
  const nextPath = '/api/workspaces/' + encodeURIComponent(workspaceId) + '/continuity/next';
  const introduction = first.getByRole('button', { name: 'Close introduction', exact: true });
  await introduction.waitFor();
  await first.screenshot({ path: join(evidence, 'student-home.png') });
  await introduction.click();
  await introduction.waitFor({ state: 'hidden' });
  assert.equal((await api(first, '/api/auth/me?passive=1', uid)).body.getting_started_complete, true);
  record('Student page → sign in → suggested role → account Home', { status: 'passed',
    screenshots: ['student-role-confirmation.png', 'student-home.png'] });

  await loginViaUi(second, realm.base, { email, password });
  assert.equal((await identityReady(second)).workspaceId, workspaceId);
  const empty = await api(second, nextPath, uid);
  assert.equal(empty.body.next.kind, 'FIRST_STEP');
  assert.equal(empty.cache, 'no-store');
  assert.equal((await api(second, nextPath.replace(workspaceId, randomUUID()), uid)).status, 404);
  assert.equal((await api(second, nextPath, 'other-account')).status, 409);
  const preferencesPath = '/api/account/preferences';
  const initialPreference = await api(second, preferencesPath, uid);
  assert.equal(initialPreference.body.lastWorkspaceId, null);
  assert.equal(initialPreference.body.revision, 0);
  const priorityPins = { version: 1, workspaceId, sourceVersion: 'qa-published-v1', criteriaVersion: 'qa-rubric-v1' };
  const startPriorityLesson = async conceptId => {
    const response = await api(first, '/api/account/learning/sessions', uid, {
      ...priorityPins, commandId: randomUUID(), conceptId, provider: 'Curriculum provider', sourceId: 'curriculum:fractions',
    });
    assert.equal(response.status, 201, response.body.message);
    return response.body;
  };
  const closePriorityLesson = async (id, expectedRevision) => {
    const response = await api(first, '/api/account/learning/sessions/' + id + '/cancel', uid,
      { ...priorityPins, commandId: randomUUID(), expectedRevision });
    assert.equal(response.status, 201, response.body.message);
  };
  const serverHome = async page => {
    const url = new URL('/dashboard/home', realm.base);
    url.port = String(realm.apiPort);
    const response = await page.request.get(url.href, { headers: { Accept: 'text/html' } });
    assert.equal(response.status(), 200);
    assert.match(response.headers()['cache-control'], /no-store/);
    const html = await response.text();
    const boundary = html.indexOf('<script type="application/json" id="visionary-server-state">');
    assert.ok(boundary > 0);
    return page.evaluate(markup => {
      const document = new DOMParser().parseFromString(markup, 'text/html');
      const hero = document.querySelector('.v-home-priority');
      const subjects = [...document.querySelectorAll('[aria-labelledby="student-subjects-title"] .v-subject-card')];
      const recent = [...document.querySelectorAll('[aria-labelledby="student-activity-title"] .v-home-row')];
      return { text: hero?.textContent, link: hero?.querySelector('.v-home-actions a.primary')?.getAttribute('href'),
        recent: recent.map(row => row.getAttribute('href')),
        subjects: subjects.map(link => ({ title: link.querySelector('strong').textContent, href: link.getAttribute('href') })) };
    }, html.slice(0, boundary));
  };
  const openLesson = await startPriorityLesson('parts-of-a-whole');
  const readyLesson = await startPriorityLesson('equivalent-fractions');
  const readyPath = '/api/account/learning/sessions/' + readyLesson.sessionId;
  const readyCheck = await api(first, readyPath + '/checks', uid, {
    ...priorityPins, commandId: randomUUID(), expectedRevision: readyLesson.revision, checkId: 'equal-parts-check',
    strategy: 'worked_example', validation: 'passed', prompt: 'Which fractions are equal?',
    options: ['One half and two quarters', 'One half and one quarter'], answerIndex: 0,
  });
  assert.equal(readyCheck.status, 201, readyCheck.body.message);
  const graded = await api(first, readyPath + '/assessments', uid, {
    ...priorityPins, commandId: randomUUID(), expectedRevision: readyCheck.body.revision, checkId: 'equal-parts-check', selection: 0,
  });
  assert.equal(graded.body.phase, 'check_passed', graded.body.message);
  assert.equal((await api(second, nextPath, uid)).body.next.activityId, openLesson.sessionId);
  await closePriorityLesson(openLesson.sessionId, openLesson.revision);
  const due = (await api(second, nextPath, uid)).body.next;
  assert.equal(due.kind, 'PRACTICE');
  assert.equal(due.step, 'practice');
  assert.equal(due.activityId, readyLesson.sessionId);
  const dueDocument = await serverHome(second);
  assert.match(dueDocument.text, /Practice due/);
  assert.equal(dueDocument.link, due.route);
  await second.goto(realm.base + '/dashboard/home');
  const reviewLink = second.getByRole('link', { name: 'Review lesson', exact: true });
  await reviewLink.waitFor();
  await second.screenshot({ path: join(evidence, 'home-practice-due.png') });
  await reviewLink.click();
  await second.waitForURL(realm.base + due.route);
  const practiceView = second.getByRole('combobox', { name: 'Lesson steps' });
  await practiceView.waitFor();
  assert.equal(await practiceView.inputValue(), 'practice');
  await second.screenshot({ path: join(evidence, 'practice-deep-link.png') });
  record('Two devices ranked unfinished work above a newer assessment and opened the due lesson from server-rendered Home',
    { savedStep: due.step, serverRendered: true, screenshots: ['home-practice-due.png', 'practice-deep-link.png'] });
  await nextAccountWindow();
  const groupOwner = 'workspace-qa-' + randomUUID();
  const group = await realm.f.db.workspace.create({ data: { name: 'Study group', slug: 'study-' + randomUUID(),
    owner: { create: { uid: groupOwner } }, memberships: { create: { uid, role: 'MEMBER', source: 'qa' } } } });
  const groupRoot = '/api/workspaces/' + group.id;
  const notes = await api(first, groupRoot + '/projects', uid, { commandId: randomUUID(), title: 'Study group notebook' });
  assert.equal(notes.status, 201, notes.body.message);
  const groupCommand = (expectedRevision, payload) => ({ version: 1, workspaceId: group.id, commandId: randomUUID(),
    expectedRevision, objectId: notes.body.projectId, payload });
  const started = await api(first, groupRoot + '/activities', uid, groupCommand(0, { kind: 'BUILD', objectType: 'project' }));
  assert.equal(started.status, 200, started.body.message);
  const groupActivity = groupRoot + '/activities/' + started.body.activity.id;
  const positioned = await api(first, groupActivity + '/checkpoints', uid, groupCommand(started.body.revision,
    { stepKey: 'editor', position: { anchor: 'project-editor' } }));
  assert.equal(positioned.status, 200, positioned.body.message);
  const elsewhere = (await api(second, nextPath, uid)).body.next;
  assert.equal(elsewhere.targetWorkspaceId, group.id);
  assert.equal(elsewhere.activityId, started.body.activity.id);
  const local = await startPriorityLesson('reading-a-scale');
  assert.equal((await api(second, nextPath, uid)).body.next.activityId, local.sessionId);
  await closePriorityLesson(local.sessionId, local.revision);
  const groupDocument = await serverHome(first);
  assert.match(groupDocument.text, /Study group notebook/);
  assert.match(groupDocument.text, /Workspace: Study group/);
  await first.goto(realm.base + '/dashboard/home');
  const continueProject = first.getByRole('button', { name: 'Continue project', exact: true });
  await continueProject.waitFor();
  await first.screenshot({ path: join(evidence, 'home-other-workspace.png') });
  const switchResult = first.waitForResponse(response => response.url().endsWith(preferencesPath) && response.request().method() === 'PATCH');
  await continueProject.click();
  const switched = await switchResult;
  assert.equal(switched.status(), 200);
  await first.waitForURL(realm.base + elsewhere.route);
  await first.getByRole('textbox', { name: 'Your working document' }).waitFor();
  const savedCommand = switched.request().postDataJSON();
  const patch = { method: 'PATCH' };
  assert.equal((await api(second, preferencesPath, uid, savedCommand, patch)).body.replayed, true);
  assert.equal((await api(second, preferencesPath, uid, { ...savedCommand, commandId: randomUUID() }, patch)).status, 409);
  assert.equal((await api(second, preferencesPath, uid, savedCommand, { ...patch, token: false })).status, 403);
  const switcher = second.locator('.workspace-switcher button[aria-haspopup="listbox"]');
  assert.match(await switcher.textContent(), /Personal workspace/);
  const documentUrl = new URL('/dashboard/workspaces', realm.base);
  documentUrl.port = String(realm.apiPort);
  const readDocument = async () => {
    const response = await second.request.get(documentUrl.href, { headers: { Accept: 'text/html' } });
    assert.equal(response.status(), 200);
    assert.match(response.headers()['cache-control'], /no-store/);
    const html = await response.text();
    const state = /<script type="application\/json" id="visionary-server-state">([^<]+)<\/script>/.exec(html);
    assert.ok(state);
    const rows = await second.evaluate(markup => Array.from(new DOMParser().parseFromString(markup, 'text/html')
      .querySelectorAll('.membership-row'), row => ({ name: row.querySelector('strong')?.textContent,
        current: Boolean(row.querySelector('.membership-current')) })), html.slice(0, state.index));
    return { workspace: JSON.parse(state[1]).workspace, rows };
  };
  const sharedDocument = await readDocument();
  assert.equal(sharedDocument.workspace.activeId, group.id);
  assert.deepEqual(sharedDocument.rows.filter(row => row.current).map(row => row.name), ['Study group']);
  assert.ok(sharedDocument.rows.some(row => row.name === 'Personal workspace'));
  await second.reload();
  await second.waitForFunction(() => document.querySelector('.workspace-switcher button')?.textContent.includes('Study group'));
  await second.screenshot({ path: join(evidence, 'workspace-restored.png') });
  await realm.f.db.workspaceMembership.delete({ where: { uid_workspaceId: { uid, workspaceId: group.id } } });
  const afterRevoke = await api(second, nextPath, uid);
  assert.equal(afterRevoke.body.next.activityId, due.activityId);
  assert.ok(!JSON.stringify(afterRevoke.body).includes('Study group notebook'));
  assert.equal((await api(second, groupActivity, uid)).status, 404);
  assert.doesNotMatch((await serverHome(second)).text, /Study group notebook/);
  await closePriorityLesson(readyLesson.sessionId, graded.body.revision);
  record('Home restored a project from an authorized workspace and removed it when membership ended', {
    serverRendered: true, preferenceSaved: true, revokedStatus: 404, screenshot: 'home-other-workspace.png',
  });
  const afterLeave = await api(second, preferencesPath, uid);
  assert.equal(afterLeave.body.lastWorkspaceId, null);
  assert.equal(afterLeave.body.revision, 1);
  assert.equal((await api(second, preferencesPath, uid, savedCommand, patch)).status, 404);
  const personalDocument = await readDocument();
  assert.equal(personalDocument.workspace.activeId, workspaceId);
  assert.deepEqual(personalDocument.rows, [{ name: 'Personal workspace', current: true }]);
  await second.reload();
  await second.waitForFunction(() => document.querySelector('.workspace-switcher button')?.textContent.includes('Personal workspace'));
  record('Workspace restored in SSR and a second device after reload, with access rechecked after revocation', {
    activeTabPreserved: true, visibleServerRenderedMemberships: true, replayed: true,
    staleWriteStatus: 409, revokedStatus: 404, screenshot: 'workspace-restored.png',
  });
  await nextAccountWindow();
  const curriculumRoot = '/api/account/learning/curriculum';
  const curriculumPlace = curriculumRoot + '/progress';
  const published = await api(first, curriculumRoot + '?' + new URLSearchParams({ workspaceId }), uid);
  const science = published.body.subjects.find(subject => subject.title === 'Science');
  assert.ok(science, 'The curriculum database must supply the learner’s published science outline.');
  const publishedNode = async id => {
    const result = await api(first, curriculumRoot + '/node?' + new URLSearchParams({ workspaceId, id }), uid);
    assert.equal(result.status, 200, result.body.message);
    return result.body;
  };
  const subject = await publishedNode(science.id);
  const book = await publishedNode(subject.children[0].id);
  const chapter = await publishedNode(book.children.find(item => item.title === 'Cell').id);
  const topic = chapter.children[0];
  assert.ok(topic);
  const publishedRoute = id => '/dashboard/learn?' + new URLSearchParams({ node: id });
  const subjectLinks = published.body.subjects.slice(0, 4).map(row => ({ title: row.title, href: publishedRoute(row.id) }));
  assert.deepEqual((await serverHome(second)).subjects, subjectLinks);
  let outlineFailure = 503;
  const breakOutline = route => route.fulfill({ status: outlineFailure, contentType: 'application/json', body: '{}' });
  const outlinePattern = '**/api/account/learning/curriculum?*';
  await first.route(outlinePattern, breakOutline);
  await first.goto(realm.base + '/dashboard/home');
  const shelf = first.getByRole('region', { name: 'Your subjects', exact: true });
  // A temporary refresh failure retains only the server-confirmed shelf.
  await shelf.getByRole('alert').filter({ hasText: 'The latest confirmed content is still shown.' }).waitFor();
  assert.deepEqual(await shelf.locator('.v-subject-card').evaluateAll(cards => cards.map(link => ({
    title: link.querySelector('strong').textContent, href: link.getAttribute('href'),
  }))), subjectLinks);
  // Access loss must remove that shelf, even with the same SSR document.
  outlineFailure = 403;
  await shelf.getByRole('button', { name: 'Try again' }).click();
  await shelf.getByRole('alert').filter({ hasText: 'Your curriculum could not be checked.' }).waitFor();
  assert.equal(await shelf.locator('.v-subject-card').count(), 0);
  await first.unroute(outlinePattern, breakOutline);
  await shelf.getByRole('button', { name: 'Try again' }).click();
  const scienceLink = shelf.getByRole('link', { name: /^Science\b/ });
  await scienceLink.waitFor();
  assert.equal(await scienceLink.getAttribute('href'), publishedRoute(science.id));
  await shelf.scrollIntoViewIfNeeded();
  await first.screenshot({ path: join(evidence, 'home-published-subjects.png') });
  await scienceLink.click();
  await first.getByRole('heading', { name: science.title, exact: true }).waitFor();
  assert.equal(new URL(first.url()).searchParams.get('node'), science.id);
  await first.getByRole('link', { name: book.node.title, exact: false }).waitFor();
  record('Home rendered published subject links in a fresh profile, retried a failed read and opened the matching books',
    { serverRendered: true, subjects: subjectLinks.length, source: 'published SQL curriculum', screenshot: 'home-published-subjects.png' });
  await Promise.all([first.goto(realm.base + publishedRoute(chapter.node.id)), second.goto(realm.base + publishedRoute(topic.id))]);
  for (const page of [first, second]) await page.locator('.personal-curriculum[data-view="node"][aria-busy="false"]').waitFor();
  const official = page => page.getByRole('link', { name: /Read in the official/ });
  const openReading = async page => {
    await official(page).focus();
    const [sourceTab] = await Promise.all([page.context().waitForEvent('page', { timeout: 20_000 }), official(page).press('Enter')]);
    await sourceTab.close();
  };
  const officialHost = new URL(chapter.source.officialUrl).origin;
  await Promise.all([a.route(officialHost + '/**', route => route.abort()), b.route(officialHost + '/**', route => route.abort())]);
  const deliverPlace = Promise.withResolvers();
  const holdSecondPlace = async route => {
    if (route.request().method() === 'POST') {
      await deliverPlace.promise;
    }
    await route.continue();
  };
  await second.route('**' + curriculumPlace, holdSecondPlace);
  try {
    const [postedPlace] = await Promise.all([
      second.waitForRequest(request => request.url().endsWith(curriculumPlace) && request.method() === 'POST', { timeout: 25_000 }),
      openReading(second),
    ]);
    assert.equal(postedPlace.postDataJSON().expectedRevision, 0);
    const chapterWrite = first.waitForResponse(response => response.url().endsWith(curriculumPlace) && response.request().method() === 'POST');
    await openReading(first);
    const committed = await chapterWrite;
    assert.equal(committed.status(), 201);
    const firstCommand = committed.request().postDataJSON();
    const chapterReceipt = await committed.json();
    assert.equal(chapterReceipt.revision, 1);
    const staleResponse = second.waitForResponse(response => response.url().endsWith(curriculumPlace) && response.request().method() === 'POST');
    deliverPlace.resolve();
    assert.equal((await staleResponse).status(), 409);
    await second.getByRole('alert').filter({ hasText: 'Another device saved Cell as your reading place.' }).waitFor();
    await second.screenshot({ path: join(evidence, 'curriculum-place-conflict.png') });
    await second.getByRole('button', { name: 'Save this reading place', exact: true }).click();
    await second.getByText(/Your place is saved to your account\./).first().waitFor();
    const replay = await api(first, curriculumPlace, uid, firstCommand);
    assert.equal(replay.body.replayed, true);
    assert.equal(replay.body.revision, 1);
    const current = await api(first, curriculumPlace + '?' + new URLSearchParams({ workspaceId }), uid);
    assert.equal(current.body.revision, 2);
    assert.equal(current.body.progress.nodeId, topic.id);
    const updatedHome = await serverHome(first);
    assert.equal(updatedHome.link, publishedRoute(topic.id));
    assert.ok(!updatedHome.recent.includes(updatedHome.link), 'The saved topic belongs in Continue only.');
    assert.equal(updatedHome.recent[0], publishedRoute(chapter.node.id));
    const recentPlaces = await api(first, curriculumPlace + '?' + new URLSearchParams({ workspaceId, view: 'recent' }), uid);
    assert.equal(recentPlaces.status, 200);
    assert.deepEqual(recentPlaces.body.previous.map(row => row.nodeId), [chapter.node.id]);
    record('A delayed curriculum save showed the newer chapter, preserved an explicit choice and reopened it in server-rendered Home',
      { conflictStatus: 409, replayedRevision: 1, restoredRevision: 2, source: 'published SQL curriculum', screenshot: 'curriculum-place-conflict.png' });
  } finally {
    deliverPlace.resolve();
    await second.unroute('**' + curriculumPlace, holdSecondPlace);
  }
  const lesson = await api(first, '/api/account/learning/sessions', uid, {
    version: 1, commandId: randomUUID(), workspaceId, conceptId: 'equivalent-fractions',
    sourceVersion: 'local-qa-v1', criteriaVersion: 'local-qa-v1', provider: 'authored-sample', sourceId: 'sample:fractions',
  });
  assert.equal(lesson.status, 201, lesson.body.message);
  const lessonPath = '/dashboard/learn?session=' + encodeURIComponent(lesson.body.sessionId);
  const resumePath = '/api/account/learning/sessions/' + lesson.body.sessionId + '/resume';
  const lessonReadPath = resumePath + '?' + new URLSearchParams({ workspaceId });
  await first.goto(realm.base + '/dashboard/home');
  await first.getByRole('link', { name: 'Continue learning', exact: true }).click();
  await first.waitForURL(realm.base + lessonPath + '&step=explain');
  const lessonViews = first.getByRole('group', { name: 'Lesson view' });
  const understanding = lessonViews.getByRole('button', { name: 'Understand', exact: true });
  await understanding.waitFor();
  assert.equal(await understanding.getAttribute('aria-pressed'), 'true');
  await lessonViews.getByRole('button', { name: 'Practice', exact: true }).click();
  const newer = await api(second, '/api/account/learning/sessions', uid, {
    version: 1, commandId: randomUUID(), workspaceId, conceptId: 'triangle-angles',
    sourceVersion: 'local-qa-v1', criteriaVersion: 'local-qa-v1', provider: 'authored-sample', sourceId: 'sample:angles',
  });
  assert.equal(newer.status, 201, newer.body.message);
  assert.equal((await api(second, nextPath, uid)).body.next.activityId, newer.body.sessionId);
  await first.getByRole('button', { name: 'Save my place' }).click();
  await first.getByRole('status').filter({ hasText: 'Saved to your account' }).waitFor();
  const position = await api(first, lessonReadPath, uid);
  assert.equal(position.status, 200, position.body.message);
  assert.equal(position.body.resume.step, 'practice');
  assert.equal(position.body.session.revision, 0);
  assert.equal(position.body.resume.revision, 1);
  const latest = await api(second, nextPath, uid);
  assert.equal(latest.body.next.activityId, lesson.body.sessionId);
  assert.equal(latest.body.next.route, lessonPath + '&step=practice');
  const stalePosition = await api(second, resumePath + '/checkpoints', uid, {
    version: 1, commandId: randomUUID(), workspaceId, expectedRevision: 0, expectedTeachingRevision: 0,
    sourceVersion: 'local-qa-v1', criteriaVersion: 'local-qa-v1', step: 'review',
    position: { anchor: 'lesson-view', offset: 0 },
  });
  assert.equal(stalePosition.status, 409);
  await first.screenshot({ path: join(evidence, 'lesson-position-saved.png') });

  await second.goto(realm.base + lessonPath);
  const review = second.getByRole('combobox', { name: 'Lesson steps' });
  await review.selectOption({ label: 'Review' });
  const advanced = await api(first, resumePath + '/checkpoints', uid, {
    version: 1, commandId: randomUUID(), workspaceId, expectedRevision: 1, expectedTeachingRevision: 0,
    sourceVersion: 'local-qa-v1', criteriaVersion: 'local-qa-v1', step: 'build',
    position: { anchor: 'lesson-view', offset: 0 },
  });
  assert.equal(advanced.status, 200, advanced.body.message);
  await second.getByRole('button', { name: 'Save my place' }).click();
  await second.getByRole('alert').filter({ hasText: 'This lesson changed on another device.' }).waitFor();
  assert.equal(await review.inputValue(), 'review');
  await second.screenshot({ path: join(evidence, 'lesson-position-conflict.png') });
  await second.getByRole('button', { name: 'Keep this view' }).click();
  await second.getByRole('button', { name: 'Save my place' }).click();
  await second.getByRole('status').filter({ hasText: 'Saved to your account' }).waitFor();
  const resolution = await api(second, lessonReadPath, uid);
  assert.equal(resolution.body.resume.step, 'review');
  assert.equal(resolution.body.resume.revision, 3);
  record('Stale editor kept its selected view and saved against the latest revision', { revision: 3,
    screenshot: 'lesson-position-conflict.png' });

  const workspaceRoot = '/api/workspaces/' + encodeURIComponent(workspaceId);
  const projectTitle = 'Fraction teaching notes';
  const project = await api(first, workspaceRoot + '/projects', uid, { commandId: randomUUID(), title: projectTitle });
  assert.equal(project.status, 201, project.body.message);
  const objectId = project.body.projectId;
  const revision = await api(first, workspaceRoot + '/projects/' + objectId + '/revisions', uid, {
    commandId: randomUUID(), baseRevision: 0,
    draft: { title: projectTitle, body: 'Keep one worked example.', status: 'in-progress', milestones: [false, false, false] },
  });
  assert.equal(revision.status, 201, revision.body.message);
  const activityRoot = workspaceRoot + '/activities';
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
  const unfinishedSave = await api(second, nextPath, uid);
  assert.equal(unfinishedSave.status, 200, unfinishedSave.body.message);
  assert.notEqual(unfinishedSave.body.next?.kind, 'BUILD', 'Home advertised an uncommitted project position');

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
  const changedCommand = await api(second, activity + '/checkpoints', uid,
    { ...checkpoint, payload: { stepKey: 'editor', position: { anchor: 'project-editor' } } });
  assert.equal(changedCommand.status, 409);
  const stale = await api(second, activity + '/checkpoints', uid, envelope(created.body.revision, checkpoint.payload));
  assert.equal(stale.status, 409);
  assert.equal(stale.body.currentRevision, saved.body.revision);
  record('Activity read after profile A closes and profile B reloads', { revision: readBack.body.revision,
    requestId: readBack.requestId, replay: replay.body.replayed, staleStatus: stale.status });

  const projectNext = await api(second, nextPath, uid);
  assert.equal(projectNext.body.next.kind, 'BUILD', projectNext.body.message);
  assert.equal(projectNext.body.next.step, 'history');
  await second.goto(realm.base + '/dashboard/home');
  const projectCard = second.getByRole('region', { name: projectTitle });
  await projectCard.getByText('Version history', { exact: true }).waitFor();
  await projectCard.getByRole('link', { name: 'Continue project' }).click();
  await second.waitForURL(realm.base + projectNext.body.next.route);
  const versionHistory = second.getByRole('button', { name: 'Version history', exact: true });
  await second.getByRole('button', { name: 'Version history', exact: true, expanded: true }).waitFor();
  await second.getByRole('textbox', { name: 'Your working document' }).waitFor();
  await versionHistory.click();
  await second.getByRole('button', { name: 'Save my place', exact: true }).click();
  await second.getByRole('status').filter({ hasText: 'Saved to your account' }).waitFor();
  const savedEditor = await api(second, activity, uid);
  assert.equal(savedEditor.body.checkpoint.stepKey, 'editor');
  assert.equal(savedEditor.body.revision, readBack.body.revision + 1);
  record('Student Home opened the newest SQL project and restored its version history', {
    activityRevision: savedEditor.body.revision, opened: 'history', saved: 'editor',
  });
  const writingProfile = await browser.newContext({ viewport: receipt.browserProfiles[0], reducedMotion: 'reduce' });
  const writer = observe(await writingProfile.newPage());
  await loginViaUi(writer, realm.base, { email, password });
  const buildUrl = realm.base + '/dashboard/build?' + new URLSearchParams({ artifact: objectId, activity: created.body.activity.id });
  await writer.goto(buildUrl);
  const workingTitle = 'Fraction notes for tomorrow';
  const workingText = 'Keep one worked example and a diagram.';
  await writer.getByRole('textbox', { name: 'Project title' }).fill(workingTitle);
  const bodyEditor = writer.getByRole('textbox', { name: 'Your working document' });
  await bodyEditor.fill(workingText);
  await writer.getByRole('checkbox', { name: 'Define the idea and success criteria' }).check();
  await writer.getByRole('combobox', { name: 'Project status' }).selectOption('completed');
  await bodyEditor.press('Home');
  await bodyEditor.press('Shift+End');
  await writer.getByRole('status').filter({ hasText: 'Saved to your account' }).waitFor();
  await writingProfile.close();
  // Make this raw request directly to the Nest HTTP entry point. The browser
  // navigation below exercises the same document through the worktree preview.
  const productBuildUrl = new URL(buildUrl);
  productBuildUrl.port = String(realm.apiPort);
  const documentReply = await second.request.get(productBuildUrl.href, { headers: { Accept: 'text/html' } });
  assert.equal(documentReply.status(), 200);
  assert.equal(documentReply.headers()['x-visionary-revision'], receipt.commit);
  assert.match(documentReply.headers()['cache-control'], /no-store/);
  const html = (await documentReply.text()).split('<script type="application/json" id="visionary-server-state">')[0];
  assert.ok(html.includes(workingTitle) && html.includes(workingText), 'The authenticated initial HTML must contain the confirmed draft.');
  await second.goto(buildUrl);
  const restoredBody = second.getByRole('textbox', { name: 'Your working document' });
  await second.waitForFunction(text => {
    const input = document.querySelector('.v-project-document-editor textarea');
    return input?.value === text && !input.disabled && input.selectionStart === 0 && input.selectionEnd === text.length;
  }, workingText);
  assert.equal(await restoredBody.inputValue(), workingText);
  assert.equal(await second.getByRole('checkbox', { name: 'Define the idea and success criteria' }).isChecked(), true);
  assert.equal(await second.getByRole('combobox', { name: 'Project status' }).inputValue(), 'completed');
  const resumedProject = await api(second, activity, uid);
  const savedDraft = await api(second, activity + '/drafts/' + resumedProject.body.checkpoint.draftRef, uid);
  assert.equal(savedDraft.body.draft.content.sourceRevision, 1);
  assert.equal(savedDraft.body.draft.content.body, workingText);
  await second.screenshot({ path: join(evidence, 'project-draft-restored.png') });
  record('Unpublished project draft, milestones, status and selected text survived closing the writing browser', {
    activityRevision: resumedProject.body.revision, projectRevision: 1, serverRendered: true, screenshot: 'project-draft-restored.png',
  });
  const complete = await api(second, activity + '/complete', uid, envelope(resumedProject.body.revision, {}));
  assert.equal(complete.status, 200, complete.body.message);
  assert.equal((await api(second, activity, uid)).body.activity.status, 'COMPLETED');

  const nextRequest = '**' + nextPath;
  await second.route(nextRequest, route => route.fulfill({
    status: 503, contentType: 'application/json', body: '{"message":"Temporary read failure."}',
  }), { times: 2 });
  await second.goto(realm.base + '/dashboard/home');
  const nextCard = second.getByRole('region', { name: 'Learning state could not be checked.' });
  await nextCard.waitFor();
  assert.equal(await nextCard.getByRole('link', { name: 'Start learning', exact: true }).count(), 0);
  await nextCard.getByRole('button', { name: 'Try again' }).click();
  const homeLesson = second.getByRole('region', { name: 'Equivalent Fractions' });
  await homeLesson.getByText('Review', { exact: true }).waitFor();
  // The student's save confirmation is inline, without a disclosure.
  await homeLesson.getByText('Your place is saved to your account.', { exact: true }).waitFor();
  await second.screenshot({ path: join(evidence, 'student-home-saved-lesson.png') });
  await homeLesson.getByRole('link', { name: 'Continue learning', exact: true }).click();
  await second.waitForURL(realm.base + lessonPath + '&step=review');
  record('Student Home retried a failed read and opened the most recently saved lesson view', {
    lessonStep: 'review', exactRoute: true, savedReason: true, screenshot: 'student-home-saved-lesson.png',
  });
  const restoredView = second.getByRole('combobox', { name: 'Lesson steps' });
  await restoredView.waitFor();
  assert.equal(await restoredView.inputValue(), 'review');
  await second.reload();
  await restoredView.waitFor();
  assert.equal(await restoredView.inputValue(), 'review');
  await second.screenshot({ path: join(evidence, 'lesson-position-restored.png') });
  record('Learn resumed the saved Review view in browser B after browser A closed', { revision: resolution.body.resume.revision,
    teachingRevision: position.body.session.revision, staleStatus: stalePosition.status,
    screenshots: ['lesson-position-saved.png', 'lesson-position-restored.png'] });

  await second.getByRole('link', { name: 'Ask about this lesson', exact: true }).click();
  const lessonContext = second.getByRole('region', { name: 'Equivalent Fractions' });
  await lessonContext.getByRole('link', { name: 'Open lesson' }).click();
  await restoredView.waitFor();
  assert.equal(await restoredView.inputValue(), 'review');
  for (const width of [320, 390, 768, 1024, 1440]) {
    await second.setViewportSize({ width, height: 850 });
    await second.getByRole('heading', { name: 'Review', exact: true }).waitFor();
    const responsiveStep = second.getByRole('combobox', { name: 'Lesson steps' });
    if (await responsiveStep.isVisible()) assert.equal(await responsiveStep.inputValue(), 'review');
    else assert.equal(await second.getByRole('group', { name: 'Lesson view' }).getByRole('button', { name: 'Review', exact: true }).getAttribute('aria-pressed'), 'true');
    const geometry = await second.getByRole('region', { name: 'Equivalent Fractions' }).evaluate(panel => ({
      overflow: panel.scrollWidth > panel.clientWidth + 1,
      undersized: Array.from(panel.querySelectorAll('button,a,select')).filter(control => {
        if (control.getClientRects().length === 0) return false;
        const rect = control.getBoundingClientRect();
        return Math.min(rect.width, rect.height) < 44;
      }).map(control => control.textContent.trim()),
    }));
    assert.equal(geometry.overflow, false, 'Lesson panel overflow at ' + width);
    assert.deepEqual(geometry.undersized, [], 'Lesson controls below 44 pixels at ' + width);
  }
  await second.setViewportSize(receipt.browserProfiles[1]);
  record('Ask returned to the exact saved lesson and the lesson controls fit all target widths',
    { widths: [320, 390, 768, 1024, 1440] });

  if (process.argv.includes('--entry-audits')) await runEntryAudits();
  await nextAccountWindow();
  const practicePath = '/api/account/learning/practice?' + new URLSearchParams({ workspaceId });
  assert.deepEqual((await api(second, practicePath, uid)).body.items, []);
  assert.equal((await api(second, practicePath + '&after=invalid', uid)).status, 400);
  assert.equal((await api(second, '/api/account/learning/practice?workspaceId=' + randomUUID(), uid)).status, 404);
  const pins = { version: 1, workspaceId, sourceVersion: 'local-qa-v1', criteriaVersion: 'local-qa-v1' };
  for (let index = 1; index <= 21; index++) {
    const session = await api(second, '/api/account/learning/sessions', uid, {
      ...pins, commandId: randomUUID(), conceptId: 'queue-lesson-' + index,
      provider: 'authored-sample', sourceId: 'sample:practice-queue',
    });
    assert.equal(session.status, 201, session.body.message);
    const path = '/api/account/learning/sessions/' + session.body.sessionId;
    const presented = await api(second, path + '/checks', uid, {
      ...pins, commandId: randomUUID(), expectedRevision: session.body.revision, checkId: 'fraction-check',
      strategy: 'worked_example', validation: 'passed', prompt: 'Which fraction equals one half?',
      options: ['Two quarters', 'One third'], answerIndex: 0,
    });
    assert.equal(presented.status, 201, presented.body.message);
    const assessed = await api(second, path + '/assessments', uid, {
      ...pins, commandId: randomUUID(), expectedRevision: presented.body.revision, checkId: 'fraction-check', selection: 0,
    });
    assert.equal(assessed.body.phase, 'check_passed', assessed.body.message);
  }
  const page = await api(second, practicePath, uid);
  const historyPath = '/api/account/learning/history?' + new URLSearchParams({ workspaceId });
  const recentPage = await api(second, historyPath, uid);
  assert.equal(recentPage.status, 200, recentPage.body.message);
  assert.equal(recentPage.body.items.length, 20);
  assert.equal(recentPage.body.items[0].concept, 'queue-lesson-21');
  const older = await api(second, historyPath + '&after=' + encodeURIComponent(recentPage.body.nextCursor), uid);
  assert.equal(older.status, 200, older.body.message);
  assert.ok(older.body.items.some(row => row.concept === 'queue-lesson-1'));
  const keys = [...recentPage.body.items, ...older.body.items].map(row => row.updatedAt + '~' + row.sessionId);
  assert.deepEqual(keys, [...new Set(keys)].sort().reverse());
  assert.equal((await api(second, historyPath + '&after=invalid', uid)).status, 400);
  assert.equal((await api(second, '/api/account/learning/history?workspaceId=' + randomUUID(), uid)).status, 404);
  record('Learning history paged by saved time across both pages and reopened the saved curriculum topic in Home',
    { firstPage: recentPage.body.items.length, secondPage: older.body.items.length, restrictedWorkspace: 404, serverRendered: true });
  assert.equal(page.body.items.length, 20);
  assert.ok(page.body.nextCursor);
  assert.deepEqual(Object.keys(page.body.items[0]).sort(), ['concept', 'phase', 'sessionId', 'updatedAt']);
  const remainder = await api(second, practicePath + '&after=' + encodeURIComponent(page.body.nextCursor), uid);
  assert.equal(remainder.body.items.length, 1);
  assert.equal(remainder.body.nextCursor, null);
  assert.equal(new Set([...page.body.items, ...remainder.body.items].map(item => item.sessionId)).size, 21);
  await second.goto(realm.base + '/dashboard/home');
  const practiceLink = second.getByRole('link', { name: /Practice due.*At least 20 lessons are ready for review\./ });
  await practiceLink.waitFor();
  assert.equal(await practiceLink.getAttribute('href'), '/dashboard/practice');
  await practiceLink.click();
  await second.waitForURL(realm.base + '/dashboard/practice');
  const queue = second.locator('.v-practice-panel');
  await queue.getByRole('heading', { name: 'Practice due' }).waitFor();
  assert.equal(await queue.getByRole('heading', { name: 'No practice due' }).count(), 0);
  assert.equal(await queue.getByRole('link', { name: 'Continue learning' }).count(), 0);
  assert.equal(await queue.getByRole('link', { name: /^Queue Lesson/ }).count(), 20);
  await queue.getByRole('button', { name: 'Show more' }).click();
  await queue.getByRole('link', { name: /^Queue Lesson 1\b/ }).waitFor();
  assert.equal(await queue.getByRole('link', { name: /^Queue Lesson/ }).count(), 21);
  await second.screenshot({ path: join(evidence, 'server-practice-queue.png') });
  record('Practice displayed all 21 assessed sessions across two server pages', { screenshot: 'server-practice-queue.png' });

  const unfinished = await api(second, '/api/account/learning/sessions', uid, {
    ...pins, commandId: randomUUID(), conceptId: 'equal-parts', provider: 'authored-sample', sourceId: 'sample:draft',
  });
  const unfinishedPath = '/api/account/learning/sessions/' + unfinished.body.sessionId;
  const outstanding = await api(second, unfinishedPath + '/checks', uid, {
    ...pins, commandId: randomUUID(), expectedRevision: unfinished.body.revision, checkId: 'draft-check',
    strategy: 'worked_example', validation: 'passed', prompt: 'Which fractions show the same amount?',
    options: ['One half and two quarters', 'One half and one third'], answerIndex: 0,
  });
  assert.equal(outstanding.status, 201, outstanding.body.message);
  const draftPage = '/dashboard/learn?session=' + unfinished.body.sessionId;
  await second.goto(realm.base + draftPage);
  await second.getByRole('radio', { name: 'One half and one third' }).check();
  await second.getByRole('status').filter({ hasText: 'Saved to your account' }).waitFor();
  const confirmedChoice = await api(second, unfinishedPath + '/resume?' + new URLSearchParams({ workspaceId }), uid);
  assert.deepEqual(confirmedChoice.body.resume?.answerDraft, { checkId: 'draft-check', selection: 1 },
    'The first browser must persist the selection before displaying its confirmation.');
  const independentProfile = await browser.newContext({ viewport: receipt.browserProfiles[0], reducedMotion: 'reduce' });
  const third = observe(await independentProfile.newPage());
  await loginViaUi(third, realm.base, { email, password });
  await third.goto(realm.base + draftPage);
  const restoredChoice = third.getByRole('radio', { name: 'One half and one third' });
  await restoredChoice.waitFor();
  assert.equal(await restoredChoice.isChecked(), true);
  const readDraft = await api(third, unfinishedPath + '/resume?' + new URLSearchParams({ workspaceId }), uid);
  assert.deepEqual(readDraft.body.resume.answerDraft, { checkId: 'draft-check', selection: 1 });
  assert.equal(readDraft.body.session.phase, 'check');
  assert.equal(readDraft.body.session.revision, outstanding.body.revision);
  assert.doesNotMatch(JSON.stringify(readDraft.body), /answerIndex|server_assessment/);
  await third.screenshot({ path: join(evidence, 'restored-answer-draft.png') });
  record('A separate profile restored an unsubmitted check choice without changing its teaching revision', {
    screenshot: 'restored-answer-draft.png', teachingRevision: outstanding.body.revision,
  });
  const submitPath = unfinishedPath + '/resume/assessments';
  const resumeDraftPath = unfinishedPath + '/resume?' + new URLSearchParams({ workspaceId });
  const invalidSubmission = { ...pins, commandId: randomUUID(), expectedRevision: outstanding.body.revision,
    checkId: 'draft-check', selection: 1 };
  assert.equal((await api(third, submitPath, uid, invalidSubmission, { token: false })).status, 403);
  assert.equal((await api(third, submitPath, uid, { ...invalidSubmission, workspaceId: randomUUID() })).status, 404);
  let lostCommand;
  await third.route('**' + submitPath, async route => {
    lostCommand = route.request().postDataJSON();
    const committed = await route.fetch();
    assert.equal(committed.status(), 200);
    await route.abort('failed');
  }, { times: 1 });
  await third.getByRole('button', { name: 'Submit answer' }).click();
  await third.getByRole('alert').filter({ hasText: 'Your submission could not be confirmed.' }).waitFor();
  const committedRead = await api(second, resumeDraftPath, uid);
  assert.equal(committedRead.body.lastAssessment.id, lostCommand.commandId);
  assert.equal(committedRead.body.lastAssessment.passed, false);
  assert.equal(committedRead.body.resume.answerDraft, undefined);
  await third.getByRole('button', { name: 'Retry submission' }).click();
  await third.getByText('That choice did not pass the check.', { exact: true }).waitFor();
  await third.getByRole('heading', { name: 'Understand', exact: true }).waitFor();
  await second.reload();
  await second.getByText('That choice did not pass the check.', { exact: true }).waitFor();
  assert.equal((await api(second, resumeDraftPath, uid)).body.session.revision, outstanding.body.revision + 1);
  assert.equal((await api(second, submitPath, uid, { ...lostCommand, selection: 0 })).status, 409);

  const followUp = await api(second, unfinishedPath + '/checks', uid, {
    ...pins, commandId: randomUUID(), expectedRevision: outstanding.body.revision + 1, checkId: 'second-check',
    strategy: 'visual', validation: 'passed', prompt: 'Which fraction is equivalent to one half?',
    options: ['Two quarters', 'One third'], answerIndex: 0,
  });
  assert.equal(followUp.status, 201, followUp.body.message);
  await third.reload();
  await third.getByRole('radio', { name: 'Two quarters' }).check();
  await third.getByRole('button', { name: 'Submit answer' }).click();
  await third.getByText('You passed the understanding check. Practice is the next step.', { exact: true }).waitFor();
  await third.getByRole('heading', { name: 'Practice', exact: true }).waitFor();
  await second.reload();
  await second.getByText('You passed the understanding check. Practice is the next step.', { exact: true }).waitFor();
  const passedRead = await api(second, resumeDraftPath, uid);
  assert.equal(passedRead.body.session.revision, followUp.body.revision + 1);
  assert.equal(passedRead.body.lastAssessment.passed, true);
  assert.doesNotMatch(JSON.stringify(passedRead.body), /answerIndex|server_assessment/);
  await third.screenshot({ path: join(evidence, 'assessed-learning-result.png') });
  record('Assessment survived response loss and both browser profiles showed the server result', {
    lostResponseReplayed: true, changedPayloadStatus: 409, screenshot: 'assessed-learning-result.png',
  });

  await nextAccountWindow();
  const examplesPath = '/api/account/learning/examples';
  const exampleRequest = { version: 1, commandId: randomUUID(), workspaceId, example: 'cube' };
  assert.equal((await api(second, examplesPath, uid, exampleRequest, { token: false })).status, 403);
  assert.equal((await api(second, examplesPath, uid, { ...exampleRequest, workspaceId: randomUUID() })).status, 404);
  assert.equal((await api(second, examplesPath, uid, { ...exampleRequest, sourceVersion: 'unreviewed' })).status, 400);
  const lookalike = await api(second, '/api/account/learning/sessions', uid, {
    version: 1, commandId: randomUUID(), workspaceId, conceptId: 'sample:cube:concept',
    provider: 'Visionary authored samples', sourceId: 'sample:math', sourceVersion: '2', criteriaVersion: '2',
  });
  assert.equal(lookalike.status, 201);
  const lookalikePath = '/api/account/learning/sessions/' + lookalike.body.sessionId + '/resume';
  assert.equal((await api(second, lookalikePath + '?' + new URLSearchParams({ workspaceId }), uid)).body.session.authoredExample, undefined);
  await second.goto(realm.base + '/dashboard/learn');
  const exampleCommand = { ...exampleRequest, commandId: randomUUID(), example: 'cube' };
  await second.route('**' + examplesPath, async route => {
    const committed = await route.fetch();
    assert.equal(committed.status(), 201);
    await route.fulfill({ status: 503, json: { message: 'The response was interrupted.' } });
  }, { times: 1 });
  assert.equal((await api(second, examplesPath, uid, exampleCommand)).status, 503);
  const replayedExample = await api(second, examplesPath, uid, exampleCommand);
  assert.equal(replayedExample.status, 201);
  const cubeId = replayedExample.body.sessionId;
  const cubeUrl = realm.base + '/dashboard/learn?session=' + encodeURIComponent(cubeId);
  await second.goto(cubeUrl);
  assert.equal(replayedExample.body.concept.sourceId, 'sample:math');
  assert.equal(replayedExample.body.authoredExample, 'cube');
  assert.equal((await api(second, examplesPath, uid, { ...exampleCommand, example: 'fractions' })).status, 409);
  const cubeResume = '/api/account/learning/sessions/' + cubeId + '/resume';
  const cubeRead = cubeResume + '?' + new URLSearchParams({ workspaceId });
  assert.equal((await api(second, '/api/account/learning/sessions/' + cubeId + '/checks', uid, {
    version: 1, commandId: randomUUID(), workspaceId, expectedRevision: 0,
    sourceVersion: '2', criteriaVersion: '2', checkId: 'unreviewed-check',
    strategy: 'worked_example', validation: 'passed', prompt: 'An unreviewed question',
    options: ['Option one', 'Option two'], answerIndex: 0,
  })).status, 400);
  const savePlace = page => page.getByRole('button', { name: 'Save my place' });
  const savedPlace = page => page.getByRole('status').filter({ hasText: 'Saved to your account' });
  const representation = page => page.getByRole('button', { name: 'Concept representation', exact: true });
  await representation(second).click();
  await savePlace(second).click();
  await savedPlace(second).waitFor();
  assert.deepEqual((await api(second, cubeRead, uid)).body.resume.representation, { mode: 'model', size: 3, rotation: 25 });
  await second.getByRole('slider', { name: /^Rotation:/ }).fill('135');
  await second.getByRole('slider', { name: /^Side length:/ }).fill('5');
  assert.equal(await savedPlace(second).count(), 0);
  await savePlace(second).click();
  await savedPlace(second).waitFor();
  const savedCube = await api(second, cubeRead, uid);
  assert.deepEqual(savedCube.body.resume.representation, { mode: 'model', size: 5, rotation: 135 });
  assert.equal(savedCube.body.resume.position.representationOpen, true);
  assert.equal(savedCube.body.session.revision, 0);
  const legacyPosition = { version: 1, commandId: randomUUID(), workspaceId, expectedRevision: savedCube.body.resume.revision,
    expectedTeachingRevision: 0, sourceVersion: '2', criteriaVersion: '2', step: 'explain',
    position: { anchor: 'lesson-view', offset: 0 } };
  assert.equal((await api(second, cubeResume + '/checkpoints', uid, {
    ...legacyPosition, representation: { mode: 'model', size: 5, rotation: 361 },
  })).status, 400);
  const preserved = await api(second, cubeResume + '/checkpoints', uid, legacyPosition);
  assert.equal(preserved.status, 200);
  assert.deepEqual(preserved.body.resume.representation, savedCube.body.resume.representation);
  assert.equal(preserved.body.resume.position.representationOpen, true);
  await third.goto(cubeUrl);
  assert.equal(await representation(third).getAttribute('aria-expanded'), 'true');
  await third.getByRole('img', { name: /Cube with side 5 units, volume 125 cubic units, rotated 135 degrees/ }).waitFor();
  await third.reload();
  await third.getByRole('img', { name: /Cube with side 5 units, volume 125 cubic units, rotated 135 degrees/ }).waitFor();
  await third.screenshot({ path: join(evidence, 'saved-cube-representation.png') });
  await third.getByRole('button', { name: 'Read description' }).click();
  await representation(third).click();
  await savePlace(third).click();
  await savedPlace(third).waitFor();
  await second.reload();
  assert.equal(await representation(second).getAttribute('aria-expanded'), 'false');
  await representation(second).click();
  assert.equal(await second.getByRole('button', { name: 'Read description' }).getAttribute('aria-pressed'), 'true');
  record('A separate browser restored the exact cube rotation, side length, mode and panel', {
    teachingRevision: savedCube.body.session.revision, rotation: 135, sideLength: 5, screenshot: 'saved-cube-representation.png',
  });
  await second.route('**' + cubeResume + '/checkpoints', async route => {
    const committed = await route.fetch();
    assert.equal(committed.status(), 200);
    await route.abort('failed');
  }, { times: 1 });
  await savePlace(second).click();
  const unconfirmedSave = second.getByRole('status').filter({ hasText: 'The save could not be confirmed.' });
  await unconfirmedSave.waitFor();
  assert.equal((await api(third, '/api/account/learning/sessions/' + cubeId + '/cancel', uid, {
    version: 1, commandId: randomUUID(), workspaceId, expectedRevision: 0, sourceVersion: '2', criteriaVersion: '2',
  })).status, 201);
  await second.evaluate(() => {
    window.dispatchEvent(new Event('offline'));
    window.dispatchEvent(new Event('online'));
  });
  await waitForLesson(second, second.getByText('This lesson is closed. Its history stays with your account.', { exact: true }));
  assert.equal(await unconfirmedSave.count(), 0);
  record('A closed example superseded the save retry on another browser', { closed: true });

  const fractions = await api(second, examplesPath, uid, { ...exampleRequest, commandId: randomUUID(), example: 'fractions' });
  assert.equal(fractions.status, 201);
  await second.goto(realm.base + '/dashboard/learn?session=' + encodeURIComponent(fractions.body.sessionId));
  await representation(second).click();
  await second.getByRole('slider', { name: /^Selected equal parts:/ }).fill('6');
  await savePlace(second).click();
  await savedPlace(second).waitFor();
  const fractionsId = new URL(second.url()).searchParams.get('session');
  const fractionsResume = '/api/account/learning/sessions/' + fractionsId + '/resume';
  const fractionsRead = fractionsResume + '?' + new URLSearchParams({ workspaceId });
  const savedPoint = await api(second, fractionsRead, uid);
  assert.equal(savedPoint.body.resume.representation.point, 6);
  assert.equal((await api(second, fractionsResume + '/checkpoints', uid, {
    ...legacyPosition, commandId: randomUUID(), expectedRevision: savedPoint.body.resume.revision,
    representation: { ...savedPoint.body.resume.representation, point: 9 },
  })).status, 400);
  await third.goto(second.url());
  await third.getByRole('img', { name: /Selected value 0\.75/ }).waitFor();
  record('A separate browser restored the saved point on the fractions number line', { point: 6 });

  const practiceFixture = await api(second, examplesPath, uid, { ...exampleRequest, commandId: randomUUID(), example: 'cube', practice: true });
  assert.equal(practiceFixture.status, 201);
  await second.goto(realm.base + '/dashboard/learn?session=' + encodeURIComponent(practiceFixture.body.sessionId));
  const practiceUrl = second.url();
  const practiceId = new URL(practiceUrl).searchParams.get('session');
  const practiceResumePath = '/api/account/learning/sessions/' + practiceId + '/resume';
  const practiceReadPath = practiceResumePath + '?' + new URLSearchParams({ workspaceId });
  const practiceWritePath = practiceResumePath + '/checkpoints';
  await second.getByText('Question 1 of 2', { exact: true }).waitFor();
  await second.getByRole('radio', { name: '25', exact: true }).check();
  await savePlace(second).click();
  await savedPlace(second).waitFor();
  const lessonSteps = second.getByRole('combobox', { name: 'Lesson steps' });
  await lessonSteps.selectOption({ label: 'Understand' });
  await savePlace(second).click();
  await savedPlace(second).waitFor();
  const otherView = await api(second, practiceReadPath, uid);
  const saveAwayFromPractice = await api(second, practiceWritePath, uid, {
    version: 1, commandId: randomUUID(), workspaceId, expectedRevision: otherView.body.resume.revision,
    expectedTeachingRevision: 0, sourceVersion: '2', criteriaVersion: '2', step: 'explain',
    position: { anchor: 'lesson-view', offset: 600 },
  });
  assert.equal(saveAwayFromPractice.status, 200);
  const draftPractice = await api(second, practiceReadPath, uid);
  assert.equal(draftPractice.body.effectiveStep, 'explain');
  assert.equal(draftPractice.body.session.revision, 0);
  assert.deepEqual(draftPractice.body.resume.practice, { round: 0, selection: 0 });
  assert.doesNotMatch(JSON.stringify(draftPractice.body), /answerIndex|"key":/);
  assert.equal(draftPractice.body.practice.explanation, undefined);

  const laterLesson = await api(second, '/api/account/learning/sessions', uid, {
    ...pins, commandId: randomUUID(), conceptId: 'newer-non-practice-lesson', provider: 'authored-sample', sourceId: 'sample:newer',
  });
  assert.equal(laterLesson.status, 201);
  await third.setViewportSize({ width: 390, height: 640 });
  await third.goto(realm.base + '/dashboard/practice');
  await third.getByRole('link', { name: 'Resume practice' }).click();
  await third.waitForURL(practiceUrl + '&step=practice');
  const resumedSelection = third.getByRole('radio', { name: '25', exact: true });
  await resumedSelection.waitFor();
  assert.equal(await resumedSelection.isChecked(), true);
  const practiceScroll = await third.locator('main').evaluate(async element => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return { offset: element.scrollTop, range: element.scrollHeight - element.clientHeight };
  });
  assert.ok(practiceScroll.range > 100 && practiceScroll.offset < 100, 'Practice must not restore the explanation scroll offset.');
  const practiceAction = { version: 1, commandId: randomUUID(), workspaceId, expectedRevision: draftPractice.body.resume.revision,
    expectedTeachingRevision: 0, sourceVersion: '2', criteriaVersion: '2', step: 'practice',
    position: { anchor: 'lesson-view', offset: 0 } };
  assert.equal((await api(third, practiceWritePath, uid, {
    ...practiceAction, practice: { kind: 'next', round: 0 },
  })).status, 409);
  assert.equal((await api(third, practiceWritePath, uid, {
    ...practiceAction, practice: { kind: 'submit', round: 0, selection: 0, passed: true },
  })).status, 400);
  let practiceRetry;
  await third.route('**' + practiceWritePath, async route => {
    practiceRetry = route.request().postDataJSON();
    const committed = await route.fetch();
    assert.equal(committed.status(), 200);
    await route.abort('failed');
  }, { times: 1 });
  await third.getByRole('button', { name: 'Check practice answer' }).click();
  await third.getByRole('button', { name: 'Retry practice action' }).waitFor();
  const assessedPractice = await api(second, practiceReadPath, uid);
  assert.equal(assessedPractice.status, 200, assessedPractice.body.message);
  assert.equal(assessedPractice.body.effectiveStep, 'practice');
  assert.equal(assessedPractice.body.resume.revision, draftPractice.body.resume.revision + 1);
  assert.deepEqual(assessedPractice.body.resume.practice, { round: 0, selection: 0, passed: false });
  assert.match(assessedPractice.body.practice.explanation.en, /5 × 5 × 5 = 125/);
  await second.reload();
  await waitForLesson(second);
  await second.getByText('That answer was incorrect. Your answer is saved.', { exact: true }).waitFor();
  assert.equal((await api(second, practiceWritePath, uid, {
    ...practiceRetry, practice: { ...practiceRetry.practice, selection: 1 },
  })).status, 409);
  await third.getByRole('button', { name: 'Retry practice action' }).click();
  await third.getByText('That answer was incorrect. Your answer is saved.', { exact: true }).waitFor();
  await third.getByRole('button', { name: 'Next question' }).click();
  await third.getByText('Question 2 of 2', { exact: true }).waitFor();
  await second.reload();
  await second.getByText('Question 2 of 2', { exact: true }).waitFor();
  // Wait through the scroll debounce and autosave window on the first phone.
  // Moving focus to the next question must not add a second checkpoint.
  await delay(1000);
  const nextQuestion = await api(second, practiceReadPath, uid);
  assert.equal(nextQuestion.body.resume.revision, assessedPractice.body.resume.revision + 1);
  assert.equal(nextQuestion.body.practice.round, 1);
  await second.getByRole('radio', { name: '6', exact: true }).check();
  await second.getByRole('button', { name: 'Check practice answer' }).click();
  await second.getByText('Correct. Your answer is saved.', { exact: true }).waitFor();
  await second.getByRole('button', { name: 'Finish practice' }).click();
  await second.getByText('Example practice complete.', { exact: true }).waitFor();
  await third.reload();
  await third.getByText('Example practice complete.', { exact: true }).waitFor();
  const completedPractice = await api(third, practiceReadPath, uid);
  assert.equal(completedPractice.body.session.revision, 0);
  assert.deepEqual(completedPractice.body.resume.practice, { round: 2 });
  assert.equal((await api(second, practicePath, uid)).body.currentPractice, undefined);
  record('Practice restored the draft, graded answer, next round and completion across profiles', {
    gradingReplayed: true, teachingRevision: completedPractice.body.session.revision, rounds: 2,
  });

  for (const ordering of ['closed-before-readback', 'closed-during-readback', 'revoked-during-readback']) {
    const delayedRead = ordering !== 'closed-before-readback';
    const revokeAccess = ordering === 'revoked-during-readback';
    const closingSession = await api(second, '/api/account/learning/sessions', uid, {
      ...pins, commandId: randomUUID(), conceptId: 'fractions-on-a-number-line',
      provider: 'authored-sample', sourceId: 'sample:assessment-cancel',
    });
    assert.equal(closingSession.status, 201, closingSession.body.message);
    const closingPath = '/api/account/learning/sessions/' + closingSession.body.sessionId;
    const closingCheck = await api(second, closingPath + '/checks', uid, {
      ...pins, commandId: randomUUID(), expectedRevision: closingSession.body.revision, checkId: 'number-line-check',
      strategy: 'worked_example', validation: 'passed', prompt: 'What marks the midpoint between zero and one?',
      options: ['One half', 'One third'], answerIndex: 0,
    });
    assert.equal(closingCheck.status, 201, closingCheck.body.message);
    await third.goto(realm.base + '/dashboard/learn?session=' + closingSession.body.sessionId);
    await waitForLesson(third);
    await third.getByRole('radio', { name: 'One half', exact: true }).check();
    await third.route('**' + closingPath + '/resume/assessments', async route => {
      const committed = await route.fetch();
      assert.equal(committed.status(), 200);
      await route.abort('failed');
    }, { times: 1 });
    await third.getByRole('button', { name: 'Submit answer' }).click();
    const assessmentAlert = third.getByRole('alert').filter({ hasText: 'Your submission could not be confirmed.' });
    await assessmentAlert.waitFor();
    const retryAssessment = third.getByRole('button', { name: 'Retry submission' });
    const terminalState = revokeAccess
      ? third.getByRole('heading', { name: 'Can’t open this lesson', exact: true })
      : third.getByText('This lesson is closed. Its history stays with your account.', { exact: true });
    const releaseReadback = Promise.withResolvers();
    const completedReadback = Promise.withResolvers();
    const readbackUrl = realm.base + closingPath + '/resume?' + new URLSearchParams({ workspaceId });
    try {
      if (delayedRead) {
        const captured = Promise.withResolvers();
        await third.route(url => url.href === readbackUrl, async route => {
          const beforeCancellation = await route.fetch();
          captured.resolve(await beforeCancellation.json());
          await releaseReadback.promise;
          await route.fulfill({ response: beforeCancellation });
          completedReadback.resolve();
        }, { times: 1 });
        await retryAssessment.click();
        const timeout = AbortSignal.timeout(10_000);
        const snapshot = await Promise.race([captured.promise, new Promise((_, reject) => {
          timeout.addEventListener('abort', () => reject(timeout.reason), { once: true });
        })]);
        assert.equal(snapshot.session.status, 'active');
        assert.equal(snapshot.lastAssessment.passed, true);
      }
      if (revokeAccess) {
        await realm.f.db.workspaceMembership.delete({ where: { uid_workspaceId: { uid, workspaceId } } });
      } else {
        const cancelled = await api(second, closingPath + '/cancel', uid, {
          ...pins, commandId: randomUUID(), expectedRevision: closingCheck.body.revision + 1,
        });
        assert.equal(cancelled.status, 201, cancelled.body.message);
        assert.equal(cancelled.body.revision, closingCheck.body.revision + 1);
      }
      if (delayedRead) {
        const refreshed = third.waitForResponse(response => response.url() === readbackUrl, { timeout: 10_000 });
        await third.evaluate(() => window.dispatchEvent(new Event('offline')));
        await third.evaluate(() => window.dispatchEvent(new Event('online')));
        assert.equal((await refreshed).status(), revokeAccess ? 404 : 200);
        await terminalState.waitFor();
        releaseReadback.resolve();
        await completedReadback.promise;
        if (revokeAccess) {
          await third.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        } else {
          await third.getByRole('heading', { level: 2 }).and(third.locator('#resume-view-title:focus')).waitFor();
        }
      } else {
        await retryAssessment.click();
        await terminalState.waitFor();
      }
      assert.equal(await terminalState.isVisible(), true);
    } finally {
      releaseReadback.resolve();
    }
    assert.equal(await retryAssessment.count(), 0);
    assert.equal(await assessmentAlert.count(), 0);
    record('Assessment replay respected the server’s current lesson state and access', { ordering });
  }
  await independentProfile.close();

  const revoked = await api(second, activity, uid);
  assert.equal(revoked.status, 404);
  assert.equal((await api(second, lessonReadPath, uid)).status, 404);
  assert.equal((await api(second, nextPath, uid)).status, 404);
  const afterRevocation = await second.request.get(productBuildUrl.href, { headers: { Accept: 'text/html' } });
  assert.match(afterRevocation.headers()['cache-control'], /no-store/);
  assert.ok(!(await afterRevocation.text()).includes(workingText), 'Revoked workspace data must disappear from the document and hydration state.');
  assert.equal((await api(second, practicePath, uid)).status, 404);
  assert.equal((await api(second, submitPath, uid, lostCommand)).status, 404);
  assert.equal((await api(second, examplesPath, uid, exampleCommand)).status, 404);
  record('Completion readback and membership revocation', { revision: complete.body.revision, revokedStatus: revoked.status });
  receipt.apiContinuityPassed = true;
  receipt.passed = process.exitCode !== 1;
} catch (error) {
  const pages = browser?.contexts().flatMap(context => context.pages()) ?? [];
  const screens = await Promise.all(pages.map(async (page, index) => {
    const screenshot = 'failure-' + index + '.png';
    await page.screenshot({ path: join(evidence, screenshot), timeout: 3000 }).catch(() => {});
    return { path: new URL(page.url()).pathname, screenshot,
      messages: (await page.locator('h1,h2,[role="status"],[role="alert"]').allTextContents()).filter(Boolean).slice(0, 8) };
  }));
  record('Browser journey stopped', { recentHttpErrors, screens });
  throw error;
} finally {
  await browser?.close();
  await realm?.close();
  await writeFile(join(evidence, 'receipt.json'), JSON.stringify(receipt, null, 2) + '\n');
  console.log('Evidence:', join(evidence, 'receipt.json'));
}
