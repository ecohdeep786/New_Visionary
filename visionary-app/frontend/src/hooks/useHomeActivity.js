import { useMemo } from 'react';
import { skipToken, useQuery, useQueryClient } from '@tanstack/react-query';
import { createWorkspaceAppsClient } from '@/services/workspaceAppsClient';
import { createWorkspaceFilesClient } from '@/services/workspaceFilesClient';
import { scopedFileSearch } from '@/lib/fileSearch';
import { navigationFor, secondaryNavigation } from '@/lib/dashboardNavigation';
import { checkedUsage, isLearningTool, homeScope, loadActivity, visitsKey } from '@/lib/homeActivity';

export function useHomeActivity({ personId, workspaceId, role, locale }) {
  const scope = homeScope(personId, workspaceId, role);
  const fileSearch = scopedFileSearch(useQueryClient(), scope);
  const tools = useMemo(() => [...navigationFor(role, locale), ...secondaryNavigation(role, locale)]
    .filter(row => isLearningTool(row.key)).map(row => ({ ...row, available: true })), [role, locale]);
  const queryKey = ['account', personId, 'home-activity', workspaceId, role];
  const enabled = Boolean(personId && workspaceId && role);
  const clients = useMemo(() => {
    const options = { getAccountId: () => personId, workspaceId };
    return { apps: createWorkspaceAppsClient(options), files: createWorkspaceFilesClient(options) };
  }, [personId, workspaceId]);
  const shared = { enabled, retry: false, gcTime: 0, staleTime: 0, refetchOnWindowFocus: true };
  const history = useQuery({
    ...shared, queryKey, queryFn: ({ signal }) => loadActivity(clients.apps, { limit: 50 }, signal),
    refetchInterval: query => query.state.error || query.state.data?.legacy ? false : 15000,
  });
  const storage = useQuery({
    ...shared, queryKey: [...queryKey, 'storage'],
    queryFn: async ({ signal }) => {
      const result = await clients.files.list({ view: 'storage', type: 'file', sort: 'size' }, signal);
      const usage = checkedUsage(result.usage);
      if (!usage) throw Error('Storage usage unavailable');
      return usage;
    },
  });
  const visits = useQuery({ queryKey: visitsKey(scope), queryFn: skipToken, enabled: false, gcTime: Infinity });
  const blocked = [history, storage].some(query => [401, 403, 409].includes(query.error?.status) ||
    ['file_unavailable', 'workspace_unavailable'].includes(query.error?.code));
  return {
    scope, locale, queryKey, fileSearch, tools, client: clients.apps, enabled: enabled && !blocked,
    history, storage, visits: blocked ? [] : visits.data || [],
    rows: history.isError || history.isPaused || blocked ? [] : history.data?.items || [],
    usage: storage.isError || storage.isPaused || blocked ? null : storage.data,
    state: { connect: { scope, pathname: '/dashboard/home', search: '' } },
  };
}
