import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TASK_REPEAT_END_TYPES, TASK_SORTS, addLocalDays, assignedTaskView, cleanTaskAssigneeEmail, dateKeyLocal, dueValueForInput,
  filterTaskPeople, formatTaskAttachmentMeta, formatTaskAttachmentSize, formatTaskDue, fromLocalDateTime, fromLocalDateOnly,
  isTaskOverdue, isValidTaskEmail, moveListToFirstPatch, moveTaskInOrder, recurrencePatchValue, recurrenceSelectValue,
  recurrenceUnitKey, relativeDueLabel, removeTaskAttachment, reorderPositionPatches, repeatEndFields,
  resolveTaskListSelection, sortTasks, supportedTaskSorts, supportsTaskOrder, taskAssigneeInfo, taskAssignedToAccount,
  taskAttachmentIds, taskCreateFields, taskCreateRequestBody, taskPeopleFromResponse, taskPersonInitials, taskRepeatEnd,
  taskUpdateFields, toLocalDateValue, toLocalTimeValue,
} from '../src/lib/taskFormat.js';

test('task helpers shape minimal Google Tasks create and update payloads', () => {
  assert.deepEqual(taskCreateFields({ title: '  Lab report ', notes: 'Bring notes', dueAt: null, starred: true, parentId: 'p1', recurrence: 'weekly', priority: 1, labels: ['x'] }, 'list-1'), {
    listItemId: 'list-1', title: 'Lab report', notes: 'Bring notes', dueAt: null, starred: true, parentId: 'p1', recurrence: 'weekly',
  });
  assert.equal(taskCreateFields({ title: '   ' }, 'list-1'), null);
  assert.equal(taskCreateFields({ title: 'No list' }, ''), null);
  const bare = taskCreateFields({ title: 'Bare' }, 'list-1');
  assert.equal(bare.allDay, undefined, 'default new tasks omit optional flags');
  assert.equal(bare.repeatEndType, undefined);
  assert.equal(bare.attachments, undefined);

  const dueAt = dueValueForInput('2026-12-24', '14:30', false);
  assert.deepEqual(taskUpdateFields({
    title: 'Renamed', notes: 'n', dueAt, starred: false, recurrence: 'none', position: 3,
    listItemId: 'list-2', restore: true, allDay: false, priority: 1, labels: ['x'],
  }), {
    title: 'Renamed', notes: 'n', dueAt, starred: false, recurrence: null, position: 3,
    listItemId: 'list-2', restore: true, allDay: false,
  });
  assert.deepEqual(taskUpdateFields({ recurrence: 'none' }), { recurrence: null });
  assert.deepEqual(taskUpdateFields({ title: '   ' }), {});
  assert.deepEqual(taskUpdateFields({ dueAt: null }), { dueAt: null });
  assert.equal(recurrenceSelectValue('yearly'), 'yearly');
  assert.equal(recurrenceSelectValue('weird'), 'none');
  assert.equal(recurrencePatchValue('none'), null);
  assert.equal(recurrencePatchValue('monthly'), 'monthly');
  assert.equal(recurrenceUnitKey('daily'), 'day');
  assert.equal(recurrenceUnitKey('yearly'), 'year');
  assert.equal(recurrenceUnitKey('none'), '');
});

test('task repeat ends, all-day dates and attachment payloads map to server fields', () => {
  assert.deepEqual(TASK_REPEAT_END_TYPES, ['never', 'on', 'after']);
  assert.deepEqual(repeatEndFields({ type: 'never' }), { repeatEndType: 'never', repeatEndDate: null, repeatEndCount: null });
  assert.deepEqual(repeatEndFields({ type: 'on', date: '2027-01-15' }), { repeatEndType: 'on', repeatEndDate: '2027-01-15', repeatEndCount: null });
  assert.deepEqual(repeatEndFields({ type: 'after', count: 4 }), { repeatEndType: 'after', repeatEndDate: null, repeatEndCount: 4 });
  assert.equal(repeatEndFields({ type: 'on', date: 'not-a-date' }), null);
  assert.equal(repeatEndFields({ type: 'after', count: 0 }), null);
  assert.equal(repeatEndFields({ type: 'after', count: 1000 }), null);

  assert.deepEqual(taskRepeatEnd({ recurrence: 'weekly', repeatEndType: 'on', repeatEndDate: '2027-01-15' }), { type: 'on', date: '2027-01-15', count: '' });
  assert.deepEqual(taskRepeatEnd({ recurrence: 'weekly', repeatEndType: 'after', repeatEndCount: 4 }), { type: 'after', date: '', count: '4' });
  assert.deepEqual(taskRepeatEnd({ recurrence: null, repeatEndType: 'after', repeatEndCount: 4 }), { type: 'never', date: '', count: '' });
  assert.deepEqual(taskRepeatEnd({ recurrence: 'daily', repeatEndType: 'on', repeatEndDate: 'bad' }), { type: 'never', date: '', count: '' });

  const created = taskCreateFields({
    title: 'Recurring', dueAt: dueValueForInput('2026-12-24', '', true), recurrence: 'weekly', allDay: true,
    repeatEndType: 'after', repeatEndCount: '3', attachments: ['item-1', { itemId: 'item-2' }, 'item-1'],
  }, 'list-1');
  assert.deepEqual(created, {
    listItemId: 'list-1', title: 'Recurring', notes: '', dueAt: fromLocalDateOnly('2026-12-24'), starred: false,
    parentId: null, recurrence: 'weekly', allDay: true, repeatEndType: 'after', repeatEndCount: 3,
    attachments: [{ itemId: 'item-1' }, { itemId: 'item-2' }],
  });
  const updated = taskUpdateFields({
    allDay: true, repeatEndType: 'on', repeatEndDate: '2027-01-15', repeatEndCount: null,
    attachments: ['item-1', 'item-2'],
  });
  assert.deepEqual(updated, {
    allDay: true, repeatEndType: 'on', repeatEndDate: '2027-01-15', repeatEndCount: null,
    attachments: [{ itemId: 'item-1' }, { itemId: 'item-2' }],
  });
  assert.deepEqual(taskAttachmentIds([{ itemId: 'a' }, 'b', { itemId: 'a' }, null]), ['a', 'b']);
  assert.deepEqual(removeTaskAttachment([{ itemId: 'a' }, { itemId: 'b' }], 'a'), [{ itemId: 'b' }]);

  assert.deepEqual(taskCreateRequestBody({
    listItemId: 'list-1', title: 'T', notes: 'N', dueAt: null, recurrence: 'weekly', starred: true,
    allDay: true, repeatEndType: 'after', repeatEndCount: 2, attachments: [{ itemId: 'item-1' }],
  }), {
    listItemId: 'list-1', title: 'T', notes: 'N', dueAt: null, parentId: null, recurrence: 'weekly', starred: true,
    allDay: true, repeatEndType: 'after', repeatEndCount: 2, attachments: [{ itemId: 'item-1' }],
  });
  assert.deepEqual(taskCreateRequestBody({ listItemId: 'list-1', title: 'Minimal' }), {
    listItemId: 'list-1', title: 'Minimal', notes: '', dueAt: null, parentId: null, recurrence: null,
  });
});

test('task assignee payloads map assignedEmail, clear it explicitly and stay absent when untouched', () => {
  assert.equal(cleanTaskAssigneeEmail('  Friend@Example.COM '), 'friend@example.com');
  assert.equal(cleanTaskAssigneeEmail(''), null);
  assert.equal(cleanTaskAssigneeEmail(null), null);
  assert.equal(isValidTaskEmail('friend@example.com'), true);
  assert.equal(isValidTaskEmail('friend@example'), false);
  assert.equal(isValidTaskEmail(''), false);

  const created = taskCreateFields({ title: 'Assigned task', assignedEmail: ' Friend@Example.COM ' }, 'list-1');
  assert.equal(created.assignedEmail, 'friend@example.com');
  assert.equal(taskCreateRequestBody(created).assignedEmail, 'friend@example.com');
  const bare = taskCreateFields({ title: 'Unassigned task' }, 'list-1');
  assert.equal('assignedEmail' in bare, false);
  assert.equal('assignedEmail' in taskCreateRequestBody(bare), false);

  assert.deepEqual(taskUpdateFields({ assignedEmail: ' Friend@Example.COM ' }), { assignedEmail: 'friend@example.com' });
  assert.deepEqual(taskUpdateFields({ assignedEmail: null }), { assignedEmail: null });
  assert.deepEqual(taskUpdateFields({ assignedEmail: '' }), { assignedEmail: null });
  assert.deepEqual(taskUpdateFields({ title: 'No assignee change' }), { title: 'No assignee change' });
});

test('task directory helpers resolve assignee identity, initials, filtering and the assigned-to-me view', () => {
  const people = taskPeopleFromResponse({
    people: [
      { uid: 'u1', email: 'Friend@Example.com', displayName: 'Fatima Rao', photoURL: 'https://example.test/a.png' },
      { uid: 'u1', email: 'friend@example.com' },
      { email: '' },
      { uid: 'u2', email: 'sam@example.com', displayName: 'Sam Lee', self: true },
    ],
  });
  assert.deepEqual(people, [
    { uid: 'u1', email: 'friend@example.com', displayName: 'Fatima Rao', photoURL: 'https://example.test/a.png', self: false },
    { uid: 'u2', email: 'sam@example.com', displayName: 'Sam Lee', photoURL: '', self: true },
  ]);
  assert.equal(taskPeopleFromResponse({ contacts: [{ uid: 'u3', email: 'chat@example.com', displayName: 'Chat Member' }] })[0].email, 'chat@example.com');
  assert.deepEqual(taskPeopleFromResponse(null), []);

  const info = taskAssigneeInfo({ assignedUid: 'u1', assignedEmail: 'friend@example.com' }, people, { id: 'me', email: 'self@example.com' });
  assert.equal(info.displayName, 'Fatima Rao');
  assert.equal(info.label, 'Fatima Rao');
  assert.equal(info.isSelf, false);
  assert.equal(info.initials, 'FR');
  assert.equal(info.photoURL, 'https://example.test/a.png');
  const selfInfo = taskAssigneeInfo({ assignedEmail: 'SELF@example.com' }, [], { id: 'me', email: 'self@example.com', displayName: 'Sam Lee' });
  assert.equal(selfInfo.isSelf, true);
  assert.equal(selfInfo.displayName, 'Sam Lee');
  assert.equal(selfInfo.initials, 'SL');
  assert.equal(taskAssigneeInfo(null, people, {}), null);
  assert.equal(taskPersonInitials('', 'jane.doe@example.com'), 'JD');
  assert.equal(taskPersonInitials(' ada lovelace ', ''), 'AL');
  assert.equal(taskAssignedToAccount({ assignedUid: 'me' }, { id: 'me' }), true);
  assert.equal(taskAssignedToAccount({ assignedEmail: 'me@example.com' }, { email: 'ME@example.com' }), true);
  assert.equal(taskAssignedToAccount({ assignedEmail: 'other@example.com' }, { id: 'me', email: 'me@example.com' }), false);

  assert.deepEqual(filterTaskPeople(people, 'fat', '').map(person => person.email), ['friend@example.com']);
  assert.deepEqual(filterTaskPeople(people, 'friend@example.com', 'friend@example.com'), []);
  assert.deepEqual(filterTaskPeople(people, '', '').map(person => person.email), ['friend@example.com', 'sam@example.com']);

  const view = assignedTaskView([
    { id: 'a', assignedUid: 'me' },
    { id: 'a1', parentId: 'a' },
    { id: 'b', assignedEmail: 'other@example.com' },
    { id: 'b1', parentId: 'b' },
    { id: 'c', parentId: 'b1' },
  ], { id: 'me', email: 'me@example.com' });
  assert.deepEqual(view.map(task => task.id), ['a', 'a1']);
});

test('task deep-link list selection prefers a valid list param and otherwise resolves the task list', () => {
  const lists = [{ id: 'l1' }, { id: 'l2' }];
  const lookupTasks = [{ id: 't', listItemId: 'l2' }, { id: 'done', listItemId: 'l1' }];
  assert.equal(resolveTaskListSelection({ lists, listParam: 'l2', taskId: 't', lookupTasks }), 'l2');
  assert.equal(resolveTaskListSelection({ lists, listParam: 'starred', taskId: 't' }), 'starred');
  assert.equal(resolveTaskListSelection({ lists, listParam: 'assigned', taskId: 't' }), 'assigned');
  assert.equal(resolveTaskListSelection({ lists, listParam: 'bogus', taskId: 't', lookupTasks }), 'l2');
  assert.equal(resolveTaskListSelection({ lists, listParam: '', taskId: 't', lookupTasks }), 'l2');
  assert.equal(resolveTaskListSelection({ lists, listParam: '', taskId: 'done', lookupTasks }), 'l1');
  assert.equal(resolveTaskListSelection({ lists, listParam: '', taskId: 'missing', lookupTasks }), 'l1');
  assert.equal(resolveTaskListSelection({ lists: [], listParam: '', taskId: 't', lookupTasks }), '');
});

test('task attachment metadata formats mime types and sizes honestly', () => {
  assert.equal(formatTaskAttachmentSize(0), '');
  assert.equal(formatTaskAttachmentSize('nope'), '');
  assert.equal(formatTaskAttachmentSize(512), '512 B');
  assert.equal(formatTaskAttachmentSize(1536), '1.5 KB');
  assert.equal(formatTaskAttachmentSize(10 * 1024 * 1024), '10 MB');
  assert.equal(formatTaskAttachmentMeta({ mimeType: 'application/pdf', sizeBytes: 1536 }), 'application/pdf · 1.5 KB');
  assert.equal(formatTaskAttachmentMeta({ mimeType: 'text/plain' }), 'text/plain');
  assert.equal(formatTaskAttachmentMeta({}), '');
});

test('task dates, all-day semantics, relative due labels and overdue checks follow Google Tasks wording', () => {
  const now = new Date(2026, 11, 23, 12, 0);
  assert.equal(dateKeyLocal(new Date(2026, 0, 5)), '2026-01-05');
  assert.equal(dateKeyLocal(addLocalDays(new Date(2026, 1, 28), 1)), '2026-03-01');
  assert.equal(fromLocalDateOnly('2026-12-24'), new Date(2026, 11, 24, 0, 0, 0, 0).toISOString());
  assert.equal(fromLocalDateOnly('bad'), null);
  assert.equal(dueValueForInput('2026-12-24', '14:30', false), new Date(2026, 11, 24, 14, 30, 0, 0).toISOString());
  assert.equal(dueValueForInput('2026-12-24', '', false), new Date(2026, 11, 24, 9, 0, 0, 0).toISOString());
  assert.equal(dueValueForInput('2026-12-24', '', true), fromLocalDateOnly('2026-12-24'));
  assert.equal(fromLocalDateTime(''), null);
  assert.equal(toLocalDateValue(fromLocalDateOnly('2026-12-24')), '2026-12-24');
  assert.equal(toLocalTimeValue(fromLocalDateTime('2026-12-24', '14:30')), '14:30');

  assert.equal(isTaskOverdue({ dueAt: '2026-12-20T09:00:00.000Z' }, now), true);
  assert.equal(isTaskOverdue({ dueAt: '2026-12-20T09:00:00.000Z', completedAt: '2026-12-21T09:00:00.000Z' }, now), false);
  assert.equal(isTaskOverdue({ dueAt: null }, now), false);
  const allDayToday = fromLocalDateOnly(dateKeyLocal(now));
  const allDayYesterday = fromLocalDateOnly(dateKeyLocal(addLocalDays(now, -1)));
  assert.equal(isTaskOverdue({ dueAt: allDayToday, allDay: true }, now), false, 'all-day tasks due today are not overdue');
  assert.equal(isTaskOverdue({ dueAt: allDayYesterday, allDay: true }, now), true, 'all-day tasks due before today are overdue');
  assert.equal(isTaskOverdue({ dueAt: allDayToday, allDay: true, completedAt: allDayToday }, now), false);
  assert.match(formatTaskDue(allDayToday, 'en', true), /2026/);
  assert.doesNotMatch(formatTaskDue(allDayToday, 'en', true), /\d{1,2}:\d{2}/);
  assert.match(formatTaskDue(fromLocalDateTime('2026-12-24', '14:30'), 'en', false), /2026/);
  assert.equal(formatTaskDue('not-a-date', 'en'), '');

  assert.match(relativeDueLabel(new Date(now.getTime() + 86400000), now, 'en'), /tomorrow/i);
  assert.match(relativeDueLabel(new Date(now.getTime() - 21 * 86400000), now, 'en'), /week/i);
});

test('task sort, supported sort filtering, list ordering and reorder patches stay deterministic', () => {
  const tasks = [
    { id: 'a', title: 'Beta', position: 2, dueAt: '2026-12-30T09:00:00.000Z' },
    { id: 'b', title: 'Alpha', position: 1, dueAt: null },
    { id: 'c', title: 'Gamma', position: 3, dueAt: '2026-12-24T09:00:00.000Z' },
  ];
  assert.deepEqual(sortTasks(tasks, 'my-order').map(task => task.id), ['b', 'a', 'c']);
  assert.deepEqual(sortTasks(tasks, 'title').map(task => task.id), ['b', 'a', 'c']);
  assert.deepEqual(sortTasks(tasks, 'date').map(task => task.id), ['c', 'a', 'b']);
  assert.deepEqual(supportedTaskSorts(tasks), ['my-order', 'date', 'title']);
  assert.deepEqual(supportedTaskSorts([...tasks, { id: 's', starred: true, starredAt: '2026-12-22T09:00:00.000Z' }]), ['my-order', 'date', 'starred-recently', 'title']);
  assert.deepEqual(sortTasks([
    { id: 'old', title: 'Old', position: 1, starredAt: '2026-12-20T09:00:00.000Z' },
    { id: 'none', title: 'None', position: 2 },
    { id: 'new', title: 'New', position: 3, starredAt: '2026-12-22T09:00:00.000Z' },
  ], 'starred-recently').map(task => task.id), ['new', 'old', 'none']);
  assert.ok(TASK_SORTS.some(option => option.id === 'my-order'));
  assert.ok(TASK_SORTS.some(option => option.id === 'title'));
  assert.equal(supportsTaskOrder(tasks), true);
  assert.equal(supportsTaskOrder([{ id: 'x' }]), false);
  assert.deepEqual(moveTaskInOrder(['a', 'b', 'c'], 'c', 'a'), ['c', 'a', 'b']);
  const patches = reorderPositionPatches(tasks, ['b', 'c', 'a']);
  assert.deepEqual(patches, [{ id: 'c', position: 2 }, { id: 'a', position: 3 }]);

  const lists = [
    { id: 'default', name: 'My Tasks', position: 0, revision: 1, color: '#0071e3', isDefault: true },
    { id: 'second', name: 'Work', position: 1, revision: 2, color: '#34a853' },
    { id: 'third', name: 'Home', position: 2, revision: 1 },
  ];
  assert.deepEqual(moveListToFirstPatch(lists, 'second'), {
    id: 'second', content: { color: '#34a853', position: -1 }, expectedRevision: 2,
  });
  assert.deepEqual(moveListToFirstPatch(lists, 'third'), {
    id: 'third', content: { color: '#0071e3', position: -1 }, expectedRevision: 1,
  });
  assert.equal(moveListToFirstPatch(lists, 'default'), null, 'already first list is a no-op');
  assert.equal(moveListToFirstPatch([{ id: 'x', position: 0 }], 'x'), null);
  assert.equal(moveListToFirstPatch([{ id: 'a', position: 0 }, { id: 'b', revision: 0 }], 'b'), null);
});
