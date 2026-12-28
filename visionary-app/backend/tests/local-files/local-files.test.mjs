import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { randomUUID, createHash } from 'node:crypto';
import { writeFile, readFile, mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { initializeLocalFiles, createLocalFiles } from '../../scripts/local-files.mjs';
import { localFileFixture } from './fixture.mjs';

const person = (uid, role = 'student') => ({
  uid, role, email: uid + '@example.test', emailVerified: true, isPersonal: true,
  workspaceId: 'course:' + uid, ageBand: 'adult', csrfVerified: true,
});
const teacher = person('teacher', 'teacher'), student = person('student'), guest = person('guest');
const command = fields => ({ version: 1, commandId: randomUUID(), ...fields });
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
let fixture, files, server, origin, principal;

before(async () => {
  fixture = await localFileFixture();
  files = await createLocalFiles(fixture.config);
  // Only the test process sets this principal. Nothing in the HTTP request
  // selects a role. Each synthetic request finishes before the next begins.
  server = createServer((req, res) => files.handle(req, res, principal));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  origin = 'http://127.0.0.1:' + server.address().port;
});
after(async () => {
  if (server) await new Promise(resolve => server.close(resolve));
  await files?.close();
  await fixture?.close();
});

async function call(user, suffix = '', data, expected, { headers, workspace, activity = false } = {}) {
  principal = user;
  const binary = Buffer.isBuffer(data);
  const method = data === undefined ? 'GET' : binary ? 'PUT' : 'POST';
  const base = '/api/workspaces/' + encodeURIComponent(workspace ?? user?.workspaceId ?? teacher.workspaceId);
  const response = await fetch(origin + base + (activity ? '/apps' : '/files') + suffix, {
    method, headers: {
      'X-Visionary-Account': user?.uid || teacher.uid, Origin: origin,
      'Content-Type': binary ? 'application/octet-stream' : 'application/json', ...headers,
    },
    body: binary ? data : JSON.stringify(data),
  });
  assert.match(response.headers.get('cache-control'), /no-store/);
  const result = response.headers.get('content-type')?.startsWith('application/json')
    ? await response.json() : Buffer.from(await response.arrayBuffer());
  assert.equal(response.status, expected ?? (method === 'POST' ? 201 : 200),
    method + ' ' + suffix + ': ' + response.status + (result.code ? ' ' + result.code : ''));
  return result;
}

async function upload(owner, name, bytes, parentId = null, targetItemId = null) {
  const info = await call(owner, '/uploads', command({
    name, parentId, targetItemId, declaredType: name.endsWith('.pdf') ? 'application/pdf' : 'text/plain',
    declaredSize: bytes.length, expectedDigest: hash(bytes),
  }));
  const route = '/uploads/' + info.uploadId;
  await call(owner, route + '/parts/1', bytes, 409);
  await call(owner, route + '/parts/0', bytes.subarray(0, 2), 400);
  for (let i = 0; i < bytes.length; i += info.chunkBytes) {
    const data = bytes.subarray(i, i + info.chunkBytes);
    const progress = await call(owner, route + '/parts/' + i, data);
    assert.equal(progress.bytesReceived, i + data.length);
  }
  const completion = command({});
  const file = await call(owner, route + '/complete', completion);
  assert.equal((await call(owner, route + '/complete', completion)).item.id, file.item.id);
  return file.item;
}

test('rejects unsigned requests, mismatched accounts, changing personal ownership and cross-origin commands', async () => {
  await call(null, '', undefined, 403);
  await call({ ...teacher, isPersonal: false }, '', undefined, 403);
  await call({ ...teacher, role: 'organization' }, '', undefined, 403);
  await call(teacher, '', undefined, 409, { headers: { 'X-Visionary-Account': student.uid } });
  await call(teacher, '', undefined, 403, { workspace: student.workspaceId });
  await call({ ...teacher, csrfVerified: false }, '/folders', command({ name: 'No', parentId: null }), 403);
  await call(teacher, '/folders', command({ name: 'No', parentId: null }), 403, { headers: { origin: 'https://example.test' } });
  await call(teacher, '/folders', command({ name: 'No', parentId: null }), 415, { headers: { 'Content-Type': 'text/plain' } });
  await call(teacher, '/folders', command({ name: 'z'.repeat(256 * 1024), parentId: null }), 413);
  await call(teacher, '/activity?app=calendar', undefined, 400, { activity: true });
  const list = await call(teacher);
  assert.equal(list.storageLocation, 'computer');
  assert.equal(list.canShareLocally, true);
  assert.deepEqual(list.items, []);
  await call({ ...student, workspaceId: teacher.workspaceId }, '', undefined, 409);
  await call({ ...teacher, workspaceId: 'other' }, '', undefined, 409);
  await call(teacher, '/unknown', undefined, 404);
  await call(teacher, '?q=abc&q=def', undefined, 400);
});

test('multiple upload parts, cold reopen, original bytes, quota, activity, title and content search, trash and recovery', async () => {
  const folder = (await call(teacher, '/folders', command({ name: 'Algebra', parentId: null }))).item;
  const bytes = Buffer.from('Pythagoras diagram\n' + 'X'.repeat(550000));
  const file = await upload(teacher, 'Geometry.txt', bytes, folder.id);
  const path = '/items/' + file.id;
  const item = await call(teacher, path);
  assert.equal(item.item.parentId, folder.id);
  assert.equal((await call(teacher, '/usage')).usage.currentBytes, bytes.length);
  assert.ok((await call(teacher, '/folders')).items.some(x => x.id === folder.id));
  assert.equal((await call(teacher, '/items/' + folder.id + '/children')).items[0].id, file.id);
  const search = await call(teacher, '/search', { version: 1, query: { q: 'Pythagoras', view: 'home' }, people: {}, recursive: true });
  assert.equal(search.items[0].id, file.id);
  assert.equal(search.storageLocation, 'computer');
  await call(teacher, path + '/open', command({}));
  const events = await call(teacher, '/activity');
  assert.ok(events.items.some(row => row.item.id === file.id));
  const recent = await call(teacher, '/activity?app=files');
  assert.equal(recent.items[0].id, file.id);
  assert.equal(recent.items[0].action, 'opened');
  assert.equal((await call(teacher, '/activity?q=Geometry', undefined, 200, { activity: true })).items[0].id, file.id);
  await files.close();
  files = await createLocalFiles(fixture.config);
  assert.ok((await call(teacher, path + '/content?download=1')).equals(bytes));
  await call(student, path + '/content', undefined, 404);
  const key = hash(bytes);
  const original = join(fixture.config.storageRoot, 'objects', key.slice(0, 2), key);
  assert.ok((await readFile(original)).equals(bytes));
  await writeFile(original, Buffer.from('damaged'));
  await call(teacher, path + '/content', undefined, 503);
  await writeFile(original, bytes);
  await call(teacher, path + '/star', command({ starred: true }));
  await call(teacher, path + '/rename', command({ name: 'Reference.txt' }));
  await call(teacher, path + '/trash', command({}));
  assert.equal((await call(teacher, '/usage')).usage.trashBytes, bytes.length);
  await call(teacher, path + '/restore', command({}));
  assert.equal((await call(teacher, path)).item.name, 'Reference.txt');
});

test('incomplete, cancelled and mismatched uploads cannot publish or consume file quota', async () => {
  const before = (await call(student, '/usage')).usage;
  const data = Buffer.from('Homework');
  const begin = async digest => '/uploads/' + (await call(student, '/uploads', command({
    name: 'Homework.txt', parentId: null, targetItemId: null, declaredType: 'text/plain',
    declaredSize: data.length, expectedDigest: digest,
  }))).uploadId;
  const pending = await begin(hash(data));
  await call(teacher, pending, undefined, 404);
  await call(student, pending + '/complete', command({}), 409);
  assert.equal((await call(student, pending + '/cancel', command({}))).state, 'cancelled');
  await call(student, pending + '/parts/0', data, 409);
  const wrong = await begin(hash('something else'));
  await call(student, wrong + '/parts/0', data);
  const rejected = await call(student, wrong + '/complete', command({}), 409);
  assert.equal(rejected.code, 'upload_changed');
  const forged = await call(student, '/uploads', command({
    name: 'Homework.pdf', parentId: null, targetItemId: null, declaredType: 'application/pdf',
    declaredSize: data.length, expectedDigest: hash(data),
  }));
  await call(student, '/uploads/' + forged.uploadId + '/parts/0', data);
  await call(student, '/uploads/' + forged.uploadId + '/complete', command({}), 400);
  assert.deepEqual((await call(student, '/usage')).usage, before);
  assert.deepEqual((await call(student, '?q=Homework')).items, []);
});

test('verified adult sharing, stale grants, local directory and unknown-age isolation are enforced by the File services', async () => {
  await call(student);
  const restricted = { ...guest, ageBand: undefined };
  assert.equal((await call(restricted)).canShareLocally, false);
  const saved = await upload(restricted, 'Private.txt', Buffer.from('Personal study'));
  const own = '/items/' + saved.id;
  assert.equal((await call(restricted, own)).capabilities.share, false);
  await call(restricted, own + '/links', command({ capability: 'viewer', expiresInHours: 1 }), 403);
  const file = await upload(teacher, 'Lesson.txt', Buffer.from('Class exercise'));
  const path = '/items/' + file.id;
  const share = email => command({ email, capability: 'viewer' });
  await call(teacher, path + '/shares', share(guest.email), 404);
  await call(teacher, path + '/shares', share('missing@example.test'), 404);
  const grant = (await call(teacher, path + '/shares', share(student.email))).shares[0];
  assert.equal((await call(student, path)).item.capability, 'viewer');
  const shared = await call(student, '/search', { version: 1, query: { view: 'shared' }, people: { from: teacher.email } });
  assert.equal(shared.items[0].id, file.id);
  await call(student, path + '/comments', command({ body: 'No' }), 404);
  await call(teacher, path + '/shares', command({ email: student.email, capability: 'commenter' }));
  await call(student, path + '/comments', command({ body: 'Explain the first line.' }));
  assert.equal((await call(teacher, path + '/comments')).comments.length, 1);
  await call({ ...student, ageBand: 'minor' }, path, undefined, 404);
  assert.deepEqual((await call({ ...student, ageBand: 'unknown' }, '?view=shared')).items, []);
  assert.deepEqual((await call({ ...student, emailVerified: false }, '/activity?q=Lesson')).items, []);
  await call({ ...student, email: null }, path + '/content', undefined, 404);
  assert.equal((await call(student, path)).item.capability, 'commenter');
  await call({ ...teacher, ageBand: 'minor' });
  await call(student, path, undefined, 404);
  await call(teacher, path + '/shares/' + grant.id + '/revoke', command({}));
  await call(student, path, undefined, 404);
  const link = await call(teacher, path + '/links', command({ capability: 'viewer', expiresInHours: 1 }));
  const token = new URL(link.url, origin).searchParams.get('link');
  await call(restricted, '/links/redeem', command({ token }), 403);
  await call(student, '/links/redeem', command({ token }));
  assert.equal((await call(student, path)).item.capability, 'viewer');
  await call(teacher, path + '/links/' + link.link.id + '/revoke', command({}));
  await call(student, path, undefined, 404);
});

const revisionCommand = (history, revision, action) => {
  const version = history.versions.find(row => row.revision === revision);
  return command({ action, revisionId: version.id, reviewed: true, expectedHead: history.head,
    expectedSavings: version.savings, expectedGeneration: version.generation });
};

test('only the owner can manage a reviewed revision and protection survives restart and reversible parent trash', async () => {
  const folder = (await call(teacher, '/folders', command({ name: 'Notes', parentId: null }))).item;
  const first = Buffer.from('Section one'), second = Buffer.from('Section two');
  const file = await upload(teacher, 'Outline.txt', first, folder.id);
  const path = '/items/' + file.id;
  const versions = path + '/versions';
  const change = versions + '/1/manage';
  const review = () => call(teacher, versions);
  const original = await review();
  const staleDelete = revisionCommand(original, 1, 'delete');
  await call(teacher, change, staleDelete, 409);
  const protect = revisionCommand(original, 1, 'protect');
  await call(teacher, change, { ...protect, reviewed: false }, 400);
  await call(teacher, path + '/shares', command({ email: student.email, capability: 'editor' }));
  assert.equal((await call(student, path)).capabilities.manageVersions, undefined);
  await call(student, versions, undefined, 404);
  await call(student, change, protect, 404);
  const result = await call(teacher, change, protect);
  assert.equal(result.generation, 1);
  assert.deepEqual(await call(teacher, change, protect), result);
  await call(teacher, change, { ...protect, action: 'release' }, 409);
  await upload(teacher, file.name, second, null, file.id);
  await files.close();
  files = await createLocalFiles(fixture.config);
  const history = await review();
  assert.equal(history.versions[1].blocked, 'protected');
  assert.equal(history.versions[1].savings, first.length);
  await call(teacher, change, revisionCommand(history, 1, 'delete'), 409);
  const parent = '/items/' + folder.id;
  await call(teacher, parent + '/trash', command({}));
  const blocked = await call(teacher, parent + '/delete', command({}), 409);
  assert.equal(blocked.code, 'protected_history');
  await call(teacher, change, revisionCommand(history, 1, 'release'), 404);
  await call(teacher, parent + '/restore', command({}));
  await call(teacher, change, revisionCommand(history, 1, 'release'));
  await call(teacher, change, protect); // An old retry cannot re-protect.
  assert.equal((await review()).versions[1].protected, false);
  await call(teacher, change, staleDelete, 409);
  const remove = revisionCommand(await review(), 1, 'delete');
  const before = (await call(teacher, '/usage')).usage;
  await call(student, change, remove, 404);
  await call(teacher, change, remove);
  await call(teacher, change, remove);
  assert.equal((await call(teacher, '/usage')).usage.historyBytes, before.historyBytes - first.length);
  assert.ok((await call(teacher, path + '/content')).equals(second));
  await call(teacher, path + '/content?version=1', undefined, 404);
  await call(teacher, versions + '/1/restore', command({ expectedHead: history.head }), 404);
  await upload(teacher, file.name, Buffer.from('Third draft'), null, file.id);
  assert.deepEqual((await review()).versions.map(row => row.revision), [3, 2]);
  assert.deepEqual((await call(teacher, versions + '?before=3')).versions.map(row => row.revision), [2]);
  await call(teacher, parent + '/trash', command({}));
  await call(teacher, parent + '/delete', command({}));
  await call(teacher, path, undefined, 404);
});

test('an old File history cannot replace a newer upload, and a lost restore reply can be retried', async () => {
  const file = await upload(teacher, 'Review.txt', Buffer.from('first'));
  const path = '/items/' + file.id;
  const restore = path + '/versions/1/restore';
  await upload(teacher, file.name, Buffer.from('second'), null, file.id);
  const { head } = await call(teacher, path + '/versions');
  await upload(teacher, file.name, Buffer.from('third'), null, file.id);
  await call(teacher, restore, command({}), 400);
  const stale = await call(teacher, restore, command({ expectedHead: head }), 409);
  assert.equal(stale.code, 'history_changed');
  assert.equal((await call(teacher, path + '/content')).toString(), 'third');
  const latest = await call(teacher, path + '/versions');
  assert.equal(latest.head, 3);
  const retry = command({ expectedHead: latest.head });
  await call(teacher, restore, retry);
  assert.equal((await call(teacher, restore, retry)).item.revision, 4);
  assert.equal((await call(teacher, path + '/versions')).head, 4);
});

test('deleting superseded revisions preserves shared bytes, validates the head and checks reviewed savings again', async () => {
  const original = Buffer.from('The same bytes in both accounts');
  const current = Buffer.from('A different current file');
  const copy = await upload(student, 'Copy.txt', original);
  const file = await upload(teacher, 'Shared.txt', original);
  const path = '/items/' + file.id;
  const history = path + '/versions';
  await upload(teacher, file.name, original, null, file.id);
  await upload(teacher, file.name, current, null, file.id);
  const versionThree = await call(teacher, history);
  const removeFirst = revisionCommand(versionThree, 1, 'delete');
  const removeSecond = revisionCommand(versionThree, 2, 'delete');
  assert.equal(removeFirst.expectedSavings, 0);
  const used = (await call(teacher, '/usage')).usage.usedBytes;
  await call(teacher, history + '/1/manage', removeFirst);
  assert.equal((await call(teacher, '/usage')).usage.usedBytes, used);
  assert.ok((await call(teacher, path + '/content?version=2')).equals(original));
  // Same head revision, but the last logical reference within this file changed.
  await call(teacher, history + '/2/manage', removeSecond, 409);
  const latest = revisionCommand(await call(teacher, history), 2, 'delete');
  assert.equal(latest.expectedSavings, original.length);
  const key = hash(current);
  const object = join(fixture.config.storageRoot, 'objects', key.slice(0, 2), key);
  await writeFile(object, Buffer.from('corrupted'));
  await call(teacher, history + '/2/manage', latest, 503);
  assert.ok((await call(teacher, path + '/content?version=2')).equals(original));
  await writeFile(object, current);
  await call(teacher, history + '/2/manage', latest);
  assert.equal((await call(teacher, '/usage')).usage.usedBytes, used - original.length);
  assert.ok((await call(student, '/items/' + copy.id + '/content')).equals(original));
  assert.ok((await call(teacher, path + '/content')).equals(current));
});

test('anchored feedback blocks revision deletion even after resolution and upload', async () => {
  const item = await upload(student, 'Diagram.pdf', Buffer.from('%PDF-1.7\n%%EOF'));
  const path = '/items/' + item.id;
  const comment = await call(student, path + '/comments', command({ body: 'Check this point',
    anchor: { revision: 1, page: 1, x: 0.2, y: 0.3 } }));
  await call(student, path + '/comments/' + comment.comment.id + '/resolution', command({ resolved: true }));
  await upload(student, item.name, Buffer.from('%PDF-1.7\n% two\n%%EOF'), null, item.id);
  const history = await call(student, path + '/versions');
  assert.equal(history.versions[1].blocked, 'comment');
  await call(student, path + '/versions/1/manage', revisionCommand(history, 1, 'delete'), 409);
  assert.equal((await call(student, path + '/comments')).comments[0].anchor.revision, 1);
});

test('refuses mismatched storage, admin credentials, a reused database, remote hosts and production mode', async () => {
  const directory = await mkdtemp(join(await realpath(tmpdir()), 'file-empty-'));
  try {
    await assert.rejects(initializeLocalFiles({ ...fixture.setup, storageRoot: directory }));
    await assert.rejects(createLocalFiles({ ...fixture.config, storageRoot: directory }));
    await assert.rejects(createLocalFiles(fixture.setup));
    await assert.rejects(createLocalFiles({ ...fixture.config, databaseUrl: fixture.config.databaseUrl.replace('127.0.0.1', '203.0.113.1') }));
    const previous = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try { await assert.rejects(createLocalFiles(fixture.config)); }
    finally { if (previous === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = previous; }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
