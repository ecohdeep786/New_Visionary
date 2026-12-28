import assert from 'node:assert/strict';
import test from 'node:test';
import { classroomClient } from '../src/services/classroomClient.js';

const classId = '643e9d69-aa8c-44d2-a230-720fbd59eabc';
const id = '14c4451f-ab57-4c8c-9b9e-34dc24252be4';
const post = { id, revision: 1, publishAt: '2026-12-19T18:00:00.000Z', message: 'Bring your workbook.',
  replies: [], scheduled: false };
const scope = { personId: 'a', workspaceId: 'w' };
const adapter = (role, request) => classroomClient({ ...scope, role }, () => true, () => 'a', request);
const result = { version: 1, uid: 'a', workspaceId: 'w', role: 'learner', classId, nextAfter: null, items: [post] };

test('class messages are scoped and learners cannot publish, edit or receive scheduled posts', async () => {
  for (const role of ['student', 'professional']) {
    const client = adapter(role, async (path, options) => {
      assert.equal(path, '/workspaces/w/classes/' + classId + '/announcements');
      assert.ok(!options.method);
      return result;
    });
    assert.deepEqual((await client.announcements(classId)).items, [post]);
    await assert.rejects(client.postAnnouncement(classId, {}), { status: 404 });
    await assert.rejects(client.changeAnnouncement(classId, id, {}), { status: 404 });
    for (const changes of [{ classId: id }, { uid: 'another' }, { workspaceId: 'other' },
      { items: [{ ...post, scheduled: true }] }, { items: [{ ...post, replies: [{}] }] }, { nextAfter: classId }]) {
      await assert.rejects(adapter(role, async () => ({ ...result, ...changes })).announcements(classId), { status: 503 });
    }
  }
});

test('teacher changes require the matching id, receipt, revision and workspace', async () => {
  const command = { commandId: classId, action: 'move', expectedRevision: 2, message: null, replyId: null };
  const receipt = { version: 1, uid: 'a', workspaceId: 'w', role: 'teacher', commandId: classId, id, revision: 3 };
  const client = adapter('teacher', async (path, options) => {
    assert.equal(path, '/workspaces/w/classes/' + classId + '/announcements/' + id);
    assert.deepEqual(options.body, { ...command, version: 1 });
    return receipt;
  });
  assert.equal((await client.changeAnnouncement(classId, id, command)).revision, 3);
  for (const patch of [{ revision: 1 }, { uid: 'another' }, { workspaceId: 'other' }, { id: classId }, { commandId: id }]) {
    const bad = adapter('teacher', async () => ({ ...receipt, ...patch }));
    await assert.rejects(bad.changeAnnouncement(classId, id, command), { status: 503 });
  }
});
