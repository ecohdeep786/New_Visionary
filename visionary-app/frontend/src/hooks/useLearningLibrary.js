import { useQuery } from '@tanstack/react-query';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { createLearningLibrary } from '@/services/learningLibrary';

const read = createLearningLibrary(() => firebaseAuth.currentProfile()?.id);

export function useLearningLibrary({accountId, workspaceId, locale, node = null, after = null, edition = null, readingAfter = null, enabled = true}) {
  return useQuery({
    queryKey: ['account', accountId, 'source-library', workspaceId, locale, node, after, edition, readingAfter],
    queryFn: () => read({ accountId, workspaceId, locale, node, after, edition, readingAfter }),
    enabled: enabled && Boolean(accountId && workspaceId),
    retry: false, gcTime: 0, staleTime: 0,
    refetchOnWindowFocus: 'always', refetchOnReconnect: 'always',
    refetchInterval: q => q.state.data && !q.state.error ? 30000 : false,
  });
}
