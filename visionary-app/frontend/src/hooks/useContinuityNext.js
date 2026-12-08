import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { continuityClient, supportsContinuityHome } from '@/services/continuityClient';

export function useContinuityNext(accountId, workspaceId, identity) {
  const client = useMemo(() => continuityClient({ accountId, workspaceId, identity }, () => firebaseAuth.currentProfile()?.id),
    [accountId, workspaceId, identity]);
  return useQuery({
    queryKey: ['account', accountId, 'continuity-next', workspaceId, identity],
    queryFn: ({ signal }) => client.next(signal),
    enabled: Boolean(accountId && workspaceId && supportsContinuityHome(identity)),
    retry: false,
    gcTime: 0,
    staleTime: 0,
    refetchOnWindowFocus: 'always',
    refetchOnReconnect: 'always',
    refetchInterval: 30_000,
  });
}
