import test from 'node:test';
import assert from 'node:assert/strict';
import { currentSubmissionReview, feedbackStudy } from '../src/services/classroomAssessment.js';
import { insightDestination } from '../src/lib/teacherReview.js';

const returned = { revision: 1, review: { decision: 'returned', feedback: 'Show the equation.', points: null, maxPoints: 10, rubricScores: [] } };
const graded = { revision: 2, review: { decision: 'graded', feedback: 'Explain your reasoning.', points: 0, maxPoints: 10, rubricScores: [] } };

const work = {
  role: 'learner', classroom: { classId: 'a' }, assignment: { assignmentId: 'b', version: 3 },
  submission: { submissionId: 'c', revision: 2, state: 'graded' },
  history: [{ ...graded, assignmentVersion: 3 }],
};
const study = { classId: 'a', assignmentId: 'b', submissionId: 'c', assignmentVersion: 3, historic: false, questions: [] };

test('practice uses released work and falls back to reviewing the original task without questions', () => {
  assert.deepEqual(feedbackStudy(work, study), { review: graded.review, rehearsal: false });
  assert.deepEqual(feedbackStudy(work, { ...study, questions: [{ prompt: 'Why?' }] }), { review: graded.review, rehearsal: true });
});

test('private study does not borrow feedback across versions, submissions, roles or classes', () => {
  for (const other of [{ historic: true }, { assignmentVersion: 4 }, { classId: 'x' }, { assignmentId: 'x' }, { submissionId: 'x' }])
    assert.equal(feedbackStudy(work, { ...study, ...other }), null);
  for (const other of [{ role: 'teacher' }, { history: [] }, { history: [{ ...graded, assignmentVersion: 2 }] },
    { submission: { ...work.submission, state: 'submitted' } }])
    assert.equal(feedbackStudy({ ...work, ...other }, study), null);
});

test('current student feedback distinguishes a return without points from a released zero', () => {
  assert.equal(currentSubmissionReview({ revision: 1, state: 'returned' }, [returned]), returned.review);
  assert.equal(currentSubmissionReview({ revision: 2, state: 'graded' }, [graded, returned]), graded.review);
});

test('a new submission cannot promote feedback from an earlier response or a mismatched grade', () => {
  const submitted = { revision: 2, state: 'submitted' };
  assert.equal(currentSubmissionReview(submitted, []), null);
  assert.equal(currentSubmissionReview(submitted, [{ revision: 2, review: null }, returned]), null);
  assert.equal(currentSubmissionReview(submitted, [graded, returned]), null);
  assert.equal(currentSubmissionReview({ revision: 2, state: 'returned' }, [returned]), null);
  assert.equal(currentSubmissionReview({ revision: 2, state: 'graded' },
    [{ revision: 2, review: { ...graded.review, points: 11 } }]), null);
});

test('insights prioritise pending reviews and offer the gradebook when there is classwork', () => {
  const room = { learners: 1, assignments: 1, pendingReviews: 0 };
  assert.equal(insightDestination({ ...room, pendingReviews: 2 }), 'review');
  assert.equal(insightDestination(room), 'gradebook');
  assert.equal(insightDestination({ ...room, learners: 0 }), null);
  assert.equal(insightDestination({ ...room, assignments: 0 }), null);
});
