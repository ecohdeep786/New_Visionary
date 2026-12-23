import { useEffect, useState } from 'react';

// Wait for hydration to calculate a countdown. A time-based first render
// would differ between the server and the user's device.
export function useRetryDelay(retryAt) {
  const [time, setTime] = useState(null);
  useEffect(() => {
    if (!retryAt) return;
    let timer;
    function update() {
      const now = Date.now();
      setTime(now);
      if (now < retryAt) timer = setTimeout(update, Math.min(1000, retryAt - now));
    }
    update();
    return () => clearTimeout(timer);
  }, [retryAt]);
  const seconds = retryAt && time ? Math.max(0, Math.ceil((retryAt - time) / 1000)) : 0;
  return { waiting: Boolean(retryAt && (time === null || seconds > 0)), seconds };
}
