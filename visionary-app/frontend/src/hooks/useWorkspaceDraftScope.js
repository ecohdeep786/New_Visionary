import { useMemo } from 'react';
import { computerWorkspace } from '@/lib/workspaceProvider';

export function useWorkspaceDraftScope(account, ctx) {
  const accountId = account?.id === ctx?.personId ? account?.id : null;
  const workspaceId = ctx?.workspaceId;
  return useMemo(() => ({ accountId, workspaceId, computer: computerWorkspace() }), [accountId, workspaceId]);
}
