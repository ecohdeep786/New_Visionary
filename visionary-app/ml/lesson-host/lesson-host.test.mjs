import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import test from 'node:test';
import { catalog } from './stage.mjs';
import { handle } from './serve.mjs';
import { resultFor, validRequest } from './contract.mjs';

const message = { version: 1, model: 'current', role: 'student' };
const student = catalog('student'), teacher = catalog('teacher');

test('English catalogs use separate role-specific grounded evidence for every example', () => {
  assert.deepEqual(Object.keys(student), Object.keys(teacher));
  assert.ok(Object.keys(student).length >= 175);
  for (const [model, lesson] of Object.entries(student)) {
    assert.match(lesson.digest, /^[0-9a-f]{64}$/);
    assert.ok(lesson.documents.every(text => text && text.length < 1400));
    assert.ok(teacher[model].documents.every(text => lesson.documents.includes(text)));
    assert.ok(lesson.documents.length >= teacher[model].documents.length);
  }
  assert.equal(student.current.documents.length, teacher.current.documents.length + 1);
  assert.notEqual(student.current.digest, teacher.current.digest);
});

async function run(input, overrides = {}) {
  const req = Object.assign(Readable.from([Buffer.from(JSON.stringify(input))]), {
    method: 'POST', url: '/v1/prepare', headers: { 'content-type': 'application/json' }, ...overrides,
  });
  const calls = [];
  const res = {
    writeHead(status, headers) { this.status = status; this.headers = headers; },
    end(json) { this.body = JSON.parse(json); this.writableEnded = true; },
  };
  const worker = role => ({ prepare: async model => {
    calls.push([role, model]);
    if (model === 'missing') return null;
    if (model === 'busy') throw Error('Busy');
    return { role, model };
  } });
  await handle(req, res, { student: worker('student'), teacher: worker('teacher') });
  return { calls, res };
}

test('the public example contract has no prompts, account, microphone or URL fields', async () => {
  assert.ok(validRequest(message));
  for (const input of [null, {}, { ...message, version: 2 }, { ...message, role: 'parent' },
    { ...message, question: 'test' }, { ...message, audio: 'test' }, { ...message, uid: 'test' },
    { ...message, model: ' '.repeat(300) }]) {
    const { calls, res } = await run(input);
    assert.ok([400, 413].includes(res.status));
    assert.deepEqual(calls, []);
  }
  for (const overrides of [{ url: '/ml/ask' }, { method: 'GET' }, { headers: {} }]) {
    const { calls, res } = await run(message, overrides);
    assert.ok([404,415].includes(res.status));
    assert.deepEqual(calls, []);
  }
});

test('role selection, unknown example and failure never fall through to a different worker', async () => {
  for (const role of ['teacher', 'student']) {
    for (const [model, status] of [['plates', 200], ['missing', 404], ['busy', 503]]) {
      const { calls, res } = await run({ ...message, role, model });
      assert.equal(res.status, status);
      assert.equal(res.headers['Cache-Control'], 'private, no-store');
      assert.deepEqual(calls, [[role, model]]);
      assert.deepEqual(res.body, status === 200 ? { model, role } : {});
    }
  }
});

test('invalid, non-unit and partial output is discarded', () => {
  const make = row => student.current.documents.map(() => row);
  const valid = [1, ...Array(383).fill(0)];
  for (const invalid of [[], make([]), make(Array(384).fill(0)), make(Array(384).fill(NaN)),
    make(valid).slice(1)]) {
    assert.throws(() => resultFor('student', 'current', student.current, invalid));
  }
  assert.equal(resultFor('student', 'current', student.current, make(valid)).digest, student.current.digest);
});
