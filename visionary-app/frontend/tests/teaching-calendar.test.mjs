import test from 'node:test';
import assert from 'node:assert/strict';
import { calendarWeek, sortByDeadline, teacherCalendar } from '../src/lib/teacherCalendar.js';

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

test('mixed zones use the offset at the deadline and equal instants retain their original order', async () => {
  const row = (title, dueDate, dueTime) => ({ title, dueDate, dueTime, version: 1 });
  const assignments = [
    row('Untimed', '2030-07-02', null),
    row('Same instant', '2030-07-02', '08:00 America/New_York'),
    row('Noon', '2030-07-02', '12:00 UTC'),
    row('After noon', '2030-07-02', '12:15 UTC'),
    row('Previous evening', '2030-07-01', '22:00 UTC'),
    row('Next local day', '2030-07-02', '00:30 Asia/Kolkata'),
    row('Winter local', '2030-01-02', '08:00 America/New_York'),
    row('Winter UTC', '2030-01-02', '12:15 UTC'),
  ];
  const result = await teacherCalendar({
    list: async () => ({ items: [{ classId: 'a' }] }),
    detail: async () => ({ assignments }),
  }, new AbortController().signal);
  assert.deepEqual(result.work.map(item => item.title), [
    'Winter UTC', 'Winter local', 'Next local day', 'Previous evening',
    'Same instant', 'Noon', 'After noon', 'Untimed',
  ]);
  assert.equal(assignments[0].title, 'Untimed');
});

test('a time skipped by daylight saving sorts as date-only and cannot displace a real deadline', () => {
  const rows = ['02:15', '01:55', '01:45', '01:30', '03:00'].map(time => ({
    title: time, dueDate: '2027-03-14', dueTime: time + ' America/New_York',
  }));
  rows.push({ title: 'Later', dueDate: '2027-03-14', dueTime: '07:01 UTC' });
  rows.push({ title: 'Untimed', dueDate: '2027-03-14', dueTime: null });
  const ordered = sortByDeadline(rows).map(item => item.title);
  assert.deepEqual(ordered.slice(0, 3), ['01:30', '01:45', '01:55']);
  assert.deepEqual(ordered.slice(3), ['03:00', 'Later', '02:15', 'Untimed']);
});
