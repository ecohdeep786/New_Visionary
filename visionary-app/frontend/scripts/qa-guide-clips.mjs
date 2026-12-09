import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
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
assert.ok(databaseUrl);
const evidence = await mkdtemp(join(tmpdir(), 'visionary-guide-clips-'));
const proof = { commit, environment: 'Compiled product, disposable PostgreSQL, Firebase emulators, and a private voice adapter contract', checks: [] };
const note = text => { proof.checks.push(text); console.log(text); };
const sizes = [{ width: 1440, height: 940 }, { width: 390, height: 844 }];
const button = (page, name) => page.getByRole('button', { name, exact: true });
const transcript = 'Why does a fraction stay the same when both numbers are multiplied by two?';
const modelVersion = 'qa-clip-model-v1';
let realm, browser, workerDb, workerRole, inferenceCount = 0;

async function open(identity, size = 0) {
  const page = await browser.newPage({ viewport: sizes[size], reducedMotion: 'reduce' });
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

async function api(page, path, uid, body, expected = 200) {
  const headers = { 'X-Visionary-Account': uid, Accept: 'application/json' };
  if (body !== undefined) {
    const csrf = await page.request.get(realm.base + '/api/auth/csrf');
    headers.Origin = realm.base;
    headers['X-CSRF-Token'] = (await csrf.json()).token;
    headers['Content-Type'] = Buffer.isBuffer(body) ? 'application/octet-stream' : 'application/json';
  }
  const response = await page.request.fetch(realm.base + path, { headers, method: body === undefined ? 'GET' : 'POST',
    ...(body === undefined ? {} : { data: body }) });
  assert.equal(response.status(), expected, (await response.text()).slice(0, 260));
  assert.match(response.headers()['cache-control'], /no-store/);
  return response.json();
}

async function createWorker() {
  const f = realm.f;
  const schema = '"' + f.schema + '"';
  workerRole = 'clip_' + randomUUID().replaceAll('-', '');
  const role = '"' + workerRole + '"', product = '"' + f.runtimeRole + '"';
  await f.admin.$executeRawUnsafe("CREATE ROLE " + role + " LOGIN PASSWORD 'synthetic-local-only'");
  await f.admin.$executeRawUnsafe('REVOKE ALL ON ' + schema +
    '.guide_transcriptions, ' + schema + '.guide_transcription_worker_health FROM ' + product);
  for (const name of ['ask-worker-grants.sql', 'clip-grants.sql']) {
    const grants = await readFile(join(root, 'infrastructure/gcp/guide', name), 'utf8');
    for (const sql of grants.replace(/^--.*$/gm, '').split(';').filter(line => line.trim())) {
      await f.admin.$executeRawUnsafe(sql.replaceAll('product.', schema + '.').replaceAll(' SCHEMA product ', ' SCHEMA ' + schema + ' ')
        .replaceAll('WORKSPACE_ROLE', product).replaceAll('GUIDE_WORKER_ROLE', role));
    }
  }
  await f.runtime.$transaction(fixture.req('./dist/src/guide/guide-clip-store.js').verifyGuideClipAccess);
  const url = new URL(f.config.runtimeUrl);
  url.username = workerRole;
  workerDb = fixture.client(url);
  const { GuideClipWorker } = fixture.req('./dist/src/guide/guide-clip-worker.js');
  const { GuideClipAdapter } = fixture.req('./dist/src/guide/guide-clip-adapter.js');
  const adapter = new GuideClipAdapter('https://voice-fixture.a.run.app', async () => ({ Authorization: 'Bearer fixture.header.signature' }),
    async (destination, options) => {
      assert.equal(destination, 'https://voice-fixture.a.run.app/ml/voice/transcriptions');
      assert.equal(options.headers.get('Authorization'), 'Bearer fixture.header.signature');
      assert.equal(options.redirect, 'error');
      if (options.method === 'GET') return Response.json({ version: 1, capability: 'voice_clip', state: 'ready', adapterVersion: modelVersion });
      inferenceCount++;
      const input = JSON.parse(options.body);
      const clip = Buffer.from(input.pcm, 'base64');
      assert.ok(clip.length >= 6400 && clip.length <= 480000);
      assert.equal(clip.length % 640, 0);
      assert.equal(input.retention, 'none');
      assert.deepEqual(input.audio, { encoding: 'pcm_s16le', sampleRate: 16000, channels: 1 });
      assert.equal(options.headers.get('Idempotency-Key'), input.requestId);
      return Response.json({ version: 1, requestId: input.requestId, uid: input.uid, workspaceId: input.workspaceId,
        conversationId: input.target.id, sourceRevision: input.sourceRevision, adapterVersion: modelVersion, transcript });
    });
  const worker = new GuideClipWorker(workerDb, { role: workerRole, schema: f.schema, database: url.pathname.slice(1) }, adapter, false);
  assert.equal(await worker.probe(), modelVersion);
  return worker;
}

try {
  const offset = Number(process.env.GUIDE_CLIP_QA_OFFSET ?? 0);
  assert.ok(Number.isInteger(offset) && offset >= 0 && offset < 1000);
  realm = await startCurriculumRealm({ root, workDir: evidence, databaseUrl, note,
    config: { base: 'http://127.0.0.1:' + (4550 + offset), apiPort: 3150 + offset,
      authHost: '127.0.0.1:' + (59550 + offset), firestoreHost: '127.0.0.1:' + (58550 + offset),
      hubPort: 44550 + offset, isolatedFrontendBuild: true, syntheticGuideClips: true, productionDocumentsCommit: commit } });
  const worker = await createWorker();
  const identity = { email: randomUUID() + '@example.test', password: 'Clip-' + randomBytes(16).toString('hex') };
  const stranger = { ...identity, email: randomUUID() + '@example.test' };
  for (const user of [identity, stranger]) await realm.admin.createUser({ ...user, emailVerified: true });
  browser = await chromium.launch({ channel: 'msedge', headless: true,
    args: ['--no-proxy-server', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  const first = await open(identity);
  const { personId: uid, workspaceId } = await onboard(first, 'Clip learner');
  const second = await open(identity, 1);
  const other = await open(stranger);
  const foreign = await onboard(other, 'Other learner');
  await first.goto(realm.base + '/dashboard/ask?history=1');
  await button(first, 'New conversation').click();
  await first.waitForURL(/\/dashboard\/ask\?conversation=/);
  const url = new URL(first.url());
  const route = url.pathname + url.search;
  const id = url.searchParams.get('conversation');
  assert.ok(id);
  const guide = '/api/workspaces/' + workspaceId + '/guide';
  const thread = guide + '/conversations/' + id;
  const clipApi = guide + '/transcriptions';
  const makeDraft = (text, expectedRevision) => ({ version: 1, text, expectedRevision, commandId: randomUUID(),
    selectionStart: text.length, selectionEnd: text.length, scrollTop: 0 });
  await api(first, thread + '/draft', uid, makeDraft('Keep this typed question.', 0));
  const invalidClip = clipApi + '?' + new URLSearchParams({ conversationId: id, clipId: randomUUID(),
    bytes: '6400', consent: 'unknown' });
  await api(first, invalidClip, uid, Buffer.alloc(6400), 400);
  await workerDb.$executeRawUnsafe("UPDATE guide_transcription_worker_health SET state='awaiting_model_runtime',adapter_version=NULL");
  await first.goto(realm.base + route);
  await first.getByText('Clip transcription is waiting for the voice service.', { exact: true }).waitFor();
  assert.equal(await first.getByRole('textbox', { name: 'Question draft' }).inputValue(), 'Keep this typed question.');
  assert.equal(await button(first, 'Record a clip').count(), 0);
  assert.equal(await worker.probe(), modelVersion);
  await first.goto(realm.base + route);
  await button(first, 'Record a clip').click();
  await first.locator('progress[value="1"]').waitFor();
  await button(first, 'Stop recording').click();
  const sent = first.waitForResponse(response => response.url().includes(clipApi + '?') && response.request().method() === 'POST');
  await button(first, 'Transcribe clip').click();
  const uploaded = await sent;
  assert.equal(uploaded.status(), 200, (await uploaded.text()).slice(0, 280));
  const uploadUrl = new URL(uploaded.url());
  const uploadPath = uploadUrl.pathname + uploadUrl.search;
  const queued = await uploaded.json();
  const clipId = queued.clip.id;
  assert.equal(queued.clip.status, 'queued');
  const [savedAudio] = await workerDb.$queryRawUnsafe('SELECT audio FROM guide_transcriptions WHERE conversation_id=$1 AND id=$2::uuid', id, clipId);
  const pcm = Buffer.from(savedAudio.audio);
  assert.ok(pcm.some(value => value !== 0));
  await first.getByText('Clip saved. Waiting for transcription.', { exact: true }).waitFor();
  await first.close();
  await second.goto(realm.base + route);
  await second.getByText('Clip saved. Waiting for transcription.', { exact: true }).waitFor();
  const document = await second.request.get('http://127.0.0.1:' + realm.apiPort + route);
  assert.equal(document.headers()['x-visionary-revision'], commit);
  assert.match(document.headers()['permissions-policy'], /microphone=\(self\)/);
  const loginDocument = await fetch('http://127.0.0.1:' + realm.apiPort + '/login', { redirect: 'error' });
  assert.match(loginDocument.headers.get('permissions-policy'), /microphone=\(self\)/);
  assert.match(await document.text(), /Clip saved\. Waiting for transcription\./);
  assert.equal((await api(second, uploadPath, uid, pcm)).replayed, true);
  const changedPcm = Buffer.from(pcm);
  changedPcm[0] ^= 1;
  assert.equal((await api(second, uploadPath, uid, changedPcm, 409)).code, 'command_conflict');
  assert.equal((await api(other, thread, foreign.personId, undefined, 404)).statusCode, 404);
  note('The browser microphone recorded a clip and the API committed one queued recording. A separate sign-in restored it in compiled SSR after the first browser closed.');

  const signal = new AbortController().signal;
  assert.equal(await worker.runOne(modelVersion, signal), true);
  await second.getByText(transcript, { exact: true }).waitFor();
  const reviewPath = clipApi + '/' + clipId + '/review';
  const [cleared] = await workerDb.$queryRawUnsafe('SELECT audio IS NULL AND model_profile IS NULL AS cleared ' +
    'FROM guide_transcriptions WHERE conversation_id=$1 AND id=$2::uuid', id, clipId);
  assert.equal(cleared.cleared, true);
  await api(second, thread + '/draft', uid, makeDraft('Keep this newer typed question.', 1));
  const review = expectedRevision => ({ version: 1, conversationId: id, commandId: randomUUID(), decision: 'apply', expectedRevision });
  assert.equal((await api(second, reviewPath, uid, review(1), 409)).code, 'revision_conflict');
  assert.equal((await api(other, reviewPath, foreign.personId, review(2), 404)).statusCode, 404);
  await second.goto(realm.base + route);
  await second.getByText(transcript, { exact: true }).waitFor();
  assert.equal(await second.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await second.screenshot({ path: join(evidence, 'clip-review-phone.png') });
  const applied = second.waitForResponse(response => response.url().endsWith(reviewPath) && response.request().method() === 'POST');
  await button(second, 'Add to draft').click();
  const response = await applied;
  assert.equal(response.status(), 200);
  await second.getByText('Transcript added to your draft.', { exact: true }).waitFor();
  const replay = await api(second, reviewPath, uid, response.request().postDataJSON());
  assert.equal(replay.replayed, true);
  assert.equal(replay.revision, 3);
  const resumed = await open(identity);
  await resumed.goto(realm.base + route);
  const draft = await api(resumed, thread, uid);
  assert.equal(draft.draft.text, 'Keep this newer typed question.\n\n' + transcript);
  assert.equal(draft.draft.revision, 3);
  assert.equal(draft.turns.length, 0);
  note('The worker cleared transient audio after transcription. A stale draft was protected, and review appended the transcript once across independent sign-ins.');

  const sendClip = async () => {
    const nextId = randomUUID();
    const path = clipApi + '?' + new URLSearchParams({ conversationId: id, clipId: nextId, bytes: String(pcm.length), consent: 'guide-clip-v1' });
    await api(second, path, uid, pcm);
    return nextId;
  };
  const discarded = await sendClip();
  const claim = await worker.claim(modelVersion);
  assert.equal(claim.clip.id, discarded);
  await api(second, clipApi + '/' + discarded + '/review', uid,
    { version: 1, conversationId: id, commandId: randomUUID(), decision: 'discard', expectedRevision: null });
  await worker.finish(claim, transcript);
  const rejected = await api(second, thread, uid);
  assert.equal(rejected.voiceClips.clip.status, 'discarded');
  assert.equal(rejected.voiceClips.clip.transcript, null);
  const expired = await sendClip();
  const schema = '"' + realm.f.schema + '"';
  await realm.f.admin.$executeRawUnsafe('UPDATE ' + schema +
    ".guide_transcriptions SET created_at=clock_timestamp()-INTERVAL '6 minutes' WHERE id=$1::uuid", expired);
  assert.equal(await worker.runOne(null, signal), false);
  const [timedOut] = await workerDb.$queryRawUnsafe('SELECT status,audio IS NULL AS cleared FROM guide_transcriptions ' +
    'WHERE conversation_id=$1 AND id=$2::uuid', id, expired);
  assert.deepEqual(timedOut, { status: 'failed', cleared: true });
  assert.equal(inferenceCount, 1);
  note('Discard fenced a late result. The expired clip was cleared even with the adapter unavailable.');

  const preview = process.env.VISIONARY_GUIDE_CLIP_QA_PREVIEW === 'true';
  if (preview) {
    await sendClip();
    assert.equal(await worker.runOne(modelVersion, signal), true);
  }
  await resumed.goto(realm.base + route);
  if (preview) await resumed.getByRole('region', { name: 'Voice clip' }).getByText(transcript, { exact: true }).waitFor();
  await resumed.screenshot({ path: join(evidence, 'clip-preview-desktop.png') });
  await Promise.all([second, resumed, other].map(page => page.waitForLoadState('networkidle')));
  proof.passed = true;
  if (preview) {
    await writeFile(join(evidence, 'release-evidence.json'), JSON.stringify(proof, null, 2));
    await writeFile(join(evidence, 'preview-access.json'), JSON.stringify({ origin: realm.base, route, identity, commit }));
    await browser.close();
    browser = undefined;
    console.log('Guide clip preview ready', evidence);
    await new Promise(resolve => process.once('SIGINT', resolve));
  }
} catch (error) {
  console.error(error);
  throw error;
} finally {
  await writeFile(join(evidence, 'release-evidence.json'), JSON.stringify(proof, null, 2));
  await browser?.close();
  await workerDb?.$disconnect();
  if (workerRole && realm) {
    assert.match(workerRole, /^clip_[a-f0-9]{32}$/);
    await realm.f.admin.$executeRawUnsafe('DROP OWNED BY "' + workerRole + '"');
    await realm.f.admin.$executeRawUnsafe('DROP ROLE "' + workerRole + '"');
  }
  await realm?.close();
  console.log('Evidence directory', evidence);
}
