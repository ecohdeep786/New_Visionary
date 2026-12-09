const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { createRequire } = require('node:module');
const { resolve } = require('node:path');
const { test } = require('node:test');
const { voiceControls, voiceModelEvent, voiceModeCommand, voicePolicy, voiceReplySegments, voiceTarget } = require('../upstream/backend/dist/src/voice/voice.contract.js');
const { VoiceState, personalVoiceExport } = require('../upstream/backend/dist/src/voice/voice-state.js');
const { VoiceTopics } = require('../upstream/backend/dist/src/voice/voice-topics.js');

test('the longest valid Ask reply stays within the playback cursor range', async () => {
  const reply = 'a'.repeat(11_996) + '🧠';
  const guide = {
    voiceContext: async () => 'published-edition',
    voiceAnswer: async () => ({ status: 'completed', text: reply }),
  };
  const topics = new VoiceTopics({ get: () => 'true' }, null, guide);
  const actor = { uid: 'learner', workspaceId: 'personal' };
  const id = randomUUID(), target = voiceTarget('guide-' + randomUUID());
  const { segments } = await topics.answer({ actor, target, sourceRevision: 'published-edition' }, id, 0);
  assert.equal(segments.join(''), reply);
  assert.equal(segments.length, voiceReplySegments);
  for (const [segment] of segments.entries()) {
    assert.equal(voiceModelEvent({ kind: 'audio_end', id, segment }).segment, segment);
    assert.equal(voiceControls({ kind: 'ack', id, segment }).segment, segment);
  }
  assert.throws(() => voiceControls({ kind: 'ack', id, segment: voiceReplySegments }), /valid live voice action/);
});

const emulator = process.env.VISIONARY_PRIVACY_QA_FIRESTORE_HOST;
test('voice fences devices and the personal archive includes saved words without transport credentials', { skip: !emulator }, async () => {
  assert.match(emulator, /^127\.0\.0\.1:\d{2,5}$/);
  assert.ok(Number(emulator.split(':')[1]) <= 65535);
  process.env.FIRESTORE_EMULATOR_HOST = emulator;
  const req = createRequire(resolve(__dirname, '../upstream/backend/package.json'));
  const { initializeApp, deleteApp } = req('firebase-admin/app');
  const app = initializeApp({ projectId: 'demo-visionary-voice-tests' }, randomUUID());
  const db = req('firebase-admin/firestore').getFirestore(app);
  const state = new VoiceState({ getDatabase: () => db });
  const actor = { uid: 'voice-disposable-' + randomUUID(), workspaceId: 'personal' };
  const room = voiceTarget('lesson-' + randomUUID());
  const source = 'published-edition';
  const set = (scope, expectedRevision, mode, consent) => state.setMode(scope, room,
    voiceModeCommand({ version: 1, commandId: randomUUID(), expectedRevision, mode, consent }));
  try {
    await assert.rejects(state.issue(actor, room, source, 'laptop'), { status: 403 });
    await set(actor, 0, 'hands_free', voicePolicy);
    const ticket = await state.issue(actor, room, source, 'laptop');
    await assert.rejects(state.join(actor, room, source, 'phone', ticket.ticket), { status: 403 });
    const laptop = await state.join(actor, room, source, 'laptop', ticket.ticket);
    await assert.rejects(state.join(actor, room, source, 'laptop', ticket.ticket), { status: 403 });
    const turn = { id: randomUUID(), status: 'pending', input: 'How many equal parts?', segment: 0, createdAt: Date.now() };
    await state.update(laptop, () => turn);
    const next = await state.issue(actor, room, source, 'phone');
    const phone = await state.join(actor, room, source, 'phone', next.ticket);
    await assert.rejects(state.update(laptop, () => null), { status: 409 });
    await state.leave(laptop);
    assert.deepEqual(await state.update(phone, saved => saved), turn);
    const retry = { ...turn, runFailed: false, retryCommandId: randomUUID() };
    await state.update(phone, () => retry);
    assert.deepEqual(await state.update(phone, saved => saved), retry);
    assert.deepEqual((await state.read(actor, room, source)).turn, turn);

    const organization = { ...actor, workspaceId: 'school' };
    await set(organization, 0, 'push_to_talk', voicePolicy);
    const schoolTicket = await state.issue(organization, room, source, 'phone');
    const school = await state.join(organization, room, source, 'phone', schoolTicket.ticket);
    await state.update(school, () => ({ ...turn, input: 'School-owned question' }));
    const other = { ...actor, uid: 'voice-disposable-other-' + randomUUID() };
    assert.deepEqual((await personalVoiceExport(db, other)).sessions, []);
    const saved = await personalVoiceExport(db, actor);
    assert.deepEqual(saved.sessions, [{ target: { kind: 'lesson', id: room.id }, sourceRevision: source, turn }]);
    assert.equal(saved.preference.mode, 'hands_free');
    assert.ok(saved.preference.consentAt > 0);
    assert.doesNotMatch(JSON.stringify(saved), /ticket|lease|school|laptop|phone/i);
    await set(actor, 1, 'text', null);
    await assert.rejects(state.heartbeat(phone), { status: 409 });
    assert.equal((await personalVoiceExport(db, actor)).preference.consentAt, null);
  } finally {
    await db.terminate();
    await deleteApp(app);
  }
});
