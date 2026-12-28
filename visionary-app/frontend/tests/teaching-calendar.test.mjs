import test from 'node:test';
import assert from 'node:assert/strict';
import { calendarWeek, teacherCalendar } from '../src/lib/teacherCalendar.js';

test('local weeks retain date-only deadlines through month, year and daylight saving changes', () => {
  assert.deepEqual(calendarWeek('2027-01-01', 0), [
    '2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02',
  ]);
  assert.equal(calendarWeek('2026-03-08', 1)[0], '2026-03-15');
  assert.equal(calendarWeek('2026-03-08', -1)[6], '2026-03-07');
});

test('teacher calendar covers all classes and pages and omits drafts and work without a deadline', async () => {
  const signal = new AbortController().signal;
  const client = {
    list: async after => ({ items: [{ classId: after ? 'b' : 'a' }], nextAfter: after ? null : 'a' }),
    detail: async (classId, cursor) => ({ assignments: cursor
      ? [{ version: 1, dueDate: classId === 'b' ? '2026-12-01' : '2026-12-02' }]
      : [{ version: 1, dueDate: null }, { version: null, dueDate: '2026-12-02' }], nextAfter: cursor ? null : 'next' }),
  };
  const result = await teacherCalendar(client, signal);
  assert.equal(result.classes.length, 2);
  assert.deepEqual(result.work.map(row => row.classId), ['b', 'a']);
  client.list = async () => ({ items: [], nextAfter: 'again' });
  await assert.rejects(teacherCalendar(client, signal), /Repeated/);
});
