import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { classroomLive3d } from '@/services/classroomLive3d';

// A same-class tab transition replaces the detail panel while it loads. Keep
// one subscription at the route boundary without re-rendering the whole page
// on every camera sample. Switching class/account still releases the socket.
export function useClassroomConnection({ scope, classId, enabled }) {
  const { personId, workspaceId, role } = scope;
  const client = useMemo(() => classroomLive3d({
    scope: { personId, workspaceId, role }, classId, getProfile: () => firebaseAuth.currentProfile(),
  }), [personId, workspaceId, role, classId]);
  useEffect(() => {
    if (!enabled) return;
    const unsubscribe = client.subscribe(() => {});
    const restore = event => { if (event.persisted) client.retry(); };
    window.addEventListener('online', client.retry);
    window.addEventListener('pagehide', client.leave);
    window.addEventListener('pageshow', restore);
    return () => {
      unsubscribe();
      window.removeEventListener('online', client.retry);
      window.removeEventListener('pagehide', client.leave);
      window.removeEventListener('pageshow', restore);
    };
  }, [client, enabled]);
  return client;
}

export function useClassroomLive3d(client) {
  const view = useSyncExternalStore(client.subscribe, client.snapshot, client.snapshot);
  const { start, move, end, retry } = client;
  return { ...view, start, move, end, retry };
}
