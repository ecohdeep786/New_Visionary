import { useState } from 'react';
import { classroomBackoff } from './classroomUpdates.js';
import { classroomId, joinApprovalLimit } from '../../services/classroomClient.js';

// The roster, class overview and invitation sheet must agree on the same
// pending list. Only teacher accounts can read or approve these requests.
const joinRequestKey = (scope, classId) =>
  ['account', scope.personId, 'class-join-requests', scope.workspaceId, classId ?? null, 'pages'];

export function refreshJoinRequests(queries, scope, classId) {
  if (scope.role !== 'teacher' || !scope.personId || !scope.workspaceId || !classId) return;
  // The class detail and the paginated approval list have separate readers.
  // A throttled request already has a timer for its earliest permitted retry.
  void queries.refetchQueries({
    queryKey: joinRequestKey(scope, classId), exact: true, type: 'active',
    predicate: query => query.state.error?.status !== 429,
  }, { cancelRefetch: false });
}

export function joinRequestOptions(scope, client, classId) {
  return {
    queryKey: joinRequestKey(scope, classId),
    enabled: scope.role === 'teacher' && Boolean(scope.personId && scope.workspaceId && classId),
    initialPageParam: null,
    queryFn: async ({ signal, pageParam }) => {
      const page = await client.joinRequests(classId, pageParam, signal);
      if (page.classId !== classId || (page.nextAfter && page.nextAfter !== page.items.at(-1)?.enrollmentId)
        || page.items.some((item, index) => item.enrollmentId <= (page.items[index - 1]?.enrollmentId ?? pageParam ?? ''))) {
        throw Error('Invalid join requests.');
      }
      return page;
    },
    getNextPageParam: page => page.nextAfter ?? undefined,
    retry: false,
    gcTime: 0,
    staleTime: 0,
    refetchInterval: ({ state: { error } }) => {
      if (!error) return 8_000;
      // Do not leave a temporary service failure on screen after approval.
      // Keep pending names hidden and approval disabled until a fresh receipt.
      if (error.status === 429) return classroomBackoff(error);
      return [408, 500, 502, 503, 504].includes(error.status) ? 8_000 : false;
    },
    refetchOnWindowFocus: query => query.state.error ? false : 'always',
  };
}

export function pendingStudents(requests) {
  if (!requests.isSuccess || requests.isError || requests.isPaused) return [];
  return requests.data.pages.flatMap(page => page.items);
}

export const moreJoinRequests = (requests, pending) => requests.hasNextPage && pending.length < joinApprovalLimit;

export function reviewClassRequests(scope, classId, requests) {
  const ids = pendingStudents(requests).map(row => row.enrollmentId);
  if (scope.role !== 'teacher' || !ids.length || ids.length > joinApprovalLimit ||
      moreJoinRequests(requests, ids) ||
      ids.some((id, i) => !classroomId(id) || (i > 0 && id <= ids[i - 1]))) return null;
  const { pages, pageParams } = requests.data;
  if (pages.some((page, i) => page.classId !== classId || page.role !== 'teacher' ||
      page.uid !== scope.personId || page.workspaceId !== scope.workspaceId ||
      (pageParams && pageParams[i] !== (i ? pages[i - 1].nextAfter : null)) ||
      (page.nextAfter !== null && page.nextAfter !== page.items.at(-1)?.enrollmentId) ||
      (i < pages.length - 1 ? !page.nextAfter : Boolean(page.nextAfter) !== Boolean(requests.hasNextPage)))) return null;
  return Object.freeze(ids);
}

// Polls can replace the list between review and confirmation. An identical
// review can retry the same command, a different review needs a new decision.
export function useJoinApproval({ scope, classId, requests, client, queries, action, onApproved }) {
  const [review, setReview] = useState(null);
  const ids = reviewClassRequests(scope, classId, requests);
  const key = ids && JSON.stringify(['approve-joins', scope.personId, scope.workspaceId, classId, ids]);
  const confirming = Boolean(key && review?.key === key);
  function cancel() {
    action.clearNotice();
    setReview(null);
  }
  async function submit() {
    if (!ids || requests.isFetching || action.readOnly || action.busy) return;
    if (!confirming) {
      action.clearNotice();
      setReview({ key, ids });
      return;
    }
    await action.run(key, async commandId => {
      try {
        await approveClassRequests({ scope, client, classId, requests, queries, commandId, review: review.ids });
      } catch (error) {
        if (error?.status === 400 || error?.status === 409) setReview(null);
        if (error?.status === 400) {
          throw Object.assign(new Error('Join approval rejected.', { cause: error }), { status: 400, code: 'join_approval_rejected' });
        }
        throw error;
      }
      setReview(null);
      onApproved();
    });
  }
  return { count: ids?.length ?? 0, confirming, changed: Boolean(review && !confirming), submit, cancel };
}

export async function approveClassRequests({ scope, client, classId, requests, queries, commandId, review }) {
  const current = reviewClassRequests(scope, classId, requests);
  if (requests.isFetching || !current || current.length !== review?.length ||
      current.some((id, i) => id !== review[i])) throw Error('Join requests changed.');
  let receipt;
  try {
    receipt = await client.approveJoinRequests(classId, { commandId, enrollmentIds: review });
  } catch (error) {
    if (error?.status === 409) refreshClassMembership(scope, classId, queries);
    throw error;
  }
  refreshClassMembership(scope, classId, queries);
  return receipt;
}

export function refreshClassMembership(scope, classId, queries) {
  const prefix = ['account', scope.personId];
  for (const key of [
    ['class-join-requests', scope.workspaceId, classId],
    ['class-roster-preview', scope.workspaceId, classId],
    ['classroom-home', scope.workspaceId, scope.role],
    ['classroom-home-class', scope.workspaceId, classId],
    ['classroom-home-insights', scope.workspaceId],
  ]) void queries.invalidateQueries({ queryKey: [...prefix, ...key] });
  window.dispatchEvent(new Event('visionary:classroom-changed'));
}
