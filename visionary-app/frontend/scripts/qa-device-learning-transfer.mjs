import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { liveIdentity, loginViaUi } from './qa-session.mjs';
import { startCurriculumRealm } from './curriculum-realm.mjs';
import backendFixture from '../../backend/tests/contracts/data-01/postgres-fixture.cjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const databaseUrl = process.env.DATA_TEST_DATABASE_URL;
assert.ok(databaseUrl, 'Use the disposable PostgreSQL database.');
const evidence = await mkdtemp(join(tmpdir(), 'visionary-learning-transfer-'));
const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
const result = { commit, environment: 'disposable PostgreSQL and Firebase emulators', steps: [], screenshots: [], passed: false };
const password = 'Transfer-' + randomBytes(16).toString('hex');
const draftTitle = 'Fractions lesson draft';
const migrationPrefix = '/api/account/migration/local';
const snapshotKey = 'visionary_learning_pipeline_v1';
const workspaceKey = 'visionary_workspace_v2';
const transferHeading = /^Move (?:(?:lessons|drafts)|saved work) from this device$/;
const reviewAction = /^Review device (?:lessons|drafts|records)$/;
const scope = workspaceId => '?' + new URLSearchParams({ workspaceId });
const record = step => { result.steps.push(step); console.log(step); };
const continuityEvents = new Map();
const capturedEvents = [];
let realm, browser, first, second;

function expectContinuity(response, event, route) {
  assert.match(response.requestId, /^[a-f0-9-]{36}$/);
  const observed = continuityEvents.get(response.requestId);
  assert.ok(observed, event + ' should share the HTTP response reference');
  assert.ok(Number.isSafeInteger(observed.latencyMs) && observed.latencyMs >= 0);
  assert.deepEqual(observed, { event, route, requestId: response.requestId, status: response.status, latencyMs: observed.latencyMs });
  capturedEvents.push(observed);
}

async function api(page, path, uid, body) {
  return page.evaluate(async ({ path, uid, body }) => {
    const headers = { Accept: 'application/json', 'X-Visionary-Account': uid };
    if (body) {
      const token = await fetch('/api/auth/csrf', { cache: 'no-store' }).then(response => response.json());
      headers['X-CSRF-Token'] = token.token;
      headers['Content-Type'] = 'application/json';
    }
    const response = await fetch(path, { method: body ? 'POST' : 'GET', headers, cache: 'no-store',
      ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: response.status, requestId: response.headers.get('x-request-id'), body: await response.json() };
  }, { path, uid, body });
}

async function onboard(page, name) {
  const learner = page.getByRole('button', { name: /I am a Learner/ });
  await learner.click();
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
  await page.locator('.workspace-shell').waitFor();
  const identity = await workspaceReady(page);
  const skip = page.getByRole('button', { name: 'Skip introduction' });
  if (await skip.isVisible()) await skip.click();
  return identity;
}

async function workspaceReady(page) {
  for (let attempt = 0; attempt < 48; attempt++) {
    const identity = await liveIdentity(page);
    if (identity?.personId && identity.workspaceId) return identity;
    await delay(250);
  }
  throw Error('The personal workspace did not become ready.');
}

async function capture(page, name) {
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: join(evidence, name) });
  result.screenshots.push(name);
}

async function checkLayout(page, panel, restore) {
  const widths = [320, 390, 768, 1024, 1440];
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    const layout = await panel.evaluate(element => {
      const bounds = element.getBoundingClientRect();
      const scroll = element.scrollWidth > element.clientWidth + 1;
      const targets = [...element.querySelectorAll('button:not(:disabled), a.v-button, summary, label:has(input[type=radio])')]
        .filter(control => control.getClientRects().length > 0)
        .filter(control => Math.min(control.getBoundingClientRect().width, control.getBoundingClientRect().height) < 44)
        .map(control => control.textContent.trim());
      return { overflow: scroll || bounds.left < 0 || bounds.right > window.innerWidth + 1, targets };
    });
    assert.deepEqual(layout, { overflow: false, targets: [] }, 'Control layout at ' + width + 'px');
  }
  await page.setViewportSize(restore);
  return widths;
}

async function narrowPrivileges(f) {
  const { checkLocalMigrationAccess } = backendFixture.req('./dist/src/platform/production-readiness.js');
  const name = '"' + f.schema + '"';
  const role = '"' + f.runtimeRole + '"';
  const tables = ['local_migrations', 'local_migration_batches', 'local_migration_items'].map(table => name + '.' + table);
  await f.admin.$executeRawUnsafe('REVOKE ALL ON ' + tables.join(', ') + ' FROM ' + role);
  await f.admin.$executeRawUnsafe('REVOKE INSERT ON ' + name + '.audit_events FROM ' + role);
  const grants = await readFile(join(root, 'infrastructure/gcp/local-migration/grants.sql'), 'utf8');
  for (const statement of grants.replace(/^--.*$/gm, '').split(';').filter(part => part.trim())) {
    await f.admin.$executeRawUnsafe(statement.replaceAll('product.', name + '.').replaceAll('WORKSPACE_ROLE', role));
  }
  await f.runtime.$transaction(checkLocalMigrationAccess);
  await f.admin.$executeRawUnsafe('REVOKE UPDATE ("appliedAt") ON ' + tables[1] + ' FROM ' + role);
  await assert.rejects(f.runtime.$transaction(checkLocalMigrationAccess), /Device transfer is unavailable/);
  await f.admin.$executeRawUnsafe('GRANT UPDATE ("appliedAt") ON ' + tables[1] + ' TO ' + role);
  record('Readiness requires the ledger grants and rejects a missing update column');
}

async function recoverSavedBuild({ uid, workspaceId, sourceWorkspaceId, foreignWorkspaceId, stranger, isolated }) {
  const title = 'Rainwater field report';
  const older = Array.from({ length: 31 }, (_, index) => ({
    body: index === 0 ? 'Earlier field notes for the rainwater report.' : 'Field observation ' + (index + 1),
    at: new Date(Date.UTC(2026, 8, index + 1, 10)).toISOString(),
  }));
  const project = { id: 'rainwater-report', title, body: 'Saved rainfall data and conclusions.', status: 'in-progress',
    visibility: 'private', sharedWith: [], milestones: [true, true, false], updatedAt: '2026-11-02T10:12:13.000Z', versions: older.toReversed() };
  const foreign = { ...project, id: 'foreign-report', title: 'Another learner’s private report' };
  const retained = { ...project, id: 'unclear-report', title: 'Unmatched report format', ownerOverride: stranger.personId };
  const storage = await first.evaluate(({ key, sourceWorkspaceId, foreignWorkspaceId, project, retained, foreign }) => {
    const snapshot = JSON.parse(localStorage.getItem(key));
    snapshot.data[sourceWorkspaceId] = { artifacts: [project, retained] };
    snapshot.data[foreignWorkspaceId] = { artifacts: [foreign] };
    localStorage.removeItem('visionary_artifact_editor_v1');
    const raw = JSON.stringify(snapshot);
    localStorage.setItem(key, raw);
    return raw;
  }, { key: workspaceKey, sourceWorkspaceId, foreignWorkspaceId, project, retained, foreign });
  await first.goto(realm.base + '/dashboard/settings');
  const panel = first.getByRole('region', { name: transferHeading });
  const preview = migrationPrefix + '/project-preview?' + new URLSearchParams({ workspaceId, artifacts: project.id });
  const previewResponse = first.waitForResponse(response => response.url().endsWith(preview));
  await panel.getByRole('button', { name: reviewAction }).click();
  await panel.getByText('Includes 31 earlier saved text versions.', { exact: true }).waitFor();
  await panel.getByText('One Build project needs a separate review and will stay on this device.', { exact: true }).waitFor();
  assert.equal(await panel.getByText(foreign.title, { exact: true }).count(), 0);
  assert.deepEqual(await (await previewResponse).json(), {
    version: 1, uid, workspaceId, projects: [{ id: project.id, earlierEditor: false, saved: null }],
  });
  assert.equal((await api(isolated, preview, stranger.personId)).status, 404);
  assert.equal(await first.evaluate(key => localStorage.getItem(key), workspaceKey), storage);
  await capture(first, 'saved-build-review.png');

  let batch;
  await first.route('**' + migrationPrefix + '/*/batches', async route => {
    const response = await route.fetch();
    batch = { path: new URL(route.request().url()).pathname, status: response.status(),
      body: route.request().postDataJSON(), result: await response.json() };
    await route.fulfill({ response });
  }, { times: 1 });
  let commitResponse;
  await first.route('**' + migrationPrefix + '/*/commit', async route => {
    const response = await route.fetch();
    commitResponse = { status: response.status(), result: await response.json() };
    await route.abort('failed');
  }, { times: 1 });
  await panel.getByRole('button', { name: 'Move reviewed records' }).click();
  await panel.getByRole('alert').filter({ hasText: /interrupted/ }).waitFor();
  assert.equal(batch?.status, 200, JSON.stringify(batch?.result?.message));
  assert.equal(commitResponse?.status, 200, JSON.stringify(commitResponse?.result?.message));
  const copy = batch.body.records.projectDrafts[0];
  assert.equal(copy.id, 'saved-project:' + project.id);
  assert.deepEqual(copy.history, older.map(row => ({ savedAt: row.at, body: row.body })));
  assert.equal(await first.evaluate(key => localStorage.getItem(key), workspaceKey), storage);
  const id = batch.result.mapping[copy.id];
  const resource = '/api/workspaces/' + workspaceId + '/projects/' + id;
  const link = '/dashboard/build?' + new URLSearchParams({ project: id });
  const foreignProject = '/api/workspaces/' + stranger.workspaceId + '/projects/' + id;
  assert.equal((await api(isolated, foreignProject + '/revisions?after=0', stranger.personId)).status, 404);
  const history = await api(second, resource + '/revisions?after=0', uid);
  assert.equal(history.status, 200);
  assert.equal(history.body.next, 30);
  assert.deepEqual(history.body.items.map(row => row.payload.body), older.slice(0, 30).map(row => row.body));
  const last = await api(second, resource + '/revisions?after=30', uid);
  assert.deepEqual(last.body.items.map(row => row.payload.body), [older.at(-1).body, project.body]);

  await second.goto(realm.base + link);
  const editor = second.getByLabel('Your working document');
  await editor.waitFor();
  assert.equal(await editor.inputValue(), project.body);
  await second.getByRole('button', { name: 'Version history' }).click();
  const original = second.locator('details').filter({ hasText: older[0].body });
  await original.locator('summary').click();
  const savePlace = second.getByRole('button', { name: 'Save my place' });
  await savePlace.click();
  await second.getByText('Saved to your account', { exact: true }).waitFor();
  const fresh = await second.request.get('http://127.0.0.1:' + realm.apiPort + link, { headers: { Accept: 'text/html' } });
  assert.equal(fresh.status(), 200);
  const html = (await fresh.text()).split('id="visionary-server-state"')[0];
  assert.ok(html.includes(older[0].body) && html.includes('Earlier saved text'));
  await capture(second, 'saved-build-history.png');
  await original.getByRole('button', { name: 'Use this text in the draft' }).click();
  assert.equal(await editor.inputValue(), older[0].body);
  const save = second.waitForResponse(response => response.url().endsWith(resource + '/revisions') && response.request().method() === 'POST');
  await second.getByRole('button', { name: 'Save', exact: true }).click();
  assert.equal((await save).status(), 201);

  await panel.getByRole('button', { name: 'Try again' }).click();
  await panel.getByText('Moved one Build project to your account.', { exact: true }).waitFor();
  const cleared = await first.evaluate(key => JSON.parse(localStorage.getItem(key)), workspaceKey);
  assert.deepEqual(cleared.data[sourceWorkspaceId].artifacts, [retained]);
  assert.deepEqual(cleared.data[foreignWorkspaceId].artifacts, [foreign]);
  const accountHead = await api(first, resource, uid);
  assert.equal(accountHead.status, 200);
  assert.equal(accountHead.body.project.currentRevision, 33);
  assert.deepEqual(accountHead.body.head.payload, { title, body: older[0].body, status: project.status, milestones: project.milestones });
  const claim = (await api(second, preview, uid)).body.projects[0];
  assert.equal(claim.saved.completed, true);
  assert.match(claim.saved.fingerprint, /^sha256:[a-f0-9]{64}$/);
  assert.equal(await realm.f.db.buildProject.count({ where: { id, ownerUid: uid } }), 1);
  record('Saved Build recovery verified 31 earlier texts across two history pages, server-rendered history and retry without replacing a newer account save');
}

async function recoverCompletedLesson({ uid, workspaceId, sourceWorkspaceId, foreignWorkspaceId, stranger, isolated }) {
  const { LearningService } = backendFixture.req('./dist/src/learning/learning.service.js');
  const learning = realm.app.get(LearningService);
  const period = { from: '2026-11-18', to: '2026-11-30' };
  const existingCounts = await learning.captureGuardianCounts(uid, workspaceId, period, new Date());
  const question = { id: 'fraction-equivalence', prompt: 'Which model shows one half of the whole?',
    options: ['One quarter', 'Two equal quarters', 'Three equal quarters'], answerIndex: 1, explanation: 'Earlier answer key' };
  const pastPrompt = 'Which earlier model splits the whole into quarters?';
  const archived = { id: randomUUID(), conceptId: 'mathematics:fraction-models', title: 'Completed fraction models',
    locale: 'en', stage: 'completed', updatedAt: '2026-11-23T08:30:00.000Z', practiceRound: 2,
    difficulty: 2, checkPassed: true, practicePassed: true, artifactId: 'private-build-on-device',
    explanation: 'Both shapes use the same size whole.', question, answer: { index: 1, correct: true, id: 'earlier-choice' },
    attempts: [{ id: 'earlier-choice', question: { ...question, id: 'earlier-model', prompt: pastPrompt },
      kind: 'practice', at: '2026-11-22T08:15:00.000Z', selectedIndex: 1, correct: true, locale: 'en' }] };
  const linked = { ...archived, id: randomUUID(), title: 'Earlier lesson with a durable session', durableSessionId: randomUUID() };
  const foreign = { ...archived, id: randomUUID(), title: 'Another learner’s earlier lesson' };
  await first.goto(realm.base + '/dashboard/settings');
  const original = await first.evaluate(({ key, owner, neighbor, archived, linked, foreign }) => {
    const snapshot = JSON.parse(localStorage.getItem(key));
    snapshot.spaces[owner].units.push(archived, linked);
    snapshot.spaces[neighbor].units.push(foreign);
    const bytes = JSON.stringify(snapshot);
    localStorage.setItem(key, bytes);
    return bytes;
  }, { key: snapshotKey, owner: sourceWorkspaceId, neighbor: foreignWorkspaceId, archived, linked, foreign });
  const panel = first.getByRole('region', { name: transferHeading });
  await panel.getByRole('button', { name: reviewAction }).click();
  const reviewedLessons = panel.getByRole('list', { name: 'Earlier lessons' });
  await reviewedLessons.getByText(archived.title, { exact: true }).waitFor();
  await reviewedLessons.getByText('Earlier completed lesson', { exact: true }).waitFor();
  assert.equal(await reviewedLessons.getByRole('listitem').count(), 1);
  assert.equal(await panel.getByText(foreign.title, { exact: true }).count(), 0);
  const posted = first.waitForResponse(response => response.url().endsWith('/batches') && response.request().method() === 'POST');
  let appliedReceipt;
  await first.route('**' + migrationPrefix + '/*/commit', async route => {
    const response = await route.fetch();
    appliedReceipt = { status: response.status(), body: await response.json() };
    await route.abort('failed');
  }, { times: 1 });
  await panel.getByRole('button', { name: 'Move reviewed records' }).click();
  const response = await posted;
  const transfer = await response.json();
  assert.equal(response.status(), 200, JSON.stringify(transfer.message));
  await panel.getByRole('alert').filter({ hasText: /interrupted/ }).waitFor();
  assert.equal(appliedReceipt?.status, 200, JSON.stringify(appliedReceipt?.body?.message));
  assert.equal(await first.evaluate(key => localStorage.getItem(key), snapshotKey), original);
  const sent = response.request().postDataJSON().records.learningUnits;
  assert.equal(sent.length, 1);
  assert.equal(sent[0].id, archived.id);
  assert.ok(!JSON.stringify(sent).match(/answerIndex|correct|artifactId|earlier-choice|durableSessionId/));
  const id = transfer.mapping[archived.id];
  const sessionPath = '/api/account/learning/sessions/' + id;
  const lessonPath = '/dashboard/learn?' + new URLSearchParams({ session: id });
  const resume = await api(second, sessionPath + '/resume' + scope(workspaceId), uid);
  assert.equal(resume.status, 200);
  const { session, imported } = resume.body;
  assert.equal(session.status, 'completed');
  assert.equal(resume.body.effectiveStep, 'review');
  assert.equal(imported.savedAt, archived.updatedAt);
  assert.equal(imported.earlierAttempts[0].question.options[1], question.options[1]);
  assert.equal(imported.earlierAttempts[0].selection, 1);
  assert.equal(resume.body.lastAssessment, undefined);
  assert.equal((await api(isolated, sessionPath + '/resume' + scope(stranger.workspaceId), stranger.personId)).status, 404);
  const pins = { workspaceId, sourceVersion: session.concept.sourceVersion, criteriaVersion: session.concept.criteriaVersion };
  assert.equal((await api(second, sessionPath + '/resume/checkpoints', uid, {
    version: 1, commandId: randomUUID(), ...pins, expectedRevision: resume.body.resume.revision,
    expectedTeachingRevision: session.revision, step: 'review', position: { anchor: 'lesson-view', offset: 0 },
  })).status, 409);
  assert.equal((await api(second, sessionPath + '/cancel', uid, {
    version: 1, commandId: randomUUID(), ...pins, expectedRevision: session.revision,
  })).status, 409);
  assert.deepEqual(await learning.captureGuardianCounts(uid, workspaceId, period, new Date()), existingCounts);
  assert.notEqual((await learning.latestResume(uid, workspaceId)).active?.session.sessionId, id);

  await panel.getByRole('button', { name: 'Try again' }).click();
  await panel.getByText('Moved one lesson to your account.', { exact: true }).waitFor();
  await panel.getByRole('button', { name: reviewAction }).click();
  const saved = await first.evaluate(key => JSON.parse(localStorage.getItem(key)), snapshotKey);
  assert.deepEqual(saved.spaces[sourceWorkspaceId].earlierCompletedLessons, [archived]);
  assert.ok(saved.spaces[sourceWorkspaceId].units.some(row => row.id === linked.id));
  assert.ok(saved.spaces[foreignWorkspaceId].units.some(row => row.id === foreign.id));
  assert.equal(await panel.getByText(archived.title, { exact: true }).count(), 0);
  const download = first.waitForEvent('download');
  await panel.getByRole('button', { name: 'Download earlier lesson backup' }).click();
  const backup = JSON.parse(await readFile(await (await download).path(), 'utf8'));
  assert.deepEqual(backup.earlierCompletedLessons, [archived]);
  assert.ok(!JSON.stringify(backup).includes(foreign.title));

  const historyPath = '/dashboard/learn?view=history';
  const server = 'http://127.0.0.1:' + realm.apiPort;
  const historyDoc = await second.request.get(server + historyPath, { headers: { Accept: 'text/html' } });
  assert.equal(historyDoc.status(), 200);
  const historyHtml = (await historyDoc.text()).split('id="visionary-server-state"')[0];
  assert.ok(historyHtml.includes('Earlier completed lesson') && historyHtml.includes(archived.title));
  const lessonDoc = await second.request.get(server + lessonPath, { headers: { Accept: 'text/html' } });
  assert.equal(lessonDoc.status(), 200);
  assert.match(lessonDoc.headers()['cache-control'], /no-store/);
  const lessonHtml = (await lessonDoc.text()).split('id="visionary-server-state"')[0];
  for (const content of [imported.title, archived.explanation, pastPrompt, question.prompt, question.options[1]]) assert.ok(lessonHtml.includes(content));
  await second.goto(realm.base + historyPath);
  await second.getByRole('link', { name: archived.title, exact: true }).click();
  await second.getByRole('heading', { name: archived.title }).waitFor();
  await second.getByText(pastPrompt, { exact: true }).waitFor();
  assert.equal(await second.getByRole('button', { name: 'Save my place', exact: true }).count(), 0);
  await capture(second, 'earlier-completed-lesson.png');
  result.completedLesson = { status: session.status, earlierAttempts: imported.earlierAttempts.length,
    initialHistory: true, archiveRequestId: lessonDoc.headers()['x-request-id'] };
  record('A completed device lesson restored separately from active work and guardian counts. A lost receipt kept the source. Retry archived the reviewed record once and left an owned backup.');
}

async function recoverConnectedLesson({ uid, workspaceId, sourceWorkspaceId, stranger, isolated }) {
  const { LearningService } = backendFixture.req('./dist/src/learning/learning.service.js');
  const learning = realm.app.get(LearningService);
  const oldSource = { provider: 'Reviewed classroom resources', sourceId: 'number-systems:fractions', version: '2026-09' };
  const conceptId = 'mathematics:equivalent-fractions';
  const question = { id: 'equivalent-parts', prompt: 'Which pair exactly fills half of the model?',
    options: ['One quarter', 'Two matching quarters', 'Three matching quarters'], answerIndex: 1 };
  const representation = { mode: 'model', size: 4, rotation: 105, point: 2 };
  const pins = { workspaceId, sourceVersion: oldSource.version, criteriaVersion: oldSource.version };
  async function earlierSession(personId = uid, space = workspaceId) {
    const scope = { ...pins, workspaceId: space };
    const started = await learning.start(personId, { version: 1, commandId: randomUUID(), ...scope,
      conceptId, provider: oldSource.provider, sourceId: oldSource.sourceId, maxFailedChecks: 3 });
    return learning.present(personId, started.sessionId, { version: 1, commandId: randomUUID(), ...scope, expectedRevision: 0,
      strategy: 'analogy', validation: 'passed', checkId: question.id, prompt: question.prompt, options: question.options, answerIndex: 1 });
  }
  const lessonPath = id => '/dashboard/learn?' + new URLSearchParams({ session: id });
  const sessionPath = id => '/api/account/learning/sessions/' + id;
  const [active, completed, foreign, changed, newer] = await Promise.all([
    earlierSession(), earlierSession(), earlierSession(stranger.personId, stranger.workspaceId), earlierSession(), earlierSession(),
  ]);
  const row = (session, title) => ({ id: randomUUID(), conceptId, title, stage: 'check', locale: 'en', practiceRound: 0,
    durableSessionId: session.sessionId, durableRevision: session.revision, durableCheckId: question.id,
    updatedAt: '2026-09-28T08:42:00.000Z', sourceContext: { provenance: oldSource }, question,
    answerDraft: { index: 1, round: 0, questionVersion: JSON.stringify(question) },
    representation, explanation: 'Earlier notes on dividing the same whole into equal parts.', difficulty: 2, checkPassed: false });
  const draft = row(active, 'Earlier connected equivalence check');
  const archive = { ...row(completed, 'Earlier completed equivalence lesson'), stage: 'completed',
    checkPassed: true, attempts: [{ id: 'old-practice', at: '2026-09-28T08:40:00.000Z', kind: 'practice',
      selectedIndex: 1, correct: true, question }] };
  const rejected = [row(foreign, 'Device copy with another owner'), {
    ...row(changed, 'Device copy with another source version'), sourceContext: { provenance: { ...oldSource, version: '2026-07' } },
  }, row(newer, 'Device copy superseded by a newer save')];
  const checkpoint = (id, expectedRevision, selection) => api(second, sessionPath(id) + '/resume/checkpoints', uid, {
    version: 1, commandId: randomUUID(), ...pins, expectedRevision, expectedTeachingRevision: active.revision, step: 'check',
    position: { anchor: 'lesson-view', offset: 0 }, answerDraft: { checkId: question.id, selection },
  });
  assert.equal((await checkpoint(newer.sessionId, 0, 0)).status, 200);
  await first.goto(realm.base + '/dashboard/settings');
  const localBefore = await first.evaluate(({ key, wid, rows }) => {
    const saved = JSON.parse(localStorage.getItem(key));
    saved.spaces[wid].units.push(...rows);
    const bytes = JSON.stringify(saved);
    localStorage.setItem(key, bytes);
    return bytes;
  }, { key: snapshotKey, wid: sourceWorkspaceId, rows: [draft, archive, ...rejected] });
  const panel = first.getByRole('region', { name: transferHeading });
  const review = async () => {
    await panel.getByRole('button', { name: reviewAction }).click();
    const list = panel.getByRole('list', { name: 'Earlier lessons' });
    for (const lesson of [draft, archive]) await list.getByText(lesson.title, { exact: true }).waitFor();
    assert.equal(await list.getByRole('listitem').count(), 2);
    for (const lesson of rejected) assert.equal(await list.getByText(lesson.title, { exact: true }).count(), 0);
  };
  await review();
  let lostBatch;
  await first.route('**' + migrationPrefix + '/*/batches', async route => {
    const response = await route.fetch();
    lostBatch = { status: response.status(), body: await response.json(), sent: route.request().postDataJSON() };
    await route.abort('failed');
  }, { times: 1 });
  await panel.getByRole('button', { name: 'Move reviewed records' }).click();
  await panel.getByRole('alert').filter({ hasText: /interrupted/ }).waitFor();
  assert.equal(lostBatch?.status, 200, JSON.stringify(lostBatch?.body?.message));
  assert.equal(lostBatch.body.mapping[draft.id], active.sessionId);
  const archiveId = lostBatch.body.mapping[archive.id];
  assert.notEqual(archiveId, completed.sessionId);
  assert.ok(!/answerIndex|checkPassed|correct|durableRevision/.test(JSON.stringify(lostBatch.sent)));
  const wire = lostBatch.sent.records.learningUnits.find(lesson => lesson.id === draft.id);
  for (const [target, source, status] of [
    [foreign, oldSource, 404], [changed, { ...oldSource, version: '2026-07' }, 409], [newer, oldSource, 409],
  ]) {
    await assert.rejects(learning.importDeviceLessons(uid, workspaceId, [{ id: target.sessionId, unit: {
      ...wire, source, connected: { sessionId: target.sessionId, teachingRevision: target.revision },
    } }]), error => error.getStatus() === status);
  }
  assert.equal(await first.evaluate(key => localStorage.getItem(key), snapshotKey), localBefore);
  const original = await api(second, sessionPath(active.sessionId) + '/resume' + scope(workspaceId), uid);
  assert.equal(original.status, 200);
  assert.equal(original.body.session.phase, 'check');
  assert.equal(original.body.session.revision, active.revision);
  assert.equal(original.body.session.checkPassed, false);
  assert.equal(original.body.lastAssessment, undefined);
  assert.deepEqual(original.body.resume.answerDraft, { checkId: question.id, selection: 1 });
  assert.deepEqual(original.body.resume.representation, representation);
  assert.equal(original.body.resume.revision, 1);
  assert.equal((await api(isolated, sessionPath(active.sessionId) + '/resume' + scope(stranger.workspaceId), stranger.personId)).status, 404);
  const server = 'http://127.0.0.1:' + realm.apiPort;
  const document = await second.request.get(server + lessonPath(active.sessionId), { headers: { Accept: 'text/html' } });
  assert.equal(document.status(), 200);
  assert.match(document.headers()['cache-control'], /no-store/);
  const html = (await document.text()).split('id="visionary-server-state"')[0];
  for (const value of [draft.title, question.prompt, question.options[1], 'Restored lesson draft']) assert.ok(html.includes(value), value);
  await second.goto(realm.base + lessonPath(active.sessionId));
  await second.getByRole('heading', { name: draft.title }).waitFor();
  const radios = second.getByRole('radio', { name: question.options[1], exact: true });
  assert.equal(await radios.isChecked(), true);
  await capture(second, 'restored-connected-lesson.png');
  const later = await checkpoint(active.sessionId, 1, 2);
  assert.equal(later.status, 200, JSON.stringify(later.body.message));
  assert.equal(later.body.resume.revision, 2);
  await first.reload();
  await review();
  const replayed = first.waitForResponse(response => response.url().endsWith('/batches') && response.request().method() === 'POST');
  await panel.getByRole('button', { name: 'Move reviewed records' }).click();
  assert.equal((await (await replayed).json()).replayed, true);
  await panel.getByText('Moved 2 lessons to your account.', { exact: true }).waitFor();
  const restored = (await api(second, sessionPath(active.sessionId) + '/resume' + scope(workspaceId), uid)).body;
  assert.equal(restored.resume.revision, 2);
  assert.equal(restored.resume.answerDraft.selection, 2);
  const earlier = (await api(second, sessionPath(archiveId) + '/resume' + scope(workspaceId), uid)).body;
  assert.equal(earlier.session.status, 'completed');
  assert.equal(earlier.imported.originalSessionId, completed.sessionId);
  const untouched = (await api(second, sessionPath(completed.sessionId) + '/resume' + scope(workspaceId), uid)).body;
  assert.equal(untouched.session.status, 'active');
  assert.equal(untouched.resume, null);
  const bytes = await first.evaluate(key => JSON.parse(localStorage.getItem(key)), snapshotKey);
  const saved = bytes.spaces[sourceWorkspaceId];
  assert.deepEqual(saved.earlierConnectedLessons, [draft]);
  assert.ok(saved.earlierCompletedLessons.some(lesson => lesson.id === archive.id));
  assert.ok(rejected.every(lesson => saved.units.some(retained => retained.id === lesson.id)));
  assert.ok(!saved.units.some(lesson => lesson.id === draft.id || lesson.id === archive.id));
  const exported = await learning.personalExport(uid, workspaceId, 1024 * 1024);
  assert.equal(exported.filter(item => item.session.sessionId === active.sessionId).length, 1);
  assert.equal(exported.find(item => item.session.sessionId === active.sessionId).attachedLesson.selection, 1);
  assert.equal(exported.find(item => item.session.sessionId === archiveId).importedLesson.connected.sessionId, completed.sessionId);
  await second.goto(realm.base + lessonPath(archiveId));
  await second.getByRole('link', { name: 'Open linked lesson', exact: true }).click();
  await second.waitForURL(url => url.searchParams.get('session') === completed.sessionId);
  result.connectedLesson = { originalSessionKept: true, earlierArchive: true, restoredRevision: 1, newerRevision: 2,
    retainedCopies: rejected.length, initialDocument: true, requestId: document.headers()['x-request-id'] };
  record('An earlier connected check restored its original server session after an interrupted batch. Retry kept a newer answer, and completed history kept its verified link.');
}

async function recoverClassroomLessons({ uid, workspaceId, sourceWorkspaceId, stranger, isolated, teacher }) {
  const { LearningService } = backendFixture.req('./dist/src/learning/learning.service.js');
  const learning = realm.app.get(LearningService);
  const host = teacher.identity;
  const learner = (route, payload) => api(first, '/api/workspaces/' + workspaceId + route, uid,
    payload && { version: 1, commandId: randomUUID(), ...payload });
  const teach = (route, payload) => api(teacher.page, '/api/workspaces/' + host.workspaceId + route, host.personId,
    payload && { version: 1, commandId: randomUUID(), ...payload });
  const requireStatus = (response, status = 200) => {
    assert.equal(response.status, status, JSON.stringify({ message: response.body?.message, code: response.body?.code }));
    return response.body;
  };
  async function makeClass(name, join) {
    const classroom = requireStatus(await teach('/classes', { name, subject: 'Mathematics' }));
    const path = '/classes/' + classroom.id;
    const detail = requireStatus(await teach(path));
    if (!join) return { id: classroom.id, name, path };
    requireStatus(await learner('/classes/join', { code: detail.classroom.joinCode }));
    const roster = requireStatus(await teach(path + '/roster'));
    assert.equal(roster.items.length, 1);
    return { id: classroom.id, name, path, enrollment: roster.items[0].enrollmentId };
  }
  const classroom = await makeClass('Fraction workshop', true);
  const revoked = await makeClass('Number models workshop', true);
  const otherClass = await makeClass('Another mathematics workshop', false);
  const oldSource = { provider: 'Reviewed number models', sourceId: 'fractions:lesson-source', version: '2026-09' };
  const conceptId = 'mathematics:equivalent-fractions';
  const pins = { workspaceId, sourceVersion: oldSource.version, criteriaVersion: oldSource.version };
  const question = { id: 'equal-wholes', prompt: 'Which model divides the whole into equal parts?',
    options: ['Uneven thirds', 'Equal quarters', 'One large part'], answerIndex: 1 };
  const oldQuestion = { ...question, id: 'old-check', prompt: 'What was true of the parts in the earlier model?' };
  const started = await learning.start(uid, { version: 1, commandId: randomUUID(), ...pins,
    conceptId, provider: oldSource.provider, sourceId: oldSource.sourceId, maxFailedChecks: 3 });
  const current = await learning.present(uid, started.sessionId, { version: 1, commandId: randomUUID(), ...pins, expectedRevision: 0,
    strategy: 'analogy', validation: 'passed', checkId: question.id, prompt: question.prompt, options: question.options, answerIndex: 1 });
  const earlier = (classId, title, subject = 'Mathematics') => ({
    id: randomUUID(), conceptId, title, classId, locale: 'en', stage: 'check', practiceRound: 0,
    updatedAt: '2026-09-30T10:00:00.000Z', sourceContext: { selection: { board: 'CBSE', classLevel: 'Class 9', subject }, provenance: oldSource },
    question, answerDraft: { round: 0, questionVersion: JSON.stringify(question), index: 1 },
    attempts: [{ id: 'earlier-check-id', kind: 'check', at: '2026-09-29T09:00:00.000Z', question: oldQuestion, selectedIndex: 1, correct: true }],
    explanation: 'Compare fractions only after confirming the same whole.', representation: { mode: 'model', rotation: 90, size: 4, point: 1 },
    difficulty: 1, checkPassed: true, response: { status: 'ready', text: 'Earlier study response' },
  });
  const draft = { ...earlier(classroom.id, 'Private workshop check'), durableSessionId: current.sessionId,
    durableRevision: current.revision, durableCheckId: question.id };
  const archived = { ...earlier(classroom.id, 'Earlier completed workshop lesson'), stage: 'completed' };
  const wrongSubject = earlier(classroom.id, 'Mismatched old subject', 'Science');
  const noEnrollment = earlier(otherClass.id, 'Missing classroom enrollment');
  const willRevoke = earlier(revoked.id, 'Earlier draft before enrollment withdrawal');
  const path = id => '/api/account/learning/sessions/' + id + '/resume';
  const lesson = id => '/dashboard/learn?' + new URLSearchParams({ session: id });
  const ssr = 'http://127.0.0.1:' + realm.apiPort;

  async function reviewRows(rows, expected) {
    await first.goto(realm.base + '/dashboard/settings');
    const original = await first.evaluate(({ key, workspace, records }) => {
      const data = JSON.parse(localStorage.getItem(key));
      data.spaces[workspace].units.push(...records);
      const bytes = JSON.stringify(data);
      localStorage.setItem(key, bytes);
      return bytes;
    }, { key: snapshotKey, workspace: sourceWorkspaceId, records: rows });
    const panel = first.getByRole('region', { name: transferHeading });
    await panel.getByRole('button', { name: reviewAction }).click();
    const list = panel.getByRole('list', { name: /Earlier lessons|Lesson drafts/ });
    for (const row of expected) await list.getByText(row.title, { exact: true }).waitFor();
    assert.equal(await list.getByRole('listitem').count(), expected.length);
    return { original, panel, list };
  }

  const { panel, list } = await reviewRows([draft, archived, wrongSubject, noEnrollment], [draft, archived]);
  assert.equal(await list.getByText(classroom.name, { exact: true }).count(), 2);
  const before = await api(second, path(current.sessionId) + scope(workspaceId), uid);
  assert.equal(before.body.resume, null);
  let beforeReceipt;
  await first.route('**' + migrationPrefix + '/*/commit', async route => {
    beforeReceipt = await api(second, path(current.sessionId) + scope(workspaceId), uid);
    await route.continue();
  }, { times: 1 });
  const [applied] = await Promise.all([
    first.waitForResponse(response => response.url().endsWith('/batches') && response.request().method() === 'POST'),
    panel.getByRole('button', { name: 'Move reviewed records' }).click(),
  ]);
  assert.equal(applied.status(), 200, JSON.stringify((await applied.json()).message));
  const mapped = (await applied.json()).mapping;
  const posted = applied.request().postDataJSON().records.learningUnits;
  assert.equal(mapped[draft.id], current.sessionId);
  assert.notEqual(mapped[archived.id], current.sessionId);
  assert.equal(posted.length, 2);
  assert.ok(posted.every(row => row.classroom.id === classroom.id && row.classroom.subject === 'Mathematics'));
  assert.ok(!/answerIndex|checkPassed|correct|joinCode|earlier-check-id/.test(JSON.stringify(posted)));
  await panel.getByText('Moved 2 lessons to your account.', { exact: true }).waitFor();
  assert.equal(beforeReceipt?.status, 200);
  assert.deepEqual(beforeReceipt.body.resume.answerDraft, { checkId: question.id, selection: 1 });
  assert.equal(beforeReceipt.body.classroom, undefined);
  assert.equal(beforeReceipt.body.lastAssessment, undefined);

  for (const id of [current.sessionId, mapped[archived.id]]) {
    const restored = requireStatus(await api(second, path(id) + scope(workspaceId), uid));
    assert.deepEqual(restored.classroom, { id: classroom.id, name: classroom.name });
    assert.equal(restored.session.status, id === current.sessionId ? 'active' : 'completed');
    assert.equal(restored.lastAssessment, undefined);
    assert.equal((await api(isolated, path(id) + scope(stranger.workspaceId), stranger.personId)).status, 404);
    assert.equal((await api(teacher.page, path(id) + scope(host.workspaceId), host.personId)).status, 404);
  }
  const rendered = await second.request.get(ssr + lesson(current.sessionId), { headers: { Accept: 'text/html' } });
  assert.equal(rendered.status(), 200);
  assert.match(rendered.headers()['cache-control'], /no-store/);
  const document = (await rendered.text()).split('id="visionary-server-state"')[0];
  for (const value of [draft.title, 'Open class ' + classroom.name, oldQuestion.prompt, question.prompt]) assert.ok(document.includes(value), value);
  await second.goto(realm.base + lesson(current.sessionId));
  await second.getByRole('link', { name: 'Open class ' + classroom.name, exact: true }).waitFor();
  assert.equal(await second.getByRole('radio', { name: 'Equal quarters', exact: true }).isChecked(), true);
  await capture(second, 'classroom-linked-lessons.png');
  await second.getByRole('link', { name: 'Open class ' + classroom.name, exact: true }).click();
  await second.getByRole('heading', { name: classroom.name, exact: true }).waitFor();
  const grades = requireStatus(await teach(classroom.path + '/gradebook'));
  assert.ok(!JSON.stringify(grades).includes(draft.title) && !JSON.stringify(grades).includes(oldQuestion.prompt));
  requireStatus(await teach(classroom.path + '/roster/' + classroom.enrollment + '/revoke', {}));
  for (const id of [current.sessionId, mapped[archived.id]]) {
    const after = requireStatus(await api(second, path(id) + scope(workspaceId), uid));
    assert.equal(after.classroom, undefined);
    assert.ok(after.resume);
  }
  const afterRevocation = await second.request.get(ssr + lesson(mapped[archived.id]), { headers: { Accept: 'text/html' } });
  const afterDocument = (await afterRevocation.text()).split('id="visionary-server-state"')[0];
  assert.ok(afterDocument.includes(archived.title) && !afterDocument.includes(classroom.name));

  const { original: kept, panel: pending } = await reviewRows([willRevoke], [willRevoke]);
  let recheck;
  await first.route('**' + migrationPrefix + '/*/commit', async route => {
    requireStatus(await teach(revoked.path + '/roster/' + revoked.enrollment + '/revoke', {}));
    const response = await route.fetch();
    recheck = response.status();
    await route.fulfill({ response });
  }, { times: 1 });
  await pending.getByRole('button', { name: 'Move reviewed lessons' }).click();
  await pending.getByRole('alert').filter({ hasText: 'The classroom match changed.' }).waitFor();
  assert.equal(recheck, 409);
  assert.equal(await first.evaluate(key => localStorage.getItem(key), snapshotKey), kept);
  result.classroomLessonHistory = { linkedSession: true, completedArchive: true, firstDocument: true,
    classLinkRemoved: true, transferDeniedAfterRevocation: recheck, requestId: rendered.headers()['x-request-id'] };
  record('Classroom-linked work restored its exact private check and earlier choices. Only current enrollment showed the confirmed link. Revocation before confirmation kept the device copy.');
}

try {
  process.env.DATA_LOCAL_MIGRATION_ENABLED = 'true';
  process.env.DATA_CONTINUITY_ENABLED = 'true';
  process.env.DATA_CLASSROOM_ENABLED = 'true';
  const shift = Number(process.env.DEVICE_TRANSFER_QA_OFFSET || 0);
  assert.ok(Number.isInteger(shift) && shift >= 0 && shift <= 1000);
  await mkdir(evidence, { recursive: true });
  realm = await startCurriculumRealm({ root, workDir: evidence, databaseUrl, note: record,
    config: { base: 'http://127.0.0.1:' + (4267 + shift), apiPort: 3067 + shift,
      authHost: '127.0.0.1:' + (59267 + shift), firestoreHost: '127.0.0.1:' + (58267 + shift),
      hubPort: 44267 + shift, isolatedFrontendBuild: true, syntheticProjects: true, productionDocumentsCommit: commit,
      requestTelemetry: event => { if (event.event.startsWith('continuity.')) continuityEvents.set(event.requestId, event); } } });
  await narrowPrivileges(realm.f);
  const email = randomUUID() + '@example.test', outsider = randomUUID() + '@example.test', instructor = randomUUID() + '@example.test';
  for (const address of [email, outsider]) await realm.admin.createUser({ email: address, password, emailVerified: true });
  const teacherUser = await realm.admin.createUser({ email: instructor, password, emailVerified: true });
  browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--no-proxy-server'] });
  const open = async (viewport, address) => {
    const context = await browser.newContext({ viewport, reducedMotion: 'reduce' });
    const page = await context.newPage();
    page.setDefaultTimeout(40_000);
    await loginViaUi(page, realm.base, { email: address, password });
    return page;
  };
  const desktop = { width: 1440, height: 950 }, phone = { width: 390, height: 844 };
  first = await open(desktop, email);
  const { personId: uid, workspaceId } = await onboard(first, 'Transfer learner');
  second = await open(phone, email);
  assert.equal((await workspaceReady(second)).workspaceId, workspaceId);
  const isolated = await open(desktop, outsider);
  const stranger = await onboard(isolated, 'Other learner');
  const sourceWorkspaceId = uid + ':student', foreignWorkspaceId = stranger.personId + ':student';
  const question = { id: 'fraction-check', prompt: 'Which fraction equals one half?', options: ['One third', 'Two quarters', 'One tenth'], answerIndex: 1, source: 'database' };
  const owned = { id: randomUUID(), conceptId: 'mathematics:fractions', title: draftTitle, locale: 'en', stage: 'practice',
    updatedAt: '2026-09-10T08:15:00.000Z', practiceRound: 2, checkPassed: false, difficulty: 1, question,
    answerDraft: { round: 2, questionVersion: JSON.stringify(question), index: 1 },
    representation: { mode: 'model', size: 5, rotation: 135 }, explanation: 'Two quarters of one whole equal a half.' };
  const localUnits = [owned, ...Array.from({ length: 5 }, (_, index) => ({ ...owned, id: randomUUID(), title: 'Practice draft ' + (index + 1) }))];
  const blocked = { ...owned, id: randomUUID(), title: 'Submitted practice from the device',
    answer: { index: 1, correct: true, id: randomUUID() } };
  const privateNeighbor = { ...owned, id: randomUUID(), title: 'Other learner private draft' };
  const raw = { version: 1, spaces: { [sourceWorkspaceId]: { units: [...localUnits, blocked] }, [foreignWorkspaceId]: { units: [privateNeighbor] } } };
  await first.evaluate(({ uid, stranger, sourceWorkspaceId, foreignWorkspaceId, snapshotKey, raw }) => {
    localStorage.setItem('visionary_workspace_v2', JSON.stringify({
      version: 2, people: [{ id: uid, roles: ['student'] }, { id: stranger, roles: ['student'] }], relationships: [],
      workspaces: [{ id: sourceWorkspaceId, personId: uid, role: 'student' }, { id: foreignWorkspaceId, personId: stranger, role: 'student' }],
      data: {}, active: {},
    }));
    localStorage.setItem(snapshotKey, JSON.stringify(raw));
  }, { uid, stranger: stranger.personId, sourceWorkspaceId, foreignWorkspaceId, snapshotKey, raw });
  const checkSource = () => first.evaluate(key => JSON.parse(localStorage.getItem(key)), snapshotKey);
  const statusPath = migrationPrefix + '/status' + scope(workspaceId);

  const serverSettings = 'http://127.0.0.1:' + realm.apiPort + '/dashboard/settings';
  const html = await first.request.get(serverSettings, { headers: { Accept: 'text/html' } });
  assert.equal(html.status(), 200);
  const document = (await html.text()).split('id="visionary-server-state"')[0];
  assert.match(document, /Move (lessons|drafts|saved work) from this device/);
  assert.ok(!document.includes(draftTitle));
  await first.goto(realm.base + '/dashboard/settings');
  const panel = first.getByRole('region', { name: transferHeading });
  await panel.getByRole('button', { name: reviewAction }).click();
  await panel.getByText(draftTitle, { exact: true }).waitFor();
  assert.equal(await panel.getByText(privateNeighbor.title, { exact: true }).count(), 0);
  assert.equal(await panel.getByText(blocked.title, { exact: true }).count(), 0);
  await panel.getByText('One lesson needs a separate review and will stay on this device.', { exact: true }).waitFor();
  assert.equal((await api(first, statusPath, uid)).body.transfer, null);
  assert.deepEqual(await checkSource(), raw);
  result.transferWidths = await checkLayout(first, panel, desktop);
  await panel.scrollIntoViewIfNeeded();
  await capture(first, 'device-transfer-review.png');
  record('Server-rendered Settings offered private review without uploading device records');

  let interrupted;
  await first.route('**' + migrationPrefix + '/*/batches', async route => {
    const response = await route.fetch();
    interrupted = { path: new URL(route.request().url()).pathname, body: route.request().postDataJSON(),
      applied: await response.json(), status: response.status(), requestId: response.headers()['x-request-id'] };
    await route.abort('failed');
  }, { times: 1 });
  await panel.getByRole('button', { name: 'Move reviewed lessons' }).click();
  await panel.getByRole('alert').filter({ hasText: /interrupted/ }).waitFor();
  assert.equal(interrupted?.status, 200, JSON.stringify(interrupted?.applied?.message));
  assert.equal(interrupted.applied.replayed, false);
  assert.equal(interrupted.applied.counts.learningUnits, 5);
  const batchRoute = migrationPrefix + '/:migrationId/batches';
  const commitRoute = migrationPrefix + '/:migrationId/commit';
  expectContinuity(interrupted, 'continuity.migration.batch', batchRoute);
  assert.ok(!JSON.stringify(interrupted.body).includes('answerIndex') && !JSON.stringify(interrupted.body).includes(privateNeighbor.title));
  assert.deepEqual(await checkSource(), raw);
  assert.equal((await api(first, statusPath, uid)).body.transfer.status, 'in_progress');
  const migrationBase = interrupted.path.replace(/\/batches$/, '');
  const early = await api(first, migrationBase + '/commit', uid, {
    version: 1, commandId: randomUUID(), sourceDigest: interrupted.body.sourceDigest,
  });
  assert.equal(early.status, 409);
  expectContinuity(early, 'continuity.command.conflict', commitRoute);
  await capture(first, 'transfer-retry-keeps-original.png');
  record('An applied batch with a lost response preserved the device copy and blocked early completion');

  const exact = await api(first, interrupted.path, uid, interrupted.body);
  assert.equal(exact.status, 200, JSON.stringify(exact.body.message));
  assert.equal(exact.body.replayed, true);
  expectContinuity(exact, 'continuity.command.replay', batchRoute);
  assert.deepEqual(exact.body.mapping, interrupted.applied.mapping);
  const changed = structuredClone(interrupted.body);
  changed.records.learningUnits[0].title = 'A different lesson';
  assert.equal((await api(first, interrupted.path, uid, changed)).status, 409);
  assert.equal((await api(isolated, interrupted.path, stranger.personId, interrupted.body)).status, 404);
  assert.equal((await api(isolated, statusPath, stranger.personId)).status, 404);
  record('Replaying the same command returned the same object IDs, and changed or foreign requests were rejected');

  await first.reload();
  const restoredPanel = first.getByRole('region', { name: transferHeading });
  await restoredPanel.getByText('A transfer was started. Review this device to continue.').waitFor();
  await restoredPanel.getByRole('button', { name: reviewAction }).click();
  const completion = first.waitForResponse(response => new URL(response.url()).pathname === migrationBase + '/commit' &&
    response.request().method() === 'POST');
  await restoredPanel.getByRole('button', { name: 'Move reviewed lessons' }).click();
  await restoredPanel.getByText('Moved 6 lessons to your account.', { exact: true }).waitFor();
  const committed = await completion;
  assert.equal(committed.status(), 200);
  expectContinuity({ requestId: committed.headers()['x-request-id'], status: committed.status() },
    'continuity.migration.complete', commitRoute);
  const completedReplay = await api(first, migrationBase + '/commit', uid, committed.request().postDataJSON());
  assert.equal(completedReplay.status, 200);
  assert.deepEqual(completedReplay.body, await committed.json());
  expectContinuity(completedReplay, 'continuity.command.replay', commitRoute);
  const complete = await api(first, statusPath, uid);
  assert.equal(complete.body.transfer.status, 'complete');
  assert.match(complete.body.transfer.receiptDigest, /^sha256:[a-f0-9]{64}$/);
  const local = await checkSource();
  assert.deepEqual(local.spaces[sourceWorkspaceId].units, [blocked]);
  assert.deepEqual(local.spaces[foreignWorkspaceId].units, [privateNeighbor]);
  const ledgers = await realm.f.db.localMigration.findMany({ where: { uid }, include: { items: true, batches: true } });
  assert.equal(ledgers.length, 1);
  assert.equal(ledgers[0].items.length, 6);
  assert.equal(new Set(ledgers[0].items.map(item => item.objectId)).size, 6);
  assert.equal(ledgers[0].batches.length, 2);
  const audit = await realm.f.db.auditEvent.findMany({ where: { uid, resourceType: 'local_migration' }, select: { operation: true } });
  assert.deepEqual(audit.map(item => item.operation).sort(), ['device_transfer.batch_applied', 'device_transfer.batch_applied', 'device_transfer.completed', 'device_transfer.consented']);
  record('Reload resumed the transfer, verified six reads and removed only the reviewed rows after the server receipt');

  const sessionId = exact.body.mapping[owned.id];
  const lessonPath = '/dashboard/learn?' + new URLSearchParams({ session: sessionId });
  const resumePath = '/api/account/learning/sessions/' + sessionId + '/resume';
  const secondSsr = await second.request.get('http://127.0.0.1:' + realm.apiPort + lessonPath, { headers: { Accept: 'text/html' } });
  const lessonHtml = (await secondSsr.text()).split('id="visionary-server-state"')[0];
  assert.match(lessonHtml, /Fractions lesson draft/);
  assert.match(lessonHtml, /Practice round 3/);
  assert.ok(!lessonHtml.includes('"answerIndex"'));
  await second.goto(realm.base + lessonPath);
  await second.getByRole('heading', { name: draftTitle }).waitFor();
  await second.getByRole('radio', { name: 'Two quarters' }).waitFor();
  assert.equal(await second.getByRole('radio', { name: 'Two quarters' }).isChecked(), true);
  assert.equal(await second.getByRole('button', { name: 'Submit answer' }).count(), 0);
  const view = await api(second, resumePath + scope(workspaceId), uid);
  assert.deepEqual(view.body.resume.representation, owned.representation);
  assert.equal(view.body.imported.savedAt, owned.updatedAt);
  const resumeRoute = '/api/account/learning/sessions/:sessionId/resume';
  expectContinuity(view, 'continuity.resume.success', resumeRoute);
  const foreign = await api(isolated, resumePath + scope(stranger.workspaceId), stranger.personId);
  assert.equal(foreign.status, 404);
  expectContinuity(foreign, 'continuity.resume.failure', resumeRoute);
  await second.getByText('Saved model settings', { exact: true }).click();
  await second.getByText('135°', { exact: true }).waitFor();
  result.lessonWidths = await checkLayout(second, second.locator('section[aria-labelledby="resume-session-title"]'), phone);
  await capture(second, 'imported-draft-phone.png');
  const attempt = await api(second, resumePath + '/assessments', uid, { version: 1, commandId: randomUUID(), workspaceId,
    expectedRevision: 0, sourceVersion: 'device-transfer-v1', criteriaVersion: 'unassessed', checkId: question.id, selection: 1 });
  assert.equal(attempt.status, 409);
  await second.getByRole('radio', { name: 'One third' }).check();
  const [saved] = await Promise.all([
    second.waitForResponse(response => new URL(response.url()).pathname === resumePath + '/checkpoints' &&
      response.request().method() === 'POST'),
    second.getByRole('button', { name: 'Save my place', exact: true }).last().click(),
  ]);
  assert.equal(saved.status(), 200, JSON.stringify((await saved.json()).message));
  await second.getByText('Saved to your account', { exact: true }).waitFor();
  expectContinuity({ requestId: saved.headers()['x-request-id'], status: saved.status() },
    'continuity.checkpoint.commit', resumeRoute + '/checkpoints');
  const saveReplay = await api(second, resumePath + '/checkpoints', uid, saved.request().postDataJSON());
  assert.equal(saveReplay.status, 200);
  assert.equal(saveReplay.body.replayed, true);
  expectContinuity(saveReplay, 'continuity.command.replay', resumeRoute + '/checkpoints');
  await first.goto(realm.base + lessonPath);
  await first.getByRole('radio', { name: 'One third' }).waitFor();
  assert.equal(await first.getByRole('radio', { name: 'One third' }).isChecked(), true);
  await capture(first, 'edited-device-draft-desktop.png');
  record('A second browser reopened the exact draft and model settings, then saved a new ungraded selection back to the first browser');

  const workspace = '/api/workspaces/' + workspaceId;
  const project = await api(first, workspace + '/projects', uid, { commandId: randomUUID(), title: 'Private project for log review' });
  assert.equal(project.status, 201);
  const draft = await api(first, workspace + '/projects/' + project.body.projectId + '/revisions', uid, {
    commandId: randomUUID(), baseRevision: 0,
    draft: { title: 'Private project for log review', body: 'Private draft marker', status: 'in-progress', milestones: [false, false, false] },
  });
  assert.equal(draft.status, 201);
  const activity = await api(first, workspace + '/activities', uid, {
    version: 1, commandId: randomUUID(), expectedRevision: 0, workspaceId, objectId: project.body.projectId,
    payload: { kind: 'BUILD', objectType: 'project' },
  });
  assert.equal(activity.status, 200);
  expectContinuity(activity, 'continuity.checkpoint.commit', '/api/workspaces/:workspaceId/activities');
  const activityRead = await api(second, workspace + '/activities/' + activity.body.activity.id, uid);
  assert.equal(activityRead.status, 200);
  expectContinuity(activityRead, 'continuity.activity.read', '/api/workspaces/:workspaceId/activities/:activityId');

  await recoverSavedBuild({ uid, workspaceId, sourceWorkspaceId, foreignWorkspaceId, stranger, isolated });
  await recoverCompletedLesson({ uid, workspaceId, sourceWorkspaceId, foreignWorkspaceId, stranger, isolated });
  await recoverConnectedLesson({ uid, workspaceId, sourceWorkspaceId, stranger, isolated });
  const teacherPage = await open(desktop, instructor);
  const configured = await api(teacherPage, '/api/auth/onboarding', teacherUser.uid, {
    full_name: 'Transfer classroom teacher', age_band: 'adult', identity: 'teacher', teacher_category: 'school',
    board: 'CBSE', medium: 'English', teacher_role: 'subject_teacher', preferred_language: 'en',
  });
  assert.equal(configured.status, 201, JSON.stringify(configured.body.message));
  await teacherPage.goto(realm.base + '/dashboard/classes');
  const teacher = { page: teacherPage, identity: await workspaceReady(teacherPage) };
  await recoverClassroomLessons({ uid, workspaceId, sourceWorkspaceId, stranger, isolated, teacher });

  await realm.f.db.workspaceMembership.update({ where: { uid_workspaceId: { uid, workspaceId } }, data: { role: 'MEMBER' } });
  assert.equal((await api(first, statusPath, uid)).status, 404);
  assert.equal((await api(first, interrupted.path, uid, interrupted.body)).status, 404);
  assert.equal((await api(second, resumePath + scope(workspaceId), uid)).status, 404);
  record('Loss of personal-workspace ownership blocked receipt, replay and draft reads');
  result.continuityEvents = capturedEvents;
  record('The HTTP responses linked to redacted continuity telemetry for reads, commits, conflicts and replays');
  result.passed = true;
} catch (failure) {
  console.error(failure);
  throw failure;
} finally {
  if (!result.passed) {
    for (const [page, file] of [[first, 'failure-desktop.png'], [second, 'failure-phone.png']]) {
      await page?.screenshot({ path: join(evidence, file), timeout: 3000 }).catch(() => {});
    }
  }
  await browser?.close();
  await realm?.close();
  await writeFile(join(evidence, 'receipt.json'), JSON.stringify(result, null, 2) + '\n');
  console.log('Evidence:', join(evidence, 'receipt.json'));
}
