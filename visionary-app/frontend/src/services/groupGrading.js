import { exportRows } from '../lib/gradebookExport.js';

// Always check the pinned version, not the current assignment's points.
// Only the teacher's existing per-submission save and release paths write grades.
export async function gradeCandidates(client, classId, assignmentId, signal) {
  const rows = await exportRows(client, classId, { status: 'submitted', assignmentId }, signal);
  const eligible = [];
  for (const row of rows) {
    signal.throwIfAborted();
    const { submission, assignment, reviewDraft, classroom, learnerName } = await client.submission(row.submissionId, signal);
    if (!reviewDraft || classroom.classId !== classId || learnerName !== row.learnerName ||
        submission.submissionId !== row.submissionId || submission.state !== 'submitted' ||
        submission.revision !== row.revision || assignment.assignmentId !== assignmentId ||
        assignment.maxPoints !== row.maxPoints || assignment.rubric.length) continue;
    eligible.push({ id: row.submissionId, learnerName, maximum: assignment.maxPoints, version: assignment.version,
      submissionRevision: submission.revision, reviewRevision: reviewDraft.revision, points: reviewDraft.points, feedback: reviewDraft.feedback });
  }
  signal.throwIfAborted();
  return { eligible, skipped: rows.length - eligible.length };
}

export async function saveGroupGrade(client, item, points, release) {
  if (!Number.isInteger(points) || points < 0 || points > item.maximum) throw Error('Invalid points');
  const { id, submissionRevision, reviewRevision, feedback } = item;
  const saved = await client.saveReview(id, { submissionRevision, expectedRevision: reviewRevision,
    commandId: crypto.randomUUID(), feedback, points });
  const current = await client.submission(id);
  if (saved.revision !== reviewRevision + 1 || current.submission.revision !== submissionRevision ||
      current.reviewDraft?.revision !== saved.revision || current.reviewDraft.feedback !== feedback ||
      current.reviewDraft.points !== points) throw Error('Review changed');
  if (release) {
    const result = await client.finalize(id, { submissionRevision, commandId: crypto.randomUUID(), expectedRevision: saved.revision });
    const published = await client.submission(id);
    if (result.state !== 'graded' || published.submission.state !== 'graded' || published.submission.revision !== submissionRevision ||
        published.history[0]?.review?.points !== points || published.history[0].review.feedback !== feedback) throw Error('Grade changed');
  }
}
