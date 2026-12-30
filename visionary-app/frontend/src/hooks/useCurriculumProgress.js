import { useQuery } from '@tanstack/react-query';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { createPersonalCurriculum, needsReadingSupport } from '@/services/personalCurriculum';

const client = createPersonalCurriculum(() => firebaseAuth.currentProfile()?.id);

export function useCurriculumOutline(accountId, workspaceId, nodeId) {
  return useQuery({
    queryKey: ['account', accountId, 'personal-curriculum', workspaceId, nodeId || 'root'],
    queryFn: ({ signal }) => nodeId ? client.node(accountId, workspaceId, nodeId, signal) : client.overview(accountId, workspaceId, signal),
    enabled: Boolean(accountId && workspaceId),
    retry: false, gcTime: 0, staleTime: 0, refetchOnWindowFocus: 'always', refetchOnReconnect: 'always', refetchInterval: 30000,
  });
}

/* The learner's saved place in the personal curriculum. It is read from the
 * same server-owned release as the outline; nothing is kept in the browser.
 * It follows the outline's refresh cadence so a release that retires the saved
 * node cannot leave a stale place on screen. */
export function useCurriculumProgress(accountId, workspaceId, enabled = true, { includeRecent = false } = {}) {
  return useQuery({
    queryKey: ['account', accountId, includeRecent ? 'recent-curriculum-reading' : 'personal-curriculum-place', workspaceId],
    queryFn: ({ signal }) => client.progress(accountId, workspaceId, signal, { includeRecent }),
    enabled: Boolean(accountId && workspaceId && enabled),
    retry: false, gcTime: 0, staleTime: 0, refetchOnWindowFocus: 'always', refetchOnReconnect: 'always',
    retryOnMount: query => !needsReadingSupport(query.state.error),
    refetchInterval: query => needsReadingSupport(query.state.error) ? false : 30000,
  });
}
