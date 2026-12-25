import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { earlierOutlineId } from '../src/services/legacyCurriculumDrafts.ts';
import backend from '../../backend/tests/contracts/data-02/postgres-fixture.cjs';
import { startCurriculumRealm } from './curriculum-realm.mjs';
import { liveIdentity, loginViaUi } from './qa-session.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const databaseUrl = process.env.DATA_TEST_DATABASE_URL;
assert.ok(databaseUrl, 'Use the disposable PostgreSQL test database.');
const workDir = await mkdtemp(join(tmpdir(), 'visionary-curriculum-drafts-'));
const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
const proof = { commit, environment: 'Compiled SSR, disposable PostgreSQL and Firebase emulators',
  browser: 'Microsoft Edge with independent sign-ins, returning viewport 390 × 844', passed: false, steps: [] };
const note = text => { proof.steps.push(text); console.log(text); };
const listeners = await Promise.all(Array.from({ length: 5 }, async () => {
  const listener = createServer();
  await new Promise((resolve, reject) => listener.once('error', reject).listen(0, '127.0.0.1', resolve));
  return listener;
}));
const [webPort, apiPort, authPort, firestorePort, hubPort] = listeners.map(listener => listener.address().port);
await Promise.all(listeners.map(listener => new Promise(resolve => listener.close(resolve))));
const base = 'http://127.0.0.1:' + webPort;
const password = 'Outlines-' + randomBytes(16).toString('hex');
const transfer = '/api/account/migration/local';
const curriculum = transfer + '/curriculum-drafts';
const outlines = '/dashboard/learn?view=earlier-outlines';
const storageKey = 'visionary_content_v1';
let realm, browser;

async function call({ page, uid }, path, input, expected = 200) {
  const headers = { Accept: 'application/json', 'X-Visionary-Account': uid };
  const response = input === undefined ? await page.request.get(base + path, { headers }) : await page.request.post(base + path, {
    headers: { ...headers, Origin: base, 'X-CSRF-Token': (await (await page.request.get(base + '/api/auth/csrf')).json()).token }, data: input,
  });
  const body = await response.json();
  assert.equal(response.status(), expected, path + ' ' + (body.message ?? ''));
  return body;
}

async function signIn(profile, options) {
  const page = await (await browser.newContext(options)).newPage();
  await loginViaUi(page, base, { email: profile.email, password });
  return { ...profile, page };
}

async function account(role) {
  const uid = randomUUID(), email = uid + '@example.test';
  await realm.admin.createUser({ uid, email, password, emailVerified: true });
  const actor = await signIn({ uid, email });
  await call(actor, '/api/auth/onboarding', { full_name: 'Earlier outline ' + role, identity: role, age_band: 'adult',
    preferred_language: 'en', medium: 'English', ...(role === 'student' ? { education_stage: 'school', board: 'CBSE', grade_level: 'Class 9' }
      : { teacher_category: 'school', board: 'CBSE', teacher_role: 'subject_teacher' }) }, 201);
  await call(actor, '/api/auth/onboarding/introduction', {}, 201);
  await call(actor, '/api/account/workspace/provision', { commandId: randomUUID(), payload: { source: 'manual' } }, 201);
  await actor.page.goto(base + '/dashboard/home');
  await actor.page.locator('.workspace-shell').waitFor();
  const identity = await liveIdentity(actor.page);
  assert.equal(identity.personId, uid);
  return { ...actor, role, workspaceId: identity.workspaceId };
}

function earlierGraph(selection, chapter = 'Chapter 1') {
  const id = earlierOutlineId(selection), book = id + ':textbook', chapterId = id + ':chapter:1',
    topic = id + ':topic:1', concept = id + ':concept:1', status = 'provisional';
  return { syllabus: { ...selection, id, status, availableLocales: [],
    textbooks: [{ id: book, title: 'Your learning outline', chapterIds: [chapterId] }],
    chapters: [{ id: chapterId, textbookId: book, title: chapter, topicIds: [topic], status }] },
    topics: [{ id: topic, chapterId, title: 'Topic 1', conceptIds: [concept], status }],
    concepts: [{ id: concept, topicId: topic, title: 'Concept 1', status,
      prerequisiteIds: [], representations: [], availableLocales: [] }] };
}
const button = (page, name) => page.getByRole('button', { name, exact: true });
const source = actor => actor.uid + ':' + actor.role;
const url = (actor, draft) => curriculum + '?' + new URLSearchParams({ workspaceId: actor.workspaceId, ...(draft && { draft }) });
async function seed(actor, bytes, accounts) {
  await actor.page.goto(base + '/dashboard/settings');
  await actor.page.evaluate(({ storageKey, bytes, accounts }) => {
    localStorage.setItem('visionary_workspace_v2', JSON.stringify({ version: 2, data: {}, relationships: [],
      people: accounts.map(({ uid, role }) => ({ id: uid, roles: [role] })),
      workspaces: accounts.map(({ uid, role }) => ({ id: uid + ':' + role, personId: uid, role })) }));
    localStorage.setItem(storageKey, bytes);
  }, { storageKey, bytes, accounts: accounts.map(({ uid, role }) => ({ uid, role })) });
}
const device = page => page.evaluate(key => localStorage.getItem(key), storageKey);

try {
  Object.assign(process.env, { DATA_LOCAL_MIGRATION_ENABLED: 'true', DATA_WORKSPACE_SETTINGS_ENABLED: 'true' });
  realm = await startCurriculumRealm({ root, workDir, databaseUrl, config: { base, apiPort,
    authHost: '127.0.0.1:' + authPort, firestoreHost: '127.0.0.1:' + firestorePort, hubPort,
    isolatedFrontendBuild: true, productionDocumentsCommit: commit } });
  const { f } = realm;
  assert.match(f.schema, /^data02_[a-f0-9]{32}$/);
  const schema = '"' + f.schema + '"', role = '"' + f.runtimeRole + '"';
  await f.admin.$executeRawUnsafe('REVOKE ALL ON ' + schema + '.curriculum_drafts FROM ' + role);
  const grants = await readFile(join(root, 'infrastructure/gcp/local-migration/curriculum-draft-grants.sql'), 'utf8');
  for (const sql of grants.replace(/^--.*$/gm, '').split(';').filter(statement => statement.trim())) {
    await f.admin.$executeRawUnsafe(sql.replaceAll('product.', schema + '.').replaceAll('WORKSPACE_ROLE', role));
  }
  const { checkCurriculumDraftAccess } = backend.req('./dist/src/platform/production-readiness.js');
  await f.runtime.$transaction(checkCurriculumDraftAccess);
  await assert.rejects(f.runtime.$executeRaw`UPDATE curriculum_drafts SET original='{}'::jsonb`, /permission denied/i);
  await f.admin.$executeRawUnsafe('GRANT UPDATE (original) ON ' + schema + '.curriculum_drafts TO ' + role);
  await assert.rejects(f.runtime.$transaction(checkCurriculumDraftAccess), /curriculum drafts are unavailable/i);
  await f.admin.$executeRawUnsafe('REVOKE UPDATE (original) ON ' + schema + '.curriculum_drafts FROM ' + role);

  browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--no-proxy-server'] });
  const student = await account('student');
  const teacher = await account('teacher');
  const page = student.page;
  const selection = { board: 'CBSE', classLevel: 'Class 9', subject: 'Earlier applied geometry' };
  const date = new Date(Date.now() - 86400_000).toISOString();
  const mine = earlierGraph(selection, 'Geometry of paper models');
  const blank = earlierGraph({ ...selection, subject: 'Generated placeholder' });
  const sample = { syllabus: { id: 'sample:math', status: 'sample', title: 'Bundled sample cache' }, topics: [], concepts: [] };
  const unknown = earlierGraph({ ...selection, subject: 'Outline without matching ownership' }, 'Other local owner');
  const other = earlierGraph({ ...selection, subject: 'Separate teaching worksheet' }, 'Teacher-owned outline');
  const gap = (actor, graph) => ({ board: graph.syllabus.board, classLevel: graph.syllabus.classLevel, subject: graph.syllabus.subject,
    user_id: actor.uid, timestamp: date, syllabusId: graph.syllabus.id });
  const owned = { graphs: [mine, blank, sample, unknown], aliases: { [mine.concepts[0].id]: 'official:coordinate-geometry' },
    gaps: [gap(student, mine), gap(student, blank), gap(teacher, unknown)] };
  const separate = { graphs: [other], aliases: {}, gaps: [gap(teacher, other)] };
  const original = JSON.stringify({ version: 1, spaces: { [source(student)]: owned, [source(teacher)]: separate } });
  await seed(student, original, [student, teacher]);
  await button(page, 'Review device records').click();
  await page.getByText('Reviewed curriculum drafts: 1', { exact: true }).waitFor();
  await page.getByText('Reviewed curriculum cache will be removed after confirmation.', { exact: true }).waitFor();
  await page.getByText('Curriculum copies that need review stay on this device.', { exact: true }).waitFor();
  assert.equal(await device(page), original);
  assert.deepEqual((await call(student, url(student))).items, []);

  const interrupted = '**/api/account/migration/local/status?*';
  await page.route(interrupted, route =>
    new URL(route.request().url()).searchParams.has('sourceDigest') ? route.abort('failed') : route.continue());
  const written = page.waitForResponse(response => response.url().endsWith('/batches') && response.ok());
  await button(page, 'Move reviewed records').click();
  const batch = await written;
  assert.deepEqual(batch.request().postDataJSON().records, { curriculumDrafts: [{
    id: mine.syllabus.id, selection, labels: { chapter: 'Geometry of paper models', topic: 'Topic 1', concept: 'Concept 1' },
    recordedAt: date, mappedConcept: 'official:coordinate-geometry',
  }] });
  await page.getByText('The transfer was interrupted. Retry to continue. Your device copy is still here.', { exact: true }).waitFor();
  assert.equal(await device(page), original);
  assert.equal(await f.db.curriculumDraft.count({ where: { uid: student.uid, confirmedAt: null } }), 1);
  assert.deepEqual((await call(student, url(student))).items, []);
  await page.unroute(interrupted);
  const replayed = page.waitForResponse(response => response.url().endsWith('/batches') && response.ok());
  await button(page, 'Try again').click();
  assert.equal((await (await replayed).json()).replayed, true);
  await page.getByText('Saved one earlier curriculum draft to your account.', { exact: true }).waitFor();
  const retained = JSON.parse(await device(page));
  assert.deepEqual(retained.spaces[source(student)], { graphs: [unknown], aliases: {}, gaps: [gap(teacher, unknown)] });
  assert.deepEqual(retained.spaces[source(teacher)], separate);
  const drafts = (await call(student, url(student))).items;
  assert.equal(drafts.length, 1);
  const [draft] = drafts;
  assert.equal(draft.revision, 1);
  await call(teacher, url(student, draft.id), undefined, 404);
  await call(teacher, url(teacher, draft.id), undefined, 404);
  note('Only the authored outline was uploaded. The interrupted readback kept the backup. Replay confirmed one draft and cleanup retained the unowned and ambiguous copies.');

  await page.getByRole('link', { name: 'Open earlier curriculum drafts', exact: true }).click();
  await page.getByRole('textbox', { name: 'Chapter name', exact: true }).waitFor();
  const returned = await signIn(student, { viewport: { width: 390, height: 844 } });
  const path = outlines + '&draft=' + draft.id;
  const document = await returned.page.request.get('http://127.0.0.1:' + apiPort + path);
  assert.equal(document.status(), 200);
  assert.equal(document.headers()['x-visionary-revision'], commit);
  assert.match(document.headers()['cache-control'], /no-store/);
  const html = (await document.text()).replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
  assert.match(html, /<fieldset disabled=""[^>]*>[\s\S]*?value="Geometry of paper models"/);
  assert.match(html, /value="Geometry of paper models"/);
  assert.match(html, /official:coordinate-geometry/);
  assert.doesNotMatch(html, /Bundled sample cache|Other local owner|Teacher-owned outline/);
  await returned.page.goto(base + path);
  const title = returned.page.getByRole('textbox', { name: 'Chapter name', exact: true });
  await title.and(returned.page.locator('input:enabled')).waitFor();
  await returned.page.clock.install();
  await returned.page.clock.pauseAt(await returned.page.evaluate(() => Date.now() + 100));
  await title.fill('Geometry models and scale');
  await returned.page.context().setOffline(true);
  await returned.page.clock.resume();
  await returned.page.getByText('Reconnect to save changes to this draft.', { exact: true }).waitFor();
  assert.equal(await title.isEnabled(), false);
  assert.equal(await title.inputValue(), 'Geometry models and scale');
  assert.equal((await call(student, url(student, draft.id))).draft.revision, 1);
  const outlineRead = url => url.pathname === curriculum;
  const failedRead = route => route.fulfill({ status: 503, json: { message: 'Temporary draft read failure' } });
  await returned.page.route(outlineRead, failedRead);
  try {
    await returned.page.context().setOffline(false);
    await returned.page.getByText('The saved draft could not be checked.', { exact: true }).waitFor();
    assert.equal(await title.isEnabled(), false);
    assert.equal(await title.inputValue(), 'Geometry models and scale');
  } finally {
    await returned.page.unroute(outlineRead, failedRead);
  }
  const [response] = await Promise.all([
    returned.page.waitForResponse(response => response.url().endsWith('/curriculum-drafts/labels')),
    button(returned.page, 'Try again').click(),
  ]);
  const result = await response.json();
  assert.equal(response.status(), 200, result.message);
  const command = response.request().postDataJSON();
  assert.equal(result.draft.revision, 2);
  assert.equal((await call(student, curriculum + '/labels', command)).draft.revision, 2);
  await call(student, curriculum + '/labels', { ...command, labels: { ...command.labels, chapter: 'Changed replay' } }, 409);
  await call(student, curriculum + '/labels', { ...command, commandId: randomUUID() }, 409);
  await returned.page.getByText('Saved to your account', { exact: true }).waitFor();
  assert.equal((await call(student, url(student, draft.id))).draft.labels.chapter, 'Geometry models and scale');
  proof.draft = { importedRevision: draft.revision, savedRevision: result.draft.revision,
    documentRequestId: document.headers()['x-request-id'], batchRequestId: batch.headers()['x-request-id'],
    saveRequestId: response.headers()['x-request-id'] };
  await returned.page.screenshot({ path: join(workDir, 'earlier-curriculum-phone.png') });
  note('A fresh sign-in rendered the exact title in the initial document. An interrupted connection and failed reconnect read kept the edit visible and paused changes. After a confirmed retry the revised title synced to the earlier sign-in. A stale command and a changed replay were declined.');

  const teacherBackup = JSON.stringify({ version: 1, spaces: { [source(teacher)]: { graphs: [sample], aliases: {}, gaps: [] } } });
  await seed(teacher, teacherBackup, [teacher]);
  await button(teacher.page, 'Review device records').click();
  await button(teacher.page, 'Remove reviewed curriculum cache').click();
  await teacher.page.getByText('Reviewed curriculum cache removed.', { exact: true }).waitFor();
  assert.equal(await device(teacher.page), null);
  assert.deepEqual((await call(teacher, url(teacher))).items, []);
  proof.passed = true;
} finally {
  await writeFile(join(workDir, 'proof.json'), JSON.stringify(proof, null, 2) + '\n');
  console.log('Evidence ' + workDir);
  await browser?.close();
  await realm?.close();
}
