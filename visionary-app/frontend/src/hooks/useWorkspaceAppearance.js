import { useSyncExternalStore } from 'react';

const query = '(prefers-color-scheme: dark)';
function subscribe(update) {
  const system = window.matchMedia(query);
  system.addEventListener('change', update);
  return () => system.removeEventListener('change', update);
}
const systemDark = () => window.matchMedia(query).matches;
const serverSystemDark = () => false;

export function useWorkspaceAppearance(theme = 'system') {
  const prefersDark = useSyncExternalStore(subscribe, systemDark, serverSystemDark);
  return { 'data-appearance': theme, 'data-dark': theme === 'dark' || (theme === 'system' && prefersDark) ? 'true' : undefined };
}
