import { createAuthTransport } from '../api/firebase/authTransport.js';

const transport = createAuthTransport({ basePath: '/api' });
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[0-9a-f]{4}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const maxBytes = 25 * 1024 * 1024;
const chunkBytes = 512 * 1024;
const allowed = {
  txt: 'text/plain', log: 'text/plain', md: 'text/markdown', markdown: 'text/markdown', csv: 'text/csv', json: 'application/json',
  pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', zip: 'application/zip',
};
export function fileTypeFor(name, declared = '') {
  const extension = name.includes('.') ? name.split('.').pop().toLowerCase() : '';
  const mime = allowed[extension];
  if (!mime) return null;
  if (declared && declared.split(';')[0] !== 'application/octet-stream' && declared !== mime && ['application/pdf', 'image/'].some(prefix => mime.startsWith(prefix))) return null;
  return mime;
}
async function sha256(bytes) {
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
}
const checkedId = value => { if (typeof value !== 'string' || !uuid.test(value)) throw Error('Invalid file response.'); return value; };
const nativeKinds = ['document', 'note', 'sheet', 'slide', 'form', 'canvas', 'project', 'tasklist'];
const checkedItem = item => {
  if (!item || !uuid.test(item.id) || !['file', 'folder', 'shortcut', ...nativeKinds].includes(item.kind) || typeof item.name !== 'string') throw Error('Invalid file response.');
  return item;
};

export function createWorkspaceFilesClient({ getAccountId, workspaceId, request = transport }) {
  const guard = () => { if (!workspaceId || !getAccountId()) throw Object.assign(new Error('The workspace changed.'), { status: 409 }); };
  const call = async (path, options = {}) => {
    guard();
    const result = await request(path, { ...options, accountId: getAccountId(), beforeSend: guard });
    guard();
    return result;
  };
  const root = '/workspaces/' + encodeURIComponent(workspaceId) + '/files';
  const itemPath = id => root + '/items/' + encodeURIComponent(checkedId(id));
  const command = fields => ({ version: 1, commandId: crypto.randomUUID(), ...fields });
  return {
    async list(params = {}, signal) {
      const query = new URLSearchParams();
      for (const [key, value] of Object.entries(params)) if (value !== null && value !== undefined && value !== '') query.set(key, String(value));
      const result = await call(root + (query.size ? '?' + query : ''), { signal });
      if (!result || !Array.isArray(result.items) || !result.usage) throw Error('Invalid file response.');
      result.items.forEach(checkedItem);
      return result;
    },
    async folders(signal) {
      const result = await call(root + '/folders', { signal });
      if (!result || !Array.isArray(result.items)) throw Error('Invalid folder response.');
      return result.items;
    },
    async detail(id, signal) {
      const result = await call(itemPath(id), { signal });
      if (!result?.item) throw Error('Invalid file response.');
      checkedItem(result.item);
      return result;
    },
    async children(id, params = {}, signal) {
      const query = new URLSearchParams();
      for (const [key, value] of Object.entries(params)) if (value) query.set(key, String(value));
      const result = await call(itemPath(id) + '/children' + (query.size ? '?' + query : ''), { signal });
      if (!result?.folder || !Array.isArray(result.items)) throw Error('Invalid folder response.');
      result.items.forEach(checkedItem);
      return result;
    },
    async createFolder({ name, parentId = null, signal }) {
      return call(root + '/folders', { method: 'POST', body: command({ name, parentId }), signal });
    },
    async rename(id, name, signal) {
      return call(itemPath(id) + '/rename', { method: 'POST', body: command({ name }), signal });
    },
    async move(id, parentId, signal) {
      return call(itemPath(id) + '/move', { method: 'POST', body: command({ parentId }), signal });
    },
    async duplicate(id, parentId = null, signal) {
      return call(itemPath(id) + '/duplicate', { method: 'POST', body: command({ parentId }), signal });
    },
    async star(id, starred, signal) {
      return call(itemPath(id) + '/star', { method: 'POST', body: command({ starred }), signal });
    },
    async shortcut(id, parentId = null, signal) {
      return call(itemPath(id) + '/shortcut', { method: 'POST', body: command({ parentId }), signal });
    },
    async color(id, color, signal) {
      return call(itemPath(id) + '/color', { method: 'POST', body: command({ color }), signal });
    },
    async comments(id, signal) {
      const result = await call(itemPath(id) + '/comments', { signal });
      if (!result || !Array.isArray(result.comments)) throw Error('Invalid comment response.');
      return result;
    },
    async addComment(id, body, signal) {
      const result = await call(itemPath(id) + '/comments', { method: 'POST', body: command({ body }), signal });
      if (!result?.comment?.id) throw Error('Invalid comment response.');
      return result;
    },
    async trash(id, signal) {
      return call(itemPath(id) + '/trash', { method: 'POST', body: command({}), signal });
    },
    async restore(id, signal) {
      return call(itemPath(id) + '/restore', { method: 'POST', body: command({}), signal });
    },
    async deleteForever(id, signal) {
      return call(itemPath(id) + '/delete', { method: 'POST', body: command({}), signal });
    },
    async shares(id, signal) {
      return call(itemPath(id) + '/shares', { signal });
    },
    async addShare(id, email, capability, signal) {
      return call(itemPath(id) + '/shares', { method: 'POST', body: command({ email, capability }), signal });
    },
    async revokeShare(id, shareId, signal) {
      return call(itemPath(id) + '/shares/' + encodeURIComponent(checkedId(shareId)) + '/revoke', { method: 'POST', body: command({}), signal });
    },
    async links(id, signal) {
      return call(itemPath(id) + '/links', { signal });
    },
    async createLink(id, capability, expiresInHours, signal) {
      return call(itemPath(id) + '/links', { method: 'POST', body: command({ capability, expiresInHours }), signal });
    },
    async revokeLink(id, linkId, signal) {
      return call(itemPath(id) + '/links/' + encodeURIComponent(checkedId(linkId)) + '/revoke', { method: 'POST', body: command({}), signal });
    },
    async redeemLink(token, signal) {
      return call(root + '/links/redeem', { method: 'POST', body: command({ token }), signal });
    },
    async restoreVersion(id, revision, signal) {
      return call(itemPath(id) + '/versions/' + encodeURIComponent(revision) + '/restore', { method: 'POST', body: command({}), signal });
    },
    async content(id, { version = null, download = false, signal } = {}) {
      const query = new URLSearchParams();
      if (version) query.set('version', String(version));
      if (download) query.set('download', '1');
      return call(itemPath(id) + '/content' + (query.size ? '?' + query : ''), {
        signal, readResponse: async response => ({
          blob: await response.blob(),
          mimeType: response.headers.get('content-type') || 'application/octet-stream',
          disposition: response.headers.get('content-disposition') || '',
        }),
      });
    },
    async upload(file, { parentId = null, targetItemId = null, signal, onProgress = () => {}, onStart = () => {} }) {
      guard();
      const mime = fileTypeFor(file.name, file.type || '');
      if (!mime) throw Object.assign(new Error('unsupported_type'), { code: 'unsupported_type' });
      if (file.size < 1) throw Object.assign(new Error('empty_file'), { code: 'empty_file' });
      if (file.size > maxBytes) throw Object.assign(new Error('too_large'), { code: 'too_large' });
      signal?.throwIfAborted();
      const expectedDigest = await sha256(await file.arrayBuffer());
      signal?.throwIfAborted();
      let progress = await call(root + '/uploads', { method: 'POST', signal, body: command({
        name: file.name, declaredType: mime, declaredSize: file.size, expectedDigest, parentId, targetItemId,
      }) });
      if (!progress?.uploadId) throw Error('Invalid upload response.');
      const uploadId = checkedId(progress.uploadId);
      onStart(uploadId);
      onProgress({ received: 0, total: file.size, state: progress.state });
      while (progress.state === 'uploading' && progress.bytesReceived < file.size) {
        signal?.throwIfAborted();
        const offset = progress.bytesReceived;
        const end = Math.min(offset + (progress.chunkBytes || chunkBytes), file.size);
        progress = await call(root + '/uploads/' + uploadId + '/parts/' + offset, {
          method: 'PUT', bytes: file.slice(offset, end, 'application/octet-stream'), signal,
        });
        if (!progress || progress.bytesReceived !== end) throw Error('Upload progress could not be confirmed.');
        onProgress({ received: progress.bytesReceived, total: file.size, state: progress.state });
      }
      const result = await call(root + '/uploads/' + uploadId + '/complete', { method: 'POST', signal, body: command({}) });
      onProgress({ received: file.size, total: file.size, state: 'uploaded' });
      return result;
    },
    async cancelUpload(uploadId) {
      if (!uuid.test(uploadId || '')) return null;
      return call(root + '/uploads/' + uploadId + '/cancel', { method: 'POST', body: command({}) });
    },
  };
}
export const workspaceFilesLimits = { maxBytes, chunkBytes };
