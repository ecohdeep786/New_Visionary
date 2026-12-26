// Opt-in drill: node --test backend/tests/local-files/local-file-recovery.mjs
// Use an isolated PG16 test cluster, its matching tools on PATH and a private
// temporary directory. Both databases and artifacts stay on the disposable host.
// Set DATA_RESTORE_TEST_DATABASE_URL to a second, fresh isolated cluster to
// recreate the roles with a different runtime credential before restoration.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createReadStream, createWriteStream } from 'node:fs';
import { appendFile, cp, mkdir, mkdtemp, readdir, realpath, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { createLocalFiles, initializeLocalFiles } from '../../scripts/local-files.mjs';
import { connectLocalFiles } from '../../scripts/local-files.database.mjs';
import { upgradeWorkspace } from '../../scripts/computer-workspace-upgrade.mjs';
import { captureTestSnapshot, verifyFileSnapshot } from '../../scripts/computer-file-backup.mjs';

const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const marker = '.visionary-file-instance';
const key = bytes => hash(bytes).slice(0, 2) + '/' + hash(bytes);
const object = bytes => 'objects/' + key(bytes);
const privateFile = { mode: 0o600, flag: 'wx' };
const person = (uid, role = 'student') => ({
  uid, role, email: uid + '@example.test', emailVerified: true, isPersonal: true,
  workspaceId: 'test:' + uid, ageBand: 'adult', csrfVerified: true,
});

function disposableServer(raw) {
  assert.ok(!process.env.K_SERVICE && !process.env.CLOUD_RUN_JOB && process.env.NODE_ENV !== 'production');
  const url = new URL(raw);
  assert.ok(['postgresql:', 'postgres:'].includes(url.protocol) && url.username === 'visionary_file_setup'
    && url.password && url.hostname === '127.0.0.1' && url.port && url.port !== '55479'
    && url.pathname === '/visionary_data_test_kan42' && !url.search && !url.hash,
  'Use a separate, disposable loopback test cluster.');
  // Never pass connection strings or passwords in process arguments or diagnostics.
  function execute(tool, args, account = url, input = undefined) {
    const result = spawnSync(tool, ['--no-password', '-h', url.hostname, '-p', url.port, '-U', account.username, ...args], {
      windowsHide: true, timeout: 90000, input, stdio: ['pipe', 'ignore', 'ignore'],
      env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, TMP: tmpdir(), TEMP: tmpdir(),
        PGPASSWORD: decodeURIComponent(account.password), PGCONNECT_TIMEOUT: '5' },
    });
    return result.status;
  }
  function pg(tool, ...args) {
    assert.equal(execute(tool, args), 0, tool + ' failed on the disposable database.');
  }
  function freshDatabase() {
    const database = 'visionary_data_test_file_local_' + randomBytes(4).toString('hex');
    pg('createdb', '--maintenance-db', url.pathname.slice(1), database);
    const admin = new URL(url);
    admin.pathname = '/' + database;
    return { database, adminUrl: String(admin) };
  }
  function provisionRoles(database, previous) {
    const schema = previous.searchParams.get('schema');
    assert.match(schema, /^filedev_[a-f0-9]{32}$/);
    assert.equal(previous.username, schema + '_runtime');
    const next = new URL(previous);
    next.port = url.port;
    next.pathname = '/' + database;
    next.password = randomBytes(32).toString('hex');
    const args = ['-X', '-v', 'ON_ERROR_STOP=1', '-d', database];
    const restrictions = 'NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT';
    // The source role names are part of the dump's ownership and grants.
    // Fail if either already exists. Never import old password hashes.
    assert.equal(execute('psql', [...args, '-1', '-f', '-'], url, `
      CREATE ROLE "${schema}_migration" NOLOGIN ${restrictions};
      CREATE ROLE "${schema}_runtime" LOGIN ${restrictions} PASSWORD '${next.password}';
    `), 0, 'Unable to provision fresh test roles.');
    assert.equal(execute('psql', [...args, '-c', 'SELECT 1'], next), 0);
    assert.equal(execute('psql', [...args, '-c', 'SELECT 1'], previous), 2, 'Source credential must fail on the new cluster.');
    return next;
  }
  return { pg, freshDatabase, port: url.port, provisionRoles };
}

async function checksum(path) {
  const digest = createHash('sha256');
  for await (const chunk of createReadStream(path)) digest.update(chunk);
  return digest.digest('hex');
}

async function verifiedCopy(from, to, expected) {
  assert.ok(await checksum(from) === expected, 'Source checksum mismatch');
  await mkdir(dirname(to), { recursive: true, mode: 0o700 });
  await pipeline(createReadStream(from), createWriteStream(to, { flags: 'wx', mode: 0o600 }));
  assert.ok(await checksum(to) === expected, 'Restored checksum mismatch');
}

// All calls are serialized. The principal comes from the fixture, never HTTP.
async function useFiles(config, work) {
  const service = await createLocalFiles({ ...config, workspaceApps: true });
  let principal;
  const server = createServer((req, res) => {
    const handle = req.url.includes('/apps/') ? service.handleApps : service.handle;
    void handle(req, res, principal);
  });
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const origin = 'http://127.0.0.1:' + server.address().port;
    return await work(async (user, path, data, expected) => {
      principal = user;
      const binary = Buffer.isBuffer(data);
      const method = binary ? 'PUT' : data === undefined ? 'GET' : 'POST';
      const response = await fetch(origin + '/api/workspaces/' + encodeURIComponent(user.workspaceId) + '/' + path, {
        method, redirect: 'error', headers: { Origin: origin, 'X-Visionary-Account': user.uid,
          'Content-Type': binary ? 'application/octet-stream' : 'application/json' },
        body: binary || data === undefined ? data : JSON.stringify({ version: 1, commandId: randomUUID(), ...data }),
      });
      const result = response.headers.get('content-type')?.startsWith('application/json')
        ? await response.json() : Buffer.from(await response.arrayBuffer());
      assert.equal(response.status, expected ?? (method === 'POST' ? 201 : 200), method + ' ' + path + ' ' + response.status);
      return result;
    });
  } finally {
    await new Promise(resolve => server.close(resolve));
    await service.close();
  }
}

test('recover File records, originals, permissions and a partially written upload into an empty database', async t => {
  const primary = disposableServer(process.env.DATA_TEST_DATABASE_URL);
  const target = process.env.DATA_RESTORE_TEST_DATABASE_URL === undefined
    ? primary : disposableServer(process.env.DATA_RESTORE_TEST_DATABASE_URL);
  if (primary !== target) assert.notEqual(target.port, primary.port, 'Restore to a separate loopback cluster.');
  const root = await mkdtemp(join(await realpath(tmpdir()), 'synthetic-file-recovery-'));
  const source = primary.freshDatabase();
  const sourceRoot = join(root, 'source');
  const runtime = await initializeLocalFiles({ databaseUrl: source.adminUrl, storageRoot: sourceRoot });
  const config = { ...runtime, storageRoot: sourceRoot };
  await upgradeWorkspace({ adminUrl: source.adminUrl, ...config });
  const owner = person('author', 'teacher'), viewer = person('reader'), revoked = person('former');
  const original = Buffer.from('Initial laboratory notes');
  const revised = Buffer.from('Revised laboratory notes');
  const pending = Buffer.from('Next experiment\n' + 'x'.repeat(600000));
  const begin = (bytes, name, targetItemId = null) => ({
    name, parentId: null, targetItemId, declaredType: 'text/plain', declaredSize: bytes.length, expectedDigest: hash(bytes),
  });
  const { item, uploadId, offset, documentId, usage } = await useFiles(config, async call => {
    for (const user of [viewer, revoked]) await call(user, 'files');
    const publish = async (bytes, target) => {
      const upload = await call(owner, 'files/uploads', begin(bytes, 'Experiment.txt', target));
      const route = 'files/uploads/' + upload.uploadId;
      await call(owner, route + '/parts/0', bytes);
      return (await call(owner, route + '/complete', {})).item;
    };
    const first = await publish(original);
    const item = await publish(revised, first.id);
    assert.equal(item.id, first.id);
    assert.equal(item.revision, 2);
    const path = 'files/items/' + item.id;
    const grant = await call(owner, path + '/shares', { email: revoked.email, capability: 'viewer' });
    await call(revoked, path + '/content');
    await call(owner, path + '/shares/' + grant.shares[0].id + '/revoke', {});
    await call(owner, path + '/shares', { email: viewer.email, capability: 'viewer' });
    const doc = await call(owner, 'apps/documents/items', { name: 'Lab worksheet', content: null });
    const progress = await call(owner, 'files/uploads', begin(pending, 'Next.txt'));
    const offset = progress.chunkBytes;
    assert.ok(offset > 0 && offset < pending.length);
    await call(owner, 'files/uploads/' + progress.uploadId + '/parts/0', pending.subarray(0, offset));
    return { item, uploadId: progress.uploadId, offset, documentId: doc.item.id, usage: (await call(owner, 'files/usage')).usage };
  });

  // Quiesce before taking both snapshots. Simulate an interrupted second write
  // whose bytes reached storage while its SQL offset was never acknowledged.
  assert.match(uploadId, /^[a-f0-9-]{36}$/);
  const partial = 'uploads/' + uploadId + '.part';
  const tail = Buffer.from('unacknowledged');
  await appendFile(join(sourceRoot, partial), tail);
  const setup = { ...config, adminUrl: source.adminUrl };
  const snapshot = await captureTestSnapshot(setup);
  const backup = snapshot.path;
  const manifest = await verifyFileSnapshot(backup, snapshot.digest);
  const dump = join(backup, 'files.dump');
  const dumpHash = manifest.files.find(entry => entry.name === 'files.dump').sha256;
  const records = new Map([
    [marker, await checksum(join(sourceRoot, marker))],
    [object(original), hash(original)], [object(revised), hash(revised)],
    [partial, hash(Buffer.concat([pending.subarray(0, offset), tail]))],
  ]);
  assert.deepEqual(new Map(manifest.files.map(row => [row.name, row.sha256])), new Map([...records, ['files.dump', dumpHash]]));
  t.diagnostic('Captured the database, instance marker, both original revisions and a partial upload.');

  const account = await connectLocalFiles(config);
  try {
    await assert.rejects(captureTestSnapshot(setup), /open sessions/);
  } finally { await account.client.$disconnect(); }
  let writer;
  let blocked = false;
  try {
    await assert.rejects(captureTestSnapshot(setup, async () => {
      writer = await connectLocalFiles(config);
      try {
        await writer.client.$transaction(async tx => {
          await tx.$executeRawUnsafe("SET LOCAL lock_timeout = '250ms'");
          await tx.$executeRaw`UPDATE workspace_items SET name = name WHERE id = ${item.id}::uuid`;
        });
      } catch (error) { blocked = error.meta?.code === '55P03'; }
    }), /verifying/);
    assert.equal(blocked, true, 'Concurrent writes must be blocked by the database during capture');
  } finally { await writer?.client.$disconnect(); }
  const pendingFile = join(sourceRoot, partial);
  const acknowledged = pending.subarray(0, offset);
  await assert.rejects(captureTestSnapshot(setup, () => appendFile(pendingFile, Buffer.from('changed'))), /copying/);
  await writeFile(pendingFile, acknowledged.subarray(0, offset - 1));
  await assert.rejects(captureTestSnapshot(setup), /matching/);
  await writeFile(pendingFile, Buffer.concat([acknowledged, tail]));
  await writeFile(join(sourceRoot, object(original)), Buffer.alloc(original.length, 33));
  await assert.rejects(captureTestSnapshot(setup), /copying/);
  await writeFile(join(sourceRoot, object(original)), original);
  const completed = () => readdir(dirname(backup)).then(names => names.filter(name => name.startsWith('snapshot-')));
  assert.deepEqual(await completed(), [snapshot.name]);
  const another = await captureTestSnapshot(setup);
  assert.notEqual(another.name, snapshot.name);
  assert.equal((await completed()).length, 2);
  await assert.rejects(verifyFileSnapshot(backup, '0'.repeat(64)), /verification failed/);
  const damaged = join(root, 'damaged-snapshot');
  await cp(another.path, damaged, { recursive: true });
  await writeFile(join(damaged, object(original)), Buffer.alloc(original.length, 42));
  await assert.rejects(verifyFileSnapshot(damaged, another.digest), /verification failed/);
  await verifyFileSnapshot(backup, snapshot.digest);
  t.diagnostic('Blocked simultaneous database writes and rejected open clients, concurrent storage changes, truncated uploads, corrupt history and an altered archive.');

  const destination = target.freshDatabase();
  assert.notEqual(destination.database, source.database);
  const restoredRoot = join(root, 'restored');
  const restoredDump = join(root, 'restore.dump');
  await verifiedCopy(dump, restoredDump, dumpHash);
  const databaseUrl = new URL(runtime.databaseUrl);
  databaseUrl.pathname = '/' + destination.database;
  const connection = primary === target ? databaseUrl : target.provisionRoles(destination.database, databaseUrl);
  if (primary !== target) t.diagnostic('Provisioned new restricted roles in a separate cluster and verified the old credential is rejected.');
  target.pg('pg_restore', '--single-transaction', '--exit-on-error', '--dbname', destination.database, restoredDump);
  for (const [name, expected] of records) await verifiedCopy(join(backup, name), join(restoredRoot, name), expected);
  const restored = { databaseUrl: String(connection), storageRoot: restoredRoot };
  const wrong = join(root, 'unrelated');
  await mkdir(wrong, { mode: 0o700 });
  await writeFile(join(wrong, marker), randomBytes(32).toString('hex'), privateFile);
  await assert.rejects(connectLocalFiles({ ...restored, storageRoot: wrong }), /storage binding/);
  const { client, identity } = await connectLocalFiles(restored);
  try {
    assert.equal(identity.database, destination.database);
    const rows = await client.$queryRaw`
      SELECT r.revision, r.digest, r.storage_key, r.size_bytes FROM workspace_item_revisions r
      JOIN workspace_items i ON i.id = r.item_id WHERE i.id = ${item.id}::uuid AND i.owner_uid = ${owner.uid}
        AND i.workspace_id = ${owner.workspaceId} AND i.current_revision = 2 ORDER BY r.revision`;
    assert.deepEqual(rows, [original, revised].map((bytes, i) => ({
      revision: i + 1, digest: hash(bytes), storage_key: key(bytes), size_bytes: bytes.length,
    })));
    const [grants] = await client.$queryRaw`
      SELECT has_schema_privilege(current_schema(), 'CREATE') AS ddl,
        has_table_privilege('local_file_instance', 'UPDATE') AS rebind,
        row_security_active('workspace_item_shares') AS guarded`;
    assert.deepEqual(grants, { ddl: false, rebind: false, guarded: true });
  } finally {
    await client.$disconnect();
  }
  t.diagnostic('Verified restored record-to-object hashes and sizes, role restrictions, RLS and rejection of the wrong instance marker.');

  await useFiles(restored, async call => {
    const path = 'files/items/' + item.id;
    assert.deepEqual((await call(owner, 'files/usage')).usage, usage);
    assert.equal((await call(owner, 'apps/items/' + documentId)).item.name, 'Lab worksheet');
    assert.equal(hash(await call(owner, path + '/content?version=1')), hash(original));
    assert.equal(hash(await call(owner, path + '/content')), hash(revised));
    assert.equal(hash(await call(viewer, path + '/content')), hash(revised));
    assert.equal((await call(viewer, path)).item.capability, 'viewer');
    await call(viewer, path + '/content?version=1', undefined, 404);
    await call(viewer, path + '/rename', { name: 'Denied' }, 404);
    await call(revoked, path + '/content', undefined, 404);
    await call({ ...viewer, ageBand: 'minor' }, path + '/content', undefined, 404);
    t.diagnostic('Restored quota, document metadata and authorized downloads. Viewer edits, old versions and revoked access stayed denied.');

    const resume = 'files/uploads/' + uploadId;
    await call(viewer, resume, undefined, 404);
    assert.equal((await call(owner, resume)).bytesReceived, offset);
    await call(owner, resume + '/complete', {}, 409);
    await call(owner, resume + '/parts/0', pending.subarray(0, offset), 409);
    const part = await call(owner, resume + '/parts/' + offset, pending.subarray(offset));
    assert.equal(part.bytesReceived, pending.length);
    const receipt = { commandId: randomUUID() };
    const complete = await call(owner, resume + '/complete', receipt);
    assert.equal((await call(owner, resume + '/complete', receipt)).item.id, complete.item.id);
    assert.equal(hash(await call(owner, 'files/items/' + complete.item.id + '/content')), hash(pending));
    assert.equal((await call(owner, 'files/usage')).usage.currentBytes, usage.currentBytes + pending.length);
    t.diagnostic('Resumed from the committed offset, replaced unacknowledged bytes and replayed completion without double charging.');
  });

  // A different storage root models media damage without altering the backup,
  // recovered copy, or source. The substitute bytes have the correct length.
  const broken = join(root, 'wrong-bytes');
  await verifiedCopy(join(backup, marker), join(broken, marker), records.get(marker));
  const mismatched = join(broken, object(revised));
  await mkdir(dirname(mismatched), { recursive: true, mode: 0o700 });
  await writeFile(mismatched, Buffer.alloc(revised.length, 33), privateFile);
  await assert.rejects(verifiedCopy(mismatched, join(root, 'rejected'), hash(revised)), /checksum mismatch/);
  await useFiles({ ...restored, storageRoot: broken }, async call => {
    await call(owner, 'files/items/' + item.id + '/content', undefined, 503);
  });
  assert.ok(await checksum(dump) === dumpHash);
  for (const [name, expected] of records) {
    assert.ok(await checksum(join(backup, name)) === expected);
    assert.ok(await checksum(join(sourceRoot, name)) === expected);
  }
  t.diagnostic('The API rejected a same-length object substitution. Source and backup streams remained unchanged.');
});
