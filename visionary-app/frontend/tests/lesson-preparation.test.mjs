import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { lessonContent, lessonFrames } from '../src/lib/visualLesson.js';
import { lessonEvidence } from '../src/lib/lessonIntelligence.js';
import { prepareLesson, prepareDialogue } from '../src/lib/lessonPreparation.js';

const unit = n => Array.from({ length: 384 }, (_, i) => Number(i === n));
function example(teacher = false) {
  const model = 'current', role = teacher ? 'teacher' : 'student';
  const content = lessonContent(model, 'en');
  const lesson = { model, teacher, content, frames: lessonFrames(model, content, 'en') };
  const title = content.name, rows = lessonEvidence(lesson);
  const digest = createHash('sha256').update(JSON.stringify([title, rows])).digest('hex');
  const vectors = rows.map((_, i) => unit(i === 2 ? 0 : 1));
  const body = { version: 1, model, role, adapterVersion: 'minilm-l6-q8-v1', digest, vectors };
  const origin = teacher ? 'http://teacher.localhost:5198' : 'http://student.localhost:5197';
  return { lesson, role, body, origin, params: { title, rows } };
}

for (const teacher of [false, true]) test('only the authored model and role leave the ' +
  (teacher ? 'Teacher' : 'Student') + ' lesson', async () => {
  const { origin, params, role, body } = example(teacher);
  const signal = new AbortController().signal;
  const environment = { location: { origin }, async fetch(url, options) {
    assert.equal(url, '/__visionary/lesson/prepare');
    assert.deepEqual(options, {
      method: 'POST', credentials: 'same-origin', cache: 'no-store', redirect: 'error', referrerPolicy: 'origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ version: 1, model: 'current', role }), signal,
    });
    return Response.json(body);
  } };
  const vectors = await prepareLesson('current', teacher, params, signal, environment);
  assert.deepEqual(vectors, body.vectors);
});

test('unknown examples, mixed roles, alternate ports and nonlocal hosts issue no requests', async () => {
  const { origin, params } = example();
  for (const [site, model, teacher] of [[origin, 'private', false], [origin, 'current', true],
    ['http://student.localhost:5198', 'current', false], ['https://product.example', 'current', false]]) {
    const env = { location: { origin: site }, fetch: assert.fail };
    assert.equal(await prepareLesson(model, teacher, params, new AbortController().signal, env), null);
  }
});

test('wrong identity, revision, digest or invalid and unnormalized vectors cannot replace local rows', async () => {
  const { origin, params, body } = example();
  for (const change of [{ version: 2 }, { model: 'plates' }, { role: 'teacher' }, { adapterVersion: 'other' },
    { digest: body.digest.toUpperCase() }, { digest: '0'.repeat(64) }, { vectors: [] },
    ...[unit(0).slice(1), unit(400), unit(0).fill(.5), [Infinity, ...unit(1).slice(1)],
      ['1', ...unit(0).slice(1)]].map(row => ({ vectors: [row, ...body.vectors.slice(1)] }))]) {
    const env = { location: { origin }, fetch: async () => ({
      ok: true, headers: new Headers({ 'Content-Type': 'application/json' }), json: async () => ({ ...body, ...change }),
    }) };
    assert.equal(await prepareLesson('current', false, params, new AbortController().signal, env), null);
  }
});

// Run the actual worker and engine in-process with deterministic embedding
// outputs. No network request, worker thread or machine model is needed.
function plan(teacher) {
  const {body} = example(teacher);
  const { version, model, role, digest } = body;
  return { version, model, role, digest, adapterVersion: 'smollm2-135m-q8-dialogue-v1',
    order: teacher ? [4, 3, 1, 2, 0] : [3, 0, 1, 2, 4] };
}
test('dialogue validates the exact role, catalog and eligible teaching moves', async () => {
  for (const teacher of [true, false]) {
    const { origin, params } = example(teacher);
    const body = plan(teacher);
    const read = change => prepareDialogue('current', teacher, params, new AbortController().signal,
      { location: { origin }, fetch: async (url, options) => {
        assert.equal(url, '/__visionary/lesson/dialogue');
        assert.deepEqual(JSON.parse(options.body), { version: 1, model:'current', role: body.role });
        return Response.json({ ...body, ...change });
      } });
    assert.deepEqual(await read({}), body.order);
    assert.equal(await read({ order: [...body.order.slice(0, 2), ...body.order.slice(2).reverse()] }), null);
    for (const change of [{ order: [1,2] }, { order: [0,1,2,3,5] }, { order: [3,3,1,0,4] },
      { order: plan(!teacher).order }, { extra: 'test' }, { role: 'other' }, { digest: '0'.repeat(64) }]) {
      assert.equal(await read(change), null);
    }
  }
});

async function session(t, { dev = true, teacher = false, loading, speech, dialogue, tie = false, related = false } = {}) {
  const { lesson, params, body, origin } = example(teacher);
  const fetched = Promise.withResolvers(), response = Promise.withResolvers(), installed = Promise.withResolvers();
  const sends = [], embeds = [], calls = [], progress = [];
  const planned = Promise.withResolvers(), dialogues = [], pipelines = [];
  globalThis.window = { location: { origin }, fetch(url, options) {
    if (url === '/__visionary/lesson/dialogue') {
      dialogues.push(options);
      return dialogue ? dialogue.promise : Promise.resolve(new Response('', { status: 503 }));
    }
    calls.push({ url, options });
    fetched.resolve(options.signal);
    return response.promise;
  } };
  const worker = {
    postMessage(data) {
      sends.push(data.action);
      self.onmessage({ data });
      if (data.action === 'prepared') installed.resolve();
      if (data.action === 'dialogue') planned.resolve();
    },
    terminate() {},
  };
  globalThis.self = {
    location: new URL(origin), postMessage: data => worker.onmessage({ data }),
    async pipeline(task) {
      pipelines.push(task);
      if (task === 'automatic-speech-recognition') return speech?.() ?? (async () => ({ text: '' }));
      assert.equal(task, 'feature-extraction');
      if (loading) await loading.promise;
      return texts => {
        embeds.push(texts);
        return { tolist: () => texts.map((_, i) => unit(related || (tie && i === 1) ? 0 : i)) };
      };
    },
  };
  const key = encodeURIComponent(t.name);
  const files = ['lessonEngine', 'lessonIntelligence.worker'].map(name =>
    new URL('../src/lib/' + name + '.js?' + key, import.meta.url).href);
  const hook = registerHooks({
    load(url, context, next) {
      const result = next(url, context);
      if (!files.includes(url)) return result;
      return { ...result, source: 'import.meta.env = { DEV: ' + dev + ' };\n' + result.source };
    },
    resolve(name, context, next) {
      if (context.parentURL !== files[1] || name !== '/lesson-ai.local/runtime/transformers.min.js') return next(name, context);
      const code = 'export const env={backends:{onnx:{wasm:{}}}}, pipeline=(...args)=>self.pipeline(...args);';
      return { shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(code) };
    },
  });
  t.after(() => { hook.deregister(); delete globalThis.window; delete globalThis.self; });
  const { lessonEngine } = await import(files[0]);
  await import(files[1]);
  const engine = lessonEngine(lesson, state => progress.push(state), () => worker);
  t.after(() => engine.dispose());
  return { engine, embeds, calls, sends, params, progress, dialogues, pipelines, planned: planned.promise,
    fetched: fetched.promise, installed: installed.promise,
    deliver: (reply = Response.json(body)) => response.resolve(reply) };
}

for (const teacher of [false, true]) test('voice never cold-loads the tie breaker when cloud preparation is unavailable, teacher=' + teacher, async t => {
  const s = await session(t, { teacher, tie: true });
  await s.engine.open();
  const reply = await s.engine.ask('How does this work?', 1, undefined, true);
  assert.deepEqual(reply, { index: 1, method: 'semantic', hosted: false });
  assert.ok(!s.pipelines.includes('text-generation'));
  assert.ok(!s.progress.includes('language-model'));
  await s.engine.ask('How does this work?', 1);
  assert.ok(s.pipelines.includes('text-generation'), 'typed fallback remains available');
});

for (const teacher of [false, true]) test('hosted dialogue follows the last passage without question disclosure, teacher=' + teacher,
  { timeout: 10000 }, async t => {
    const dialogue = Promise.withResolvers();
    const s = await session(t, { teacher, dialogue, related: true });
    await s.engine.open();
    dialogue.resolve(Response.json(plan(teacher)));
    await s.planned;
    assert.equal(s.dialogues.length, 1);
    assert.deepEqual(JSON.parse(s.dialogues[0].body), { version:1, model:'current', role: teacher ? 'teacher' : 'student' });
    const first = await s.engine.ask('Explain it another way', 2, teacher ? 0 : 5);
    assert.deepEqual(first, { index: teacher ? 4 : 3, method:'dialogue', hosted:true });
    const second = await s.engine.ask('Why?', 2, first.index);
    assert.deepEqual(second, { index: teacher ? 3 : 0, method:'dialogue', hosted:true });
    assert.equal(s.dialogues.length, 1);
    assert.equal(s.calls.length, 1);
    assert.equal(s.embeds.length, 1);
    assert.equal((await s.engine.ask('What happens at 9 V and 2 amperes?', 2, second.index)).index, null);
  });

test('a follow-up uses related evidence even when the next planned scene is off topic', async t => {
  const dialogue = Promise.withResolvers();
  const s = await session(t, { dialogue });
  await s.engine.open();
  dialogue.resolve(Response.json(plan(false)));
  await s.planned;
  const { body } = example();
  const vectors = body.vectors.map((_, i) => unit(i === 5 ? 2 : i));
  s.deliver(Response.json({ ...body, vectors }));
  await s.installed;
  assert.deepEqual(await s.engine.ask('Could you explain this in another way?', 1, 5, true),
    { index: 2, method: 'dialogue', hosted: true });
  assert.equal(s.embeds.length, 1);
});

test('speech loads alongside lesson indexing and one pending load serves the first voice turn', { timeout: 5000 }, async t => {
  const loading = Promise.withResolvers(), speech = Promise.withResolvers(), started = Promise.withResolvers();
  let attempts = 0;
  const s = await session(t, { teacher: true, loading, speech() { attempts++; started.resolve(); return speech.promise; } });
  const open = s.engine.open();
  await started.promise;
  assert.deepEqual(s.embeds, []);
  loading.resolve();
  await open;
  s.engine.warmSpeech();
  const first = s.engine.hear(new Float32Array(16000));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(s.progress.slice(-2), ['voice-preparing', 'speech-model']);
  speech.resolve(Object.assign(async () => ({ text: 'What is current?' }), { tokenizer: {} }));
  assert.deepEqual(await first, { transcript: 'What is current?' });
  assert.equal(attempts, 1);
  assert.ok(s.progress.includes('voice-ready'));
  assert.ok(s.progress.includes('transcribing'));
});

test('failed speech preflight does not block the lesson or a later recognition retry', async t => {
  let available = false;
  const s = await session(t, { teacher: true, speech() {
    if (!available) throw Error('voice offline');
    return Object.assign(async () => ({ text: 'What is current?' }), { tokenizer: {} });
  } });
  await s.engine.open();
  s.engine.warmSpeech();
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(s.progress.includes('voice-unavailable'));
  assert.equal((await s.engine.ask('How does this work?', 1)).method, 'semantic');
  available = true;
  assert.deepEqual(await s.engine.hear(new Float32Array(16000)), { transcript: 'What is current?' });
});

test('a verified preparation during model load skips local document embedding', { timeout: 5000 }, async t => {
  const loading = Promise.withResolvers();
  const s = await session(t, { teacher: true, loading });
  const opening = s.engine.open();
  await s.fetched;
  s.deliver();
  await s.installed;
  loading.resolve();
  await opening;
  assert.deepEqual(s.embeds, []);
  assert.deepEqual(await s.engine.ask('How does this work?', 1), { index: 2, method: 'semantic', hosted: true });
  assert.deepEqual(s.embeds, [['How does this work?']]);
  assert.equal(s.calls.length, 1);
});

test('local answers never wait for preparation and late rows only affect future scoring', async t => {
  const s = await session(t);
  await s.engine.open();
  assert.deepEqual(await s.engine.ask('How does this work?', 1), { index: 0, method: 'semantic', hosted: false });
  s.deliver();
  await s.installed;
  assert.deepEqual(await s.engine.ask('How does this work?', 1), { index: 2, method: 'semantic', hosted: true });
  assert.deepEqual(s.sends, ['open', 'ask', 'prepared', 'ask']);
  assert.equal(s.calls.length, 1);
});

test('disposing aborts preparation and ignores an eventual response', async t => {
  const s = await session(t);
  await s.engine.open();
  const signal = await s.fetched;
  s.engine.dispose();
  assert.equal(signal.aborted, true);
  assert.equal(s.dialogues[0].signal.aborted, true);
  s.deliver();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(s.sends, ['open']);
});

test('an invalid hosted response keeps the local session usable', async t => {
  const s = await session(t);
  await s.engine.open();
  await s.fetched;
  s.deliver(new Response('broken', { headers: { 'content-type': 'application/json' } }));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(await s.engine.ask('How does this work?', 1), { index: 0, method: 'semantic', hosted: false });
  assert.deepEqual(s.sends, ['open', 'ask']);
});

test('outside development there is no preparation request', async t => {
  const s = await session(t, { dev: false });
  await assert.rejects(s.engine.open(), /open/);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(s.calls, []);
  assert.deepEqual(s.dialogues, []);
});
