import test from 'node:test';
import assert from 'node:assert/strict';
import { lessonClips } from '../src/lib/lessonClips.js';
import { lessonTalkAudio } from '../src/lib/lessonTalkAudio.js';

const tick = () => new Promise(resolve => setImmediate(resolve));
function player({ wait, locale = 'en', manifest = { version: 1, locale: 'en', lines: ['one', 'two'] } } = {}) {
  const clips = [], requests = [], states = [];
  const environment = {
    fetch: async (url, options) => {
      requests.push(url);
      assert.equal(options.credentials, 'omit');
      if (wait) await wait;
      return { ok: true, json: () => manifest };
    },
    Audio: class {
      play() { clips.push(this); this.onplaying(); return Promise.resolve(); }
      pause() { this.paused = true; }
      removeAttribute(name) { delete this[name]; }
      load() {}
    },
  };
  const audio = lessonTalkAudio({ environment, locale, playClips: lessonClips(environment, locale),
    onQuestion: assert.fail, onState: state => states.push(state) });
  return { audio, clips, requests, states };
}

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
