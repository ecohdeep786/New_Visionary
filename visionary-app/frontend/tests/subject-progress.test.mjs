import assert from 'node:assert/strict';
import test from 'node:test';
import { chapterPosition, homeSubjects, practiceIndex, recentBooks, studyPosition } from '../src/lib/subjectProgress.js';
import { listPracticeTracks } from '../src/services/connectedLearning.js';
import { subjectCopy } from '../src/lib/subjectCopy.js';

const edition = 'a'.repeat(64);
const reading = { trail: [{ id: 'science' }, { id: 'book' }, { id: 'chapter' }] };
const book = { node: { kind: 'book', id: 'book' }, release: { manifestDigest: edition },
  trail: [{ id: 'science' }], children: [{ id: 'intro' }, { id: 'chapter' }, { id: 'closing' }] };
const track = { topicId: 'a', subjectId: 'science', round: 2, total: 3, evidence: Array(6).fill('previous') };
const page = { edition, tracks: [track], nextCursor: null };

test('The practice transport retains the verified release for progress joins', async () => {
  const uid = 'u', workspaceId = 'w';
  const response = { uid, workspaceId, version: 1, edition, tracks: [], nextCursor: null };
  const result = await listPracticeTracks(uid, { workspaceId, currentAccount: () => uid, request: async () => response });
  assert.equal(result.edition, edition);
});

test('Only the current practice round contributes, across all pages and matching IDs', () => {
  const next = { ...page, tracks: [{ ...track, topicId: 'b', round: undefined },
    { ...track, topicId: 'c', subjectId: 'art', round: 1 }] };
  const first = { ...page, nextCursor: 'another' };
  const result = practiceIndex([first, next], edition);
  assert.deepEqual(result.subjects.get('science'), { value: 2, max: 6 });
  assert.deepEqual(result.subjects.get('art'), { value: 1, max: 3 });
  assert.deepEqual(result.topics.get('b'), { value: 0, max: 3 });
  for (const pages of [[], [first], [first, page], [first, { ...next, edition: 'other' }]]) {
    assert.equal(practiceIndex(pages, edition), null);
  }
});

test('Reading position uses the current book, edition and subject, never an open count', () => {
  const positions = recentBooks({ progress: reading, previous: [{ nodeId: 'legacy' }, reading] });
  assert.equal(positions.length, 1);
  const [saved] = positions;
  assert.deepEqual(chapterPosition(saved, book, edition), { value: 2, max: 3 });
  for (const change of [{ trail: [{ id: 'other' }] }, { release: { manifestDigest: 'other' } },
    { node: { id: 'other', kind: 'book' } }, { children: [] }]) {
    assert.equal(chapterPosition(saved, { ...book, ...change }, edition), null);
  }
  assert.equal(studyPosition({ step: 'explain' }, false), null);
  assert.equal(studyPosition({ step: 'check' }, true), null);
  assert.deepEqual(studyPosition({ step: 'practice' }, true), { value: 2, max: 3 });
  assert.deepEqual(studyPosition(null, true), { value: 0, max: 3 });
});

test('Reading, practice and assignment labels remain distinct across interface languages', () => {
  for (const locale of ['en','hi','bn']) {
    const t = subjectCopy(locale);
    const labels = ['chapter','practice','published','topics'].map(key => t(key, { value: 1, max: 4 }));
    assert.equal(new Set(labels).size, 4);
    assert.ok(labels.every(label => label && !label.includes('{')));
    assert.notEqual(t('oneSubject'), t('teaching'));
    assert.ok(t('all', { max: 14 }).includes(new Intl.NumberFormat(locale).format(14)));
    assert.notEqual(t('more'), t('fewer'));
  }
});

test('Home surfaces recent reading, unfinished practice and preferences without changing Learn', () => {
  const items = ['a','b','c','d','e','science'].map(id => ({ id, preferred: id === 'd' }));
  const previous = [{ trail: [{ id: 'gone' }, {}, {}] }, reading];
  const practice = { subjects: new Map([['c', { value: 3, max: 3 }], ['e', { value: 1, max: 3 }]]) };
  const ids = list => list.map(item => item.id);
  const before = ids(items);
  assert.deepEqual(ids(homeSubjects(items, { progress: reading, previous }, practice)), ['science','e','d','a']);
  assert.deepEqual(ids(items), before);
  assert.deepEqual(ids(homeSubjects(items, null, null)), ['d','a','b','c']);
  assert.deepEqual(ids(homeSubjects(items.slice(0, 2))), ['a','b']);
  assert.deepEqual(homeSubjects([]), []);
});
