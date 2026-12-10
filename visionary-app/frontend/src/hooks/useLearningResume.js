import { useCallback, useEffect, useMemo, useState } from 'react';
import { onlineManager, useQuery } from '@tanstack/react-query';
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
  const enabled = Boolean(accountId && workspaceId && sessionId);
  const [connection, setConnection] = useState({ online: true, version: 0, verified: 0 });
  const read = useQuery({
    queryKey, queryFn: ({ signal }) => client.read(signal), enabled,
    retry: false, gcTime: 0, staleTime: 0, refetchOnWindowFocus: 'always', refetchOnReconnect: false,
    refetchInterval: query => {
      const tutor = query.state.data?.tutor;
      return tutorPending(tutor?.explanation) || tutorPending(tutor?.doubt?.run) ? 2500 : false;
    },
  });
  useEffect(() => {
    const update = online => setConnection(current => current.online === online ? current
      : { ...current, online, version: current.version + Number(!online) });
    const unsubscribe = onlineManager.subscribe(update);
    update(onlineManager.isOnline());
    return unsubscribe;
  }, []);

  const { online, version, verified } = connection;
  const { refetch } = read;
  const rechecking = version !== verified;
  const refresh = useCallback(async () => {
    if (!onlineManager.isOnline()) return null;
    try {
      const result = await refetch({ throwOnError: true });
      if (result.isSuccess && !result.isPaused) {
        setConnection(current => current.online && current.version === version && current.verified !== version
          ? { ...current, verified: version } : current);
      }
      return result;
    } catch {
      return null;
    }
  }, [refetch, version]);

  useEffect(() => {
    if (enabled && online && rechecking) void refresh();
  }, [enabled, online, rechecking, refresh]);

  return { read, client, queryKey, offline: !online, rechecking, refresh };
}
