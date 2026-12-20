import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import fixture from '../../backend/tests/contracts/data-02/postgres-fixture.cjs';
import { startCurriculumRealm } from './curriculum-realm.mjs';
import { liveIdentity, loginViaUi } from './qa-session.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const databaseUrl = process.env.DATA_TEST_DATABASE_URL;
assert.ok(databaseUrl, 'Use a disposable PostgreSQL database.');
const evidence = await mkdtemp(join(tmpdir(), 'visionary-career-direction-'));
const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
const proof = { commit, passed: false, environment: 'Compiled SSR, disposable PostgreSQL, Firebase emulators', assertions: [], roles: {} };
const note = message => { proof.assertions.push(message); console.log(message); };
const password = 'Direction-' + randomBytes(18).toString('hex');
const workspaceKey = 'visionary_workspace_v2';
const editorKey = 'visionary_resource_editor_v1';
const transferPath = '/api/account/migration/local';
const ts = '2026-10-02T09:00:00.000Z';
let realm, browser;

const listeners = await Promise.all(Array.from({ length: 5 }, async () => {
  const listener = createServer();
  await new Promise((resolve, reject) => listener.once('error', reject).listen(0, '127.0.0.1', resolve));
  return listener;
}));
const [port, apiPort, authPort, firestorePort, hubPort] = listeners.map(listener => listener.address().port);
await Promise.all(listeners.map(listener => new Promise(resolve => listener.close(resolve))));
const base = 'http://127.0.0.1:' + port;
const button = (page, name) => page.getByRole('button', { name, exact: true });

async function request(actor, path, data, status = 200) {
  const headers = { Accept: 'application/json', 'X-Visionary-Account': actor.uid };
  const api = actor.page.request;
  const response = data === undefined ? await api.get(base + path, { headers }) : await api.post(base + path, {
    headers: { ...headers, Origin: base, 'X-CSRF-Token': (await (await api.get(base + '/api/auth/csrf')).json()).token }, data,
  });
  const body = await response.json();
  assert.equal(response.status(), status, path + ' ' + JSON.stringify(body));
  if (status === 200 && data === undefined && path.includes('/career/')) assert.match(response.headers()['cache-control'], /no-store/);
  return body;
}

async function signIn(email, viewport) {
  const context = await browser.newContext({ reducedMotion: 'reduce', viewport });
  const page = await context.newPage();
  await loginViaUi(page, base, { email, password });
  return page;
}

async function account(role) {
  const uid = randomUUID(), email = uid + '@example.test';
  await realm.admin.createUser({ uid, email, password, emailVerified: true });
  const page = await signIn(email);
  const fields = role === 'teacher'
    ? { teacher_category: 'school', board: 'CBSE', medium: 'English', teacher_role: 'subject_teacher' }
    : { career_goal: 'Develop professional skills', medium: 'English' };
  const actor = { uid, email, page };
  await request(actor, '/api/auth/onboarding', { full_name: 'Earlier direction ' + role, age_band: 'adult',
    identity: role, preferred_language: 'en', ...fields }, 201);
  await request(actor, '/api/auth/onboarding/introduction', {}, 201);
  await request(actor, '/api/account/workspace/provision', { commandId: randomUUID(), payload: { source: 'manual' } }, 201);
  await page.goto(base + '/dashboard/home');
  await page.locator('.workspace-shell').waitFor();
  const identity = await liveIdentity(page);
  assert.equal(identity.personId, uid);
  assert.equal(identity.role, role);
  assert.ok(identity.workspaceId);
  return { ...actor, workspaceId: identity.workspaceId, role };
}

async function applyReleaseGrants(f) {
  const schema = '"' + f.schema + '"', role = '"' + f.runtimeRole + '"';
  const tables = ['resources', 'career_goals', 'career_evidence', 'self_reviews', 'portfolio_shares', 'career_commands',
    'career_direction_drafts', 'local_migrations', 'local_migration_batches', 'local_migration_items'];
  await f.admin.$executeRawUnsafe('REVOKE ALL ON ' + tables.map(table => schema + '.' + table).join(', ') + ' FROM ' + role);
  for (const file of ['classroom/grants.sql', 'local-migration/grants.sql', 'career/grants.sql']) {
    const source = await readFile(join(root, 'infrastructure/gcp', file), 'utf8');
    for (const sql of source.replace(/^--.*$/gm, '').split(';').filter(statement => statement.trim())) {
      await f.admin.$executeRawUnsafe(sql.replaceAll('product.', schema + '.').replaceAll('WORKSPACE_ROLE', role));
    }
  }
  const { verifyCareerAccess } = fixture.req('./dist/src/career/career-database.js');
  await f.runtime.$transaction(tx => verifyCareerAccess(tx, true));
  await assert.rejects(f.runtime.$executeRawUnsafe('UPDATE ' + schema + '.career_direction_drafts SET original=original'), /permission denied/i);
  await assert.rejects(f.runtime.$executeRawUnsafe('DELETE FROM ' + schema + '.career_direction_drafts'), /permission denied/i);
}

function earlierDevice(owner, outsider) {
  const teaching = owner.role === 'teacher';
  const space = owner.uid + ':' + owner.role, otherSpace = outsider.uid + ':' + outsider.role;
  const original = { id: randomUUID(), kind: 'goal', title: teaching ? 'Original classroom practice goal' : 'Original portfolio direction',
    body: 'Earlier notes from the saved version.', status: 'draft', audience: 'Personal', updatedAt: ts,
    ...(!teaching && { conceptId: 'earlier-evidence-track' }) };
  const edited = { title: teaching ? 'Improve written mathematics feedback' : 'Develop a data storytelling portfolio',
    body: 'Compare two examples before deciding what to keep.' };
  const slot = (teaching ? original.id : 'new:career-direction') + ':tab:' + randomUUID();
  const draft = teaching ? { ...original, ...edited, status: 'reviewed' } : { id: original.id, ...edited, conceptId: original.conceptId };
  const baseRevision = teaching ? JSON.stringify([original.updatedAt, original.title, original.body, original.status,
    original.audience, null, null, null, null]) : JSON.stringify(original);
  const pending = teaching ? {
    'new:lesson': { draft: { title: 'A separate private lesson sketch', body: 'Examples first.',
      kind: 'lesson', status: 'draft', audience: 'Personal' }, savedAt: ts },
  } : {};
  const archived = { ...original, id: randomUUID(), title: 'Retained archived direction', status: 'archived' };
  const shared = { ...original, id: randomUUID(), title: 'Retained direction with sharing', audience: 'Class' };
  const foreign = { ...original, id: randomUUID(), title: 'Unrelated account direction' };
  const workspace = { version: 2, people: [{ id: owner.uid, roles: [owner.role] }, { id: outsider.uid, roles: [outsider.role] }],
    workspaces: [{ id: space, personId: owner.uid, role: owner.role }, { id: otherSpace, personId: outsider.uid, role: outsider.role }],
    data: { [space]: { resources: [original, archived, shared] }, [otherSpace]: { resources: [foreign] } }, relationships: [] };
  const editor = { version: 1, spaces: { [space]: { [slot]: { draft, baseRevision, savedAt: ts }, ...pending },
    [otherSpace]: { 'new:goal': { draft: foreign, savedAt: ts } } } };
  return { workspace, editor, space, otherSpace, original, edited };
}

async function serverMarkup(actor, path, title) {
  const response = await actor.page.request.get('http://127.0.0.1:' + apiPort + path);
  assert.equal(response.status(), 200);
  assert.equal(response.headers()['x-visionary-revision'], commit);
  assert.match(response.headers()['cache-control'], /no-store/);
  const actual = (await response.text()).replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
  assert.ok(actual.includes(title), 'The initial server document did not contain the saved goal.');
  return response.headers()['x-request-id'];
}

async function verifyRole(owner, outsider) {
  const { page, role } = owner;
  const teaching = role === 'teacher';
  const dashboardPath = teaching ? '/dashboard/growth' : '/dashboard/career';
  const apiPath = '/api/workspaces/' + owner.workspaceId + '/career';
  const otherPath = '/api/workspaces/' + outsider.workspaceId + '/career';
  const source = earlierDevice(owner, outsider);
  await page.evaluate(({ workspaceKey, editorKey, workspace, editor }) => {
    localStorage.setItem(workspaceKey, JSON.stringify(workspace));
    localStorage.setItem(editorKey, JSON.stringify(editor));
  }, { workspaceKey, editorKey, ...source });
  const device = () => page.evaluate(keys => keys.map(key => JSON.parse(localStorage.getItem(key))), [workspaceKey, editorKey]);
  await page.goto(base + '/dashboard/settings');
  const panel = page.getByRole('region', { name: teaching ? 'Move earlier teaching drafts' : 'Move saved work from this device' });
  await button(panel, 'Review device records').click();
  const review = panel.getByRole('list', { name: 'Earlier goal drafts', exact: true });
  await review.getByText(source.edited.title, { exact: true }).waitFor();
  assert.deepEqual(await review.locator('li').allTextContents(), [source.edited.title]);
  if (teaching) await panel.getByText('A separate private lesson sketch', { exact: true }).waitFor();
  const phone = { ...owner, page: await signIn(owner.email, { width: 390, height: 844 }) };
  const before = await request(phone, apiPath + '/goals');
  assert.deepEqual(before.directions.items, []);
  let commitRequests = 0;
  const held = [];
  const originalCommit = base + transferPath + '/*/commit';
  await page.route(originalCommit, async route => {
    commitRequests++;
    if (commitRequests !== 1) return route.continue();
    let response;
    try {
      const rows = await request(phone, apiPath + '/goals');
      assert.equal(rows.directions.items.length, 0);
      response = await route.fetch();
      assert.equal(response.ok(), true, await response.text());
      const receipt = await response.json();
      assert.equal(receipt.counts.careerDirections, 1);
      await route.abort('failed');
    } catch (error) {
      held.push(error);
      if (response) await route.fulfill({ response });
      else await route.abort('failed');
    }
  });
  await button(panel, 'Move reviewed records').click();
  await panel.getByText('The transfer was interrupted. Retry to continue. Your device copy is still here.', { exact: true }).waitFor();
  if (held.length) throw held[0];
  assert.deepEqual(await device(), [source.workspace, source.editor]);
  const confirmed = await request(phone, apiPath + '/goals');
  assert.equal(confirmed.directions.items.length, 1);
  const id = confirmed.directions.items[0].id;
  const detailPath = dashboardPath + '?direction=' + id;
  const initialRequest = await serverMarkup(phone, detailPath, source.edited.title);
  await phone.page.goto(base + detailPath);
  const editor = phone.page.getByRole('region', { name: 'Earlier goal draft', exact: true });
  const title = editor.getByRole('textbox', { name: teaching ? 'Teaching goal' : 'Career or skill goal', exact: true });
  const category = editor.getByRole('textbox', { name: teaching ? 'Teaching area' : 'Professional category', exact: true });
  const skill = editor.getByRole('textbox', { name: /^(Skill track|Skill to develop|Skill to improve)$/ });
  const outcome = editor.getByLabel('What would useful progress look like?');
  assert.equal(await title.inputValue(), source.edited.title);
  assert.equal(await outcome.inputValue(), source.edited.body);
  assert.equal(await category.inputValue(), '');
  assert.equal(await skill.inputValue(), '');
  assert.equal(await button(editor, 'Create goal').isDisabled(), true);
  await editor.getByText('Earlier saved direction', { exact: true }).click();
  await editor.getByText(source.original.title, { exact: true }).waitFor();
  const previous = await request(phone, apiPath + '/goals?direction=' + id);
  assert.equal(previous.directions.selected.original.draft.conceptId, source.original.conceptId);
  assert.deepEqual(previous.directions.selected.data,
    { title: source.edited.title, category: '', skill: '', outcome: source.edited.body });
  const revised = 'Read the findings again. Then decide what is ready to show.';
  const save = phone.page.waitForResponse(response => response.url().endsWith('/directions/' + id) &&
    response.request().method() === 'POST' && response.ok());
  await outcome.fill(revised);
  await title.focus();
  await save;
  await editor.getByText('Saved to your account', { exact: true }).waitFor();
  await button(panel, 'Try again').click();
  await panel.getByText('Saved one earlier goal draft to your account.', { exact: true }).waitFor();
  const href = await panel.getByRole('link', { name: 'Open earlier goal drafts', exact: true }).getAttribute('href');
  assert.equal(href, detailPath);
  const [workspace, slots] = await device();
  assert.deepEqual(workspace.data[source.space].resources, source.workspace.data[source.space].resources.slice(1));
  assert.deepEqual(workspace.data[source.otherSpace], source.workspace.data[source.otherSpace]);
  assert.deepEqual(slots.spaces, { [source.otherSpace]: source.editor.spaces[source.otherSpace] });
  assert.equal((await request(owner, apiPath + '/goals?direction=' + id)).directions.selected.data.outcome, revised);
  await request(outsider, otherPath + '/goals?direction=' + id, undefined, 404);
  await request(outsider, apiPath + '/goals?direction=' + id, undefined, 404);
  await request(owner, apiPath + '/directions/' + id, { version: 1, commandId: randomUUID(), expectedRevision: 1,
    ...(teaching && { goalKind: 'teaching' }), data: previous.directions.selected.data }, 409);
  await phone.page.screenshot({ path: join(evidence, role + '.png'), animations: 'disabled' });

  await category.fill(teaching ? 'Formative assessment' : 'Data communication');
  await skill.fill(teaching ? 'Written feedback' : 'Narrative analysis');
  await title.focus();
  await phone.page.waitForFunction(() => {
    const create = [...document.querySelectorAll('button')].find(element => element.textContent.trim() === 'Create goal');
    return create && !create.disabled;
  });
  await button(editor, 'Create goal').click();
  await phone.page.waitForURL(url => url.searchParams.get('goal') === id);
  const goal = (await request(owner, apiPath + '/goals?goal=' + id)).selected;
  assert.equal(goal.revision, 1);
  assert.equal(goal.data.outcome, revised);
  assert.equal(goal.data.category, teaching ? 'Formative assessment' : 'Data communication');
  assert.equal(goal.data.skill, teaching ? 'Written feedback' : 'Narrative analysis');
  const converted = (await request(owner, apiPath + '/goals?direction=' + id)).directions;
  assert.equal(converted.selected.goalId, id);
  assert.equal(converted.selected.original.draft.outcome, source.edited.body);
  assert.deepEqual(converted.items, []);
  assert.equal(commitRequests, 2);
  proof.roles[role] = { documentRequestId: initialRequest, goalRevision: goal.revision, transferCommits: commitRequests };
  note(role + ': confirmed private transfer, exact SSR restoration, interrupted receipt replay, permission checks and explicit goal creation passed.');
}

console.log('Career direction proof: ' + join(evidence, 'proof.json'));
try {
  Object.assign(process.env, { DATA_CAREER_ENABLED: 'true', DATA_CLASSROOM_ENABLED: 'true', DATA_LOCAL_MIGRATION_ENABLED: 'true' });
  realm = await startCurriculumRealm({ root, workDir: evidence, databaseUrl, note,
    config: { base, apiPort, authHost: '127.0.0.1:' + authPort, firestoreHost: '127.0.0.1:' + firestorePort,
      hubPort, isolatedFrontendBuild: true, productionDocumentsCommit: commit } });
  await applyReleaseGrants(realm.f);
  note('The scoped workspace role passes Career readiness and cannot replace or delete a transferred original.');
  browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--no-proxy-server'] });
  const teacher = await account('teacher'), professional = await account('professional');
  await verifyRole(teacher, professional);
  await verifyRole(professional, teacher);
  proof.passed = true;
} catch (error) {
  proof.failure = error.stack;
  throw error;
} finally {
  await writeFile(join(evidence, 'proof.json'), JSON.stringify(proof, null, 2) + '\n');
  await browser?.close();
  await realm?.close();
}
