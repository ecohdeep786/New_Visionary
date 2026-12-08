import { useQuery } from '@tanstack/react-query';
import { listSavedLearning } from '@/services/connectedLearning';
import { useAuth } from '@/lib/AuthContext';
import { useConnectedWorkspace } from './ConnectedWorkspaceProvider';
import { summariseSessions } from '@/lib/learningSessionPresentation';

/** One server-backed read for the student's current learning state. */
export function useConnectedLearningOverview(enabled = true) {
  const { account } = useAuth();
  const { active: workspace, status } = useConnectedWorkspace();
  const query = useQuery({
    queryKey: ['account', account?.id, 'learning-overview', workspace?.id],
    queryFn: () => listSavedLearning(account.id, { workspaceId: workspace.id, limit: 20 }),
    enabled: Boolean(enabled && account?.id && workspace?.id && status === 'ready'),
    retry: false,
    gcTime: 0,
    staleTime: 0,
    refetchOnWindowFocus: 'always',
    refetchOnReconnect: 'always',
  });
  // One bounded page. Counts describe this page only, so a next page is
  // reported instead of implying totals.
  const summary = summariseSessions(query.data?.items || []);
  return { ...query, ...summary, more: Boolean(query.data?.nextCursor) };
}
