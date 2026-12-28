export const materialLimit = 6;
const bytes = content => new TextEncoder().encode(content).length;
const maxTextBytes = 12000;
const fileId = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
export const originalFilePath = id => typeof id === 'string' && fileId.test(id) ? '/dashboard/files?item=' + id : null;
const textMime = new Map([['txt', 'text/plain'], ['md', 'text/markdown'], ['csv', 'text/csv']]);
const textType = name => typeof name === 'string' && textMime.get(/\.(\w+)$/u.exec(name)?.[1].toLowerCase());

export function materialLink(content) {
  if (typeof content !== 'string' || !/^https:\/\//i.test(content.trim()) || /[\x00-\x20\x7f\\\p{Surrogate}]/u.test(content.trim())) return null;
  try {
    const url = new URL(content.trim());
    if (url.protocol !== 'https:' || url.username || url.password || !url.hostname.includes('.') || url.href.length > 2048) return null;
    const site = url.hostname.toLowerCase().replace(/^www\./, '');
    const service = site === 'drive.google.com' ? 'Google Drive' : site === 'docs.google.com' ? 'Google Docs'
      : ['youtube.com', 'm.youtube.com', 'youtu.be'].includes(site) ? 'YouTube' : '';
    return { href: url.href, site: url.host, service };
  } catch { return null; }
}

export function validNote(content) {
  return typeof content === 'string' && !!content.trim() && bytes(content) <= maxTextBytes &&
    !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\p{Surrogate}]/u.test(content);
}

export function validMaterials(values) {
  if (!Array.isArray(values) || values.length > materialLimit) return false;
  return values.every(item => item && Object.keys(item).sort().join(',') === 'content,kind,title' &&
    typeof item.title === 'string' && item.title === item.title.trim() && item.title.length > 0 && item.title.length <= 100 &&
    !/[\x00-\x1f\x7f\p{Surrogate}]/u.test(item.title) &&
    (item.kind === 'link' ? !!item.content && materialLink(item.content)?.href === item.content :
      item.kind === 'file' ? !!originalFilePath(item.content) :
      item.kind === 'note' && validNote(item.content))) &&
    new Set(values.map(item => item.content)).size === values.length && bytes(JSON.stringify(values)) <= 24000;
}

// jsonb key order can differ from the submitted form. Compare a canonical shape.
export const materialValues = (rows = []) => rows.map(({ kind, title, content }) => ({ kind, title, content }));

export async function readMaterial(file) {
  if (!textType(file?.name) || file.size > maxTextBytes) return null;
  try {
    const content = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
    const title = file.name.slice(0, 100).replace(/[\uD800-\uDBFF]$/, '').trim();
    return validNote(content) ? { kind: 'note', title, content } : null;
  } catch { return null; }
}

// The creator filter is not proof of ownership. Check the scope on each
// client read and let the classroom service recheck inside the write transaction.
export function assignmentOriginalAllowed(item, { personId, workspaceId, role }) {
  return role === 'teacher' && !!personId && !!workspaceId && item?.kind === 'file' &&
    !!originalFilePath(item.id) &&
    item.workspaceId === workspaceId && item.ownerUid === personId && item.createdBy === personId &&
    item.capability === 'owner' && item.shared === false && item.trashedAt === null &&
    item.originKind === null && item.originId === null &&
    typeof item.name === 'string' && !!item.name.trim() && !!item.mimeType &&
    Number.isSafeInteger(item.sizeBytes) && item.sizeBytes > 0 &&
    Number.isSafeInteger(item.revision) && item.revision > 0 && /^[a-f0-9]{64}$/.test(item.digest);
}

export function assignmentFileAllowed(item, scope) {
  return assignmentOriginalAllowed(item, scope) && textType(item.name) === item.mimeType && item.sizeBytes <= maxTextBytes;
}

// Both flows confirm the selected revision. Only a deliberate text copy
// reads the bytes and creates a note. Original links read the latest version.
export async function confirmAssignmentFile(client, file, scope, signal, allowed = assignmentFileAllowed) {
  signal.throwIfAborted();
  if (!allowed(file, scope)) return false;
  const { item, capabilities } = await client.detail(file.id, signal);
  signal.throwIfAborted();
  return capabilities?.share === true && allowed(item, scope) &&
    ['id', 'revision', 'digest', 'name', 'mimeType', 'sizeBytes'].every(key => item[key] === file[key]);
}

export async function readAssignmentFile(client, file, scope, signal) {
  if (!await confirmAssignmentFile(client, file, scope, signal)) return null;
  const { blob, mimeType } = await client.content(file.id, { version: file.revision, signal });
  signal.throwIfAborted();
  if (blob.size !== file.sizeBytes || mimeType.split(';')[0] !== file.mimeType) return null;
  const buffer = await blob.arrayBuffer();
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', buffer));
  signal.throwIfAborted();
  if (Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('') !== file.digest) return null;
  return readMaterial(new File([buffer], file.name));
}
