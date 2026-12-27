import { useQueries, useQuery } from '@tanstack/react-query';
import { classroomRole } from '@/services/classroomClient';
import { useClassroomClient } from './useClassroomClient';

const classRefreshMs = 8_000;
const homeQuery = {
  retry: false,
  retryOnMount: false,
  gcTime: 0,
  staleTime: 30_000,
  // On return from another tab, use the same minimum interval as the
  // assignment list. Leave failed reads and rate limits to recovery.
  refetchOnWindowFocus: ({ state }) =>
    !state.error && Date.now() - state.dataUpdatedAt >= classRefreshMs ? 'always' : false,
  refetchOnReconnect: query => query.state.error?.retryAt > Date.now() ? false : 'always',
  refetchInterval: query => query.state.error ? false : 30_000,
};

/**
 * The real classroom state behind the student and teacher home. Classes are
 * read from the classroom API, then each loaded class is opened for its
 * assignments (and learner count for teachers). Nothing is inferred beyond the
 * confirmed pages: a next page is reported, never summed into a false total.
 */
export function useClassroomHome(scope) {
  const { personId, workspaceId, role, detailLimit = 8 } = scope;
  const client = useClassroomClient(scope);
  const enabled = Boolean(personId && workspaceId && classroomRole(role));
  const classes = useQuery({
    queryKey: ['account', personId, 'classroom-home', workspaceId, role],
    queryFn: ({ signal }) => client.list(null, signal),
    enabled,
    ...homeQuery,
    // Only the list can confirm admission. Keep assignment and teacher reads at their usual cadence.
    refetchInterval: query => {
      const { data, error } = query.state;
      if (role === 'student' && !error && data?.pending?.length) return classRefreshMs;
      return homeQuery.refetchInterval(query);
    },
  });
  const restricted = error => [400, 401, 403, 404, 409, 410].includes(error?.status);
  const rows = enabled && classes.data && !restricted(classes.error) ? classes.data.items.slice(0, detailLimit) : [];
  const details = useQueries({
    queries: rows.map(row => ({
      queryKey: ['account', personId, 'classroom-home-class', workspaceId, row.classId],
      queryFn: ({ signal }) => client.detail(row.classId, null, signal),
      ...homeQuery,
    })),
  });
  const insights = useQuery({
    queryKey: ['account', personId, 'classroom-home-insights', workspaceId],
    queryFn: ({ signal }) => client.insights(null, signal),
    enabled: enabled && role === 'teacher',
    ...homeQuery,
  });
  const loaded = rows.map((row, index) => {
    const detail = details[index];
    const denied = restricted(detail?.error);
    const count = restricted(insights.error) ? null : insights.data?.items.find(item => item.classId === row.classId);
    return {
      ...row,
      detail: denied ? null : detail?.data ?? null,
      pendingReviews: count?.pendingReviews ?? null,
      learners: denied || insights.isError && !detail?.data ? null : detail?.data?.learnerCount ?? count?.learners ?? null,
      assignments: denied ? null : detail?.data?.assignments ?? null,
      error: detail?.error,
      pending: Boolean(detail?.isPending),
      failed: Boolean(detail?.isError),
    };
  });
  const assignments = loaded.flatMap(row => (row.assignments ?? []).map(item => ({
    ...item, classId: row.classId, className: row.name, subject: row.subject,
  })));
  const failed = classes.isError || details.some(query => query.isError);
  const pending = classes.isPending || details.some(query => query.isPending);
  const paused = classes.isPaused || details.some(query => query.isPaused);
  const refetch = () => Promise.all([classes, ...details, ...(role === 'teacher' ? [insights] : [])]
    .filter(query => !restricted(query.error) && !(query.error?.retryAt > Date.now()))
    .map(query => query.refetch()));
  return {
    classes, rows: loaded, assignments, insights,
    totals: restricted(insights.error) ? null : insights.data?.totals ?? null,
    more: Boolean(classes.data?.nextAfter),
    failed, pending, paused, refetch,
    refreshing: classes.isFetching || details.some(query => query.isFetching) || insights.isFetching,
  };
}
