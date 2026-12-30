import test from 'node:test';
import assert from 'node:assert/strict';
import { lessonClipId, lessonClips } from '../src/lib/lessonClips.js';
import { lessonTalkAudio } from '../src/lib/lessonTalkAudio.js';

const tick = () => new Promise(resolve => setImmediate(resolve));
function player({ wait, locale = 'en', stall = false, manifest = { version: 1, locale: 'en', lines: ['one', 'two'] } } = {}) {
  const clips = [], requests = [], states = [], signals = [];
  const environment = {
    fetch: async (url, options) => {
      requests.push(url);
      signals.push(options.signal);
      assert.equal(options.credentials, 'omit');
      assert.equal(options.referrerPolicy, 'no-referrer');
      assert.equal(options.redirect, 'error');
      assert.equal(options.cache, 'no-store');
      if (wait) await wait;
      return { ok: true, json: () => manifest };
    },
    Audio: class {
      play() { clips.push(this); if (!stall) this.onplaying(); return Promise.resolve(); }
      pause() { this.paused = true; }
      removeAttribute(name) { delete this[name]; }
      load() {}
    },
  };
  const audio = lessonTalkAudio({ environment, locale, playClips: lessonClips(environment, locale),
    onQuestion: assert.fail, onState: state => states.push(state) });
  return { audio, clips, requests, states, environment, signals };
}

test('session startup shares a fixed index with the sample without playing or sending a question', async () => {
  const pending = Promise.withResolvers();
  const { audio, environment, clips, requests, states, signals } = player({ wait: pending.promise });
  assert.deepEqual(requests, ['/lesson-audio.local/en/index.json']);
  assert.deepEqual(clips, []);
  assert.deepEqual(states, []);
  const sample = lessonClipId(environment, 'one', new AbortController().signal);
  audio.dispose();
  assert.equal(signals[0].aborted, false);
  pending.resolve();
  assert.equal(await sample, 0);
  const other = new AbortController();
  await assert.rejects(lessonClipId(environment, 'private', other.signal), /sample/);
  const second = lessonClips(environment, 'en');
  const playing = second(['two'], other.signal, () => {});
  await tick();
  assert.equal(clips[0].src, '/lesson-audio.local/en/1.wav');
  clips[0].onended();
  await playing;
  assert.equal(requests.length, 1);
});

test('the last disposal aborts an unfinished warmup and an invalid index is never cached', async () => {
  const pending = Promise.withResolvers();
  const { audio, environment, requests, signals, clips } = player({ wait: pending.promise, manifest: {} });
  audio.dispose();
  await tick();
  assert.ok(signals[0].aborted);
  pending.resolve();
  const signal = new AbortController().signal;
  await assert.rejects(lessonClipId(environment, 'one', signal), /Invalid/);
  assert.equal(requests.length, 2);
  environment.fetch = async () => ({ ok: true, json: () => ({ version: 1, locale: 'en', lines: ['one'] }) });
  assert.equal(await lessonClipId(environment, 'one', signal), 0);
  assert.equal(clips.length, 0);
});

test('a warm index expires and an aborted reader cannot reuse it', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { audio, environment, requests } = player();
  await tick();
  const reader = new AbortController();
  assert.equal(await lessonClipId(environment, 'one', reader.signal), 0);
  reader.abort();
  await assert.rejects(lessonClipId(environment, 'one', reader.signal), { name: 'AbortError' });
  t.mock.timers.tick(60000);
  assert.equal(await lessonClipId(environment, 'one', new AbortController().signal), 0);
  assert.equal(requests.length, 2);
  audio.dispose();
});

test('a stalled clip is released quickly and cannot play after the turn has timed out', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { audio, clips, states } = player({ stall: true });
  audio.speak(['one']);
  await tick();
  const late = clips[0].onplaying;
  assert.deepEqual(states, ['loading']);
  t.mock.timers.tick(3000);
  late();
  await tick();
  assert.ok(clips[0].paused);
  assert.deepEqual(states, ['loading', 'voice-unavailable']);
  audio.dispose();
});

test('authored recordings play in order, stop immediately and cannot resume on a late event', async () => {
  const { audio, clips, requests, states } = player();
  audio.speak(['two', 'one']);
  await tick();
  assert.deepEqual(states, ['loading', 'speaking']);
  assert.equal(clips[0].src, '/lesson-audio.local/en/1.wav');
  clips[0].onended();
  await tick();
  assert.equal(clips[1].src, '/lesson-audio.local/en/0.wav');
  const late = clips[1].onended;
  audio.stop();
  assert.ok(clips[1].paused);
  audio.speak(['one']);
  late();
  await tick();
  assert.equal(states.at(-1), 'speaking');
  clips[2].onended();
  await tick();
  assert.equal(states.at(-1), 'idle');
  assert.deepEqual(requests, ['/lesson-audio.local/en/index.json']);
  audio.dispose();
});

test('cancelling a pending lookup plays no audio and never sends the question', async () => {
  const pending = Promise.withResolvers();
  const { audio, clips, requests, states } = player({ wait: pending.promise });
  audio.speak(['one']);
  audio.stop();
  pending.resolve();
  await tick();
  assert.equal(clips.length, 0);
  assert.equal(states.at(-1), 'idle');
  assert.deepEqual(requests, ['/lesson-audio.local/en/index.json']);
});

test('unmatched or changed text, incomplete comparisons, invalid manifests and other locales fail closed', async () => {
  for (const config of [{}, { locale: 'hi' }, { manifest: { version: 1, locale: 'bn', lines: ['one'] } }]) {
    const { audio, clips, requests, states } = player(config);
    audio.speak(['one', 'private']);
    await tick();
    assert.equal(clips.length, 0);
    assert.equal(states.at(-1), 'voice-unavailable');
    assert.deepEqual(requests, config.locale === 'hi' ? [] : ['/lesson-audio.local/en/index.json']);
    audio.dispose();
  }
});
