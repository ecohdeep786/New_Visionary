import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { learningResumeClient, readLearningIntelligence } from '@/services/learningResumeClient';
import { tutorPending } from '@/services/lessonTutorClient';

const currentAccount = () => firebaseAuth.currentProfile()?.id;
export const lessonAccessLost = error => [401, 403, 404].includes(error?.status);

export function useLearningIntelligence(accountId, enabled) {
  return useQuery({
    queryKey: ['account', accountId, 'learning-intelligence'],
    queryFn: ({ signal }) => readLearningIntelligence(accountId, currentAccount, signal),
    enabled, staleTime: 10_000, refetchOnWindowFocus: 'always', refetchOnReconnect: 'always',
    refetchInterval: 20_000, retry: false,
  });
}

export function useLearningResume({ accountId, workspaceId, sessionId }) {
  const queryKey = useMemo(() => ['account', accountId, 'lesson-position', workspaceId, sessionId],
    [accountId, workspaceId, sessionId]);
  const client = useMemo(() => learningResumeClient({ accountId, workspaceId, sessionId }, currentAccount),
    [accountId, workspaceId, sessionId]);
  const read = useQuery({
    queryKey, queryFn: ({ signal }) => client.read(signal), enabled: Boolean(accountId && workspaceId && sessionId),
    retry: false, gcTime: 0, staleTime: 0, refetchOnWindowFocus: 'always', refetchOnReconnect: 'always',
    refetchInterval: query => {
      const tutor = query.state.data?.tutor;
      return tutorPending(tutor?.explanation) || tutorPending(tutor?.doubt?.run) ? 2500 : false;
    },
  });
  return { read, client, queryKey };
}
