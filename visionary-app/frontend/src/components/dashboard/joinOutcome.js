import { joinScopeKey, sameStudentRequest, teacherPage } from './joinSelection.js';

// A missing request may have been withdrawn. Check positive membership evidence
// separately, including when the target is beyond the first roster page.
export async function readJoinOutcome({ scope, classId, client, review, signal }) {
  if (review.scopeKey !== joinScopeKey(scope, classId) || !review.ids.length) throw Error('Invalid enrollment scope.');
  const targets = new Set(review.ids);
  async function matches(method) {
    const found = new Map();
    let after = null;
    do {
      signal.throwIfAborted();
      const page = await client[method](classId, after, signal);
      signal.throwIfAborted();
      if (!teacherPage(scope, classId, page, after) ||
          (method === 'joinRequests' && page.approvalMode !== 'reviewed_ids')) {
        throw Error('Membership could not be verified.');
      }
      for (const row of page.items) {
        if (targets.has(row.enrollmentId)) found.set(row.enrollmentId, row);
      }
      after = page.nextAfter;
    } while (after && after < review.ids.at(-1));
    return found;
  }

  const pending = await matches('joinRequests');
  const active = await matches('roster');
  if (!pending.size && active.size === targets.size) return 'active';
  if (!active.size && review.rows.every(row => sameStudentRequest(row, pending.get(row.enrollmentId)))) return 'pending';
  return 'changed';
}
