import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { privateRead } from '../lib/privateRead.js';
import { orgPeopleKey } from '../services/organizationClient.js';

const denied = error => [401, 403, 404].includes(error?.status);
const recheck = query => query.state.error?.retryAt > Date.now() ? false : 'always';

export function rosterOptions(uid, workspace, view, directory) {
  return {
    queryKey: orgPeopleKey(uid, workspace, view),
    queryFn: privateRead(denied, ({ signal }) => directory.people(view, signal)),
    retry: false, retryOnMount: false, gcTime: 0, staleTime: 0, structuralSharing: false,
    refetchOnMount: recheck, refetchOnWindowFocus: recheck, refetchOnReconnect: recheck,
  };
}

// An event may arrive after the observer's last render. Check the exact row
// against the live query state before handing a decision to the server.
export function currentMember(cache, key, member) {
  const state = cache.getQueryState(key);
  return state?.status === 'success' && state.fetchStatus === 'idle' && !!state.data?.entries.includes(member);
}

export function addCurrentMember(member, blocked, isCurrent, add) {
  if (!member || blocked || !isCurrent(member)) return false;
  void add(member.id);
  return true;
}

export function useOrganizationPeople(uid, workspace, view, directory) {
  const cache = useQueryClient();
  const options = rosterOptions(uid, workspace, view, directory);
  const query = useQuery(options);
  const people = query.isSuccess && query.fetchStatus === 'idle' ? query.data : null;
  return { query, people, isCurrent: member => !!people && currentMember(cache, options.queryKey, member) };
}

export function useMemberRemoval({ client, cache, personId, workspaceId, view, query, people, isCurrent }) {
  const [command, setCommand] = useState(null);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState(null);
  const [removed, setRemoved] = useState(null);
  const operation = useRef(null);
  const active = useRef(null);
  const samePage = command && command.role === view.role && command.after === view.after;
  const member = samePage && people?.entries.find(row =>
    row.id === command.id && row.membershipRevision === command.revision);

  function clearReview() {
    active.current = null;
    setCommand(null);
  }

  useEffect(() => {
    setRemoving(false);
    setRemoved(null);
    setError(null);
    return () => {
      active.current = null;
      operation.current?.abort();
      operation.current = null;
    };
  }, [personId, workspaceId, view.role, view.after]);
  useEffect(() => {
    if (query.isError || query.isPaused) setRemoved(null);
    if (!command) return;
    if (!samePage || denied(query.error)) {
      clearReview();
      setRemoving(false);
      setError(null);
    } else if (people && !member && !removing) {
      clearReview();
      setError('changed');
    }
  }, [command, member, people, query.error, query.isError, query.isPaused, removing, samePage]);

  function changeReview(row) {
    if (operation.current || (row && (!row.membershipRevision || !isCurrent(row)))) return;
    const next = row && { ...view, id: row.id, revision: row.membershipRevision, commandId: crypto.randomUUID() };
    active.current = next;
    setCommand(next);
    setError(null);
    setRemoved(null);
  }

  async function confirmRemoval() {
    if (!member || active.current !== command || operation.current || !isCurrent(member)) return;
    const controller = new AbortController();
    operation.current = controller;
    setRemoving(true);
    setError(null);
    const scope = ['account', personId, 'organization', workspaceId];
    try {
      await client.revokeMember(member, command.commandId, controller.signal);
      if (controller.signal.aborted) return;
      if (active.current === command) {
        clearReview();
        setRemoved(member);
      }
      await cache.invalidateQueries({ queryKey: scope });
    } catch (failure) {
      if (controller.signal.aborted || active.current !== command) return;
      if (denied(failure) || [400, 409].includes(failure?.status)) {
        clearReview();
        setError('changed');
        void cache.invalidateQueries({ queryKey: [...scope, 'people'] });
      } else setError('retry');
    } finally {
      if (operation.current === controller) operation.current = null;
      if (!controller.signal.aborted) setRemoving(false);
    }
  }
  return { member, removing, error, removed, changeReview, confirmRemoval };
}
