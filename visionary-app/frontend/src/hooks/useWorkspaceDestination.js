import { createContext, useContext, useSyncExternalStore } from 'react';

export const NavigationRouter = createContext(null);
const idle = () => () => {};
const serverPath = () => null;

// Only a confirmed path transition replaces the old page. In-place searches,
// draft edits and blocked navigation keep their content and focus.
export function useWorkspaceDestination(pathname) {
  const router = useContext(NavigationRouter);
  return useSyncExternalStore(
    router?.subscribe ?? idle,
    () => {
      const next = router?.state.location.pathname;
      // The client and server snapshots must both be idle on first render.
      // A redundant initial update interrupts nested route hydration.
      return next !== pathname && next?.startsWith('/dashboard/') ? next : null;
    },
    serverPath,
  );
}
