import { useCallback, useEffect, useRef, useState } from 'react';

const scroll = node => Math.min(1000000, Math.max(0, Math.round(node.scrollTop)));

function messagePosition(box) {
  const top = box.getBoundingClientRect().top + box.clientTop;
  const messages = [...box.querySelectorAll('[data-support-message]')];
  for (const message of messages) {
    const bounds = message.getBoundingClientRect();
    if (bounds.bottom <= top || !bounds.height) continue;
    return {
      sequence: Number(message.dataset.supportMessage),
      through: Number(messages.at(-1).dataset.supportMessage),
      offsetRatio: Math.round(Math.max(0, (top - bounds.top) / bounds.height) * 10000) / 10000,
    };
  }
}

export function useAccountUpdatePosition(client, surface, saved, page, { anchor, restore = true } = {}) {
  const box = useRef(null);
  const attempt = useRef(null);
  const writing = useRef(false);
  const active = useRef(false);
  const lastScroll = useRef(null);
  const matching = Object.entries(page).every(([key, value]) => value === saved.position[key]);
  const initial = useRef({ scrollTop: matching && restore ? saved.position.scrollTop : 0, ...(anchor && { anchor }) });
  const [reading, setReading] = useState(initial.current);
  const [confirmed, setConfirmed] = useState(saved);
  const [failure, setFailure] = useState(null);
  const intent = JSON.stringify({ ...page, ...reading });
  const dirty = Object.entries(page).some(([key, value]) => value !== confirmed.position[key]) ||
    reading.scrollTop !== confirmed.position.scrollTop || reading.anchor?.sequence !== confirmed.position.anchor?.sequence ||
    reading.anchor?.through !== confirmed.position.anchor?.through || reading.anchor?.offsetRatio !== confirmed.position.anchor?.offsetRatio;

  useEffect(() => {
    active.current = true;
    const node = box.current;
    if (node) {
      const { anchor, scrollTop } = initial.current;
      const message = anchor && node.querySelector(`[data-support-message="${anchor.sequence}"]`);
      if (message) {
        const bounds = message.getBoundingClientRect();
        node.scrollTop += bounds.top - node.getBoundingClientRect().top - node.clientTop + bounds.height * anchor.offsetRatio;
      } else {
        node.scrollTop = scrollTop;
      }
      lastScroll.current = scroll(node);
      if (surface === 'support' && !anchor) {
        const first = messagePosition(node);
        if (first) setReading({ scrollTop, anchor: first });
      }
    }
    return () => { active.current = false; };
  }, [surface]);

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

  function onScroll(event) {
    const node = event.currentTarget;
    const scrollTop = scroll(node);
    if (lastScroll.current === scrollTop) return;
    lastScroll.current = scrollTop;
    const anchor = surface === 'support' ? messagePosition(node) : undefined;
    setReading({ scrollTop, ...(anchor && { anchor }) });
  }

  return { box, onScroll, failure, retry: () => persist(true) };
}
