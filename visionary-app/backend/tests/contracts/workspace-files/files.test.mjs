import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import fixture from '../data-02/postgres-fixture.cjs';

const { stagingDatabase, req, backend } = fixture;
let f, service, db, actor, recipient, storageRoot, folderId, fileId;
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
  await f.db.person.create({ data: { uid: 'owner' } });
  await f.db.person.create({ data: { uid: 'friend' } });
  const ws = await f.db.workspace.create({ data: { uid: 'owner', name: 'Personal', slug: 'wf-personal', isPersonal: true } });
  const friendWs = await f.db.workspace.create({ data: { uid: 'friend', name: 'Friend', slug: 'wf-friend', isPersonal: true } });
  db = f.db;
  actor = { uid: 'owner', workspaceId: ws.id };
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
      throw new Error('not found');
    },
    getUser: async uid => {
      if (uid === 'friend') return { uid, email: 'friend@example.test', emailVerified: true };
      if (uid === 'owner') return { uid, email: 'owner@example.test', emailVerified: true };
      if (uid === 'pager') return { uid, email: 'pager@example.test', emailVerified: true };
      throw new Error('not found');
    },
  }) };
  service = new WorkspaceFilesService(new WorkspaceRuntimeConnection(config), new WorkspaceFileStorage(config), admin, config);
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
  const restored = await service.restoreVersion(actor, fileId, '1', command({}));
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
  const redeemed = await service.redeemLink(recipient, command({ token }));
  assert.equal(redeemed.item.id, file.item.id);
  assert.equal(redeemed.item.capability, 'viewer');
  assert.equal((await service.list(recipient, { view: 'shared', q: 'linked' })).items.some(item => item.id === file.item.id), true);
  assert.deepEqual((await service.content(recipient, file.item.id)).bytes, Buffer.from('Linked study guide.\n'));
  await assert.rejects(() => service.renameItem(recipient, file.item.id, command({ name: 'Nope' })), error => error.getStatus() === 404);
  const shares = await service.shares(actor, file.item.id);
  assert.equal(shares.shares.some(share => share.recipientUid === 'friend' && share.viaLink), true);
  assert.equal((await service.links(actor, file.item.id)).links.length, 1);

  await service.revokeLink(actor, file.item.id, created.link.id, command({}));
  await assert.rejects(() => service.detail(recipient, file.item.id), error => error.getStatus() === 404);
  await assert.rejects(() => service.content(recipient, file.item.id), error => error.getStatus() === 404);
  assert.equal((await service.list(recipient, { view: 'shared', q: 'linked' })).items.length, 0);
  await assert.rejects(() => service.redeemLink(recipient, command({ token })), error => error.getStatus() === 404);

  const expired = await service.createLink(actor, file.item.id, command({ capability: 'editor', expiresInHours: 1 }));
  const expiredToken = new URL(expired.url, 'http://localhost').searchParams.get('link');
  await db.$executeRaw`UPDATE workspace_item_links SET expires_at = clock_timestamp() - interval '1 minute' WHERE id = ${expired.link.id}::uuid`;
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
  assert.ok((await service.list(actor, { view: 'my', date: 'custom', from: today, to: today })).items.length > 0);
  assert.equal((await service.list(actor, { view: 'my', date: 'custom', from: '2999-01-01', to: '2999-01-02' })).items.length, 0);
  await assert.rejects(() => service.list(actor, { view: 'my', date: 'custom', from: '2999-01-02', to: '2999-01-01' }), error => error.getStatus() === 400);
  await assert.rejects(() => service.list(actor, { view: 'my', type: 'spaceship' }), error => error.getStatus() === 400);

  const commented = await upload('commented.txt', Buffer.from('Commented file.\n'), { parentId: null });
  await service.addShare(actor, commented.item.id, command({ email: 'friend@example.test', capability: 'viewer' }));
  const first = await service.addComment(actor, commented.item.id, command({ body: 'First note' }));
  assert.equal(first.comment.body, 'First note');
  const view = await service.comments(recipient, commented.item.id);
  assert.equal(view.comments.some(comment => comment.id === first.comment.id), true);
  const reply = await service.addComment(recipient, commented.item.id, command({ body: 'Viewer reply' }));
  assert.equal(reply.comment.authorUid, 'friend');
  await assert.rejects(() => service.addComment(recipient, commented.item.id, command({ body: '   ' })), error => error.getStatus() === 400);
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
