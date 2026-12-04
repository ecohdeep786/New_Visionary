import { useQuery } from '@tanstack/react-query';
import { listSavedLearning } from '@/services/connectedLearning';
import { useAuth } from '@/lib/AuthContext';
import { useConnectedWorkspace } from './ConnectedWorkspaceProvider';
import { summariseSessions } from '@/lib/learningSessionPresentation';

/** One server-backed read for the student's current learning state. */
export function useConnectedLearningOverview() {
  const { account } = useAuth();
  const { active: workspace, status } = useConnectedWorkspace();
  const query = useQuery({
    queryKey: ['account', account?.id, 'learning-overview', workspace?.id],
    queryFn: () => listSavedLearning(account.id, { workspaceId: workspace.id, limit: 20 }),
    enabled: Boolean(account?.id && workspace?.id && status === 'ready'),
    retry: false,
    gcTime: 0,
    staleTime: 0,
    refetchOnWindowFocus: 'always',
    refetchOnReconnect: 'always',
  });
  const items = query.data?.items || [];
  return { ...query, items, ...summariseSessions(items) };
}
