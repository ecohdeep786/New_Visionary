import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { classroomCopy } from '../src/lib/classroomCopy.js';
import { assignmentFileAllowed, assignmentOriginalAllowed, confirmAssignmentFile, originalFilePath, readAssignmentFile, validMaterials } from '../src/services/assignmentMaterials.js';
import { classroomClient } from '../src/services/classroomClient.js';

const scope = { personId: 'teacher', workspaceId: 'personal', role: 'teacher' };
const text = 'Angles · कोण · কোণ\nA,45\nB,75';
const digest = value => createHash('sha256').update(value).digest('hex');
const file = {
  id: 'b334ece8-a00c-41d8-80c5-4c6209d2cdf8', revision: 3, name: 'Angles.md', kind: 'file',
  mimeType: 'text/markdown', sizeBytes: Buffer.byteLength(text), digest: digest(text),
  ownerUid: scope.personId, createdBy: scope.personId, workspaceId: scope.workspaceId,
  trashedAt: null, shared: false, capability: 'owner', originKind: null, originId: null,
};

function files({ item = file, share = true, body = text, mimeType = item.mimeType } = {}) {
  const reads = [];
  return {
    reads,
    async detail(id, signal) {
      assert.equal(id, file.id);
      assert.ok(signal instanceof AbortSignal);
      reads.push('detail');
      return { item, capabilities: { share } };
    },
    async content(id, options) {
      assert.equal(id, file.id);
      assert.ok(options.signal instanceof AbortSignal);
      assert.equal(options.version, file.revision);
      reads.push('content');
      return { blob: new Blob([body]), mimeType };
    },
  };
}
const freshSignal = () => new AbortController().signal;

test('Original links accept a canonical item ID only and retain a distinct public label', () => {
  const row = { kind: 'file', title: 'Practice worksheet', content: file.id };
  assert.equal(originalFilePath(file.id), '/dashboard/files?item=' + file.id);
  assert.equal(validMaterials([row]), true);
  assert.equal(validMaterials([row, row]), false);
  for (const value of ['', null, undefined, true, ['a'], 'https://example.test/', '/dashboard/files?item=' + file.id,
    file.id + '&link=token', file.id.toUpperCase(), file.id + '\n', file.id + '#preview', file.id.replace('-4', '-1')]) {
    assert.equal(originalFilePath(value), null);
    assert.equal(validMaterials([{ ...row, content: value }]), false);
  }
  for (const change of [{ title: '' }, { title: 'name\n' }, { token: file.id }, { canRead: true }, { email: 'test@example.test' }]) {
    assert.equal(validMaterials([{ ...row, ...change }]), false);
  }
});

test('Choosing an original checks the latest authorized metadata without reading bytes, even for large PDFs', async () => {
  const pdf = { ...file, name: 'Assignment.pdf', sizeBytes: 2_000_000, mimeType: 'application/pdf' };
  assert.equal(assignmentOriginalAllowed(pdf, scope), true);
  assert.equal(assignmentFileAllowed(pdf, scope), false);
  const client = files({ item: pdf });
  assert.equal(await confirmAssignmentFile(client, pdf, scope, freshSignal(), assignmentOriginalAllowed), true);
  assert.deepEqual(client.reads, ['detail']);
  for (const change of [{ id: 'other' }, { ownerUid: 'other' }, { workspaceId: 'other' }, { createdBy: 'other' },
    { originKind: 'copy' }, { originId: 'target' }, { kind: 'shortcut' }, { shared: true }, { revision: 4 }, { trashedAt: 'today' }]) {
    const changed = files({ item: { ...pdf, ...change } });
    assert.equal(await confirmAssignmentFile(changed, pdf, scope, freshSignal(), assignmentOriginalAllowed), false);
    assert.deepEqual(changed.reads, ['detail']);
  }
});

test('The classroom access check collects every roster page with explicit booleans and rejects stale responses', async () => {
  const classId = 'ee064216-eb4f-42cd-93fe-3329d2781c81';
  const first = { enrollmentId: '2a39ed67-1e52-4fce-91bc-ab524d44ffbc', name: 'A', canOpen: false };
  const next = { enrollmentId: 'ba39ed67-1e52-4fce-91bc-ab524d44ffbc', name: 'A', canOpen: true };
  const response = { version: 1, uid: scope.personId, workspaceId: scope.workspaceId, role: scope.role, classId,
    fileId: file.id, items: [first], nextAfter: first.enrollmentId };
  const client = (request, active = () => true, role = 'teacher') =>
    classroomClient({ ...scope, role }, active, () => scope.personId, request);
  const signal = freshSignal();
  const routes = [];
  const verified = await client(async (route, options) => {
    assert.equal(options.signal, signal);
    routes.push(route);
    return routes.length === 1 ? response : { ...response, items: [next], nextAfter: null };
  }).fileAccess(classId, file.id, signal);
  const path = '/workspaces/personal/classes/' + classId + '/roster?file=' + file.id;
  assert.deepEqual(routes, [path, path + '&after=' + first.enrollmentId]);
  assert.deepEqual(verified, [first, next]);
  for (const change of [{ uid: 'other' }, { classId: file.id }, { fileId: classId }, { role: 'learner' },
    { workspaceId: 'other' }, { nextAfter: next.enrollmentId }, { items: [{ ...first, canOpen: 1 }] },
    { items: [{ ...first, canOpen: undefined }] }, { items: [first, first] }, {}]) {
    await assert.rejects(client(async () => ({ ...response, ...change })).fileAccess(classId, file.id, signal), { status: 503 });
  }
  const unexpected = async () => assert.fail('Unsigned roster query');
  await assert.rejects(client(unexpected, () => false).fileAccess(classId, file.id, signal), { status: 404 });
  await assert.rejects(client(unexpected, () => true, 'student').fileAccess(classId, file.id, signal), { status: 404 });
  await assert.rejects(client(unexpected).fileAccess(classId, 'https://example.test/', signal), { status: 404 });
  await assert.rejects(client(unexpected).fileAccess(classId, file.id, AbortSignal.abort()), { name: 'AbortError' });
});

test('Files offers only original text uploads created and owned by the active teacher in this workspace', () => {
  for (const [name, mimeType] of [['Notes.TXT', 'text/plain'], ['Notes.md', 'text/markdown'], ['data.csv', 'text/csv']]) {
    assert.equal(assignmentFileAllowed({ ...file, name, mimeType, sizeBytes: 12000 }, scope), true);
  }
  for (const change of [{ role: 'student' }, { role: 'parent' }, { workspaceId: 'other' }, { personId: 'admin' }]) {
    assert.equal(assignmentFileAllowed(file, { ...scope, ...change }), false);
  }
  for (const change of [
    { kind: 'shortcut' }, { kind: 'folder' }, { kind: 'document' }, { capability: 'viewer' }, { capability: 'editor' },
    { shared: true }, { ownerUid: 'other' }, { createdBy: 'other' }, { workspaceId: 'elsewhere' },
    { originKind: 'copy' }, { originId: 'other' }, { trashedAt: '2026-01-23' }, { digest: '' }, { revision: 0 },
    { name: 'data.json', mimeType: 'application/json' }, { name: 'wrong.csv' }, { name: 'noextension' },
    { sizeBytes: 12001 }, { sizeBytes: 0 }, { sizeBytes: null }, { mimeType: 'text/plain' },
  ]) assert.equal(assignmentFileAllowed({ ...file, ...change }, scope), false, JSON.stringify(change));
});

test('Files copy reads one authorized version and only supplies a classroom note, with no link, storage ID or permission fields', async () => {
  const client = files();
  const note = await readAssignmentFile(client, file, scope, freshSignal());
  assert.deepEqual(note, { kind: 'note', title: 'Angles.md', content: text });
  assert.equal(validMaterials([note]), true);
  assert.deepEqual(client.reads, ['detail', 'content']);
  assert.equal(await confirmAssignmentFile(client, file, scope, freshSignal()), true);
  assert.deepEqual(client.reads, ['detail', 'content', 'detail']);
});

test('No content is requested after a permission change, version change or mismatch with the selected item', async () => {
  for (const change of [{ id: 'another' }, { shared: true }, { ownerUid: 'another' }, { name: 'renamed.md' },
    { revision: 4 }, { sizeBytes: 12 }, { digest: digest('altered') }, { trashedAt: '2026-01-23' }, { capability: 'editor' }]) {
    const client = files({ item: { ...file, ...change } });
    assert.equal(await readAssignmentFile(client, file, scope, freshSignal()), null);
    assert.deepEqual(client.reads, ['detail']);
  }
  const client = files({ share: false });
  assert.equal(await readAssignmentFile(client, file, scope, freshSignal()), null);
  assert.deepEqual(client.reads, ['detail']);
  const blocked = files();
  assert.equal(await readAssignmentFile(blocked, { ...file, ownerUid: 'other' }, scope, freshSignal()), null);
  assert.deepEqual(blocked.reads, []);
});

test('A stale review cannot attach after access is revoked, the source is renamed or a newer version appears', async () => {
  const controller = new AbortController();
  const preview = await readAssignmentFile(files(), file, scope, controller.signal);
  assert.equal(preview.content, text);
  for (const change of [{ share: false }, { item: { ...file, name: 'different.md' } }, { item: { ...file, revision: 4 } }]) {
    assert.equal(await confirmAssignmentFile(files(change), file, scope, controller.signal), false);
  }
  controller.abort();
  const client = files();
  await assert.rejects(readAssignmentFile(client, file, scope, controller.signal), { name: 'AbortError' });
  assert.deepEqual(client.reads, []);
});

test('The copied text must match its recorded digest, byte count, MIME type and UTF-8 constraints', async () => {
  for (const mismatch of [{ body: 'too short' }, { body: text.replace('45', '50') }, { mimeType: 'text/html' }]) {
    assert.equal(await readAssignmentFile(files(mismatch), file, scope, freshSignal()), null);
  }
  for (const body of [Buffer.from([0xff]), Buffer.from('  \n'), Buffer.from('A\0B')]) {
    const item = { ...file, digest: digest(body), sizeBytes: body.length };
    assert.equal(await readAssignmentFile(files({ item, body }), item, scope, freshSignal()), null);
  }
});

test('The classroom file picker exposes English, Hindi and Bengali copy for actions and recovery', () => {
  const source = readFileSync(new URL('../src/components/dashboard/AssignmentFilePicker.jsx', import.meta.url), 'utf8');
  const access = readFileSync(new URL('../src/components/dashboard/AssignmentFileAccess.jsx', import.meta.url), 'utf8');
  const labels = ['From File', 'Open original in Visionary File', ...(source + access).matchAll(/\bt\('([^']+)'/g)].map(match => typeof match === 'string' ? match : match[1]);
  for (const key of labels) {
    assert.equal(classroomCopy('en')(key), key);
    assert.match(classroomCopy('hi')(key), /\p{Script=Devanagari}/u, key);
    assert.match(classroomCopy('bn')(key), /\p{Script=Bengali}/u, key);
  }
});

test('A long imported name is shortened at a complete character before validation', async () => {
  const item = { ...file, name: 'a'.repeat(99) + '📐.md' };
  const result = await readAssignmentFile(files({ item }), item, scope, freshSignal());
  assert.equal(result.title, 'a'.repeat(99));
  assert.equal(validMaterials([result]), true);
});

test('Closing the picker while the authority check runs cancels the subsequent content read', async () => {
  const controller = new AbortController();
  const client = files();
  const pending = readAssignmentFile(client, file, scope, controller.signal);
  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  assert.deepEqual(client.reads, ['detail']);
});
