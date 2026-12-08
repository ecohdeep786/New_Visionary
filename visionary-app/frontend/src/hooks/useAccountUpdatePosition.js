import { useCallback, useEffect, useRef, useState } from 'react';

const scroll = node => Math.min(1000000, Math.max(0, Math.round(node.scrollTop)));

export function useAccountUpdatePosition(client, surface, saved, page) {
  const box = useRef(null);
  const attempt = useRef(null);
  const writing = useRef(false);
  const active = useRef(false);
  const matching = Object.entries(page).every(([key, value]) => value === saved.position[key]);
  const initialScroll = useRef(matching ? saved.position.scrollTop : 0);
  const [scrollTop, setScrollTop] = useState(initialScroll.current);
  const [confirmed, setConfirmed] = useState(saved);
  const [failure, setFailure] = useState(null);
  const intent = JSON.stringify({ ...page, scrollTop });
  const dirty = Object.entries(page).some(([key, value]) => value !== confirmed.position[key]) || scrollTop !== confirmed.position.scrollTop;

  useEffect(() => {
    active.current = true;
    if (box.current) box.current.scrollTop = initialScroll.current;
    return () => { active.current = false; };
  }, []);

  const persist = useCallback(async (retry = false) => {
    if (writing.current || !dirty && !attempt.current) return;
    const base = retry && !attempt.current ? saved : confirmed;
    const pending = attempt.current ?? { commandId: crypto.randomUUID(), expectedRevision: base.revision, position: JSON.parse(intent) };
    attempt.current = pending;
    writing.current = true;
    try {
      const receipt = await client.savePosition(surface, pending);
      attempt.current = null;
      if (active.current) {
        setConfirmed({ revision: receipt.revision, position: pending.position });
        setFailure(null);
      }
    } catch (error) {
      if ([400, 401, 403, 404, 409].includes(error?.status)) attempt.current = null;
      if (active.current) setFailure(error);
    } finally {
      writing.current = false;
    }
  }, [client, confirmed, dirty, intent, saved, surface]);

  useEffect(() => {
    if (!dirty || failure) return;
    const timer = setTimeout(persist, 450);
    return () => clearTimeout(timer);
  }, [dirty, failure, persist]);

  return { box, onScroll: event => setScrollTop(scroll(event.currentTarget)), failure, retry: () => persist(true) };
}
