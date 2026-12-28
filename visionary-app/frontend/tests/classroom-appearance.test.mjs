import test from 'node:test';
import assert from 'node:assert/strict';
import { classroomClient } from '../src/services/classroomClient.js';
import { validClassCover, coverImage } from '../src/lib/classCover.js';

const classId = '11111111-1111-4123-a123-111111111111';
const command = { commandId: '22222222-2222-4234-b234-222222222222', design: 'physics', tint: 'purple', expectedRevision: 3 };
const scope = { personId: 'role-account', workspaceId: 'teaching' };
const receipt = { version: 1, id: classId, commandId: command.commandId, uid: scope.personId,
  workspaceId: scope.workspaceId, role: 'teacher', revision: 4 };
const adapter = (role, request, active = () => true) =>
  classroomClient({ ...scope, role }, active, () => scope.personId, request);

test('only a teacher with the current account can change a class cover', async () => {
  const never = () => assert.fail('no request expected');
  for (const client of [adapter('student', never), adapter('professional', never), adapter('teacher', never, () => false)]) {
    await assert.rejects(client.updateCover(classId, command), { status: 404 });
  }
  const client = adapter('teacher', async (path, options) => {
    assert.equal(path, '/workspaces/teaching/classes/' + classId + '/cover');
    assert.deepEqual(options.body, { version: 1, ...command });
    return receipt;
  });
  assert.equal(await client.updateCover(classId, command), receipt);
});
test('a cover update must be confirmed for the requested class and version', async () => {
  for (const changes of [{ id: command.commandId }, { revision: 3 }, { revision: 5 }, { uid: 'other' }, { role: 'learner' }]) {
    const client = adapter('teacher', async () => ({ ...receipt, ...changes }));
    await assert.rejects(client.updateCover(classId, command), { status: 503 });
  }
});

test('code changes require the teacher, current class and next revision', async () => {
  for (const action of ['reset', 'disable', 'enable']) {
    const payload = { action, commandId: command.commandId, expectedRevision: 3 };
    const client = adapter('teacher', async (path, options) => {
      assert.equal(path, '/workspaces/teaching/classes/' + classId + '/code');
      assert.deepEqual(options.body, { version: 1, ...payload });
      return receipt;
    });
    assert.equal(await client.changeCode(classId, payload), receipt);
    await assert.rejects(adapter('student', () => assert.fail()).changeCode(classId, payload), { status: 404 });
    for (const patch of [{ id: command.commandId }, { revision: 3 }, { revision: 5 }]) {
      await assert.rejects(adapter('teacher', async () => ({ ...receipt, ...patch })).changeCode(classId, payload), { status: 503 });
    }
  }
});

test('disabled classes retain a teacher-only revision and are distinct from legacy codes', async () => {
  const item = { classId, name: 'Physics', subject: '', createdAt: '2026-12-19T02:00:00.000Z',
    teacherName: 'Asha', teacherDevice: 'laptop' };
  const read = (fields, learner = false) => adapter(learner ? 'student' : 'teacher', async () => ({
    ...receipt, items: [{ ...item, ...fields }], nextAfter: null, ...(learner && { role: 'learner', pending: [] }),
  })).list();
  await read({ joinCode: '12345678' });
  await read({ joinCode: null, codeRevision: 2 });
  await read({}, true);
  for (const fields of [{ joinCode: null }, { codeRevision: 1 }, { codeRevision: -1, joinCode: null }]) {
    await assert.rejects(read(fields), { status: 503 });
  }
  await assert.rejects(read({ joinCode: null, codeRevision: 2 }, true), { status: 503 });
});
test('cover choices are bounded and cannot reference remote or active content', () => {
  const cover = { design: 'auto', tint: 'auto', revision: 0 };
  assert.equal(validClassCover(cover), true);
  for (const invalid of [{ design: 'constructor' }, { tint: '#fff' }, { revision: -1 }]) {
    assert.equal(validClassCover({ ...cover, ...invalid }), false);
  }
  for (const photo of ['https://example.com', 'data:image/svg+xml;base64,SGk=', 'data:image/jpeg;base64,' + 'a'.repeat(16000)]) {
    assert.equal(coverImage(photo), '');
    assert.equal(validClassCover({ ...cover, photo }), false);
  }
});
