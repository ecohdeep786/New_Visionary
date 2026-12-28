import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { createRequire } from 'node:module';

const load = createRequire(new URL('../../../upstream/backend/package.json', import.meta.url));
load('reflect-metadata');
const { WorkspaceCloudObjects, workspaceObjectBinding } = load('./dist/src/workspace-files/workspace-files.gcs.js');
const { WorkspaceFileStorage } = load('./dist/src/workspace-files/workspace-files.storage.js');
const { OriginalStorage } = load('./dist/src/file/original-storage.gcs.js');
const { CloudRunUploadInspection } = load('./dist/src/file/cloud-run-inspection.js');
const { isolatedWorkspaceSql: target, isolatedWorkspaceAccess: access } = load('./dist/src/data/migration-identities.js');
const { WORKSPACE_FILE_CHUNK_BYTES: chunk, workspaceName } = load('./dist/src/workspace-files/workspace-files.contract.js');
const sum = b => createHash('sha256').update(b).digest('hex');
const project = target.project;
const quarantine = project + '-workspace-quarantine', originals = project + '-workspace-originals';
const scanner = 'https://visionary-dev-inspection-911732943361.asia-south1.run.app';

function config(overrides = {}) {
  const env = {
    NODE_ENV: 'production', FIREBASE_PROJECT_KIND: 'staging', FIREBASE_PROJECT_ID: project, FIRESTORE_DATABASE_ID: 'default',
    DATA_WORKSPACE_ENVIRONMENT_ID: project, DATA_WORKSPACE_DATABASE_MODE: 'cloud-sql', DATA_WORKSPACE_SCHEMA: access.schema,
    DATA_WORKSPACE_RUNTIME_ROLE: access.runtimeRole, DATA_WORKSPACE_SQL_INSTANCE: target.instance,
    DATA_WORKSPACE_DATABASE_NAME: target.database, DATA_WORKSPACE_FILES_ENABLED: 'true', DATA_WORKSPACE_FILES_STORAGE_MODE: 'gcs',
    DATA_WORKSPACE_FILES_QUARANTINE_BUCKET: quarantine, DATA_WORKSPACE_FILES_ORIGINALS_BUCKET: originals,
    DATA_WORKSPACE_FILES_SCANNER_ORIGIN: scanner, ...overrides,
  };
  return { get: key => env[key] };
}

test('hosted adapter requires the isolated realm, dedicated private buckets and approved inspection origin', () => {
  assert.deepEqual(workspaceObjectBinding(config()), { quarantine, originals, scanner });
  assert.equal(new WorkspaceFileStorage(config()).available(), true);
  for (const type of ['audio/mpeg', 'audio/wav', 'video/mp4', 'video/webm']) {
    assert.equal(new WorkspaceFileStorage(config()).supports(type), false);
  }
  for (const overrides of [
    { DATA_WORKSPACE_FILES_ENABLED: 'false' }, { DATA_WORKSPACE_FILES_STORAGE_MODE: 'local' },
    { DATA_WORKSPACE_FILES_STORAGE_MODE: 'other' }, { DATA_WORKSPACE_FILES_STORAGE_MODE: 'local', NODE_ENV: 'development' },
    { DATA_WORKSPACE_FILES_QUARANTINE_BUCKET: originals }, { DATA_WORKSPACE_FILES_ORIGINALS_BUCKET: project + '-file-originals' },
    { DATA_WORKSPACE_FILES_SCANNER_ORIGIN: scanner + '/other' }, { DATA_WORKSPACE_FILES_SCANNER_ORIGIN: '' },
    { DATA_WORKSPACE_DATABASE_MODE: 'synthetic' }, { DATA_WORKSPACE_DATABASE_NAME: 'wrong' }, { FIREBASE_PROJECT_ID: 'visionary-research' },
    { FIREBASE_PROJECT_ID: 'visionary-research', FIREBASE_PROJECT_KIND: 'production' }, { FIREBASE_PROJECT_KIND: 'emulator' },
  ]) assert.equal(new WorkspaceFileStorage(config(overrides)).available(), false);
});

test('a disabled hosted binding cannot touch local disk even when called directly', async () => {
  const storage = new WorkspaceFileStorage(config({ DATA_WORKSPACE_FILES_SCANNER_ORIGIN: '' }));
  await assert.rejects(storage.appendChunk(randomUUID(), 0, Buffer.from('x')), /Invalid local/);
  await assert.rejects(storage.read('aa/' + 'a'.repeat(64), {}), /Invalid local/);
});

// Only the wire boundary is substituted. Both inspection and original storage
// use their product receipt validation. No credentials, network or hosted files.
function fixture({ verdict = 'clean', stale = false, corruptReceipt = false, token = 'fixture', beforeDelete } = {}) {
  const objects = new Map(), events = [];
  const request = async (input, options) => {
    const url = new URL(input);
    assert.equal(options.redirect, 'error');
    assert.ok(options.signal);
    assert.ok(options.headers.Authorization?.startsWith('Bearer '));
    if (url.origin === scanner) {
      assert.equal(url.pathname, '/v1/inspect');
      const type = options.headers['Content-Type'];
      events.push('scan ' + type);
      return Response.json({ version: 1, size: options.body.length, digest: corruptReceipt ? 'x' : sum(options.body),
        type, verdict, engine: '1.3.0', definitions: 123, definitionsAt: Math.floor(Date.now()/1000) - (stale ? 188000 : 0),
        parserOutputBytes: 0, archiveEntries: type === 'application/pdf' ? 1 : 0 });
    }
    assert.equal(url.origin, 'https://storage.googleapis.com');
    const [, bucket, rawName] = url.pathname.match(/\/b\/([^/]+)\/o(?:\/(.+))?$/);
    assert.ok([originals, quarantine].includes(bucket));
    const name = url.searchParams.get('name') || decodeURIComponent(rawName);
    const key = bucket + '/' + name;
    if (options.method === 'POST') {
      assert.equal(url.searchParams.get('ifGenerationMatch'), '0');
      events.push(bucket === quarantine ? 'quarantine' : 'publish');
      if (objects.has(key)) return new Response(null, { status: 412 });
      const bytes = Buffer.from(options.body);
      objects.set(key, { bytes, metadata: { name, bucket, size: String(bytes.length),
        contentType: options.headers['Content-Type'], generation: String(objects.size + 21) } });
    }
    const row = objects.get(key);
    if (!row) return new Response(null, { status: 404 });
    if (options.method === 'DELETE' || url.searchParams.get('alt') === 'media') {
      for (const field of ['ifGenerationMatch', 'generation']) assert.equal(url.searchParams.get(field), row.metadata.generation);
      if (options.method === 'DELETE') {
        assert.equal(bucket, quarantine);
        beforeDelete?.(row);
        if (url.searchParams.get('ifGenerationMatch') !== row.metadata.generation) return new Response(null, { status: 412 });
        objects.delete(key);
        return new Response(null, { status: 204 });
      }
      return new Response(row.bytes);
    }
    return Response.json(row.metadata);
  };
  const creds = async () => token;
  const storage = new WorkspaceCloudObjects(quarantine, creds, new OriginalStorage(originals, creds, request),
    new CloudRunUploadInspection(scanner, creds, request), request);
  return { objects, events, storage };
}

test('FILE-04 paths and URLs cannot become file names, upload IDs or private original references', async () => {
  let attempts = 0;
  const unexpected = async () => { attempts++; throw Error('Unexpected credential or storage request'); };
  const original = new OriginalStorage(originals, unexpected, unexpected);
  const storage = new WorkspaceCloudObjects(quarantine, unexpected, original, {}, unexpected);
  const note = { bucket: originals, uploadId: 'file_' + randomUUID(), digest: sum('notes'), size: 5, type: 'text/plain' };
  assert.equal(workspaceName('Notes.txt'), 'Notes.txt');
  for (const label of ['Class/Notes.txt', 'Class\\Notes.txt', 'https://example.invalid/Notes.txt']) {
    assert.throws(() => workspaceName(label), e => e.getStatus() === 400);
    await assert.rejects(storage.readUpload(label, note.size), e => e.getResponse().code === 'file_unavailable');
    await assert.rejects(original.read({ ...note, objectName: label }, '21'), { code: 'invalid_reference' });
  }
  assert.equal(attempts, 0);
});

test('FILE-04 losing a published original cannot turn a quarantine part into a download', async () => {
  const { storage, objects, events } = fixture(), id = randomUUID(), bytes = Buffer.from('notes');
  const file = { digest: sum(bytes), mime_type: 'text/plain', size_bytes: bytes.length };
  await storage.appendChunk(id, 0, bytes);
  const key = await storage.promote(id, file.digest, file.mime_type, bytes);
  assert.deepEqual(await storage.read(key, file), bytes);
  const [name] = [...objects].find(([, row]) => row.metadata.bucket === originals);
  objects.delete(name);
  await assert.rejects(storage.read(key, file), { code: 'missing_original' });
  assert.deepEqual(await storage.readUpload(id, bytes.length), bytes);
  assert.deepEqual(events, ['quarantine', 'scan text/plain', 'publish']);
});

test('FILE-04 quarantine cleanup refuses to delete a generation replaced after lookup', async () => {
  const { storage } = fixture({ beforeDelete(row) {
    row.metadata.generation = '42';
    row.bytes = Buffer.from('new');
  } });
  const id = randomUUID();
  await storage.appendChunk(id, 0, Buffer.from('old'));
  await assert.rejects(storage.discardUpload(id, 3), /Quarantine cleanup unavailable/);
  assert.deepEqual(await storage.readUpload(id, 3), Buffer.from('new'));
});

test('multipart retry, clean inspection and replay retain one verified generation after cleanup', async () => {
  const { storage, events, objects } = fixture(), id = randomUUID();
  const bytes = Buffer.from('a'.repeat(chunk) + 'test'), digest = sum(bytes);
  const part = bytes.subarray(0, chunk);
  await storage.appendChunk(id, 0, part);
  await storage.appendChunk(id, 0, part);
  await assert.rejects(storage.appendChunk(id, 0, Buffer.alloc(chunk, 67)), /Start the upload again/);
  await assert.rejects(storage.readUpload(id, bytes.length));
  await storage.appendChunk(id, chunk, bytes.subarray(chunk));
  const data = await storage.readUpload(id, bytes.length);
  assert.deepEqual(data, bytes);
  const key = await storage.promote(id, digest, 'text/markdown', data);
  assert.ok(events.includes('scan text/plain') && events.indexOf('scan text/plain') < events.indexOf('publish'));
  assert.equal(await storage.promote(id, digest, 'text/markdown', data), key);
  const file = { digest, mime_type: 'text/markdown', size_bytes: bytes.length };
  await storage.discardUpload(id, bytes.length);
  assert.equal(objects.size, 1);
  assert.deepEqual(await storage.read(key, file), bytes);
  await assert.rejects(storage.read(key.replace('gcs-v1','gcs-v0'), file));
  await assert.rejects(storage.read(key.replace('ClamAV', 'unknown'), file));
  await assert.rejects(storage.read(key, { ...file, digest: 'a'.repeat(64) }));
  objects.values().next().value.bytes[1] = 90;
  await assert.rejects(storage.read(key, file));
});

test('missing or stale scan, blocked content and altered receipts cannot publish', async () => {
  const bytes = Buffer.from('a,b\n1,2');
  for (const options of [{ verdict: 'infected' }, { verdict: 'uninspectable' }, { verdict: 'archive_entry_bound' },
    { verdict: 'parser_output_bound' }, { stale: true }, { corruptReceipt: true }, { token: '' }]) {
    const { storage, events } = fixture(options);
    await assert.rejects(storage.promote(randomUUID(), sum(bytes), 'text/csv', bytes));
    assert.ok(!events.includes('publish'));
  }
});

test('invalid chunk boundaries, mismatched contents and unsupported types leave no readable object', async () => {
  const { storage, objects, events } = fixture(), id = randomUUID(), data = Buffer.from('text');
  for (const offset of [-1, 9, 25*1024*1024]) await assert.rejects(storage.appendChunk(id, offset, data));
  await assert.rejects(storage.appendChunk(id, 0, Buffer.alloc(chunk + 1)));
  await assert.rejects(storage.appendChunk('wrong', 0, data));
  await assert.rejects(storage.promote(id, sum(data), 'application/pdf', data));
  await assert.rejects(storage.promote(id, sum(data), 'image/webp', data));
  await assert.rejects(storage.promote(id, 'a'.repeat(64), 'text/plain', data));
  assert.equal(objects.size, 0);
  assert.deepEqual(events, []);
});

test('a stalled identity lookup respects the shared operation deadline and sends no request', async () => {
  let requests = 0;
  const abort = new AbortController();
  const storage = new WorkspaceCloudObjects(quarantine, () => new Promise(() => {}), { bucket: originals }, {},
    () => { requests++; throw Error('Unexpected network call'); });
  const work = storage.call(new URL('https://storage.googleapis.com/'), { signal: abort.signal });
  abort.abort(Error('storage deadline'));
  await assert.rejects(work, /storage deadline/);
  assert.equal(requests, 0);
});
