import { useQuery } from '@tanstack/react-query';
import { listRecentLearning } from '@/services/connectedLearning';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { useAuth } from '@/lib/AuthContext';
import { useConnectedWorkspace } from './ConnectedWorkspaceProvider';
import { summariseSessions } from '@/lib/learningSessionPresentation';

/** One server-backed read for the student's current learning state. */
export function useConnectedLearningOverview(enabled = true) {
  const { account } = useAuth();
  const { active: workspace, status } = useConnectedWorkspace();
  const query = useQuery({
    queryKey: ['account', account?.id, 'learning-overview', workspace?.id],
    queryFn: ({ signal }) => listRecentLearning(account.id, { workspaceId: workspace.id, signal,
      currentAccount: () => firebaseAuth.currentProfile()?.id }),
    enabled: Boolean(enabled && account?.id && workspace?.id && status === 'ready'),
    retry: false,
    gcTime: 0,
    staleTime: 0,
    refetchOnWindowFocus: 'always',
    refetchOnReconnect: 'always',
    refetchInterval: 30_000,
  });
  // One bounded page. Counts describe this page only, so a next page is
  // reported instead of implying totals.
  const data = [401, 403, 404, 409].includes(query.error?.status) ? undefined : query.data;
  const summary = summariseSessions(data?.items || []);
  return { ...query, ...summary, data, more: Boolean(data?.nextCursor) };
}
