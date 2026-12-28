import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { classroomCopy } from '../src/lib/classroomCopy.js';
import { workspaceAppsCopy } from '../src/lib/workspaceAppsCopy.js';
import { gradebookStart } from '../src/lib/teacherReview.js';

const all = { status: 'all', assignmentId: null };
const first = { rows: [], options: [], learnerCount: 0, filters: all, preference: all };

test('Gradebook chooses an action from enrollment and the published assignment list', () => {
  assert.equal(gradebookStart(first), 'invite');
  assert.equal(gradebookStart({ ...first, options: [{}] }), 'invite');
  assert.equal(gradebookStart({ ...first, learnerCount: 5 }), 'assign');
  assert.equal(gradebookStart({ ...first, learnerCount: 5, optionAfter: 'next' }), null);
  assert.equal(gradebookStart({ ...first, learnerCount: 5, options: [{}] }), null);
});

test('Enrollment never hides grades, pagination, saved filters or a pending conflict', () => {
  for (const override of [
    { rows: [{ points: 0 }] }, { after: 'next' }, { conflict: true },
    { filters: { ...all, assignmentId: 'one' } }, { filters: { ...all, status: 'returned' } },
    { preference: { ...all, assignmentId: 'previous' } }, { preference: { ...all, status: 'submitted' } },
  ]) assert.equal(gradebookStart({ ...first, ...override }), null);
});

test('Empty class copy is available across the classroom locales', () => {
  for (const key of ['No students yet', 'No grades yet', 'Grades will appear here', 'No assignments yet',
    'No submissions yet', 'No more submissions.', 'Nothing to review', 'No reviewed work yet',
    'Everyone who joins can see this assignment once it’s published.',
    'The selected students are no longer in this class.',
    'Publish an assignment with a curriculum topic to add it here.',
    'Publish an assignment to start collecting student work.', 'Submitted work will appear here for grading.']) {
    assert.equal(classroomCopy('en')(key), key);
    assert.match(classroomCopy('hi')(key), /\p{Script=Devanagari}/u);
    assert.match(classroomCopy('bn')(key), /\p{Script=Bengali}/u);
  }
});

test('Workspace spot illustrations stay decorative and independent of account data', () => {
  const art = readFileSync(new URL('../src/components/ui/EmptyArtwork.jsx', import.meta.url), 'utf8');
  assert.match(art, /aria-hidden="true" focusable="false"/);
  assert.doesNotMatch(art, /<text\b|<image\b|<foreignObject|\bhref=|\bonClick=|\bfetch\(/);
  for (const scene of ['students', 'grades', 'reading', 'project', 'practice', 'assignments', 'reviewed',
    'teacher', 'career', 'organization', 'ask', 'documents', 'sheets', 'slides', 'notes', 'canvas',
    'forms', 'calendar', 'tasks', 'messages', 'meetings', 'projects']) {
    assert.match(art, new RegExp('\\b' + scene + ': '));
  }
});

test('Illustrations are limited to empty states, with text alternatives in each interface language', () => {
  const shared = readFileSync(new URL('../src/components/ui/WorkspaceFeedback.jsx', import.meta.url), 'utf8');
  assert.match(shared, /const draw = illustration && tone === 'empty'/);
  assert.match(shared, /artwork=\{draw && <EmptyArtwork kind=\{illustration\}/);
  const library = readFileSync(new URL('../src/components/dashboard/WorkspaceAppsShared.jsx', import.meta.url), 'utf8');
  assert.match(library, /illustration=\{search\.trim\(\) \? undefined : app\}/);
  for (const key of ['No documents yet', 'No spreadsheets yet', 'No presentations yet',
    'No forms yet', 'No canvases yet', 'No notes yet', 'No meetings yet', 'No tasks here',
    'No upcoming events', 'Select a conversation']) {
    assert.equal(workspaceAppsCopy('en')(key), key);
    assert.match(workspaceAppsCopy('hi')(key), /\p{Script=Devanagari}/u, key);
    assert.match(workspaceAppsCopy('bn')(key), /\p{Script=Bengali}/u, key);
  }
});
