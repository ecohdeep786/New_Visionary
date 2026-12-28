import { startTransition, useEffect, useState } from 'react';

const query = '(prefers-color-scheme: dark)';

export function useWorkspaceAppearance(theme = 'system') {
  const [prefersDark, setPrefersDark] = useState(false);
  useEffect(() => {
    if (theme !== 'system') return;
    const system = window.matchMedia(query);
    // Let the server-rendered route finish hydrating before applying a system
    // preference that the server couldn't observe. Explicit themes are immediate.
    const sync = () => startTransition(() => setPrefersDark(system.matches));
    system.addEventListener('change', sync);
    sync();
    return () => system.removeEventListener('change', sync);
  }, [theme]);
  return { 'data-appearance': theme, 'data-dark': theme === 'dark' || (theme === 'system' && prefersDark) ? 'true' : undefined };
}
