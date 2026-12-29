import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import fixture from '../data-02/postgres-fixture.cjs';

const { stagingDatabase, req, backend } = fixture;
let f, service, db, actor, recipient, storageRoot, folderId, fileId, withBatchLookup;
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const command = fields => ({ version: 1, commandId: randomUUID(), ...fields });

before(async () => {
  storageRoot = await mkdtemp(join(tmpdir(), 'visionary-workspace-files-test-'));
  f = await stagingDatabase();
  const { MigrationRunner } = req('./dist/src/data/migration-runner.js');
  const { canonicalMigrations } = req('./dist/src/data/migration-registry.js');
  const runner = new MigrationRunner(f.store(), canonicalMigrations(backend));
  await runner.applyAll();
  await f.grantRuntime();
  assert.match(f.schema, /^data02_[a-f0-9]{32}$/);
  assert.match(f.runtimeRole, /^data02r_[a-f0-9]{32}$/);
  await f.admin.$executeRawUnsafe(`REVOKE ALL ON "${f.schema}".classroom_teacher_approvals FROM "${f.runtimeRole}"`);
  await f.admin.$executeRawUnsafe(`GRANT SELECT(uid,workspace_id,approved_at,expires_at,revoked_at)
    ON "${f.schema}".classroom_teacher_approvals TO "${f.runtimeRole}"`);
  await f.db.person.create({ data: { uid: 'owner' } });
  await f.db.person.create({ data: { uid: 'friend' } });
  const ws = await f.db.workspace.create({ data: { uid: 'owner', name: 'Personal', slug: 'wf-personal', isPersonal: true } });
  const friendWs = await f.db.workspace.create({ data: { uid: 'friend', name: 'Friend', slug: 'wf-friend', isPersonal: true } });
  db = f.db;
  actor = { uid: 'owner', workspaceId: ws.id };
  await db.$executeRaw`INSERT INTO classroom_teacher_approvals(uid,workspace_id,reviewer_uid,evidence_ref,approved_at,expires_at)
    VALUES (${actor.uid},${actor.workspaceId},'reviewer','proof_workspace_test_01',now(),now()+interval '1 day')`;
  recipient = { uid: 'friend', workspaceId: friendWs.id };
  Object.assign(process.env, {
    NODE_ENV: 'test', FIREBASE_PROJECT_ID: 'demo-visionary-kan42', FIREBASE_PROJECT_KIND: 'emulator',
    FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099', FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080', FIRESTORE_DATABASE_ID: '(default)',
    DATA_OVERVIEW_ENABLED: 'true', DATA_OVERVIEW_TEST_ENABLED: 'true', DATA_WORKSPACE_DATABASE_MODE: 'synthetic', DATA_WORKSPACE_ENVIRONMENT_ID: 'workspace-files-test',
    DATA_WORKSPACE_RUNTIME_URL: f.config.runtimeUrl + '&pool_timeout=5&connect_timeout=5',
    DATA_WORKSPACE_RUNTIME_ROLE: f.runtimeRole, DATA_WORKSPACE_SCHEMA: f.schema,
    DATA_WORKSPACE_FILES_ENABLED: 'true', DATA_WORKSPACE_FILES_STORAGE_MODE: 'local', DATA_WORKSPACE_FILES_STORAGE_ROOT: storageRoot,
  });
  const { ConfigService } = req('@nestjs/config');
  const config = new ConfigService();
  const { WorkspaceRuntimeConnection } = req('./dist/src/overview/workspace-runtime-connection.js');
  const { WorkspaceFileStorage } = req('./dist/src/workspace-files/workspace-files.storage.js');
  const { WorkspaceFilesService } = req('./dist/src/workspace-files/workspace-files.service.js');
  const admin = { getAuth: () => ({
    getUserByEmail: async email => {
      if (email === 'friend@example.test') return { uid: 'friend', email, emailVerified: true };
      if (email === 'inbox-guest@example.test') return { uid: 'inbox-guest', email, emailVerified: true };
      throw new Error('not found');
    },
    getUser: async uid => {
      if (uid === 'friend') return { uid, email: 'friend@example.test', emailVerified: true };
      if (uid === 'owner') return { uid, email: 'owner@example.test', emailVerified: true };
      if (uid === 'pager') return { uid, email: 'pager@example.test', emailVerified: true };
      if (uid === 'inbox-guest') return { uid, email: 'inbox-guest@example.test', emailVerified: true };
      throw new Error('not found');
    },
  }) };
  const connection = new WorkspaceRuntimeConnection(config);
  const storage = new WorkspaceFileStorage(config);
  service = new WorkspaceFilesService(connection, storage, admin, config);
  withBatchLookup = getUsers => new WorkspaceFilesService(connection, storage,
    { getAuth: () => ({ ...admin.getAuth(), getUsers }) }, config);
});

after(async () => {
  if (f) await f.close();
  if (storageRoot) await rm(storageRoot, { recursive: true, force: true }).catch(() => undefined);
});

async function upload(name, bytes, options = {}) {
  const info = { txt: 'text/plain', md: 'text/markdown', pdf: 'application/pdf' }[name.split('.').pop()] || 'application/octet-stream';
  const expectedDigest = digest(bytes);
  const began = await service.beginUpload(actor, command({ name, declaredType: info, declaredSize: bytes.length, expectedDigest,
    parentId: options.parentId ?? null, targetItemId: options.targetItemId ?? null }));
  let progress = began;
  while (progress.bytesReceived < bytes.length) {
    const offset = progress.bytesReceived;
    const end = Math.min(offset + progress.chunkBytes, bytes.length);
    progress = await service.appendUpload(actor, began.uploadId, offset, bytes.subarray(offset, end));
  }
  return service.completeUpload(actor, began.uploadId, command({}));
}

test('Files foundation creates, reopens and rejects stale command reuse', async () => {
  assert.equal(service.enabled(), true);
  const initial = await service.list(actor, { view: 'my' });
  assert.deepEqual(initial.items, []);
  assert.equal(initial.usage.usedBytes, 0);
  const create = command({ name: 'Physics Notes', parentId: null });
  const folder = await service.createFolder(actor, create);
  folderId = folder.item.id;
  assert.equal(folder.item.kind, 'folder');
  assert.equal(folder.item.name, 'Physics Notes');
  const replay = await service.createFolder(actor, create);
  assert.equal(replay.item.id, folderId);
  await assert.rejects(() => service.createFolder(actor, { ...create, name: 'Changed' }), error => error.getStatus() === 409);
  const listed = await service.list(actor, { view: 'my' });
  assert.equal(listed.items.length, 1);
  assert.equal(listed.items[0].id, folderId);
  const [{ count }] = await db.$queryRaw`SELECT count(*)::int AS count FROM workspace_items WHERE workspace_id = ${actor.workspaceId}`;
  assert.equal(count, 1);
});

test('files upload with bounded chunks, verify bytes, persist preview content and version history', async () => {
  const original = Buffer.from('Electric field lines start on positive charges.\n');
  const first = await upload('fields.txt', original, { parentId: folderId });
  fileId = first.item.id;
  assert.equal(first.item.sizeBytes, original.length);
  assert.equal(first.item.previewKind, 'text');
  const content = await service.content(actor, fileId);
  assert.deepEqual(content.bytes, original);
  const second = Buffer.from('Electric field lines start on positive charges and end on negative charges.\n');
  const versioned = await upload('fields.txt', second, { targetItemId: fileId });
  assert.equal(versioned.item.revision, 2);
  assert.equal(versioned.versions.length, 2);
  assert.deepEqual((await service.content(actor, fileId, '1')).bytes, original);
  assert.deepEqual((await service.content(actor, fileId)).bytes, second);
  const restored = await service.restoreVersion(actor, fileId, '1', command({ expectedHead: 2 }));
  assert.equal(restored.item.revision, 3);
  assert.deepEqual((await service.content(actor, fileId)).bytes, original);
  const list = await service.list(actor, { view: 'my', parentId: folderId });
  assert.equal(list.items.length, 1);
  assert.equal(list.items[0].name, 'fields.txt');
  assert.equal(list.items[0].previewKind, 'text');
});

test('rejects unsupported file types and forged byte signatures', async () => {
  await assert.rejects(() => service.beginUpload(actor, command({ name: 'run.exe', declaredType: 'text/plain', declaredSize: 4,
    expectedDigest: digest(Buffer.from('test')), parentId: null, targetItemId: null })), error => error.getStatus() === 400);
  const badPdf = Buffer.from('not a pdf');
  const began = await service.beginUpload(actor, command({ name: 'fake.pdf', declaredType: 'application/pdf', declaredSize: badPdf.length,
    expectedDigest: digest(badPdf), parentId: null, targetItemId: null }));
  await service.appendUpload(actor, began.uploadId, 0, badPdf);
  await assert.rejects(() => service.completeUpload(actor, began.uploadId, command({})), error => error.getStatus() === 400);
});

test('moves a file, stars per user, verifies folder cycle and trash/restore/delete lifecycle', async () => {
  const moved = await service.moveItem(actor, fileId, command({ parentId: folderId }));
  assert.equal(moved.item.parentId, folderId);
  const starred = await service.starItem(actor, fileId, command({ starred: true }));
  assert.equal(starred.item.starred, true);
  const starredList = await service.list(actor, { view: 'starred' });
  assert.equal(starredList.items.some(item => item.id === fileId), true);
  const child = await service.createFolder(actor, command({ name: 'Subfolder', parentId: folderId }));
  await assert.rejects(() => service.moveItem(actor, folderId, command({ parentId: child.item.id })),
    error => error.getStatus() === 409 && error.getResponse().code === 'folder_cycle');
  await service.trashItem(actor, fileId, command({}));
  assert.equal((await service.detail(actor, fileId)).item.trashedAt !== null, true);
  assert.equal((await service.list(actor, { view: 'my', parentId: folderId })).items.some(item => item.id === fileId), false);
  assert.equal((await service.list(actor, { view: 'trash' })).items.some(item => item.id === fileId), true);
  await service.restoreItem(actor, fileId, command({}));
  assert.equal((await service.detail(actor, fileId)).item.trashedAt, null);
  await service.trashItem(actor, fileId, command({}));
  assert.deepEqual(await service.deleteItem(actor, fileId, command({})), { id: fileId, deleted: true });
  await assert.rejects(() => service.detail(actor, fileId), error => error.getStatus() === 404);
  await assert.rejects(() => service.content(actor, fileId), error => error.getStatus() === 404);
  fileId = null;
});

test('sharing grants a scoped viewer access and revocation closes detail, list and content', async () => {
  const bytes = Buffer.from('Shared review notes');
  const created = await upload('shared.md', bytes, { parentId: null });
  const id = created.item.id;
  const shared = await service.addShare(actor, id, command({ email: 'friend@example.test', capability: 'viewer' }));
  assert.equal(shared.shares.length, 1);
  const list = await service.list(recipient, { view: 'shared' });
  assert.equal(list.items.some(item => item.id === id && item.capability === 'viewer'), true);
  assert.deepEqual((await service.content(recipient, id)).bytes, bytes);
  await assert.rejects(() => service.renameItem(recipient, id, command({ name: 'Hijacked' })), error => error.getStatus() === 404);
  assert.equal((await service.detail(recipient, id)).item.capability, 'viewer');
  const shareId = shared.shares[0].id;
  await service.revokeShare(actor, id, shareId, command({}));
  await assert.rejects(() => service.detail(recipient, id), error => error.getStatus() === 404);
  assert.equal((await service.list(recipient, { view: 'shared' })).items.some(item => item.id === id), false);
  await assert.rejects(() => service.content(recipient, id), error => error.getStatus() === 404);
  await assert.rejects(() => service.addShare(actor, id, command({ email: 'missing@example.test', capability: 'viewer' })),
    error => error.getStatus() === 404);
});

test('verifies image and PDF signatures and reports their preview kinds', async () => {
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('preview-bytes')]);
  const image = await upload('pixel.png', png, { parentId: null });
  assert.equal(image.item.previewKind, 'image');
  assert.equal(image.item.mimeType, 'image/png');
  assert.deepEqual((await service.content(actor, image.item.id)).bytes, png);
  const pdf = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n');
  const document = await upload('guide.pdf', pdf, { parentId: null });
  assert.equal(document.item.previewKind, 'pdf');
  assert.equal(document.item.mimeType, 'application/pdf');
  assert.deepEqual((await service.content(actor, document.item.id)).bytes, pdf);
  const forged = Buffer.from('not a png');
  const began = await service.beginUpload(actor, command({ name: 'fake.png', declaredType: 'application/octet-stream',
    declaredSize: forged.length, expectedDigest: digest(forged), parentId: null, targetItemId: null }));
  await service.appendUpload(actor, began.uploadId, 0, forged);
  await assert.rejects(() => service.completeUpload(actor, began.uploadId, command({})), error => error.getStatus() === 400);
});

test('duplicates files and folders, including a shared folder copied into a viewer workspace', async () => {
  const original = await upload('original.txt', Buffer.from('Copy this content.\n'), { parentId: null });
  const duplicateCommand = command({ parentId: null });
  const copied = await service.duplicateItem(actor, original.item.id, duplicateCommand);
  assert.notEqual(copied.item.id, original.item.id);
  assert.equal(copied.item.name, 'Copy of original.txt');
  assert.equal(copied.item.revision, 1);
  assert.deepEqual((await service.content(actor, copied.item.id)).bytes, Buffer.from('Copy this content.\n'));
  const replay = await service.duplicateItem(actor, original.item.id, duplicateCommand);
  assert.equal(replay.item.id, copied.item.id);

  const pack = await service.createFolder(actor, command({ name: 'Shared pack', parentId: null }));
  const inside = await upload('inside.txt', Buffer.from('Inside shared folder.\n'), { parentId: pack.item.id });
  await service.addShare(actor, pack.item.id, command({ email: 'friend@example.test', capability: 'viewer' }));
  const friendCopy = await service.duplicateItem(recipient, pack.item.id, command({ parentId: null }));
  assert.equal(friendCopy.item.kind, 'folder');
  assert.equal(friendCopy.item.name, 'Copy of Shared pack');
  const copiedChildren = await service.list(recipient, { view: 'my', parentId: friendCopy.item.id });
  assert.equal(copiedChildren.items.length, 1);
  assert.equal(copiedChildren.items[0].name, 'inside.txt');
  assert.deepEqual((await service.content(recipient, copiedChildren.items[0].id)).bytes, Buffer.from('Inside shared folder.\n'));
  const shared = await service.shares(actor, pack.item.id);
  await service.revokeShare(actor, pack.item.id, shared.shares[0].id, command({}));
  assert.equal(inside.item.kind, 'file');
});

test('link sharing grants signed-in access, expires, revokes and closes list, detail and content', async () => {
  const file = await upload('linked.txt', Buffer.from('Linked study guide.\n'), { parentId: null });
  const linkCommand = command({ capability: 'viewer', expiresInHours: 24 });
  const created = await service.createLink(actor, file.item.id, linkCommand);
  assert.equal(created.link.active, true);
  assert.ok(created.link.expiresAt);
  assert.match(created.url, /^\/dashboard\/files\?link=[A-Za-z0-9_-]{43}$/);
  const token = new URL(created.url, 'http://localhost').searchParams.get('link');
  const replayLink = await service.createLink(actor, file.item.id, linkCommand);
  assert.equal(replayLink.url, created.url);
  assert.equal(replayLink.link.id, created.link.id);
  const redeemCommand = command({ token });
  const redeemed = await service.redeemLink(recipient, redeemCommand);
  await service.renameItem(actor, file.item.id, command({ name: 'linked-updated.txt' }));
  assert.equal((await service.redeemLink(recipient, redeemCommand)).item.name, 'linked-updated.txt');
  assert.equal(redeemed.item.id, file.item.id);
  assert.equal(redeemed.item.capability, 'viewer');
  assert.equal((await service.list(recipient, { view: 'shared', q: 'linked' })).items.some(item => item.id === file.item.id), true);
  assert.deepEqual((await service.content(recipient, file.item.id)).bytes, Buffer.from('Linked study guide.\n'));
  await assert.rejects(() => service.renameItem(recipient, file.item.id, command({ name: 'Nope' })), error => error.getStatus() === 404);
  const shares = await service.shares(actor, file.item.id);
  assert.equal(shares.shares.some(share => share.recipientUid === 'friend' && share.viaLink), true);
  assert.equal((await service.links(actor, file.item.id)).links.length, 1);

  await service.revokeLink(actor, file.item.id, created.link.id, command({}));
  await assert.rejects(service.redeemLink(recipient, redeemCommand), error => error.getStatus() === 404);
  await assert.rejects(() => service.detail(recipient, file.item.id), error => error.getStatus() === 404);
  await assert.rejects(() => service.content(recipient, file.item.id), error => error.getStatus() === 404);
  assert.equal((await service.list(recipient, { view: 'shared', q: 'linked' })).items.length, 0);
  await assert.rejects(() => service.redeemLink(recipient, command({ token })), error => error.getStatus() === 404);

  const expired = await service.createLink(actor, file.item.id, command({ capability: 'editor', expiresInHours: 1 }));
  const expiredToken = new URL(expired.url, 'http://localhost').searchParams.get('link');
  const expiringCommand = command({ token: expiredToken });
  await service.redeemLink(recipient, expiringCommand);
  await db.$executeRaw`UPDATE workspace_item_links SET expires_at = clock_timestamp() - interval '1 minute' WHERE id = ${expired.link.id}::uuid`;
  await assert.rejects(service.redeemLink(recipient, expiringCommand), error => error.getStatus() === 404);
  const expiredState = await service.links(actor, file.item.id);
  assert.equal(expiredState.links.find(link => link.id === expired.link.id).expired, true);
  await assert.rejects(() => service.redeemLink(recipient, command({ token: expiredToken })),
    error => error.getStatus() === 404 && error.getResponse().code === 'link_unavailable');
  await assert.rejects(() => service.redeemLink(recipient, command({ token: 'x'.repeat(43) })),
    error => error.getStatus() === 404 && error.getResponse().code === 'link_unavailable');

  const regrant = await upload('regrant.txt', Buffer.from('Explicit then link grant.\n'), { parentId: null });
  const explicit = await service.addShare(actor, regrant.item.id, command({ email: 'friend@example.test', capability: 'viewer' }));
  await service.revokeShare(actor, regrant.item.id, explicit.shares[0].id, command({}));
  const regrantLink = await service.createLink(actor, regrant.item.id, command({ capability: 'viewer', expiresInHours: null }));
  const regrantToken = new URL(regrantLink.url, 'http://localhost').searchParams.get('link');
  await service.redeemLink(recipient, command({ token: regrantToken }));
  assert.equal((await service.list(recipient, { view: 'shared' })).items.some(item => item.id === regrant.item.id), true);
  assert.deepEqual((await service.content(recipient, regrant.item.id)).bytes, Buffer.from('Explicit then link grant.\n'));

  const folder = await service.createFolder(actor, command({ name: 'Linked folder', parentId: null }));
  const child = await upload('child.txt', Buffer.from('Linked folder child.\n'), { parentId: folder.item.id });
  const folderLink = await service.createLink(actor, folder.item.id, command({ capability: 'viewer', expiresInHours: null }));
  const folderToken = new URL(folderLink.url, 'http://localhost').searchParams.get('link');
  const folderRedeemed = await service.redeemLink(recipient, command({ token: folderToken }));
  assert.equal(folderRedeemed.item.id, folder.item.id);
  const sharedFolder = await service.list(recipient, { view: 'shared', parentId: folder.item.id });
  assert.equal(sharedFolder.items.some(item => item.id === child.item.id), true);
  assert.equal(sharedFolder.items.find(item => item.id === child.item.id).shared, true);
  assert.deepEqual((await service.content(recipient, child.item.id)).bytes, Buffer.from('Linked folder child.\n'));
  await service.revokeLink(actor, folder.item.id, folderLink.link.id, command({}));
  await assert.rejects(() => service.content(recipient, child.item.id), error => error.getStatus() === 404);
});

test('list pagination, deterministic cursors and date and owner filters work on bounded pages', async () => {
  await db.person.create({ data: { uid: 'pager' } });
  const pagerWorkspace = await db.workspace.create({ data: { uid: 'pager', name: 'Pager', slug: 'wf-pager', isPersonal: true } });
  await db.$executeRaw`
    INSERT INTO workspace_items(id, owner_uid, workspace_id, parent_id, kind, name, size_bytes, current_revision, created_by, updated_by)
    SELECT gen_random_uuid(), 'pager', ${pagerWorkspace.id}, NULL, 'folder', 'Folder ' || lpad(i::text, 2, '0'), 0, 1, 'pager', 'pager'
    FROM generate_series(1, 65) AS i`;
  const pager = { uid: 'pager', workspaceId: pagerWorkspace.id };
  const first = await service.list(pager, { view: 'my', sort: 'name' });
  assert.equal(first.items.length, 60);
  assert.equal(first.items[0].name, 'Folder 01');
  assert.ok(first.nextCursor);
  const second = await service.list(pager, { view: 'my', sort: 'name', after: first.nextCursor });
  assert.equal(second.items.length, 5);
  assert.equal(second.items[0].name, 'Folder 61');
  assert.equal(second.nextCursor, null);
  assert.equal(new Set([...first.items, ...second.items].map(item => item.id)).size, 65);
  const today = await service.list(pager, { view: 'my', date: 'today', owner: 'me' });
  assert.equal(today.items.length, 60);
  assert.ok(today.nextCursor);
  assert.equal((await service.list(pager, { view: 'my', owner: 'others' })).items.length, 0);
  const searched = await service.list(pager, { view: 'my', q: 'Folder 6', sort: 'name' });
  assert.equal(searched.items.length, 6);
  assert.equal(searched.nextCursor, null);
  await assert.rejects(() => service.list(pager, { view: 'my', date: 'forever' }), error => error.getStatus() === 400);
  await assert.rejects(() => service.list(pager, { view: 'my', owner: 'nobody' }), error => error.getStatus() === 400);
});

async function datedFolders(instants) {
  const uid = 'dates-' + randomUUID();
  await db.person.create({ data: { uid } });
  const workspace = await db.workspace.create({ data: { uid, name: 'Local date tests', slug: uid, isPersonal: true } });
  const rows = instants.map((stamp, n) => ({ name: String(n).padStart(3, '0'), stamp }));
  await db.$executeRaw`
    INSERT INTO workspace_items(id, owner_uid, workspace_id, kind, name, created_by, updated_by, updated_at)
    SELECT gen_random_uuid(), ${uid}, ${workspace.id}, 'folder', stamp.name, ${uid}, ${uid}, stamp.stamp::timestamptz
    FROM jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) stamp(name text, stamp text)`;
  return async options => {
    const result = await service.list({ uid, workspaceId: workspace.id }, { view: 'my', sort: 'name', ...options });
    assert.equal(result.timeZone, options.timeZone);
    return { ...result, selected: result.items.map(row => Number(row.name)) };
  };
}

test('local date ranges respect UTC, half-hour and quarter-hour IANA aliases with microsecond inclusive and exclusive boundaries', async () => {
  const list = await datedFolders([
    '2024-02-28T18:14:59.999999Z', '2024-02-28T18:15:00Z', '2024-02-28T18:29:59.999999Z', '2024-02-28T18:30:00Z',
    '2024-02-28T23:59:59.999999Z', '2024-02-29T00:00:00Z', '2024-02-29T18:14:59.999999Z', '2024-02-29T18:15:00Z',
    '2024-02-29T18:29:59.999999Z', '2024-02-29T18:30:00Z', '2024-02-29T23:59:59.999999Z', '2024-03-01T00:00:00Z',
  ]);
  const day = { date: 'custom', from: '2024-02-29', to: '2024-02-29' };
  for (const timeZone of ['Asia/Kathmandu', 'Asia/Katmandu'])
    assert.deepEqual((await list({ ...day, timeZone })).selected, [1, 2, 3, 4, 5, 6]);
  for (const timeZone of ['Asia/Kolkata', 'Asia/Calcutta'])
    assert.deepEqual((await list({ ...day, timeZone })).selected, [3, 4, 5, 6, 7, 8]);
  for (const timeZone of ['UTC', 'Etc/UTC'])
    assert.deepEqual((await list({ ...day, timeZone })).selected, [5, 6, 7, 8, 9, 10]);
  const timeZone = 'Asia/Kolkata';
  assert.deepEqual((await list({ timeZone, from: day.from })).selected, [3, 4, 5, 6, 7, 8, 9, 10, 11]);
  assert.deepEqual((await list({ timeZone, to: day.to })).selected, [0, 1, 2, 3, 4, 5, 6, 7, 8]);
  assert.equal((await list({ timeZone, from: '0001-01-01', to: '9999-12-31' })).items.length, 12);
  assert.equal((await list({ timeZone })).items.length, 12);
});

test('local date ranges cover New York spring and fall DST, repeated Cuban midnight and a skipped calendar date', async () => {
  const list = await datedFolders([
    '2024-03-10T04:59:59.999999Z', '2024-03-10T05:00:00Z', '2024-03-10T06:59:59.999999Z',
    '2024-03-10T07:00:00Z', '2024-03-11T03:59:59.999999Z', '2024-03-11T04:00:00Z',
    '2024-11-03T03:59:59.999999Z', '2024-11-03T04:00:00Z', '2024-11-03T04:30:00Z', '2024-11-03T05:30:00Z',
    '2024-11-03T06:30:00Z', '2024-11-04T04:59:59.999999Z', '2024-11-04T05:00:00Z',
    '2011-12-30T09:59:59.999999Z', '2011-12-30T10:00:00Z',
  ]);
  const day = async (timeZone, date) => (await list({ timeZone, date: 'custom', from: date, to: date })).selected;
  assert.deepEqual(await day('America/New_York', '2024-03-10'), [1, 2, 3, 4]);
  assert.deepEqual(await day('America/New_York', '2024-11-03'), [7, 8, 9, 10, 11]);
  assert.deepEqual(await day('America/Havana', '2024-11-03'), [7, 8, 9, 10, 11]);
  assert.deepEqual(await day('Pacific/Apia', '2011-12-29'), [13]);
  assert.deepEqual(await day('Pacific/Apia', '2011-12-30'), []);
  assert.deepEqual(await day('Pacific/Apia', '2011-12-31'), [14]);
});

test('local date filters reject unsupported zones, duplicate or structured controls, date rollover and reversed ranges', async () => {
  const invalid = error => error.getStatus() === 400;
  for (const timeZone of ['', null, true, 0, ['UTC'], ['UTC', 'America/New_York'], {}, 'UTC ', 'UTC+12', '+05:30',
    'PST', '../../UTC', 'Asia/Unknown', 'America/New_York\u0000', 'UTC\' OR true --', 'A/'.repeat(55) + 'Z']) {
    await assert.rejects(service.list(actor, { view: 'my', date: 'today', timeZone }), invalid);
  }
  for (const query of [
    { date: 'tomorrow' }, { from: '0000-02-01' }, { to: '2023-02-29' }, { to: '2024-04-31' }, { from: '2026-13-01' },
    { from: '2026-01-00' }, { from: '2026-01-01T00:00:00Z' }, { to: ['2024-01-01'] }, { date: ['today'] },
    { from: '2024-02-29', to: '2024-02-28' }, { timeZone: 'Unknown/Invalid' }, { timezone: 'UTC' },
  ]) await assert.rejects(service.list(actor, { timeZone: 'UTC', ...query }), invalid);
  await assert.rejects(service.list(actor, { from: '0000-12-31' }), invalid);
});

test('local date presets use complete calendar days and years with exclusive upper boundaries', async () => {
  const [{ now }] = await db.$queryRaw`SELECT statement_timestamp() AS now`;
  const DAY = 86_400_000;
  // Use a fixed modern offset independent of the filter SQL. Keep the
  // fixture away from midnight even if this test starts just before it.
  const options = [['Asia/Kathmandu', 345], ['Asia/Kolkata', 330]];
  const [timeZone, minutes] = options.find(([, offset]) => {
    const sinceMidnight = (now.getTime() + offset * 60_000) % DAY;
    return sinceMidnight > 120_000 && sinceMidnight < DAY - 120_000;
  });
  const offset = minutes * 60_000;
  const today = Math.floor((now.getTime() + offset) / DAY) * DAY - offset;
  const year = new Date(today + offset).getUTCFullYear();
  const first = Date.UTC(year, 0, 1) - offset;
  const next = Date.UTC(year + 1, 0, 1) - offset;
  const boundaries = [first, next, ...[89, 29, 6, 1, 0, -1].map(days => today - days * DAY)];
  const instants = boundaries.flatMap(value => [value - 1, value]);
  const list = await datedFolders(instants.map(ms => new Date(ms).toISOString()));
  for (const [date, start, until] of [
    ['today', today, today + DAY], ['yesterday', today - DAY, today],
    ['7days', today - 6 * DAY, today + DAY], ['30days', today - 29 * DAY, today + DAY],
    ['90days', today - 89 * DAY, today + DAY], ['year', first, next],
  ]) {
    const expected = instants.flatMap((ms, index) => ms >= start && ms < until ? [index] : []);
    assert.deepEqual((await list({ date, timeZone })).selected, expected, date);
  }
  const legacy = await datedFolders([30.1, 29.9, 7.1, 6.9, 0.1].map(days => new Date(now.getTime() - days * DAY).toISOString()));
  assert.deepEqual((await legacy({ date: '7days' })).selected, [3, 4]);
  assert.deepEqual((await legacy({ date: '30days' })).selected, [1, 2, 3, 4]);
  assert.deepEqual((await legacy({ date: '90days' })).selected, [0, 1, 2, 3, 4]);
});

test('local date filtering runs before pagination and each page stays in the requested zone', async () => {
  const list = await datedFolders([
    ...Array(65).fill('2024-02-28T18:29:59.999999Z'),
    ...Array(61).fill('2024-02-28T18:30:00Z'),
    ...Array(12).fill('2024-02-29T18:30:00Z'),
  ]);
  const bounds = { timeZone: 'Asia/Kolkata', date: 'custom', from: '2024-02-29', to: '2024-02-29' };
  const first = await list(bounds);
  assert.deepEqual(first.selected, Array.from({ length: 60 }, (_, n) => n + 65));
  assert.ok(first.nextCursor);
  const last = await list({ ...bounds, after: first.nextCursor });
  assert.deepEqual(last.selected, [125]);
  assert.equal(last.nextCursor, null);
});

test('folder colour, shortcuts, file comments, category filters and custom date ranges work end to end', async () => {
  const colourFolder = await service.createFolder(actor, command({ name: 'Colour folder', parentId: null }));
  const coloured = await service.setColor(actor, colourFolder.item.id, command({ color: 'teal' }));
  assert.equal(coloured.item.color, 'teal');
  assert.equal((await service.setColor(actor, colourFolder.item.id, command({ color: null }))).item.color, null);
  await assert.rejects(() => service.setColor(actor, colourFolder.item.id, command({ color: 'plaid' })), error => error.getStatus() === 400);

  const shortcut = await service.createShortcut(actor, folderId, command({ parentId: colourFolder.item.id }));
  assert.equal(shortcut.item.kind, 'shortcut');
  assert.equal(shortcut.item.shortcutTargetId, folderId);
  const repeated = await service.createShortcut(actor, folderId, command({ parentId: colourFolder.item.id }));
  assert.equal(repeated.item.id, shortcut.item.id);
  const shortcutList = await service.list(actor, { view: 'my', parentId: colourFolder.item.id, type: 'shortcut' });
  assert.equal(shortcutList.items.some(item => item.id === shortcut.item.id), true);
  const foldersOnly = await service.list(actor, { view: 'my', type: 'folder' });
  assert.ok(foldersOnly.items.length > 0 && foldersOnly.items.every(item => item.kind === 'folder'));
  const temporary = await service.createFolder(actor, command({ name: 'Temporary target', parentId: null }));
  const temporaryShortcut = await service.createShortcut(actor, temporary.item.id, command({ parentId: null }));
  await service.trashItem(actor, temporary.item.id, command({}));
  assert.equal((await service.list(actor, { view: 'my' })).items.some(item => item.id === temporaryShortcut.item.id), false);
  assert.equal((await service.list(actor, { view: 'home', type: 'shortcut' })).items.some(item => item.id === shortcut.item.id), true);

  const today = new Date().toISOString().slice(0, 10);
  assert.ok((await service.list(actor, { view: 'my', timeZone: 'UTC', date: 'custom', from: today, to: today })).items.length > 0);
  assert.equal((await service.list(actor, { view: 'my', date: 'custom', from: '2999-01-01', to: '2999-01-02' })).items.length, 0);
  await assert.rejects(() => service.list(actor, { view: 'my', date: 'custom', from: '2999-01-02', to: '2999-01-01' }), error => error.getStatus() === 400);
  await assert.rejects(() => service.list(actor, { view: 'my', type: 'spaceship' }), error => error.getStatus() === 400);

  const commented = await upload('commented.txt', Buffer.from('Commented file.\n'), { parentId: null });
  await service.addShare(actor, commented.item.id, command({ email: 'friend@example.test', capability: 'viewer' }));
  const first = await service.addComment(actor, commented.item.id, command({ body: 'First note' }));
  assert.equal(first.comment.body, 'First note');
  const view = await service.comments(recipient, commented.item.id);
  assert.equal(view.comments.some(comment => comment.id === first.comment.id), true);
  assert.equal(view.canComment, false);
  await assert.rejects(service.addComment(recipient, commented.item.id, command({ body: 'Viewer reply' })), e => e.getStatus() === 404);
  await service.addShare(actor, commented.item.id, command({ email: 'friend@example.test', capability: 'commenter' }));
  assert.equal((await service.comments(recipient, commented.item.id)).canComment, true);
  const reply = await service.addComment(recipient, commented.item.id, command({ body: 'Reviewer reply' }));
  assert.equal(reply.comment.authorUid, 'friend');
  await assert.rejects(() => service.addComment(recipient, commented.item.id, command({ body: '   ' })), error => error.getStatus() === 400);
});

function draft(name, bytes) {
  return command({ name, declaredType: 'text/plain', declaredSize: bytes.length, expectedDigest: digest(bytes), parentId: null, targetItemId: null });
}

test('a saved receipt cannot be replayed from another workspace after membership ends', async () => {
  const membership = await db.workspaceMembership.create({ data: { id: randomUUID(), uid: recipient.uid,
    workspaceId: actor.workspaceId, role: 'MEMBER', source: 'test' } });
  const member = { uid: recipient.uid, workspaceId: actor.workspaceId };
  const bytes = Buffer.from('private workspace material');
  const begin = draft('private-scope.txt', bytes), finish = command({});
  const { uploadId } = await service.beginUpload(member, begin);
  await service.appendUpload(member, uploadId, 0, bytes);
  const completed = await service.completeUpload(member, uploadId, finish);
  assert.ok(completed.item.id);
  await db.workspaceMembership.delete({ where: { id: membership.id } });
  const denied = e => e.getStatus() === 409 && e.getResponse().code === 'command_conflict';
  await assert.rejects(service.beginUpload(recipient, begin), denied);
  await assert.rejects(service.completeUpload(recipient, uploadId, finish), denied);
  await assert.rejects(service.completeUpload(member, uploadId, finish), e => e.getStatus() === 404);
});

test('concurrent offsets have one winner and a second completion observes its receipt after cleanup', async () => {
  const bytes = Buffer.from('one approved part');
  const { uploadId } = await service.beginUpload(actor, draft('single-winner.txt', bytes));
  const parts = await Promise.allSettled([0, 1].map(() => service.appendUpload(actor, uploadId, 0, bytes)));
  assert.equal(parts.filter(p => p.status === 'fulfilled').length, 1);
  assert.equal(parts.find(p => p.status === 'rejected').reason.getResponse().code, 'upload_offset');
  const finish = command({});
  const storage = service.storage;
  const read = storage.readUpload.bind(storage);
  let winner;
  storage.readUpload = async (...args) => {
    storage.readUpload = read;
    winner = await service.completeUpload(actor, uploadId, finish);
    return read(...args);
  };
  try {
    const other = await service.completeUpload(actor, uploadId, finish);
    assert.equal(winner.item.id, other.item.id);
    assert.deepEqual((await service.content(actor, other.item.id)).bytes, bytes);
    assert.equal((await service.list(actor, { view: 'my', q: 'single-winner' })).items.length, 1);
  } finally { storage.readUpload = read; }
});

test('cancelling after inspection blocks publication without invalidating other original references', async () => {
  const bytes = Buffer.from('two copies, one original');
  const original = await upload('kept-copy.txt', bytes);
  const { uploadId } = await service.beginUpload(actor, draft('cancelled-copy.txt', bytes));
  await service.appendUpload(actor, uploadId, 0, bytes);
  const storage = service.storage;
  const promote = storage.promote.bind(storage);
  storage.promote = async (...args) => {
    const key = await promote(...args);
    await service.cancelUpload(actor, uploadId, command({}));
    return key;
  };
  try {
    await assert.rejects(service.completeUpload(actor, uploadId, command({})), e => e.getResponse().code === 'upload_state');
    assert.equal((await service.list(actor, { view: 'my', q: 'cancelled-copy' })).items.length, 0);
    assert.deepEqual((await service.content(actor, original.item.id)).bytes, bytes);
  } finally { storage.promote = promote; }
});

test('an inventory review protects active uploads, copies, bin contents and old revisions', async () => {
  const sql = await readFile(new URL('../../../../scripts/workspace-originals-review.sql', import.meta.url), 'utf8');
  const bytes = Buffer.from('inventory example');
  const original = await upload('stock.txt', bytes);
  const { uploadId: pending } = await service.beginUpload(actor, draft('pending.txt', bytes));
  const id = randomUUID(), key = 'gcs-v1:' + id + ':42:ClamAV/1.3.0/123';
  // Model a pinned generation without making a provider request.
  await db.$executeRaw`UPDATE workspace_items SET storage_key = ${key} WHERE id = ${original.item.id}::uuid`;
  await db.$executeRaw`UPDATE workspace_item_revisions SET storage_key = ${key} WHERE item_id = ${original.item.id}::uuid`;
  const copied = await service.duplicateItem(actor, original.item.id, command({ parentId: null }));
  await service.trashItem(actor, copied.item.id, command({}));
  await upload('stock.txt', Buffer.from('revision two'), { targetItemId: original.item.id });
  const fixture = (uploadId, overrides = {}) => ({
    bucket: 'visionary-product-dev-174851-workspace-originals', name: 'file-02/originals/file_' + uploadId + '/' + digest(bytes),
    generation: '42', size: bytes.length, timeCreated: new Date(Date.now() - 172800000).toISOString(), ...overrides,
  });
  const inventory = [fixture(id), fixture(pending), fixture(randomUUID()), fixture(randomUUID(), { timeCreated: new Date().toISOString() }),
    fixture(randomUUID(), { bucket: 'unknown' }), fixture(randomUUID(), { size: 0 })];
  const inspect = async () => (await db.$queryRawUnsafe(sql, JSON.stringify(inventory))).map(row => row.disposition).sort();
  assert.deepEqual(await inspect(), ['item', 'pending', 'recent', 'review', 'unrecognized', 'unrecognized']);
  await service.deleteItem(actor, copied.item.id, command({}));
  assert.deepEqual(await inspect(), ['pending', 'recent', 'review', 'revision', 'unrecognized', 'unrecognized']);
  await service.cancelUpload(actor, pending, command({}));
  await service.trashItem(actor, original.item.id, command({}));
  await service.deleteItem(actor, original.item.id, command({}));
  assert.deepEqual(await inspect(), ['recent', 'review', 'review', 'review', 'unrecognized', 'unrecognized']);
});

test('idempotent receipts survive terminal transitions, interrupted uploads fail safely and stale membership is rejected', async () => {
  const file = await upload('receipts.txt', Buffer.from('Receipt test.\n'), { parentId: null });
  const trashCommand = command({});
  assert.deepEqual(await service.trashItem(actor, file.item.id, trashCommand), { id: file.item.id, trashed: true });
  assert.deepEqual(await service.trashItem(actor, file.item.id, trashCommand), { id: file.item.id, trashed: true });
  const restoreCommand = command({});
  assert.equal((await service.restoreItem(actor, file.item.id, restoreCommand)).item.trashedAt, null);
  assert.equal((await service.restoreItem(actor, file.item.id, restoreCommand)).item.trashedAt, null);
  await service.trashItem(actor, file.item.id, command({}));
  const deleteCommand = command({});
  assert.deepEqual(await service.deleteItem(actor, file.item.id, deleteCommand), { id: file.item.id, deleted: true });
  assert.deepEqual(await service.deleteItem(actor, file.item.id, deleteCommand), { id: file.item.id, deleted: true });

  const bytes = Buffer.from('Complete once.\n');
  const beginCommand = command({ name: 'complete-once.txt', declaredType: 'text/plain', declaredSize: bytes.length,
    expectedDigest: digest(bytes), parentId: null, targetItemId: null });
  const began = await service.beginUpload(actor, beginCommand);
  await service.appendUpload(actor, began.uploadId, 0, bytes);
  const completeCommand = command({});
  const completed = await service.completeUpload(actor, began.uploadId, completeCommand);
  const replayedComplete = await service.completeUpload(actor, began.uploadId, completeCommand);
  assert.equal(replayedComplete.item.id, completed.item.id);

  const interrupted = await service.beginUpload(actor, command({ name: 'interrupted.txt', declaredType: 'text/plain',
    declaredSize: 600 * 1024, expectedDigest: digest(Buffer.alloc(600 * 1024)), parentId: null, targetItemId: null }));
  const chunk = Buffer.alloc(512 * 1024, 65);
  await service.appendUpload(actor, interrupted.uploadId, 0, chunk);
  await assert.rejects(() => service.appendUpload(actor, interrupted.uploadId, 0, chunk),
    error => error.getStatus() === 409 && error.getResponse().code === 'upload_offset');
  await assert.rejects(() => service.completeUpload(actor, interrupted.uploadId, command({})),
    error => error.getStatus() === 409 && error.getResponse().code === 'upload_incomplete');
  const cancelled = await service.cancelUpload(actor, interrupted.uploadId, command({}));
  assert.equal(cancelled.state, 'cancelled');
  assert.equal((await service.uploadProgress(actor, interrupted.uploadId)).state, 'cancelled');
  await assert.rejects(() => service.beginUpload(actor, command({ name: 'too-big.txt', declaredType: 'text/plain',
    declaredSize: 25 * 1024 * 1024 + 1, expectedDigest: digest(Buffer.from('x')), parentId: null, targetItemId: null })),
    error => error.getStatus() === 400);

  const largeId = randomUUID();
  await db.$executeRaw`
    INSERT INTO workspace_items(id, owner_uid, workspace_id, parent_id, kind, name, mime_type, size_bytes,
      current_revision, created_by, updated_by)
    VALUES (${largeId}::uuid, ${actor.uid}, ${actor.workspaceId}, NULL, 'file', 'large-usage.bin', 'application/octet-stream',
      ${500 * 1024 * 1024}, 1, ${actor.uid}, ${actor.uid})`;
  const twoMb = Buffer.alloc(2 * 1024 * 1024);
  await assert.rejects(() => service.beginUpload(actor, command({ name: 'quota.txt', declaredType: 'text/plain',
    declaredSize: twoMb.length, expectedDigest: digest(twoMb), parentId: null, targetItemId: null })),
    error => error.getStatus() === 409 && error.getResponse().code === 'storage_quota');
  await db.$executeRaw`DELETE FROM workspace_items WHERE id = ${largeId}::uuid`;

  const membership = await db.workspaceMembership.create({ data: { id: randomUUID(), uid: 'friend',
    workspaceId: actor.workspaceId, role: 'MEMBER', source: 'test' } });
  const member = { uid: 'friend', workspaceId: actor.workspaceId };
  assert.ok((await service.list(member, { view: 'my' })).items.length > 0);
  await db.workspaceMembership.delete({ where: { id: membership.id } });
  await assert.rejects(() => service.list(member, { view: 'my' }), error => error.getStatus() === 404);
  await assert.rejects(() => service.detail(member, completed.item.id), error => error.getStatus() === 404);
  await assert.rejects(() => service.content(member, completed.item.id), error => error.getStatus() === 404);
  await assert.rejects(() => service.detail(recipient, completed.item.id), error => error.getStatus() === 404);
});

const denied = e => e.getStatus() === 404;
const grant = (id, capability = 'viewer') => service.addShare(actor, id, command({ email: 'friend@example.test', capability }));
const shareToken = result => new URL(result.url, 'http://localhost').searchParams.get('link');
const moveCommand = ({ parentId, expectedUpdatedAt, audience, sourceAudience }) =>
  command({ parentId, expectedUpdatedAt, audience, sourceAudience });
const changedAudience = error => error.getStatus() === 409 && error.getResponse().code === 'audience_changed';
async function readable(person, itemId) {
  const { Prisma } = req('@prisma/client');
  const { canReadWorkspaceFile } = req('./dist/src/workspace-files/workspace-files.access.js');
  const [result] = await f.runtime.$queryRaw`
    SELECT ${canReadWorkspaceFile(Prisma.sql`e.uid`, Prisma.sql`e.workspace`, Prisma.sql`e.id`)} AS allowed
    FROM (SELECT ${person.uid}::text AS uid, ${person.workspaceId}::text AS workspace, ${itemId}::uuid AS id) e`;
  return result.allowed;
}

const batchRequest = (emails, capability = 'viewer') => command({ emails, capability });
const directConflict = error => error.getStatus() === 409 && error.getResponse().code === 'direct_share_exists';
const batchUnavailable = error => error.getStatus() === 404 && error.getResponse().code === 'recipient_unavailable' &&
  !JSON.stringify(error.getResponse()).includes('@');

const inDays = n => new Date(Date.now() + n * 86400000).toISOString();
const expireDirect = id => db.$executeRaw`
  UPDATE workspace_item_shares SET expires_at = clock_timestamp() - interval '1 minute' WHERE id = ${id}::uuid`;
const changeGrant = (row, expiresAt, capability = row.capability) => command({
  shareId: row.id, expectedCapability: row.capability, expectedExpiresAt: row.expiresAt, capability, expiresAt,
});
const staleGrant = e => e.getStatus() === 409 && e.getResponse().code === 'share_changed';

test('named expiry is absolute, revokes content, search, shortcuts, Classroom and stale retries, and permits explicit renewal', async () => {
  const { item } = await upload('Fjord expiry.txt', Buffer.from('Fjord note'));
  const expiresAt = inDays(1);
  const grantCommand = command({ email: 'friend@example.test', capability: 'editor', expiresAt });
  const add = payload => service.addShare(actor, item.id, payload);
  const row = (await add(grantCommand)).shares[0];
  assert.equal(row.expiresAt, expiresAt);
  assert.equal(row.expired, false);
  assert.equal((await service.detail(recipient, item.id)).accessSource.expiresAt, expiresAt);
  assert.equal(await readable(recipient, item.id), true);
  const search = async () => (await service.list(recipient, { view: 'shared', q: 'Fjord' })).items.map(x => x.id);
  assert.deepEqual(await search(), [item.id]);
  const shortcut = await service.createShortcut(recipient, item.id, command({ parentId: null }));
  const edit = command({ name: 'Fjord notes.txt' });
  await service.renameItem(recipient, item.id, edit);
  assert.equal((await grant(item.id, 'commenter')).shares[0].expiresAt, expiresAt);
  await assert.rejects(add(changeGrant(row, null)), staleGrant);
  await grant(item.id, 'editor');
  const extension = changeGrant(row, inDays(5));
  const updated = (await add(extension)).shares[0];
  assert.equal(updated.expiresAt, extension.expiresAt);
  await assert.rejects(add(changeGrant(row, null)), staleGrant);
  await assert.rejects(service.addShare(recipient, item.id, changeGrant(updated, null)), denied);
  await assert.rejects(add({ ...extension, expiresAt: null }), e => e.getResponse().code === 'command_conflict');
  await expireDirect(row.id);
  const expired = (await add(extension)).shares[0];
  assert.equal(expired.active, false);
  assert.equal(expired.expired, true);
  assert.equal(expired.effectiveCapability, null);
  assert.deepEqual(await search(), []);
  assert.equal(await readable(recipient, item.id), false);
  await assert.rejects(service.detail(recipient, item.id), denied);
  await assert.rejects(service.detail(recipient, shortcut.item.id), denied);
  await assert.rejects(service.content(recipient, item.id), denied);
  await assert.rejects(service.renameItem(recipient, item.id, edit), denied);
  await assert.rejects(grant(item.id, 'viewer'), staleGrant);
  assert.equal((await add(grantCommand)).shares[0].active, false);
  const renewed = (await add(changeGrant(expired, inDays(7), 'viewer'))).shares[0];
  assert.equal(renewed.id, row.id);
  assert.equal((await service.detail(recipient, item.id)).item.capability, 'viewer');
  await assert.rejects(service.renameItem(recipient, item.id, edit), denied);
  const permanent = (await add(changeGrant(renewed, null))).shares[0];
  assert.equal(permanent.expiresAt, null);
  assert.equal(permanent.active, true);
  await service.revokeShare(actor, item.id, permanent.id, command({}));
  await assert.rejects(add(changeGrant(permanent, inDays(1))), staleGrant);
  await assert.rejects(service.content(recipient, item.id), denied);
});

test('named expiry preserves independent inherited and link grants and invalidates reviewed destinations', async () => {
  const parent = (await service.createFolder(actor, command({ name: 'Timed folder', parentId: null }))).item;
  const { item } = await upload('Backup path.txt', Buffer.from('paths'), { parentId: parent.id });
  const { item: other } = await upload('Candidate.txt', Buffer.from('move'));
  const folderGrant = (await grant(parent.id, 'editor')).shares[0];
  const move = await service.moveReview(actor, other.id, { parentId: parent.id });
  const update = changeGrant(folderGrant, inDays(4));
  await assert.rejects(service.addShare(actor, item.id, update), staleGrant);
  await service.addShare(actor, parent.id, update);
  await assert.rejects(service.moveItem(actor, other.id, moveCommand(move)), changedAudience);
  assert.equal((await service.detail(recipient, item.id)).accessSource.expiresAt, update.expiresAt);
  const direct = await grant(item.id, 'viewer');
  const directRow = direct.shares.find(row => !row.inherited);
  const link = await service.createLink(actor, item.id, command({ capability: 'commenter', expiresInHours: 24 }));
  await service.redeemLink(recipient, command({ token: shareToken(link) }));
  const via = (await service.shares(actor, item.id)).shares.find(row => row.viaLink);
  await assert.rejects(service.addShare(actor, item.id, changeGrant(via, inDays(3))), staleGrant);
  assert.equal((await service.detail(recipient, item.id)).item.capability, 'editor');
  await expireDirect(folderGrant.id);
  assert.equal((await service.detail(recipient, item.id)).item.capability, 'commenter');
  await service.revokeLink(actor, item.id, link.link.id, command({}));
  assert.equal((await service.detail(recipient, item.id)).item.capability, 'viewer');
  const inactive = (await service.shares(actor, item.id)).shares.find(row => row.inherited);
  assert.equal(inactive.expired, true);
  assert.equal(inactive.effectiveCapability, 'viewer');
  await expireDirect(directRow.id);
  await assert.rejects(service.content(recipient, item.id), denied);
  await service.requestAccess(recipient, item.id, command({ capability: 'commenter' }));
  const pending = (await service.shares(actor, item.id)).requests[0];
  await service.resolveRequest(actor, item.id, pending.id, command({ decision: 'approve' }));
  assert.equal((await service.detail(recipient, item.id)).item.capability, 'commenter');
  await assert.rejects(service.addShare(actor, item.id, changeGrant(directRow, inDays(3))), staleGrant);
});

test('named expiry rejects ambiguous or out-of-range dates and batch deadlines apply independently', async () => {
  const { files, emails, actors } = await batchFixture();
  const { item } = await upload('Recipient timings.txt', Buffer.from('Class'));
  for (const expiresAt of [true, '', '2027-01-01', '2027-02-29T09:00:00.000Z', inDays(-1), inDays(366)]) {
    await assert.rejects(files.addShare(actor, item.id, command({ emails, capability: 'editor', expiresAt })),
      e => e.getStatus() === 400 && e.getResponse().code === 'invalid_share_expiry');
  }
  assert.deepEqual((await service.shares(actor, item.id)).shares, []);
  const expiresAt = inDays(6);
  const payload = command({ emails, capability: 'viewer', expiresAt });
  const batch = await files.addShare(actor, item.id, payload);
  assert.equal(batch.shares.length, 2);
  assert.ok(batch.shares.every(row => row.expiresAt === expiresAt && row.active));
  await expireDirect(batch.shares.find(row => row.recipientUid === recipient.uid).id);
  assert.equal(await readable(recipient, item.id), false);
  assert.equal(await readable(actors[1], item.id), true);
  assert.equal((await files.addShare(actor, item.id, payload)).shares.filter(row => row.active).length, 1);
});

async function batchFixture(size = 2) {
  const extra = Array.from({ length: size - 1 }, () => ({ uid: 'batch-' + randomUUID(), workspaceId: randomUUID() }));
  await db.person.createMany({ data: extra.map(({ uid }) => ({ uid })) });
  await db.workspace.createMany({ data: extra.map(({ uid, workspaceId }) => ({
    id: workspaceId, uid, name: 'Batch classroom', slug: uid, isPersonal: true,
  })) });
  const actors = [recipient, ...extra];
  const users = actors.map(({ uid }) => ({ uid, email: uid + '@example.test', emailVerified: true, disabled: false }));
  const emails = users.map(user => user.email);
  const calls = [];
  const lookup = async identifiers => {
    calls.push(identifiers);
    const found = identifiers.map(({ email }) => users.find(user => user.email === email)).filter(Boolean);
    return { users: found.reverse(), notFound: identifiers.filter(id => !users.some(user => user.email === id.email)) };
  };
  return { actors, users, emails, calls, lookup, files: withBatchLookup(lookup) };
}

test('bulk sharing creates one direct grant per verified address, consumes requests and replays without another lookup or regrant', async () => {
  const { files, actors, emails, calls } = await batchFixture(20);
  const { item } = await upload('bulk-class.txt', Buffer.from('class'));
  await service.requestAccess(recipient, item.id, command({ capability: 'commenter' }));
  const submit = batchRequest([' FRIEND@EXAMPLE.TEST ', ...emails.slice(1)], 'commenter');
  const response = await files.addShare(actor, item.id, submit);
  assert.deepEqual(calls, [emails.map(email => ({ email }))]);
  assert.equal(response.itemId, item.id);
  assert.deepEqual(response.requests, []);
  assert.equal(response.shares.length, 20);
  assert.deepEqual(new Set(response.shares.map(row => row.recipientEmail)), new Set(emails));
  assert.ok(response.shares.every(row => row.active && !row.viaLink && !row.inherited && row.capability === 'commenter'));
  assert.equal((await service.detail(actors.at(-1), item.id)).item.capability, 'commenter');
  const receipt = await files.addShare(actor, item.id, submit);
  assert.deepEqual(receipt, response);
  await assert.rejects(files.addShare(actor, item.id, { ...submit, capability: 'viewer' }), changedCommand);
  await assert.rejects(files.addShare(actor, item.id, { ...submit, emails: emails.slice(0, 2) }), changedCommand);
  await assert.rejects(files.addShare(actors[1], item.id, submit), denied);
  const direct = response.shares.find(row => row.recipientEmail === emails[0]);
  await service.revokeShare(actor, item.id, direct.id, command({}));
  const offline = withBatchLookup(async () => { throw Error('Identity provider unavailable'); });
  assert.equal((await offline.addShare(actor, item.id, submit)).shares.length, 19);
  await assert.rejects(service.detail(recipient, item.id), denied);
  assert.equal(calls.length, 1);
});

test('bulk sharing rejects malformed addresses, mixed commands and unsupported sizes before verification', async () => {
  const { files, emails, calls } = await batchFixture();
  const { item } = await upload('bulk-validate.txt', Buffer.from('validate'));
  const more = Array.from({ length: 21 }, (_, n) => 'batch-' + n + '@example.test');
  const invalid = e => e.getStatus() === 400 && e.getResponse().code === 'invalid_recipients';
  for (const supplied of [null, 'friend@example.test', [], [emails[0]], more, [emails[0], emails[0].toUpperCase()],
    [emails[0], ' ' + emails[0]], [emails[0], null], [emails[0], {}], [emails[0], 'a,b@example.test'],
    [emails[0], 'bad@invalid'], [emails[0], 'person@a..test'], [emails[0], 'name\r\n@example.test']]) {
    await assert.rejects(files.addShare(actor, item.id, batchRequest(supplied)), invalid);
  }
  for (const body of [command({ emails, capability: 'owner' }), command({ emails, email: emails[0], capability: 'editor' }),
    command({ emails, capability: 'viewer', notify: true }), command({ emails, capability: 'viewer', group: 'class' })]) {
    await assert.rejects(files.addShare(actor, item.id, body), e => e.getStatus() === 400);
  }
  assert.deepEqual(calls, []);
  assert.deepEqual((await service.shares(actor, item.id)).shares, []);
});

test('bulk sharing rejects lookup errors, self, aliases, unverified, disabled and unavailable accounts without partial writes', async () => {
  const { users, emails, files } = await batchFixture();
  const { item } = await upload('bulk-lookup.txt', Buffer.from('lookup'));
  const [first, second] = users;
  await service.requestAccess(recipient, item.id, command({ capability: 'viewer' }));
  const before = await service.shares(actor, item.id);
  const attempt = batchRequest(emails, 'editor');
  for (const lookup of [
    async () => { throw Error('Directory lookup failed for ' + second.email); },
    async () => ({ users: [first], notFound: [{ email: second.email }] }),
    async () => ({ users: [first], notFound: [] }),
    ...[{ uid: actor.uid }, { uid: first.uid }, { email: first.email }, { disabled: true }, { emailVerified: false },
      { email: 'wrong@example.test' }, { uid: 'missing-account' }].map(overrides =>
      async () => ({ users: [first, { ...second, ...overrides }], notFound: [] })),
  ]) {
    await assert.rejects(withBatchLookup(lookup).addShare(actor, item.id, attempt), batchUnavailable);
  }
  const tombstone = await db.deletionTombstone.create({ data: { uid: second.uid, resourceType: 'person', resourceId: second.uid } });
  try {
    await assert.rejects(files.addShare(actor, item.id, attempt), batchUnavailable);
    assert.deepEqual(await service.shares(actor, item.id), before);
    await assert.rejects(service.detail(recipient, item.id), denied);
  } finally { await db.deletionTombstone.delete({ where: { id: tombstone.id } }); }
  assert.equal((await files.addShare(actor, item.id, attempt)).shares.length, 2, 'failed checks must not consume a receipt');
});

test('bulk sharing never changes a direct role created during verification and permits independent inherited or redeemed grants', async () => {
  const { files, actors, emails, lookup } = await batchFixture();
  const parent = (await service.createFolder(actor, command({ name: 'Class originals', parentId: null }))).item;
  const { item } = await upload('bulk-role.txt', Buffer.from('roles'), { parentId: parent.id });
  await grant(parent.id, 'editor');
  const link = await service.createLink(actor, item.id, command({ capability: 'commenter', expiresInHours: 1 }));
  await service.redeemLink(recipient, command({ token: shareToken(link) }));
  const competing = withBatchLookup(async identifiers => {
    await grant(item.id, 'viewer');
    return lookup(identifiers);
  });
  await assert.rejects(competing.addShare(actor, item.id, batchRequest(emails, 'editor')), directConflict);
  await assert.rejects(files.addShare(actor, item.id, batchRequest(emails, 'viewer')), directConflict);
  const state = await service.shares(actor, item.id);
  const only = state.shares.filter(row => !row.inherited && !row.viaLink);
  assert.equal(only.length, 1);
  assert.equal(only[0].capability, 'viewer');
  await assert.rejects(service.detail(actors[1], item.id), denied);
  const edited = await grant(item.id, 'commenter');
  assert.equal(edited.shares.find(row => row.id === only[0].id).capability, 'commenter');
  await service.revokeShare(actor, item.id, only[0].id, command({}));
  const added = await files.addShare(actor, item.id, batchRequest(emails, 'viewer'));
  assert.equal(added.shares.length, 4);
  assert.equal(added.shares.filter(row => !row.inherited && !row.viaLink).length, 2);
  assert.equal((await service.detail(recipient, item.id)).item.capability, 'editor');
  assert.equal((await service.detail(actors[1], item.id)).item.capability, 'viewer');
});

test('bulk sharing rechecks owner authority before lookup and again after a workspace or item change', async () => {
  const { files, calls, emails, lookup } = await batchFixture();
  const { item } = await upload('bulk-scope.txt', Buffer.from('scope'));
  const submit = batchRequest(emails);
  await grant(item.id, 'editor');
  await assert.rejects(files.addShare(recipient, item.id, submit), denied);
  const membership = await db.workspaceMembership.create({ data: {
    id: randomUUID(), uid: recipient.uid, workspaceId: actor.workspaceId, role: 'ADMIN', source: 'test',
  } });
  try {
    await assert.rejects(files.addShare({ uid: recipient.uid, workspaceId: actor.workspaceId }, item.id, submit), denied);
  } finally { await db.workspaceMembership.delete({ where: { id: membership.id } }); }
  const organization = await db.workspace.create({ data: { uid: actor.uid, name: 'Batch org', slug: 'bulk-organization', isPersonal: false } });
  const org = { uid: actor.uid, workspaceId: organization.id };
  const target = (await service.createFolder(org, command({ name: 'Internal', parentId: null }))).item;
  await assert.rejects(files.addShare(org, target.id, submit), denied);
  await assert.rejects(files.addShare(org, item.id, submit), denied);
  await assert.rejects(files.addShare(actor, target.id, submit), denied);
  assert.equal(calls.length, 0, 'a caller lacking authority must not trigger any directory lookup');
  const moved = (await upload('bulk-removed.txt', Buffer.from('later'))).item;
  const interrupted = withBatchLookup(async identifiers => {
    await service.trashItem(actor, moved.id, command({}));
    return lookup(identifiers);
  });
  await assert.rejects(interrupted.addShare(actor, moved.id, submit), denied);
  await service.restoreItem(actor, moved.id, command({}));
  assert.deepEqual((await service.shares(actor, moved.id)).shares, []);
  await files.addShare(actor, moved.id, submit);
  await assert.rejects(files.addShare(actor, item.id, submit), changedCommand);
  assert.equal(calls.length, 2);
});

test('bulk sharing serializes simultaneous retries and overlapping batches with no partial winner', async () => {
  const { files, actors, emails } = await batchFixture(3);
  const { item } = await upload('bulk-overlap.txt', Buffer.from('overlap'));
  const submit = batchRequest(emails, 'editor');
  const matching = await Promise.all([files.addShare(actor, item.id, submit), files.addShare(actor, item.id, submit)]);
  assert.deepEqual(matching[0], matching[1]);
  assert.equal(matching[0].shares.length, 3);
  const other = (await upload('bulk-overlap-two.txt', Buffer.from('classroom'))).item;
  const attempts = await Promise.allSettled([
    files.addShare(actor, other.id, batchRequest([emails[0], emails[1]], 'commenter')),
    files.addShare(actor, other.id, batchRequest([emails[2], emails[0]], 'viewer')),
  ]);
  const winner = attempts.findIndex(attempt => attempt.status === 'fulfilled');
  assert.ok(winner >= 0);
  assert.equal(attempts[1 - winner].status, 'rejected');
  assert.ok(directConflict(attempts[1 - winner].reason));
  const shared = (await files.shares(actor, other.id)).shares;
  assert.equal(shared.length, 2);
  assert.ok(shared.every(share => share.capability === (winner === 0 ? 'commenter' : 'viewer')));
  assert.equal((await service.detail(actors[1 + winner], other.id)).item.capability, winner === 0 ? 'commenter' : 'viewer');
  await assert.rejects(service.detail(actors[2 - winner], other.id), denied);
});

test('bulk sharing enforces classroom eligibility for minors and rolls back all grants and requests on receipt failure', async () => {
  const { files, actors, emails, lookup } = await batchFixture();
  const { item } = await upload('bulk-school.txt', Buffer.from('school'));
  const classId = randomUUID();
  const submit = batchRequest(emails, 'commenter');
  await db.$executeRaw`
    INSERT INTO admission_assurances(uid,classification,"reviewerUid","evidenceRef",policy,"issuedAt","expiresAt",revision)
    VALUES (${recipient.uid},'minor','test-reviewer','proof_0000000000000000','admission-all-ages-v1',CURRENT_TIMESTAMP,
            CURRENT_TIMESTAMP + interval '1 day',1)`;
  try {
    await assert.rejects(files.addShare(actor, item.id, submit), batchUnavailable);
    await assert.rejects(service.detail(actors[1], item.id), denied);
    await db.$executeRaw`
      INSERT INTO classrooms(id,workspace_id,teacher_uid,name,subject,join_code)
      VALUES (${classId}::uuid,${actor.workspaceId},${actor.uid},'Test class','Science','24586791')`;
    await db.$executeRaw`
      INSERT INTO classroom_enrollments(id,classroom_id,learner_uid,learner_workspace_id,learner_name)
      VALUES (${randomUUID()}::uuid,${classId}::uuid,${recipient.uid},${recipient.workspaceId},'Synthetic learner')`;
    await service.requestAccess(recipient, item.id, command({ capability: 'commenter' }));
    const pending = await service.shares(actor, item.id);
    assert.equal(pending.requests.length, 1);
    const failed = withBatchLookup(lookup);
    failed.recordCommand = async () => { throw Error('Synthetic receipt failure after database insert'); };
    await assert.rejects(failed.addShare(actor, item.id, submit), e => e.getStatus() === 503);
    assert.deepEqual(await service.shares(actor, item.id), pending);
    const approved = await files.addShare(actor, item.id, submit);
    assert.equal(approved.shares.length, 2);
    assert.deepEqual(approved.requests, []);
    await db.$executeRaw`UPDATE classroom_enrollments SET revoked_at = CURRENT_TIMESTAMP WHERE classroom_id = ${classId}::uuid`;
    await assert.rejects(service.detail(recipient, item.id), denied);
    assert.equal((await service.detail(actors[1], item.id)).item.capability, 'commenter');
    const replay = await files.addShare(actor, item.id, submit);
    assert.equal(replay.shares.find(row => row.recipientUid === recipient.uid).active, false);
  } finally {
    await db.$executeRaw`DELETE FROM classrooms WHERE id = ${classId}::uuid`;
    await db.$executeRaw`DELETE FROM admission_assurances WHERE uid = ${recipient.uid}`;
  }
});

test('a direct viewer sees no private parents, revision names or earlier bytes, even when replaying a stale receipt', async () => {
  const folder = await service.createFolder(actor, command({ name: 'Private teacher material', parentId: null }));
  const { item } = await upload('answer-key.txt', Buffer.from('answer key'), { parentId: folder.item.id });
  await service.renameItem(actor, item.id, command({ name: 'worksheet.txt' }));
  await upload('worksheet.txt', Buffer.from('unanswered questions'), { targetItemId: item.id });
  const editor = await grant(item.id, 'editor');
  const star = command({ starred: true });
  assert.equal((await service.starItem(recipient, item.id, star)).versions.length, 2);
  const changes = await grant(item.id);
  assert.equal(changes.shares.length, 1);
  assert.equal(changes.shares[0].id, editor.shares[0].id);
  assert.equal(changes.shares[0].recipientEmail, 'friend@example.test');
  for (const detail of [await service.detail(recipient, item.id), await service.starItem(recipient, item.id, star)]) {
    assert.equal(detail.item.parentId, null);
    assert.deepEqual(detail.breadcrumbs, []);
    assert.equal(detail.accessSource.kind, 'direct');
    assert.equal(detail.item.capability, 'viewer');
    assert.equal(detail.capabilities.comment, false);
    assert.equal(detail.capabilities.history, false);
    assert.deepEqual(detail.versions, []);
    assert.equal('shares' in detail, false);
    assert.equal('requests' in detail, false);
    assert.doesNotMatch(JSON.stringify(detail), /answer-key|Private teacher/);
  }
  assert.equal(await readable(recipient, item.id), true);
  await assert.rejects(service.content(recipient, item.id, 1, true), denied);
  await assert.rejects(service.setDescription(recipient, item.id, command({ description: 'alter' })), denied);
  await assert.rejects(service.restoreVersion(recipient, item.id, 1, command({ expectedHead: item.revision })), denied);
  await assert.rejects(service.shares(recipient, item.id), denied);
  await assert.rejects(service.children(recipient, folder.item.id, {}), denied);
  const starred = await service.list(recipient, { view: 'starred' });
  assert.equal(starred.items.find(row => row.id === item.id).capability, 'viewer');
  assert.equal(starred.items.find(row => row.id === item.id).parentId, null);
  await service.revokeShare(actor, item.id, editor.shares[0].id, command({}));
  await assert.rejects(service.starItem(recipient, item.id, star), denied);
  assert.equal(await readable(recipient, item.id), false);
});

test('folder inheritance, direct changes and revocation use the same strongest role in children, search, detail and classroom preflight', async () => {
  const parent = await service.createFolder(actor, command({ name: 'Parent visible', parentId: null }));
  const nested = await service.createFolder(actor, command({ name: 'Nested', parentId: parent.item.id }));
  const { item } = await upload('linear-eq-9.txt', Buffer.from('नमस्ते पाठ 9876'), { parentId: nested.item.id });
  const inheritance = await grant(parent.item.id, 'commenter');
  assert.equal((await service.detail(recipient, item.id)).accessSource.itemId, parent.item.id);
  const direct = await grant(item.id, 'viewer');
  assert.equal(direct.shares.length, 2);
  assert.ok(direct.shares.every(row => row.effectiveCapability === 'commenter'));
  const inherited = direct.shares.find(row => row.inherited);
  assert.equal(inherited.sourceName, 'Parent visible');
  assert.equal(inherited.sourceItemId, parent.item.id);
  await assert.rejects(service.revokeShare(actor, item.id, inherited.id, command({})), denied);
  const directId = direct.shares.find(row => !row.inherited).id;
  const detail = await service.detail(recipient, item.id);
  assert.equal(detail.item.capability, 'commenter');
  assert.equal(detail.accessSource.kind, 'folder');
  assert.deepEqual(detail.breadcrumbs.map(c => c.name), ['Parent visible', 'Nested']);
  await assert.rejects(service.renameItem(recipient, item.id, command({ name: 'blocked' })), denied);
  assert.equal((await service.list(recipient, { view: 'shared', q: '9876' })).items[0].capability, 'commenter');
  await grant(item.id, 'editor');
  assert.equal((await service.children(recipient, nested.item.id, {})).items[0].capability, 'editor');
  await service.revokeShare(actor, item.id, directId, command({}));
  assert.equal((await service.list(recipient, { view: 'home', owner: 'others', q: 'नमस्ते' })).items[0].capability, 'commenter');
  assert.equal(await readable(recipient, item.id), true);
  await assert.rejects(service.moveItem(actor, item.id, command({ parentId: null })), changedAudience);
  const leaving = await service.moveReview(actor, item.id);
  assert.equal(leaving.audience, null);
  assert.deepEqual(leaving.people, [{ recipientEmail: 'friend@example.test', before: 'commenter', after: null,
    direct: false, viaLink: false, itemCount: 1, includesRoot: true }]);
  await service.moveItem(actor, item.id, moveCommand(leaving));
  assert.equal(await readable(recipient, item.id), false);
  await assert.rejects(service.detail(recipient, item.id), denied);
  const target = (await service.folders(actor)).items.find(folder => folder.id === nested.item.id);
  assert.equal(target.audience.role, 'commenter');
  const last = (await service.detail(actor, item.id)).item;
  await assert.rejects(service.moveItem(actor, item.id, command({ parentId: nested.item.id })), e => e.getResponse().code === 'audience_changed');
  await assert.rejects(service.moveItem(actor, item.id, command({ parentId: nested.item.id,
    expectedUpdatedAt: last.updatedAt, audience: target.audience.fingerprint })), changedAudience);
  const returning = await service.moveReview(actor, item.id, { parentId: nested.item.id });
  assert.equal(returning.audience, target.audience.fingerprint);
  assert.deepEqual(returning.people, [{ ...leaving.people[0], before: null, after: 'commenter' }]);
  await service.moveItem(actor, item.id, moveCommand(returning));
  assert.equal(await readable(recipient, item.id), true);
  await service.revokeShare(actor, parent.item.id, inheritance.shares[0].id, command({}));
  assert.equal((await service.list(recipient, { view: 'home', q: '9876' })).items.length, 0);
  await assert.rejects(service.children(recipient, nested.item.id, {}), denied);
});

test('editor and commenter links remain independent of direct permission, with temporary upgrades reverting on revoke or expiry', async () => {
  const { item } = await upload('link-overlap.txt', Buffer.from('permissions'));
  const direct = await grant(item.id);
  const editor = await service.createLink(actor, item.id, command({ capability: 'editor', expiresInHours: 24 }));
  const review = await service.createLink(actor, item.id, command({ capability: 'commenter', expiresInHours: 24 }));
  const accept = link => service.redeemLink(recipient, command({ token: shareToken(link) }));
  assert.equal((await accept(editor)).item.capability, 'editor');
  assert.equal((await accept(review)).item.capability, 'editor');
  assert.equal((await accept(editor)).item.capability, 'editor');
  const { shares } = await service.shares(actor, item.id);
  assert.equal(shares.length, 3);
  assert.equal(shares.find(row => row.id === direct.shares[0].id).capability, 'viewer');
  assert.ok(shares.every(row => row.effectiveCapability === 'editor'));
  await service.revokeLink(actor, item.id, editor.link.id, command({}));
  assert.equal((await service.detail(recipient, item.id)).item.capability, 'commenter');
  await db.$executeRaw`UPDATE workspace_item_links SET expires_at = clock_timestamp() - interval '1 minute' WHERE id = ${review.link.id}::uuid`;
  assert.equal((await service.detail(recipient, item.id)).item.capability, 'viewer');
  const shared = await service.createLink(actor, item.id, command({ capability: 'editor', expiresInHours: null }));
  await accept(shared);
  const via = (await service.shares(actor, item.id)).shares.find(row => row.viaLink);
  await service.revokeShare(actor, item.id, via.id, command({}));
  await assert.rejects(accept(shared), denied);
  assert.equal((await service.detail(recipient, item.id)).item.capability, 'viewer');
});

test('requesting access discloses nothing, preserves pending scope, and requires a fresh owner decision', async () => {
  const { item } = await upload('request.txt', Buffer.from('unseen until shared'));
  const ask = (capability, id = item.id) => service.requestAccess(recipient, id, command({ capability }));
  const resolve = (request, decision, who = actor) => service.resolveRequest(who, item.id, request.id, command({ decision }));
  assert.deepEqual(await ask('viewer', randomUUID()), { received: true });
  const retry = command({ capability: 'viewer' });
  assert.deepEqual(await service.requestAccess(recipient, item.id, retry), { received: true });
  assert.deepEqual(await service.requestAccess(recipient, item.id, retry), { received: true });
  await assert.rejects(service.detail(recipient, item.id), denied);
  const [original] = (await service.detail(actor, item.id)).requests;
  assert.equal(original.recipientEmail, 'friend@example.test');
  await ask('editor');
  await assert.rejects(resolve(original, 'approve'), denied);
  const { requests } = await service.shares(actor, item.id);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].capability, 'editor');
  await assert.rejects(resolve(requests[0], 'approve', recipient), denied);
  assert.equal((await resolve(requests[0], 'deny')).requests.length, 0);
  await assert.rejects(service.content(recipient, item.id), denied);
  await ask('commenter');
  const [request] = (await service.shares(actor, item.id)).requests;
  const approval = command({ decision: 'approve' });
  const approved = await service.resolveRequest(actor, item.id, request.id, approval);
  assert.equal(approved.shares[0].capability, 'commenter');
  assert.deepEqual(approved.requests, []);
  assert.equal((await service.resolveRequest(actor, item.id, request.id, approval)).shares.length, 1);
  await ask('viewer');
  assert.deepEqual((await service.shares(actor, item.id)).requests, []);
  assert.equal((await service.detail(recipient, item.id)).item.capability, 'commenter');
  await ask('editor');
  await grant(item.id, 'editor');
  assert.deepEqual((await service.shares(actor, item.id)).requests, []);
});

test('request list shows each owned item once, excludes people and rejects parent overrides even for workspace administrators', async () => {
  const uid = 'inbox-guest';
  await db.person.create({ data: { uid } });
  const guestWorkspace = await db.workspace.create({ data: { uid, name: 'Guest', slug: 'request-list-guest', isPersonal: true } });
  const guest = { uid, workspaceId: guestWorkspace.id };
  const folder = (await service.createFolder(actor, command({ name: 'Inbox group', parentId: null }))).item;
  const { item } = await upload('inbox-item.txt', Buffer.from('nested draft'), { parentId: folder.id });
  const list = (who, filters = {}) => service.list(who, { view: 'requests', q: 'inbox-item', ...filters });
  assert.deepEqual((await list(actor)).items, []);
  await grant(item.id);
  await service.addShare(actor, item.id, command({ email: 'inbox-guest@example.test', capability: 'viewer' }));
  await service.requestAccess(recipient, item.id, command({ capability: 'editor' }));
  assert.deepEqual((await list(recipient)).items, []);
  assert.deepEqual((await list(guest)).items, []);
  await service.requestAccess(guest, item.id, command({ capability: 'commenter' }));
  const page = await list(actor);
  assert.equal(page.view, 'requests');
  assert.deepEqual(page.items.map(row => row.id), [item.id]);
  assert.equal(page.items[0].shared, false);
  assert.equal(page.items[0].capability, 'owner');
  assert.equal(page.parentId, null);
  assert.deepEqual(page.breadcrumbs, []);
  const requests = (await service.shares(actor, item.id)).requests;
  assert.equal(requests.length, 2);
  for (const secret of ['friend', uid, '@example.test', ...requests.map(row => row.id)]) {
    assert.equal(JSON.stringify(page).includes(secret), false);
  }
  assert.deepEqual((await list(actor, { owner: 'others' })).items, []);
  assert.deepEqual((await list(actor, { type: 'folder' })).items, []);
  for (const who of [actor, recipient, guest]) {
    await assert.rejects(list(who, { parentId: folder.id }), error => error.getStatus() === 400);
  }
  const membership = await db.workspaceMembership.create({ data: {
    id: randomUUID(), uid, workspaceId: actor.workspaceId, role: 'ADMIN', source: 'test',
  } });
  const admin = { uid, workspaceId: actor.workspaceId };
  try {
    assert.deepEqual((await list(admin)).items, []);
    await assert.rejects(service.resolveRequest(admin, item.id, requests[0].id, command({ decision: 'approve' })), denied);
  } finally { await db.workspaceMembership.delete({ where: { id: membership.id } }); }
  await assert.rejects(list(admin), denied);
  await service.trashItem(actor, folder.id, command({}));
  assert.deepEqual((await list(actor)).items, []);
  await assert.rejects(service.resolveRequest(actor, item.id, requests[0].id, command({ decision: 'approve' })), denied);
  await service.restoreItem(actor, folder.id, command({}));
  assert.equal((await list(actor)).items.length, 1);
  await service.resolveRequest(actor, item.id, requests[0].id, command({ decision: 'deny' }));
  assert.equal((await list(actor)).items.length, 1, 'the second request still needs a decision');
  await service.resolveRequest(actor, item.id, requests[1].id, command({ decision: 'approve' }));
  assert.deepEqual((await list(actor)).items, []);
});

test('inherited permission, redeemed links and unavailable requester accounts are rechecked before listing and resolving', async () => {
  const group = (await service.createFolder(actor, command({ name: 'Course', parentId: null }))).item;
  const { item } = await upload('inbox-recheck.txt', Buffer.from('topic'), { parentId: group.id });
  const list = async () => (await service.list(actor, { view: 'requests', q: 'inbox-recheck' })).items;
  await service.requestAccess(recipient, item.id, command({ capability: 'editor' }));
  const [request] = (await service.detail(actor, item.id)).requests;
  const approve = () => service.resolveRequest(actor, item.id, request.id, command({ decision: 'approve' }));
  const stale = async () => {
    assert.deepEqual(await list(), []);
    assert.deepEqual((await service.shares(actor, item.id)).requests, []);
    await assert.rejects(approve(), denied);
  };
  const tombstone = await db.deletionTombstone.create({ data: {
    uid: recipient.uid, resourceType: 'workspace', resourceId: recipient.workspaceId,
  } });
  try { await stale(); }
  finally { await db.deletionTombstone.delete({ where: { id: tombstone.id } }); }
  await grant(group.id, 'commenter');
  assert.equal((await list()).length, 1, 'a lower inherited capability does not answer a request');
  const matching = await grant(group.id, 'editor');
  await stale();
  await service.revokeShare(actor, group.id, matching.shares[0].id, command({}));
  assert.equal((await list()).length, 1);
  const link = await service.createLink(actor, group.id, command({ capability: 'editor', expiresInHours: 1 }));
  await service.redeemLink(recipient, command({ token: shareToken(link) }));
  await stale();
  await service.revokeLink(actor, group.id, link.link.id, command({}));
  await assert.rejects(service.detail(recipient, item.id), denied);
  await service.resolveRequest(actor, item.id, request.id, command({ decision: 'deny' }));
  assert.deepEqual(await list(), []);
});

test('opposite request decisions serialize, and identical retries cannot grant a role twice or reverse a decision', async () => {
  const { item } = await upload('inbox-race.txt', Buffer.from('race'));
  await service.requestAccess(recipient, item.id, command({ capability: 'viewer' }));
  const [request] = (await service.shares(actor, item.id)).requests;
  const decide = input => service.resolveRequest(actor, item.id, request.id, input);
  const commands = [command({ decision: 'approve' }), command({ decision: 'deny' })];
  const settled = await Promise.allSettled(commands.map(decide));
  assert.equal(settled.filter(row => row.status === 'fulfilled').length, 1);
  assert.equal(settled.find(row => row.status === 'rejected').reason.getStatus(), 404);
  const winner = settled.findIndex(row => row.status === 'fulfilled');
  const replay = await decide(commands[winner]);
  assert.deepEqual(replay.requests, []);
  assert.equal(replay.shares.length, winner === 0 ? 1 : 0);
  await assert.rejects(decide({ ...commands[winner], decision: commands[1 - winner].decision }),
    error => error.getStatus() === 409 && error.getResponse().code === 'command_conflict');
  assert.deepEqual((await service.list(actor, { view: 'requests', q: 'inbox-race' })).items, []);
  assert.equal(await readable(recipient, item.id), winner === 0);
});

test('request filtering precedes pagination and never crosses into an organization or a removed workspace', async () => {
  const uid = 'request-pages';
  await db.person.create({ data: { uid } });
  const make = async (slug, isPersonal) => ({ uid, workspaceId: (await db.workspace.create({ data: {
    uid, name: slug, slug, isPersonal,
  } })).id });
  const owner = await make('request-pages-active', true);
  const team = await make('request-pages-team', false);
  for (const who of [owner, team]) {
    await db.$executeRaw`
      WITH files AS (
        INSERT INTO workspace_items(id, owner_uid, workspace_id, kind, name, created_by, updated_by)
        SELECT gen_random_uuid(), ${uid}, ${who.workspaceId}, 'folder', 'Pending ' || lpad(i::text, 3, '0'), ${uid}, ${uid}
        FROM generate_series(1, 62) AS i RETURNING id, name
      )
      INSERT INTO workspace_file_requests(id, item_id, recipient_uid, recipient_email, capability)
      SELECT gen_random_uuid(), id, ${recipient.uid}, 'friend@example.test', 'viewer' FROM files WHERE name <> 'Pending 001'`;
  }
  const list = (who, after) => service.list(who, { view: 'requests', sort: 'name', after });
  const first = await list(owner);
  assert.equal(first.items.length, 60);
  assert.equal(first.items[0].name, 'Pending 002');
  const last = await list(owner, first.nextCursor);
  assert.deepEqual(last.items.map(row => row.name), ['Pending 062']);
  assert.equal(last.nextCursor, null);
  assert.deepEqual((await list(team)).items, []);
  const tombstone = await db.deletionTombstone.create({ data: { uid, resourceType: 'workspace', resourceId: owner.workspaceId } });
  try { await assert.rejects(list(owner), denied); }
  finally { await db.deletionTombstone.delete({ where: { id: tombstone.id } }); }
});

test('a private shortcut survives as a reference, but exposes no inaccessible target and cannot extend its permissions', async () => {
  const { item } = await upload('confidential-9372.txt', Buffer.from('original 9372'));
  const shortcut = await service.createShortcut(actor, item.id, command({ parentId: null }));
  await grant(shortcut.item.id);
  assert.equal((await service.list(recipient, { view: 'shared', q: '9372' })).items.length, 0);
  await assert.rejects(service.detail(recipient, shortcut.item.id), denied);
  await assert.rejects(service.content(recipient, item.id), denied);
  const access = await grant(item.id);
  const copy = await service.createShortcut(recipient, item.id, command({ parentId: null }));
  assert.equal(copy.item.shortcutTargetId, item.id);
  await service.revokeShare(actor, item.id, access.shares[0].id, command({}));
  assert.equal((await service.list(recipient, { view: 'home', q: '9372' })).items.length, 0);
  await assert.rejects(service.detail(recipient, copy.item.id), denied);
});

test('search text and descriptions follow the current revision after replacement, restore and duplicate, with literal filters and per-person Recent', async () => {
  const { item } = await upload('ordered-aa.txt', Buffer.from('सुबह कथन 13%_%'));
  const second = await upload('ordered-zz.txt', Buffer.from('unrelated'));
  const matches = async (q, opts = {}) => (await service.list(actor, { view: 'home', q, ...opts })).items.map(i => i.id);
  assert.deepEqual(await matches('13%_%'), [item.id]);
  assert.deepEqual(await matches('सुबह', { scope: 'name' }), []);
  assert.deepEqual(await matches('ordered-', { sort: 'name', direction: 'desc' }), [second.item.id, item.id]);
  await assert.rejects(matches('x', { scope: 'invalid' }), e => e.getStatus() === 400);
  await assert.rejects(matches('x', { direction: 'broken' }), e => e.getStatus() === 400);
  const edit = command({ description: '  तैयारी 0532   ' });
  assert.equal((await service.setDescription(actor, item.id, edit)).item.description, 'तैयारी 0532');
  assert.deepEqual(await matches('तैयारी 0532'), [item.id]);
  await assert.rejects(service.setDescription(actor, item.id, command({ description: 'X'.repeat(1001) })), e => e.getStatus() === 400);
  await upload('ordered-aa.txt', Buffer.from('समाधान 9753'), { targetItemId: item.id });
  assert.deepEqual(await matches('13%_%'), []);
  assert.deepEqual(await matches('समाधान 9753'), [item.id]);
  await service.restoreVersion(actor, item.id, 1, command({ expectedHead: 2 }));
  assert.deepEqual(await matches('13%_%'), [item.id]);
  assert.deepEqual(await matches('समाधान 9753'), []);
  const duplicate = await service.duplicateItem(actor, item.id, command({ parentId: null }));
  assert.deepEqual(await matches('13%_%', { sort: 'name' }), [duplicate.item.id, item.id]);
  const opened = command({});
  const read = await service.openItem(actor, item.id, opened);
  assert.ok(read.item.openedAt);
  assert.equal((await service.openItem(actor, item.id, opened)).item.openedAt, read.item.openedAt);
  assert.equal((await service.list(actor, { view: 'recent' })).items[0].id, item.id);
  await grant(item.id);
  assert.equal((await service.detail(recipient, item.id)).item.openedAt, null);
  await service.openItem(recipient, item.id, command({}));
  assert.equal((await service.detail(actor, item.id)).item.openedAt, read.item.openedAt);
  assert.equal((await service.list(recipient, { view: 'recent' })).items[0].id, item.id);
});

test('independently trashed branches survive restore and permanent deletion of a parent', async () => {
  const folder = await service.createFolder(actor, command({ name: 'Trash test', parentId: null }));
  const leaf = await upload('earlier-trash.txt', Buffer.from('Keep separate'), { parentId: folder.item.id });
  await service.trashItem(actor, leaf.item.id, command({}));
  const originalTrash = (await service.detail(actor, leaf.item.id)).item.trashedAt;
  await service.trashItem(actor, folder.item.id, command({}));
  await service.restoreItem(actor, folder.item.id, command({}));
  assert.equal((await service.detail(actor, leaf.item.id)).item.trashedAt, originalTrash);
  const one = await upload('one.txt', Buffer.from('one'), { parentId: folder.item.id });
  const two = await upload('two.txt', Buffer.from('two'), { parentId: folder.item.id });
  await service.trashItem(actor, folder.item.id, command({}));
  await service.restoreItem(actor, one.item.id, command({}));
  const restored = await service.detail(actor, one.item.id);
  assert.equal(restored.item.parentId, null);
  assert.equal(restored.item.trashedAt, null);
  assert.ok((await service.detail(actor, two.item.id)).item.trashedAt);
  await service.deleteItem(actor, folder.item.id, command({}));
  await assert.rejects(service.detail(actor, two.item.id), denied);
  assert.equal((await service.detail(actor, leaf.item.id)).item.trashedAt, originalTrash);
  const orphan = await service.restoreItem(actor, leaf.item.id, command({}));
  assert.equal(orphan.item.parentId, null);
  assert.deepEqual((await service.content(actor, leaf.item.id)).bytes, Buffer.from('Keep separate'));
});

const versionGuard = item => ({ expectedUpdatedAt: item.updatedAt });
const staleItem = error => error.getStatus() === 409 && error.getResponse().code === 'item_changed';
const changedCommand = error => error.getStatus() === 409 && error.getResponse().code === 'command_conflict';
const rowForTrash = async id => (await service.list(actor, { view: 'trash' })).items.find(row => row.id === id);

test('guarded trash, restore and permanent delete replay the matching command before testing the list timestamp', async () => {
  const { item } = await upload('guard-receipts.txt', Buffer.from('guarded lifecycle'));
  const { id } = item;
  const listed = (await service.list(actor, { view: 'my', q: 'guard-receipts' })).items.find(row => row.id === id);
  const trash = command({ withUndo: true, ...versionGuard(listed) });
  const runTrash = payload => service.trashItem(actor, id, payload);
  const [first, retry] = await Promise.all([runTrash(trash), runTrash(trash)]);
  assert.deepEqual(retry, first);
  assert.ok(first.trashToken);
  const trashed = await rowForTrash(id);
  assert.ok(trashed.trashedAt);
  assert.notEqual(trashed.updatedAt, listed.updatedAt);
  await assert.rejects(runTrash({ ...trash, ...versionGuard(trashed) }), changedCommand);
  await assert.rejects(runTrash(command({ commandId: trash.commandId, ...versionGuard(listed) })), changedCommand);
  await assert.rejects(runTrash(command({ commandId: trash.commandId, withUndo: true })), changedCommand);
  const restore = command({ trashToken: first.trashToken, ...versionGuard(trashed) });
  const runRestore = payload => service.restoreItem(actor, id, payload);
  const [recovered, again] = await Promise.all([runRestore(restore), runRestore(restore)]);
  assert.equal(recovered.item.trashedAt, null);
  assert.deepEqual(again, recovered);
  assert.notEqual(recovered.item.updatedAt, trashed.updatedAt);
  await assert.rejects(runRestore({ ...restore, ...versionGuard(recovered.item) }), changedCommand);
  await assert.rejects(runRestore({ ...restore, trashToken: randomUUID() }), changedCommand);
  await assert.rejects(runRestore(command({ commandId: restore.commandId, trashToken: first.trashToken })), changedCommand);
  assert.deepEqual(await runTrash(trash), first);
  assert.equal((await service.detail(actor, id)).item.trashedAt, null);
  await runTrash(command(versionGuard(recovered.item)));
  const later = await rowForTrash(id);
  assert.equal((await runRestore(restore)).item.updatedAt, later.updatedAt, 'receipt must not restore the new trash cycle');
  const erase = command(versionGuard(later));
  const runDelete = payload => service.deleteItem(actor, id, payload);
  const results = await Promise.all([runDelete(erase), runDelete(erase)]);
  assert.deepEqual(results, [{ id, deleted: true }, { id, deleted: true }]);
  assert.deepEqual(await runDelete(erase), results[0]);
  await assert.rejects(runDelete({ ...erase, ...versionGuard(trashed) }), changedCommand);
  await assert.rejects(runDelete(command({ commandId: erase.commandId })), changedCommand);
  await assert.rejects(service.detail(actor, id), denied);
});

test('guarded lifecycle operations reject stale edits, restores and a second trash cycle without erasing the newer bytes', async () => {
  const { item } = await upload('guarded-edit.txt', Buffer.from('initial version'));
  const { id } = item;
  const otherSession = { ...actor };
  const direct = await grant(id, 'editor');
  await upload('guarded-edit.txt', Buffer.from('newer version'), { targetItemId: id });
  await assert.rejects(service.trashItem(actor, id, command(versionGuard(item))), staleItem);
  const edited = (await service.detail(actor, id)).item;
  await assert.rejects(service.trashItem(recipient, id, command(versionGuard(edited))), denied);
  await service.revokeShare(actor, id, direct.shares[0].id, command({}));
  const first = await service.trashItem(actor, id, command({ ...versionGuard(edited), withUndo: true }));
  const old = await rowForTrash(id);
  const retryRestore = () => service.restoreItem(actor, id, command(versionGuard(old)));
  const retryDelete = () => service.deleteItem(actor, id, command(versionGuard(old)));
  const active = await service.restoreItem(otherSession, id, command(versionGuard(old)));
  await assert.rejects(retryRestore(), staleItem);
  await assert.rejects(retryDelete(), staleItem);
  const later = await service.trashItem(otherSession, id, command({ withUndo: true, ...versionGuard(active.item) }));
  const current = await rowForTrash(id);
  assert.notEqual(current.updatedAt, old.updatedAt);
  assert.notEqual(later.trashToken, first.trashToken);
  await assert.rejects(retryRestore(), staleItem);
  await assert.rejects(retryDelete(), staleItem);
  await assert.rejects(service.restoreItem(actor, id, command({ ...versionGuard(old), trashToken: later.trashToken })), staleItem);
  await assert.rejects(service.restoreItem(actor, id, command({ ...versionGuard(current), trashToken: first.trashToken })), staleItem);
  await assert.rejects(service.deleteItem(actor, id, command({ ...versionGuard(current), trashToken: later.trashToken })),
    e => e.getStatus() === 400);
  assert.deepEqual(await rowForTrash(id), current);
  const restored = await service.restoreItem(actor, id, command(versionGuard(current)));
  assert.equal(restored.item.trashedAt, null);
  assert.deepEqual((await service.content(actor, id)).bytes, Buffer.from('newer version'));
});

test('guarded child actions detect detachment from a deleted parent, including when a stored timestamp is ahead of the clock', async () => {
  const parent = (await service.createFolder(actor, command({ name: 'Later trash', parentId: null }))).item;
  const { item } = await upload('guarded-child.txt', Buffer.from('keep separate'), { parentId: parent.id });
  await db.$executeRaw`UPDATE workspace_items SET updated_at = clock_timestamp() + interval '5 seconds' WHERE id = ${item.id}::uuid`;
  const before = (await service.detail(actor, item.id)).item;
  await service.trashItem(actor, item.id, command(versionGuard(before)));
  const independent = await rowForTrash(item.id);
  assert.ok(independent.updatedAt > before.updatedAt);
  await service.trashItem(actor, parent.id, command(versionGuard(parent)));
  await service.deleteItem(actor, parent.id, command(versionGuard(await rowForTrash(parent.id))));
  const detached = await rowForTrash(item.id);
  assert.equal(detached.parentId, null);
  assert.equal(detached.trashedAt, independent.trashedAt);
  assert.ok(detached.updatedAt > independent.updatedAt);
  await assert.rejects(service.restoreItem(actor, item.id, command(versionGuard(independent))), staleItem);
  await assert.rejects(service.deleteItem(actor, item.id, command(versionGuard(independent))), staleItem);
  const restored = await service.restoreItem(actor, item.id, command(versionGuard(detached)));
  assert.ok(restored.item.updatedAt > detached.updatedAt);
  assert.deepEqual((await service.content(actor, item.id)).bytes, Buffer.from('keep separate'));
});

test('simultaneous star retries converge, respect newer choices and recheck access after revocation', async () => {
  const { item } = await upload('star-retries.txt', Buffer.from('personal choice'));
  const grantResult = await grant(item.id);
  const star = command({ starred: true });
  const run = payload => service.starItem(recipient, item.id, payload);
  const attempts = await Promise.all([run(star), run(star), run(star)]);
  assert.ok(attempts.every(row => row.item.starred));
  assert.equal((await service.detail(actor, item.id)).item.starred, false);
  await assert.rejects(run({ ...star, starred: false }), changedCommand);
  const next = command({ starred: false });
  assert.equal((await run(next)).item.starred, false);
  assert.equal((await run(star)).item.starred, false);
  assert.equal((await service.detail(recipient, item.id)).item.starred, false);
  assert.equal((await service.detail(actor, item.id)).item.updatedAt, item.updatedAt);
  await service.revokeShare(actor, item.id, grantResult.shares[0].id, command({}));
  await assert.rejects(run(star), denied);
  await assert.rejects(run(next), denied);
});

test('a competing replacement conflicts and an editor must remain authorized through finalization', async () => {
  const { item } = await upload('shared-edit.txt', Buffer.from('first draft'));
  const changed = e => e.getStatus() === 409 && e.getResponse().code === 'version_conflict';
  async function begin(who, revision, text) {
    const bytes = Buffer.from(text);
    const session = await service.beginUpload(who, command({ name: 'shared-edit.txt', declaredType: 'text/plain',
      expectedDigest: digest(bytes), declaredSize: bytes.length, parentId: null, targetItemId: item.id, expectedRevision: revision }));
    await service.appendUpload(who, session.uploadId, 0, bytes);
    return session.uploadId;
  }
  await grant(item.id, 'commenter');
  await assert.rejects(begin(recipient, 1, 'forbidden'), denied);
  await grant(item.id, 'editor');
  const first = await begin(recipient, 1, 'shared version two');
  const second = await begin(actor, 1, 'stale version two');
  const finish = command({});
  assert.equal((await service.completeUpload(recipient, first, finish)).item.revision, 2);
  await assert.rejects(service.completeUpload(actor, second, command({})), changed);
  await assert.rejects(begin(actor, 1, 'stale start'), changed);
  assert.deepEqual((await service.content(actor, item.id)).bytes, Buffer.from('shared version two'));
  const third = await begin(recipient, 2, 'late update');
  const reduced = await grant(item.id, 'viewer');
  await assert.rejects(service.completeUpload(recipient, third, command({})), denied);
  const replay = await service.completeUpload(recipient, first, finish);
  assert.equal(replay.item.capability, 'viewer');
  assert.equal(replay.versions.length, 0);
  await service.revokeShare(actor, item.id, reduced.shares[0].id, command({}));
  await assert.rejects(service.completeUpload(recipient, first, finish), denied);
  const current = await service.detail(actor, item.id);
  assert.equal(current.item.revision, 2);
  assert.equal(current.versions.length, 2);
});

test('content is reauthorized after object reads and a prior role cannot survive a workspace tombstone', async () => {
  const { item } = await upload('read-again.txt', Buffer.from('authorized data'));
  const access = await grant(item.id);
  const storage = service.storage;
  const original = storage.read.bind(storage);
  storage.read = async (...args) => {
    const current = await original(...args);
    await service.revokeShare(actor, item.id, access.shares[0].id, command({}));
    return current;
  };
  try { await assert.rejects(service.content(recipient, item.id), denied); }
  finally { storage.read = original; }
  await grant(item.id);
  const tombstone = await db.deletionTombstone.create({ data: {
    uid: actor.uid, resourceType: 'workspace', resourceId: actor.workspaceId,
  } });
  try {
    await assert.rejects(service.detail(recipient, item.id), denied);
    await assert.rejects(service.content(actor, item.id), denied);
    assert.equal(await readable(recipient, item.id), false);
    assert.deepEqual((await service.list(recipient, { view: 'shared', q: 'read-again' })).items, []);
  } finally {
    await db.deletionTombstone.delete({ where: { id: tombstone.id } });
  }
});

test('an active organization member can only see organization records inside that workspace and loses access on removal', async () => {
  const organization = await db.workspace.create({ data: {
    uid: actor.uid, name: 'School test', slug: 'school-access-01', isPersonal: false,
  } });
  const owner = { uid: actor.uid, workspaceId: organization.id };
  const member = { uid: recipient.uid, workspaceId: organization.id };
  const membership = await db.workspaceMembership.create({ data: {
    id: randomUUID(), uid: recipient.uid, workspaceId: organization.id, role: 'MEMBER', source: 'test',
  } });
  const root = await service.createFolder(owner, command({ name: 'School memos', parentId: null }));
  assert.equal(root.capabilities.share, false);
  const personal = await upload('personal-only.txt', Buffer.from('personal'));
  await grant(personal.item.id);
  await assert.rejects(service.detail(member, personal.item.id), denied);
  await assert.rejects(service.detail(recipient, root.item.id), denied);
  assert.equal((await service.detail(member, root.item.id)).item.capability, 'editor');
  assert.equal((await service.list(member, { view: 'home' })).items.every(row => row.workspaceId === organization.id), true);
  await assert.rejects(service.addShare(owner, root.item.id, command({ email: 'friend@example.test', capability: 'editor' })), denied);
  await assert.rejects(service.createLink(owner, root.item.id, command({ capability: 'viewer', expiresInHours: 1 })), denied);
  await db.workspaceMembership.delete({ where: { id: membership.id } });
  await assert.rejects(service.detail(member, root.item.id), denied);
  await assert.rejects(service.starItem(member, root.item.id, command({ starred: true })), denied);
  await assert.rejects(service.addComment(member, root.item.id, command({ body: 'stale' })), denied);
  await assert.rejects(service.detail(member, personal.item.id), denied);
  assert.equal((await service.detail(recipient, personal.item.id)).item.capability, 'viewer');
});

test('an identified minor requires a direct grant and active teacher enrollment. Bearer links do not confer access', async () => {
  const { item } = await upload('class-bound.txt', Buffer.from('topic'));
  const link = await service.createLink(actor, item.id, command({ capability: 'viewer', expiresInHours: 1 }));
  const classId = randomUUID();
  await db.$executeRaw`
    INSERT INTO admission_assurances(uid,classification,"reviewerUid","evidenceRef",policy,"issuedAt","expiresAt",revision)
    VALUES (${recipient.uid},'minor','test-reviewer','proof_0000000000000000','admission-all-ages-v1',CURRENT_TIMESTAMP,
            CURRENT_TIMESTAMP + interval '1 day',1)`;
  try {
    await assert.rejects(grant(item.id), denied);
    await db.$executeRaw`
      INSERT INTO classrooms(id,workspace_id,teacher_uid,name,subject,join_code)
      VALUES (${classId}::uuid,${actor.workspaceId},${actor.uid},'Class 9','Algebra','24781234')`;
    await db.$executeRaw`
      INSERT INTO classroom_enrollments(id,classroom_id,learner_uid,learner_workspace_id,learner_name)
      VALUES (${randomUUID()}::uuid,${classId}::uuid,${recipient.uid},${recipient.workspaceId},'Synthetic learner')`;
    await assert.rejects(service.redeemLink(recipient, command({ token: shareToken(link) })), denied);
    assert.equal(await readable(recipient, item.id), false);
    await grant(item.id);
    assert.equal(await readable(recipient, item.id), true);
    assert.equal((await service.detail(recipient, item.id)).item.capability, 'viewer');
    await db.$executeRaw`UPDATE classroom_teacher_approvals SET revoked_at=now() WHERE uid=${actor.uid}`;
    try {
      await assert.rejects(service.detail(recipient, item.id), denied);
      await assert.rejects(service.content(recipient, item.id), denied);
    } finally {
      await db.$executeRaw`UPDATE classroom_teacher_approvals SET revoked_at=NULL WHERE uid=${actor.uid}`;
    }
    assert.equal(await readable(recipient, item.id), true);
    await db.$executeRaw`UPDATE classroom_enrollments SET revoked_at = CURRENT_TIMESTAMP WHERE classroom_id = ${classId}::uuid`;
    await assert.rejects(service.detail(recipient, item.id), denied);
    await assert.rejects(service.content(recipient, item.id), denied);
    assert.equal(await readable(recipient, item.id), false);
    const [suspended] = (await service.shares(actor, item.id)).shares;
    assert.equal(suspended.active, false);
    assert.equal(suspended.effectiveCapability, null);
    assert.equal((await service.revokeShare(actor, item.id, suspended.id, command({}))).shares.length, 0);
  } finally {
    await db.$executeRaw`DELETE FROM classrooms WHERE id = ${classId}::uuid`;
    await db.$executeRaw`DELETE FROM admission_assurances WHERE uid = ${recipient.uid}`;
  }
});

test('local audio and video previews recognize bounded containers, reject mismatches, and retain exact bytes', async () => {
  const wav = Buffer.from('524946462600000057415645666d74201000000001000100401f0000401f00000100080064617461020000008080', 'hex');
  const mp3 = Buffer.concat([Buffer.from('fffb9000', 'hex'), Buffer.alloc(413)]);
  const mp4 = Buffer.from('000000106674797069736f6d00000001000000096d64617400000000096d6f6f7600', 'hex');
  const webm = Buffer.from('1a45dfa3874282847765626d18538067880000000000000000', 'hex');
  for (const [extension, previewKind, bytes] of [['wav','audio',wav],['mp3','audio',mp3],['mp4','video',mp4],['webm','video',webm]]) {
    const { item } = await upload('sample.' + extension, bytes);
    assert.equal(item.previewKind, previewKind);
    const saved = await service.content(actor, item.id);
    assert.equal(saved.inline, true);
    assert.deepEqual(saved.bytes, bytes);
    assert.ok((await service.list(actor, { type: previewKind })).items.some(row => row.id === item.id));
    await assert.rejects(upload('bad.' + extension, bytes.subarray(0, 10)), e => e.getStatus() === 400);
  }
});

test('Storage includes nested originals and retained history exactly once per item, excludes incoming, and separates Trash', async () => {
  const usage = async () => (await service.list(actor, { view: 'storage' })).usage;
  const before = await usage();
  const folder = await service.createFolder(actor, command({ name: 'Storage scopes', parentId: null }));
  const large = Buffer.from('long previous revision of this file');
  const small = Buffer.from('new');
  const first = await upload('meter-a.txt', large, { parentId: folder.item.id });
  const id = first.item.id;
  await upload('meter-a.txt', small, { targetItemId: id });
  const copy = await service.duplicateItem(actor, id, command({ parentId: null }));
  const total = small.length * 2 + large.length;
  const report = await service.list(actor, { view: 'storage', q: 'meter-a' });
  assert.equal(report.sort, 'size');
  assert.equal(report.direction, 'desc');
  assert.deepEqual(report.items.map(row => row.id), [id, copy.item.id]);
  assert.equal(report.items[0].retainedBytes, small.length + large.length);
  assert.equal(report.items[0].sizeBytes, small.length);
  assert.equal(report.items[1].retainedBytes, small.length);
  assert.equal(report.usage.usedBytes, before.usedBytes + total);
  assert.equal(report.usage.historyBytes, before.historyBytes + large.length);
  assert.equal(report.usage.currentBytes, before.currentBytes + small.length * 2);
  await grant(id);
  assert.deepEqual((await service.list(recipient, { view: 'storage', q: 'meter-a' })).items, []);
  await assert.rejects(service.list(actor, { view: 'storage', parentId: folder.item.id }), e => e.getStatus() === 400);
  await service.restoreVersion(actor, id, '1', command({ expectedHead: 2 }));
  await service.restoreVersion(actor, id, '2', command({ expectedHead: 3 }));
  assert.deepEqual(await usage(), report.usage);
  await service.trashItem(actor, folder.item.id, command({}));
  await service.trashItem(actor, copy.item.id, command({}));
  const trashed = await usage();
  assert.equal(trashed.usedBytes, report.usage.usedBytes);
  assert.equal(trashed.trashBytes, before.trashBytes + total);
  assert.equal(trashed.historyBytes, before.historyBytes);
  assert.equal(trashed.currentBytes + trashed.trashBytes + trashed.historyBytes, trashed.usedBytes);
  await db.$executeRaw`UPDATE workspace_items SET updated_at = CURRENT_TIMESTAMP + interval '1 day'
    WHERE id = ${folder.item.id}::uuid`;
  const bin = await service.list(actor, { view: 'trash', sort: 'updated', direction: 'desc' });
  const order = bin.items.filter(row => [folder.item.id, copy.item.id].includes(row.id)).map(row => row.id);
  assert.deepEqual(order, [copy.item.id, folder.item.id]);
  await service.deleteItem(actor, folder.item.id, command({}));
  assert.equal((await usage()).usedBytes, before.usedBytes + small.length);
  await service.deleteItem(actor, copy.item.id, command({}));
  assert.deepEqual(await usage(), before);
});

test('replacing an owned or shared file cannot subtract bytes still retained by an earlier version', async () => {
  const bytes = Buffer.from('old version near quota');
  const item = (await upload('storage-limit.txt', bytes)).item;
  await grant(item.id, 'editor');
  const newer = Buffer.from('newer');
  const begin = () => service.beginUpload(recipient, { ...draft('storage-limit.txt', newer), targetItemId: item.id });
  const pending = await begin();
  await service.appendUpload(recipient, pending.uploadId, 0, newer);
  const { usedBytes, limitBytes } = (await service.list(actor, { view: 'storage' })).usage;
  const padding = randomUUID(), deniedQuota = e => e.getStatus() === 409 && e.getResponse().code === 'storage_quota';
  await db.$executeRaw`INSERT INTO workspace_items(id, owner_uid, workspace_id, kind, name, size_bytes, created_by, updated_by)
    VALUES (${padding}::uuid, ${actor.uid}, ${actor.workspaceId}, 'file', 'meter-padding', ${limitBytes - usedBytes}, ${actor.uid}, ${actor.uid})`;
  try {
    await assert.rejects(begin(), deniedQuota);
    await assert.rejects(service.completeUpload(recipient, pending.uploadId, command({})), deniedQuota);
    assert.deepEqual((await service.content(actor, item.id)).bytes, bytes);
    const restored = await service.restoreVersion(actor, item.id, '1', command({ expectedHead: 1 }));
    assert.equal(restored.item.revision, 2);
    assert.equal((await service.list(actor, { view: 'storage' })).usage.usedBytes, limitBytes);
  } finally {
    await db.$executeRaw`DELETE FROM workspace_items WHERE id = ${padding}::uuid`;
    await service.cancelUpload(recipient, pending.uploadId, command({}));
  }
});

const localBytes = data => {
  const hash = digest(data);
  return readFile(join(storageRoot, 'objects', hash.slice(0, 2), hash));
};
const notOnDisk = error => error.code === 'ENOENT';
const partBytes = id => readFile(join(storageRoot, 'uploads', id + '.part'));
const cleanupFor = async data => db.$queryRaw`
  SELECT id, attempts, available_at FROM workspace_file_cleanup WHERE digest = ${digest(data)} AND action = 'original'`;

test('permanent deletion retires only the final reference, counting copies, separate Trash and old versions in other workspaces', async () => {
  const a = Buffer.from('cleanup retained by a different account');
  const b = Buffer.from('cleanup newer original');
  const nested = await service.createFolder(actor, command({ name: 'Storage recovery', parentId: null }));
  const original = await upload('reference-a.txt', a, { parentId: nested.item.id });
  await grant(original.item.id);
  const copied = await service.duplicateItem(recipient, original.item.id, command({ parentId: null }));
  await service.trashItem(recipient, copied.item.id, command({}));
  await upload('reference-b.txt', b, { targetItemId: original.item.id });

  const temp = await upload('transient-reference.txt', a);
  await service.trashItem(actor, temp.item.id, command({}));
  await service.deleteItem(actor, temp.item.id, command({}));
  assert.deepEqual(await localBytes(a), a);
  assert.deepEqual((await service.content(actor, original.item.id, 1)).bytes, a);

  await service.trashItem(actor, nested.item.id, command({}));
  await service.deleteItem(actor, nested.item.id, command({}));
  await assert.rejects(localBytes(b), notOnDisk);
  assert.deepEqual(await localBytes(a), a);
  await service.restoreItem(recipient, copied.item.id, command({}));
  assert.deepEqual((await service.content(recipient, copied.item.id)).bytes, a);
  await service.trashItem(recipient, copied.item.id, command({}));
  await service.deleteItem(recipient, copied.item.id, command({}));
  await assert.rejects(localBytes(a), notOnDisk);
  assert.equal((await cleanupFor(a)).length, 0);
});

test('a rejected publication discards unreferenced bytes and parts while preserving the terminal upload receipt', async () => {
  const bytes = Buffer.from('cancel after provider receipt without copies');
  const { uploadId } = await service.beginUpload(actor, draft('interrupted.txt', bytes));
  await service.appendUpload(actor, uploadId, 0, bytes);
  const storage = service.storage;
  const promote = storage.promote.bind(storage);
  storage.promote = async (...args) => {
    const result = await promote(...args);
    assert.deepEqual(await localBytes(bytes), bytes);
    assert.equal((await cleanupFor(bytes)).length, 1, 'cleanup evidence exists before SQL publication');
    await service.cancelUpload(actor, uploadId, command({}));
    return result;
  };
  try {
    await assert.rejects(service.completeUpload(actor, uploadId, command({})), e => e.getResponse().code === 'upload_state');
  } finally { storage.promote = promote; }
  assert.equal((await service.uploadProgress(actor, uploadId)).state, 'cancelled');
  await assert.rejects(partBytes(uploadId), notOnDisk);
  await assert.rejects(localBytes(bytes), notOnDisk);
  assert.equal((await cleanupFor(bytes)).length, 0);
});

test('a lost promotion acknowledgement remains retryable, then expiry reclaims both private parts and abandoned original', async () => {
  const bytes = Buffer.from('opaque original prior to simulated provider disconnect');
  const { uploadId } = await service.beginUpload(actor, draft('uncertain.txt', bytes));
  await service.appendUpload(actor, uploadId, 0, bytes);
  const storage = service.storage, promote = storage.promote.bind(storage);
  storage.promote = async (...args) => {
    await promote(...args);
    throw Error('fixture: provider response lost');
  };
  try {
    await assert.rejects(service.completeUpload(actor, uploadId, command({})), e => e.getStatus() === 503);
  } finally { storage.promote = promote; }
  assert.equal((await service.uploadProgress(actor, uploadId)).state, 'uploading');
  assert.deepEqual(await partBytes(uploadId), bytes);
  assert.deepEqual(await localBytes(bytes), bytes);
  await db.$executeRaw`UPDATE workspace_file_cleanup SET available_at = CURRENT_TIMESTAMP WHERE upload_id = ${uploadId}::uuid`;
  await service.recoverStorage();
  assert.deepEqual(await localBytes(bytes), bytes, 'the pending retry blocks premature retirement');
  await db.$executeRaw`UPDATE workspace_file_uploads SET expires_at = CURRENT_TIMESTAMP - interval '1 minute' WHERE id = ${uploadId}::uuid`;
  await db.$executeRaw`UPDATE workspace_file_cleanup SET available_at = CURRENT_TIMESTAMP WHERE upload_id = ${uploadId}::uuid`;
  const next = await service.beginUpload(actor, draft('next-attempt.txt', Buffer.from('separate bytes')));
  await assert.rejects(partBytes(uploadId), notOnDisk);
  await assert.rejects(localBytes(bytes), notOnDisk);
  await service.cancelUpload(actor, next.uploadId, command({}));
});

test('failed private cleanup remains retryable, and a new reference prevents a stale retry from removing reused bytes', async () => {
  const bytes = Buffer.from('storage removal interrupted');
  const file = await upload('unavailable-store.txt', bytes);
  const storage = service.storage, remove = storage.remove.bind(storage);
  storage.remove = async () => { throw Error('fixture: disk temporarily unavailable'); };
  try {
    await service.trashItem(actor, file.item.id, command({}));
    const result = await service.deleteItem(actor, file.item.id, command({}));
    assert.equal(result.deleted, true);
  } finally { storage.remove = remove; }
  assert.deepEqual(await localBytes(bytes), bytes);
  const [job] = await cleanupFor(bytes);
  assert.equal(job.attempts, 1);
  const recovered = await upload('another-copy.txt', bytes);
  await db.$executeRaw`UPDATE workspace_file_cleanup SET available_at = CURRENT_TIMESTAMP WHERE id = ${job.id}::uuid`;
  await service.recoverStorage();
  assert.deepEqual((await service.content(actor, recovered.item.id)).bytes, bytes);
  assert.equal((await cleanupFor(bytes)).length, 0);
  await service.trashItem(actor, recovered.item.id, command({}));
  await service.deleteItem(actor, recovered.item.id, command({}));
  await assert.rejects(localBytes(bytes), notOnDisk);
});

test('copying into a shared branch checks inherited exposure and the reviewed source before any writes, with safe retries', async () => {
  const source = (await upload('copy-review.txt', Buffer.from('owner answer key'))).item;
  const root = (await service.createFolder(actor, command({ name: 'Copy audience', parentId: null }))).item;
  const dest = (await service.createFolder(actor, command({ name: 'Shared child', parentId: root.id }))).item;
  const audience = async () => (await service.folders(actor)).items.find(row => row.id === dest.id).audience?.fingerprint ?? null;
  const copy = input => service.duplicateItem(actor, source.id, input);
  const reviewed = (fingerprint, item = source) => command({ parentId: dest.id, expectedUpdatedAt: item.updatedAt, audience: fingerprint });
  const conflict = code => error => error.getStatus() === 409 && error.getResponse().code === code;
  const exposure = conflict('audience_changed');
  const destination = () => service.list(actor, { view: 'my', parentId: dest.id });
  const originalUsage = (await destination()).usage;
  const before = reviewed(await audience());
  await grant(root.id, 'viewer');
  await assert.rejects(copy(command({ parentId: dest.id })), exposure);
  await assert.rejects(copy(before), exposure);
  const initial = await audience();
  const roleChange = await grant(root.id, 'commenter');
  await assert.rejects(copy(reviewed(initial)), exposure);
  const latest = await audience();
  assert.notEqual(initial, latest);
  const renamed = (await service.renameItem(actor, source.id, command({ name: 'Reviewed practice.txt' }))).item;
  await assert.rejects(copy(reviewed(latest)), conflict('item_changed'));
  await assert.rejects(service.duplicateItem(recipient, source.id, reviewed(latest, renamed)), denied);
  assert.deepEqual((await destination()).items, []);
  assert.deepEqual((await destination()).usage, originalUsage);
  await assert.rejects(service.detail(recipient, source.id), denied);

  const approved = reviewed(latest, renamed);
  const copies = await Promise.all([copy(approved), copy(approved)]);
  const copied = copies[0].item;
  assert.equal(copies[1].item.id, copied.id);
  assert.equal(copied.parentId, dest.id);
  assert.equal((await service.detail(recipient, copied.id)).item.capability, 'commenter');
  assert.deepEqual((await service.content(recipient, copied.id)).bytes, Buffer.from('owner answer key'));
  await assert.rejects(service.detail(recipient, source.id), denied);
  await assert.rejects(copy({ ...approved, audience: null }), conflict('command_conflict'));
  await service.revokeShare(actor, root.id, roleChange.shares[0].id, command({}));
  const changed = (await service.renameItem(actor, source.id, command({ name: 'More recent.txt' }))).item;
  assert.equal((await copy(approved)).item.id, copied.id);
  assert.equal((await destination()).items.length, 1);
  await assert.rejects(service.detail(recipient, copied.id), denied);
  await assert.rejects(copy(reviewed(latest, changed)), exposure);
  await assert.rejects(copy(command({ parentId: null, expectedUpdatedAt: changed.updatedAt, audience: latest })), exposure);
  const oldClient = command({ parentId: dest.id });
  const privateCopy = await copy(oldClient);
  assert.equal((await copy(oldClient)).item.id, privateCopy.item.id);
});

test('reviewed folder copies reject cycles, stale link permissions, inaccessible sources and foreign destinations', async () => {
  const source = (await service.createFolder(actor, command({ name: 'Folder to copy', parentId: null }))).item;
  const child = (await service.createFolder(actor, command({ name: 'Child', parentId: source.id }))).item;
  const leaf = (await service.createFolder(actor, command({ name: 'Grandchild', parentId: child.id }))).item;
  const dest = (await service.createFolder(recipient, command({ name: 'My destination', parentId: null }))).item;
  const cycle = e => e.getStatus() === 409 && e.getResponse().code === 'folder_cycle';
  for (const parentId of [source.id, child.id, leaf.id]) {
    await assert.rejects(service.duplicateItem(actor, source.id, command({ parentId })), cycle);
  }
  const direct = await grant(source.id, 'editor');
  await assert.rejects(service.duplicateItem(recipient, source.id, command({ parentId: child.id })), denied);
  const link = await service.createLink(recipient, dest.id, command({ capability: 'viewer', expiresInHours: 1 }));
  const picker = async () => (await service.folders(recipient)).items.find(row => row.id === dest.id).audience;
  const reviewed = command({ parentId: dest.id, expectedUpdatedAt: source.updatedAt, audience: (await picker()).fingerprint });
  const exposure = e => e.getStatus() === 409 && e.getResponse().code === 'audience_changed';
  const copy = input => service.duplicateItem(recipient, source.id, input);
  await assert.rejects(copy(command({ parentId: dest.id })), exposure);
  await service.revokeLink(recipient, dest.id, link.link.id, command({}));
  await assert.rejects(copy(reviewed), exposure);
  const approved = command({ parentId: dest.id, expectedUpdatedAt: source.updatedAt, audience: null });
  const result = await copy(approved);
  assert.equal(result.item.parentId, dest.id);
  assert.equal((await service.children(recipient, result.item.id, {})).items[0].name, child.name);
  await service.revokeShare(actor, source.id, direct.shares[0].id, command({}));
  await assert.rejects(copy(approved), denied);
  await assert.rejects(copy(command({ parentId: dest.id })), denied);
  assert.equal((await service.children(recipient, dest.id, {})).items.length, 1);
});

test('moving into a shared branch needs the reviewed audience and stale undo never overwrites another action', async () => {
  const { item } = await upload('private-practice.txt', Buffer.from('practice'));
  const parent = (await service.createFolder(actor, command({ name: 'Shared subject', parentId: null }))).item;
  const nested = (await service.createFolder(actor, command({ name: 'Lesson one', parentId: parent.id }))).item;
  const picker = async () => (await service.folders(actor)).items.find(folder => folder.id === nested.id).audience;
  const stale = error => error.getResponse().code === 'item_changed';
  const exposure = error => error.getResponse().code === 'audience_changed';
  assert.equal(await picker(), null);
  await grant(parent.id);
  const initial = await picker();
  assert.deepEqual([initial.people, initial.links, initial.role], [1, 0, 'viewer']);
  assert.equal(JSON.stringify(initial).includes('friend'), false);
  const move = token => service.moveItem(actor, item.id, command({ parentId: nested.id, expectedUpdatedAt: item.updatedAt, audience: token }));
  await assert.rejects(move(null), exposure);
  await grant(parent.id, 'editor');
  await assert.rejects(move(initial.fingerprint), exposure);
  await assert.rejects(service.detail(recipient, item.id), denied);
  await assert.rejects(move((await picker()).fingerprint), exposure);
  const reviewed = await service.moveReview(actor, item.id, { parentId: nested.id });
  const moved = await service.moveItem(actor, item.id, moveCommand(reviewed));
  assert.equal((await service.detail(recipient, item.id)).item.capability, 'editor');
  const later = await service.renameItem(recipient, item.id, command({ name: 'Later name' }));
  await assert.rejects(service.moveItem(actor, item.id, command({ parentId: null, expectedUpdatedAt: moved.item.updatedAt, audience: null })), stale);
  await assert.rejects(service.renameItem(actor, item.id, command({ name: 'Lost edit', expectedUpdatedAt: moved.item.updatedAt })), stale);
  assert.equal((await service.detail(actor, item.id)).item.name, later.item.name);
  const first = await service.trashItem(actor, item.id, command({ withUndo: true }));
  assert.ok(first.trashToken);
  await service.restoreItem(actor, item.id, command({ trashToken: first.trashToken }));
  await service.trashItem(actor, item.id, command({}));
  await assert.rejects(service.restoreItem(actor, item.id, command({ trashToken: first.trashToken })), stale);
});

const moveFolder = async (name, parentId = null, who = actor) =>
  (await service.createFolder(who, command({ name, parentId }))).item;
const moveTo = (item, destination = null) =>
  service.moveReview(actor, item.id, destination ? { parentId: destination.id } : {});
const commitMove = (item, review) => service.moveItem(actor, item.id, moveCommand(review));

test('move review uses strongest inherited and retained direct roles per live descendant and blocks stale undo', async () => {
  const old = await moveFolder('Existing audience');
  const next = await moveFolder('New audience');
  const folder = await moveFolder('Move with nested material', old.id);
  const nested = await moveFolder('Private title', folder.id);
  const { item } = await upload('private-name.txt', Buffer.from('private body'), { parentId: nested.id });
  const hidden = await moveFolder('Already removed', nested.id);
  await service.trashItem(actor, hidden.id, command({}));
  await grant(old.id, 'editor');
  await grant(next.id, 'viewer');
  await grant(item.id, 'commenter');
  const review = await moveTo(folder, next);
  assert.equal(review.itemCount, 3);
  assert.equal(review.expectedUpdatedAt, folder.updatedAt);
  assert.equal(review.itemId, folder.id);
  assert.equal(review.parentId, next.id);
  assert.match(review.sourceAudience, /^[a-f0-9]{64}$/);
  assert.doesNotMatch(JSON.stringify(review), /private-name|Private title|private body|recipient_uid|item_id|Existing audience/);
  assert.deepEqual(review.people, [
    { recipientEmail: 'friend@example.test', before: 'editor', after: 'commenter', direct: true, viaLink: false,
      itemCount: 1, includesRoot: false },
    { recipientEmail: 'friend@example.test', before: 'editor', after: 'viewer', direct: false, viaLink: false,
      itemCount: 2, includesRoot: true },
  ]);
  await assert.rejects(commitMove(folder, { ...review, parentId: null, audience: null }), changedAudience);
  await assert.rejects(commitMove(folder, { ...review, audience: null }), changedAudience);
  await assert.rejects(commitMove(folder, { ...review, sourceAudience: '0'.repeat(64) }), changedAudience);
  assert.equal((await service.detail(recipient, item.id)).item.capability, 'editor');
  const transfer = moveCommand(review);
  const moved = await service.moveItem(actor, folder.id, transfer);
  assert.equal(moved.item.parentId, next.id);
  assert.equal((await service.detail(recipient, item.id)).item.capability, 'commenter');
  assert.equal((await service.detail(recipient, nested.id)).item.capability, 'viewer');
  assert.equal((await service.detail(recipient, folder.id)).item.capability, 'viewer');
  const undo = await moveTo(folder, old);
  await grant(item.id, 'viewer');
  await assert.rejects(commitMove(folder, undo), changedAudience);
  await grant(old.id, 'commenter');
  await assert.rejects(commitMove(folder, undo), changedAudience);
  assert.equal((await service.moveItem(actor, folder.id, transfer)).item.updatedAt, moved.item.updatedAt);
  await assert.rejects(service.moveItem(actor, folder.id, { ...transfer, sourceAudience: undo.sourceAudience }),
    error => error.getResponse().code === 'command_conflict');
  const latest = await moveTo(folder, old);
  assert.equal((await commitMove(folder, latest)).item.parentId, old.id);
  assert.equal((await service.detail(recipient, item.id)).item.capability, 'commenter');
  assert.equal((await service.moveItem(actor, folder.id, transfer)).item.parentId, old.id);
});

test('move review distinguishes unredeemed, inherited, direct, common, revoked and expired links', async () => {
  const common = await moveFolder('Common ancestor');
  const source = await moveFolder('Source branch', common.id);
  const target = await moveFolder('Target branch', common.id);
  const { item } = await upload('move-link.txt', Buffer.from('links'), { parentId: source.id });
  const issue = (folder, capability) => service.createLink(actor, folder.id, command({ capability, expiresInHours: 24 }));
  await issue(common, 'viewer');
  const own = await issue(item, 'commenter');
  const lost = await issue(source, 'editor');
  const gained = await issue(target, 'viewer');
  await service.redeemLink(recipient, command({ token: shareToken(lost) }));
  await grant(item.id);
  const initial = await moveTo(item, target);
  assert.deepEqual(initial.links, { before: 3, after: 3, gained: 1, lost: 1, retained: 2 });
  assert.deepEqual(initial.people, [{ recipientEmail: 'friend@example.test', before: 'editor', after: 'viewer',
    direct: true, viaLink: true, itemCount: 1, includesRoot: true }]);
  assert.ok(!JSON.stringify(initial).includes(shareToken(lost)));
  assert.ok(!JSON.stringify(initial).includes(gained.link.id));
  await service.redeemLink(recipient, command({ token: shareToken(gained) }));
  const second = await moveTo(item, target);
  assert.equal(second.audience, (await service.folders(actor)).items.find(row => row.id === target.id).audience.fingerprint);
  await assert.rejects(commitMove(item, initial), changedAudience);
  await service.revokeLink(actor, source.id, lost.link.id, command({}));
  await assert.rejects(commitMove(item, second), changedAudience);
  const afterRevoke = await moveTo(item, target);
  assert.deepEqual(afterRevoke.links, { before: 2, after: 3, gained: 1, lost: 0, retained: 2 });
  assert.equal(afterRevoke.people[0].before, 'viewer');
  await db.$executeRaw`UPDATE workspace_item_links SET expires_at = clock_timestamp() - interval '1 minute'
    WHERE id = ${own.link.id}::uuid`;
  await assert.rejects(commitMove(item, afterRevoke), changedAudience);
  const latest = await moveTo(item, target);
  assert.deepEqual(latest.links, { before: 1, after: 2, gained: 1, lost: 0, retained: 1 });
  await commitMove(item, latest);
  const toRoot = await moveTo(item);
  assert.deepEqual(toRoot.links, { before: 2, after: 0, gained: 0, lost: 2, retained: 0 });
  assert.equal(toRoot.people[0].after, 'viewer');
  await commitMove(item, toRoot);
  assert.equal((await service.detail(recipient, item.id)).item.capability, 'viewer');
  await assert.rejects(service.redeemLink(recipient, command({ token: shareToken(lost) })), denied);
});

test('move review is owner-only, private and organization transfers remain compatible, cycles fail before review', async () => {
  const source = await moveFolder('Confidential');
  const child = await moveFolder('Source child', source.id);
  const foreign = await moveFolder('Another workspace', null, recipient);
  await grant(source.id, 'editor');
  assert.equal((await service.list(actor, { view: 'my' })).canReviewMoves, true);
  await assert.rejects(service.moveReview(recipient, source.id, { parentId: foreign.id }), denied);
  await assert.rejects(moveTo(source, foreign), denied);
  await assert.rejects(moveTo(source, source), error => error.getResponse().code === 'folder_cycle');
  await assert.rejects(moveTo(source, child), error => error.getResponse().code === 'folder_cycle');
  await assert.rejects(service.moveReview(actor, child.id, { workspaceId: recipient.workspaceId }), e => e.getStatus() === 400);
  const membership = await db.workspaceMembership.create({ data: { id: randomUUID(), uid: recipient.uid,
    workspaceId: actor.workspaceId, role: 'ADMIN', source: 'test' } });
  try {
    const admin = { uid: recipient.uid, workspaceId: actor.workspaceId };
    assert.equal((await service.list(admin, { view: 'my' })).canReviewMoves, false);
    await assert.rejects(service.moveReview(admin, child.id), denied);
    await assert.rejects(service.moveItem(admin, child.id, moveCommand(await moveTo(child))), denied);
    await assert.rejects(service.moveItem(admin, child.id, command({ parentId: null })), changedAudience);
  } finally {
    await db.workspaceMembership.delete({ where: { id: membership.id } });
  }
  const org = await db.workspace.create({ data: { uid: actor.uid, name: 'Review org', slug: 'review-org', isPersonal: false } });
  const team = { uid: actor.uid, workspaceId: org.id };
  const teamFolder = await moveFolder('Organization root', null, team);
  const teamChild = await moveFolder('Organization child', null, team);
  assert.equal((await service.list(team, {})).canReviewMoves, false);
  await assert.rejects(service.moveReview(team, teamChild.id, { parentId: teamFolder.id }), denied);
  assert.equal((await service.moveItem(team, teamChild.id, command({ parentId: teamFolder.id }))).item.parentId, teamFolder.id);
  const privateItem = await moveFolder('Unshared');
  const privateFolder = await moveFolder('Personal');
  const legacy = command({ parentId: privateFolder.id, expectedUpdatedAt: privateItem.updatedAt, audience: null });
  assert.equal((await service.moveItem(actor, privateItem.id, legacy)).item.parentId, privateFolder.id);
  assert.equal((await service.moveItem(actor, privateItem.id, command({ parentId: null }))).item.parentId, null);
  await service.trashItem(actor, privateFolder.id, command({}));
  await assert.rejects(moveTo(privateItem, privateFolder), denied);
  await assert.rejects(moveTo(privateFolder), denied);
});

test('reviewed moves serialize concurrent decisions and reject changed branches, child contents and sharing paths', async () => {
  const folder = await moveFolder('Course material');
  const privateFolder = await moveFolder('Alternative');
  const target = await moveFolder('Public course');
  const alternative = await moveFolder('Different course');
  const share = await grant(target.id, 'viewer');
  const initial = await moveTo(folder, target);
  await service.revokeShare(actor, target.id, share.shares[0].id, command({}));
  await assert.rejects(commitMove(folder, initial), changedAudience);
  await grant(target.id, 'viewer');
  await assert.rejects(commitMove(folder, initial), changedAudience);
  const empty = await moveTo(folder, target);
  const child = await moveFolder('New material', folder.id);
  await assert.rejects(commitMove(folder, empty), changedAudience);
  const withChild = await moveTo(folder, target);
  await service.renameItem(actor, child.id, command({ name: 'Updated child' }));
  await assert.rejects(commitMove(folder, withChild), changedAudience);
  const prior = await moveTo(folder, target);
  await commitMove(target, await moveTo(target, privateFolder));
  await assert.rejects(commitMove(folder, prior), changedAudience);
  await grant(alternative.id, 'commenter');
  const [optionA, optionB] = await Promise.all([moveTo(folder, target), moveTo(folder, alternative)]);
  const attempts = await Promise.allSettled([commitMove(folder, optionA), commitMove(folder, optionB)]);
  assert.equal(attempts.filter(result => result.status === 'fulfilled').length, 1);
  const failed = attempts.find(result => result.status === 'rejected');
  assert.ok(['item_changed', 'audience_changed'].includes(failed.reason.getResponse().code));
  const final = (await service.detail(actor, folder.id)).item;
  assert.equal(final.parentId, attempts[0].status === 'fulfilled' ? target.id : alternative.id);
  assert.equal((await service.detail(recipient, child.id)).item.capability, final.parentId === target.id ? 'viewer' : 'commenter');
});

test('move review counts distinct draft and current published originals and binds assignment changes without revealing class details', async () => {
  const parent = await moveFolder('Material for class');
  const folder = await moveFolder('Assignment originals', parent.id);
  const a = (await upload('assignment-a.txt', Buffer.from('class A'), { parentId: folder.id })).item;
  const b = (await upload('assignment-b.txt', Buffer.from('class B'), { parentId: folder.id })).item;
  await grant(parent.id);
  const untouched = await moveTo(folder);
  const classId = randomUUID(), draft = randomUUID(), published = randomUUID(), old = randomUUID();
  const file = item => ({ kind: 'file', content: item.id });
  const materials = JSON.stringify([file(a), file(b)]);
  try {
    await db.$executeRaw`INSERT INTO classrooms(id, workspace_id, teacher_uid, name, subject, join_code)
      VALUES (${classId}::uuid, ${actor.workspaceId}, ${actor.uid}, 'Hidden class title', 'Music', '23411235')`;
    await db.$executeRaw`INSERT INTO assignments(id, classroom_id, title, instructions, max_points, materials, current_version, draft_revision)
      VALUES
        (${draft}::uuid, ${classId}::uuid, 'Draft title', 'Instructions', 10, ${materials}::jsonb, 0, 1),
        (${published}::uuid, ${classId}::uuid, 'Published title', 'Instructions', 10, '[]'::jsonb, 1, 2),
        (${old}::uuid, ${classId}::uuid, 'Old title', 'Instructions', 10, '[]'::jsonb, 2, 2)`;
    await db.$executeRaw`INSERT INTO assignment_versions(assignment_id, version_no, draft_revision, title, instructions, max_points, materials)
      VALUES
        (${published}::uuid, 1, 1, 'Hidden published title', 'Instructions', 10, ${materials}::jsonb),
        (${old}::uuid, 1, 1, 'Prior link', 'Instructions', 10, ${materials}::jsonb),
        (${old}::uuid, 2, 2, 'Unlinked', 'Instructions', 10, '[]'::jsonb)`;
    await assert.rejects(commitMove(folder, untouched), changedAudience);
    const review = await moveTo(folder);
    assert.equal(review.classworkCount, 2);
    assert.equal(review.people[0].after, null);
    assert.equal(review.people[0].itemCount, 3);
    assert.doesNotMatch(JSON.stringify(review), /title|Instructions|Music|assignment-a/);
    assert.ok(!JSON.stringify(review).includes(classId));
    assert.ok(!JSON.stringify(review).includes(draft));
    assert.equal((await moveTo(b)).classworkCount, 2);
    await db.$executeRaw`UPDATE assignments SET materials = ${JSON.stringify([file(a)])}::jsonb,
      draft_revision = draft_revision + 1 WHERE id = ${draft}::uuid`;
    assert.equal((await moveTo(folder)).classworkCount, 2);
    assert.equal((await moveTo(b)).classworkCount, 1);
    await assert.rejects(commitMove(folder, review), changedAudience);
    await db.$executeRaw`UPDATE classrooms SET archived = true WHERE id = ${classId}::uuid`;
    assert.equal((await moveTo(folder)).classworkCount, 0);
    await db.$executeRaw`UPDATE classrooms SET archived = false WHERE id = ${classId}::uuid`;
    assert.equal(await readable(recipient, a.id), true);
    await commitMove(folder, await moveTo(folder));
    assert.equal((await moveTo(folder)).classworkCount, 2, 'a move must preserve original attachment IDs');
    assert.equal(await readable(recipient, a.id), false, 'an assignment never grants access on its own');
  } finally {
    await db.$executeRaw`DELETE FROM classrooms WHERE id = ${classId}::uuid`;
  }
});

test('move review excludes suspended grants from effective people and catches eligibility changes with unchanged grant IDs', async () => {
  const target = await moveFolder('Eligibility check');
  const { item } = await upload('permission-check.txt', Buffer.from('permission'));
  await grant(target.id, 'editor');
  const initial = await moveTo(item, target);
  assert.equal(initial.suspendedCount, 0);
  assert.equal(initial.people[0].after, 'editor');
  const tombstone = await db.deletionTombstone.create({ data: { uid: recipient.uid, resourceType: 'workspace', resourceId: recipient.workspaceId } });
  let dormant;
  try {
    dormant = await moveTo(item, target);
    assert.equal(dormant.audience, initial.audience);
    assert.notEqual(dormant.sourceAudience, initial.sourceAudience);
    assert.equal(dormant.suspendedCount, 1);
    assert.deepEqual(dormant.people, []);
    assert.doesNotMatch(JSON.stringify(dormant), /friend@example/);
    await assert.rejects(commitMove(item, initial), changedAudience);
    await assert.rejects(service.moveItem(actor, item.id, command({ parentId: target.id })), changedAudience);
  } finally {
    await db.deletionTombstone.delete({ where: { id: tombstone.id } });
  }
  await assert.rejects(commitMove(item, dormant), changedAudience);
  assert.equal((await service.detail(actor, item.id)).item.parentId, null);
  await assert.rejects(service.detail(recipient, item.id), denied);
});

test('move review covers shortcut grants without disclosing or changing access to the original', async () => {
  const { item } = await upload('original-for-shortcut.txt', Buffer.from('original content'));
  const folder = await moveFolder('Store shortcuts');
  const destination = await moveFolder('Visible destination');
  const shortcut = (await service.createShortcut(actor, item.id, command({ parentId: folder.id }))).item;
  await grant(destination.id, 'editor');
  const report = await moveTo(folder, destination);
  assert.equal(report.itemCount, 2);
  assert.equal(report.shortcutCount, 1);
  assert.equal(report.classworkCount, 0);
  assert.ok(!JSON.stringify(report).includes(item.id));
  assert.ok(!JSON.stringify(report).includes(item.name));
  await commitMove(folder, report);
  assert.equal((await service.detail(recipient, folder.id)).item.capability, 'editor');
  await assert.rejects(service.detail(recipient, shortcut.id), denied);
  await assert.rejects(service.detail(recipient, item.id), denied);
  assert.deepEqual((await service.children(recipient, folder.id, {})).items, []);
  await grant(item.id, 'viewer');
  assert.equal((await service.detail(recipient, shortcut.id)).item.shortcutTargetId, item.id);
  assert.equal((await service.detail(recipient, item.id)).item.capability, 'viewer');
  const alone = await moveTo(shortcut);
  assert.equal(alone.shortcutCount, 1);
  assert.ok(!JSON.stringify(alone).includes(item.id));
  await commitMove(shortcut, alone);
  await assert.rejects(service.detail(recipient, shortcut.id), denied);
  assert.equal((await service.detail(recipient, item.id)).item.capability, 'viewer');
});

test('move review verifies the active account, rejects forged controls and binds reviewed writes to CSRF and the source', async () => {
  const { WorkspaceFilesController } = req('./dist/src/workspace-files/workspace-files.controller.js');
  const calls = [];
  const accounts = { authenticate: async (session, device, touch) => {
    calls.push(touch);
    return { uid: actor.uid };
  }, rateLimit: async () => {} };
  const controller = new WorkspaceFilesController(accounts, { get: key => key === 'NODE_ENV' ? 'test' : undefined }, service);
  const token = 'a'.repeat(64);
  const request = (overrides = {}) => {
    const headers = { Origin: 'http://localhost:5173', 'X-CSRF-Token': token, 'X-Visionary-Account': actor.uid, ...overrides };
    return { cookies: { 'visionary-csrf': token }, get: name => headers[name] };
  };
  const one = await moveFolder('First source');
  const two = await moveFolder('Second source');
  const target = await moveFolder('Reviewed folder');
  await grant(target.id, 'commenter');
  const review = (headers, query) => controller.moveReview(request(headers), actor.workspaceId, one.id, query);
  const targetQuery = { parentId: target.id };
  await assert.rejects(review({ 'X-Visionary-Account': recipient.uid }, targetQuery), error => error.getStatus() === 409);
  await assert.rejects(review({}, { ...targetQuery, uid: recipient.uid }), error => error.getStatus() === 400);
  const approved = await review({}, targetQuery);
  assert.equal(calls.at(-1), false, 'review must not extend the session');
  const move = (headers, source, body) => controller.move(request(headers), actor.workspaceId, source.id, body);
  const transfer = moveCommand(approved);
  await assert.rejects(move({ 'X-CSRF-Token': '' }, one, transfer), error => error.getStatus() === 403);
  await assert.rejects(move({ 'X-Visionary-Account': recipient.uid }, one, transfer), error => error.getStatus() === 409);
  await assert.rejects(move({}, one, { ...transfer, people: [] }), error => error.getStatus() === 400);
  await assert.rejects(move({}, two, { ...transfer, expectedUpdatedAt: two.updatedAt }), changedAudience);
  await assert.rejects(service.detail(recipient, one.id), denied);
  await assert.rejects(service.detail(recipient, two.id), denied);
  assert.equal((await move({}, one, transfer)).item.parentId, target.id);
  assert.equal(calls.at(-1), true);
});

test('a discussion enforces file, role and resolution boundaries for replies and reopening', async () => {
  const { item } = await upload('feedback.txt', Buffer.from('question'));
  const another = (await upload('different.txt', Buffer.from('another'))).item;
  const root = (await service.addComment(actor, item.id, command({ body: 'Show your steps' }))).comment;
  const reply = () => service.addComment(recipient, item.id, command({ body: 'Done', parentId: root.id }));
  const resolve = (who, resolved) => service.resolveComment(who, item.id, root.id, command({ resolved }));
  await grant(item.id);
  await assert.rejects(reply(), denied);
  await grant(item.id, 'commenter');
  await assert.rejects(resolve(recipient, true), denied);
  assert.equal((await reply()).comment.parentId, root.id);
  await assert.rejects(service.addComment(actor, another.id, command({ body: 'Wrong file', parentId: root.id })), denied);
  assert.equal((await resolve(actor, true)).comment.resolvedBy, actor.uid);
  await assert.rejects(reply(), error => error.getResponse().code === 'thread_closed');
  assert.equal((await resolve(actor, false)).comment.resolvedBy, null);
  await reply();
  assert.equal((await service.comments(recipient, item.id)).comments.length, 3);
});

test('hosted original retirement requires a separate scope, matching generation, policy clearance and two fresh reference checks', async () => {
  const { retireReviewedWorkspaceOriginal } = req('./dist/src/workspace-files/workspace-files.retirement.js');
  const { OriginalStorage } = req('./dist/src/file/original-storage.gcs.js');
  const { isolatedWorkspaceSql } = req('./dist/src/data/migration-identities.js');
  const bucket = isolatedWorkspaceSql.project + '-workspace-originals';
  const bytes = Buffer.from('simulated approved hosted original');
  const { uploadId } = await service.beginUpload(actor, draft('hosted-retirement.txt', bytes));
  const queueId = randomUUID(), hash = digest(bytes);
  const selection = { id: queueId, uploadId, digest: hash, generation: '42' };
  const key = 'gcs-v1:' + uploadId + ':42:ClamAV/1.3.0/123';
  const name = 'file-02/originals/file_' + uploadId + '/' + hash;
  const events = [];
  // Simulate only the storage transport. The actual generation-specific
  // metadata, retirement marker and deletion adapter are exercised below.
  const transport = async (url, options) => {
    assert.equal(url.origin, 'https://storage.googleapis.com');
    assert.equal(options.redirect, 'error');
    assert.equal(url.searchParams.get('ifGenerationMatch'), '42');
    if (options.method === 'POST') {
      assert.equal(url.searchParams.get('name'), name);
      assert.equal(options.body.length, 0);
      events.push('marker');
      return Response.json({ name, bucket, generation: '43', contentType: 'application/vnd.visionary.retired', size: '0' });
    }
    assert.equal(url.searchParams.get('generation'), '42');
    assert.equal(decodeURIComponent(url.pathname), '/storage/v1/b/' + bucket + '/o/' + name);
    if (options.method === 'DELETE') {
      events.push('delete');
      return new Response(null, { status: 204 });
    }
    events.push('metadata');
    return Response.json({ name, bucket, generation: '42', size: String(bytes.length), contentType: 'text/plain' });
  };
  const originals = new OriginalStorage(bucket, async () => 'fixture', transport);
  const approved = async () => ({ authorized: true, retentionCleared: true, legalHold: false, generation: '42' });
  await db.$executeRaw`INSERT INTO workspace_file_cleanup(id, backend, action, storage_key, digest, mime_type, size_bytes)
    VALUES (${queueId}::uuid, 'gcs', 'original', ${key}, ${hash}, 'text/plain', ${bytes.length})`;
  const call = (clear = approved, candidate = selection, simulateRealm = true) => f.runtime.$transaction(tx => {
    // A local database must be refused. The positive paths substitute an
    // approved realm response only. Every queue and reference query runs in SQL.
    const simulated = {
      $executeRaw: (...args) => tx.$executeRaw(...args),
      $queryRaw: (parts, ...args) => parts[0].includes('SELECT current_database()') ?
        Promise.resolve([{ allowed: true }]) : tx.$queryRaw(parts, ...args),
    };
    return retireReviewedWorkspaceOriginal(simulateRealm ? simulated : tx, originals, candidate, clear);
  });
  assert.equal(await call(approved, selection, false), 'blocked');
  assert.equal(await call(), 'blocked', 'recent candidate is held');
  await db.$executeRaw`UPDATE workspace_file_cleanup SET created_at = CURRENT_TIMESTAMP - interval '2 days' WHERE id = ${queueId}::uuid`;
  assert.equal(await call(), 'retained', 'active upload protects all generations');
  await service.cancelUpload(actor, uploadId, command({}));
  assert.equal(await call(approved, { ...selection, generation: '41' }), 'blocked');
  assert.equal(await call(approved, { ...selection, uploadId: randomUUID() }), 'blocked');
  assert.deepEqual(events, []);
  assert.equal(await call(async () => ({ ...await approved(), legalHold: true })), 'blocked');
  assert.equal(await call(async () => ({ ...await approved(), retentionCleared: false })), 'blocked');
  assert.equal(await call(async () => ({ ...await approved(), authorized: false })), 'blocked');
  assert.equal(await call(async () => ({ ...await approved(), generation: '44' })), 'blocked');
  const other = await upload('hosted-crosscheck.txt', Buffer.from('separate retained copy'));
  const prior = (await db.$queryRaw`SELECT storage_key FROM workspace_item_revisions WHERE item_id = ${other.item.id}::uuid`)[0];
  try {
    assert.equal(await call(async reference => {
      assert.equal(reference.objectName, name);
      await db.$executeRaw`UPDATE workspace_item_revisions SET storage_key = ${key.replace(':42:', ':51:')}
        WHERE item_id = ${other.item.id}::uuid`;
      return approved();
    }), 'retained', 'a new historical reference blocks retirement after the policy read');
    assert.deepEqual(events.filter(event => event !== 'metadata'), []);
  } finally {
    await db.$executeRaw`UPDATE workspace_item_revisions SET storage_key = ${prior.storage_key} WHERE item_id = ${other.item.id}::uuid`;
  }
  assert.equal(await call(), 'retired');
  assert.deepEqual(events.slice(-3), ['metadata', 'marker', 'delete']);
  assert.equal(await call(), 'blocked', 'a completed retirement receipt cannot authorize another delete');
});

test('recovering an offline description cannot replace a later authorized edit', async () => {
  const { item } = await upload('description-conflict.txt', Buffer.from('Exercise'));
  await grant(item.id, 'editor');
  const change = (who, description, expectedDescription) => service.setDescription(who, item.id, command({ description, expectedDescription }));
  await change(actor, 'Latest', '');
  await assert.rejects(change(recipient, 'Offline draft', ''), error => error.getResponse().code === 'description_changed');
  assert.equal((await service.detail(actor, item.id)).item.description, 'Latest');
  await change(recipient, 'Combined', 'Latest');
  assert.equal((await service.detail(actor, item.id)).item.description, 'Combined');
});

const visibility = (area, hidden = true) => command({ area, hidden });
const hasItem = (page, itemId) => page.items.some(row => row.id === itemId);

test('a suggestion dismissal is private, precedes paging, and leaves explicit queries, owner metadata and other viewers intact', async () => {
  const uid = 'visibility-owner';
  await db.person.create({ data: { uid } });
  const workspace = await db.workspace.create({ data: { uid, name: 'Personal preferences', slug: 'visibility-test', isPersonal: true } });
  const owner = { uid, workspaceId: workspace.id };
  const member = { uid: recipient.uid, workspaceId: workspace.id };
  const membership = await db.workspaceMembership.create({ data: { id: randomUUID(), uid: recipient.uid, workspaceId: workspace.id, role: 'MEMBER', source: 'test' } });
  await db.$executeRaw`
    INSERT INTO workspace_items(id, owner_uid, workspace_id, kind, name, created_by, updated_by)
    SELECT gen_random_uuid(), ${uid}, ${workspace.id}, 'folder', 'Suggestion ' || lpad(i::text, 2, '0'), ${uid}, ${uid}
    FROM generate_series(1, 62) AS i`;
  const home = (who, filters = {}) => service.list(who, { view: 'home', sort: 'name', ...filters });
  const first = (await home(owner)).items[0];
  assert.equal(first.name, 'Suggestion 01');
  const { id } = first;
  const hide = visibility('suggestions');
  assert.deepEqual(await service.setVisibility(member, id, hide), { itemId: id, area: 'suggestions', hidden: true });
  await service.setVisibility(member, id, hide);
  const next = await home(member);
  assert.equal(next.items.length, 60);
  assert.equal(next.items[0].name, 'Suggestion 02');
  assert.equal(next.items.at(-1).name, 'Suggestion 61');
  const last = await home(member, { after: next.nextCursor });
  assert.deepEqual(last.items.map(row => row.name), ['Suggestion 62']);
  assert.equal(last.nextCursor, null);
  assert.equal(hasItem(await home(member, { q: first.name }), id), true);
  assert.equal(hasItem(await home(member, { type: 'folder' }), id), true);
  assert.equal(hasItem(await service.list(member, { view: 'my' }), id), true);
  assert.deepEqual((await home(owner)).items[0], first);
  assert.equal(hasItem(await home(member), id), false, 'search did not restore the suggestion');
  await assert.rejects(service.setVisibility(member, id, { ...hide, hidden: false }), e => e.getResponse().code === 'command_conflict');
  const undo = visibility('suggestions', false);
  await service.setVisibility(member, id, undo);
  assert.equal((await service.setVisibility(member, id, hide)).hidden, false, 'a stale replay cannot undo the newer decision');
  assert.equal(hasItem(await home(member), id), true);
  await service.setVisibility(member, id, visibility('suggestions'));
  await db.workspaceMembership.delete({ where: { id: membership.id } });
  await assert.rejects(service.setVisibility(member, id, undo), denied);
  await service.trashItem(owner, id, command({}));
  await assert.rejects(service.setVisibility(owner, id, visibility('suggestions')), denied);
  await service.deleteItem(owner, id, command({}));
  assert.equal((await db.$queryRaw`SELECT * FROM workspace_file_dismissals WHERE item_id = ${id}::uuid`).length, 0);
});

test('hiding a shared item leaves its permissions, folder, search, stars and contents intact until Undo or a new deliberate open', async () => {
  const folder = await service.createFolder(actor, command({ name: 'Visibility parent', parentId: null }));
  const parentId = folder.item.id;
  const { item } = await upload('visibility-private.txt', Buffer.from('review this topic'), { parentId });
  const id = item.id;
  const direct = await grant(id);
  const inherited = await grant(parentId);
  const original = await service.detail(actor, id);
  const open = command({});
  await service.openItem(recipient, id, open);
  await service.starItem(recipient, id, command({ starred: true }));
  const shared = (filters = {}) => service.list(recipient, { view: 'shared', ...filters });
  assert.equal(hasItem(await shared(), id), true);
  const hide = visibility('shared');
  await assert.rejects(service.setVisibility(actor, id, hide), denied);
  await service.setVisibility(recipient, id, hide);
  assert.equal(hasItem(await shared(), id), false);
  assert.equal(hasItem(await shared(), parentId), true);
  assert.equal(hasItem(await shared({ parentId }), id), true);
  assert.equal(hasItem(await shared({ q: 'review this topic' }), id), true);
  assert.equal(hasItem(await service.list(recipient, { view: 'starred' }), id), true);
  assert.equal(hasItem(await service.list(recipient, { view: 'recent' }), id), true);
  assert.deepEqual((await service.content(recipient, id)).bytes, Buffer.from('review this topic'));
  assert.deepEqual(await service.detail(actor, id), original);
  assert.equal((await service.detail(recipient, id)).item.capability, 'viewer');
  assert.equal(hasItem(await shared(), id), false);
  await service.setVisibility(recipient, id, visibility('shared', false));
  assert.equal(hasItem(await shared(), id), true);
  await service.setVisibility(recipient, id, visibility('shared'));
  await service.setVisibility(recipient, id, visibility('suggestions'));
  assert.equal(hasItem(await service.list(recipient, { view: 'home' }), id), false);
  await service.openItem(recipient, id, open);
  assert.equal(hasItem(await shared(), id), false, 'an old open receipt must not undo a newer hide');
  const membership = await db.workspaceMembership.create({ data: { id: randomUUID(), uid: recipient.uid, workspaceId: actor.workspaceId, role: 'MEMBER', source: 'test' } });
  try {
    const otherScope = { uid: recipient.uid, workspaceId: actor.workspaceId };
    assert.equal(hasItem(await service.list(otherScope, { view: 'home' }), id), true);
    await service.openItem(otherScope, id, command({}));
    assert.equal(hasItem(await shared(), id), false, 'opening in a different workspace does not restore the personal share');
    assert.equal(hasItem(await service.list(recipient, { view: 'home' }), id), false);
  } finally {
    await db.workspaceMembership.delete({ where: { id: membership.id } });
  }
  await service.openItem(recipient, id, command({}));
  assert.equal(hasItem(await shared(), id), true);
  assert.equal(hasItem(await service.list(recipient, { view: 'home' }), id), true);
  await service.setVisibility(recipient, id, visibility('shared'));
  await service.revokeShare(actor, id, direct.shares[0].id, command({}));
  await service.revokeShare(actor, parentId, inherited.shares[0].id, command({}));
  await assert.rejects(service.setVisibility(recipient, id, hide), denied);
  await assert.rejects(service.setVisibility(recipient, id, visibility('shared', false)), denied);
  assert.equal(hasItem(await shared({ q: 'visibility-private' }), id), false);
});

test('visibility uses the authenticated account, rejects missing CSRF, stale accounts and forged controls', async () => {
  const { WorkspaceFilesController } = req('./dist/src/workspace-files/workspace-files.controller.js');
  const accounts = { authenticate: async () => ({ uid: actor.uid }), rateLimit: async () => {} };
  const controller = new WorkspaceFilesController(accounts, { get: key => key === 'NODE_ENV' ? 'test' : undefined }, service);
  const id = (await service.createFolder(actor, command({ name: 'Visibility request', parentId: null }))).item.id;
  const token = 'a'.repeat(64);
  const request = (overrides = {}) => {
    const headers = { Origin: 'http://localhost:5173', 'X-CSRF-Token': token, 'X-Visionary-Account': actor.uid, ...overrides };
    return { cookies: { 'visionary-csrf': token }, get: name => headers[name] };
  };
  const call = (headers, payload) => controller.visibility(request(headers), actor.workspaceId, id, payload);
  await assert.rejects(call({ 'X-CSRF-Token': '' }, visibility('suggestions')), error => error.getStatus() === 403);
  await assert.rejects(call({ 'X-Visionary-Account': recipient.uid }, visibility('suggestions')), error => error.getStatus() === 409);
  for (const payload of [visibility('all'), visibility('suggestions', 'true'), command({ area: 'shared' }),
    { ...visibility('suggestions'), uid: recipient.uid }]) {
    await assert.rejects(call({}, payload), error => error.getStatus() === 400);
  }
  assert.equal((await call({}, visibility('suggestions'))).hidden, true);
  assert.equal((await call({}, visibility('suggestions', false))).hidden, false);
});

test('folder destinations page past 200 with stable ties, stars, audience summaries and workspace boundaries', async () => {
  const uid = 'picker-owner';
  await db.person.create({ data: { uid } });
  const workspace = await db.workspace.create({ data: { uid, name: 'Large picker', slug: 'picker-pages', isPersonal: true } });
  const owner = { uid, workspaceId: workspace.id };
  await db.$executeRaw`
    INSERT INTO workspace_items(id, owner_uid, workspace_id, kind, name, created_by, updated_by)
    SELECT gen_random_uuid(), ${uid}, ${workspace.id}, 'folder', 'Same name', ${uid}, ${uid}
    FROM generate_series(1, 404)`;
  const last = (await service.createFolder(owner, command({ name: 'Z destination', parentId: null }))).item;
  const trashed = (await service.createFolder(owner, command({ name: 'A trashed location', parentId: null }))).item;
  await service.trashItem(owner, trashed.id, command({}));
  await service.starItem(owner, last.id, command({ starred: true }));
  await service.addShare(owner, last.id, command({ email: 'friend@example.test', capability: 'viewer' }));
  const first = await service.folders(owner);
  assert.equal(first.items.length, 200);
  assert.ok(first.nextCursor);
  const second = await service.folders(owner, { after: first.nextCursor });
  assert.equal(second.items.length, 200);
  assert.ok(second.nextCursor);
  const third = await service.folders(owner, { after: second.nextCursor });
  assert.equal(third.items.length, 5);
  assert.equal(third.nextCursor, null);
  const all = [...first.items, ...second.items, ...third.items];
  assert.equal(new Set(all.map(row => row.id)).size, 405);
  assert.equal(all.some(row => row.id === trashed.id), false);
  assert.equal(third.items.at(-1).id, last.id);
  assert.equal(third.items.at(-1).starred, true);
  assert.equal(third.items.at(-1).audience.people, 1);
  assert.equal(hasItem(await service.folders(recipient), last.id), false, 'incoming shares are not write destinations');
  await assert.rejects(service.folders(owner, { after: 'not!valid' }), e => e.getStatus() === 400);
  await assert.rejects(service.folders(owner, { limit: '5000' }), e => e.getStatus() === 400);
});

test('search ranking prefers names, grouping controls global ordering and inferred permissions are enforced before scoring', async () => {
  const term = 'ranking-probe';
  const literal = (await upload('ranking-probe.txt', Buffer.from('Hello'))).item;
  const body = (await upload('anything.txt', Buffer.from(term))).item;
  const folder = (await service.createFolder(actor, command({ parentId: null, name: 'ZZ ranking-probe' }))).item;
  const search = { view: 'home', sort: 'relevance', q: term };
  assert.deepEqual((await service.list(actor, search)).items.map(row => row.id), [literal.id, folder.id, body.id]);
  assert.deepEqual((await service.list(actor, { ...search, folders: 'first' })).items.map(row => row.id), [folder.id, literal.id, body.id]);
  assert.deepEqual((await service.list(actor, { ...search, scope: 'name' })).items.map(row => row.id), [literal.id, folder.id]);
  assert.deepEqual((await service.list(recipient, search)).items, []);
  await assert.rejects(service.list(actor, { ...search, folders: ['first'] }), e => e.getStatus() === 400);
});

test('advanced search endpoint applies starred, title, recursive, folder-path and people filters', async () => {
  const folder = (await service.createFolder(actor, command({ name: 'Search probe folder', parentId: null }))).item;
  const child = (await upload('search-probe-child.txt', Buffer.from('probe body'), { parentId: folder.id })).item;
  const nested = (await service.createFolder(actor, command({ name: 'Nested search probe', parentId: folder.id }))).item;
  const deep = (await upload('deep-probe.md', Buffer.from('deep body'), { parentId: nested.id })).item;
  await service.starItem(actor, child.id, command({ starred: true }));
  const run = (body = {}) => service.search(actor, { version: 1, query: { view: 'home' }, people: {}, recursive: false, starred: false, paths: false, title: '', ...body });
  const starred = await run({ starred: true, query: { view: 'home', sort: 'name' } });
  assert.equal(starred.searchVersion, 1);
  assert.ok(starred.items.every(row => row.starred));
  assert.ok(starred.items.some(row => row.id === child.id));
  const titled = await run({ title: 'deep-probe', query: { view: 'home', sort: 'name' } });
  assert.deepEqual(titled.items.map(row => row.id), [deep.id]);
  const recursive = await run({ recursive: true, query: { view: 'my', parentId: folder.id, sort: 'name' } });
  assert.ok(recursive.items.some(row => row.id === deep.id));
  assert.ok(recursive.items.some(row => row.id === child.id));
  const folders = await run({ paths: true, query: { view: 'home', type: 'folder', sort: 'name' } });
  assert.ok(folders.items.find(row => row.id === nested.id).parentNames.includes(folder.name));
  const ownerMe = await run({ people: { owner: 'me' }, query: { view: 'home', sort: 'name', q: 'probe' } });
  assert.ok(ownerMe.items.some(row => row.id === child.id));
  await assert.rejects(run({ version: 2 }), e => e.getStatus() === 400);
  await assert.rejects(run({ paths: true, query: { view: 'my' } }), e => e.getStatus() === 400);
  await assert.rejects(run({ query: { view: 'my', owner: 'me' }, people: { owner: 'me' } }), e => e.getStatus() === 400);
});

test('link sharing supports custom deadlines, updates, expired and revoked history and capacity limits', async () => {
  const { item } = await upload('link-controls.txt', Buffer.from('Link controls'));
  const expiresAt = new Date(Date.now() + 2 * 3600000).toISOString();
  const create = input => service.createLink(actor, item.id, input);
  const created = await create(command({ capability: 'commenter', expiresAt }));
  assert.equal(created.link.expiresAt, expiresAt);
  assert.equal(created.link.state, 'active');
  assert.equal(created.link.revoked, false);
  for (const bad of ['2020-01-01T00:00:00.000Z', new Date(Date.now() + 366 * 86400000).toISOString(), '2027-01-01', 'not-a-date']) {
    await assert.rejects(create(command({ capability: 'viewer', expiresAt: bad })),
      e => e.getStatus() === 400 && e.getResponse().code === 'invalid_share_expiry');
  }
  const update = command({ capability: 'editor', expiresAt: null, expectedCapability: 'commenter', expectedExpiresAt: expiresAt });
  const updated = await service.updateLink(actor, item.id, created.link.id, update);
  assert.equal(updated.link.capability, 'editor');
  assert.equal(updated.link.expiresAt, null);
  assert.equal((await service.updateLink(actor, item.id, created.link.id, update)).link.capability, 'editor');
  await assert.rejects(service.updateLink(actor, item.id, created.link.id,
    command({ capability: 'viewer', expiresAt: null, expectedCapability: 'commenter', expectedExpiresAt: expiresAt })),
    e => e.getStatus() === 409 && e.getResponse().code === 'link_changed');
  const second = await create(command({ capability: 'viewer', expiresAt: new Date(Date.now() + 3600000).toISOString() }));
  await db.$executeRaw`UPDATE workspace_item_links SET expires_at = clock_timestamp() - interval '1 minute' WHERE id = ${second.link.id}::uuid`;
  let links = (await service.links(actor, item.id)).links;
  const expired = links.find(row => row.id === second.link.id);
  assert.equal(expired.state, 'expired');
  assert.equal(expired.active, false);
  const renewedAt = new Date(Date.now() + 4 * 3600000).toISOString();
  const renewed = await service.updateLink(actor, item.id, second.link.id,
    command({ capability: 'viewer', expiresAt: renewedAt, expectedCapability: 'viewer', expectedExpiresAt: expired.expiresAt }));
  assert.equal(renewed.link.state, 'active');
  assert.equal(renewed.link.expiresAt, renewedAt);
  await service.revokeLink(actor, item.id, second.link.id, command({}));
  links = (await service.links(actor, item.id)).links;
  const revoked = links.find(row => row.id === second.link.id);
  assert.equal(revoked.revoked, true);
  assert.equal(revoked.state, 'revoked');
  assert.ok(revoked.revokedAt);
  await assert.rejects(service.updateLink(actor, item.id, second.link.id,
    command({ capability: 'viewer', expiresAt: null, expectedCapability: 'viewer', expectedExpiresAt: renewedAt })),
    e => e.getStatus() === 404);
  for (let n = 0; n < 4; n += 1) await create(command({ capability: 'viewer', expiresAt: null }));
  await assert.rejects(create(command({ capability: 'viewer', expiresAt: null })),
    e => e.getStatus() === 409 && e.getResponse().code === 'link_limit');
  assert.equal((await service.links(actor, item.id)).links.filter(row => row.revoked).length, 1);
  await assert.rejects(service.updateLink(recipient, item.id, created.link.id,
    command({ capability: 'viewer', expiresAt: null, expectedCapability: 'editor', expectedExpiresAt: null })), denied);
});

test('bin retention exposes purge metadata, restores before expiry, purges after 30 days and empties atomically', async () => {
  const first = await upload('retention-restore.txt', Buffer.from('restore me'));
  await service.trashItem(actor, first.item.id, command({}));
  let trash = await service.list(actor, { view: 'trash', sort: 'name' });
  assert.equal(trash.trashRetentionDays, 30);
  const listed = trash.items.find(row => row.id === first.item.id);
  assert.ok(listed.trashPurgeAt);
  assert.ok(listed.trashDaysRemaining >= 29 && listed.trashDaysRemaining <= 30);
  assert.equal(listed.trashDaysRemaining, Math.ceil((Date.parse(listed.trashPurgeAt) - Date.now()) / 86400000));
  await service.restoreItem(actor, first.item.id, command({}));
  assert.equal((await service.detail(actor, first.item.id)).item.trashedAt, null);
  const expired = await upload('retention-expired.txt', Buffer.from('purge me'));
  await service.trashItem(actor, expired.item.id, command({}));
  await db.$executeRaw`UPDATE workspace_items SET trashed_at = clock_timestamp() - interval '31 days' WHERE id = ${expired.item.id}::uuid`;
  await assert.rejects(service.detail(actor, expired.item.id), denied);
  await assert.rejects(service.content(actor, expired.item.id), denied);
  await assert.rejects(service.restoreItem(actor, expired.item.id, command({})), denied);
  trash = await service.list(actor, { view: 'trash', sort: 'name' });
  assert.equal(trash.items.some(row => row.id === expired.item.id), false);
  const [{ count }] = await db.$queryRaw`SELECT count(*)::int AS count FROM workspace_items WHERE id = ${expired.item.id}::uuid`;
  assert.equal(count, 0);
  const folder = (await service.createFolder(actor, command({ name: 'Empty bin folder', parentId: null }))).item;
  await upload('empty-bin-child.txt', Buffer.from('child'), { parentId: folder.id });
  const independent = (await upload('empty-bin-child.txt', Buffer.from('keep'), { parentId: folder.id })).item;
  await service.trashItem(actor, independent.id, command({}));
  await service.trashItem(actor, folder.id, command({}));
  const emptyCommand = command({});
  const emptied = await service.emptyBin(actor, emptyCommand);
  assert.ok(emptied.deleted >= 2);
  assert.equal((await service.list(actor, { view: 'trash' })).items.length, 0);
  assert.deepEqual(await service.emptyBin(actor, emptyCommand), emptied);
  assert.deepEqual(await service.emptyBin(actor, command({})), { deleted: 0 });
});

test('activity feed lists recent workspace commands with item metadata and pagination guards', async () => {
  const folder = (await service.createFolder(actor, command({ name: 'Activity folder', parentId: null }))).item;
  const file = (await upload('activity-file.txt', Buffer.from('activity'), { parentId: folder.id })).item;
  await service.renameItem(actor, file.id, command({ name: 'activity-renamed.txt' }));
  await service.openItem(actor, file.id, command({}));
  const feed = await service.activity(actor);
  const kinds = new Set(feed.items.map(row => row.kind));
  assert.ok(kinds.has('files.folder.create'));
  assert.ok(kinds.has('files.upload.complete'));
  assert.ok(kinds.has('files.item.rename'));
  assert.ok(kinds.has('files.item.open'));
  const renamed = feed.items.find(row => row.kind === 'files.item.rename' && row.item.id === file.id);
  assert.equal(renamed.item.name, 'activity-renamed.txt');
  // The receipt is stored in the database session's wall clock. Return the same instant as Home.
  assert.ok(Math.abs(Date.parse(renamed.at) - Date.now()) < 60000, 'File activity preserves the command instant');
  assert.ok(Date.parse(renamed.at));
  assert.ok(feed.nextCursor === null || typeof feed.nextCursor === 'string');
  await assert.rejects(service.activity(actor, { view: 'my' }), e => e.getStatus() === 400);
  await assert.rejects(service.activity(actor, { after: 'not!cursor' }), e => e.getStatus() === 400);
});

test('advanced search intersects live people, recursive folder, private stars and scope before returning items', async () => {
  const identities = withBatchLookup(async request => ({
    users: request.toReversed().filter(({ email }) => !email.startsWith('missing')).map(({ email }) => ({
      uid: email.split('@')[0], email, emailVerified: !email.startsWith('unverified'), disabled: email.startsWith('disabled'),
    })),
  }));
  const folder = async (name, parentId = null) => (await service.createFolder(actor, command({ name, parentId }))).item;
  const secret = await folder('Private exam draft');
  const shared = await folder('Biology examination', secret.id);
  const inner = await folder('Biology methods', shared.id);
  const leaf = (await upload('chromosome.md', Buffer.from('maskedtelomere'), { parentId: inner.id })).item;
  const outside = (await upload('another.md', Buffer.from('maskedtelomere'), { parentId: secret.id })).item;
  const share = await grant(shared.id, 'editor');
  await service.starItem(recipient, leaf.id, command({ starred: true }));
  const search = (who, people = {}, query = {}, extra = {}) => identities.search(who, {
    version: 1, query: { view: 'home', q: 'maskedtelomere', ...query }, people, ...extra,
  });
  const ids = async (...args) => (await search(...args)).items.map(row => row.id);
  const byOwner = { owner: ' OWNER@example.test ', from: 'owner@example.test', to: 'me', creator: 'owner@example.test' };
  const browse = { view: 'shared', parentId: shared.id };
  const deep = { recursive: true, starred: true };
  const result = await search(recipient, byOwner, browse, deep);
  assert.equal(result.searchVersion, 1);
  assert.deepEqual(result.items.map(row => row.id), [leaf.id]);
  assert.deepEqual(result.breadcrumbs.map(row => row.id), [shared.id]);
  assert.doesNotMatch(JSON.stringify(result), /example\.test|Private exam draft/);
  assert.deepEqual(await ids(recipient, byOwner, browse), []);
  assert.deepEqual(await ids(recipient, byOwner, browse, { ...deep, title: 'CHRomo' }), [leaf.id]);
  assert.deepEqual(await ids(recipient, byOwner, browse, { ...deep, title: '%' }), []);
  assert.deepEqual(await ids(recipient, byOwner, { scope: 'name' }), []);
  assert.deepEqual(await ids(actor, { owner: 'me' }, { view: 'my' }, deep), []);
  assert.deepEqual((await ids(actor, { owner: 'me' }, { view: 'my' }, { recursive: true })).sort(), [leaf.id, outside.id].sort());
  assert.deepEqual(await ids(actor, { from: 'me', to: 'friend@example.test' }), [leaf.id]);
  assert.deepEqual(await ids(actor, { to: 'friend@example.test' }), [leaf.id]);
  assert.deepEqual(await ids(recipient, { to: 'friend@example.test' }), [leaf.id]);
  assert.deepEqual(await ids(recipient, { to: 'owner@example.test' }), []);
  assert.deepEqual(await ids(recipient, { creator: 'me' }), []);
  assert.deepEqual(await ids(recipient, { owner: 'me' }), []);
  assert.deepEqual(await ids(recipient, { from: 'me' }), []);
  for (const name of ['missing', 'disabled', 'unverified', 'ineligible']) {
    assert.deepEqual(await ids(recipient, { owner: name + '@example.test' }), []);
  }
  const paths = await search(recipient, {}, { q: 'Biology', type: 'folder', sort: 'name' }, { paths: true });
  assert.deepEqual(paths.items.map(row => row.parentNames), [[], [shared.name]]);
  assert.doesNotMatch(JSON.stringify(paths), /Private exam draft/);
  assert.deepEqual((await search(actor, {}, { q: 'Biology methods', type: 'folder' }, { paths: true })).items[0].parentNames,
    [secret.name, shared.name]);
  await assert.rejects(search(recipient, byOwner, { ...browse, parentId: secret.id }, deep));
  await service.revokeShare(actor, shared.id, share.shares[0].id, command({}));
  assert.deepEqual(await ids(actor, { to: 'friend@example.test' }), []);
  assert.deepEqual(await ids(recipient, byOwner), []);
  await assert.rejects(search(recipient, byOwner, browse, deep));
});

test('advanced search rejects malformed constraints and never broadens on identity failure', async () => {
  const valid = { version: 1, query: { view: 'home' }, people: { owner: 'owner@example.test' } };
  let lookups = 0;
  const unavailable = withBatchLookup(async () => { lookups++; throw Error('directory unavailable'); });
  for (const patch of [{ version: 2 }, { ignored: true }, { people: null }, { people: { creator: ['me'] } },
    { people: { from: 'part' } }, { people: { unrelated: 'owner@example.test' } }, { people: { to: 'x\0@example.test' } },
    { query: { owner: 'others' } }, { query: { view: 'trash' }, recursive: true }, { recursive: 'yes' },
    { title: [1] }, { title: "x".repeat(101) }, { paths: true }, { starred: 'no' }]) {
    await assert.rejects(unavailable.search(actor, { ...valid, ...patch }), error => error.getStatus() === 400);
  }
  await assert.rejects(unavailable.search({ ...recipient, workspaceId: actor.workspaceId }, valid));
  assert.equal(lookups, 0);
  await assert.rejects(unavailable.search(actor, valid), error => error.getStatus() === 503);
  assert.equal(lookups, 1);
});

test('preview indexes older current text without indexing downloads or historical revisions', async () => {
  const file = (await upload('old-text.md', Buffer.from('storedlegendold'))).item;
  await upload('old-text.md', Buffer.from('storedlegendnew' + 'a'.repeat(65530) + 'beyondindexlimit'), { targetItemId: file.id });
  await db.$executeRaw`DELETE FROM workspace_file_search WHERE item_id = ${file.id}::uuid`;
  const matches = async q => (await service.list(actor, { view: 'home', q })).items.map(row => row.id);
  await service.content(actor, file.id, '1');
  await service.content(actor, file.id, undefined, true);
  assert.deepEqual(await matches('storedlegend'), []);
  await service.content(actor, file.id);
  assert.deepEqual(await matches('storedlegendnew'), [file.id]);
  assert.deepEqual(await matches('storedlegendold'), []);
  assert.deepEqual(await matches('beyondindexlimit'), []);
  assert.deepEqual((await service.list(recipient, { view: 'home', q: 'storedlegendnew' })).items, []);
});

test('File anchors bind the exact immutable image revision, preserve discussions and enforce live roles', async () => {
  const image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRvkAAAAASUVORK5CYII=', 'base64');
  const { item } = await upload('Marked solution.png', image);
  const anchor = { revision: item.revision, page: null, x: 0.125, y: 0.75 };
  const pin = command({ body: 'Explain the shaded part.', anchor });
  const comment = input => service.addComment(recipient, item.id, input);
  const viewer = (await grant(item.id)).shares[0];
  await assert.rejects(comment(pin), denied);
  assert.equal((await service.comments(recipient, item.id)).anchorRevision, undefined);
  await grant(item.id, 'commenter');
  assert.equal((await service.comments(recipient, item.id)).anchorRevision, item.revision);
  const saved = await comment(pin);
  assert.deepEqual(saved.comment.anchor, anchor);
  assert.equal(saved.comment.authorUid, recipient.uid);
  assert.deepEqual(await comment(pin), saved);
  await assert.rejects(comment({ ...pin, anchor: { ...anchor, x: 0.4 } }), e => e.getResponse().code === 'command_conflict');
  await assert.rejects(comment(command({ body: 'Reply', parentId: saved.comment.id, anchor })), e => e.getStatus() === 400);
  const reply = await service.addComment(actor, item.id, command({ body: 'Here is why.', parentId: saved.comment.id }));
  assert.equal('anchor' in reply.comment, false);
  const general = await comment(command({ body: 'General feedback' }));
  assert.equal('anchor' in general.comment, false);
  await grant(item.id, 'viewer');
  assert.deepEqual((await service.comments(recipient, item.id)).comments[0].anchor, anchor);
  await assert.rejects(comment(pin), denied);
  await grant(item.id, 'commenter');
  const replaced = await upload('Updated.png', Buffer.concat([image, Buffer.from('v2')]), { targetItemId: item.id });
  assert.equal(replaced.item.revision, 2);
  await assert.rejects(comment(command({ body: 'Stale point', anchor })), e => e.getResponse().code === 'anchor_version_changed');
  assert.deepEqual(await comment(pin), saved);
  const next = await comment(command({ body: 'New point', anchor: { ...anchor, revision: 2, x: 1, y: 0 } }));
  assert.equal(next.comment.anchor.revision, 2);
  await service.restoreVersion(actor, item.id, 1, command({ expectedHead: 2 }));
  const history = await service.comments(recipient, item.id);
  assert.equal(history.anchorRevision, 3);
  assert.deepEqual(history.comments.filter(row => row.anchor).map(row => row.anchor.revision), [1, 2]);
  assert.equal(history.comments.every(row => !('blockId' in row)), true);
  await service.revokeShare(actor, item.id, viewer.id, command({}));
  await assert.rejects(comment(pin), denied);
  await assert.rejects(service.comments(recipient, item.id), denied);
});

test('File anchors reject nonvisual items, out-of-range or ambiguous points, and invalid page formats', async () => {
  const document = await upload('Page exercise.pdf', Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Pages /Count 2 >>\nendobj\n%%EOF\n'));
  const text = await upload('Plain.txt', Buffer.from('Plain notes'));
  const anchor = { revision: 1, page: 2, x: 0.123456, y: 0.99 };
  const add = (id, point) => service.addComment(actor, id, command({ body: 'Review this graph', anchor: point }));
  const invalid = e => e.getStatus() === 400;
  for (const point of [
    null, [], {}, { ...anchor, x: Infinity }, { ...anchor, x: -0.01 }, { ...anchor, y: 1.001 }, { ...anchor, y: '0.6' },
    { ...anchor, revision: '1' }, { ...anchor, revision: 0 }, { ...anchor, revision: 1.1 }, { ...anchor, page: 10001 },
    { ...anchor, page: 0 }, { ...anchor, page: 1.5 }, { ...anchor, page: null }, { ...anchor, page: '1' },
    { ...anchor, authorUid: recipient.uid },
  ]) await assert.rejects(add(document.item.id, point), invalid);
  await assert.rejects(add(text.item.id, anchor), invalid);
  await assert.rejects(add(text.item.id, { ...anchor, page: null }), invalid);
  assert.deepEqual((await service.comments(actor, document.item.id)).comments, []);
  const pinned = await add(document.item.id, anchor);
  assert.deepEqual(pinned.comment.anchor, { ...anchor, x: 0.12346 });
  assert.deepEqual((await service.comments(actor, document.item.id)).comments[0], pinned.comment);
});

test('version review keeps the search reference, serializes concurrent commands and pages through superseded rows', async () => {
  const bytes = Buffer.from('Version review fixture');
  const { item } = await upload('Version review.txt', bytes);
  await upload(item.name, Buffer.from('Current text'), { targetItemId: item.id });
  const review = () => service.versionHistory(actor, item.id);
  const change = (row, action) => command({ reviewed: true, action, expectedHead: 2, revisionId: row.id,
    expectedGeneration: row.generation, expectedSavings: row.savings });
  const row = (await review()).versions[1];
  const remove = change(row, 'delete');
  await db.$executeRaw`UPDATE workspace_file_search SET revision = 1 WHERE item_id = ${item.id}::uuid`;
  assert.equal((await review()).versions[1].blocked, 'referenced');
  await assert.rejects(service.manageVersion(actor, item.id, '1', remove), error => error.getStatus() === 409);
  await db.$executeRaw`UPDATE workspace_file_search SET revision = 2 WHERE item_id = ${item.id}::uuid`;
  const transitions = await Promise.allSettled(['protect', 'protect'].map(action =>
    service.manageVersion(actor, item.id, '1', change(row, action))));
  assert.equal(transitions.filter(t => t.status === 'fulfilled').length, 1);
  assert.equal(transitions.find(t => t.status === 'rejected').reason.getStatus(), 409);
  const protectedRow = (await review()).versions[1];
  assert.equal(protectedRow.generation, 1);
  await service.manageVersion(actor, item.id, '1', change(protectedRow, 'release'));
  // A prior unprotected review must fail even after protection is removed.
  await assert.rejects(service.manageVersion(actor, item.id, '1', remove), error => error.getStatus() === 409);
  await db.$executeRaw`
    INSERT INTO workspace_item_revisions(id, item_id, revision, kind, name, mime_type, size_bytes, digest, storage_key, created_by)
    SELECT gen_random_uuid(), item_id, n, kind, name, mime_type, size_bytes, digest, storage_key, created_by
    FROM workspace_item_revisions CROSS JOIN generate_series(3, 72) n WHERE item_id = ${item.id}::uuid AND revision = 2`;
  await db.$executeRaw`UPDATE workspace_items SET current_revision = 72 WHERE id = ${item.id}::uuid`;
  await db.$executeRaw`UPDATE workspace_file_search SET revision = 72 WHERE item_id = ${item.id}::uuid`;
  const first = await review();
  assert.equal(first.versions.length, 40);
  assert.equal(first.before, 33);
  const next = await service.versionHistory(actor, item.id, { before: String(first.before) });
  assert.equal(next.versions.length, 32);
  assert.equal(next.before, null);
  assert.equal(next.versions.at(-1).generation, 2);
  assert.equal(next.versions.at(-1).protected, false);
  assert.deepEqual((await service.content(actor, item.id, '1')).bytes, bytes);
});

test('an expired folder with protected history survives automatic cleanup and empty bin, and remains restorable', async () => {
  const folder = (await service.createFolder(actor, command({ name: 'Protected originals', parentId: null }))).item;
  const { item } = await upload('Held original.txt', Buffer.from('Retain me'), { parentId: folder.id });
  const history = await service.versionHistory(actor, item.id);
  const [row] = history.versions;
  await service.manageVersion(actor, item.id, row.revision, command({
    reviewed: true, action: 'protect', expectedHead: history.head, revisionId: row.id,
    expectedGeneration: row.generation, expectedSavings: row.savings,
  }));
  await service.trashItem(actor, folder.id, command({}));
  await db.$executeRaw`UPDATE workspace_items SET trashed_at = clock_timestamp() - interval '31 days'
    WHERE id IN (${folder.id}::uuid, ${item.id}::uuid)`;
  const trash = await service.list(actor, { view: 'trash' });
  assert.ok(trash.items.some(entry => entry.id === folder.id));
  await assert.rejects(service.emptyBin(actor, command({})), e => e.getResponse().code === 'protected_history');
  await assert.rejects(service.restoreItem(recipient, folder.id, command({})), denied);
  await service.restoreItem(actor, folder.id, command({}));
  assert.equal((await service.versionHistory(actor, item.id)).versions[0].protected, true);
});

test('File restore requires a reviewed head and never overwrites an intervening upload or repeats a command', async () => {
  const { item } = await upload('restore-review.txt', Buffer.from('original'));
  const next = bytes => upload(item.name, Buffer.from(bytes), { targetItemId: item.id });
  const restore = input => service.restoreVersion(actor, item.id, 1, input);
  await next('second');
  const reviewed = await service.versionHistory(actor, item.id);
  await next('third');
  const bad = error => error.getStatus() === 400;
  for (const fields of [{}, { expectedHead: '3' }, { expectedHead: null }, { expectedHead: 0 }]) {
    await assert.rejects(restore(command(fields)), bad);
  }
  await assert.rejects(restore(command({ expectedHead: reviewed.head })), e => e.getResponse().code === 'history_changed');
  assert.equal((await service.content(actor, item.id)).bytes.toString(), 'third');
  const retry = command({ expectedHead: 3 });
  const receipts = await Promise.all([restore(retry), restore(retry)]);
  assert.deepEqual(receipts.map(result => result.item.revision), [4, 4]);
  assert.equal((await service.content(actor, item.id)).bytes.toString(), 'original');
  await assert.rejects(restore({ ...retry, expectedHead: 4 }), e => e.getResponse().code === 'command_conflict');
  assert.equal((await service.versionHistory(actor, item.id)).head, 4);
});
