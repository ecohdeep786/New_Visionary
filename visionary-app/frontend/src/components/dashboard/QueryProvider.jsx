import { useEffect, useState } from 'react';
import { IsRestoringProvider, QueryClientProvider } from '@tanstack/react-query';
import { createQueryClient, queryClientInstance } from '@/lib/queryClientSetup';
import { useAuth } from '@/lib/AuthContext';

/* QueryProvider — mounts the shared query client around the dashboard shell.
 * The @tanstack modules are static imports of this module, which DashboardLayout
 * (already a lazy route chunk) pulls in, so the engine loads alongside the
 * dashboard chunk instead of riding the entry graph. Until the client resolves
 * the shell chrome still paints; the outlet content appears one microtask later.
 * Workspace changes invalidate the cache here — this component owns the client
 * (the listener previously lived in DashboardLayout via useQueryClient). */
export default function QueryProvider({ children }) {
  const { serverSession } = useAuth();
  const [restoring, setRestoring] = useState(Boolean(serverSession));
  useEffect(() => { setRestoring(false); }, []);
  const [client] = useState(() => {
    const current = queryClientInstance ?? createQueryClient();
    for (const entry of serverSession?.queries ?? []) {
      if (entry.key[1] === serverSession.account.id && !current.getQueryState(entry.key)) {
        if (entry.error) {
          const query = current.getQueryCache().build(current, { queryKey: entry.key });
          query.setState({ status: 'error', error: Object.assign(Error('Account data could not be loaded.'), entry.error),
            errorUpdatedAt: Date.now(), errorUpdateCount: 1 });
        } else current.setQueryData(entry.key, entry.data);
      }
    }
    return current;
  });
  useEffect(() => {
    if (!client) return undefined;
    const invalidate = () => { client.invalidateQueries(); };
    window.addEventListener('visionary:workspace-change', invalidate);
    window.addEventListener('storage', invalidate);
    return () => {
      window.removeEventListener('visionary:workspace-change', invalidate);
      window.removeEventListener('storage', invalidate);
    };
  }, [client]);
  return <QueryClientProvider client={client}><IsRestoringProvider value={restoring}>{children}</IsRestoringProvider></QueryClientProvider>;
}
