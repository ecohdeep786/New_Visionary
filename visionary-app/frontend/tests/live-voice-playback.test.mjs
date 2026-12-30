import assert from 'node:assert/strict';
import { test } from 'node:test';
import { screenServer } from './helpers/reactScreen.mjs';

async function setup(t) {
  const server = await screenServer({});
  t.after(() => server.close());
  const { LiveVoiceAudio } = await server.ssrLoadModule('/src/services/liveVoiceAudio.js');
  const sources = [], acknowledgments = [];
  const original = globalThis.AudioContext;
  globalThis.AudioContext = class {
    currentTime = 4;
    async resume() {}
    async close() {}
    createBuffer(channels, size, rate) {
      return { duration: size / rate, getChannelData: () => new Float32Array(size) };
    }
    createBufferSource() {
      const source = { connect() {}, disconnect() {}, start(at) { this.at = at; }, stop() { this.stopped = true; } };
      sources.push(source);
      return source;
    }
  };
  const player = new LiveVoiceAudio(event => acknowledgments.push(event), () => assert.fail('unexpected capture'));
  t.after(() => {
    player.close();
    if (original) globalThis.AudioContext = original;
    else delete globalThis.AudioContext;
  });
  return { player, sources, acknowledgments };
}

const pcm = 'AAAAAA=='; // Two silent samples, never sent to an audio device.
const current = { status: 'speaking', id: 'a', segment: 2 };

test('KAN-155 late audio cannot restart an interrupted reply, even after a duplicate position', async t => {
  const { player, sources, acknowledgments } = await setup(t);
  player.position(current);
  player.play('a', 2, pcm);
  assert.equal(sources.length, 1);
  const lateEnd = sources[0].onended;
  player.stopPlayback();
  assert.equal(sources[0].stopped, true);
  player.play('a', 2, pcm);
  player.position(current);
  player.play('a', 2, pcm);
  player.finish('a', 2);
  lateEnd();
  assert.equal(sources.length, 1);
  assert.deepEqual(acknowledgments, []);
  player.position({ ...current, status: 'interrupted' });
  player.position(current);
  player.play('a', 2, pcm);
  assert.equal(sources.length, 2);
  player.finish('a', 2);
  lateEnd();
  assert.deepEqual(acknowledgments, []);
  sources[1].onended();
  assert.deepEqual(acknowledgments, [{ kind: 'ack', id: 'a', segment: 2 }]);
});

test('KAN-155 only the active segment is audible and it completes once after the last sample', async t => {
  const { player, sources, acknowledgments } = await setup(t);
  player.play('a', 2, pcm);
  assert.equal(sources.length, 0);
  player.position(current);
  player.play('a', 2, pcm);
  player.position(current);
  player.play('a', 1, pcm);
  player.play('b', 2, pcm);
  player.play('a', 3, pcm);
  player.finish('b', 2);
  player.play('a', 2, pcm);
  assert.equal(sources.length, 2);
  assert.ok(sources[1].at > sources[0].at);
  player.finish('a', 2);
  player.play('a', 2, pcm);
  sources[1].onended();
  assert.deepEqual(acknowledgments, []);
  sources[0].onended();
  player.finish('a', 2);
  player.position(current);
  player.play('a', 2, pcm);
  assert.equal(sources.length, 2);
  assert.deepEqual(acknowledgments, [{ kind: 'ack', id: 'a', segment: 2 }]);
  player.position({ ...current, segment: 3 });
  player.play('a', 3, pcm);
  assert.equal(sources.length, 3);
  player.position(null);
  assert.equal(sources[2].stopped, true);
  player.play('a', 3, pcm);
  player.close();
  player.position(current);
  player.play('a', 2, pcm);
  assert.equal(sources.length, 3);
});

test('KAN-155 new turns stop prior audio and missing samples never acknowledge a teaching step', async t => {
  const { player, sources, acknowledgments } = await setup(t);
  player.position(current);
  player.play('a', 2, pcm);
  player.position({ ...current, id: 'b', segment: 0 });
  assert.ok(sources[0].stopped);
  player.play('a', 2, pcm);
  player.finish('b', 0);
  assert.deepEqual(acknowledgments, []);
  assert.equal(sources.length, 1);
});
