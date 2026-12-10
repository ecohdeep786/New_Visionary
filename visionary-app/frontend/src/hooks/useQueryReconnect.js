import { useCallback, useEffect, useState } from 'react';
import { onlineManager } from '@tanstack/react-query';

export function useQueryReconnect(refetch, enabled = true) {
  const [connection, setConnection] = useState({ online: true, version: 0, verified: 0 });
  useEffect(() => {
    const update = online => setConnection(current => current.online === online ? current
      : { ...current, online, version: current.version + Number(!online) });
    const unsubscribe = onlineManager.subscribe(update);
    update(onlineManager.isOnline());
    return unsubscribe;
  }, []);

  const { online, version, verified } = connection;
  const rechecking = version !== verified;
  const refresh = useCallback(async () => {
    if (!onlineManager.isOnline()) return null;
    try {
      const result = await refetch({ throwOnError: true });
      if (result.isSuccess && !result.isPaused) {
        setConnection(current => current.online && current.version === version && current.verified !== version
          ? { ...current, verified: version } : current);
      }
      return result;
    } catch {
      return null;
    }
  }, [refetch, version]);

  useEffect(() => {
    if (enabled && online && rechecking) void refresh();
  }, [enabled, online, rechecking, refresh]);

  return { offline: !online, rechecking, refresh };
}
