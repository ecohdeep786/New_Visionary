const criterionId = value => typeof value === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value);
const bounds = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max;
const text = (value, max) => typeof value === 'string' && value.length <= max;
const bytes = value => new TextEncoder().encode(value).length;
const boundedRows = rows => Array.isArray(rows) && rows.length <= 12;
const unique = (rows, identify) => new Set(rows.map(identify)).size === rows.length;

export function calendarDueDate(value) {
  if (value === null) return true;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

export const normalizeRubric = rows => rows.map(({ id, label, description, maxPoints }) => ({
  id, label: label.trim(), description, maxPoints,
}));

export const rubricTotal = rubric => rubric.reduce((total, criterion) => total + Number(criterion.maxPoints), 0);

export const completeRubric = (rubric, maxPoints) => !rubric.length ||
  (rubric.every(criterion => criterion.label.trim()) && unique(rubric, criterion => criterion.label.trim().toLowerCase()) &&
    rubricTotal(rubric) === maxPoints);

export function rubricRows(value, maxPoints) {
  const lines = value.trimEnd().split(/\r?\n/).filter(line => line.trim());
  if (!lines.length || lines.length > 12) return null;
  const criteria = [];
  for (const line of lines) {
    const [label, points, description = '', extra] = line.split('\t').map(cell => cell.trim());
    if (extra !== undefined || !label || label.length > 120 || !/^[1-9]\d{0,4}$/.test(points ?? '') ||
        description.length > 200 || /[\p{Cc}\p{Cs}]/u.test(label + description)) return null;
    criteria.push({ label, maxPoints: Number(points), description });
  }
  return bounds(maxPoints, 1, 10000) && completeRubric(criteria, maxPoints) ? criteria : null;
}

export function confirmedRubric(rubric, maxPoints, draft = false) {
  return boundedRows(rubric) && rubric.every(row => criterionId(row?.id) && text(row.label, 120) &&
    text(row.description, 800) && bytes(row.description) <= 800 && bounds(row.maxPoints, 1, 10000)) &&
    unique(rubric, row => row.id) && bytes(JSON.stringify(rubric)) <= 12000 && (draft || completeRubric(rubric, maxPoints));
}

export const normalizeScores = rows => rows.map(({ criterionId, points }) => ({ criterionId, points }));

export function confirmedRubricScores(scores, rubric) {
  return boundedRows(scores) && scores.every(score => criterionId(score?.criterionId) && rubric.some(criterion =>
    criterion.id === score.criterionId && bounds(score.points, 0, criterion.maxPoints))) && unique(scores, score => score.criterionId);
}

export function confirmedReleasedGrade(review) {
  const { maxPoints, points, rubricScores } = review;
  if (!bounds(maxPoints, 1, 10000) || !boundedRows(rubricScores)) return false;
  if (review.decision === 'returned') return points === null && !rubricScores.length;
  if (review.decision !== 'graded' || !bounds(points, 0, maxPoints)) return false;
  if (!rubricScores.length) return true;
  return rubricScores.every(score => criterionId(score?.criterionId) && text(score.label, 120) && score.label.trim() &&
    bounds(score.maxPoints, 1, maxPoints) && bounds(score.points, 0, score.maxPoints)) &&
    unique(rubricScores, score => score.criterionId) && rubricTotal(rubricScores) === maxPoints &&
    rubricScores.reduce((total, score) => total + score.points, 0) === points;
}

// A revision can still have an earlier teacher response in its history.
// Promote only the released decision for the current submission.
export function currentSubmissionReview(submission, history) {
  const latest = history[0];
  if (!latest?.review || latest.revision !== submission.revision || latest.review.decision !== submission.state) return null;
  return confirmedReleasedGrade(latest.review) ? latest.review : null;
}

// The study and submission reads can straddle a resubmission or a publication.
// Navigation intent alone must never select an older release.
export function feedbackStudy(work, study) {
  if (work.role !== 'learner' || study.historic || study.classId !== work.classroom.classId ||
      study.assignmentId !== work.assignment.assignmentId || study.submissionId !== work.submission.submissionId ||
      study.assignmentVersion !== work.assignment.version || study.assignmentVersion !== work.history[0]?.assignmentVersion)
    return null;
  const review = currentSubmissionReview(work.submission, work.history);
  return review ? { review, rehearsal: study.questions.length > 0 } : null;
}
