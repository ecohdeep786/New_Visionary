import assert from 'node:assert/strict';
import { once } from 'node:events';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import fixture from '../../backend/tests/contracts/data-02/postgres-fixture.cjs';
import { studyTutorContract } from './qa-study-tutor.mjs';

const tutorQuestion = 'Why can three quarters also be written as seventy-five hundredths?';
const guideQuestion = 'What does the denominator tell me about the equal parts?';
const draft = 'Keep this written question for later.';
const answerTitle = 'Read the denominator';
const answerText = 'The denominator tells you how many equal parts make up the whole.';
const adapterVersion = 'voice-browser-contract-v1';
const loopbackOrigin = /^http:\/\/127\.0\.0\.1:\d{1,5}$/;

async function confirmed(action) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const result = await action();
    if (result) return result;
    await delay(200);
  }
  throw Error('The voice checkpoint did not arrive.');
}

// Use real microphone capture, the product upgrade and a disposable private
// provider contract. The fixture supplies known transcripts and PCM for QA.
async function provider(realm) {
  const { req } = fixture;
  const { WebSocket, WebSocketServer } = req('ws');
  const { VoiceIntelligence } = req('./dist/src/voice/voice-intelligence.js');
  const { VoiceTopics } = req('./dist/src/voice/voice-topics.js');
  const { voiceModelProtocol } = req('./dist/src/voice/voice.contract.js');
  const client = realm.app.get(VoiceIntelligence);
  const topics = realm.app.get(VoiceTopics);
  const submit = topics.send.bind(topics);
  const loseAcknowledgement = new Set(['initial', 'retry']);
  topics.send = async (lease, turn) => {
    await submit(lease, turn);
    if (lease.target.kind === 'guide' && loseAcknowledgement.delete(turn.retryCommandId ? 'retry' : 'initial')) {
      throw Error('Disposable network failure after the Guide commit.');
    }
  };
  const sessions = new Map();
  const packets = new Map();
  const stops = [];
  let failure;
  let online = false;
  const pcm = Buffer.alloc(6400);
  for (let sample = 0; sample < pcm.length / 2; sample++) pcm.writeInt16LE(Math.round(Math.sin(2 * Math.PI * 400 * sample / 16000) * 550), sample * 2);
  const server = new WebSocketServer({ host: '127.0.0.1', port: 0, maxPayload: 12_000 });
  await once(server, 'listening');
  const address = 'ws://127.0.0.1:' + server.address().port;
  server.on('connection', (socket, request) => {
    let opening, speaking, frames = 0;
    const send = value => socket.send(JSON.stringify(value));
    socket.on('message', (message, binary) => {
      try {
        assert.equal(request.headers.authorization, 'Bearer fixture.header.signature');
        assert.equal(socket.protocol, voiceModelProtocol);
        if (binary) {
          assert.ok(opening);
          assert.equal(message.length, 640);
          frames++;
          packets.set(opening.target.kind, (packets.get(opening.target.kind) ?? 0) + 1);
          if (frames >= 8 && !sessions.has(opening.target.id)) {
            sessions.set(opening.target.id, opening);
            send({ kind: 'transcript', text: opening.target.kind === 'lesson' ? tutorQuestion : guideQuestion });
          }
          if (speaking) {
            speaking = null;
            send({ kind: 'speech_started' });
          }
          return;
        }
        const value = JSON.parse(message.toString());
        if (value.kind === 'open') {
          opening = value;
          assert.equal(value.version, 1);
          assert.equal(value.locale, 'en');
          assert.equal(value.retention, 'none');
          assert.ok(value.uid && value.workspaceId);
          assert.deepEqual(value.audio, { encoding: 'pcm_s16le', sampleRate: 16000, channels: 1 });
          send({ kind: 'ready', version: 1, requestId: value.requestId, sourceRevision: value.sourceRevision, adapterVersion });
        } else if (value.kind === 'speak') {
          if (opening.target.kind === 'guide') assert.match(value.text, /Read the denominator/);
          send({ kind: 'audio', id: value.id, segment: value.segment, pcm: pcm.toString('base64') });
          if (opening.target.kind === 'guide') speaking = value.id;
          else send({ kind: 'audio_end', id: value.id, segment: value.segment });
        } else if (value.kind === 'interrupt') stops.push(value.id);
      } catch (error) {
        failure = error;
        socket.close(1011);
      }
    });
  });
  client.status = async () => online ? { state: 'ready', adapterVersion } : { state: 'awaiting_model_runtime', adapterVersion: null };
  client.socket = async context => {
    assert.ok(online);
    const ws = new WebSocket(address, voiceModelProtocol, { headers: { Authorization: 'Bearer fixture.header.signature' } });
    ws.on('error', () => undefined);
    ws.once('open', () => ws.send(JSON.stringify({ kind: 'open', ...context })));
    return { ws, adapterVersion };
  };
  return { connect() { online = true; }, packets, stops, verify() { if (failure) throw failure; },
    async close() { for (const socket of server.clients) socket.terminate(); await new Promise(resolve => server.close(resolve)); } };
}

function guideWorker(realm) {
  const { req } = fixture;
  const { WorkspaceRuntimeConnection } = req('./dist/src/overview/workspace-runtime-connection.js');
  const { AskRunWorker } = req('./dist/src/guide/ask-run-worker.js');
  const { AskIntelligenceAdapter } = req('./dist/src/guide/ask-intelligence-adapter.js');
  const { client, identity } = realm.app.get(WorkspaceRuntimeConnection).connect();
  let failNext = false;
  const requests = [];
  const adapter = new AskIntelligenceAdapter('https://voice-ask-fixture.a.run.app',
    async () => ({ Authorization: 'Bearer fixture.header.signature' }),
    async (url, request) => {
      if (url.endsWith('/ml/capabilities')) return Response.json({ version: 1, capabilities: [{ capability: 'ask', state: 'ready', adapterVersion }] });
      const input = JSON.parse(request.body);
      assert.equal(input.question, guideQuestion);
      assert.equal(request.headers.get('Idempotency-Key'), input.runId);
      requests.push(input);
      if (failNext) {
        failNext = false;
        return Response.json({ version: 1, requestId: input.requestId, runId: input.runId, adapterVersion,
          sourceRevision: input.sourceRevision, outcome: 'abstained', citations: [], cards: [] });
      }
      return Response.json({ version: 1, requestId: input.requestId, runId: input.runId, adapterVersion,
        sourceRevision: input.sourceRevision, outcome: 'answered', citations: input.sources.map(source => source.id),
        cards: [{ title: answerTitle, text: answerText }] });
    });
  return { worker: new AskRunWorker(client, identity, adapter, false), requests, failNext: () => { failNext = true; } };
}

export async function verifyStudyVoice({ realm, first, login, identity, desktop, phone, me, lesson, api, read, document, note, evidence }) {
  assert.match(realm.base, loopbackOrigin);
  const voice = page => page.getByRole('region', { name: 'Live voice' });
  const reset = page => voice(page).getByRole('button', { name: 'Pause voice', exact: true });
  const retry = page => voice(page).getByRole('button', { name: 'Retry spoken question', exact: true });
  const contract = await provider(realm);
  try {
    const guideModel = guideWorker(realm);
    const guide = guideModel.worker;
    assert.equal(await guide.probe(), adapterVersion);
    const tutorModel = studyTutorContract(realm);
    const tutor = tutorModel.worker();
    const version = await tutor.probe();
    await first.reload();
    await voice(first).getByText('Live voice runtime connecting later').waitFor();
    assert.equal(await voice(first).getByRole('button', { name: 'Enable voice' }).count(), 0);
    await first.getByText('Waiting for the tutor…').waitFor();
    assert.equal(await tutor.runOne(version), true);
    await first.getByRole('button', { name: 'Next step', exact: true }).click();
    await confirmed(async () => (await read(first, api, me)).body.tutor?.explanation.cursor.step === 1);
    await first.getByRole('slider', { name: 'Rotate', exact: true }).and(first.locator(':enabled')).press('End');
    const saved = await confirmed(async () => {
      const { body } = await read(first, api, me);
      return body.tutor?.explanation.cursor.camera?.yaw === 360 ? body : null;
    });
    contract.connect();
    await first.reload();
    const modePath = '**/voice/sessions/*/mode';
    let finishEnable;
    const enableDelay = new Promise(resolve => { finishEnable = resolve; });
    await first.route(modePath, async route => { await enableDelay; await route.continue(); }, { times: 1 });
    try {
      await voice(first).getByRole('button', { name: 'Enable voice', exact: true }).click();
      await reset(first).click();
    } finally { finishEnable(); }
    await voice(first).getByText('Muted', { exact: true }).waitFor();
    assert.equal(contract.packets.get('lesson') ?? 0, 0);
    note('Pause during the enable request won the saved preference and sent no microphone packets.');
    await voice(first).getByRole('button', { name: 'Enable voice', exact: true }).click();
    const queued = await confirmed(async () => {
      const { body } = await read(first, api, me);
      return body.tutor?.doubt.run?.status === 'queued' ? body : null;
    });
    assert.ok(contract.packets.get('lesson') >= 8);
    assert.equal(queued.tutor.doubt.question, tutorQuestion);
    const doubtId = queued.tutor.doubt.run.id;
    await first.context().close();
    tutorModel.failNextDoubt();
    assert.equal(await tutor.runOne(version), true);

    const learner = await login(identity, phone);
    await learner.goto(realm.base + lesson);
    await document(learner, lesson, tutorQuestion);
    await retry(learner).waitFor();
    assert.equal((await read(learner, api, me)).body.tutor.doubt.run.id, doubtId);
    await learner.screenshot({ path: join(evidence, 'voice-lesson-retry.png') });
    await retry(learner).click();
    const retriedDoubt = await confirmed(async () => {
      const { body } = await read(learner, api, me);
      return body.tutor?.doubt.run?.status === 'queued' ? body : null;
    });
    assert.equal(retriedDoubt.tutor.doubt.run.id, doubtId);
    assert.deepEqual(retriedDoubt.tutor.explanation.cursor, saved.tutor.explanation.cursor);
    assert.equal(await tutor.runOne(version), true);
    assert.equal(tutorModel.doubtRequests.length, 2);
    assert.deepEqual(tutorModel.doubtRequests[1], tutorModel.doubtRequests[0]);
    await learner.getByRole('heading', { name: 'Multiply both parts by 25' }).waitFor();
    await confirmed(async () => (await voice(learner).innerText()).includes('Listening'));
    await reset(learner).click();
    await voice(learner).getByText('Muted', { exact: true }).waitFor();
    await learner.getByRole('button', { name: 'Return to lesson' }).click();
    await learner.getByRole('heading', { name: 'Compare the same amount' }).waitFor();
    assert.deepEqual((await read(learner, api, me)).body.tutor.explanation.cursor, saved.tutor.explanation.cursor);
    assert.equal(await learner.evaluate(() => window.voiceQaTracks.every(track => track.readyState === 'ended')), true);
    await learner.screenshot({ path: join(evidence, 'voice-lesson-restored.png') });
    note('A new phone sign-in restored the failed spoken doubt. Retry reused its model request and tutor run ID, and Return to lesson restored the original 3D camera.');

    const lessonId = new URL(realm.base + lesson).searchParams.get('session');
    await learner.goto(realm.base + '/dashboard/ask?' + new URLSearchParams({ learning: lessonId }));
    await learner.getByRole('button', { name: 'New conversation', exact: true }).click();
    await learner.waitForURL(/\?conversation=/);
    const route = new URL(learner.url()).pathname + new URL(learner.url()).search;
    const id = new URL(learner.url()).searchParams.get('conversation');
    const thread = '/api/workspaces/' + me.workspaceId + '/guide/conversations/' + id;
    const composer = learner.getByRole('textbox', { name: 'Question draft' });
    await composer.fill(draft);
    await confirmed(async () => (await read(learner, thread, me)).body.draft?.text === draft);
    await voice(learner).getByRole('button', { name: 'Enable voice', exact: true }).click();
    const spokenRun = await confirmed(async () => {
      const { body } = await read(learner, thread, me);
      return body.run?.status === 'pending' ? body.run.id : null;
    });
    await retry(learner).click();
    const savedVoice = '/api/workspaces/' + me.workspaceId + '/voice/sessions/guide-' + id;
    await confirmed(async () => (await read(learner, savedVoice, me)).body.turn?.status === 'thinking');
    assert.equal((await read(learner, thread, me)).body.run.id, spokenRun);
    guideModel.failNext();
    assert.equal(await guide.runOne(adapterVersion), true);
    await retry(learner).waitFor();
    assert.equal((await read(learner, thread, me)).body.run.status, 'failed');
    await learner.context().close();

    const returned = await login(identity, desktop);
    await returned.goto(realm.base + route);
    await document(returned, route, guideQuestion);
    await retry(returned).waitFor();
    const readBack = (await read(returned, savedVoice, me)).body.turn;
    assert.equal(readBack.input, guideQuestion);
    assert.equal(readBack.id, spokenRun);
    assert.equal(readBack.status, 'failed');
    await returned.screenshot({ path: join(evidence, 'voice-guide-retry.png') });
    await retry(returned).click();
    await confirmed(async () => {
      const { body } = await read(returned, thread, me);
      return body.run?.id === spokenRun && body.run.status === 'pending';
    });
    await retry(returned).click();
    await confirmed(async () => (await read(returned, savedVoice, me)).body.turn?.status === 'thinking');
    assert.equal(await guide.runOne(adapterVersion), true);
    assert.equal(guideModel.requests.length, 2);
    assert.deepEqual(guideModel.requests[1], guideModel.requests[0]);
    await voice(returned).getByText('Interrupted', { exact: true }).waitFor();
    assert.ok(contract.stops.length > 0 && contract.packets.get('guide') >= 8);
    await reset(returned).click();
    await voice(returned).getByText('Muted', { exact: true }).waitFor();
    assert.equal(await returned.evaluate(() => window.voiceQaTracks.every(track => track.readyState === 'ended')), true);
    const stored = (await read(returned, thread, me)).body;
    assert.equal(stored.draft.text, draft);
    assert.equal(stored.run.id, spokenRun);
    assert.deepEqual(stored.turns.map(turn => turn.role), ['user', 'guide']);
    assert.equal(stored.turns[0].text, guideQuestion);
    await document(returned, route, guideQuestion);
    await returned.getByText(answerText, { exact: true }).waitFor();
    await voice(returned).getByText('Muted', { exact: true }).waitFor();
    assert.equal(await returned.getByRole('textbox', { name: 'Question draft' }).inputValue(), draft);
    await returned.screenshot({ path: join(evidence, 'voice-guide-restored.png') });
    contract.verify();
    note('An independent Ask sign-in restored the failed question. Retry and its lost acknowledgement kept the same run ID, committed one question and one answer, and preserved the typed draft.');
    await returned.goto(realm.base + lesson);
    return returned;
  } finally { await contract.close(); }
}
