import { useEffect, useRef, useState } from 'react';
import { sameProjectView } from '@/services/projectPositionClient';

export function useProjectPosition(client, projectId, activityId, initialPosition) {
  const [current, setCurrent] = useState(initialPosition);
  const [state, setState] = useState(initialPosition === undefined ? 'loading' : 'ready');
  const [attempt, setAttempt] = useState(0);
  const pending = useRef(null);
  const saving = useRef(false);

  useEffect(() => {
    if (!client || (attempt === 0 && initialPosition !== undefined)) return;
    const read = new AbortController();
    client.read(projectId, activityId, read.signal).then(position => {
      if (read.signal.aborted) return;
      setCurrent(position);
      setState('ready');
    }).catch(() => {
      if (!read.signal.aborted) setState('unavailable');
    });
    return () => read.abort();
  }, [client, projectId, activityId, attempt, initialPosition]);

  function reload() {
    pending.current = null;
    setState('loading');
    setAttempt(value => value + 1);
  }

  async function save(view, content) {
    if (!client || saving.current || current === undefined || current?.open === false) return;
    if (!pending.current && !content && current?.revision > 1 && sameProjectView(current, view)) {
      setState('saved');
      return;
    }
    saving.current = true;
    setState('saving');
    const change = pending.current ?? { ...view, content, ensureId: crypto.randomUUID(), commandId: crypto.randomUUID(), base: current };
    pending.current = change;
    try {
      if (!change.base) {
        const initial = await client.ensure(projectId, change.ensureId);
        if (!initial.open || initial.revision !== 1) throw Object.assign(new Error('Position changed.'), { status: 409 });
        change.base = initial;
      }
      const saved = await client.save(projectId, change.base, change);
      pending.current = null;
      setCurrent(saved);
      setState('saved');
    } catch (error) {
      if (error.status === 409) {
        pending.current = null;
        setState('conflict');
      } else if ([401, 403, 404].includes(error.status)) {
        pending.current = null;
        setState('unavailable');
      } else {
        setState('retry');
      }
    } finally {
      saving.current = false;
    }
  }

  return { current, state, reload, save };
}
