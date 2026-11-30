import test from 'node:test';
import assert from 'node:assert/strict';
import fixture from '../data-01/postgres-fixture.cjs';
import { fakePrivateBucket } from './original-fixture.mjs';
import roles from '../data-02/postgres-fixture.cjs';
import { setup, intent, send } from './upload-fixture.mjs';

const { ManifestService, PostgresManifestStore, OriginalStorage } = fixture.req('./dist/src/file/index.js');
const { canonicalMigrations } = fixture.req('./dist/src/data/migration-registry.js');
const { MigrationRunner } = fixture.req('./dist/src/data/migration-runner.js');
const scanner = { identity: 'fixture-inspector/edition-1', scan: async () => 'clean' };
const cutoff = () => new Date(Date.now() + 1000);
const nothing = async () => {};
const policy = 'test-export-v1';
const exportScanner = { ...scanner, identity: 'ClamAV/1.5.5/28196' };
const permitFile = (f, m) => f.db.consentGrant.create({ data: {
  uid: 'member', purpose: 'downloads', resourceId: m.uploadId, version: policy, consentVersion: policy,
} });

async function example(t, initialScanner = scanner) {
  const f = await setup(t);
  for (const [rights, table] of [
    ['SELECT(upload_id)', 'project_file_uploads'],
    ['SELECT(object_id,generation)', 'build_revision_files'],
    ['SELECT, INSERT, UPDATE (id)', 'file_original_objects'],
    [
      'SELECT, INSERT, UPDATE (storage_generation,scanned_at,scanner_id,state,touched_at,cleanup_after)',
      'file_original_manifests',
    ],
    ['SELECT, INSERT, UPDATE (retired_at)', 'file_original_references'],
    ['INSERT, SELECT (id,state,"revokedAt","remainingReads","expiresAt")', 'download_grants'],
    ['INSERT, SELECT, UPDATE ("deliveredBytes")', 'download_exports'],
    ['SELECT (id,uid,purpose,"resourceId","consentVersion","grantedAt","expiresAt","revokedAt")','consent_grants'],
  ])
    await f.db.$executeRawUnsafe(
      'GRANT ' + rights + ' ON "' + f.schema + '".' + table + ' TO "' + f.runtimeRole + '"',
    );
  const storage = fakePrivateBucket();
  const make = (inspection = initialScanner) =>
    new ManifestService(new PostgresManifestStore(f.peer), f.worker(inspection), storage.originals, policy);
  const service = make();
  const bytes = Buffer.from('Private fixture.');
  async function upload(uid = 'member', data = bytes) {
    const row = await f.upload.createIntent(intent(data, { uid, workspaceId: f.workspaceId }));
    await send(f.upload, row, data);
    await f.upload.verify(row.id, uid);
    await f.upload.scan(row.id, uid);
    return row.id;
  }
  return { ...f, ...storage, make, service, bytes, upload };
}

test('verified promotion survives a lost create reply and reads through the existing download resolver', async (t) => {
  const f = await example(t),
    id = await f.upload();
  f.state.afterPut = async () => {
    throw Error('lost creation response');
  };
  await assert.rejects(f.service.promote('member', id, 'project-note'), /lost creation/);
  f.state.afterPut = undefined;
  const m = await f.make().promote('member', id, 'project-note');
  assert.equal(m.generation, 1);
  assert.equal(m.storageGeneration, '9007199254740993');
  assert.equal(m.scannerId, scanner.identity);
  assert.ok(m.scannedAt instanceof Date);
  assert.equal((await f.make().promote('member', id, 'project-note')).storageGeneration, m.storageGeneration);
  assert.deepEqual(Buffer.from((await f.make().requireReady('member', 'project-note', 1)).bytes), f.bytes);
  const { DownloadGateway } = fixture.req('./dist/src/file/download.service.js');
  const { PostgresDownloadStore } = fixture.req('./dist/src/file/download-store.sql.js');
  const gateway = new DownloadGateway(new PostgresDownloadStore(f.db), f.make());
  const grant = await gateway.issueGrant({
    ownerUid: 'member',
    objectId: m.objectId,
    generation: m.generation,
    channel: 'gateway',
  });
  assert.deepEqual(Buffer.from((await gateway.read(grant.id, 'member')).bytes), f.bytes);
  await gateway.revoke(grant.id, 'member');
  await assert.rejects(gateway.read(grant.id, 'member'), { code: 'revoked' });
  await assert.rejects(f.service.verifyReference('peer', m), { code: 'not_found' });
  assert.deepEqual(await f.service.generations('peer', 'project-note'), []);
  await assert.rejects(f.service.promote('member', id, 'different-logical-object'), { code: 'conflict' });
  const other = await f.upload('owner');
  await assert.rejects(f.service.promote('owner', other, 'project-note'), { code: 'not_found' });
  assert.equal(f.files.size, 1);
});

test('a replay verifies the checksum of an existing immutable generation', async (t) => {
  const f = await example(t),
    id = await f.upload();
  f.state.afterPut = async () => {
    throw Error('reply lost');
  };
  await assert.rejects(f.service.promote('member', id, 'fixture'), /reply lost/);
  f.state.afterPut = undefined;
  const [stored] = f.files.values();
  stored.bytes[0] ^= 1;
  await assert.rejects(f.service.promote('member', id, 'fixture'), { code: 'conflict' });
  assert.deepEqual(await f.service.generations('member', 'fixture'), []);
});

test('an older create-only request cannot recreate private content after a completed collection', async (t) => {
  const f = await example(t),
    id = await f.upload();
  const m = await f.service.promote('member', id, 'late-retry');
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const late = new OriginalStorage(
    f.originals.bucket,
    async () => {
      await gate;
      return 'fixture-access';
    },
    f.transport,
  );
  const inflight = late.put(m, f.bytes);
  assert.equal((await f.service.collectUnattached(cutoff(), 1)).collected, 1);
  release();
  await assert.rejects(inflight, { code: 'conflict' });
  assert.equal(f.files.size, 0);
  assert.equal(f.markers.get(m.objectName).bytes.length, 0);
  assert.equal(await f.originals.generation(m, m.storageGeneration), null);
  assert.deepEqual(await f.make().collectUnattached(cutoff(), 1), { collected: 0, pending: 0 });
});

test('concurrent scans and logical versions keep independent immutable receipts', async (t) => {
  const f = await example(t);
  const first = await f.upload(),
    second = await f.upload();
  const rows = await Promise.all([first, second].map((id) => f.service.promote('member', id, 'same-object')));
  assert.deepEqual(rows.map((x) => x.generation).sort(), [1, 2]);
  assert.notEqual(rows[0].objectName, rows[1].objectName);
  assert.equal(rows[0].digest, rows[1].digest);
  const list = await f.service.generations('member', 'same-object', 1, 1);
  assert.equal(list[0].generation, 2);
  const duplicate = await Promise.all([
    f.make().promote('member', first, 'same-object'),
    f.make().promote('member', first, 'same-object'),
  ]);
  assert.equal(duplicate[0].storageGeneration, duplicate[1].storageGeneration);
});

test('private promotion rejects a legacy receipt and reinspects the pinned bytes on every qualified replay', async (t) => {
  const f = await example(t);
  const id = await f.upload();
  const original = await f.service.promote('member', id, 'historical');
  let calls = 0;
  const receipts = {
    acceptsPreviousScanner: (name) => name?.startsWith('ClamAV/'),
    inspect: async (bytes) => {
      calls++;
      assert.deepEqual(Buffer.from(bytes), f.bytes);
      return {scanner: 'ClamAV/1.5.5/30002', verdict: 'clean', archiveEntries: 0, parserOutputBytes: 0};
    },
  };
  await assert.rejects(f.make(receipts).promote('member', id, 'historical'), {code:'not_ready'});
  assert.equal((await f.service.verifyReference('member', original)).scannerId, scanner.identity);
  const id2 = await f.upload();
  const first = await f.make(receipts).promote('member', id2, 'current');
  f.objects.clear();
  const replay = await f.make(receipts).promote('member', id2, 'current');
  assert.equal(calls, 2);
  assert.equal(replay.storageGeneration, first.storageGeneration);
  assert.equal(replay.scannedAt.getTime(), first.scannedAt.getTime());
  await assert.rejects(f.make({...receipts, inspect: async () => {throw Error('offline');}}).promote('member', id2, 'current'), {code:'inspection_unavailable'});
});

test('promotion commits the parser counts from its own inspection', async (t) => {
  const f = await example(t);
  const data = Buffer.from([80, 75, 5, 6, ...new Uint8Array(18)]);
  const row = await f.worker().createIntent(intent(data, {declaredType:'application/zip'}));
  await send(f.worker(), row, data);
  await f.worker().verify(row.id, 'owner');
  const inspector = (count) => ({inspect: async () => ({scanner:'fixture/'+count, verdict:'clean', archiveEntries:count, parserOutputBytes:count*50})});
  await f.worker(inspector(1)).scan(row.id, 'owner');
  const original = await f.make(inspector(2)).promote('owner', row.id, 'archive');
  assert.equal(original.scannerId, 'fixture/2');
  const verified = await f.worker().requireReady(row.id,'owner');
  assert.equal(verified.archiveEntries, 2);
  assert.equal(verified.parserOutputBytes, 100);
});

test('original scans use named inspection and verified bytes, and cannot be supplied by the upload caller', async (t) => {
  const f = await example(t),
    id = await f.upload();
  await assert.rejects(f.make({ scan: async () => 'clean' }).promote('member', id, 'source'), {
    code: 'inspection_unavailable',
  });
  await assert.rejects(
    f.make({ identity: 'fixture-check', scan: async () => 'infected' }).promote('member', id, 'source'),
    { code: 'not_ready' },
  );
  await assert.rejects(f.restart.requireReady(id, 'member'), { code: 'not_ready' });
  assert.equal(f.files.size, 0);
});

test('the owning row and individual references share one commit, and protect against concurrent collection', async (t) => {
  const f = await example(t),
    m = await f.service.promote('member', await f.upload(), 'book');
  await f.db.$executeRawUnsafe(
    'CREATE TABLE consumer_fixtures(id text PRIMARY KEY, object_id text, generation integer)',
  );
  await f.db.$executeRawUnsafe(
    'GRANT SELECT,INSERT,DELETE ON "' + f.schema + '".consumer_fixtures TO "' + f.runtimeRole + '"',
  );
  const rev = { kind: 'revision', id: 'r1' },
    submission = { kind: 'submission', id: 's1' };
  let entered, release;
  const started = new Promise((r) => {
      entered = r;
    }),
    gate = new Promise((r) => {
      release = r;
    });
  const delay = f.service.commitReference('member', m, rev, async (tx, confirmed) => {
    await tx.$executeRaw`INSERT INTO consumer_fixtures VALUES ('r1',${confirmed.objectId},${confirmed.generation})`;
    entered();
    await gate;
  });
  await started;
  try {
    assert.equal((await f.make().collectUnattached(cutoff(), 10)).collected, 0);
  } finally {
    release();
  }
  const receipt = await delay;
  const sameReceipt = await f.make().commitReference('member', m, rev, async (tx) => {
    await tx.$executeRaw`INSERT INTO consumer_fixtures VALUES ('r1','book',1)`;
  });
  assert.deepEqual(sameReceipt, receipt);
  await Promise.all([
    f.service.commitReference('member', m, submission, nothing),
    f.service.commitReference('member', m, { kind: 'hold', id: 'review' }, nothing),
  ]);
  await assert.rejects(
    f.service.releaseReference('member', m, rev, async (tx) => {
      await tx.$executeRaw`DELETE FROM consumer_fixtures WHERE id='r1'`;
      throw Error('owning transaction failed');
    }),
    /owning transaction failed/,
  );
  assert.equal((await f.db.$queryRaw`SELECT * FROM consumer_fixtures`).length, 1);
  const retirement = await f.service.releaseReference(
    'member',
    m,
    rev,
    (tx) => tx.$executeRaw`DELETE FROM consumer_fixtures WHERE id='r1'`,
  );
  await f.service.releaseReference('member', m, submission, nothing);
  assert.equal((await f.service.collectUnattached(cutoff(), 10)).collected, 0);
  await f.service.releaseReference('member', m, { kind: 'hold', id: 'review' }, nothing);
  assert.equal((await f.make().collectUnattached(cutoff(), 10)).collected, 1);
  assert.deepEqual(f.deleted, [m.storageGeneration]);
  assert.deepEqual(
    await f.make().releaseReference('member', m, rev, async () => {
      throw Error('duplicate removal');
    }),
    retirement,
  );
  await assert.rejects(f.service.requireReady('member', m.objectId, m.generation), { code: 'not_ready' });
});

test('active downloads and exports retain all generations until delivery ends', async (t) => {
  const f = await example(t, exportScanner);
  const a = await f.service.promote('member', await f.upload(), 'file-a');
  const b = await f.service.promote('member', await f.upload(), 'file-b');
  const { DownloadGateway, ExportService } = fixture.req('./dist/src/file/download.service.js');
  const { PostgresDownloadStore } = fixture.req('./dist/src/file/download-store.sql.js');
  const store = new PostgresDownloadStore(f.db);
  const gateway = new DownloadGateway(store, f.make()),
    exports = new ExportService(store, f.make());
  const grant = await gateway.issueGrant({ ownerUid: 'member', ...a, channel: 'gateway', maxReads: 1 });
  await permitFile(f, a);
  await permitFile(f, b);
  const output = await exports.createExport({ ownerUid: 'member', objects: [b, a, b] });
  assert.equal((await f.service.collectUnattached(cutoff(), 8)).collected, 0);
  assert.equal((await exports.readExport(output.id, 'member')).members.length, 3);
  assert.deepEqual(Buffer.from((await gateway.read(grant.id, 'member')).bytes), f.bytes);
  assert.equal((await f.service.collectUnattached(cutoff(), 8)).collected, 0);
  const live = await gateway.issueGrant({ ownerUid: 'member', ...a, channel: 'signed_link' });
  await exports.revokeExport(output.id, 'member');
  assert.equal((await f.service.collectUnattached(cutoff(), 8)).collected, 1);
  await f.db.downloadGrant.update({ where: { id: live.id }, data: { expiresAt: new Date(Date.now() - 5000) } });
  assert.equal((await f.service.collectUnattached(cutoff(), 8)).collected, 1);
  assert.equal(f.files.size, 0);
});

test('private exports bind every source permission before reads and at final delivery accounting', async t => {
  const f = await example(t, exportScanner);
  const first = await f.service.promote('member', await f.upload(), 'export-first');
  const last = await f.service.promote('member', await f.upload(), 'export-last');
  const { ExportService } = fixture.req('./dist/src/file/download.service.js');
  const { PostgresDownloadStore } = fixture.req('./dist/src/file/download-store.sql.js');
  const store = new PostgresDownloadStore(f.db);
  const resolver = f.make();
  const original = resolver.requireReady.bind(resolver);
  let reads = 0;
  let afterRead;
  resolver.requireReady = async (...args) => {
    reads++;
    const file = await original(...args);
    if (afterRead) await afterRead(file);
    return file;
  };
  const service = new ExportService(store, resolver);
  const { WorkspaceRepository } = fixture.req('./dist/src/workspaces/workspace.repository.js');
  const permissions = new WorkspaceRepository(f.db);
  const command = { ownerUid: 'member', objects: [first, last] };
  const grant = await permitFile(f, first);
  const incomplete = {requireReady:resolver.requireReady, withExportAccess:resolver.withExportAccess.bind(resolver)};
  await assert.rejects(new ExportService(store, incomplete).createExport(command), {code:'state_conflict'});
  await assert.rejects(service.createExport(command), {code:'unauthorized'});
  assert.equal(reads, 0);
  assert.equal(await f.db.downloadExport.count(), 0);

  await permitFile(f, last);
  const output = await service.createExport(command);
  assert.equal(output.objects[0].consentId, grant.id);
  afterRead = async file => {
    if (file.objectId === first.objectId) {
      await permissions.revokeConsent('member', grant.id);
    }
  };
  reads = 0;
  await assert.rejects(service.readExport(output.id, 'member'), {code:'unauthorized'});
  assert.equal(reads, 1);
  assert.equal((await store.exportById(output.id)).deliveredBytes, 0);
  reads = 0;
  await assert.rejects(service.readExport(output.id, 'member'), {code:'unauthorized'});
  assert.equal(reads, 0);
  // A newly issued grant applies to new exports. An existing export keeps its original permission.
  await f.db.consentGrant.delete({where:{id:grant.id}});
  await permitFile(f, first);
  await assert.rejects(service.readExport(output.id, 'member'), {code:'unauthorized'});
  assert.equal(reads, 0);

  afterRead = undefined;
  const fresh = await service.createExport(command);
  const {randomUUID} = await import('node:crypto');
  const legacy = {...fresh, id:'exp_'+randomUUID(), objects:fresh.objects.map(({consentId, ...pin}) => pin)};
  await store.insertExport(legacy);
  reads = 0;
  await assert.rejects(service.readExport(legacy.id, 'member'), {code:'unauthorized'});
  assert.equal(reads, 0);
  const delivered = [];
  await assert.rejects(service.readExport(fresh.id, 'member', async member => {
    delivered.push(member.objectId);
    // Withdrawing the first permission also stops the remainder of this export.
    await permissions.revokeConsent('member', fresh.objects[0].consentId);
  }), {code:'unauthorized'});
  assert.deepEqual(delivered, [first.objectId]);
  assert.equal((await store.exportById(fresh.id)).deliveredBytes, f.bytes.length);
});

test('permission expiry while accounting rolls back a buffered export delivery', async t => {
  const f = await example(t, exportScanner);
  const file = await f.service.promote('member', await f.upload(), 'expiring-export');
  const grant = await permitFile(f, file);
  const { ExportService } = fixture.req('./dist/src/file/download.service.js');
  const { PostgresDownloadStore } = fixture.req('./dist/src/file/download-store.sql.js');
  const store = new PostgresDownloadStore(f.db);
  const service = new ExportService(store, f.make());
  const record = await service.createExport({ownerUid:'member',objects:[file]});
  const withoutTransaction = {
    requireReady: resolverRead, commitDelivery: f.service.commitDelivery.bind(f.service),
    withExportAccess: (uid, files, commit, tx) => f.service.withExportAccess(uid, files, ids => commit(ids), tx),
  };
  let sourceReads = 0;
  async function resolverRead(...args) { sourceReads++; return f.service.requireReady(...args); }
  const unbound = new ExportService(store, withoutTransaction);
  await assert.rejects(unbound.readExport(record.id, 'member'), {code:'state_conflict'});
  assert.equal(sourceReads,0);
  assert.equal((await store.exportById(record.id)).deliveredBytes,0);

  const bind = store.deliveryWriter.bind(store);
  let reachedAccounting = false;
  store.deliveryWriter = tx => {
    const writer = bind(tx);
    return {...writer, recordExportDelivery: async (id, uid, size) => {
      const result = await writer.recordExportDelivery(id, uid, size);
      assert.equal(result.ok, true);
      reachedAccounting = true;
      await tx.$executeRaw`SELECT pg_sleep(GREATEST(0, EXTRACT(EPOCH FROM
        (("expiresAt" AT TIME ZONE 'UTC') - clock_timestamp()))) + 0.03)
        FROM consent_grants WHERE id=${grant.id}`;
      return result;
    }};
  };
  await f.db.$executeRaw`UPDATE consent_grants SET "expiresAt"=timezone('UTC',clock_timestamp())+interval '2 seconds'
    WHERE id=${grant.id}`;
  await assert.rejects(service.readExport(record.id, 'member'), {code:'unauthorized'});
  assert.equal(reachedAccounting,true);
  assert.equal((await store.exportById(record.id)).deliveredBytes,0);
});

test('a workspace change while issuing an export rolls back its delivery row and every hold', async (t) => {
  const f = await example(t, exportScanner),
    m = await f.service.promote('member', await f.upload(), 'withdrawn-export');
  const { ExportService } = fixture.req('./dist/src/file/download.service.js');
  const { PostgresDownloadStore } = fixture.req('./dist/src/file/download-store.sql.js');
  const store = new PostgresDownloadStore(f.db);
  await permitFile(f, m);
  const inner = store.deliveryWriter.bind(store);
  store.deliveryWriter = (tx) => ({
    ...inner(tx),
    insertExport: async (output) => {
      await inner(tx).insertExport(output);
      assert.equal((await f.make().collectUnattached(cutoff(), 1)).collected, 0);
      await f.db.workspaceMembership.deleteMany({ where: { workspaceId: f.workspaceId, uid: 'member' } });
    },
  });
  await assert.rejects(new ExportService(store, f.make()).createExport({ ownerUid: 'member', objects: [m] }), {
    code: 'not_found',
  });
  assert.equal(await f.db.downloadExport.count(), 0);
  assert.equal((await f.db.$queryRaw`SELECT count(*)::int AS n FROM file_original_references`)[0].n, 0);
  assert.equal((await f.service.collectUnattached(cutoff(), 1)).collected, 1);
});

test('a private owning service can retire an exact submission after the member leaves', async (t) => {
  const f = await example(t),
    m = await f.service.promote('member', await f.upload(), 'paper');
  await f.db.$executeRawUnsafe('CREATE TABLE owner_submissions (id text PRIMARY KEY)');
  await f.db.$executeRawUnsafe(
    'GRANT INSERT,SELECT,DELETE ON "' + f.schema + '".owner_submissions TO "' + f.runtimeRole + '"',
  );
  const ref = { kind: 'submission', id: 's1' };
  await f.service.commitReference(
    'member',
    m,
    ref,
    (tx) => tx.$executeRaw`INSERT INTO owner_submissions VALUES ('s1')`,
  );
  await f.db.workspaceMembership.deleteMany({ where: { uid: 'member', workspaceId: f.workspaceId } });
  await assert.rejects(f.service.requireReady('member', m.objectId, m.generation), { code: 'not_found' });
  await assert.rejects(f.service.releaseReference('member', m, ref, nothing), { code: 'not_found' });
  const { OriginalReferenceMaintenance } = fixture.req('./dist/src/file/index.js');
  const worker = new OriginalReferenceMaintenance(f.peer),
    scope = { uid: 'member', workspaceId: f.workspaceId };
  const retire = async (tx) => (await tx.$executeRaw`DELETE FROM owner_submissions WHERE id='s1'`) === 1;
  await assert.rejects(worker.retire({ ...scope, workspaceId: null }, m, ref, retire), { code: 'not_found' });
  await assert.rejects(
    worker.retire(scope, m, ref, async () => false),
    { code: 'conflict' },
  );
  assert.equal((await f.service.collectUnattached(cutoff(), 2)).collected, 0);
  const receipt = await worker.retire(scope, m, ref, retire);
  assert.ok(receipt.retiredAt instanceof Date);
  assert.equal((await f.service.collectUnattached(cutoff(), 2)).collected, 1);
  assert.deepEqual(
    await worker.retire(scope, m, ref, async () => {
      throw Error('retirement repeated');
    }),
    receipt,
  );
});

test('lost or changed storage generations cannot authorize consumption or delete a replacement', async (t) => {
  const f = await example(t),
    m = await f.service.promote('member', await f.upload(), 'note');
  const file = f.files.get(m.objectName);
  await assert.rejects(
    f.service.commitReference('member', m, { kind: 'source', id: 'disappeared' }, async () => {
      file.meta.generation = '9007199254740999';
    }),
    { code: 'missing_original' },
  );
  assert.equal((await f.db.$queryRaw`SELECT count(*)::int AS n FROM file_original_references`)[0].n, 0);
  let wrote = false;
  await assert.rejects(
    f.service.commitReference('member', m, { kind: 'source', id: 'r' }, async () => {
      wrote = true;
    }),
    { code: 'missing_original' },
  );
  assert.equal(wrote, false);
  assert.deepEqual(await f.service.collectUnattached(cutoff(), 8), { collected: 0, pending: 1 });
  assert.ok(f.files.has(m.objectName));
  assert.deepEqual(f.deleted, []);
});

test('an access change during GCS upload rolls back admission; maintenance recovers only the reserved bytes', async (t) => {
  const f = await example(t),
    id = await f.upload();
  f.state.afterPut = () =>
    f.db.deletionTombstone.create({ data: { uid: 'owner', resourceType: 'person', resourceId: 'owner' } });
  await assert.rejects(f.service.promote('member', id, 'withdrawn'), { code: 'not_found' });
  assert.equal(f.files.size, 1);
  assert.deepEqual(await f.service.generations('member', 'withdrawn'), []);
  f.state.loseDelete = true;
  await assert.rejects(f.service.collectUnattached(cutoff(), 8), /response lost/);
  await f.db
    .$executeRaw`UPDATE file_original_manifests SET cleanup_after=clock_timestamp()-interval '1 second' WHERE upload_id=${id}`;
  assert.equal((await f.make().collectUnattached(cutoff(), 8)).collected, 1);
  assert.equal(f.files.size, 0);
});

test('an interrupted pending creation remains fenced and is revisited when GCS materializes the object', async (t) => {
  const f = await example(t),
    id = await f.upload();
  await assert.rejects(f.make({ scan: async () => 'clean' }).promote('member', id, 'late'), {
    code: 'inspection_unavailable',
  });
  assert.deepEqual(await f.service.collectUnattached(cutoff(), 2), { collected: 0, pending: 1 });
  await assert.rejects(f.service.promote('member', id, 'late'), { code: 'not_ready' });
  const [row] = await f.db.$queryRaw`SELECT object_name FROM file_original_manifests WHERE upload_id=${id}`;
  f.files.set(row.object_name, {
    bytes: f.bytes,
    meta: {
      name: row.object_name,
      bucket: f.originals.bucket,
      size: String(f.bytes.length),
      contentType: 'text/plain',
      generation: '999',
    },
  });
  await f.db
    .$executeRaw`UPDATE file_original_manifests SET cleanup_after=clock_timestamp()-interval '1 second' WHERE upload_id=${id}`;
  assert.equal((await f.make().collectUnattached(cutoff(), 1)).collected, 1);
  assert.deepEqual(f.deleted, ['999']);
});

test('v17 upgrades a retained v16 upload; broad runtime defaults must not expose originals', async (t) => {
  const env = await roles.stagingDatabase();
  t.after(() => env.close());
  const all = canonicalMigrations(fixture.backend),
    old = all.filter((m) => m.version <= 16);
  await new MigrationRunner(env.store(), old).applyAll();
  await env.db.person.create({ data: { uid: 'preexisting' } });
  await env.db
    .$executeRaw`INSERT INTO file_uploads(id,uid,name,"declaredType","declaredSize","expectedDigest","expiresAt","chunkBytes","maxParserOutputBytes","maxArchiveEntries")
    VALUES('existing','preexisting','note','text/plain',1,${'0'.repeat(64)},clock_timestamp()+interval '1 hour',1,10,1)`;
  const ledger = () =>
    env.db.$queryRaw`SELECT * FROM "_visionary_migrations" WHERE version<=16 ORDER BY sequence`;
  const before = await ledger(),
    runner = new MigrationRunner(env.store(), all.filter(m => m.version <= 17));
  await env.db.$executeRawUnsafe(
    'ALTER DEFAULT PRIVILEGES IN SCHEMA "' +
      env.schema +
      '" GRANT SELECT ON TABLES TO "' +
      env.runtimeRole +
      '"',
  );
  await assert.rejects(runner.applyAll(), /PRIVATE_ORIGINAL_RUNTIME_GRANTS_DENIED/);
  await env.db.$executeRawUnsafe(
    'ALTER DEFAULT PRIVILEGES IN SCHEMA "' +
      env.schema +
      '" REVOKE SELECT ON TABLES FROM "' +
      env.runtimeRole +
      '"',
  );
  assert.equal((await runner.applyAll()).applied, 1);
  assert.equal((await runner.applyAll()).applied, 0);
  assert.deepEqual(await ledger(), before);
  assert.equal((await env.db.$queryRaw`SELECT state FROM file_uploads WHERE id='existing'`)[0].state, 'INTENT');
});

test('project progress follows the original returned by promotion and its recorded scanner', async (t) => {
  const f = await example(t);
  const { PrivateProjectService } = fixture.req('./dist/src/projects/project-service.js');
  const { sha256Hex } = fixture.req('./dist/src/file/file-types.js');
  const projects = new PrivateProjectService(f.db);
  const owner = { uid: 'member', workspaceId: f.workspaceId };
  const project = await projects.createProject(owner, 'Study notes', 'create');
  const metadata = {
    name: 'Notes.txt', declaredType: 'text/plain', declaredSize: f.bytes.length, expectedDigest: sha256Hex(f.bytes),
  };
  for (const [key, scannerId, expectedState] of [
    ['primary', 'ClamAV/1.5.5/28196', 'ready'],
    ['legacy', scanner.identity, 'unavailable'],
  ]) {
    const { uploadId } = await projects.beginUpload(project.projectId, owner, key, metadata);
    const worker = f.worker({ identity: scannerId, scan: async () => 'clean' });
    await worker.appendChunk(uploadId, owner.uid, 0, f.bytes);
    await worker.verify(uploadId, owner.uid);
    await worker.scan(uploadId, owner.uid);
    const before = await projects.uploadProgress(project.projectId, owner, uploadId);
    assert.equal(before.state, 'checking');
    const originals = new ManifestService(new PostgresManifestStore(f.peer), worker, f.originals);
    const objectId = 'retained-notes-' + key;
    const manifest = await originals.promote(owner.uid, uploadId, objectId);
    assert.equal(manifest.state, 'ready');
    assert.equal(manifest.objectId, objectId);
    assert.equal(manifest.uploadId, uploadId);
    assert.equal(manifest.scannerId, scannerId);
    const progress = await projects.uploadProgress(project.projectId, owner, uploadId);
    assert.equal(progress.state, expectedState);
    assert.equal(Object.hasOwn(progress, 'scannerId'), false);
  }
});
