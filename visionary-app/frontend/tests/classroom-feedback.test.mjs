import test from 'node:test';
import assert from 'node:assert/strict';
import { currentSubmissionReview } from '../src/services/classroomAssessment.js';
import { insightDestination } from '../src/lib/teacherReview.js';

const returned = { revision: 1, review: { decision: 'returned', feedback: 'Show the equation.', points: null, maxPoints: 10, rubricScores: [] } };
const graded = { revision: 2, review: { decision: 'graded', feedback: 'Explain your reasoning.', points: 0, maxPoints: 10, rubricScores: [] } };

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
