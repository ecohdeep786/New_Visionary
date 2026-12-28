import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import fixture from '../../backend/tests/contracts/data-01/postgres-fixture.cjs';
import worker from '../../infrastructure/gcp/build-worker/worker.cjs';
import service from '../../infrastructure/gcp/build-worker/app-service.cjs';
import { startCurriculumRealm } from './curriculum-realm.mjs';
import { liveIdentity, loginViaUi } from './qa-session.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
const databaseUrl = process.env.DATA_TEST_DATABASE_URL;
assert.ok(databaseUrl, 'Use a disposable PostgreSQL database.');
const evidence = await mkdtemp(join(tmpdir(), 'visionary-build-apps-'));
const proof = { commit, environment: 'Compiled SSR, PostgreSQL, Firebase emulators and the isolated Build worker and action service', checks: [] };
const note = message => { proof.checks.push(message); console.log(message); };
const button = (page, name) => page.getByRole('button', { name, exact: true });
const frame = (page, title = 'Interactive preview') => page.frameLocator('iframe[title="' + title + '"]');
const digest = value => createHash('sha256').update(value).digest('hex');
const appSource = [
  'export const initialState = () => ({ total: 0 });',
  'export function onAction(state, action) {',
  '  if (action.name === "add") return { total: state.total + Number(action.fields.quantity) };',
  '  if (action.name === "sample") return { total: state.total + 1 };',
  '  throw new Error("Unknown action");',
  '}',
  'export const render = state => \'<style>body{font:16px system-ui;background:#fcfcfd;color:#15152c;margin:0}main{padding:24px}h1{font-size:1.3rem}output{display:block;color:#4740a3;font-size:1.6rem;margin:16px 0}label{display:block}input,button{font:inherit;padding:6px 10px;max-width:100%}button{margin:6px 4px 0 0}</style><main><h1>Field observation log</h1><output>Samples: \' + state.total + \'</output><form data-action="add"><label for="quantity">Sample quantity</label><input id="quantity" name="quantity" type="number" value="1"><button type="submit">Save samples</button></form><button data-action="sample">Add one sample</button></main>\';',
].join('\n');
const actionServer = service.createAppServer().listen(0, '127.0.0.1');
let realm, browser, pool, workerRole, running;

async function api(page, path, account, body, { status = body === undefined ? 200 : 201, headers: extra = {} } = {}) {
  const headers = { 'X-Visionary-Account': account.personId, Accept: 'application/json', ...extra };
  if (body !== undefined) {
    const csrf = await page.request.get(realm.base + '/api/auth/csrf');
    headers.Origin = realm.base;
    headers['X-CSRF-Token'] = (await csrf.json()).token;
  }
  const response = await page.request.fetch(realm.base + path, { method: body === undefined ? 'GET' : 'POST', headers,
    ...(body === undefined ? {} : { data: body }) });
  assert.equal(response.status(), status, (await response.text()).slice(0, 300));
  assert.match(response.headers()['cache-control'], /no-store/);
  return response;
}

async function signIn(identity, viewport) {
  const page = await browser.newPage({ viewport, reducedMotion: 'reduce' });
  await loginViaUi(page, realm.base, identity);
  return page;
}

async function onboard(page, name) {
  const next = button(page, 'Continue').last();
  await page.getByRole('button', { name: /I am a Learner/ }).click();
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
  await button(page, 'Start using Visionary').click();
  await page.waitForURL(/\/dashboard\/home/);
  const skip = button(page, 'Skip introduction');
  if (await skip.isVisible()) await skip.click();
  for (let attempt = 0; attempt < 50; attempt++) {
    const me = await liveIdentity(page);
    if (me?.workspaceId) return me;
    await delay(200);
  }
  throw Error('Workspace did not become available.');
}

async function configureWorker() {
  const { f } = realm;
  const schema = '"' + f.schema + '"', project = '"' + f.runtimeRole + '"';
  workerRole = 'buildapp_' + randomUUID().replaceAll('-', '');
  const role = '"' + workerRole + '"';
  await f.admin.$executeRawUnsafe("CREATE ROLE " + role + " LOGIN PASSWORD 'synthetic-local-only'");
  const tables = ['project_drafts', 'project_source_snapshots', 'build_revision_sources', 'project_draft_commands',
    'build_runs', 'build_run_events', 'build_runner_health', 'build_deployments', 'build_deployment_reviews', 'build_app_states', 'build_app_commands'];
  await f.admin.$executeRawUnsafe('REVOKE ALL ON ' + tables.map(name => schema + '.' + name).join(', ') + ' FROM ' + project);
  for (const file of ['project-source-editor/grants.sql', 'build-worker/grants.sql', 'build-deployments/grants.sql', 'build-deployments/app-grants.sql']) {
    const grants = await readFile(join(root, 'infrastructure/gcp', file), 'utf8');
    for (const sql of grants.replace(/^--.*$/gm, '').split(';').filter(line => line.trim())) {
      await f.admin.$executeRawUnsafe(sql.replaceAll('product.', schema + '.').replaceAll(' SCHEMA product ', ' SCHEMA ' + schema + ' ')
        .replaceAll('PROJECT_ROLE', project).replaceAll('BUILD_WORKER_ROLE', role));
    }
  }
  const { req } = fixture;
  await f.runtime.$transaction(req('./dist/src/projects/project-source-authority.js').verifyProjectSourceAccess);
  await f.runtime.$transaction(req('./dist/src/projects/project-app-authority.js').verifyProjectAppAccess);
  const url = new URL(f.config.runtimeUrl);
  const identity = { host: url.hostname, port: Number(url.port || 5432), database: url.pathname.slice(1),
    password: decodeURIComponent(url.password), user: workerRole, schema: f.schema };
  pool = worker.createPool(identity);
  running = worker.runQueue(pool, identity, 15_000, true);
  for (let attempt = 0; attempt < 60; attempt++) {
    const status = await pool.query("SELECT profile FROM build_runner_health WHERE profile='interactive-v1'");
    if (status.rowCount) return;
    await delay(200);
  }
  await running;
  throw Error('Interactive worker did not register.');
}

try {
  await once(actionServer, 'listening');
  const actionOrigin = 'http://127.0.0.1:' + actionServer.address().port;
  const runtime = new (fixture.req('./dist/src/projects/project-app-runtime.js').BuildAppRuntime)('https://build-app-fixture.a.run.app',
    async () => ({ Authorization: 'Bearer fixture.header.signature' }),
    async (url, options) => {
      assert.equal(url, 'https://build-app-fixture.a.run.app/build/action');
      assert.equal(options.redirect, 'error');
      assert.equal(options.headers.get('Authorization'), 'Bearer fixture.header.signature');
      return fetch(actionOrigin + '/build/action', options);
    });
  const offset = Number(process.env.BUILD_APP_QA_OFFSET ?? 0);
  assert.ok(Number.isInteger(offset) && offset >= 0 && offset < 1000);
  realm = await startCurriculumRealm({ root, workDir: evidence, databaseUrl, note,
    config: { base: 'http://127.0.0.1:' + (4490 + offset), apiPort: 3090 + offset,
      authHost: '127.0.0.1:' + (59390 + offset), firestoreHost: '127.0.0.1:' + (58390 + offset),
      hubPort: 44390 + offset, isolatedFrontendBuild: true, syntheticProjects: true, syntheticProjectSources: true,
      syntheticBuildAppRuntime: runtime, productionDocumentsCommit: commit } });
  const identity = { email: randomUUID() + '@example.test', password: 'BuildApp-' + randomBytes(16).toString('hex') };
  const otherIdentity = { ...identity, email: randomUUID() + '@example.test' };
  for (const user of [identity, otherIdentity]) await realm.admin.createUser({ ...user, emailVerified: true });
  browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--no-proxy-server'] });
  const desktop = { width: 1440, height: 960 };
  const first = await signIn(identity, desktop);
  const owner = await onboard(first, 'Field learner');
  const second = await signIn(identity, { width: 390, height: 844 });
  const other = await signIn(otherIdentity, desktop);
  const stranger = await onboard(other, 'Other learner');
  console.log('Independent browser sessions are signed in.');
  const rootApi = '/api/workspaces/' + owner.workspaceId + '/projects';
  const title = 'Field observation log';
  const project = await (await api(first, rootApi, owner, { commandId: randomUUID(), title })).json();
  const path = rootApi + '/' + project.projectId;
  const route = '/dashboard/build?project=' + project.projectId;
  let draft = await (await api(first, path + '/drafts', owner)).json();
  for (const [file, text] of [['app.js', appSource], ['visionary.app.json', '{"version":1,"entry":"app.js"}']]) {
    draft = await (await api(first, path + '/drafts', owner, { version: 1, commandId: randomUUID(), operation: 'create',
      expectedHeadRevision: 0, expectedDraftRevision: draft.revision, path: file, text, selection: { start: 0, end: 0, scrollTop: 0 } })).json();
  }
  await api(first, path + '/revisions', owner, { commandId: randomUUID(), baseRevision: 0,
    draft: { title, body: 'Collect field observations across two sessions.', status: 'draft', milestones: [false, false, false] },
    sourceDraft: { revision: draft.revision, digest: draft.manifestDigest } });
  console.log('The interactive app source revision is saved.');
  await configureWorker();
  await first.goto(realm.base + route);
  const started = first.waitForResponse(response => response.url().endsWith(path + '/runs') && response.request().method() === 'POST');
  await button(first, 'Run revision 1').click();
  const runResponse = await started;
  assert.equal(runResponse.status(), 201);
  const { run } = await runResponse.json();
  const runRoute = route + '&revision=1&run=' + run.runId;
  const actionPath = path + '/interactive/runs/' + run.runId + '/actions';
  const frameUrl = path + '/interactive/runs/' + run.runId + '/frame';
  const samples = (page, count, title) => frame(page, title).getByText('Samples: ' + count, { exact: true }).waitFor();
  const add = (page, title) => button(frame(page, title), 'Add one sample').click();
  await samples(first, 0);
  const ssr = await first.request.get('http://127.0.0.1:' + realm.apiPort + runRoute);
  assert.equal(ssr.status(), 200);
  assert.equal(ssr.headers()['x-visionary-revision'], commit);
  assert.match(ssr.headers()['cache-control'], /private, no-store/);
  const frameSources = response => response.headers()['content-security-policy'].split('; ').find(value => value.startsWith('frame-src '));
  const loginDocument = await first.request.get('http://127.0.0.1:' + realm.apiPort + '/login');
  assert.ok(frameSources(ssr).includes('https://' + new URL(realm.base).host + '/api/workspaces/'));
  assert.equal(frameSources(loginDocument), frameSources(ssr));
  assert.match(await ssr.text(), /title="Interactive preview" sandbox="allow-scripts"/);
  const framed = await first.request.get(realm.base + frameUrl, { headers: { 'Sec-Fetch-Dest': 'iframe', 'Sec-Fetch-Site': 'same-origin' } });
  assert.equal(framed.status(), 200);
  assert.match(framed.headers()['content-security-policy'], /sandbox allow-scripts; default-src 'none'; script-src 'nonce-[^']+'/);
  assert.doesNotMatch(framed.headers()['content-security-policy'], /allow-same-origin/);
  assert.equal((await first.request.get(realm.base + frameUrl)).status(), 404);
  await api(other, actionPath, stranger, { version: 1, commandId: randomUUID(), expectedRevision: 0, action: { name: 'sample', fields: {} } }, { status: 404 });
  assert.equal((await other.request.get(realm.base + frameUrl, { headers: { 'Sec-Fetch-Dest': 'iframe', 'Sec-Fetch-Site': 'same-origin' } })).status(), 404);
  note('The leased runner generated the pinned preview. Compiled SSR served it only within the signed-in project.');
  await frame(first).getByLabel('Sample quantity').fill('2');
  const submitted = first.waitForResponse(response => response.url().endsWith(actionPath) && response.request().method() === 'POST');
  await button(frame(first), 'Save samples').click();
  const submission = await submitted;
  assert.equal(submission.status(), 201, (await submission.text()).slice(0, 300));
  await samples(first, 2);
  await second.goto(realm.base + runRoute);
  await samples(second, 2);
  await add(first);
  await samples(first, 3);
  await add(second);
  await second.getByText('The preview changed on another device. Loaded the saved state.', { exact: true }).waitFor();
  await samples(second, 3);
  assert.equal(await second.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  note('A second sign-in restored the saved form action. A stale update loaded the latest state.');

  let uncertain;
  await second.route('**' + actionPath, async intercepted => {
    const response = await intercepted.fetch();
    uncertain = intercepted.request().postDataJSON();
    assert.equal(response.status(), 201);
    await intercepted.fulfill({ status: 201, json: { version: 1 } });
  }, { times: 1 });
  await add(second);
  const retry = button(second, 'Retry action');
  await retry.waitFor();
  const receipt = second.waitForResponse(response => response.url().endsWith(actionPath) && response.ok());
  await retry.click();
  const replay = await (await receipt).json();
  assert.equal(replay.replayed, true);
  assert.equal(replay.commandId, uncertain.commandId);
  proof.run = { revision: run.projectRevision, sourceDigest: run.sourceDigest, appRevision: replay.revision };
  await samples(second, 4);
  await second.screenshot({ path: join(evidence, 'interactive-preview-mobile.png') });
  note('A missing receipt retried the same command and restored the single committed action.');

  await first.goto(realm.base + runRoute);
  await samples(first, 4);
  const quantity = frame(first).getByLabel('Sample quantity');
  await quantity.and(frame(first).locator('input:enabled')).press('Enter');
  await samples(first, 5);
  await button(first, 'Review & deploy').click();
  const review = first.getByRole('dialog');
  await frame(review, 'Artifact to deploy').getByText('Samples: 0', { exact: true }).waitFor();
  await review.getByRole('checkbox').check();
  await button(review, 'Deploy revision 1').click();
  const verified = first.getByRole('link', { name: 'Open verified release' });
  await verified.waitFor();
  const releaseRoute = await verified.getAttribute('href');
  const openedRelease = first.waitForEvent('popup');
  await verified.click();
  const releasePage = await openedRelease;
  const artifact = 'Deployed artifact';
  await samples(releasePage, 0, artifact);
  await add(releasePage, artifact);
  await samples(releasePage, 1, artifact);
  await second.goto(realm.base + releaseRoute);
  await samples(second, 1, artifact);
  await second.screenshot({ path: join(evidence, 'interactive-release-mobile.png') });
  const releaseId = new URL(releaseRoute, realm.base).searchParams.get('deployment');
  const release = await (await api(first, path + '/deployments/' + releaseId, owner)).json();
  assert.equal(release.deployment.sourceDigest, run.sourceDigest);
  assert.equal(release.deployment.artifactDigest, digest(release.artifactHtml));
  proof.release = { revision: release.deployment.projectRevision, artifactDigest: release.deployment.artifactDigest };
  await first.goto(realm.base + runRoute);
  await samples(first, 5);
  await first.screenshot({ path: join(evidence, 'interactive-preview-desktop.png') });
  note('Reviewed publication pinned the initial artifact. Its independent app state reopened on a second device while the saved run retained its own state.');
  await Promise.all([first, second, other, releasePage].map(page => page.waitForLoadState('networkidle')));
  proof.passed = true;

  if (process.env.VISIONARY_BUILD_APP_QA_PREVIEW === 'true') {
    await writeFile(join(evidence, 'release-evidence.json'), JSON.stringify(proof, null, 2));
    await writeFile(join(evidence, 'preview-access.json'), JSON.stringify({ origin: realm.base, route: runRoute, identity, commit, releaseRoute }));
    await browser.close();
    browser = undefined;
    console.log('Interactive Build preview ready', evidence);
    await new Promise(resolve => process.once('SIGINT', resolve));
  }
} catch (error) {
  console.error(error);
  throw error;
} finally {
  await writeFile(join(evidence, 'release-evidence.json'), JSON.stringify(proof, null, 2));
  await browser?.close();
  await running?.catch(() => undefined);
  await pool?.end();
  if (workerRole && realm) {
    assert.match(workerRole, /^buildapp_[a-f0-9]{32}$/);
    await realm.f.admin.$executeRawUnsafe('DROP OWNED BY "' + workerRole + '"');
    await realm.f.admin.$executeRawUnsafe('DROP ROLE "' + workerRole + '"');
  }
  await realm?.close();
  actionServer.close();
  actionServer.closeAllConnections();
  console.log('Evidence directory', evidence);
}
