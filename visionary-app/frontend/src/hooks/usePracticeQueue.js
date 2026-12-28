import { useInfiniteQuery } from '@tanstack/react-query';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { useAuth } from '@/lib/AuthContext';
import { listPracticeQueue } from '@/services/connectedLearning';
import { useConnectedWorkspace } from './ConnectedWorkspaceProvider';

export function usePracticeQueue() {
  const { account } = useAuth();
  const { active: workspace, status } = useConnectedWorkspace();
  const read = useInfiniteQuery({
    queryKey: ['account', account?.id, 'practice-queue', workspace?.id],
    queryFn: ({ pageParam, signal }) => listPracticeQueue(account.id, {
      workspaceId: workspace.id, after: pageParam, signal, currentAccount: () => firebaseAuth.currentProfile()?.id,
    }),
    enabled: Boolean(account?.id && workspace?.id && status === 'ready'),
    initialPageParam: null,
    getNextPageParam: last => last.nextCursor ?? undefined,
    retry: false,
    gcTime: 0,
    staleTime: 0,
    refetchOnWindowFocus: 'always',
    refetchOnReconnect: 'always',
  });
  const accessLost = [401, 403, 404, 409].includes(read.error?.status);
  const distinct = new Map();
  if (!accessLost) {
    for (const item of read.data?.pages.flatMap(page => page.items) ?? []) {
      if (!distinct.has(item.id)) distinct.set(item.id, item);
    }
  }
  return { ...read, data: accessLost ? undefined : read.data, due: [...distinct.values()],
    currentPractice: accessLost ? undefined : read.data?.pages[0]?.currentPractice,
    currentPracticeUnavailable: !accessLost && read.data?.pages[0]?.currentPracticeUnavailable === true };
}
