import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PRIORITY_COLUMNS, PRIORITY_LABELS, addLocalDays, boardColumns, dateKeyLocal, groupTasksByPriority, normalizeTaskLabels, parseLabelsText, parseQuickTask, recurrenceLabelKey,
} from '../src/lib/taskFormat.js';

test('quick-add parses priority, labels and relative due dates from natural text', () => {
  const now = new Date(2026, 11, 21, 10, 30);
  const parsed = parseQuickTask('Mark lab safety tomorrow !high #safety #lab', now);
  assert.deepEqual(parsed, { title: 'Mark lab safety', priority: 1, dueDate: '2026-12-22', labels: ['safety', 'lab'] });
  const todayTask = parseQuickTask('Plan today', now);
  assert.equal(todayTask.title, 'Plan');
  assert.equal(todayTask.dueDate, '2026-12-21');
  assert.equal(parseQuickTask('Today', now), null);
  assert.equal(parseQuickTask('Call parent #family', now).priority, 4);
  assert.equal(parseQuickTask('Call parent #family', now).dueDate, null);
  assert.deepEqual(parseQuickTask('Review notes nextweek !2 #revision', now), { title: 'Review notes', priority: 2, dueDate: '2026-12-28', labels: ['revision'] });
  assert.deepEqual(parseQuickTask('Submit form today !3', now), { title: 'Submit form', priority: 3, dueDate: '2026-12-21', labels: [] });
  assert.equal(parseQuickTask('   ', now), null);
  assert.equal(parseQuickTask('tomorrow !high', now), null);
});

test('quick-add handles month and year rollover and keeps labels bounded', () => {
  const endOfMonth = new Date(2026, 11, 31, 18, 0);
  assert.equal(parseQuickTask('Plan next month tomorrow', endOfMonth).dueDate, '2027-01-01');
  const now = new Date(2026, 11, 21, 10, 30);
  const many = Array.from({ length: 15 }, (_, i) => '#tag' + i).join(' ') + ' Task !low';
  const parsed = parseQuickTask(many, now);
  assert.equal(parsed.labels.length, 10);
  assert.equal(parsed.priority, 3);
  assert.equal(parsed.title, 'Task');
  assert.equal(dateKeyLocal(new Date(2026, 0, 5)), '2026-01-05');
  assert.equal(dateKeyLocal(addLocalDays(new Date(2026, 1, 28), 1)), '2026-03-01');
});

test('task labels, priority columns and recurrence labels stay consistent', () => {
  assert.deepEqual(normalizeTaskLabels([' #lab ', 'lab', 'physics', '', 'x'.repeat(40)]), ['lab', 'physics', 'x'.repeat(30)]);
  assert.deepEqual(parseLabelsText('physics, revision, physics, #lab'), ['physics', 'revision', 'lab']);
  assert.deepEqual(PRIORITY_COLUMNS, [1, 2, 3, 4]);
  assert.deepEqual(PRIORITY_LABELS, { 1: 'High', 2: 'Medium', 3: 'Low', 4: 'None' });
  assert.deepEqual(boardColumns().map(col => col.priority), [1, 2, 3, 4]);
  const grouped = groupTasksByPriority([{ id: 'a', priority: 1 }, { id: 'b', priority: 4 }, { id: 'c', priority: 2 }, { id: 'd' }]);
  assert.deepEqual(grouped.map(col => col.tasks.map(task => task.id)), [['a'], ['c'], [], ['b', 'd']]);
  assert.equal(recurrenceLabelKey('daily'), 'Daily');
  assert.equal(recurrenceLabelKey('yearly'), 'Yearly');
  assert.equal(recurrenceLabelKey('monthly'), 'Monthly');
  assert.equal(recurrenceLabelKey(null), 'Monthly');
});
