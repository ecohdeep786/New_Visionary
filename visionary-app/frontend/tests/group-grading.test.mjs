import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gradeCandidates, saveGroupGrade } from '../src/services/groupGrading.js';

function fixture() {
  const item = { submissionId: 's1', revision: 3, learnerName: 'Mira', maxPoints: 10 };
  const draft = { revision: 4, points: null, feedback: 'Show the working.' };
  const detail = { submission: { submissionId: 's1', state: 'submitted', revision: 3 },
    classroom: { classId: 'math' }, assignment: { assignmentId: 'a', rubric: [], maxPoints: 10, version: 2 },
    learnerName: 'Mira', reviewDraft: draft };
  const releases = [];
  const client = {
    gradebook: async () => ({ items: [item], nextAfter: null }),
    submission: async () => structuredClone(detail),
    saveReview: async (id, change) => {
      assert.equal(change.expectedRevision, draft.revision);
      assert.equal(change.submissionRevision, 3);
      assert.equal(change.feedback, draft.feedback);
      assert.equal(id, 's1');
      draft.points = change.points;
      return { revision: ++draft.revision };
    },
    finalize: async (id, change) => {
      assert.equal(change.expectedRevision, draft.revision);
      releases.push(id);
      detail.submission.state = 'graded';
      detail.history = [{ review: { ...draft } }];
      return { state: 'graded' };
    },
  };
  return { client, draft, releases, item, detail,
    load: () => gradeCandidates(client, 'math', 'a', new AbortController().signal) };
}

test('selection follows every gradebook page and excludes released grades and rubric versions', async () => {
  const { client, load, item, detail } = fixture();
  const pages = [];
  client.gradebook = async (room, after, signal, filter) => {
    assert.equal(room, 'math');
    assert.deepEqual(filter, { assignmentId: 'a', status: 'submitted' });
    pages.push(after);
    return after ? { items: ['s2','s3'].map(submissionId => ({ ...item, submissionId })), nextAfter: null }
      : { items: [item], nextAfter: 's1' };
  };
  client.submission = async submissionId => ({ ...detail,
    assignment: { ...detail.assignment, rubric: submissionId === 's3' ? [{}] : [] },
    submission: { ...detail.submission, submissionId, state: submissionId === 's2' ? 'graded' : 'submitted' } });
  const result = await load();
  assert.deepEqual(pages, [null, 's1']);
  assert.equal(result.skipped, 2);
  assert.deepEqual(result.eligible.map(row => [row.id, row.version]), [['s1', 2]]);
});

test('invalid values, changed work and a changed maximum are rejected before release', async () => {
  const { load, client, draft, releases, detail } = fixture();
  const [one] = (await load()).eligible;
  for (const points of [-1, 11, 3.2, null, '3']) await assert.rejects(saveGroupGrade(client, one, points, true));
  assert.equal(draft.revision, 4);
  detail.assignment.maxPoints = 20;
  assert.equal((await load()).skipped, 1);
  detail.assignment.maxPoints = 10;
  detail.submission.revision++;
  assert.equal((await load()).skipped, 1);
  await assert.rejects(saveGroupGrade(client, one, 9, true), /Review changed/);
  assert.deepEqual(releases, []);
});

test('zero stays private until explicit release and the original feedback survives', async () => {
  const { load, client, draft, releases, detail } = fixture();
  await saveGroupGrade(client, (await load()).eligible[0], 0, false);
  assert.equal(draft.points, 0);
  assert.deepEqual(releases, []);
  await saveGroupGrade(client, (await load()).eligible[0], 10, true);
  assert.deepEqual(releases, ['s1']);
  assert.equal(detail.history[0].review.feedback, 'Show the working.');
});
