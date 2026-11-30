import assert from 'node:assert/strict';
import fixture from '../data-01/postgres-fixture.cjs';
import roles from '../data-02/postgres-fixture.cjs';

const { canonicalMigrations } = fixture.req('./dist/src/data/migration-registry.js');
const { MigrationRunner } = fixture.req('./dist/src/data/migration-runner.js');
const { UploadService } = fixture.req('./dist/src/file/upload.service.js');
const { DEFAULT_FILE_POLICY, sha256Hex } = fixture.req('./dist/src/file/file-types.js');
const { PostgresFileStore } = fixture.req('./dist/src/file/file-store.sql.js');
const { GcsQuarantineStorage } = fixture.req('./dist/src/file/quarantine-storage.gcs.js');

export const clean = { scan: async () => 'clean' };

export function quarantine() {
  const bucket = 'visionary-kan56-quarantine-fixture';
  const objects = new Map();
  const requests = [];
  let dropOnce = false;
  let corrupt = false;
  const store = new GcsQuarantineStorage(bucket, async () => 'synthetic-local-only', async (url, request) => {
    requests.push({ url: new URL(url), method: request.method || 'GET' });
    assert.equal(url.origin, 'https://storage.googleapis.com');
    assert.equal(request.headers.Authorization, 'Bearer synthetic-local-only');
    if (request.method === 'POST') {
      const name = url.searchParams.get('name');
      assert.equal(url.searchParams.get('ifGenerationMatch'), '0');
      const old = objects.get(name);
      if (old) return new Response(null, { status: 412 });
      const bytes = Uint8Array.from(request.body);
      const meta = { name, bucket, size: String(bytes.length), generation: String(101 + objects.size) };
      objects.set(name, { bytes, meta });
      if (dropOnce) {
        dropOnce = false;
        throw Error('synthetic response loss after durable write');
      }
      return Response.json(meta);
    }
    const key = decodeURIComponent(url.pathname.slice(url.pathname.lastIndexOf('/') + 1));
    const object = objects.get(key);
    assert.ok(object, 'expected immutable object reference');
    if (url.searchParams.get('alt') === 'media') {
      assert.equal(url.searchParams.get('generation'), object.meta.generation);
      assert.equal(url.searchParams.get('ifGenerationMatch'), object.meta.generation);
      return new Response(corrupt ? Uint8Array.of(...object.bytes, 0) : object.bytes);
    }
    return Response.json(object.meta);
  });
  return { store, requests, objects, dropResponse: () => { dropOnce = true; }, corruptRead: () => { corrupt = true; } };
}

export async function setup(t, overrides = {}) {
  const env = await roles.stagingDatabase();
  t.after(() => env.close());
  await new MigrationRunner(env.store(), canonicalMigrations(fixture.backend)).applyAll();
  const { db, runtime, runtimeRole, schema } = env;
  for (const [permissions, table] of [
    ['SELECT, INSERT, UPDATE (state, revision, "bytesReceived", digest, "sniffedType", "scanResult", "rejectionReason", "parserOutputBytes", "archiveEntries")', 'file_uploads'],
    ['SELECT, INSERT, UPDATE (generation)', 'file_upload_chunks'],
    ['SELECT (uid), UPDATE ("updatedAt")', 'persons'],
    ['SELECT (uid, "resourceType", "resourceId")', 'deletion_tombstones'],
    ['SELECT (id, uid), UPDATE ("updatedAt")', 'workspaces'],
    ['SELECT (id, uid, "workspaceId", role), UPDATE ("updatedAt")', 'workspace_memberships'],
  ]) {
    await db.$executeRawUnsafe('GRANT ' + permissions + ' ON "' + schema + '".' + table + ' TO "' + runtimeRole + '"');
  }
  await db.person.createMany({ data: ['owner', 'peer', 'member', 'guest'].map(uid => ({ uid })) });
  const workspace = await db.workspace.create({ data: { uid: 'owner', name: 'Upload QA', slug: 'upload-qa' } });
  await db.workspaceMembership.createMany({ data: [
    { uid: 'member', workspaceId: workspace.id, role: 'MEMBER', source: 'direct' },
    { uid: 'guest', workspaceId: workspace.id, role: 'GUEST', source: 'direct' },
  ] });
  const peer = fixture.client(env.config.runtimeUrl);
  t.after(() => peer.$disconnect());
  const storage = quarantine();
  const policy = { ...DEFAULT_FILE_POLICY, chunkBytes: 3, ...overrides };
  const worker = (inspection = clean, connection = runtime) =>
    new UploadService(new PostgresFileStore(connection), storage.store, inspection, policy);
  return { ...storage, db, runtime, peer, runtimeRole, schema, worker, upload: worker(), restart: worker(clean, peer), workspaceId: workspace.id };
}

export function intent(bytes, overrides = {}) {
  return { uid: 'owner', name: 'notes.txt', declaredType: 'text/plain',
    declaredSize: bytes.length, expectedDigest: sha256Hex(bytes), ...overrides };
}

export async function send(service, record, bytes) {
  for (let offset = 0; offset < bytes.length; offset += record.chunkBytes) {
    await service.appendChunk(record.id, record.uid, offset, bytes.subarray(offset, offset + record.chunkBytes));
  }
}
