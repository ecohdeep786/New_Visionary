import { useQuery, useQueryClient } from '@tanstack/react-query';
import { privateRead } from '../lib/privateRead.js';
import { orgPeopleKey } from '../services/organizationClient.js';

const denied = error => [401, 403, 404].includes(error?.status);
const recheck = query => query.state.error?.retryAt > Date.now() ? false : 'always';

export function rosterOptions(uid, workspace, view, directory) {
  return {
    queryKey: orgPeopleKey(uid, workspace, view),
    queryFn: privateRead(denied, ({ signal }) => directory.people(view, signal)),
    retry: false, retryOnMount: false, gcTime: 0, staleTime: 0,
    refetchOnMount: recheck, refetchOnWindowFocus: recheck, refetchOnReconnect: recheck,
  };
}

// An event may arrive after the observer's last render. Check the exact row
// against the live query state before handing a decision to the server.
export function currentMember(cache, key, member) {
  const state = cache.getQueryState(key);
  return state?.status === 'success' && state.fetchStatus === 'idle' && !!state.data?.entries.includes(member);
}

export function useOrganizationPeople(uid, workspace, view, directory) {
  const cache = useQueryClient();
  const options = rosterOptions(uid, workspace, view, directory);
  const query = useQuery(options);
  const people = query.isSuccess && query.fetchStatus === 'idle' ? query.data : null;
  return { query, people, isCurrent: member => !!people && currentMember(cache, options.queryKey, member) };
}
