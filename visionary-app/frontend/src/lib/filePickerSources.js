import { recentAppWork } from './recentAppWork.js';
import { assignmentFileAllowed, assignmentOriginalAllowed } from '../services/assignmentMaterials.js';

export function ownedPickerText(item, workspaceId, accountId) {
  return !!workspaceId && !!accountId && item?.kind === 'file' && item.workspaceId === workspaceId
    && item.ownerUid === accountId && item.capability === 'owner' && item.shared === false && !item.trashedAt
    && item.previewKind === 'text' && ['text/plain', 'text/csv', 'text/markdown', 'application/json'].includes(item.mimeType);
}

// Search stays in the dialog. Only an opaque page cursor goes back to File.
// Refuse mixed locations and cursor loops if a source changes mid-browse.
export function pickerPageResults(pages) {
  if (!pages?.length) return null;
  const cursors = new Set();
  const items = new Map();
  for (const page of pages) {
    if (page.mode !== pages[0].mode) return null;
    if (page.nextCursor != null) {
      if (typeof page.nextCursor !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(page.nextCursor) || cursors.has(page.nextCursor)) return null;
      cursors.add(page.nextCursor);
    }
    for (const item of page.items) items.set(item.id, item);
  }
  return { ...pages.at(-1), items: [...items.values()] };
}

// Storage is reported on the page, never inferred from a URL, file ID or name.
// A change between pages must not turn an earlier local row into a hosted link.
export function assignmentSources(pages, scope) {
  if (!pages?.length) return { mode: 'pending', files: [] };
  const local = pages.some(page => page.storageLocation === 'computer');
  if (local && !pages.every(page => page.storageLocation === 'computer' && page.canShareLocally === true)) {
    return { mode: 'device', files: [] };
  }
  const allowed = local ? assignmentFileAllowed : assignmentOriginalAllowed;
  return {
    mode: local ? 'copy' : 'original',
    files: pages.flatMap(page => page.items.filter(file => allowed(file, scope))),
  };
}

// Only explicit text imports consume bytes. All other pickers store a reference
// in a hosted record, so a local ID must never reach their onPick callbacks.
export async function filePickerSources({ page, apps, workspaceId, accountId, acceptsNative, importText }, signal) {
  signal.throwIfAborted();
  if (page.storageLocation !== 'computer') return { mode: 'original', items: page.items };
  if (importText) {
    const items = page.items.filter(item => ownedPickerText(item, workspaceId, accountId));
    return { mode: 'copy', items };
  }
  if (!acceptsNative) return { mode: 'device', items: [] };
  const native = await recentAppWork(apps, signal);
  return { mode: 'native', items: native.items.filter(item => !item.shared), partial: native.partial };
}
