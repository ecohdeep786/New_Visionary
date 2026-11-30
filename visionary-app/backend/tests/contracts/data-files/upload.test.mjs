import test from 'node:test';
import assert from 'node:assert/strict';
import fixture from '../data-01/postgres-fixture.cjs';
import roles from '../data-02/postgres-fixture.cjs';

const { canonicalMigrations } = fixture.req('./dist/src/data/migration-registry.js');
const { MigrationRunner } = fixture.req('./dist/src/data/migration-runner.js');
import {setup, intent, send, clean} from './upload-fixture.mjs';
const {sha256Hex} = fixture.req('./dist/src/file/file-types.js');
const matches = code => error => error.code === code;

test('FILE-01 installs after a populated version 15 and preserves earlier migration receipts and navigation', async t => {
  const env = await roles.stagingDatabase();
  t.after(() => env.close());
  const migrations = canonicalMigrations(fixture.backend).filter(m => m.version <= 16);
  await new MigrationRunner(env.store(), migrations.filter(m => m.version <= 15)).applyAll();
  await env.db.person.create({data: {uid: 'prior-owner'}});
  const space = await env.db.workspace.create({data: {uid:'prior-owner', name:'Prior workspace', slug:'prior-workspace'}});
  await env.db.$executeRaw`INSERT INTO library_navigation (workspace_id,id,kind,title,position,revision,available,approval_ref)
    VALUES (${space.id},'stage_qa','stage','Existing stage',0,1,true,'private-fixture')`;
  const earlier = () => env.db.$queryRaw`SELECT * FROM "_visionary_migrations" WHERE version <= 15 ORDER BY version`;
  const before = await earlier();
  assert.equal(before.length, 15);
  const runner = new MigrationRunner(env.store(), migrations);
  assert.equal((await runner.applyAll()).applied, 1);
  assert.deepEqual(await earlier(), before);
  assert.deepEqual(await env.db.$queryRaw`SELECT title FROM library_navigation WHERE workspace_id=${space.id}`, [{title:'Existing stage'}]);
  assert.equal((await runner.applyAll()).applied, 0);
});

test('FILE-01 stops a member scan and denies further workspace access when the workspace owner enters deletion', async t => {
  const {upload, restart, worker, db, workspaceId} = await setup(t);
  const bytes = Buffer.from('harmless document');
  const scoped = {uid:'member', workspaceId};
  const file = await upload.createIntent(intent(bytes, scoped));
  await send(upload, file, bytes);
  await upload.verify(file.id, 'member');
  let started, finish;
  const inScan = new Promise(resolve => { started = resolve; });
  const pending = new Promise(resolve => { finish = resolve; });
  const scanning = worker({scan: async () => { started(); return pending; }}).scan(file.id, 'member');
  await inScan;
  try {
    await db.deletionTombstone.create({data: {uid:'owner', resourceType:'person', resourceId:'owner'}});
  } finally { finish('clean'); }
  await assert.rejects(scanning, matches('state_conflict'));
  await assert.rejects(restart.createIntent(intent(bytes, scoped)), matches('scope_denied'));
  await assert.rejects(restart.progress(file.id, 'member'), matches('not_found'));
  await assert.rejects(restart.requireReady(file.id, 'member'), matches('not_found'));
  assert.equal((await db.fileUpload.findUniqueOrThrow({where:{id:file.id}})).state, 'SCANNING');
  assert.equal((await restart.createIntent(intent(bytes, {uid:'member'}))).state, 'INTENT');
});

test('FILE-01 resumes from PostgreSQL and recovers a response lost after the GCS write', async t => {
  const { upload, restart, requests, objects, dropResponse, workspaceId } = await setup(t);
  const bytes = Buffer.from('hello!');
  const record = await upload.createIntent(intent(bytes, { workspaceId }));
  await assert.rejects(upload.requireReady(record.id, 'owner'), matches('not_ready'));
  await assert.rejects(upload.appendChunk(record.id, 'peer', 0, bytes.subarray(0, 3)), matches('not_found'));
  await assert.rejects(upload.appendChunk(record.id, 'owner', 3, bytes.subarray(3)), matches('state_conflict'));
  assert.equal(requests.length, 0);
  dropResponse();
  await assert.rejects(upload.appendChunk(record.id, 'owner', 0, bytes.subarray(0, 3)), /response loss/);
  assert.equal(await restart.progress(record.id, 'owner'), 0);
  assert.equal(objects.size, 1);
  await restart.appendChunk(record.id, 'owner', 0, bytes.subarray(0, 3));
  assert.equal(await restart.progress(record.id, 'owner'), 3);
  const sent = requests.length;
  await restart.appendChunk(record.id, 'owner', 0, bytes.subarray(0, 3));
  await assert.rejects(upload.appendChunk(record.id, 'owner', 0, Buffer.from('XXX')), matches('part_mismatch'));
  assert.equal(requests.length, sent);
  await assert.rejects(restart.verify(record.id, 'owner'), matches('size_mismatch'));
  await restart.appendChunk(record.id, 'owner', 3, bytes.subarray(3));
  assert.equal((await upload.verify(record.id, 'owner')).state, 'SCANNING');
  await assert.rejects(restart.requireReady(record.id, 'owner'), matches('not_ready'));
  assert.equal((await restart.scan(record.id, 'owner')).state, 'READY');
  assert.equal((await upload.requireReady(record.id, 'owner')).digest, sha256Hex(bytes));
  await assert.rejects(upload.requireReady(record.id, 'peer'), matches('not_found'));
});

test('FILE-01 concurrent conflicting parts reserve one blob write, offset and manifest entry', async t => {
  const { upload, restart, db, requests } = await setup(t);
  const record = await upload.createIntent(intent(Buffer.from('abcdef')));
  const values = await Promise.allSettled([upload.appendChunk(record.id, 'owner', 0, Buffer.from('abc')),
    restart.appendChunk(record.id, 'owner', 0, Buffer.from('ABC'))]);
  assert.equal(values.filter(r => r.status === 'fulfilled').length, 1);
  assert.ok(matches('part_mismatch')(values.find(r => r.status === 'rejected').reason));
  assert.equal(await restart.progress(record.id, 'owner'), 3);
  assert.equal(await db.fileUploadChunk.count(), 1);
  assert.equal(requests.filter(request => request.method === 'POST').length, 1);
});

test('FILE-01 rejects wrong declared digest and type before the scan and refuses corrupted generations', async t => {
  const { upload, corruptRead } = await setup(t);
  const bytes = Buffer.from('hello');
  for (const [override, reason] of [
    [{ expectedDigest: 'a'.repeat(64) }, 'digest_mismatch'],
    [{ declaredType: 'application/pdf' }, 'type_mismatch'],
  ]) {
    const record = await upload.createIntent(intent(bytes, override));
    await send(upload, record, bytes);
    assert.equal((await upload.verify(record.id, 'owner')).rejectionReason, reason);
    await assert.rejects(upload.requireReady(record.id, 'owner'), matches('not_ready'));
  }
  const record = await upload.createIntent(intent(bytes));
  await send(upload, record, bytes);
  corruptRead();
  await assert.rejects(upload.verify(record.id, 'owner'), /size mismatch/);
  await assert.rejects(upload.requireReady(record.id, 'owner'), matches('not_ready'));
});

test('FILE-01 enforces workspace authority on intent, durable progress and completion', async t => {
  const { db, upload, restart, workspaceId } = await setup(t);
  const bytes = Buffer.from('abc');
  for (const uid of ['peer', 'guest', 'no-account']) {
    await assert.rejects(upload.createIntent(intent(bytes, { uid, workspaceId })), matches('scope_denied'));
  }
  const scoped = await upload.createIntent(intent(bytes, { uid: 'member', workspaceId }));
  await send(upload, scoped, bytes);
  await db.workspaceMembership.delete({ where: { uid_workspaceId: { uid: 'member', workspaceId } } });
  await assert.rejects(restart.progress(scoped.id, 'member'), matches('not_found'));
  await assert.rejects(restart.verify(scoped.id, 'member'), matches('not_found'));
});

test('FILE-01 a stale scan cannot publish after cancellation and a temporary scan failure can be retried', async t => {
  const { upload, worker, restart } = await setup(t);
  const bytes = Buffer.from('harmless document');
  const record = await upload.createIntent(intent(bytes));
  await send(upload, record, bytes);
  await upload.verify(record.id, 'owner');
  const temporary = worker({ scan: async () => { throw Error('scanner offline'); } });
  await assert.rejects(temporary.scan(record.id, 'owner'), /scanner offline/);
  let started, finish;
  const ready = new Promise(resolve => { started = resolve; });
  const blocked = new Promise(resolve => { finish = resolve; });
  const delayed = worker({ scan: async () => { started(); return blocked; } });
  const scanning = delayed.scan(record.id, 'owner');
  await ready;
  try {
    assert.equal((await restart.cancel(record.id, 'owner')).state, 'CANCELLED');
  } finally {
    finish('clean');
  }
  await assert.rejects(scanning, matches('state_conflict'));
  await assert.rejects(restart.requireReady(record.id, 'owner'), matches('not_ready'));
});

test('FILE-01 rejects infected uploads and bounds streamed parser bytes and archive entries before READY', async t => {
  const { upload, worker } = await setup(t, { maxArchiveEntries: 1, maxParserOutputBytes: 4 });
  const text = Buffer.from('suspicious');
  const bad = await upload.createIntent(intent(text));
  await send(upload, bad, text);
  await upload.verify(bad.id, 'owner');
  assert.equal((await worker({ scan: async () => 'infected' }).scan(bad.id, 'owner')).rejectionReason, 'scan_infected');
  const archive = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from('fixture')]);
  for (const [parts, expected] of [
    [[Buffer.from('x'), Buffer.from('y')], 'archive_entry_bound'],
    [[Buffer.from('oversize')], 'parser_output_bound'],
  ]) {
    const record = await upload.createIntent(intent(archive, { declaredType: 'application/zip' }));
    await send(upload, record, archive);
    await upload.verify(record.id, 'owner');
    await assert.rejects(upload.scan(record.id, 'owner'), matches('inspection_unavailable'));
    const bounded = worker({ ...clean, expand: async function* () {
      for (const part of parts) yield (async function* () { yield part; })();
    } });
    assert.equal((await bounded.scan(record.id, 'owner')).rejectionReason, expected);
  }
});
