import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { continuityClient, supportsContinuityHome } from '@/services/continuityClient';

export function useContinuityNext(accountId, workspaceId, identity) {
  const client = useMemo(() => continuityClient({ accountId, workspaceId, identity }, () => firebaseAuth.currentProfile()?.id),
    [accountId, workspaceId, identity]);
  const query = useQuery({
    queryKey: ['account', accountId, 'continuity-next', workspaceId, identity],
    queryFn: ({ signal }) => client.next(signal),
    enabled: Boolean(accountId && workspaceId && supportsContinuityHome(identity)),
    retry: false,
    retryOnMount: false,
    gcTime: 0,
    staleTime: 0,
    refetchOnWindowFocus: current => current.state.error ? false : 'always',
    refetchOnReconnect: current => current.state.error?.retryAt > Date.now() ? false : 'always',
    refetchInterval: current => current.state.error ? false : 30_000,
  });

  async function deferReminder(reminder, commandId) {
    await client.defer(reminder, commandId);
    const result = await query.refetch();
    if (result.error) throw result.error;
    if (!result.data || [result.data, ...result.data.secondary].some(action =>
      action.reminder?.stepKey === reminder.stepKey && action.reminder.day === reminder.day)) {
      throw new Error('Today’s learning plan could not be confirmed.');
    }
  }

  return { ...query, deferReminder };
}
