import { useEffect, useRef, useState } from 'react';

// Extra rows belong to the first page that authorized them. On refresh, keep
// the number of pages the learner opened, never their old contents or cursors.
export function useClassroomPages(first, classId, client, field) {
  const [loaded, setLoaded] = useState(null);
  const session = useRef(null);
  const depth = useRef(0);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const read = field === 'assignments' ? client.detail : client.classLibrary;
    const current = { first, classId, client, field, rows: [], after: first.nextAfter, count: 0 };
    const publish = (busy, notice = '') => {
      if (!signal.aborted) setLoaded({ ...current, busy, notice });
    };
    let running = false;
    async function append(limit) {
      if (signal.aborted || running || !current.after) return;
      running = true;
      publish(true);
      try {
        for (let n = 0; n < limit && current.after; n++) {
          const page = await read(classId, current.after, signal);
          if (signal.aborted) return;
          current.rows = [...current.rows, ...page[field]];
          current.after = page.nextAfter;
          current.count++;
        }
        publish(false);
      } catch (error) {
        if ([401, 403, 404, 409, 410].includes(error?.status)) {
          current.rows = [];
          current.after = first.nextAfter;
          current.count = 0;
        }
        publish(false, 'The classroom could not be loaded.');
      } finally {
        if (!signal.aborted) depth.current = current.count;
        running = false;
      }
    }
    session.current = { first, append };
    if (!first.nextAfter) depth.current = 0;
    else if (depth.current) void append(depth.current);
    return () => { controller.abort(); session.current = null; };
  }, [first, classId, client, field]);

  const page = loaded?.first === first && loaded.client === client && loaded.classId === classId && loaded.field === field
    ? loaded : null;
  return {
    items: page ? [...first[field], ...page.rows] : first[field],
    after: page ? page.after : first.nextAfter,
    action: { busy: Boolean(page?.busy), notice: page?.notice },
    more: () => session.current?.first === first && session.current.append(1),
  };
}
