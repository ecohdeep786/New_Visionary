import { useCallback, useEffect, useRef, useState } from 'react';

const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);
const pixels = value => Math.min(1000000, Math.max(0, Math.round(value)));
const top = node => node.getBoundingClientRect().top + node.clientTop;
const emptyReading = { anchor: null, offset: 0 };
const matchesHistory = (saved, scope) => saved && ['q', 'filter', 'archived', 'after'].every(key => saved[key] === scope[key]);

function useScrollPosition(key, ready, restore, capture) {
  const ref = useRef(null);
  const attached = useRef(null);
  const restoring = useRef(false);
  useEffect(() => {
    const node = ref.current;
    if (!ready || !node || attached.current?.node === node && attached.current.key === key) return;
    attached.current = { node, key };
    restoring.current = true;
    restore(node);
    const frame = requestAnimationFrame(() => { restoring.current = false; });
    return () => {
      cancelAnimationFrame(frame);
      restoring.current = false;
    };
  }, [key, ready, restore]);
  return { ref, onScroll: event => { if (!restoring.current) capture(event.currentTarget); } };
}

export function useGuideReadingPosition(scope, saved, historyReady, threadReady) {
  const { id, before, q, filter, archived, after } = scope;
  const historyKey = JSON.stringify([q, filter, archived, after]);
  const threadKey = JSON.stringify([id, before]);
  const [list, setList] = useState(null);
  const [reading, setReading] = useState(null);
  const [model, setModel] = useState(null);
  const listScroll = list?.key === historyKey ? list.offset : matchesHistory(saved, scope) ? saved.listScroll : 0;
  const read = reading?.key === threadKey ? reading.position
    : saved && saved.conversationId === id && saved.before === before ? saved : emptyReading;
  const { anchor, offset } = read;
  const modelView = model && model.id === id ? model.view : saved && saved.conversationId === id ? saved.modelView : undefined;
  const restoreList = useCallback(element => { element.scrollTop = listScroll; }, [listScroll]);
  const restoreThread = useCallback(element => {
    const message = anchor === null ? null : element.querySelector('[data-sequence="' + anchor + '"]');
    element.scrollTop = message ? element.scrollTop + message.getBoundingClientRect().top - top(element) + offset : 0;
  }, [anchor, offset]);
  const history = useScrollPosition(historyKey, historyReady, restoreList, element => {
    const value = pixels(element.scrollTop);
    setList(prior => prior?.key === historyKey && prior.offset === value ? prior : { key: historyKey, offset: value });
  });
  const thread = useScrollPosition(threadKey, threadReady, restoreThread, element => {
    const edge = top(element);
    const message = [...element.children].find(child => child.getBoundingClientRect().bottom > edge);
    const position = message ? { anchor: Number(message.dataset.sequence), offset: pixels(edge - message.getBoundingClientRect().top) }
      : emptyReading;
    setReading(prior => prior?.key === threadKey && same(prior.position, position) ? prior : { key: threadKey, position });
  });
  return { history, thread, modelView, changeModel: view => setModel({ id, view }),
    position: { q, filter, archived, after, conversationId: id ?? null, before,
      anchor, offset, listScroll, ...(modelView && { modelView }) } };
}

export function useSaveGuideView(client, stored, position, ready) {
  const [confirmed, setConfirmed] = useState(null);
  const [phase, setPhase] = useState('idle');
  const attempt = useRef(null);
  const operation = useRef(null);
  useEffect(() => {
    if (stored) setConfirmed(prior => prior ?? stored);
  }, [stored]);
  useEffect(() => () => operation.current?.abort(), []);
  const input = JSON.stringify(position);
  const dirty = confirmed !== null && !same(position, confirmed.position);
  const save = useCallback(async (retry = false) => {
    if (!ready || !confirmed || operation.current || (!attempt.current && !dirty && !retry)) return;
    const controller = new AbortController();
    operation.current = controller;
    const { signal } = controller;
    setPhase('saving');
    try {
      const base = retry && !attempt.current ? await client.readView(signal) : confirmed;
      const request = attempt.current ?? {
        commandId: crypto.randomUUID(), expectedRevision: base.revision, position: JSON.parse(input),
      };
      attempt.current = request;
      const receipt = await client.saveView(request, signal);
      const settled = await client.readView(signal);
      attempt.current = null;
      if (settled.revision !== receipt.revision || !same(settled.position, request.position)) {
        setPhase('conflict');
        return;
      }
      setConfirmed(settled);
      setPhase('idle');
    } catch (failure) {
      if (signal.aborted) return;
      if ([400, 401, 403, 404, 409].includes(failure?.status)) attempt.current = null;
      setPhase(failure?.status === 409 ? 'conflict' : 'retry');
    } finally {
      if (operation.current === controller) operation.current = null;
    }
  }, [client, confirmed, dirty, input, ready]);
  useEffect(() => {
    if (!ready || !dirty || phase !== 'idle') return;
    const timer = setTimeout(save, 500);
    return () => clearTimeout(timer);
  }, [dirty, phase, ready, save]);
  const settled = confirmed !== null && !dirty && phase === 'idle';
  return { phase, settled, saved: Boolean(confirmed?.revision && settled), retry: () => save(true) };
}
