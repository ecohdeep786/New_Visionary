import { flushWrites } from './editorWrites.js';

// Save title changes and edits through the same queue. A rename can complete
// after another keystroke, so always read the body again on the next pass.
export function flushAuthoring({ saving, pendingTitle, current, committed, writable, blocked, rename, persist }) {
  if (blocked.current) return Promise.resolve(false);
  const dirty = () => pendingTitle.current !== null ||
    (current.current && JSON.stringify(current.current) !== committed.current);
  return flushWrites(saving, dirty, async () => {
    if (blocked.current || !writable.current) return false;
    // A failed metadata rename must not prevent an independent body edit
    // from saving. Persist the body first, then merge the confirmed title.
    if (current.current && JSON.stringify(current.current) !== committed.current) return persist(current.current);
    const request = pendingTitle.current;
    if (!request) return true;
    const ok = await rename(request.name);
    // Do not clear a newer blur that arrived while this title was saving.
    if (request === pendingTitle.current && ok) pendingTitle.current = null;
    return ok;
  });
}
