import { useMemo } from 'react';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { createWorkspaceAppsClient } from '@/services/workspaceAppsClient';
import { createWorkspaceFilesClient } from '@/services/workspaceFilesClient';
import { nativeFileQuery } from '@/lib/fileStorageScope';
import { computerWorkspace } from '@/lib/workspaceProvider';
import { scopedFileSearch } from '@/lib/fileSearch';
import { navigationFor, secondaryNavigation } from '@/lib/dashboardNavigation';
import { activitySources, editorReturnKey, checkedWork, checkedUsage, collectActivityPages, isLearningTool, nextActivityPage, homeScope, homeStorageKey, loadActivity } from '@/lib/homeActivity';

export function useHomeActivity({ personId, workspaceId, role, locale }) {
  const computerMode = computerWorkspace();
  const scope = homeScope(personId, workspaceId, role);
  const queryClient = useQueryClient();
  const fileSearch = scopedFileSearch(queryClient, scope);
  const editor = queryClient.getQueryData(editorReturnKey({ personId, workspaceId, role }));
  const tools = useMemo(() => [...navigationFor(role, locale), ...secondaryNavigation(role, locale)]
    .filter(row => isLearningTool(row.key)).map(row => ({ ...row, available: true })), [role, locale]);
  const queryKey = ['account', personId, 'home-activity', workspaceId, role];
  const enabled = Boolean(personId && workspaceId && role);
  const clients = useMemo(() => {
    const options = { getAccountId: () => personId, workspaceId };
    return { apps: createWorkspaceAppsClient(options), files: createWorkspaceFilesClient(options) };
  }, [personId, workspaceId]);
  const shared = { enabled, retry: false, gcTime: 0, staleTime: 0, refetchOnWindowFocus: true };
  const history = useInfiniteQuery({
    ...shared, queryKey, initialPageParam: undefined, getNextPageParam: nextActivityPage, select: collectActivityPages,
    queryFn: ({ signal, pageParam }) => loadActivity(clients.apps, { limit: 50, after: pageParam }, signal),
    refetchInterval: query => query.state.error || query.state.data?.pages[0]?.legacy ? false : 15000,
  });
  const storage = useQuery({
    ...shared, queryKey: homeStorageKey({ personId, workspaceId, role }),
    queryFn: async ({ signal }) => {
      const result = await clients.files.list({ view: 'storage', type: 'file', sort: 'size' }, signal);
      const usage = checkedUsage(result.usage);
      if (!usage) throw Error('Storage usage unavailable');
      if (result.storageLocation && !['hosted', 'computer'].includes(result.storageLocation)) throw Error('Unknown storage location');
      if (computerMode && !nativeFileQuery({ data: result, isSuccess: true }, true)) throw Error('Unknown storage location');
      return result.storageLocation === 'computer'
        ? { ...usage, computer: true, storageLocation: 'computer', workspaceApps: computerMode && result.workspaceApps === true }
        : usage;
    },
  });
  // A machine-local File instance has a separate history. Keep hosted editor
  // activity visible without sending local titles or queries to that service.
  const computer = Boolean(enabled && !computerMode && storage.isSuccess && !storage.isPaused && storage.data?.computer);
  const localHistory = useInfiniteQuery({
    ...shared, enabled: computer, queryKey: [...queryKey, 'computer'], initialPageParam: undefined,
    getNextPageParam: nextActivityPage, select: collectActivityPages, refetchInterval: 15000,
    queryFn: async ({ signal, pageParam }) => {
      const page = await clients.apps.computerActivity({ limit: 50, after: pageParam }, signal);
      return { items: checkedWork(page.items), hasMore: page.hasMore };
    },
  });
  const blocked = [history, storage, ...(computer ? [localHistory] : [])].some(query => [401, 403, 409].includes(query.error?.status) ||
    ['file_unavailable', 'workspace_unavailable'].includes(query.error?.code));
  return {
    scope, role, locale, queryKey, fileSearch, tools, client: clients.apps, enabled: enabled && !blocked,
    hostedFiles: enabled && !blocked && nativeFileQuery(storage, computerMode),
    history, storage, localHistory: computer && !blocked ? localHistory : null,
    rows: activitySources({ history, storage, localHistory, blocked, editor, computerMode }),
    usage: storage.isError || storage.isPaused || blocked ? null : storage.data,
    state: { connect: { scope, pathname: '/dashboard/home', search: '' } },
  };
}
