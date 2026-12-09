import { useRef, useState } from 'react';

export function useCareerAction() {
  const attempt = useRef(null);
  const busy = useRef(false);
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState(null);
  async function run(key, execute) {
    if (busy.current) return;
    busy.current = true;
    if (attempt.current?.key !== key) attempt.current = { key, id: crypto.randomUUID() };
    setPending(true);
    setProblem(null);
    try {
      await execute(attempt.current.id);
      attempt.current = null;
    } catch (failure) {
      if ([400, 401, 403, 404, 409].includes(failure?.status)) attempt.current = null;
      const notice = failure?.code === 'portfolio_pin_changed' ? 'Preview the selected revision again before sharing.'
        : failure?.status === 409 ? 'Your saved work changed. Refresh and try again.'
        : failure?.code === 'portfolio_unavailable' ? 'This recipient or portfolio link is unavailable.'
        : 'The change could not be confirmed. Try again.';
      setProblem({ notice, requestId: failure?.requestId });
    } finally {
      busy.current = false;
      setPending(false);
    }
  }
  return { pending, notice: problem?.notice ?? null, requestId: problem?.requestId, run };
}
