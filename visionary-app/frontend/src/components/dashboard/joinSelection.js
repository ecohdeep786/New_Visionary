import { classroomId, joinApprovalLimit } from '../../services/classroomClient.js';

export const joinScopeKey = (scope, classId) =>
  JSON.stringify([scope.personId, scope.role, scope.workspaceId, classId]);

// The client validates the shape of each item. Also verify that cached or
// independently refreshed pages still form one ordered teacher-only view.
export function teacherPage(scope, classId, page, after) {
  return Boolean(scope.role === 'teacher' && scope.personId && scope.workspaceId && classroomId(classId) &&
    page?.version === 1 && page.role === scope.role && page.uid === scope.personId &&
    page.workspaceId === scope.workspaceId && page.classId === classId &&
    Array.isArray(page.items) && page.items.length <= 20 &&
    page.items.every((item, index) => classroomId(item?.enrollmentId) &&
      item.enrollmentId > (page.items[index - 1]?.enrollmentId ?? after ?? '')) &&
    (page.nextAfter === null || (classroomId(page.nextAfter) && page.nextAfter === page.items.at(-1)?.enrollmentId)));
}

export function joinList(scope, classId, requests) {
  const scopeKey = joinScopeKey(scope, classId);
  const empty = { mode: 'unavailable', rows: [], more: false, scopeKey };
  const { pages, pageParams } = requests.data ?? {};
  if (!requests.isSuccess || requests.isError || requests.isPaused || !Array.isArray(pages) || !pages.length ||
    !Array.isArray(pageParams) || pageParams.length !== pages.length) return empty;
  const rows = [];
  let after = null, capable = true;
  for (const [index, page] of pages.entries()) {
    if ((index > 0 && !after) || pageParams[index] !== after || !teacherPage(scope, classId, page, after)) return empty;
    rows.push(...page.items);
    if (rows.length > joinApprovalLimit) return empty;
    if (page.approvalMode !== 'reviewed_ids') capable = false;
    after = page.nextAfter;
  }
  if (Boolean(after) !== Boolean(requests.hasNextPage)) return empty;
  return { scopeKey, mode: capable ? 'selectable' : 'readOnly', rows, more: Boolean(after) && rows.length < joinApprovalLimit };
}

export function reviewSelection(list, checkedIds) {
  if (list.mode !== 'selectable' || !Array.isArray(checkedIds) || !checkedIds.length || checkedIds.length > joinApprovalLimit) return null;
  const checked = new Set(checkedIds);
  const rows = list.rows.filter(row => checked.has(row.enrollmentId));
  if (rows.length !== checkedIds.length) return null;
  return Object.freeze({
    scopeKey: list.scopeKey,
    ids: Object.freeze(rows.map(row => row.enrollmentId)),
    rows: Object.freeze(rows.map(row => Object.freeze({ ...row }))),
  });
}

export function sameStudentRequest(row, other) {
  return row.enrollmentId === other?.enrollmentId && row.name === other.name && row.photo === other.photo &&
    row.device === other.device && row.requestedAt === other.requestedAt;
}

export function sameReview(review, list) {
  if (!review || review.scopeKey !== list.scopeKey) return false;
  const current = reviewSelection(list, review.ids);
  return Boolean(current && current.rows.every((row, index) => sameStudentRequest(row, review.rows[index])));
}
