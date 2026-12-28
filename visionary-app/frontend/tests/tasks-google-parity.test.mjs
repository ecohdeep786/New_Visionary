import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { workspaceAppsCopy } from '../src/lib/workspaceAppsCopy.js';
import {
  RECURRENCE_UNIT_KEYS, TASK_RECURRENCES, TASK_REPEAT_END_TYPES, TASK_SORTS, addLocalDays, cleanTaskTitle, dateKeyLocal,
  dueValueForInput, formatTaskDue, fromLocalDateOnly, fromLocalDateTime, isTaskOverdue, moveListToFirstPatch, moveTaskInOrder,
  recurrencePatchValue, recurrenceSelectValue, recurrenceUnitKey, relativeDueLabel, removeTaskAttachment,
  reorderPositionPatches, repeatEndFields, sortTasks, supportedTaskSorts, supportsTaskOrder, taskAttachmentIds,
  taskCreateFields, taskCreateRequestBody, taskRepeatEnd, taskUpdateFields, toLocalDateValue, toLocalTimeValue,
} from '../src/lib/taskFormat.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = path => readFileSync(join(root, path), 'utf8');

test('task date helpers convert local wall time, all-day dates and overdue state without presets or default creation dates', () => {
  const local = new Date(2026, 11, 23, 9, 30, 0, 0);
  const iso = local.toISOString();
  assert.equal(toLocalDateValue(iso), '2026-12-23');
  assert.equal(toLocalTimeValue(iso), '09:30');
  assert.equal(toLocalDateValue(''), '');
  assert.equal(toLocalTimeValue('not-a-date'), '');
  assert.equal(fromLocalDateTime('2026-12-23', '09:30'), iso);
  assert.equal(fromLocalDateTime('2026-12-23'), new Date(2026, 11, 23, 9, 0, 0, 0).toISOString());
  assert.equal(fromLocalDateTime('2026-12-23', ''), new Date(2026, 11, 23, 9, 0, 0, 0).toISOString());
  assert.equal(fromLocalDateTime(''), null);
  assert.equal(fromLocalDateTime('not-a-date', '09:00'), null);
  assert.equal(fromLocalDateOnly('2026-12-23'), new Date(2026, 11, 23, 0, 0, 0, 0).toISOString());
  assert.equal(fromLocalDateOnly('bad'), null);
  assert.equal(dueValueForInput('2026-12-23', '', true), fromLocalDateOnly('2026-12-23'));
  assert.equal(dueValueForInput('2026-12-23', '14:30', false), new Date(2026, 11, 23, 14, 30, 0, 0).toISOString());
  assert.equal(dueValueForInput('2026-12-23', '', false), new Date(2026, 11, 23, 9, 0, 0, 0).toISOString());
  assert.equal(dateKeyLocal(local), '2026-12-23');
  assert.equal(dateKeyLocal(addLocalDays(new Date(2026, 1, 28), 1)), '2026-03-01');

  assert.equal(isTaskOverdue({ dueAt: '2026-12-22T10:00:00.000Z', completedAt: null }, new Date('2026-12-23T10:00:00.000Z')), true);
  assert.equal(isTaskOverdue({ dueAt: '2026-12-24T10:00:00.000Z' }, new Date('2026-12-23T10:00:00.000Z')), false);
  assert.equal(isTaskOverdue({ dueAt: '2026-12-22T10:00:00.000Z', completedAt: '2026-12-22T11:00:00.000Z' }, new Date('2026-12-23T10:00:00.000Z')), false);
  assert.equal(isTaskOverdue({ dueAt: 'invalid' }, new Date('2026-12-23T10:00:00.000Z')), false);
  assert.equal(isTaskOverdue(null), false);
  const now = new Date(2026, 11, 23, 12, 0, 0, 0);
  assert.equal(isTaskOverdue({ dueAt: fromLocalDateOnly('2026-12-23'), allDay: true }, now), false);
  assert.equal(isTaskOverdue({ dueAt: fromLocalDateOnly('2026-12-22'), allDay: true }, now), true);
});

test('relative due labels read like Google Tasks chips', () => {
  const base = new Date(2026, 11, 23, 10, 15, 0, 0);
  const dueOn = offset => fromLocalDateTime(dateKeyLocal(addLocalDays(base, offset)), '09:00');
  assert.equal(relativeDueLabel(dueOn(0), base, 'en'), 'today');
  assert.equal(relativeDueLabel(dueOn(1), base, 'en'), 'tomorrow');
  assert.equal(relativeDueLabel(dueOn(-1), base, 'en'), 'yesterday');
  assert.equal(relativeDueLabel(dueOn(-3), base, 'en'), '3 days ago');
  assert.equal(relativeDueLabel(dueOn(-322), base, 'en'), '46 weeks ago');
  assert.equal(relativeDueLabel(dueOn(20), base, 'en'), 'in 3 weeks');
  assert.equal(relativeDueLabel('', base, 'en'), '');
  assert.equal(relativeDueLabel('not-a-date', base, 'en'), '');
  assert.match(formatTaskDue(dueOn(-1), 'en'), /2026/);
  assert.equal(formatTaskDue('not-a-date', 'en'), '');
  assert.match(formatTaskDue(fromLocalDateOnly('2026-12-23'), 'en', true), /2026/);
  assert.doesNotMatch(formatTaskDue(fromLocalDateOnly('2026-12-23'), 'en', true), /\d{1,2}:\d{2}/);
});

test('task sorting supports My order, Date, Title and data-gated Deadline / Starred recently', () => {
  assert.deepEqual(TASK_SORTS.map(option => option.id), ['my-order', 'date', 'deadline', 'starred-recently', 'title']);
  assert.deepEqual(TASK_SORTS.map(option => option.label), ['My order', 'Date', 'Deadline', 'Starred recently', 'Title']);
  assert.deepEqual(supportedTaskSorts([]), ['my-order', 'date', 'title']);
  assert.deepEqual(supportedTaskSorts([{ id: 'a', deadlineAt: '2026-12-24T09:00:00.000Z', starredAt: '2026-12-22T09:00:00.000Z' }]), ['my-order', 'date', 'deadline', 'starred-recently', 'title']);

  const tasks = [
    { id: 'b', title: 'beta', position: 2, createdAt: '2026-12-20T09:00:00.000Z', dueAt: '2026-12-24T09:00:00.000Z' },
    { id: 'a', title: 'Alpha', position: 1, createdAt: '2026-12-21T09:00:00.000Z', dueAt: null },
    { id: 'c', title: 'gamma', position: 3, createdAt: '2026-12-19T09:00:00.000Z', dueAt: '2026-12-22T09:00:00.000Z' },
  ];
  assert.deepEqual(tasks.map(task => task.id), ['b', 'a', 'c']);
  const ordered = sortTasks(tasks, 'my-order');
  assert.deepEqual(ordered.map(task => task.id), ['a', 'b', 'c']);
  assert.notEqual(ordered, tasks, 'sorting returns a new array');
  assert.deepEqual(tasks.map(task => task.id), ['b', 'a', 'c'], 'sorting leaves the input order untouched');
  assert.deepEqual(sortTasks(tasks, 'date').map(task => task.id), ['c', 'b', 'a']);
  assert.deepEqual(sortTasks(tasks, 'title').map(task => task.id), ['a', 'b', 'c']);
  assert.deepEqual(sortTasks(tasks, 'unknown').map(task => task.id), ['a', 'b', 'c']);

  const starred = [
    { id: 'old', title: 'Old', position: 1, starredAt: '2026-12-20T09:00:00.000Z' },
    { id: 'none', title: 'None', position: 2 },
    { id: 'new', title: 'New', position: 3, starredAt: '2026-12-22T09:00:00.000Z' },
  ];
  assert.deepEqual(sortTasks(starred, 'starred-recently').map(task => task.id), ['new', 'old', 'none']);
  const deadlines = [
    { id: 'later', title: 'Later', position: 1, deadlineAt: '2026-12-25T09:00:00.000Z' },
    { id: 'none', title: 'None', position: 2 },
    { id: 'sooner', title: 'Sooner', position: 3, deadlineAt: '2026-12-23T09:00:00.000Z' },
  ];
  assert.deepEqual(sortTasks(deadlines, 'deadline').map(task => task.id), ['sooner', 'later', 'none']);
});

test('recurrence mapping and repeat ends use backend values with Google day/week/month/year wording', () => {
  assert.deepEqual(TASK_RECURRENCES, ['daily', 'weekly', 'monthly', 'yearly']);
  assert.deepEqual(TASK_REPEAT_END_TYPES, ['never', 'on', 'after']);
  assert.deepEqual(RECURRENCE_UNIT_KEYS, { daily: 'day', weekly: 'week', monthly: 'month', yearly: 'year' });
  assert.equal(recurrenceSelectValue('weekly'), 'weekly');
  assert.equal(recurrenceSelectValue(null), 'none');
  assert.equal(recurrenceSelectValue('sometimes'), 'none');
  assert.equal(recurrencePatchValue('yearly'), 'yearly');
  assert.equal(recurrencePatchValue('none'), null);
  assert.equal(recurrencePatchValue('sometimes'), null);
  assert.equal(recurrenceUnitKey('daily'), 'day');
  assert.equal(recurrenceUnitKey('weekly'), 'week');
  assert.equal(recurrenceUnitKey('monthly'), 'month');
  assert.equal(recurrenceUnitKey('yearly'), 'year');
  assert.equal(recurrenceUnitKey(null), '');
  assert.equal(cleanTaskTitle('  Lab report  '), 'Lab report');
  assert.equal(cleanTaskTitle('x'.repeat(240)).length, 200);
  assert.deepEqual(repeatEndFields({ type: 'on', date: '2027-01-15' }), { repeatEndType: 'on', repeatEndDate: '2027-01-15', repeatEndCount: null });
  assert.deepEqual(repeatEndFields({ type: 'after', count: 3 }), { repeatEndType: 'after', repeatEndDate: null, repeatEndCount: 3 });
  assert.equal(repeatEndFields({ type: 'on', date: '' }), null);
  assert.equal(repeatEndFields({ type: 'after', count: 0 }), null);
  assert.deepEqual(taskRepeatEnd({ recurrence: 'daily', repeatEndType: 'after', repeatEndCount: 5 }), { type: 'after', date: '', count: '5' });
});

test('task payload helpers emit Google Tasks fields with opt-in assignee and never legacy priority or labels', () => {
  const created = taskCreateFields({ title: '  Lab report  ', notes: 'Bring goggles', starred: true, parentId: 'parent-1', recurrence: 'weekly' }, 'list-1');
  assert.deepEqual(created, {
    listItemId: 'list-1', title: 'Lab report', notes: 'Bring goggles', dueAt: null, starred: true,
    parentId: 'parent-1', recurrence: 'weekly',
  });
  assert.deepEqual(Object.keys(created).sort(), ['dueAt', 'listItemId', 'notes', 'parentId', 'recurrence', 'starred', 'title']);
  assert.equal(taskCreateFields({ title: '   ' }, 'list-1'), null);
  assert.equal(taskCreateFields({ title: 'No list' }, ''), null);
  const bare = taskCreateFields({ title: 'Just a title' }, 'list-1');
  assert.equal(bare.dueAt, null, 'new tasks do not get a default due date');
  assert.equal(bare.starred, false);
  assert.equal(bare.notes, '');
  assert.equal(bare.parentId, null);
  assert.equal(bare.recurrence, null);
  assert.equal('assignedEmail' in bare, false, 'unassigned tasks omit assignedEmail');

  const assigned = taskCreateFields({ title: 'Assigned task', assignedEmail: ' Tutor@Example.COM ' }, 'list-1');
  assert.equal(assigned.assignedEmail, 'tutor@example.com');
  assert.equal(taskCreateRequestBody(assigned).assignedEmail, 'tutor@example.com');

  const allDayDue = dueValueForInput('2026-12-24', '', true);
  const createdExtended = taskCreateFields({
    title: 'All-day repeating', dueAt: allDayDue, recurrence: 'weekly', allDay: true,
    repeatEndType: 'after', repeatEndCount: '3', attachments: ['item-1'],
  }, 'list-1');
  assert.deepEqual(createdExtended, {
    listItemId: 'list-1', title: 'All-day repeating', notes: '', dueAt: allDayDue, starred: false,
    parentId: null, recurrence: 'weekly', allDay: true, repeatEndType: 'after', repeatEndCount: 3,
    attachments: [{ itemId: 'item-1' }],
  });

  const due = fromLocalDateTime('2026-12-24', '14:30');
  const updated = taskUpdateFields({
    title: '  Renamed  ', notes: 'Details', dueAt: due, starred: true, parentId: null, recurrence: 'yearly',
    priority: 1, labels: ['science'], assignedEmail: 'Tutor@Example.com', position: 4,
  });
  assert.deepEqual(updated, {
    title: 'Renamed', notes: 'Details', dueAt: due, starred: true, parentId: null, recurrence: 'yearly',
    position: 4, assignedEmail: 'tutor@example.com',
  });
  assert.deepEqual(taskUpdateFields({ assignedEmail: null }), { assignedEmail: null });
  assert.deepEqual(taskUpdateFields({ assignedEmail: '' }), { assignedEmail: null });
  assert.deepEqual(taskUpdateFields({ recurrence: 'none' }), { recurrence: null });
  assert.deepEqual(taskUpdateFields({ title: '   ' }), {});
  assert.deepEqual(taskUpdateFields({ dueAt: null }), { dueAt: null });
  assert.deepEqual(taskUpdateFields({ listItemId: 'list-2', restore: true, allDay: true }), {
    listItemId: 'list-2', restore: true, allDay: true,
  });
  assert.deepEqual(taskUpdateFields({
    repeatEndType: 'on', repeatEndDate: '2027-01-15', repeatEndCount: null, attachments: ['item-1', 'item-2'],
  }), {
    repeatEndType: 'on', repeatEndDate: '2027-01-15', repeatEndCount: null,
    attachments: [{ itemId: 'item-1' }, { itemId: 'item-2' }],
  });
  assert.equal('priority' in updated || 'labels' in updated, false);

  assert.deepEqual(taskCreateRequestBody({
    listItemId: 'list-1', title: 'Extended', notes: '', dueAt: allDayDue, recurrence: 'daily', allDay: true,
    repeatEndType: 'on', repeatEndDate: '2027-01-01', attachments: [{ itemId: 'item-1' }],
    assignedEmail: 'tutor@example.com',
  }), {
    listItemId: 'list-1', title: 'Extended', notes: '', dueAt: allDayDue, parentId: null, recurrence: 'daily',
    assignedEmail: 'tutor@example.com',
    allDay: true, repeatEndType: 'on', repeatEndDate: '2027-01-01', attachments: [{ itemId: 'item-1' }],
  });
  assert.deepEqual(taskAttachmentIds([{ itemId: 'a' }, 'b', 'a']), ['a', 'b']);
  assert.deepEqual(removeTaskAttachment([{ itemId: 'a' }, { itemId: 'b' }], 'a'), [{ itemId: 'b' }]);
});

test('task ordering helpers move rows, derive persisted position patches and move lists to first position', () => {
  assert.equal(supportsTaskOrder([{ position: 1 }, { position: 4 }]), true);
  assert.equal(supportsTaskOrder([{ position: 0 }]), true);
  assert.equal(supportsTaskOrder([]), false);
  assert.equal(supportsTaskOrder(null), false);
  assert.equal(supportsTaskOrder([{ position: 1 }, {}]), false);
  assert.equal(supportsTaskOrder([{ position: '1' }]), false);

  assert.deepEqual(moveTaskInOrder(['a', 'b', 'c'], 'a', 'c'), ['b', 'c', 'a']);
  assert.deepEqual(moveTaskInOrder(['a', 'b', 'c'], 'c', 'a'), ['c', 'a', 'b']);
  assert.deepEqual(moveTaskInOrder(['a', 'b', 'c'], 'b', 'b'), ['a', 'b', 'c']);
  assert.deepEqual(moveTaskInOrder(['a', 'b', 'c'], 'x', 'a'), ['a', 'b', 'c']);
  assert.deepEqual(moveTaskInOrder(null, 'a', 'b'), []);

  const tasks = [
    { id: 'a', position: 1, canEdit: true },
    { id: 'b', position: 2, canEdit: true },
    { id: 'c', position: 3, canEdit: true },
    { id: 'd', position: 4, canEdit: false },
  ];
  assert.deepEqual(reorderPositionPatches(tasks, ['b', 'a', 'c']), [{ id: 'b', position: 1 }, { id: 'a', position: 2 }]);
  assert.deepEqual(reorderPositionPatches(tasks, ['a', 'b', 'c']), []);
  assert.deepEqual(reorderPositionPatches(tasks, ['d', 'a', 'b', 'c']), [{ id: 'a', position: 2 }, { id: 'b', position: 3 }, { id: 'c', position: 4 }]);
  assert.deepEqual(reorderPositionPatches(tasks, ['a', 'missing', 'b']), [{ id: 'b', position: 3 }]);
  assert.deepEqual(reorderPositionPatches(null, ['a']), []);

  const lists = [
    { id: 'default', name: 'My Tasks', position: 0, revision: 1, color: '#0071e3', isDefault: true },
    { id: 'work', name: 'Work', position: 1, revision: 2, color: '#34a853' },
  ];
  assert.deepEqual(moveListToFirstPatch(lists, 'work'), {
    id: 'work', content: { color: '#34a853', position: -1 }, expectedRevision: 2,
  });
  assert.equal(moveListToFirstPatch(lists, 'default'), null);
});

test('Tasks page implements the minimal Google Tasks structure with real restore, move, repeat-end, all-day, list and attachment depth', () => {
  const page = read('src/pages/dashboard/WorkspaceTasks.jsx');
  const format = read('src/lib/taskFormat.js');
  const client = read('src/services/workspaceAppsClient.js');
  const filesClient = read('src/services/workspaceFilesClient.js');
  assert.match(page, /import '@\/styles\/workspace-apps\.css';/);
  assert.ok(page.indexOf("import '@/styles/workspace-tasks.css';") > page.indexOf("import '@/styles/workspace-apps.css';"));
  assert.ok(page.indexOf("import '@/styles/tasks-google-material3.css';") > page.indexOf("import '@/styles/workspace-tasks.css';"));
  assert.match(page, /from '@\/lib\/taskFormat'/);
  assert.doesNotMatch(page, /\bfetch\s*\(/);

  const usedClientMethods = [...new Set([...page.matchAll(/client\.([A-Za-z0-9_]+)\(/g)].map(match => match[1]))].sort();
  assert.deepEqual(usedClientMethods, [
    'completeTask', 'createTask', 'createTaskList', 'deleteTask', 'renameItem', 'restoreItem', 'save', 'taskLists',
    'tasks', 'trashItem', 'updateTask',
  ]);
  for (const method of usedClientMethods) assert.match(client, new RegExp(`\\b${method}\\(`), `${method} exists on the workspace apps client`);
  const usedFilesMethods = [...new Set([...page.matchAll(/filesClient\.([A-Za-z0-9_]+)\(/g)].map(match => match[1]))].sort();
  assert.deepEqual(usedFilesMethods, ['content', 'detail', 'list', 'rename', 'restore', 'trash']);
  for (const method of usedFilesMethods) assert.match(filesClient, new RegExp(`\\b${method}\\(`), `${method} exists on the workspace files client`);

  for (const token of [
    'tasks-list-picker', 'tasks-divider', 'tasks-add-row', 'tasks-add-icon', 'tasks-add-input',
    'tasks-list-options-btn', 'tasks-row', 'tasks-row-title', 'tasks-star', 'tasks-row-menu-btn', 'tasks-due-chip',
    'tasks-details-chip', 'tasks-subtasks', 'tasks-subtask-form', 'tasks-completed-section', 'tasks-completed-toggle',
    'tasks-detail-panel', 'tasks-detail-title', 'tasks-detail-notes', 'tasks-detail-datetime', 'tasks-detail-subtask-form',
    'tasks-delete-btn', 'tasks-list-picker-menu', 'tasks-list-options-menu', 'tasks-row-menu', 'tasks-menu',
    'tasks-empty', 'tasks-snackbar', 'tasks-snackbar-action', 'tasks-detail-allday', 'tasks-detail-repeat-ends',
    'tasks-detail-attachments', 'tasks-attachment-dialog', 'tasks-attachment-list', 'tasks-attachment-option',
    'tasks-attachment-chip', 'tasks-menu-item-note', 'tasks-menu-check-spacer',
    'tasks-detail-assignee', 'tasks-assignee-current', 'tasks-assignee-avatar', 'tasks-assignee-chip',
    'tasks-assignee-chip-label', 'tasks-assignee-form', 'tasks-assignee-input', 'tasks-assignee-suggestions',
    'tasks-assignee-suggestion', 'tasks-assignee-hint', 'tasks-assignee-suggestion-text', 'tasks-assign-self-btn',
    'tasks-attachment-open', 'tasks-attachment-text', 'tasks-attachment-name', 'tasks-attachment-meta', 'tasks-attachment-alert',
  ]) {
    assert.ok(page.includes(token) || format.includes(token), `Tasks exposes ${token}`);
  }
  assert.doesNotMatch(page, /tasks-wordmark/);
  assert.match(page, /<h1 className="tasks-sr-only">\{t\('Tasks'\)\}<\/h1>/);
  // Embed-density icon sizes: 20px add/check/picker/options, 16px due/details.
  assert.match(page, /<CircleCheck size=\{20\} \/>/);
  assert.match(page, /<Plus className="tasks-add-icon-plus" size=\{10\} \/>/);
  assert.match(page, /<ChevronDown size=\{20\} aria-hidden="true" \/>/);
  assert.match(page, /<Clock size=\{16\} aria-hidden="true" \/>\{relativeDueLabel/);
  assert.match(page, /<Mail size=\{16\} aria-hidden="true" \/>/);
  assert.match(page, /<CheckCircle2 size=\{20\} aria-hidden="true" \/> : <Circle size=\{20\} aria-hidden="true" \/>/);

  for (const label of [
    'Add a task', 'List options', 'Task options', 'Starred tasks', 'Create a new list', 'Done', 'List name', 'Sort by',
    'Print list', 'Delete all completed tasks', 'Rename list', 'Delete list', 'Add to starred', 'Remove from starred',
    'Add a subtask', 'Completed', 'Description', 'Add details', 'Add date/time', 'Date and time', 'Repeat',
    'Does not repeat', 'Repeats every', 'Details', 'Task could not be saved.', 'Task could not be updated.',
    'Task could not be deleted.', 'List could not be created.', 'List could not be updated.', 'List could not be deleted.',
    'Undo', 'Task deleted', 'Task list is now deleted', 'Clean up old tasks', 'Move list to first position', 'All day', 'Ends',
    'Never', 'On date', 'After', 'Attachments', 'Add attachment', 'Move to {list}', 'No tasks yet',
    'Assigned to', 'Assigned to me', 'Assigned to you', 'Unassigned', 'Unassign', 'Assign to me',
    'Assign to a workspace member', 'Email address', 'Search for people', 'No matching people', 'No people found.',
    'People could not be loaded.', 'Assignment could not be updated.', 'Enter a valid email address.',
    'Open attachment', 'Download attachment', 'Attachment is unavailable.', 'No tasks here',
  ]) {
    assert.ok(page.includes(label) || format.includes(label), `Tasks copy key ${label} is used`);
  }

  // Removed Todoist-style architecture: no rail, labels, priority, board, quick add, search, view tabs, share or modals.
  for (const removed of [
    'tasks-rail', 'tasks-board', 'tasks-quick-add', 'tasks-label-filter', 'tasks-filter-chip', 'tasks-view-select',
    'tasks-layout-toggle', 'tasks-presets', 'tasks-inspector', 'tasks-due-presets', 'ResourceShareDialog', 'EmptyArtwork',
    'Task view', 'Task layout', 'Quick add task', 'New task', 'Share list', 'Task details', 'Edit task',
    'Move up', 'Move down', 'Drag to reorder', 'Priority', 'Labels',
    'Nothing completed yet', 'No matching tasks', 'No tasks with this label.', 'Priority updated',
    'Task created', 'Task updated', 'Save notes', 'Edit notes', 'Add notes', 'Edit title', 'No due date',
    'Drop tasks here', 'Changing lists is not available yet.',
  ]) {
    assert.ok(!page.includes(removed), `Tasks page no longer includes ${removed}`);
  }
  assert.doesNotMatch(page, /\bDialog\b|ResourceShareDialog|EmptyArtwork/);
  for (const legacyHelper of [
    'PRIORITY_LABELS', 'PRIORITY_COLUMNS', 'parseQuickTask', 'quickTaskFields', 'normalizeTaskLabels', 'parseLabelsText',
    'collectTaskLabels', 'filterTasksByLabel', 'groupTasksByPriority', 'boardColumns', 'subtaskProgress',
    'taskDialogFromTask', 'taskFormFields', 'dueDatePreset', 'duePresetIso',
  ]) {
    assert.doesNotMatch(format, new RegExp(`export (?:const|function) ${legacyHelper}\\b`), `${legacyHelper} is removed`);
  }

  // Deep links, add-row flow and no default due date.
  assert.match(page, /const selectedListParam = params\.get\('list'\);/);
  assert.match(page, /const assignedMode = selectedListParam === 'assigned';/);
  assert.match(page, /const deepTaskId = params\.get\('task'\);/);
  assert.match(page, /if \(deepTaskId\) setSelectedTaskId\(deepTaskId\)/);
  // Calendar "Open in Tasks" keeps the list param, or resolves the task's own list.
  assert.match(page, /const listParamValid = useMemo\(\(\) => Boolean\(selectedListParam && lists\.some\(list => list\.id === selectedListParam\)\), \[lists, selectedListParam\]\);/);
  assert.match(page, /const deepListLookupNeeded = Boolean\(deepTaskId && !pseudoMode && !listParamValid && listsQuery\.isSuccess && lists\.length > 0\);/);
  assert.match(page, /client\.tasks\(\{ view: 'all' \}, signal\),[\s\S]*?client\.tasks\(\{ view: 'completed' \}, signal\),/);
  assert.match(page, /resolveTaskListSelection\(\{ lists, listParam: selectedListParam, taskId: deepTaskId, lookupTasks: deepTaskLookupQuery\.data \|\| \[\] \}\)/);
  assert.match(page, /if \(listParamValid\) return;/);
  assert.match(page, /if \(resolvedListId\) next\.set\('list', resolvedListId\);/);
  assert.match(page, /if \(deepLookupPending\) return;/);
  assert.match(page, /const loading = listsQuery\.isPending \|\| deepLookupPending \|\| \(Boolean\(taskScopeId\) && tasksQuery\.isPending\);/);
  assert.match(page, /const newTask = params\.get\('new'\) === '1';/);
  assert.match(page, /setAddTitle\(newTaskTitle\)/);
  assert.match(page, /pendingNotesRef\.current = newTaskNotes/);
  assert.match(page, /next\.delete\('new'\); next\.delete\('title'\); next\.delete\('notes'\);/);
  assert.match(page, /const fields = taskCreateFields\(\{[\s\S]*?title, notes: pendingNotesRef\.current, starred: starredMode,[\s\S]*?assignedMode && account\?\.email \? \{ assignedEmail: account\.email \} : \{\}[\s\S]*?\}, listId\);/);
  assert.match(page, /onBlur=\{handleAddBlur\}/);
  assert.match(page, /if \(!addTitle\.trim\(\)\)/);
  // Unified C12 create path: shared client forwards every field; only an
  // HTTP 400 from an older deployed server falls back to the raw transport.
  assert.match(page, /async function createTaskCompat\(fields\)/);
  assert.match(page, /try \{\s*return await client\.createTask\(fields\);/);
  assert.match(page, /if \(cause\?\.status !== 400\) throw cause;/);
  assert.match(page, /return taskTransport\('\/workspaces\/' \+ encodeURIComponent\(ctx\?\.workspaceId\) \+ '\/apps\/tasks', \{/);
  assert.match(page, /body: \{ version: 1, commandId: crypto\.randomUUID\(\), \.\.\.taskCreateRequestBody\(fields\) \},/);
  assert.doesNotMatch(page, /const extended = \['allDay'/);
  assert.doesNotMatch(page, /labels: fields\.labels|assignedEmail: fields\.assignedEmail|priority: fields\.priority/);
  assert.equal((page.match(/createTaskCompat\(fields\)/g) || []).length, 4, 'client wrapper plus add, inline subtask and detail subtask callers');
  // Starred tasks filters locally too, so an older server that ignores
  // view=starred cannot leak every task into the Starred pseudo-list.
  assert.match(page, /if \(!starredMode\) return list;/);
  assert.match(page, /const topIds = new Set\(list\.filter\(task => \(!task\.parentId \|\| !ids\.has\(task\.parentId\)\) && task\.starred\)\.map\(task => task\.id\)\);/);
  assert.match(page, /className="tasks-icon-btn tasks-star tasks-detail-star"/);

  // Assignee field: shared directory suggestions (feature-detected) with Chat
  // contacts fallback, manual email entry, clear/assign and Assigned to me view.
  assert.match(page, /const directoryMethod = typeof client\.workspaceDirectory === 'function' \? client\.workspaceDirectory\.bind\(client\) : null;/);
  assert.match(page, /const contactsMethod = typeof client\.messageContacts === 'function' \? client\.messageContacts\.bind\(client\) : null;/);
  assert.match(page, /async function loadDirectoryPeople\(term, signal\)/);
  assert.match(page, /return await directoryMethod\(term, signal\);/);
  assert.match(page, /if \(contactsMethod\) return contactsMethod\(signal\);/);
  assert.match(page, /queryFn: \(\{ signal \}\) => loadDirectoryPeople\(directoryMethod \? assigneeDirectoryTerm : '', signal\)/);
  assert.match(page, /const people = useMemo\(\(\) => taskPeopleFromResponse\(peopleQuery\.data\), \[peopleQuery\.data\]\);/);
  assert.match(page, /filterTaskPeople\(people, assigneeSearch, selectedTask\?\.assignedEmail \|\| ''\)\.slice\(0, 8\)/);
  assert.match(page, /const assigneeInfo = useMemo\(\(\) => taskAssigneeInfo\(selectedTask, people, account\), \[selectedTask, people, account\]\);/);
  assert.match(page, /const assignee = taskAssigneeInfo\(task, people, account\);/);
  assert.match(page, /async function saveDetailAssignee\(rawEmail\)/);
  assert.match(page, /const email = cleanTaskAssigneeEmail\(rawEmail\);/);
  assert.match(page, /if \(email && !isValidTaskEmail\(email\)\) \{/);
  assert.match(page, /setError\(t\('Enter a valid email address\.'\)\);/);
  assert.match(page, /await client\.updateTask\(taskId, taskUpdateFields\(\{ assignedEmail: email \}\)\);/);
  assert.match(page, /if \(selectedIdRef\.current === taskId\) setError\(cause\?\.message \|\| t\('Assignment could not be updated\.'\)\);/);
  assert.match(page, /aria-label=\{t\('Unassign'\)\} title=\{t\('Unassign'\)\}/);
  assert.match(page, /onClick=\{\(\) => void saveDetailAssignee\(null\)\}/);
  assert.match(page, /onClick=\{\(\) => void saveDetailAssignee\(account\.email\)\}/);
  assert.match(page, /placeholder=\{t\('Email address'\)\} disabled=\{assigneeBusy\}/);
  assert.match(page, /tasks-assignee-suggestions" role="listbox" aria-label=\{t\('Search for people'\)\}/);
  assert.match(page, /onMouseDown=\{event => \{ event\.preventDefault\(\); void saveDetailAssignee\(person\.email\); \}\}/);
  assert.match(page, /t\('People could not be loaded\.'\)/);
  assert.match(page, /people\.length \? t\('No matching people'\) : t\('No people found\.'\)/);
  assert.match(page, /<DropdownMenuRadioItem value="assigned">\{t\('Assigned to me'\)\}<\/DropdownMenuRadioItem>/);
  assert.match(page, /queryFn: \(\{ signal \}\) => \(assignedMode \? client\.tasks\(\{ view: 'assigned' \}, signal\)/);
  assert.match(page, /if \(assignedMode\) return assignedTaskView\(list, account\);/);
  assert.match(page, /t\(assignedMode \? 'No tasks here' : starredMode \? 'No starred tasks' : 'No tasks yet'\)/);
  assert.match(page, /const activeListName = pseudoMode \? t\(assignedMode \? 'Assigned to me' : 'Starred tasks'\) : \(activeList\?\.name \|\| ''\);/);

  // Attachment rows open native items in their owning app or download files.
  assert.match(page, /const nativeRoutes = \{[\s\S]*document: '\/dashboard\/documents'[\s\S]*note: '\/dashboard\/notes'[\s\S]*sheet: '\/dashboard\/sheets'[\s\S]*slide: '\/dashboard\/slides'[\s\S]*form: '\/dashboard\/forms'[\s\S]*canvas: '\/dashboard\/canvas'[\s\S]*project: '\/dashboard\/projects'/);
  assert.match(page, /async function openTaskAttachment\(attachment\)/);
  assert.match(page, /const detail = await filesClient\.detail\(attachment\.itemId\);/);
  assert.match(page, /navigate\(route \+ '\?item=' \+ encodeURIComponent\(attachment\.itemId\)\)/);
  assert.match(page, /if \(kind === 'tasklist'\) \{\s*navigate\('\/dashboard\/tasks\?list=' \+ encodeURIComponent\(attachment\.itemId\)\);/);
  assert.match(page, /const \{ blob \} = await filesClient\.content\(attachment\.itemId, \{ download: true \}\);/);
  assert.match(page, /downloadBlob\(blob, attachment\.name \|\| 'attachment'\);/);
  assert.match(page, /setAttachmentActionError\(t\('Attachment is unavailable\.'\)\);/);
  assert.match(page, /const meta = formatTaskAttachmentMeta\(attachment\);/);
  assert.match(page, /className="tasks-attachment-open" aria-label=\{openLabel\} title=\{openLabel\}/);
  assert.match(page, /t\(native \? 'Open attachment' : 'Download attachment'\)/);

  // Capability-gated server features.
  for (const capability of [
    "taskCapabilities.repeatEnds === true", "taskCapabilities.moveToList === true", "taskCapabilities.restore === true",
    "taskCapabilities.allDay === true", "taskCapabilities.attachments === true", "taskCapabilities.listOrder === true",
  ]) assert.ok(page.includes(capability), `Tasks gates on ${capability}`);

  // Restore/Undo: single task, all completed, cleanup and list delete/restore.
  assert.match(page, /async function restoreTaskById\(taskId\)[\s\S]*client\.updateTask\(taskId, taskUpdateFields\(\{ restore: true \}\)\)/);
  assert.match(page, /showSnackbar\(t\('Task deleted'\), canRestoreTasks \? \{/);
  assert.match(page, /showSnackbar\(t\(message\), canRestoreTasks \? \{/);
  assert.match(page, /for \(const task of targets\) await restoreTaskById\(task\.id\);/);
  assert.match(page, /await client\.trashItem\(listId\);/);
  assert.match(page, /showSnackbar\(t\('Task list is now deleted'\), \{/);
  assert.match(page, /await client\.restoreItem\(listId\);/);
  assert.match(page, /actionLabel: t\('Undo'\)/);

  // Move task to list: real updateTask({ listItemId }) from row menu and detail selector.
  assert.match(page, /async function moveTaskToList\(task, targetListId\)/);
  assert.match(page, /client\.updateTask\(task\.id, taskUpdateFields\(\{ listItemId: targetListId \}\)\)/);
  assert.match(page, /aria-label=\{t\('Move to \{list\}', \{ list: list\.name \}\)\}/);
  assert.match(page, /<select id="task-detail-list" className="tasks-detail-input" value=\{taskListValue\}[\s\S]*?disabled=\{!selectedTask\.canEdit \|\| detailBusy \|\| !canMoveToList \|\| Boolean\(taskMovingId\)\}[\s\S]*?onChange=\{event => void moveTaskToList\(selectedTask, event\.target\.value\)\}/);

  // Repeat ends + all-day + attachments backed by tasks.service fields.
  assert.match(page, /const canRepeatEnds = taskCapabilities\.repeatEnds === true;/);
  assert.match(page, /async function saveRepeatEnd\(nextType, nextDate, nextCount\)/);
  assert.match(page, /repeatEndFields\(\{ type: nextType, date: nextDate, count: nextCount \}\)/);
  assert.match(page, /client\.updateTask\(selectedTask\.id, taskUpdateFields\(fields\)\)/);
  assert.match(page, /<option value="never">\{t\('Never'\)\}<\/option>/);
  assert.match(page, /<option value="on">\{t\('On date'\)\}<\/option>/);
  assert.match(page, /<option value="after">\{t\('After'\)\}<\/option>/);
  assert.match(page, /async function saveDetailDue\(nextDate, nextTime, nextAllDay\)/);
  assert.match(page, /const dueAt = dueValueForInput\(date, time, allDay\);/);
  assert.match(page, /\.\.\.\(canAllDay \? \{ allDay \} : \{\}\)/);
  assert.match(page, /checked=\{Boolean\(detail\.date && detail\.allDay\)\}/);
  assert.match(page, /filesClient\.list\(\{ q: attachmentQuery\.trim\(\) \}\)/);
  assert.match(page, /async function addAttachmentToTask\(task, item\)/);
  assert.match(page, /client\.updateTask\(task\.id, taskUpdateFields\(\{ attachments: next \}\)\)/);
  assert.match(page, /async function removeAttachmentFromTask\(task, itemId\)/);
  assert.match(page, /role="dialog" aria-modal="true" aria-label=\{t\('Add attachment'\)\}/);

  // Lists: native rename/trash/restore, default list protection, ordering and cleanup.
  assert.match(page, /async function renameTaskList\(listId, name\)[\s\S]*?await client\.renameItem\(listId, name\);[\s\S]*?await client\.updateTask\(listId, taskUpdateFields\(\{ title: name \}\)\);[\s\S]*?await filesClient\.rename\(listId, name\);/);
  assert.match(page, /await renameTaskList\(activeList\.id, name\);/);
  assert.match(page, /async function trashTaskList\(listId\)[\s\S]*?await client\.trashItem\(listId\);[\s\S]*?await client\.deleteTask\(listId\);[\s\S]*?await filesClient\.trash\(listId\);/);
  assert.match(page, /async function restoreTaskList\(listId, trashToken = null\)[\s\S]*?await client\.restoreItem\(listId\);[\s\S]*?await client\.updateTask\(listId, taskUpdateFields\(\{ restore: true \}\)\);[\s\S]*?await filesClient\.restore\(listId, undefined, trashToken \|\| undefined\);/);
  assert.match(page, /const canManageList = !pseudoMode && Boolean\(activeList\) && \(activeList\.capability === 'owner' \|\| activeList\.capability === 'editor'\);/);
  assert.match(page, /const canDeleteList = canManageList && !activeList\.shared && !activeList\.isDefault;/);
  assert.match(page, /The default list can’t be deleted/);
  assert.match(page, /async function moveActiveListToFirst\(\)/);
  assert.match(page, /const patch = moveListToFirstPatch\(lists, activeList\.id\);/);
  assert.match(page, /await client\.save\(patch\.id, patch\.content, patch\.expectedRevision\);[\s\S]*?await client\.updateTask\(patch\.id, taskUpdateFields\(\{ position: patch\.content\.position \}\)\);/);
  assert.match(page, /Move list to first position/);
  assert.match(page, /const oldCompletedTargets = completedTargets\(30 \* 86400000\);/);
  assert.match(page, /async function cleanUpOldTasks\(\)/);
  assert.match(page, /Clean up old tasks/);
  assert.match(page, /Delete all completed tasks/);
  assert.match(page, /const sortOptions = useMemo\(\(\) => TASK_SORTS\.filter\(option => supportedSorts\.includes\(option\.id\)\), \[supportedSorts\]\);/);
  assert.match(page, /if \(!supportedSorts\.includes\(value\)\) return;/);
  assert.match(page, /cacheTaskSortPreference\(taskScopeId, value\)/);
  assert.match(page, /readTaskSortPreference\(taskScopeId\)/);
  assert.match(page, /function printList\(\)[\s\S]*window\.print\(\)/);

  // Task options include subtask, attachment (capability-gated), star, delete, move lists and new list.
  assert.match(page, /const canAddSubtask = task\.canEdit && !task\.parentId && !task\.completedAt && !task\.recurrence;/);
  assert.match(page, /aria-label=\{t\('Task options'\)\}/);
  assert.match(page, /t\(task\.starred \? 'Remove from starred' : 'Add to starred'\)/);
  assert.match(page, /onSelect=\{\(\) => void removeTask\(task\)\}/);
  assert.match(page, /canAttachments && <DropdownMenuItem onSelect=\{\(\) => openAttachmentPicker\(task\)\}>/);
  assert.match(page, /canMoveToList && writableLists\.length > 0/);
  assert.match(page, /<Plus aria-hidden="true" \/>\{t\('New list'\)\}/);

  // Completion, subtasks, capabilities and recurrence guards.
  assert.match(page, /const canCreate = pseudoMode\s*\? writableLists\.length > 0 && \(!assignedMode \|\| Boolean\(account\?\.email\)\)\s*: Boolean\(activeList && \(activeList\.capability === 'owner' \|\| activeList\.capability === 'editor'\)\);/);
  assert.match(page, /disabled=\{!task\.canComplete\}/);
  assert.match(page, /disabled=\{!task\.canEdit\}/);
  assert.match(page, /client\.completeTask\(task\.id, !task\.completedAt\)/);
  assert.match(page, /const canReorderList = Boolean\(canCreate && !pseudoMode && effectiveSort === 'my-order' && supportsOrder/);
  assert.match(page, /for \(const patch of patches\) await client\.updateTask\(patch\.id, taskUpdateFields\(\{ position: patch\.position \}\)\);/);
  assert.match(page, /const repeatDisabled = [\s\S]*?!selectedTask\.dueAt[\s\S]*?selectedSubtasks\.length > 0;/);
  assert.match(page, /client\.updateTask\(selectedTask\.id, taskUpdateFields\(\{\s*recurrence: next,/);
  assert.match(page, /const clearRecurrence = !dueAt && Boolean\(selectedTask\.recurrence\);/);
  assert.match(page, /client\.updateTask\(taskId, taskUpdateFields\(\{ title \}\)\)/);
  assert.match(page, /client\.updateTask\(selectedTask\.id, taskUpdateFields\(\{ notes \}\)\)/);
  assert.match(page, /client\.updateTask\(taskId, taskUpdateFields\(\{[\s\S]*?dueAt,/);
  assert.match(page, /client\.updateTask\(task\.id, taskUpdateFields\(\{ starred: !task\.starred \}\)\)/);
  assert.match(page, /const fields = taskCreateFields\(\{ title, parentId: parent\.id \}, parent\.listItemId \|\| activeList\?\.id\);/);
  assert.match(page, /const fields = taskCreateFields\(\{ title, parentId: selectedTask\.id \}, selectedTask\.listItemId \|\| activeList\?\.id\);/);
  assert.match(page, /const canAddSubtaskToSelected = Boolean\(selectedTask && selectedTask\.canEdit && !selectedTask\.parentId[\s\S]*?!selectedTask\.completedAt && !selectedTask\.recurrence\);/);
  assert.match(page, /selectedTask\.canEdit/);
  assert.match(page, /aria-label=\{t\(task\.completedAt \? 'Mark incomplete' : 'Mark complete'\)\}/);

  // Empty, loading, error states and keyboard shortcuts.
  assert.match(page, /className="tasks-empty"/);
  assert.match(page, /t\(assignedMode \? 'No tasks here' : starredMode \? 'No starred tasks' : 'No tasks yet'\)/);
  assert.match(page, /<WorkspaceSkeleton label=\{t\('Loading…'\)\} variant="compact" rows=\{3\} \/>/);
  assert.match(page, /listsQuery\.isError && <StateMessage title=\{t\('Task lists could not be loaded\.'\)\}/);
  assert.match(page, /tasksQuery\.isError && !listsQuery\.isError && <StateMessage title=\{t\('Tasks could not be loaded\.'\)\}/);
  assert.match(page, /event\.ctrlKey \|\| event\.metaKey\) && event\.altKey && event\.key === 'Enter'/);
  assert.match(page, /event\.key === 'p' \|\| event\.key === 'P'/);
  assert.match(page, /if \(event\.key === ' '\) \{ event\.preventDefault\(\); if \(task\.canComplete\) void toggleComplete\(task\); \}/);
  assert.match(page, /document\.addEventListener\('keydown', onKeyDown\)/);
});

test('Material 3 Tasks stylesheet keeps flat Google layout, dark mode, print, responsive and accessibility contracts', () => {
  const css = read('src/styles/tasks-google-material3.css');
  const workspaceCss = read('src/styles/workspace-tasks.css');
  assert.match(css, /--tasks-primary: #1a73e8/);
  assert.match(css, /--tasks-surface-container: #f0f4f9/);
  assert.match(css, /--tasks-star: #f9ab00/);
  assert.match(css, /@supports \(color: light-dark\(white, black\)\)/);
  assert.match(css, /--tasks-primary: light-dark\(#1a73e8, #a8c7fa\)/);
  assert.match(css, /@supports not \(color: light-dark\(white, black\)\)/);
  assert.match(css, /\.visionary-workspace\[data-dark="true"\] \.v-tasks-page/);
  assert.match(css, /body:has\(\.v-tasks-page\) \.tasks-menu/);
  for (const token of [
    '.v-tasks-page', '.tasks-workspace', '.tasks-list-pane', '.tasks-list-picker', '.tasks-divider',
    '.tasks-add-row', '.tasks-add-icon', '.tasks-add-input', '.tasks-list-options-btn', '.tasks-list', '.tasks-row',
    '.tasks-check', '.tasks-row-title', '.tasks-star', '.tasks-row-menu-btn', '.tasks-due-chip', '.tasks-details-chip',
    '.tasks-due-chip[data-overdue]', '.tasks-subtasks', '.tasks-subtask-form', '.tasks-completed-section',
    '.tasks-completed-toggle', '.tasks-detail-panel', '.tasks-detail-backdrop', '.tasks-detail-title', '.tasks-detail-notes',
    '.tasks-detail-datetime', '.tasks-detail-input', '.tasks-detail-subtask-form', '.tasks-delete-btn', '.tasks-menu',
    '.tasks-menu-danger', '.tasks-empty', '.tasks-snackbar', '.tasks-snackbar-action', '.tasks-detail-allday',
    '.tasks-detail-repeat-ends', '.tasks-repeat-after', '.tasks-detail-attachments', '.tasks-attachment-backdrop',
    '.tasks-attachment-dialog', '.tasks-attachment-search', '.tasks-attachment-list', '.tasks-attachment-option',
    '.tasks-assignee-avatar', '.tasks-assignee-avatar-lg', '.tasks-assignee-chip', '.tasks-assignee-chip-label',
    '.tasks-detail-assignee', '.tasks-assignee-current', '.tasks-assignee-form', '.tasks-assignee-input',
    '.tasks-assignee-suggestions', '.tasks-assignee-suggestion', '.tasks-assignee-hint', '.tasks-assign-self-btn',
    '.tasks-attachment-open', '.tasks-attachment-text', '.tasks-attachment-name', '.tasks-attachment-meta',
    '.tasks-attachment-alert',
    '.tasks-menu-item-stacked', '.tasks-menu-item-note', 'grid-template-columns: minmax(0, 600px)', '@container tasks',
    '@media print', '@media (prefers-reduced-motion: reduce)', '@media (forced-colors: active)', 'forced-color-adjust: none',
    'outline: 2px solid Highlight', 'min-height: 44px',
  ]) {
    assert.ok(css.includes(token), `Tasks stylesheet covers ${token}`);
  }
  assert.match(css, /@media print[\s\S]*\.tasks-add-row[\s\S]*display: none !important;/);
  assert.match(css, /@media print[\s\S]*\.tasks-snackbar[\s\S]*display: none !important;/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)[\s\S]*transition: none; animation: none;/);
  assert.doesNotMatch(css, /animation:[^;]*!important/i);
  assert.match(css, /@media \(forced-colors: active\)[\s\S]*CanvasText/);
  assert.doesNotMatch(css, /backdrop-filter/);
  assert.doesNotMatch(css, /#[a-zA-Z]+\(/);
  assert.doesNotMatch(css, /\.tasks-rail|\.tasks-board|\.tasks-inline-add|\.tasks-quick-add/);
  assert.doesNotMatch(workspaceCss, /\.tasks-rail|\.tasks-board|\.tasks-quick-add|\.tasks-inline-add/);
  assert.match(css, /\.tasks-due-chip\[data-overdue\][\s\S]*?color: var\(--tasks-error\)/);
  assert.match(css, /\.tasks-row:hover \.tasks-row-menu-btn/);
  assert.match(css, /@container tasks \(max-width: 64rem\)[\s\S]*?\.tasks-detail-panel[\s\S]*?position: fixed/);
  assert.match(css, /\.v-tasks-page \.tasks-list\.tasks-list \{[\s\S]*?border: 0;[\s\S]*?box-shadow: none;/);
  assert.match(css, /\.v-tasks-page \.tasks-list\.tasks-list > li\.tasks-row \{[\s\S]*?display: block;[\s\S]*?min-height: 0;/);
  assert.match(css, /\.v-tasks-page \.tasks-list\.tasks-list > li\.tasks-row \+ li\.tasks-row \{ border-top: 0; \}/);
  assert.match(css, /\.v-tasks-page \.tasks-star\[aria-pressed="true"\] \{ color: var\(--tasks-star\); opacity: 1; \}/);
  assert.match(css, /\.v-tasks-page \.tasks-subtasks > li\.tasks-subtask-row > button\.tasks-subtask-title \{/);

  // Google Tasks embed density: 600px left-aligned column, 64px header strip,
  // 41px add row, 62px chip rows, 28px controls, 24px chips, M3 menus.
  assert.doesNotMatch(css, /--tasks-wordmark|\.tasks-wordmark/);
  assert.match(css, /--tasks-divider: light-dark\(#f1f3f4, #3c4043\)/);
  assert.match(css, /\.tasks-header \{[\s\S]*?min-height: 63px;[\s\S]*?padding: 12\.5px 16px 11\.5px;/);
  assert.match(css, /\.v-tasks-page \.tasks-list-picker \{[\s\S]*?height: 24px;[\s\S]*?min-height: 24px;[\s\S]*?font-size: 16px;[\s\S]*?line-height: 24px;/);
  assert.match(css, /\.tasks-divider \{[^}]*background: var\(--tasks-divider\);[^}]*width: 100%;/);
  assert.doesNotMatch(css, /\.tasks-divider(?:::before)?\s*\{[^}]*width:\s*100vw/);
  assert.match(css, /\.tasks-add-row \{[\s\S]*?grid-template-columns: 46px minmax\(0, 1fr\) 42px;[\s\S]*?height: 41px;[\s\S]*?min-height: 41px;/);
  assert.match(css, /#main \.v-tasks-page \.tasks-add-input \{[\s\S]*?height: 32px !important;[\s\S]*?min-height: 32px !important;[\s\S]*?font-size: 14px !important;/);
  assert.match(css, /\.v-tasks-page \.tasks-list-options-btn \{[\s\S]*?width: 32px;[\s\S]*?height: 32px;[\s\S]*?margin: 0 10px 0 0;/);
  assert.match(css, /\.v-tasks-page \.tasks-row-line \{[\s\S]*?display: grid;[\s\S]*?grid-template-columns: 52px minmax\(0, 1fr\);[\s\S]*?min-height: 32px;/);
  assert.match(css, /\.v-tasks-page \.tasks-check \{[\s\S]*?width: 28px;[\s\S]*?height: 28px;[\s\S]*?padding: 4px;[\s\S]*?border-radius: 14px;/);
  assert.match(css, /\.v-tasks-page \.tasks-row-line > \.tasks-check \{ margin: 2px 0 0 10px; \}/);
  assert.match(css, /\.v-tasks-page \.tasks-row-title \{[\s\S]*?margin: 2px 0 2px -4px;[\s\S]*?padding: 2px 4px;[\s\S]*?font-size: 14px;[\s\S]*?font-weight: 400;[\s\S]*?line-height: 20px;/);
  assert.match(css, /\.v-tasks-page \.tasks-row-actions \{[\s\S]*?width: 64px;/);
  assert.match(css, /\.v-tasks-page \.tasks-row-actions \.tasks-icon-btn \{[\s\S]*?width: 28px;[\s\S]*?height: 28px;[\s\S]*?margin: 0 2px;/);
  assert.match(css, /\.v-tasks-page \.tasks-row-meta \{[\s\S]*?gap: 4px;[\s\S]*?margin: -1px 2px 0 -2px;[\s\S]*?padding: 0 0 9px;/);
  assert.match(css, /\.v-tasks-page \.tasks-due-chip,\s*\.v-tasks-page \.tasks-details-chip \{[\s\S]*?gap: 4px;[\s\S]*?height: 24px;[\s\S]*?padding: 3px 10px;[\s\S]*?border-radius: 15px;[\s\S]*?font-size: 12px;[\s\S]*?line-height: 16px;/);
  assert.match(css, /\.v-tasks-page \.tasks-due-chip\[data-overdue\] \{ color: var\(--tasks-error\); border-color: var\(--tasks-outline-variant\); \}/);
  assert.match(css, /\.v-tasks-page \.tasks-subtasks \{[\s\S]*?padding: 0 0 4px 28px;/);
  assert.match(css, /\.v-tasks-page \.tasks-completed-toggle \{[\s\S]*?height: 36px;[\s\S]*?min-height: 36px;/);
  assert.match(css, /\.v-tasks-page \.tasks-detail-panel \{[\s\S]*?max-width: 400px;[\s\S]*?padding: 16px 16px 24px;/);
  assert.match(css, /\.v-tasks-page \.tasks-detail-head \{[\s\S]*?grid-template-columns: 32px minmax\(0, 1fr\) 36px 36px;/);
  assert.match(css, /#main \.v-tasks-page \.tasks-detail-title \{[\s\S]*?min-height: 40px !important;[\s\S]*?font-size: 16px !important;[\s\S]*?font-weight: 500 !important;/);
  assert.match(css, /#main \.v-tasks-page \.tasks-detail-notes \{[\s\S]*?min-height: 84px !important;[\s\S]*?padding: 10px 12px !important;[\s\S]*?font-size: 14px !important;/);
  assert.match(css, /#main \.v-tasks-page \.tasks-detail-input \{[\s\S]*?height: 40px !important;[\s\S]*?min-height: 40px !important;[\s\S]*?border-radius: 8px !important;/);
  assert.match(css, /\.v-tasks-page \.tasks-attachment-dialog \{[\s\S]*?border-radius: 28px;/);
  assert.match(css, /\.v-tasks-page \.tasks-snackbar \{[\s\S]*?min-height: 48px;[\s\S]*?border-radius: 4px;/);
  assert.match(css, /\.v-tasks-page \.tasks-snackbar-action \{[\s\S]*?height: 36px;[\s\S]*?min-height: 36px;/);
  assert.match(css, /body:has\(\.v-tasks-page\) \.tasks-menu \{[\s\S]*?min-width: 192px;[\s\S]*?padding: 8px 0;[\s\S]*?border-radius: 8px;/);
  assert.match(css, /body:has\(\.v-tasks-page\) \.tasks-list-picker-menu,\s*body:has\(\.v-tasks-page\) \.tasks-list-options-menu \{ min-width: 256px; \}/);
  assert.match(css, /body:has\(\.v-tasks-page\) \.tasks-menu \[role="menuitem"\],[\s\S]*?gap: 12px;[\s\S]*?min-height: 32px;[\s\S]*?padding: 0 24px;[\s\S]*?font-size: 16px;[\s\S]*?font-weight: 400;/);
  assert.match(css, /body:has\(\.v-tasks-page\) \.tasks-menu \[role="separator"\] \{ height: 1px; margin: 7px 0; background: var\(--tasks-menu-separator\); \}/);
  assert.match(css, /@layer product-typography \{[\s\S]*?#main \.v-tasks-page \.tasks-row-title \{ font-size: 14px !important; line-height: 20px !important; font-weight: 400 !important;/);
});

test('Tasks parity keeps Visionary branding, real copy keys and no third-party marks or fake controls', () => {
  const page = read('src/pages/dashboard/WorkspaceTasks.jsx');
  const css = read('src/styles/tasks-google-material3.css');
  const format = read('src/lib/taskFormat.js');
  assert.doesNotMatch(page + css + format, /google\.com|googleapis|gstatic|fonts\.google|Google Tasks|Google Workspace|Google logo/i);
  assert.match(page, /ProductAction/);
  assert.doesNotMatch(page + format, /\bTODO\b|\bFIXME\b|placeholder control|lorem ipsum/i);
  assert.doesNotMatch(page, /<Dialog|<ResourceShareDialog|EmptyArtwork/);

  const copy = { en: workspaceAppsCopy('en'), hi: workspaceAppsCopy('hi'), bn: workspaceAppsCopy('bn') };
  const newKeys = [
    'Task options', 'Starred tasks', 'Create a new list', 'Rename list', 'Delete list', 'Delete all completed tasks',
    'Print list', 'My order', 'Deadline', 'Starred recently', 'Add to starred', 'Remove from starred', 'Add date/time',
    'Date and time', 'Repeats every', 'List could not be updated.', 'List could not be deleted.',
    'Undo', 'Task deleted', 'All day', 'Ends', 'After', 'Attachment', 'New list', 'Search Files', 'No matching files.',
    'Files could not be loaded.', 'Remove {name}', 'occurrences', 'Never', 'On date', 'Task list is now deleted', 'Add attachment',
    'Move to {list}', 'The default list can’t be deleted', 'Move list to first position', 'Clean up old tasks',
    'Add your to-dos and keep track of them across your workspace', 'Repeat end date', 'Repeat end occurrences',
    'Attachments', 'Completed tasks deleted', 'Old completed tasks deleted', 'year',
    'Assigned to', 'Assigned to me', 'Assigned to you', 'Unassigned', 'Unassign', 'Assign to me',
    'Assign to a workspace member', 'Email address', 'Search for people', 'No matching people', 'No people found.',
    'People could not be loaded.', 'Assignment could not be updated.', 'Enter a valid email address.',
    'Open attachment', 'Download attachment', 'Attachment is unavailable.', 'No tasks here',
  ];
  for (const key of newKeys) {
    assert.equal(copy.en(key), key);
    assert.ok(page.includes(key) || format.includes(key), `Tasks uses copy key ${key}`);
  }
  // Existing localized task keys must stay available in all three languages.
  for (const key of [
    'Tasks', 'Lists', 'List', 'List name', 'Add a task', 'List options', 'Done', 'Sort by', 'Date', 'Title',
    'Add a subtask', 'Description', 'Add details', 'Repeat', 'Does not repeat', 'Delete', 'Close', 'Cancel', 'Details',
    'Completed', 'Mark complete', 'Mark incomplete', 'Task could not be saved.', 'Task could not be updated.',
    'Task could not be deleted.', 'List could not be created.', 'Task lists could not be loaded.',
    'Tasks could not be loaded.', 'Try again', 'Undo', 'All day', 'Ends', 'After', 'Attachment', 'New list',
    'Search Files', 'No matching files.', 'Files could not be loaded.', 'Remove {name}',
    'Assigned to', 'Assigned to me', 'Assigned to you', 'Unassigned', 'Unassign', 'Assign to me',
    'Email address', 'Search for people', 'No matching people', 'People could not be loaded.',
    'Assignment could not be updated.', 'Open attachment', 'Download attachment', 'Attachment is unavailable.',
  ]) {
    assert.equal(copy.en(key), key);
    assert.notEqual(copy.hi(key), key, `${key} has Hindi copy`);
    assert.notEqual(copy.bn(key), key, `${key} has Bengali copy`);
  }
});

test('Tasks server contract covers server-backed restore, move to list, repeat ends, all-day, attachments, assignee, list ordering and capabilities', () => {
  const service = readFileSync(join(root, '../backend/upstream/backend/src/workspace-apps/workspace-tasks.service.ts'), 'utf8');
  const client = read('src/services/workspaceAppsClient.js');
  const page = read('src/pages/dashboard/WorkspaceTasks.jsx');
  const format = read('src/lib/taskFormat.js');
  for (const token of [
    "['daily', 'weekly', 'monthly', 'yearly']", "'starred'", 'parentId', 'position', 'nextTask', 'completeTask',
    'deleteTask', 'createTaskList', "kind !== 'tasklist'", "activeList.capability === 'owner'", "name: 'My Tasks'",
    "Tasks with subtasks can't repeat.", 'buildRecurrenceValue', 'parseRecurrenceRule', 'encodeRecurrenceRule',
    'repeatEndType', 'repeatEndDate', 'repeatEndCount', ':until=', ':count=', 'all_day', 'attachments', 'starred_at',
    'information_schema.columns', 'restoreTask', 'apps.tasks.restore', 'deleted_at = NULL', 'deleted_at = ${deletedAt}',
    'listItemId', 'targetAccess', 'isDefault', 'capabilities: {', "repeat.endType === 'on'", 'left <= 1', 'nextLeft',
    'childTitles', 'parent.parent_id', 'Choose a top-level task in this list.', 'restore: true', 'task_feature_unavailable',
    'findTaskList', 'updateTaskList', 'trashTaskList', 'restoreTaskList', 'apps.tasks.list.update', 'apps.tasks.list.trash',
    'apps.tasks.list.restore', 'default_list_locked', 'assignedEmail', 'assigned_uid', "'assigned'",
  ]) {
    assert.ok(service.includes(token) || client.includes(token) || page.includes(token) || format.includes(token), `Contract covers ${token}`);
  }
  assert.match(service, /kind: item\.kind/);
  assert.match(service, /sizeBytes/);
  assert.match(client, /if \(fields\.repeatEndType !== undefined\) payload\.repeatEndType = fields\.repeatEndType;/);
  assert.match(client, /if \(Array\.isArray\(fields\.attachments\) && fields\.attachments\.length\) payload\.attachments = fields\.attachments;/);
  assert.match(client, /assignedEmail: fields\.assignedEmail \|\| null/);
  assert.match(service, /SELECT COALESCE\(max\(position\), 0\)::int AS pos FROM workspace_tasks/);
  assert.match(service, /ORDER BY t\.position ASC, t\.created_at ASC/);
  assert.match(service, /parseCommandFlexible\(input, \[[\s\S]*?'listItemId', 'restore', 'repeatEndType', 'repeatEndDate', 'repeatEndCount', 'allDay', 'attachments',/);
  assert.match(service, /if \(existing\.recurrence && existing\.due_at && !existing\.parent_id\)|const repeat = parseRecurrenceRule\(existing\.recurrence\);[\s\S]*?if \(repeat && existing\.due_at && !existing\.parent_id\)/);
  assert.match(service, /WITH RECURSIVE subtree AS/);
  assert.match(service, /const view = \['all', 'today', 'upcoming', 'assigned', 'completed', 'starred'\]/);
  assert.match(service, /const defaultId = await this\.ensureDefaultList\(tx, actor\);/);
  assert.match(service, /revision: Number\(row\.revision\) \|\| 1, isDefault: Boolean\(defaultId && row\.id === defaultId\)/);
  assert.match(service, /targetAccess = await this\.listAccess\(tx, actor, targetListId\);/);
  assert.match(service, /command\.restore !== true/);
  assert.match(service, /const deletedAt = new Date\(\);/);
  assert.match(service, /SET deleted_at = NULL, updated_by = \$\{actor\.uid\}, updated_at = clock_timestamp\(\)/);
  assert.match(service, /if \(maybeList\) return this\.updateTaskList\(tx, actor, taskId, command\);/);
  assert.match(service, /if \(maybeList\) return this\.trashTaskList\(tx, actor, taskId, command\);/);
  assert.match(service, /if \(maybeList\) return this\.restoreTaskList\(tx, actor, taskId, command\);/);
  assert.match(service, /const existing = await this\.findTaskList\(tx, listId\);[\s\S]*?defaultRow\.id === listId\) throw appConflict\('default_list_locked'/);
  assert.match(service, /const schema = await this\.taskSchema\(tx\);/);
  assert.match(service, /allDay: names\.has\('all_day'\), attachments: names\.has\('attachments'\), starredAt: names\.has\('starred_at'\)/);
  assert.match(client, /taskLists\(signal\)/);
  assert.match(client, /createTaskList\(name, color, signal\)/);
  assert.match(client, /tasks\(params = \{\}, signal\)/);
  assert.match(client, /updateTask\(id, fields, signal\)/);
  assert.match(client, /completeTask\(id, completed, signal\)/);
  assert.match(client, /deleteTask\(id, signal\)/);
  assert.match(client, /renameItem\(itemId, name, signal\)/);
  assert.match(client, /trashItem\(itemId, signal\)/);
  assert.match(client, /restoreItem\(itemId, signal\)/);
});
