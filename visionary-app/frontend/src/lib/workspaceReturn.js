// Tab and history restoration can leave an authenticated view in memory
// after membership or publication has changed. Ignore ordinary window focus.
export function watchWorkspaceReturn(refresh) {
  const visible = () => { if (document.visibilityState === 'visible') refresh(); };
  const restored = event => { if (event.persisted) refresh(); };
  document.addEventListener('visibilitychange', visible);
  window.addEventListener('online', refresh);
  window.addEventListener('pageshow', restored);
  return () => {
    document.removeEventListener('visibilitychange', visible);
    window.removeEventListener('online', refresh);
    window.removeEventListener('pageshow', restored);
  };
}
