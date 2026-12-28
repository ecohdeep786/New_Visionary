import assert from 'node:assert/strict';
import test from 'node:test';
import { directoryAncestors, directoryKey, directoryMatch, directoryRows, fileDirectory } from '../src/lib/fileDirectory.js';
import { workspaceFilesCopy } from '../src/lib/workspaceFilesCopy.js';

const folder = (id, parentId = null, name = id) => ({ id, name, parentId });
const tree = fileDirectory([
  folder('chapter', 'course'), folder('course'), folder('lesson', 'chapter'), folder('unit', 'course'), folder('tests'),
], 'school');

test('render only expanded branches and preserve level, sibling position and remembered sub-branches', () => {
  const expanded = new Set(directoryAncestors(tree, 'lesson'));
  assert.deepEqual([...expanded], ['course', 'chapter']);
  assert.deepEqual(directoryRows(tree, expanded).map(row => [row.id, row.level, row.position, row.size, row.expanded]), [
    ['course', 1, 1, 2, true], ['chapter', 2, 1, 2, true], ['lesson', 3, 1, 1, undefined],
    ['unit', 2, 2, 2, undefined], ['tests', 1, 2, 2, undefined],
  ]);
  expanded.delete('course');
  assert.deepEqual(directoryRows(tree, expanded).map(row => row.id), ['course', 'tests']);
  expanded.add('course');
  assert.equal(directoryRows(tree, expanded)[2].id, 'lesson');
});

test('denied, stale, ambiguous, disconnected and cyclic nodes cannot disclose names or become roots', () => {
  const invalid = [
    { ...folder('stale'), trashedAt: 'yesterday' }, { ...folder('shared'), shared: true },
    { ...folder('other'), workspaceId: 'another' }, { ...folder('nonFolder'), kind: 'shortcut' },
    { name: 'Missing parent field', id: 'partial' }, folder('missing', 'denied'),
    folder('duplicate'), folder('duplicate', 'root'), folder('left', 'right'), folder('right', 'left'),
  ];
  const records = [folder('root'), ...invalid, ...invalid.map(({ id }) => folder(id + '-child', id))];
  const result = fileDirectory(records, 'school');
  assert.deepEqual([...result.nodes.keys()], ['root']);
  assert.deepEqual(directoryAncestors(result, 'missing'), []);
  assert.equal(directoryRows(result, new Set(['missing', 'left', 'root'])).length, 1);
  assert.equal(records[0].children, undefined);
});

test('arrow keys traverse only visible rows and reserve navigation for explicit activation', () => {
  const rows = directoryRows(tree, new Set(['course']));
  assert.deepEqual(directoryKey(rows, 0, 'ArrowRight'), { focus: 'chapter' });
  assert.deepEqual(directoryKey(rows, 0, 'ArrowLeft'), { toggle: true });
  assert.deepEqual(directoryKey(rows, 1, 'ArrowRight'), { toggle: true });
  assert.deepEqual(directoryKey(rows, 1, 'ArrowLeft'), { focus: 'course' });
  assert.deepEqual(directoryKey(rows, 1, 'ArrowDown'), { focus: 'unit' });
  assert.deepEqual(directoryKey(rows, 2, 'ArrowUp'), { focus: 'chapter' });
  assert.deepEqual(directoryKey(rows, 2, 'ArrowRight'), { focus: 'unit' });
  assert.deepEqual(directoryKey(rows, 3, 'Home'), { focus: 'course' });
  assert.deepEqual(directoryKey(rows, 0, 'End'), { focus: 'tests' });
  assert.deepEqual(directoryKey(rows, 0, 'ArrowUp'), { focus: 'course' });
  assert.deepEqual(directoryKey(rows, 3, 'ArrowDown'), { focus: 'tests' });
  for (const key of ['Enter', ' ']) assert.deepEqual(directoryKey(rows, 1, key), { open: true });
  for (const key of ['Escape', 'Delete', 'Tab', 'F2']) assert.equal(directoryKey(rows, 1, key), null);
  assert.equal(directoryKey([], 0, 'Enter'), null);
});

test('typeahead wraps through visible labels, handles composed scripts and does not reveal closed children', () => {
  const rows = directoryRows(tree, new Set());
  assert.equal(directoryMatch(rows, 1, 'Cou'), 'course');
  assert.equal(directoryMatch(rows, 0, 'chap'), null);
  const labels = [folder('one', null, 'Café'), folder('two', null, 'गणित'), folder('three', null, 'গণিত')];
  for (const [index, term] of ['cafe\u0301', 'गण', 'গণ'].entries()) assert.equal(directoryMatch(labels, 0, term), labels[index].id);
  const hint = 'Use arrow keys to browse folders and Enter to open one.';
  for (const language of ['hi', 'bn']) assert.notEqual(workspaceFilesCopy(language)(hint), hint);
});

test('very deep folders need no recursive renders or recursive index construction', () => {
  const records = Array.from({ length: 12000 }, (_, i) => folder(String(i), i ? String(i - 1) : null));
  const result = fileDirectory(records, 'school');
  const parents = directoryAncestors(result, '11999');
  assert.equal(parents.length, 11999);
  assert.equal(directoryRows(result, new Set()).length, 1);
  assert.equal(directoryRows(result, new Set(parents)).at(-1).level, 12000);
});
