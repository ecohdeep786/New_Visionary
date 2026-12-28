import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/lib/AuthContext';
import { useWorkspace } from '@/hooks/useWorkspace';
import { readExploreChecks, recordExploreCheck, summarizeExploreChecks } from '@/lib/exploreChecks';

export function useExploreChecks() {
  const { account } = useAuth();
  const { active } = useWorkspace();
  const accountId = account?.id;
  const workspaceId = active?.id;
  const [items, setItems] = useState(() => readExploreChecks(accountId, workspaceId));

  useEffect(() => {
    if (!accountId || !workspaceId) {
      setItems([]);
      return undefined;
    }
    const load = () => setItems(readExploreChecks(accountId, workspaceId));
    load();
    const reload = () => load();
    window.addEventListener('visionary:explore-check', reload);
    window.addEventListener('storage', reload);
    window.addEventListener('focus', reload);
    return () => {
      window.removeEventListener('visionary:explore-check', reload);
      window.removeEventListener('storage', reload);
      window.removeEventListener('focus', reload);
    };
  }, [accountId, workspaceId]);

  const record = useCallback((attempt) => {
    if (!accountId || !workspaceId) return false;
    const next = recordExploreCheck(accountId, workspaceId, attempt);
    if (!next) return false;
    setItems(next);
    return true;
  }, [accountId, workspaceId]);

  const summary = useMemo(() => summarizeExploreChecks(items), [items]);
  return { items, summary, record };
}
