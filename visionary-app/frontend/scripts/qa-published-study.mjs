import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright-core';
import { startCurriculumRealm } from './curriculum-realm.mjs';
import { liveIdentity, loginViaUi } from './qa-session.mjs';
import { verifyStudyTutor } from './qa-study-tutor.mjs';
import { adaptiveStudyQuestions, verifyAdaptivePractice } from './qa-study-practice.mjs';
import { verifyStudyVoice } from './qa-study-voice.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const databaseUrl = process.env.DATA_TEST_DATABASE_URL;
assert.ok(databaseUrl, 'Use the disposable PostgreSQL database.');
const evidence = await mkdtemp(join(tmpdir(), 'visionary-published-study-'));
const commit = process.env.VISIONARY_STUDY_QA_COMMIT ?? execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
assert.match(commit, /^[a-f0-9]{40}$/);
const report = { sourceCommit: commit, environment: 'disposable PostgreSQL and Firebase emulators', checks: [] };
const note = message => { report.checks.push(message); console.log(message); };
const title = 'Introduction to Rational Numbers';
const explanation = 'A rational number can be written as a ratio of two integers with a nonzero denominator.';
const checkPrompt = 'Which ratio equals 0.75?';
const practicePrompt = 'Which ratio equals 0.2?';
const practiceChoice = '1/5';
const practiceFeedback = 'The decimal 0.2 is two tenths, which simplifies to one fifth.';
const offset = Number(process.env.STUDY_QA_OFFSET ?? 0);
assert.ok(Number.isSafeInteger(offset) && offset >= 0 && offset < 1000);
const desktop = { width: 1440, height: 960 };
const phone = { width: 390, height: 844 };
const checkTutor = process.env.VISIONARY_STUDY_QA_TUTOR === 'true';
const checkPractice = process.env.VISIONARY_STUDY_QA_PRACTICE === 'true';
const checkVoice = process.env.VISIONARY_STUDY_QA_VOICE === 'true';
let realm, browser;

async function publish(revision) {
  const release = structuredClone(realm.bundles.get('cbse-secondary-2026-27.json').releases[0]);
  release.id = 'cbse-class9-study-qa-r' + revision;
  release.revision = revision;
  const topics = release.subjects.flatMap(subject => subject.books).flatMap(book => book.chapters).flatMap(chapter => chapter.topics);
  const topic = topics.find(item => item.title === title);
  assert.ok(topic);
  topic.study = {
    version: 1, answerKeySalt: randomBytes(32).toString('hex'), reviewReference: 'disposable-study-fixture',
    sourceSection: 'Number Systems', explanation: [explanation],
    checks: [{
      id: 'check-decimal', strategy: 'worked_example', prompt: checkPrompt, options: ['3/4', '7/5', '3/8'],
      answerIndex: 0, feedback: 'Seventy-five hundredths simplifies to three quarters.',
    }],
    practice: [{
      id: 'practice-decimal', prompt: practicePrompt, options: ['1/2', practiceChoice, '1/20'],
      answerIndex: 1, feedback: practiceFeedback,
    }],
  };
  if (checkPractice) {
    topic.study.practice = adaptiveStudyQuestions(topic.study.practice[0]);
    const untouched = topics.find(item => item !== topic);
    assert.ok(untouched);
    untouched.study = { ...structuredClone(topic.study), answerKeySalt: randomBytes(32).toString('hex') };
  }
  const normalized = await realm.importCurriculumBundle(realm.f.db, { schemaVersion: 1, releases: [release] });
  return normalized.releases[0].subjects.flatMap(subject => subject.books).flatMap(book => book.chapters)
    .flatMap(chapter => chapter.topics).find(item => item.title === title).dbId;
}

async function login(learn, viewport) {
  const context = await browser.newContext({ viewport, reducedMotion: 'reduce' });
  if (checkVoice) {
    await context.grantPermissions(['microphone'], { origin: realm.base });
    await context.addInitScript(() => {
      window.voiceQaTracks = [];
      if (navigator.mediaDevices?.getUserMedia) {
        const getUserMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
        navigator.mediaDevices.getUserMedia = async options => {
          const stream = await getUserMedia(options);
          window.voiceQaTracks.push(...stream.getTracks());
          return stream;
        };
      }
    });
  }
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  await loginViaUi(page, realm.base, learn);
  return page;
}

async function onboard(page) {
  await page.getByRole('button', { name: /I am a Learner/ }).click();
  const next = page.getByRole('button', { name: 'Continue', exact: true }).last();
  await next.click();
  await page.getByLabel('What should we call you?').fill('Study learner');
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
  const skip = page.getByRole('button', { name: 'Skip introduction' });
  await page.waitForFunction(() => Boolean(document.querySelector('.workspace-shell')));
  for (let attempt = 0; attempt < 48; attempt += 1) {
    const identity = await liveIdentity(page);
    if (identity?.personId && identity.workspaceId) {
      if (await skip.isVisible()) await skip.click();
      return identity;
    }
    await delay(250);
  }
  throw new Error('The test learner’s personal workspace did not become available.');
}

async function read(page, route, identity) {
  const response = await page.request.get(realm.base + route, {
    headers: { Accept: 'application/json', 'X-Visionary-Account': identity.personId },
  });
  return { status: response.status(), body: await response.json() };
}

async function document(page, route, expected) {
  const response = await page.request.get('http://127.0.0.1:' + realm.apiPort + route);
  assert.equal(response.status(), 200);
  assert.match(response.headers()['cache-control'], /private, no-store/);
  const html = await response.text();
  assert.ok(html.includes(expected));
  assert.doesNotMatch(html, /answerIndex|answerKeySalt|disposable-study-fixture/);
  return html;
}

try {
  process.env.DATA_CONTINUITY_ENABLED = 'true';
  process.env.DATA_LESSON_TUTOR_ENABLED = checkTutor || checkVoice ? 'true' : 'false';
  process.env.DATA_ADAPTIVE_PRACTICE_ENABLED = checkPractice ? 'true' : 'false';
  if (checkVoice) Object.assign(process.env, {
    DATA_LIVE_VOICE_ENABLED: 'true', DATA_GUIDE_ENABLED: 'true', DATA_GUIDE_RUNS_ENABLED: 'true',
  });
  realm = await startCurriculumRealm({ root, workDir: evidence, databaseUrl, note,
    config: { base: 'http://127.0.0.1:' + (4296 + offset), apiPort: 3096 + offset,
      authHost: '127.0.0.1:' + (59396 + offset), firestoreHost: '127.0.0.1:' + (58396 + offset),
      hubPort: 44396 + offset, isolatedFrontendBuild: true, productionDocumentsCommit: commit, liveVoice: checkVoice } });
  const topicId = await publish(3);
  const identity = { email: randomUUID() + '@example.test', password: 'Study-' + randomBytes(16).toString('hex') };
  await realm.admin.createUser({ ...identity, emailVerified: true });
  browser = await chromium.launch({ channel: 'msedge', headless: true,
    args: ['--no-proxy-server', ...(checkVoice ? ['--use-fake-device-for-media-stream'] : [])] });
  let first = await login(identity, desktop);
  const me = await onboard(first);
  const scope = new URLSearchParams({ workspaceId: me.workspaceId });
  const nodeRoute = '/dashboard/learn?' + new URLSearchParams({ node: topicId });
  await first.goto(realm.base + nodeRoute);
  await first.getByRole('button', { name: 'Open study session' }).click();
  await first.waitForURL(/\?session=/);
  const sessionId = new URL(first.url()).searchParams.get('session');
  const lesson = '/dashboard/learn?' + new URLSearchParams({ session: sessionId });
  const api = '/api/account/learning/sessions/' + sessionId + '/resume?' + scope;
  await first.getByText(explanation, { exact: true }).waitFor();
  await document(first, lesson, explanation);
  const outline = await read(first, '/api/account/learning/curriculum/node?' + new URLSearchParams({ workspaceId: me.workspaceId, id: topicId }), me);
  assert.equal(outline.status, 200);
  assert.doesNotMatch(JSON.stringify(outline.body), /answerIndex|answerKeySalt|Which ratio/);
  if (checkTutor) {
    first = await verifyStudyTutor({ realm, first, login, identity, phone, me, lesson, api, read, document, note, evidence });
  }
  if (checkVoice) {
    first = await verifyStudyVoice({ realm, first, login, identity, desktop, phone, me, lesson, api, read, document, note, evidence });
  }
  if (!checkTutor && !checkVoice) {
    await first.setViewportSize(phone);
    await first.getByText('Voice is unavailable right now.', { exact: true }).waitFor();
    await first.getByRole('button', { name: 'Ask a doubt', exact: true }).click();
    const field = first.getByRole('textbox', { name: 'Your question' });
    await field.waitFor();
    const question = 'How can I tell if two fractions are equal?';
    const persisted = first.waitForResponse(response => response.request().method() === 'POST' &&
      new URL(response.url()).pathname.endsWith('/doubt') && response.ok());
    await field.fill(question);
    await persisted;
    assert.equal((await read(first, api, me)).body.tutor.doubt.question, question);
    await first.reload();
    await field.waitFor();
    assert.equal(await field.inputValue(), question);
    assert.equal(await first.getByRole('button', { name: 'Send to tutor' }).count(), 0);
    await first.screenshot({ path: join(evidence, 'lesson-question-saved-phone.png') });
    await first.getByRole('button', { name: 'Return to lesson' }).click();
    const steps = first.getByRole('combobox', { name: 'Lesson steps' });
    await steps.waitFor();
    assert.equal(await steps.inputValue(), 'explain');
    // In enlarged text, an absolutely positioned hidden label must stay in
    // the reader. Document scroll would move the workspace header offscreen.
    const source = first.getByRole('link', { name: /Read official source.*Opens in a new tab/i });
    await source.waitFor();
    const overflow = await source.evaluate(link => {
      const root = document.documentElement;
      const previous = root.style.fontSize;
      try {
        root.style.fontSize = '200%';
        link.scrollIntoView({ block: 'start', behavior: 'instant' });
        return { extra: root.scrollHeight - root.clientHeight, scroll: window.scrollY };
      } finally {
        root.style.fontSize = previous;
      }
    });
    assert.deepEqual(overflow, { extra: 0, scroll: 0 }, 'Source hints must not move the page outside the lesson reader.');
    await steps.selectOption({ label: 'Check' });
    await first.getByRole('group', { name: checkPrompt }).waitFor();
    assert.equal(await steps.inputValue(), 'check');
    await first.setViewportSize(desktop);
    note('The saved question survived reload without a model request. The compact picker returned to the lesson and opened Check.');
  } else {
    await first.getByRole('button', { name: 'Check', exact: true }).click();
  }
  await first.getByRole('group', { name: checkPrompt }).waitFor();
  await first.getByRole('radio', { name: '3/4', exact: true }).check();
  await first.getByText('Saved to your account', { exact: true }).waitFor();
  assert.equal((await read(first, api, me)).body.resume.answerDraft.selection, 0);
  await first.context().close();

  const second = await login(identity, phone);
  await second.goto(realm.base + lesson);
  const check = second.getByRole('radio', { name: '3/4', exact: true });
  await check.waitFor();
  assert.equal(await check.isChecked(), true);
  assert.match(await document(second, lesson, checkPrompt), /<input[^>]+type="radio"[^>]+checked/);
  await second.screenshot({ path: join(evidence, 'check-restored-phone.png') });
  note('A new sign-in restored the checked radio from the server-rendered document after the first browser closed.');

  await second.context().setOffline(true);
  await second.locator('button:disabled', { hasText: 'Save my place' }).waitFor({ timeout: 8000 });
  assert.equal(await check.isChecked(), true);
  assert.equal(await check.isEnabled(), false);
  assert.equal(await second.getByText('Saved to your account', { exact: true }).count(), 0);
  await second.screenshot({ path: join(evidence, 'check-read-only-offline.png') });
  const reconnectStarted = Promise.withResolvers();
  const releaseReconnect = Promise.withResolvers();
  await second.route('**' + api, async route => {
    reconnectStarted.resolve();
    await releaseReconnect.promise;
    await route.continue();
  }, { times: 1 });
  const freshRead = second.waitForResponse(response => response.url() === realm.base + api && response.request().method() === 'GET');
  try {
    await second.context().setOffline(false);
    await Promise.race([reconnectStarted.promise, delay(8000).then(() => { throw Error('No server read after reconnect.'); })]);
    assert.equal(await check.isEnabled(), false);
    assert.equal(await second.getByRole('button', { name: 'Submit answer', exact: true }).isEnabled(), false);
  } finally {
    releaseReconnect.resolve();
  }
  const reconnected = await freshRead;
  assert.equal(reconnected.status(), 200);
  const reconnectRequestId = reconnected.headers()['x-request-id'];
  assert.match(reconnectRequestId, /^[a-f0-9-]{36}$/);
  await second.locator('input[type="radio"]:checked:enabled').waitFor();
  assert.equal(await check.isEnabled(), true);
  report.lessonReconnect = { viewport: phone, requestId: reconnectRequestId, revision: (await reconnected.json()).resume.revision,
    screenshot: 'check-read-only-offline.png' };
  note('Going offline held the last confirmed choice read-only and required a fresh server response to enable editing.');

  const grader = await login(identity, desktop);
  await grader.goto(realm.base + lesson);
  await grader.getByRole('radio', { name: '3/4', exact: true }).waitFor();
  // Let the other sign-in grade while the phone's draft is still waiting for autosave.
  await second.clock.install();
  await second.clock.pauseAt(await second.evaluate(() => Date.now() + 100));
  const unsaved = second.getByRole('radio', { name: '7/5', exact: true });
  await unsaved.evaluate(input => input.click());
  assert.equal(await unsaved.isChecked(), true);
  const beforeAssessment = (await read(second, api, me)).body;
  assert.equal(beforeAssessment.resume.answerDraft.selection, 0);
  await grader.getByRole('button', { name: 'Submit answer', exact: true }).click();
  await grader.getByRole('group', { name: practicePrompt }).waitFor();

  const refreshed = second.waitForResponse(response => response.url() === realm.base + api && response.request().method() === 'GET');
  await second.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
  const refreshedResponse = await refreshed;
  assert.equal(refreshedResponse.status(), 200);
  const graded = await refreshedResponse.json();
  assert.equal(graded.lastAssessment.passed, true);
  await grader.getByText('Check passed', { exact: true }).waitFor();
  assert.equal(await grader.getByText('That choice did not pass the check.', { exact: true }).count(), 0);
  note('The assessment status agrees with the successful server grade.');
  const requestId = refreshedResponse.headers()['x-request-id'];
  assert.match(requestId, /^[a-f0-9-]{36}$/);
  await second.clock.resume();

  const preserved = second.getByRole('group', { name: 'Your unsaved answer' });
  await preserved.waitFor({ timeout: 8000 });
  assert.match(await preserved.innerText(), /Which ratio equals 0\.75\?[\s\S]*7\/5/);
  assert.equal(await second.getByRole('button', { name: 'Submit answer', exact: true }).count(), 0);
  assert.equal(await second.getByRole('button', { name: 'Keep this view', exact: true }).count(), 0);
  assert.equal(await second.getByText('Saved to your account', { exact: true }).count(), 0);
  assert.equal(await second.evaluate(() => window.dispatchEvent(new Event('beforeunload', { cancelable: true }))), false);
  await second.screenshot({ path: join(evidence, 'unsaved-check-conflict-phone.png') });
  await second.getByRole('button', { name: 'Load saved place', exact: true }).click();
  await preserved.waitFor({ state: 'hidden' });
  await second.getByRole('group', { name: practicePrompt }).waitFor();
  let saved = (await read(second, api, me)).body;
  assert.equal(saved.resume.revision, graded.resume.revision);
  assert.equal(saved.lastAssessment.id, graded.lastAssessment.id);
  report.answerConflict = { readerViewport: phone, writerViewport: desktop, requestId,
    beforeRevision: beforeAssessment.resume.revision, gradedRevision: graded.resume.revision,
    resolvedRevision: saved.resume.revision, screenshot: 'unsaved-check-conflict-phone.png' };
  await grader.context().close();
  note('A same-account assessment on the server preserved the phone’s unsaved answer and left the confirmed assessment unchanged after conflict resolution.');
  assert.equal(saved.lastAssessment.passed, true);
  assert.equal(saved.resume.answerDraft, undefined);
  assert.equal(saved.practice.explanation, undefined);

  let third;
  if (checkPractice) {
    third = await verifyAdaptivePractice({ realm, page: second, login, onboard, identity, phone, desktop, me, lesson, api, topicId,
      title, firstPrompt: practicePrompt, read, document, evidence, note });
  } else {
    await second.goto(realm.base + '/dashboard/practice');
    const queueItem = second.getByRole('region', { name: 'Practice due' }).getByRole('link', { name: new RegExp(title) });
    await queueItem.waitFor();
    assert.equal(await queueItem.getAttribute('href'), lesson + '&step=practice');
    const practice = second.locator('.v-practice-panel, .v-practice-tracks');
    assert.equal(await practice.getByRole('link', { name: new RegExp(title) }).count(), 1);
    assert.equal(await practice.getByRole('heading', { name: 'No practice due' }).count(), 0);
    await second.screenshot({ path: join(evidence, 'practice-due-phone.png') });
    assert.match(await queueItem.innerText(), /Mathematics.*Question 1 of 1/s);
    assert.match(await document(second, '/dashboard/practice', title), /Question 1 of 1/);
    await queueItem.click();
    await second.getByRole('radio', { name: practiceChoice, exact: true }).check();
    await second.getByText('Saved to your account', { exact: true }).waitFor();
    assert.equal((await read(second, api, me)).body.practice.selection, 1);
    await second.context().close();

    third = await login(identity, desktop);
    await third.goto(realm.base + lesson);
    const answer = third.getByRole('radio', { name: practiceChoice, exact: true });
    await answer.waitFor();
    assert.equal(await answer.isChecked(), true);
    await document(third, lesson, practicePrompt);
    await third.getByRole('button', { name: 'Check practice answer' }).click();
    await third.getByText(practiceFeedback, { exact: true }).waitFor();
    await third.screenshot({ path: join(evidence, 'practice-feedback-desktop.png') });
    await third.getByRole('button', { name: 'Finish practice' }).click();
    await third.getByText('Practice complete.', { exact: true }).waitFor();
    saved = (await read(third, api, me)).body;
    assert.equal(saved.practice.question, null);
    assert.doesNotMatch(JSON.stringify(saved), /answerIndex|answerKeySalt/);
    const queue = await read(third, '/api/account/learning/practice?' + scope, me);
    assert.equal(queue.status, 200);
    assert.ok(!queue.body.items.some(item => item.sessionId === sessionId));
    await third.goto(realm.base + '/dashboard/practice');
    await third.getByRole('heading', { name: 'No practice due' }).waitFor();
    const finished = third.getByRole('region', { name: 'Practice tracks' }).getByRole('link', { name: new RegExp(title) });
    await finished.waitFor();
    assert.match(await finished.innerText(), /Completed.*Next review on/s);
    assert.equal(await finished.getAttribute('href'), lesson + '&step=practice');
    await third.screenshot({ path: join(evidence, 'practice-scheduled-desktop.png') });
    note('The completed track kept its lesson and next review date without a duplicate due row.');
    note('The topic entered the server practice queue, reopened the saved choice after sign-in, and left the queue after confirmed completion.');
  }

  await publish(4);
  const retired = await read(third, api, me);
  assert.equal(retired.status, 409);
  assert.equal(retired.body.code, 'curriculum_source_changed');
  note('A newer edition closed access to the earlier learning flow with an explicit source conflict.');
  report.passed = true;
} finally {
  await browser?.close();
  await realm?.close();
  await writeFile(join(evidence, 'release-evidence.json'), JSON.stringify(report, null, 2));
  console.log('Evidence directory', evidence);
}
