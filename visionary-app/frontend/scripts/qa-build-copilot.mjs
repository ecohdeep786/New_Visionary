import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import fixture from '../../backend/tests/contracts/data-01/postgres-fixture.cjs';
import { startCurriculumRealm } from './curriculum-realm.mjs';
import { liveIdentity, loginViaUi } from './qa-session.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
const databaseUrl = process.env.DATA_TEST_DATABASE_URL;
assert.ok(databaseUrl, 'Use the disposable PostgreSQL database.');
const evidence = await mkdtemp(join(tmpdir(), 'visionary-build-copilot-'));
const report = { commit, environment: 'disposable PostgreSQL and Firebase emulators with a private model contract', checks: [] };
const note = message => { report.checks.push(message); console.log(message); };
const prompt = 'Make the observation notebook easier to present.';
const plan = { summary: 'Turn the observations into a short presentation.',
  steps: [{ title: 'Clarify the heading', detail: 'Use the heading to tell the reader what to look for.' },
    { title: 'Add a presenter note', detail: 'Keep evidence and interpretation separate.' }] };
const newHtml = '<main><h1>My observations</h1></main>';
const noteText = 'Point to the original observations before explaining what changed.';
const desktop = { width: 1440, height: 960 }, phone = { width: 390, height: 844 };
const uid = account => account.personId;
const digest = value => createHash('sha256').update(value).digest('hex');
const version = 'build-contract-v1';
const button = (page, name) => page.getByRole('button', { name, exact: true });
const copilot = page => page.getByRole('region', { name: 'Build Copilot' });
let realm, browser, workerDb, workerRole, gate;

async function eventual(read) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const result = await read();
    if (result) return result;
    await delay(200);
  }
  throw Error('The saved Copilot state did not arrive.');
}

async function api(page, path, account, command, explicitMethod) {
  const method = explicitMethod ?? (command === undefined ? 'GET' : 'POST');
  const headers = { 'X-Visionary-Account': uid(account), Accept: 'application/json' };
  if (method === 'POST') {
    const csrf = await page.request.get(realm.base + '/api/auth/csrf');
    headers.Origin = realm.base;
    headers['X-CSRF-Token'] = (await csrf.json()).token;
  }
  const response = await page.request.fetch(realm.base + path, { headers, method, ...(command !== undefined && { data: command }) });
  assert.match(response.headers()['cache-control'], /no-store/);
  return { status: response.status(), body: await response.json() };
}

async function open(identity, viewport) {
  const context = await browser.newContext({ viewport, reducedMotion: 'reduce' });
  const page = await context.newPage();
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
  return eventual(async () => {
    const me = await liveIdentity(page);
    return me?.workspaceId ? me : null;
  });
}

async function configureWorker() {
  const { f } = realm;
  const schema = '"' + f.schema + '"', project = '"' + f.runtimeRole + '"';
  workerRole = 'copilot_' + randomUUID().replaceAll('-', '');
  const role = '"' + workerRole + '"';
  await f.admin.$executeRawUnsafe("CREATE ROLE " + role + " LOGIN PASSWORD 'synthetic-local-only'");
  const tables = ['build_copilot_prompts', 'build_copilot_runs', 'build_copilot_jobs', 'build_patch_proposals', 'build_copilot_worker_health',
    'project_drafts', 'project_source_snapshots', 'build_revision_sources', 'project_draft_commands'];
  await f.admin.$executeRawUnsafe('REVOKE ALL ON ' + tables.map(name => schema + '.' + name).join(', ') + ' FROM ' + project);
  for (const file of ['project-source-editor/grants.sql', 'build-copilot/grants.sql']) {
    const grants = await readFile(join(root, 'infrastructure/gcp', file), 'utf8');
    for (const sql of grants.replace(/^--.*$/gm, '').split(';').filter(line => line.trim())) {
      await f.admin.$executeRawUnsafe(sql.replaceAll('product.', schema + '.').replaceAll(' SCHEMA product ', ' SCHEMA ' + schema + ' ')
        .replaceAll('PROJECT_ROLE', project).replaceAll('COPILOT_WORKER_ROLE', role));
    }
  }
  const { req } = fixture;
  await f.runtime.$transaction(req('./dist/src/projects/project-source-authority.js').verifyProjectSourceAccess);
  await f.runtime.$transaction(req('./dist/src/projects/project-copilot-authority.js').verifyProjectCopilotAccess);
  const url = new URL(f.config.runtimeUrl);
  url.username = workerRole;
  workerDb = fixture.client(url);
  const [rights] = await workerDb.$queryRaw`SELECT has_any_column_privilege('project_drafts','INSERT,UPDATE') AS draft,
    has_any_column_privilege('build_revisions','INSERT,UPDATE') AS revision`;
  assert.deepEqual(rights, { draft: false, revision: false });
  const runtime = new (req('./dist/src/projects/build-copilot-adapter.js').BuildCopilotAdapter)('https://build-fixture.a.run.app',
    async () => ({ Authorization: 'Bearer fixture.header.signature' }),
    async (address, options) => {
      assert.equal(options.redirect, 'error');
      assert.equal(options.headers.get('Authorization'), 'Bearer fixture.header.signature');
      if (address.endsWith('/ml/capabilities')) {
        return Response.json({ version: 1, capabilities: [{ capability: 'build', state: 'ready', adapterVersion: version }] });
      }
      assert.ok(address.endsWith('/ml/build'));
      const input = JSON.parse(options.body), encoder = new TextEncoder();
      assert.equal(options.headers.get('Idempotency-Key'), input.requestId);
      assert.equal(input.prompt, prompt);
      assert.equal(input.category, 'student');
      assert.equal(input.locale, 'en');
      assert.equal(input.version, 1);
      assert.ok(input.uid && input.workspaceId && input.sourceRevision);
      const original = input.files.find(file => file.path === 'index.html');
      assert.ok(original);
      const frame = (type, data = {}) => encoder.encode(JSON.stringify({
        version: 1, type, requestId: input.requestId, adapterVersion: version, sourceRevision: input.sourceRevision, ...data,
      }) + '\n');
      return new Response(new ReadableStream({
        async start(stream) {
          stream.enqueue(frame('plan', { plan }));
          await gate;
          stream.enqueue(frame('change', { path: 'index.html', beforeDigest: digest(original.text), text: newHtml }));
          stream.enqueue(frame('change', { path: 'speaker-notes.txt', beforeDigest: null, text: noteText }));
          stream.enqueue(frame('done'));
          stream.close();
        },
      }), { headers: { 'Content-Type': 'application/x-ndjson' } });
    });
  const { BuildCopilotWorker } = req('./dist/src/projects/build-copilot-worker.js');
  return new BuildCopilotWorker(workerDb, { role: workerRole, schema: f.schema, database: decodeURIComponent(url.pathname.slice(1)) }, runtime);
}

async function ssr(page, path, text) {
  const reply = await page.request.get('http://127.0.0.1:' + realm.apiPort + path);
  assert.equal(reply.status(), 200);
  assert.match(reply.headers()['cache-control'], /private, no-store/);
  const body = await reply.text();
  assert.ok(body.includes(text));
  assert.doesNotMatch(body, /fixture\.header|lastCommand|requestDigest|leaseToken/);
}

try {
  const offset = Number(process.env.COPILOT_QA_OFFSET ?? 0);
  assert.ok(Number.isInteger(offset) && offset >= 0 && offset < 1000);
  realm = await startCurriculumRealm({ root, workDir: evidence, databaseUrl, note,
    config: { base: 'http://127.0.0.1:' + (4280 + offset), apiPort: 3080 + offset,
      authHost: '127.0.0.1:' + (59280 + offset), firestoreHost: '127.0.0.1:' + (58280 + offset),
      hubPort: 44280 + offset, isolatedFrontendBuild: true, syntheticProjects: true, syntheticProjectSources: true,
      syntheticCopilot: true, productionDocumentsCommit: commit } });
  const worker = await configureWorker();
  const identity = { email: randomUUID() + '@example.test', password: 'Copilot-' + randomBytes(16).toString('hex') };
  const otherIdentity = { ...identity, email: randomUUID() + '@example.test' };
  for (const user of [identity, otherIdentity]) await realm.admin.createUser({ ...user, emailVerified: true });
  browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--no-proxy-server'] });
  const first = await open(identity, desktop);
  const me = await onboard(first, 'Notebook learner');
  const second = await open(identity, phone);
  const other = await open(otherIdentity, desktop);
  const stranger = await onboard(other, 'Other learner');
  const rootApi = '/api/workspaces/' + me.workspaceId + '/projects';
  const created = await api(first, rootApi, me, { commandId: randomUUID(), title: 'Observation notebook' });
  assert.equal(created.status, 201);
  const id = created.body.projectId;
  const base = rootApi + '/' + id, copilotApi = base + '/copilot', drafts = base + '/drafts';
  const path = '/dashboard/build?project=' + id;
  const read = page => api(page, copilotApi + '/runs', me).then(result => {
    assert.equal(result.status, 200);
    return result.body;
  });
  const writeFileDraft = async (page, operation, rel, text) => {
    const { body } = await api(page, drafts, me);
    const saved = await api(page, drafts, me, { version: 1, commandId: randomUUID(), operation, path: rel, text,
      expectedHeadRevision: body.headRevision, expectedDraftRevision: body.revision, selection: { start: 0, end: 0, scrollTop: 0 } });
    assert.equal(saved.status, 201);
    return saved.body;
  };
  await writeFileDraft(first, 'create', 'index.html', '<main><h1>Observations</h1></main>');
  await first.goto(realm.base + path);
  await copilot(first).getByText('Copilot is waiting for its model runtime.', { exact: true }).waitFor();
  assert.equal(await button(first, 'Generate plan').isEnabled(), false);
  await copilot(first).getByRole('textbox', { name: 'Project prompt' }).fill(prompt);
  await copilot(first).getByText('Prompt saved to your account').waitFor();
  await second.goto(realm.base + path);
  assert.equal(await copilot(second).getByRole('textbox', { name: 'Project prompt' }).inputValue(), prompt);
  await ssr(second, path, prompt);
  note('The server-rendered second sign-in restored the saved prompt while the model was disconnected.');

  assert.equal(await worker.probe(), version);
  const begin = async page => {
    await page.reload();
    await button(page, 'Generate plan').click();
    return eventual(async () => {
      const view = await read(page);
      return view.run?.status === 'queued' ? view.run : null;
    });
  };
  const earlier = await begin(first);
  const seed = await read(first);
  let release;
  gate = new Promise(resolve => { release = resolve; });
  const stream = worker.runOne(version);
  try {
    await copilot(first).getByText(plan.summary, { exact: true }).waitFor();
    assert.equal(await copilot(first).getByText('Proposed file changes', { exact: true }).count(), 0);
    await ssr(second, path, plan.summary);
  } finally { release(); }
  assert.equal(await stream, true);
  await copilot(first).getByText('Ready for review', { exact: true }).waitFor();
  await copilot(first).getByText('speaker-notes.txt', { exact: true }).waitFor();
  await copilot(first).getByRole('button', { name: 'Helpful', exact: true }).click();
  await copilot(first).getByText('Thanks for the feedback.', { exact: true }).waitFor();
  const feedback = await api(first, '/api/account/feedback', me.personId);
  assert.equal(feedback.status, 200);
  assert.ok(feedback.body.items.some(item => item.surface === 'build' && item.rating === 'good' && item.comment === ''));
  const reviewed = await read(first);
  assert.equal(reviewed.run.runId, earlier.runId);
  assert.equal(reviewed.run.changes.length, 2);
  const crossAccount = await api(other, copilotApi + '/runs/' + earlier.runId, stranger);
  assert.equal(crossAccount.status, 404);
  note('The plan reached two authenticated documents before the file events arrived. A different account could not open the run.');

  const changed = await writeFileDraft(second, 'write', 'index.html', '<main><p>Updated by the learner.</p></main>');
  const command = { version: 1, commandId: randomUUID(), proposalDigest: reviewed.run.proposalDigest, expectedDraftRevision: seed.source.draftRevision };
  assert.equal((await api(first, copilotApi + '/runs/' + earlier.runId + '/apply', me, command)).status, 409);
  assert.equal((await api(second, drafts, me)).body.manifestDigest, changed.manifestDigest);
  assert.ok(!(await api(second, drafts, me)).body.files.some(file => file.path === 'speaker-notes.txt'));
  note('A second-device edit blocked the older proposal and kept every source file intact.');

  const fresh = await begin(second);
  gate = undefined;
  assert.equal(await worker.runOne(version), true);
  await copilot(second).getByText('Ready for review', { exact: true }).waitFor();
  const htmlChange = copilot(second).locator('details').filter({ has: second.getByText('index.html', { exact: true }) });
  await htmlChange.getByText('index.html', { exact: true }).click();
  await htmlChange.getByText('Before', { exact: true }).waitFor();
  await htmlChange.getByText('After', { exact: true }).waitFor();
  await second.screenshot({ path: join(evidence, 'copilot-review-mobile.png') });
  assert.equal(await second.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  const applyPath = copilotApi + '/runs/' + fresh.runId + '/apply';
  const appliedResponse = second.waitForResponse(response => response.url().endsWith(applyPath) && response.ok());
  await button(second, 'Apply to source draft').click();
  const applied = (await appliedResponse);
  const appliedCommand = applied.request().postDataJSON();
  const receipt = await applied.json();
  const replay = await api(second, applyPath, me, appliedCommand);
  assert.equal(replay.body.replayed, true);
  assert.equal(replay.body.revision, receipt.revision);
  await first.reload();
  await copilot(first).getByText('Applied to source draft', { exact: true }).waitFor();
  assert.equal((await api(first, drafts + '?path=index.html', me)).body.file.text, newHtml);
  assert.equal((await api(first, drafts + '?path=speaker-notes.txt', me)).body.file.text, noteText);
  assert.equal((await api(first, base, me)).body.project.currentRevision, 0);
  await ssr(first, path, 'Applied to source draft');
  await first.screenshot({ path: join(evidence, 'copilot-review-desktop.png') });
  note('Explicit Apply committed both files in one draft revision. Replay returned that revision and another sign-in restored it without publishing a project version.');

  const latest = await read(first);
  const cancelled = randomUUID();
  const queued = await api(first, copilotApi + '/runs', me, { version: 1, runId: cancelled, promptRevision: latest.prompt.revision,
    prompt, projectRevision: latest.source.projectRevision, manifestDigest: latest.source.digest });
  assert.equal(queued.status, 201);
  gate = new Promise(resolve => { release = resolve; });
  const late = worker.runOne(version);
  try {
    await eventual(async () => (await read(first)).run?.plan);
    assert.equal((await api(second, copilotApi + '/runs/' + cancelled + '/cancel', me, undefined, 'POST')).body.run.status, 'cancelled');
  } finally { release(); }
  assert.equal(await late, true);
  const final = (await api(first, copilotApi + '/runs/' + cancelled, me)).body.run;
  assert.equal(final.status, 'cancelled');
  assert.equal(final.proposalDigest, null);
  const kept = await realm.f.admin.$queryRawUnsafe('SELECT count(*)::integer AS count FROM "' + realm.f.schema + '".build_copilot_jobs');
  assert.equal(kept[0].count, 0);
  note('Cancelling the active run fenced its late model output and removed the queued source snapshot.');
  report.passed = true;
  // Preview and credentials are scoped to this disposable realm.
  if (process.env.VISIONARY_COPILOT_QA_PREVIEW === 'true') {
    const preview = path + '&copilot=' + fresh.runId;
    await first.goto(realm.base + preview);
    await copilot(first).getByText('Applied to source draft', { exact: true }).waitFor();
    await writeFile(join(evidence, 'release-evidence.json'), JSON.stringify(report, null, 2));
    await writeFile(join(evidence, 'preview-access.json'), JSON.stringify({ origin: realm.base, route: preview, identity, commit }));
    await browser.close();
    browser = undefined;
    console.log('Build Copilot preview ready', evidence);
    await new Promise(resolve => process.once('SIGINT', resolve));
  }
} finally {
  await browser?.close();
  await workerDb?.$disconnect();
  if (workerRole && realm) {
    assert.match(workerRole, /^copilot_[a-f0-9]{32}$/);
    await realm.f.admin.$executeRawUnsafe('DROP OWNED BY "' + workerRole + '"');
    await realm.f.admin.$executeRawUnsafe('DROP ROLE "' + workerRole + '"');
  }
  await realm?.close();
  await writeFile(join(evidence, 'release-evidence.json'), JSON.stringify(report, null, 2));
  console.log('Evidence directory', evidence);
}
