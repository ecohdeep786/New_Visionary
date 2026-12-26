import { classroomBackoff } from './classroomUpdates.js';

// The roster, class overview and invitation sheet must agree on the same
// pending list. Only teacher accounts can read or approve these requests.
export function joinRequestOptions(scope, client, classId) {
  return {
    queryKey: ['account', scope.personId, 'class-join-requests', scope.workspaceId, classId ?? null, 'pages'],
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

export async function approveClassRequests({ scope, client, classId, requests, queries, commandId }) {
  // This endpoint approves the whole class, not the current page.
  if (scope.role !== 'teacher' || requests.isFetching || requests.hasNextPage || !pendingStudents(requests).length
    || requests.data.pages.some(page => page.classId !== classId)) throw Error('Join requests changed.');
  const receipt = await client.approveJoinRequests(classId, { commandId });
  if (receipt.id !== classId || receipt.commandId !== commandId || receipt.state !== 'joined'
    || !Number.isSafeInteger(receipt.approved) || receipt.approved < 0) throw Error('Unconfirmed class approval.');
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
