import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { learningResumeClient } from '@/services/learningResumeClient';

const currentAccount = () => firebaseAuth.currentProfile()?.id;
export const lessonAccessLost = error => [401, 403, 404].includes(error?.status);

export function useLearningResume({ accountId, workspaceId, sessionId }) {
  const queryKey = useMemo(() => ['account', accountId, 'lesson-position', workspaceId, sessionId],
    [accountId, workspaceId, sessionId]);
  const client = useMemo(() => learningResumeClient({ accountId, workspaceId, sessionId }, currentAccount),
    [accountId, workspaceId, sessionId]);
  const read = useQuery({
    queryKey, queryFn: ({ signal }) => client.read(signal), enabled: Boolean(accountId && workspaceId && sessionId),
    retry: false, gcTime: 0, staleTime: 0, refetchOnWindowFocus: 'always', refetchOnReconnect: 'always',
  });
  return { read, client, queryKey };
}
