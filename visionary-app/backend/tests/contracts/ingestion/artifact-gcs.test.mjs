import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';

const require = createRequire(new URL('../../../upstream/backend/package.json', import.meta.url));
const { GcsIngestionArtifactStorage } = require('./dist/src/ingestion/index.js');
const bytes = Buffer.from('{"fixture":"review output"}');
const hash = createHash('sha256').update(bytes).digest('hex');
const key = `curriculum/ingestion-output/ing_${randomUUID()}/parsed/${hash}.json`;
const bucket = 'synthetic-curriculum-output';
const generation = '9007199254740993';
const metadata = { bucket, name: key, size: String(bytes.length), generation };

test('private output uses create-only writes and checks the exact generation on retry', async () => {
  const calls = [];
  let portReply = () => new Response(bytes);
  const storage = new GcsIngestionArtifactStorage(bucket, async () => 'synthetic-token', async (url, options) => {
    assert.equal(url.origin, 'https://storage.googleapis.com');
    assert.equal(options.headers.Authorization, 'Bearer synthetic-token');
    assert.equal(options.redirect, 'error');
    calls.push(url);
    if (options.method === 'POST') {
      assert.equal(url.searchParams.get('ifGenerationMatch'), '0');
      assert.equal(url.searchParams.get('name'), key);
      return calls.length === 1 ? Response.json(metadata) : new Response(null, { status: 412 });
    }
    if (!url.searchParams.has('alt')) return Response.json(metadata);
    assert.equal(url.searchParams.get('generation'), generation);
    assert.equal(url.searchParams.get('ifGenerationMatch'), generation);
    assert.equal(url.pathname, '/storage/v1/b/' + bucket + '/o/' + encodeURIComponent(key));
    return portReply();
  });
  assert.equal(await storage.put(key, bytes), generation);
  assert.equal(await storage.put(key, bytes), generation);
  assert.deepEqual(Buffer.from(await storage.read(key, generation, bytes.length)), bytes);
  portReply = () => new Response(Buffer.alloc(bytes.length));
  await assert.rejects(storage.put(key, bytes), /changed/);
  portReply = () => new Response(Buffer.alloc(bytes.length + 1));
  await assert.rejects(storage.read(key, generation, bytes.length), /exceeds/);
  const before = calls.length;
  await assert.rejects(storage.read('curriculum/originals/other', generation, bytes.length), /reference/);
  assert.equal(calls.length, before);
});
