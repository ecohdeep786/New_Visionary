import assert from 'node:assert/strict';
import test from 'node:test';
import { createWorkspaceAppsClient } from '../src/services/workspaceAppsClient.js';
import { calendarLinkDay, localTimeKeyInZone, moveEventPayload, moveEventToSlotPayload } from '../src/lib/calendarFormat.js';
import { assignedTaskView, dueValueForInput, taskAssignedToAccount, taskAssigneeInfo, taskCreateFields, taskUpdateFields } from '../src/lib/taskFormat.js';
import { buildResponseSheet, isResponseDestination, mergeResponseSheet, responseSheetChanged } from '../src/lib/formFormat.js';

const itemId = '1f52d4bf-e7ac-4835-927d-7f543b86efe0';
const listId = 'c33f900d-1d3c-4b1c-b0d8-e33d0e2f767f';
const zone = 'America/New_York';

function captureWrites() {
  const calls = [];
  const client = createWorkspaceAppsClient({
    workspaceId: 'room', getAccountId: () => 'teacher',
    request: async (path, options) => {
      options.beforeSend();
      assert.equal(options.accountId, 'teacher');
      calls.push({ path, method: options.method, body: options.body });
      return { saved: true };
    },
  });
  return { calls, client };
}

test('Calendar recurring moves across the fall clock change preserve instance identity and local time', async () => {
  const event = {
    id: itemId, timezone: zone, allDay: false, isRecurring: true, instanceDate: '2026-10-31',
    startsAt: '2026-10-24T13:00:00.000Z', endsAt: '2026-10-24T14:00:00.000Z',
    occurrenceStart: '2026-10-31T13:00:00.000Z', occurrenceEnd: '2026-10-31T14:00:00.000Z',
    attendeeEmails: ['learner@example.test'], meetingId: listId,
  };
  const instance = moveEventPayload(event, { scope: 'instance', targetDateKey: '2026-11-01', timezone: 'Asia/Kolkata' });
  assert.deepEqual(instance, { startsAt: '2026-11-01T14:00:00.000Z', endsAt: '2026-11-01T15:00:00.000Z',
    timezone: zone, scope: 'instance', instanceDate: event.instanceDate });
  assert.equal(localTimeKeyInZone(instance.startsAt, zone), '09:00');
  const series = moveEventPayload(event, { scope: 'series', targetDateKey: '2026-11-01' });
  assert.deepEqual(series, { startsAt: '2026-10-25T13:00:00.000Z', endsAt: '2026-10-25T14:00:00.000Z',
    timezone: zone, scope: 'series' });
  const { calls, client } = captureWrites();
  await client.updateEvent(itemId, instance);
  await client.updateEvent(itemId, series);
  for (const [index, fields] of [instance, series].entries()) {
    const { path, method, body } = calls[index];
    assert.equal(path, '/workspaces/room/apps/calendar/events/' + itemId);
    assert.equal(method, 'PATCH');
    const { version, commandId, ...sent } = body;
    assert.equal(version, 1);
    assert.ok(commandId);
    assert.deepEqual(sent, fields, 'moving a lesson must not replace its meeting or guests');
  }
  assert.notEqual(calls[0].body.commandId, calls[1].body.commandId);
});

test('a series moved in a second timezone maps to the master wall time after spring DST begins', () => {
  const event = { timezone: zone, isRecurring: true, instanceDate: '2026-03-14',
    startsAt: '2026-03-07T14:00:00.000Z', endsAt: '2026-03-07T14:45:00.000Z',
    occurrenceStart: '2026-03-14T13:00:00.000Z', occurrenceEnd: '2026-03-14T13:45:00.000Z' };
  const moved = moveEventToSlotPayload(event, { targetDateKey: '2026-03-14', targetTime: '15:00',
    timezone: 'Europe/London', scope: 'series' });
  assert.equal(moved.startsAt, '2026-03-07T16:00:00.000Z');
  assert.equal(moved.endsAt, '2026-03-07T16:45:00.000Z');
  assert.equal(moved.timezone, zone);
  assert.equal(moved.scope, 'series');
  assert.equal(moved.instanceDate, undefined);
});

test('Tasks and Calendar agree on all-day dates on both the 23-hour and 25-hour day', t => {
  const previous = process.env.TZ;
  process.env.TZ = zone;
  t.after(() => { if (previous === undefined) delete process.env.TZ; else process.env.TZ = previous; });
  for (const [date, next, hours] of [['2026-03-08', '2026-03-09', 23], ['2026-11-01', '2026-11-02', 25]]) {
    const start = dueValueForInput(date, '', true);
    const end = dueValueForInput(next, '', true);
    assert.equal(Date.parse(end) - Date.parse(start), hours * 3_600_000);
    assert.equal(calendarLinkDay(start, zone), date);
    assert.equal(calendarLinkDay(end, zone), next);
    assert.equal(localTimeKeyInZone(dueValueForInput(date, '09:00'), zone), '09:00');
  }
});

test('assigned work uses stable account identity before matching a recycled address', () => {
  const student = { id: 'student', email: 'old@example.test' };
  const delegated = { id: 'other', assignedUid: 'peer', assignedEmail: student.email };
  const mine = { id: 'mine', assignedUid: student.id, assignedEmail: 'former@example.test' };
  const legacy = { id: 'legacy', assignedEmail: ' OLD@EXAMPLE.TEST ' };
  const rows = [delegated, { id: 'foreign-subtask', parentId: delegated.id }, mine,
    { id: 'mine-subtask', parentId: mine.id }, legacy, { id: 'unassigned' }];
  assert.deepEqual(assignedTaskView(rows, student).map(row => row.id), ['mine', 'mine-subtask', 'legacy']);
  assert.equal(taskAssignedToAccount(delegated, student), false);
  assert.equal(taskAssignedToAccount(delegated, { email: student.email }), false);
  assert.equal(taskAssignedToAccount(legacy, student), true);
  const info = taskAssigneeInfo(delegated, [
    { uid: student.id, email: student.email, displayName: 'Me', photoURL: 'mine.png' },
    { uid: 'peer', email: 'updated@example.test', displayName: 'Peer', photoURL: 'peer.png' },
  ], student);
  assert.equal(info.isSelf, false);
  assert.equal(info.displayName, 'Peer');
  assert.equal(info.email, 'updated@example.test');
  assert.equal(info.photoURL, 'peer.png');
});

test('delegating, reassigning and clearing a task never echoes a stale account ID or replaces unrelated fields', async () => {
  const { calls, client } = captureWrites();
  await client.createTask(taskCreateFields({ title: 'Practice', notes: 'Chapter 4', assignedEmail: ' Student@Example.test ',
    recurrence: 'weekly', repeatEndType: 'after', repeatEndCount: 3 }, listId));
  await client.updateTask(itemId, taskUpdateFields({ assignedUid: 'stale', assignedEmail: ' Peer@Example.test ' }));
  await client.updateTask(itemId, taskUpdateFields({ assignedEmail: null }));
  assert.equal(calls[0].body.assignedEmail, 'student@example.test');
  assert.equal(calls[0].body.listItemId, listId);
  assert.equal(calls[0].body.recurrence, 'weekly');
  assert.equal(calls[0].body.repeatEndCount, 3);
  for (const [index, assignedEmail] of ['peer@example.test', null].entries()) {
    const { path, method, body } = calls[index + 1];
    assert.equal(method, 'PATCH');
    assert.equal(path, '/workspaces/room/apps/tasks/' + itemId);
    const { version, commandId, ...fields } = body;
    assert.equal(version, 1);
    assert.ok(commandId);
    assert.deepEqual(fields, { assignedEmail });
  }
});

test('legacy Forms reconciliation replaces formulas only in answer cells and preserves personal sheet content', () => {
  const questions = [{ id: 'q', type: 'short_text', title: 'Reflection' }];
  const build = rows => buildResponseSheet('Exit ticket', questions, rows, { id: itemId });
  const rows = Array.from({ length: 150 }, (_, index) => ({
    id: 'response-' + index, submittedAt: '2026-03-07T10:00:00.000Z', answers: { q: 'Draft ' + index }, score: 1,
  }));
  const original = build(rows);
  const responseTab = original.sheets[0];
  Object.assign(responseTab.cells.D1, { f: '=1+1', fill: '#123456' });
  Object.assign(responseTab.cells.D76, { f: '=1+1', bold: true, note: 'For follow-up' });
  responseTab.cells.Z76 = { f: '=SUM(C2:C151)', bold: true };
  responseTab.charts.push({ id: 'summary', range: 'C2:C151' });
  original.sheets.unshift({ id: 'guide', name: 'Guide', cells: { D76: { f: '=1+1' } } });
  original.activeSheetId = 'guide';
  original.title = 'Private workbook';
  const snapshot = structuredClone(original);
  const detail = { item: { id: listId, kind: 'sheet' }, capabilities: { edit: true }, content: original };
  assert.equal(isResponseDestination(detail, listId, itemId), true);
  assert.equal(isResponseDestination(detail, listId, 'another-form'), false);
  assert.equal(isResponseDestination({ ...detail, capabilities: { edit: false } }, listId, itemId), false);
  rows[74] = { ...rows[74], answers: { q: '=1+1' }, score: 0 };
  const merged = mergeResponseSheet(original, build(rows));
  const tab = merged.sheets[1];
  assert.deepEqual(original, snapshot);
  assert.equal(merged.title, original.title);
  assert.equal(merged.activeSheetId, 'guide');
  assert.deepEqual(merged.sheets[0], original.sheets[0]);
  assert.deepEqual(tab.cells.D1, { v: 'Reflection', bold: true, fill: '#123456' });
  assert.deepEqual(tab.cells.D76, { v: '=1+1', bold: true, note: 'For follow-up' });
  assert.equal(tab.cells.C76.v, 0);
  assert.deepEqual(tab.cells.Z76, responseTab.cells.Z76);
  assert.deepEqual(tab.charts, responseTab.charts);
  assert.deepEqual(mergeResponseSheet(merged, build(rows)), merged, 'a duplicate sync is idempotent');
  const removed = mergeResponseSheet(merged, build([]));
  assert.deepEqual(removed.sheets[1].cells.D76, { bold: true, note: 'For follow-up' });
  assert.equal(removed.sheets[1].cells.D151, undefined);
  assert.deepEqual(removed.sheets[1].cells.Z76, responseTab.cells.Z76);
});

test('the legacy sync trigger notices middle edits once and skips replays, metadata and link switches', () => {
  const questions = [{ id: 'q', type: 'short_text', title: 'Reflection' }];
  const initial = ['one', 'two', 'three'].map(id => ({ id, answers: { q: id }, score: null }));
  const writes = [];
  let baseline = null;
  function observe(rows, sheetId = listId) {
    const changed = responseSheetChanged(baseline, sheetId, rows, questions);
    baseline = { sheetId, responses: rows };
    if (changed) writes.push(buildResponseSheet('Quiz', questions, rows).sheets[0].cells);
  }
  observe(initial);
  observe(structuredClone(initial));
  const edited = structuredClone(initial);
  edited[1].answers.q = 'corrected';
  observe(edited);
  observe(edited);
  observe(structuredClone(edited));
  observe(edited.map(row => ({ ...row, lastRead: 'changed' })));
  const scored = edited.map(row => row.id === 'two' ? { ...row, score: 0 } : row);
  observe(scored);
  observe(structuredClone(scored));
  observe(scored.slice(1));
  observe(initial, 'new-destination');
  assert.equal(writes.length, 3);
  assert.equal(writes[0].D3.v, 'corrected');
  assert.equal(writes[1].C3.v, 0);
  assert.equal(writes[2].D4, undefined);
  assert.equal(responseSheetChanged(baseline, 'new-destination', null, questions), false);
});
