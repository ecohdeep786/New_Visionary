import test from 'node:test';
import assert from 'node:assert/strict';
import { gradebookCsv, exportRows } from '../src/lib/gradebookExport.js';
import { classroomClient } from '../src/services/classroomClient.js';

const row = { learnerName: 'Mila, "M"', title: 'বিদ্যুৎ', points: 0, maxPoints: 10, state: 'graded' };
const csv = rows => gradebookCsv(rows, t => t, { graded: 'Graded' });
test('CSV keeps multilingual text, quotes and zero scores and omits private data', () => {
  const file = csv([{ ...row, feedback: 'private', learnerPhoto: 'private', submissionId: 'private' },
    { ...row, points: null }]);
  assert.ok(file.startsWith('\ufeff'));
  assert.ok(file.includes('"Mila, ""M""","বিদ্যুৎ","Graded","0","10"'));
  assert.ok(file.includes('"Graded","","10"'));
  assert.ok(!file.includes('private'));
});
test('cells beginning with spreadsheet operators are treated as text', () => {
  for (const value of ['=1', '  +1', '-1', '@text', '\t@text', '\rtext', '＝1', '\u200b@text']) {
    assert.ok(csv([{ ...row, learnerName: value }]).includes('"' + "'" + value + '"'));
  }
});
test('all pages use the same explicit class and assignment and an abort prevents a partial export', async () => {
  const filters = { assignmentId: 'a', status: 'all' };
  const controller = new AbortController();
  const client = { async gradebook(id, after, signal, query) {
    assert.equal(id, 'class');
    assert.equal(signal, controller.signal);
    assert.equal(query, filters);
    return after ? { items: [{ submissionId: 'second' }], nextAfter: null }
      : { items: [{ submissionId: 'first' }], nextAfter: 'first' };
  } };
  const read = () => exportRows(client, 'class', filters, controller.signal);
  assert.deepEqual((await read()).map(item => item.submissionId), ['first', 'second']);
  client.gradebook = async () => ({ items: [{ submissionId: 'first' }], nextAfter: 'first' });
  await assert.rejects(read, /Repeated/);
  client.gradebook = async () => {
    controller.abort();
    return { items: [row], nextAfter: null };
  };
  await assert.rejects(read, { name: 'AbortError' });
});

test('comment bank refuses learners, malformed lists, mismatched accounts and stale receipts', async () => {
  const scope = { personId: 't', workspaceId: 'scope' };
  const current = { version: 1, role: 'teacher', uid: 't', workspaceId: 'scope', revision: 2, comments: ['Clear reasoning.'] };
  const client = (reply, role = 'teacher') => classroomClient({ ...scope, role }, () => true, () => 't', async () => reply);
  assert.deepEqual(await client(current).comments(), current);
  for (const value of [null, [''], ['a', 'a'], ['a\nb'], ['a'.repeat(241)], Array.from({ length: 25 }, (_, i) => String(i))]) {
    await assert.rejects(client({ ...current, comments: value }).comments(), { status: 503 });
  }
  await assert.rejects(client({ ...current, uid: 'other' }).comments(), { status: 503 });
  await assert.rejects(client(current, 'student').comments(), { status: 404 });
  const id = '09999999-8888-4777-a666-333333333333';
  const command = { commandId: id, expectedRevision: 2, comments: [] };
  await assert.rejects(client(current, 'student').saveComments(command), { status: 404 });
  await assert.rejects(client({ ...current, id, commandId: id }).saveComments(command), { status: 503 });
});
