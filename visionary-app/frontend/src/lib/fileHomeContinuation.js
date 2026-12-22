import { officePreviewType } from './officePreviewClient.js';

const month = 30 * 24 * 60 * 60 * 1000;
const readable = new Set(['owner', 'editor', 'commenter', 'viewer']);

function supportsPreview(item) {
  if (item.kind === 'folder') return true;
  if (item.kind !== 'file') return false;
  if (item.previewKind === 'pdf') return item.mimeType === 'application/pdf';
  if (item.previewKind === 'text') return ['text/plain', 'text/csv', 'text/markdown'].includes(item.mimeType);
  return ['docx', 'xlsx'].includes(officePreviewType(item));
}

// Use only the current Home response. It already applies personal dismissals,
// checks grants, strips hidden parents and joins opens for this viewer alone.
// A separate Recent request would bring back items hidden from suggestions.
export function fileHomeContinuation(items, workspaceId, now = Date.now()) {
  if (!workspaceId) return null;
  let candidate = null;
  let latest = now - month;
  for (const item of items) {
    if (!item?.id || !item.workspaceId || item.shared !== (item.workspaceId !== workspaceId)
      || !readable.has(item.capability) || item.trashedAt || !item.name?.trim()) continue;
    const opened = Date.parse(item.openedAt);
    if (!Number.isFinite(opened) || opened <= latest || opened > now || !supportsPreview(item)) continue;
    candidate = item;
    latest = opened;
  }
  return candidate;
}
