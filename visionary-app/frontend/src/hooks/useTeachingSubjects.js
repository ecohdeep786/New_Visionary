import { useSyncExternalStore } from 'react';
import { onlineManager, useQuery } from '@tanstack/react-query';
import { useAuth } from '@/lib/AuthContext';
import { denied as blocked, lessonRetryAt, readTeachingLinks, teachingClasses, teachingSubjects } from '@/lib/teachingSubjects';
import { preparationListKey } from '@/services/classroomClient';
import { useClassroomHome } from './useClassroomHome';
import { useClassroomClient } from './useClassroomClient';
import { useWorkspace } from './useWorkspace';

const subscribe = notify => onlineManager.subscribe(notify);
const online = () => onlineManager.isOnline();
const serverOnline = () => true;
// Keep confirmed rows in place during a background refresh so the focused
// link cannot disappear. Errors, revoked access and offline state still win.
const ready = query => query.isSuccess && !query.isPaused && !query.error;
const canRetry = query => {
  const error = query.state?.error || query.error;
  return !blocked(error) && !(error?.retryAt > Date.now());
};
const options = {
  gcTime: 0, staleTime: 30_000, retry: false, retryOnMount: false,
  refetchOnWindowFocus: canRetry, refetchOnReconnect: canRetry,
};

// Teacher Home passes its observers directly. The standalone library uses
// the same account/workspace keys without adding a second Home polling loop.
export function useTeachingSubjects(scope, existingHome, existingLessons) {
  const { personId, workspaceId, role } = scope;
  const { account } = useAuth();
  const { active, ctx, stale } = useWorkspace();
  const connected = useSyncExternalStore(subscribe, online, serverOnline);
  const authorized = Boolean(connected && !stale && personId && workspaceId && role === 'teacher' &&
    account?.identity === role && account.id === personId && active?.id === workspaceId &&
    ctx?.personId === personId && ctx.workspaceId === workspaceId && ctx.role === role);
  const ownHome = useClassroomHome(authorized && !existingHome ? scope : { personId: null, workspaceId: null, role: null });
  const home = existingHome || ownHome;
  const client = useClassroomClient(scope);
  const ownLessons = useQuery({
    ...options,
    queryKey: preparationListKey(personId, workspaceId, null),
    queryFn: ({ signal }) => client.preparations(null, signal),
    enabled: authorized && !existingLessons,
  });
  const lessons = existingLessons || ownLessons;
  const { classes, insights } = home;
  const verified = query => authorized && ready(query) && query.data?.uid === personId &&
    query.data.workspaceId === workspaceId && query.data.role === role;
  const permitted = authorized && ![classes, insights, lessons].some(query => blocked(query.error)) &&
    !home.rows.some(row => blocked(row.error));
  const list = permitted && verified(classes) ? classes.data : null;
  const preparations = permitted && verified(lessons) ? lessons.data : null;
  const rooms = teachingClasses(list?.items || [], home.rows, verified(insights) ? insights.data.items : []);
  const pending = authorized && (home.pending || lessons.isPending || (classes.isFetching && !list) ||
    (lessons.isFetching && !preparations));
  const enabled = permitted && !pending && Boolean(list?.nextAfter || preparations?.items.length ||
    preparations?.nextAfter || rooms.some(room => room.published.length));
  const links = useQuery({
    ...options,
    enabled,
    queryKey: ['account', personId, 'teaching-subjects', workspaceId, role,
      list?.nextAfter, rooms.map(room => [room.classId, room.published]),
      preparations?.nextAfter, preparations?.items.map(item => [item.id, item.revision, item.updatedAt])],
    queryFn: ({ signal }) => readTeachingLinks(client, { rooms, classAfter: list?.nextAfter, preparations }, signal),
  });
  const access = permitted && (!enabled || !blocked(links.error));
  const data = enabled && ready(links) ? links.data : undefined;
  const preferences = access && active.isPersonal && active.role === 'OWNER' && Array.isArray(account.teacher_subjects)
    ? account.teacher_subjects : [];
  const failed = Boolean(!access || home.failed || insights.isError || lessons.isError ||
    (enabled && links.isError) || data?.failed);
  const partial = Boolean(failed || data?.partial || home.paused || lessons.isPaused ||
    rooms.some(room => room.publishedCount === null) || (enabled && links.isPaused));
  return {
    ...teachingSubjects(access ? rooms : [], preferences, access ? data : undefined),
    pending: Boolean(access && (pending || (enabled && (links.isPending || links.isFetching && !data)))),
    partial, failed,
    retryAt: lessonRetryAt(home, lessons, enabled && links, data),
    retry: !access ? null : async () => {
      if (data?.retryAt > Date.now()) return;
      const reads = [];
      if (home.failed || insights.isError) reads.push(home.refetch());
      if (canRetry(lessons) && (lessons.isError || data?.failed)) reads.push(lessons.refetch());
      if (enabled && canRetry(links) && (links.isError || data?.failed)) reads.push(links.refetch());
      await Promise.all(reads);
    },
  };
}
