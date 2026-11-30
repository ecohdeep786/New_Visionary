import test from 'node:test';
import assert from 'node:assert/strict';
import fixture from '../data-01/postgres-fixture.cjs';
import { setup, intent, send } from './upload-fixture.mjs';

const { CloudRunUploadInspection, sha256Hex } = fixture.req('./dist/src/file/index.js');
const origin = 'https://inspection-fixture.run.app';
const bytes = Buffer.from('Private scan fixture.');
const baseline = () => ({
  version: 1,
  type: 'text/plain',
  size: bytes.length,
  digest: sha256Hex(bytes),
  verdict: 'clean',
  engine: '1.5.5',
  definitions: 30001,
  definitionsAt: Math.floor(Date.now() / 1000),
  archiveEntries: 0,
  parserOutputBytes: 0,
});

function privateInspector(reply) {
  return new CloudRunUploadInspection(
    origin,
    async (audience) => {
      assert.equal(audience, origin);
      return 'test-identity';
    },
    async (url, init) => {
      assert.equal(url, origin + '/v1/inspect');
      assert.equal(init.headers.Authorization, 'Bearer test-identity');
      assert.equal(init.redirect, 'error');
      assert.deepEqual(Buffer.from(init.body), bytes);
      return reply();
    },
  );
}

test('private scan receipt is bound to the exact bytes, type and fresh definitions', async () => {
  const call = (inspector) => inspector.inspect(bytes, 'text/plain', AbortSignal.timeout(2000));
  const receipt = await call(privateInspector(() => Response.json(baseline())));
  assert.equal(receipt.scanner, 'ClamAV/1.5.5/30001');
  for (const patch of [
    { digest: 'a'.repeat(64) },
    { size: 0 },
    { type: 'image/png' },
    { definitionsAt: 1 },
    { engine: null },
    { definitions: 0 },
    { definitionsAt: Math.floor(Date.now() / 1000) + 600 },
    { archiveEntries: -1 },
    { verdict: 'pending' },
  ]) {
    await assert.rejects(call(privateInspector(() => Response.json({ ...baseline(), ...patch }))));
  }
  await assert.rejects(
    call(
      privateInspector(
        () => new Response('x'.repeat(4096), { headers: { 'content-type': 'application/json' } }),
      ),
    ),
  );
  await assert.rejects(call(privateInspector(() => new Response(null, { status: 503 }))));
  assert.throws(() => new CloudRunUploadInspection('https://inspection-fixture.run.app/untrusted'));
});

test('an unavailable inspector leaves the verified upload retryable and promotion uses the current engine receipt', async (t) => {
  const f = await setup(t);
  const file = await f.upload.createIntent(intent(bytes, { uid: 'member', workspaceId: f.workspaceId }));
  await send(f.upload, file, bytes);
  await f.upload.verify(file.id, 'member');
  const worker = (result) => f.worker(privateInspector(result));
  await assert.rejects(worker(() => new Response(null, { status: 503 })).scan(file.id, 'member'), {
    code: 'inspection_unavailable',
  });
  assert.equal(
    (await f.db.$queryRaw`SELECT state FROM file_uploads WHERE id=${file.id}`)[0].state,
    'SCANNING',
  );
  const ready = await worker(() => Response.json(baseline())).scan(file.id, 'member');
  assert.equal(ready.state, 'READY');
  const checked = await worker(() =>
    Response.json({ ...baseline(), definitions: 30002 }),
  ).inspectReadyOriginal(file.id, 'member');
  assert.equal(checked.scanner, 'ClamAV/1.5.5/30002');
  assert.deepEqual(Buffer.from(checked.bytes), bytes);
  await assert.rejects(
    worker(() => Response.json({ ...baseline(), verdict: 'uninspectable' })).inspectReadyOriginal(
      file.id,
      'member',
    ),
    { code: 'not_ready' },
  );
  const [decision] = await f.db.$queryRaw`SELECT state,"scanResult","rejectionReason","parserOutputBytes","archiveEntries" FROM file_uploads WHERE id=${file.id}`;
  assert.deepEqual(decision, {state: 'REJECTED', scanResult: null, rejectionReason: 'uninspectable', parserOutputBytes: 0, archiveEntries: 0});
});

test('server-held parser limits still apply to a clean receipt', async (t) => {
  const f = await setup(t, { maxParserOutputBytes: 4 });
  const archive = Buffer.from([80, 75, 5, 6, ...new Uint8Array(18)]);
  const file = await f.upload.createIntent(intent(archive, { declaredType: 'application/zip' }));
  await send(f.upload, file, archive);
  await f.upload.verify(file.id, 'owner');
  const worker = f.worker({
    inspect: async () => ({
      scanner: 'fixture/1',
      verdict: 'clean',
      archiveEntries: 1,
      parserOutputBytes: 5,
    }),
  });
  const result = await worker.scan(file.id, 'owner');
  assert.equal(result.state, 'REJECTED');
  assert.equal(result.rejectionReason, 'parser_output_bound');
});

test('cold readiness retries a transient response without sending file bytes and stops on denied access', async () => {
  const seen = [];
  const inspector = new CloudRunUploadInspection(origin, async () => 'test', async (url, init) => {
    assert.equal(url, origin + '/ready');
    assert.equal(init.body, undefined);
    assert.equal(init.redirect, 'error');
    seen.push(url);
    return new Response(null, {status: seen.length === 1 ? 503 : 200});
  });
  await inspector.waitUntilReady(AbortSignal.timeout(5000));
  assert.equal(seen.length, 2);
  const denied = new CloudRunUploadInspection(origin, async () => 'test', async () => new Response(null, {status: 403}));
  await assert.rejects(denied.waitUntilReady(), /readiness denied/);
});
