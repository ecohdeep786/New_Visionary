import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { joinList, joinScopeKey, reviewSelection, sameReview } from './joinSelection.js';
import { readJoinOutcome } from './joinOutcome.js';
import { classroomBackoff } from './classroomUpdates.js';

// The roster, class overview and invitation sheet must agree on the same
// pending list. Only teacher accounts can read or approve these requests.
const joinRequestKey = (scope, classId) =>
  ['account', scope.personId, 'class-join-requests', scope.workspaceId, classId ?? null, 'pages'];

// A status check reads the same endpoint as both list observers. Respect the
// server deadline across focus changes and remounts without storing any rows.
const deadlines = new Map();
const listeners = new Set();
const subscribe = notify => {
  listeners.add(notify);
  return () => listeners.delete(notify);
};
const remaining = key => Math.max(0, (deadlines.get(key) ?? 0) - Date.now());

function rememberLimit(key, error) {
  if (error?.status !== 429) return;
  const until = Date.now() + classroomBackoff(error);
  if ((deadlines.get(key) ?? 0) >= until) return;
  deadlines.set(key, until);
  for (const notify of listeners) notify();
  function expire() {
    if (deadlines.get(key) !== until) return;
    const delay = remaining(key);
    if (delay) {
      setTimeout(expire, Math.min(delay, 2_147_483_647))?.unref?.();
      return;
    }
    deadlines.delete(key);
    for (const notify of listeners) notify();
  }
  expire();
}

export function refreshJoinRequests(queries, scope, classId) {
  if (scope.role !== 'teacher' || !scope.personId || !scope.workspaceId || !classId) return;
  if (remaining(joinScopeKey(scope, classId))) return;
  // The class detail and the paginated approval list have separate readers.
  // A throttled request already has a timer for its earliest permitted retry.
  void queries.refetchQueries({
    queryKey: joinRequestKey(scope, classId), exact: true, type: 'active',
    predicate: query => !query.state.data?.accessDenied && query.state.error?.status !== 429,
  }, { cancelRefetch: false });
}

export function joinRequestOptions(scope, client, classId) {
  const key = joinScopeKey(scope, classId);
  const canRefresh = query => !remaining(key) && !query.state.data?.accessDenied && !query.state.error;
  return {
    queryKey: joinRequestKey(scope, classId),
    enabled: scope.role === 'teacher' && Boolean(scope.personId && scope.workspaceId && classId),
    initialPageParam: null,
    queryFn: async ({ signal, pageParam }) => {
      if (remaining(key)) throw Object.assign(Error('Retry later.'), { status: 429, retryAt: deadlines.get(key) });
      let page;
      try {
        page = await client.joinRequests(classId, pageParam, signal);
      } catch (error) {
        rememberLimit(key, error);
        throw error;
      }
      if (page.classId !== classId || (page.nextAfter && page.nextAfter !== page.items.at(-1)?.enrollmentId)
        || page.items.some((item, index) => item.enrollmentId <= (page.items[index - 1]?.enrollmentId ?? pageParam ?? ''))) {
        throw Error('Invalid join requests.');
      }
      return page;
    },
    getNextPageParam: page => page.nextAfter ?? undefined,
    retry: false,
    gcTime: 0,
    staleTime: 0,
    refetchInterval: ({ state: { error, data } }) => {
      if (data?.accessDenied) return false;
      const delay = remaining(key);
      if (delay) return Math.min(delay, 2_147_483_647);
      if (!error) return 8_000;
      // Do not leave a temporary service failure on screen after approval.
      // Keep pending names hidden and approval disabled until a fresh receipt.
      if (error.status === 429) return classroomBackoff(error);
      return [408, 500, 502, 503, 504].includes(error.status) ? 8_000 : false;
    },
    refetchOnWindowFocus: query => canRefresh(query) ? 'always' : false,
    refetchOnMount: canRefresh,
    refetchOnReconnect: canRefresh,
  };
}

export function pendingStudents(scope, classId, requests) {
  return joinList(scope, classId, requests).rows;
}

const changedNotice = 'Join requests changed. Review the list again.';
const denied = error => [401, 403, 404].includes(error?.status);
const empty = scopeKey => ({ scopeKey, phase: 'select', selection: null, notice: '' });

function reloadMembership(scope, classId, queries) {
  void queries.resetQueries?.({ queryKey: joinRequestKey(scope, classId), exact: true });
  refreshClassMembership(scope, classId, queries);
}

// Only a valid receipt followed by an independent membership read confirms a
// write. A failed read after a receipt may be repeated, never the write itself.
export async function approveClassRequests({ scope, client, classId, requests, queries, commandId, review,
  signal = new AbortController().signal }) {
  if (requests.isFetching || !sameReview(review, joinList(scope, classId, requests))) throw Error('Join requests changed.');
  signal.throwIfAborted();
  let receipt;
  try {
    receipt = await client.approveJoinRequests(classId, { commandId, enrollmentIds: review.ids });
    signal.throwIfAborted();
    const outcome = await readJoinOutcome({ scope, classId, client, review, signal });
    if (outcome !== 'active') throw Object.assign(Error('Join requests changed.'), { status: 409 });
  } catch (error) {
    if (!signal.aborted && [400, 409].includes(error?.status)) reloadMembership(scope, classId, queries);
    if (receipt) throw Object.assign(Error('Check membership.', { cause: error }), {
      receiptReceived: true, status: error?.status, retryAt: error?.retryAt,
    });
    throw error;
  }
  signal.throwIfAborted();
  reloadMembership(scope, classId, queries);
  return receipt;
}

export function useJoinApproval({ scope, classId, requests, client, queries, action, onApproved }) {
  const current = joinList(scope, classId, requests);
  const { scopeKey } = current;
  const [state, setState] = useState(() => empty(scopeKey));
  const operation = useRef(null);
  const accessLost = denied(requests.error) || Boolean(requests.data?.accessDenied);
  const incompatible = accessLost || current.mode === 'readOnly';
  const retryAt = useSyncExternalStore(subscribe, () => deadlines.get(scopeKey) ?? 0, () => 0);
  useEffect(() => () => {
    operation.current?.abort();
    operation.current = null;
  }, [scopeKey, incompatible]);

  // Never let an old decision reappear if the same request returns on a later poll.
  const { phase, selection } = state;
  const deciding = phase === 'select' || phase === 'review' || phase === 'retry';
  const reviewChanged = selection && deciding && !sameReview(selection, current);
  if (state.scopeKey !== scopeKey || (incompatible && selection)) setState(empty(scopeKey));
  else if (reviewChanged) setState({ ...empty(scopeKey), notice: changedNotice });

  const waiting = state.waitFor !== undefined && requests.dataUpdatedAt === state.waitFor;
  const list = waiting && state.denied ? { ...current, mode: 'unavailable', rows: [], more: false } : current;
  const blocked = Boolean(waiting || retryAt || action.busy || action.readOnly || requests.isFetching ||
    list.mode !== 'selectable');
  const checkedIds = selection?.ids ?? [];
  const canSubmit = Boolean(selection && deciding && !blocked && !reviewChanged);
  const canCheck = phase === 'unconfirmed' && !retryAt && !requests.isFetching &&
    !action.busy && list.mode === 'selectable';

  function choose(ids) {
    if (phase !== 'select' || blocked) return;
    action.clearNotice();
    setState({ ...empty(scopeKey), selection: reviewSelection(list, ids) });
  }
  function toggle(id) {
    if (list.rows.some(row => row.enrollmentId === id)) {
      choose(checkedIds.includes(id) ? checkedIds.filter(value => value !== id) : [...checkedIds, id]);
    }
  }
  function toggleShown() {
    choose(checkedIds.length === list.rows.length ? [] : list.rows.map(row => row.enrollmentId));
  }
  function back() {
    if (phase === 'review') setState({ ...empty(scopeKey), selection });
  }
  function cancel() {
    if (operation.current) return;
    action.clearNotice();
    setState(empty(scopeKey));
  }
  function complete() {
    setState({ ...empty(scopeKey), notice: 'Class membership confirmed.' });
    onApproved?.();
  }
  function failed(error, decision) {
    if (denied(error) || [400, 409].includes(error?.status)) {
      if (denied(error)) {
        const queryKey = joinRequestKey(scope, classId);
        // Removing an observed query alone leaves its observers holding names.
        void queries.cancelQueries?.({ queryKey, exact: true }, { revert: false });
        queries.setQueryData?.(queryKey, { pages: [], pageParams: [], accessDenied: true });
        queries.removeQueries({ queryKey, exact: true, type: 'inactive' });
      }
      const notice = denied(error) ? 'Join requests are unavailable.' : error.status === 400
        ? 'We couldn’t approve the request. Review the list or contact support.' : changedNotice;
      setState({ ...empty(scopeKey), waitFor: requests.dataUpdatedAt, denied: denied(error), notice });
      return;
    }
    rememberLimit(scopeKey, error);
    setState({ ...decision, phase: 'unconfirmed',
      receiptReceived: Boolean(decision.receiptReceived || error?.receiptReceived),
      notice: 'Check whether these students joined before trying again.' });
  }

  async function submit() {
    if (!canSubmit || operation.current) return;
    if (phase === 'select') {
      action.clearNotice();
      setState({ ...state, phase: 'review', key: crypto.randomUUID(), notice: '' });
      return;
    }
    await action.run(state.key, async commandId => {
      const controller = new AbortController();
      operation.current = controller;
      // Other parent actions may have used the shared command hook since the
      // uncertain response. Keep the original ID with this decision in memory.
      const decision = { ...state, commandId: state.commandId ?? commandId };
      setState({ ...decision, phase: 'sending', notice: '' });
      try {
        await approveClassRequests({ scope, client, classId, requests, queries, commandId: decision.commandId,
          review: selection, signal: controller.signal });
        if (!controller.signal.aborted) complete();
      } catch (error) {
        if (!controller.signal.aborted) failed(error, decision);
      } finally {
        if (operation.current === controller) operation.current = null;
      }
    });
  }

  async function check() {
    if (!canCheck || operation.current) return;
    const controller = new AbortController();
    operation.current = controller;
    setState({ ...state, phase: 'checking', notice: '' });
    try {
      const outcome = await readJoinOutcome({ scope, classId, client, review: selection, signal: controller.signal });
      if (controller.signal.aborted) return;
      if (outcome === 'pending' && !state.receiptReceived && sameReview(selection, list)) {
        setState({ ...state, phase: 'retry', notice: 'Still waiting for approval.' });
        return;
      }
      reloadMembership(scope, classId, queries);
      if (outcome === 'active') complete();
      else failed({ status: 409 }, state);
    } catch (error) {
      if (!controller.signal.aborted) failed(error, state);
    } finally {
      if (operation.current === controller) operation.current = null;
    }
  }
  const notice = accessLost ? 'Join requests are unavailable.' : state.notice;
  return { list, checkedIds, review: phase === 'select' ? null : selection, phase, notice,
    canSubmit, canCheck, blocked, toggle, toggleShown, submit, back, cancel, check };
}

export function refreshClassMembership(scope, classId, queries) {
  const prefix = ['account', scope.personId];
  for (const key of [
    ['class-join-requests', scope.workspaceId, classId],
    ['class-roster-preview', scope.workspaceId, classId],
    ['classroom-home', scope.workspaceId, scope.role],
    ['classroom-home-class', scope.workspaceId, classId],
    ['classroom-home-insights', scope.workspaceId],
  ]) void queries.invalidateQueries({ queryKey: [...prefix, ...key] });
  window.dispatchEvent(new Event('visionary:classroom-changed'));
}
