const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { test } = require('node:test');
const { buildModelInput, buildModelFrame, buildProposal, patchedSource } = require('../upstream/backend/dist/src/projects/build-copilot.contract.js');
const { BuildCopilotAdapter } = require('../upstream/backend/dist/src/projects/build-copilot-adapter.js');
const { normalizeSources } = require('../upstream/backend/dist/src/projects/project-source-contract.js');

const manifest = normalizeSources([{ path: 'index.html', text: '<p>Before</p>' }]);
const input = buildModelInput({
  version: 1, requestId: randomUUID(), uid: 'owner', workspaceId: 'notebook', category: 'student', subcategory: null,
  locale: 'en', projectId: 'prj_' + randomUUID(), projectRevision: 1, sourceRevision: manifest.digest, prompt: 'Make this easier to read.', files: manifest.files,
});
const version = 'copilot-adapter-v1';
const plan = { summary: 'Clarify the main idea.', steps: [{ title: 'Edit the heading', detail: 'Name the topic.' }] };
const frame = (type, extra) => ({ version: 1, type, requestId: input.requestId, sourceRevision: input.sourceRevision, adapterVersion: version, ...extra });

test('model changes bind each original file and accept only a valid complete source tree', () => {
  assert.throws(() => buildModelInput({ ...input, sourceRevision: 'a'.repeat(64) }), /Invalid Copilot/);
  assert.throws(() => buildModelFrame(frame('plan', { plan, sourceRevision: 'a'.repeat(64) }), input, version), /Invalid Copilot/);
  assert.throws(() => buildModelFrame(frame('change', { path: '../data.txt', beforeDigest: null, text: 'data' }), input, version), /Invalid Copilot/);
  assert.throws(() => buildModelFrame(frame('change', { path: 'index.html', beforeDigest: null, text: 'data' }), input, version), /Invalid Copilot/);
  assert.throws(() => buildProposal({ plan, changes: [
    { path: 'new.txt', before: null, after: 'a' }, { path: 'New.txt', before: null, after: 'b' },
  ] }), /Invalid Copilot/);
  const patch = buildProposal({ plan, changes: [
    { path: 'index.html', before: '<p>Before</p>', after: '<p>After</p>' }, { path: 'notes.txt', before: null, after: 'Notes' },
  ] });
  assert.deepEqual(patchedSource(manifest, patch).files, [
    { path: 'index.html', text: '<p>After</p>' }, { path: 'notes.txt', text: 'Notes' },
  ]);
  assert.throws(() => patchedSource(normalizeSources([{ path: 'index.html', text: 'Edited elsewhere' }]), patch), /Invalid Copilot/);
});

test('the private model transport requires an exact Cloud Run origin and bounded NDJSON', async () => {
  assert.throws(() => new BuildCopilotAdapter('https://visionary.test'));
  let body = [frame('plan', { plan }), frame('done')].map(value => JSON.stringify(value) + '\n').join('');
  const adapter = new BuildCopilotAdapter('https://fixture.a.run.app',
    async () => ({ Authorization: 'Bearer fixture.header.signature' }),
    async (url, options) => {
      assert.equal(url, 'https://fixture.a.run.app/ml/build');
      assert.equal(options.redirect, 'error');
      assert.equal(options.headers.get('Idempotency-Key'), input.requestId);
      return new Response(body, { headers: { 'Content-Type': 'application/x-ndjson' } });
    });
  const received = [];
  for await (const event of adapter.frames(input, version)) received.push(event.type);
  assert.deepEqual(received, ['plan', 'done']);
  body = body.slice(0, -1);
  await assert.rejects(async () => { for await (const event of adapter.frames(input, version)) assert.equal(event.type, 'plan'); });
  body = 'x'.repeat(132001);
  await assert.rejects(async () => { for await (const event of adapter.frames(input, version)) assert.fail(event.type); });
});
