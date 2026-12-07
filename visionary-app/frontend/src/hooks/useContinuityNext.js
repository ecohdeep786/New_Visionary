import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { continuityClient } from '@/services/continuityClient';

export function useContinuityNext(accountId, workspaceId) {
  const client = useMemo(() => continuityClient({ accountId, workspaceId }, () => firebaseAuth.currentProfile()?.id),
    [accountId, workspaceId]);
  return useQuery({
    queryKey: ['account', accountId, 'continuity-next', workspaceId],
    queryFn: ({ signal }) => client.next(signal),
    enabled: Boolean(accountId && workspaceId),
    retry: false,
    gcTime: 0,
    staleTime: 0,
    refetchOnWindowFocus: 'always',
    refetchOnReconnect: 'always',
    refetchInterval: 30_000,
  });
}
