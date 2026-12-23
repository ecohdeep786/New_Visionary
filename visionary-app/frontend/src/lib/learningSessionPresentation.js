// Leave unfamiliar trails intact. For a known reading, show the subject and
// chapter alongside the current title without repeating the book and topic.
export function readingContext({ title, subtitle }) {
  if (!subtitle) return '';
  const path = subtitle.split(' › ');
  if (path.length < 3 || path.length > 5 || path.at(-1) !== title) return subtitle;
  return [path[0], ...path.slice(2, -1)].join(' › ');
}

/** Human presentation for the server-owned learning-session receipt.
 *
 *  The connected API deliberately returns only a concept reference, not a
 *  curriculum title. Derive a readable label from the slug when it is safe and
 *  fall back to a neutral label when it is an opaque identifier. This is
 *  presentation only; it never affects authority, progress or assessment. */
export function conceptLabel(concept) {
  if (typeof concept !== 'string' || !concept.trim()) return 'Learning unit';
  if (concept === 'sample:fractions') return 'Fractions';
  if (concept === 'sample:cube') return 'Cube volume';
  const parts = concept.split(':').filter(Boolean);
  const candidate = parts.length > 1 ? parts[parts.length - 2] : parts[0];
  if (!candidate || /^[0-9a-f-]{16,}$/i.test(candidate) || /^\d+$/.test(candidate)) return 'Learning unit';
  return candidate.replace(/[-_]+/g, ' ').replace(/\b[a-z]/g, letter => letter.toUpperCase()).slice(0, 80) || 'Learning unit';
}

/** Use a complete leading concept when the verified source supplies one.
 *  Never invent a summary or cut an unpunctuated title to fit the layout. */
export function lessonDisplayTitle(title) {
  if (typeof title !== 'string') return title;
  const complete = title.trim();
  if (complete.length <= 72) return complete;
  const boundary = /^(.*?)(?:\s*[:：;；]\s+|\s+[–—]\s+|\s*[.।]\s+)(.+)$/u.exec(complete);
  if (!boundary) return complete;
  const leading = boundary[1].trim();
  return leading.length >= 12 && boundary[2].trim() ? leading : complete;
}

export function phaseKey(phase, status) {
  if (status === 'cancelled') return 'Closed';
  if (phase === 'check_passed') return 'Check passed';
  if (phase === 'review_suggested') return 'Review suggested';
  return 'In progress';
}

export function phaseDescription(phase, status) {
  if (status === 'cancelled') return 'This lesson is closed. Its history stays with your account.';
  if (phase === 'check_passed') return 'You passed the understanding check. Practice is the next step.';
  if (phase === 'review_suggested') return 'A short review is suggested before you continue.';
  return 'Your place is saved. Continue when you are ready.';
}

export const lessonStepLabel = {
  explain: 'Understand', check: 'Check', practice: 'Practice', build: 'Build', review: 'Review',
};

export function savedStudyLabel(saved, t) {
  const step = t('Saved at {step}', { step: t(lessonStepLabel[saved.step]) });
  return saved.practice ? step + ' · ' + t(saved.practice === 'review_due' ? 'Practice review is due' : 'Practice set finished') : step;
}

/** Present the supplied page in recency order and offer active lessons to continue. */
export function summariseSessions(items = []) {
  const ordered = items.filter(item => !item.archivedExample).sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  const active = ordered.filter(item => item.status === 'active');
  return {
    items: ordered,
    active,
    latest: active[0] || null,
    passed: active.filter(item => item.phase === 'check_passed'),
    review: active.filter(item => item.phase === 'review_suggested'),
    practiceDue: active.filter(item => ['check_passed', 'review_suggested'].includes(item.phase)),
    saved: items.length,
  };
}
