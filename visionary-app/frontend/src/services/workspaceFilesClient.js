import { computerWorkspace } from '../lib/workspaceProvider.js';
import { nativeFileQuery } from '../lib/fileStorageScope.js';
import { checkedMoveReview } from '../lib/fileMoveReview.js';
import { checkedVersionHistory, checkedVersionChange, versionRestorer } from '../lib/fileVersionHistory.js';
import { sameCommentPoint, validCommentPoint } from '../lib/fileCommentPoints.js';
import { createAuthTransport } from '../api/firebase/authTransport.js';

const transport = createAuthTransport({ basePath: '/api' });
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[0-9a-f]{4}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const maxBytes = 25 * 1024 * 1024;
const chunkBytes = 512 * 1024;
const allowed = {
  txt: 'text/plain', log: 'text/plain', md: 'text/markdown', markdown: 'text/markdown', csv: 'text/csv', json: 'application/json',
  mp3: 'audio/mpeg', wav: 'audio/wav', mp4: 'video/mp4', webm: 'video/webm',
  pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  odp: 'application/vnd.oasis.opendocument.presentation', zip: 'application/zip',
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
// A first page with only fixed library controls is itself a location
// check. Never use a search, cursor, person, file ID or upload as a probe.
const probeFields = new Map([
  ['view', ['my', 'home', 'recent', 'storage', 'trash', 'shared']],
  ['type', ['file', 'all', ...nativeKinds]],
  ['sort', ['name', 'updated', 'size']],
  ['direction', ['asc', 'desc']],
  ['owner', ['me']],
]);
const checkedItem = item => {
  checkedId(item?.id);
  if (!['file', 'folder', 'shortcut', ...nativeKinds].includes(item.kind) || typeof item.name !== 'string') throw Error('Invalid file response.');
  return item;
};

export function createWorkspaceFilesClient({ getAccountId, workspaceId, request = transport, onlineOnly = false, getComputerMode = computerWorkspace }) {
  const computerMode = getComputerMode() === true;
  const guard = () => { if (!workspaceId || !getAccountId()) throw Object.assign(new Error('The workspace changed.'), { status: 409 }); };
  const root = '/workspaces/' + encodeURIComponent(workspaceId) + '/files';
  // An online document's IDs must never reach a computer-only File service.
  // Check the location before disclosing item IDs, search terms or upload data.
  // Share concurrent checks, but don't retain a location across operations.
  let checking;
  const call = async (path, options = {}, fixedList = false) => {
    guard();
    const accountId = getAccountId();
    const checkAccount = () => {
      guard();
      if (getAccountId() !== accountId || (getComputerMode() === true) !== computerMode) throw Object.assign(new Error('The workspace changed.'), { status: 409 });
    };
    const beforeSend = () => {
      checkAccount();
      options.signal?.throwIfAborted();
    };
    beforeSend();
    // When Apps is explicitly running against this computer, a page scoped
    // to that same Apps database is required even for ordinary File writes.
    // Classes is hosted even when File and the editors run together on the computer.
    const classroom = !path.startsWith(root);
    if (classroom && computerMode) {
      throw Object.assign(Error('Online File storage required.'), { status: 403, code: 'online_files_required' });
    }
    if (onlineOnly || computerMode || classroom) {
      if (!checking || checking.accountId !== accountId) {
        const probe = { accountId, path: fixedList ? path : root + '?view=my&type=document' };
        probe.promise = request(probe.path, { accountId, beforeSend: checkAccount })
          .then(page => {
            if (page?.storageLocation === 'computer' && !computerMode) {
              throw Object.assign(Error('Online File storage required.'), { status: 403, code: 'online_files_required' });
            }
            if (!Array.isArray(page?.items) || !page.usage || !nativeFileQuery({ isSuccess: true, data: page }, computerMode)) {
              throw Error('Invalid file response.');
            }
            return page;
          })
          .finally(() => { if (checking === probe) checking = undefined; });
        checking = probe;
      }
      const probe = checking;
      const page = await probe.promise;
      beforeSend();
      if (fixedList && path === probe.path) return page;
      const canShare = !computerMode || page.canShareLocally === true;
      if (!canShare && /\/(?:shares|links|requests)(?:[/?]|$)/.test(path.slice(root.length).split('?')[0])) {
        throw Object.assign(Error('Sharing unavailable.'), { status: 403, code: 'sharing_unavailable' });
      }
    }
    const result = await request(path, { ...options, accountId, beforeSend });
    beforeSend();
    return result;
  };
  const itemPath = id => root + '/items/' + encodeURIComponent(checkedId(id));
  const batchGuard = guard => guard ? { commandId: checkedId(guard.commandId), expectedUpdatedAt: guard.expectedUpdatedAt } : {};
  const command = fields => ({ version: 1, commandId: crypto.randomUUID(), ...fields });
  return {
    async list(params = {}, signal) {
      const { people = {}, recursive = false, starred = false, paths = false, title = '', ...fields } = params;
      const query = new URLSearchParams();
      for (const [key, value] of Object.entries(fields)) if (value !== null && value !== undefined && value !== '') query.set(key, String(value));
      let result;
      if (Object.keys(people).length || recursive || starred || paths || title || String(fields.q || '').includes('@')) {
        const unsupported = () => Object.assign(Error('Search unavailable.'), { code: 'file_search_unavailable' });
        try {
          result = await call(root + '/search', {
            method: 'POST', signal, body: { version: 1, query: Object.fromEntries(query), people, recursive, starred, paths, title },
          });
        } catch (error) {
          if ([404, 405, 501].includes(error.status) && error.code !== 'file_unavailable') throw unsupported();
          throw error;
        }
        // Fail closed on older servers. Never retry this as a broad list.
        if (result?.searchVersion !== 1) throw unsupported();
      } else {
        const fixedList = computerMode && [...query].every(([key, value]) => probeFields.get(key)?.includes(value));
        result = await call(root + (query.size ? '?' + query : ''), { signal }, fixedList);
      }
      if (paths && (!Array.isArray(result.items) || !result.items.every(item => item?.kind === 'folder' && typeof item.shared === 'boolean'
        && Array.isArray(item.parentNames) && item.parentNames.every(name => typeof name === 'string')))) throw Error('Invalid folder response.');
      if (!result || !Array.isArray(result.items) || !result.usage) throw Error('Invalid file response.');
      if ((computerMode || onlineOnly || result.workspaceApps === true) && !nativeFileQuery({ isSuccess: true, data: result }, computerMode)) {
        throw Error('Invalid file response.');
      }
      result.items.forEach(checkedItem);
      return result;
    },
    async folders(signal) {
      const all = new Map();
      let after = null;
      const seen = new Set();
      do {
        const result = await call(root + '/folders' + (after ? '?after=' + encodeURIComponent(after) : ''), { signal });
        if (!result || !Array.isArray(result.items) || seen.has(result.nextCursor)) throw Error('Invalid folder response.');
        for (const item of result.items) all.set(checkedId(item.id), item);
        after = result.nextCursor;
        if (after) seen.add(after);
      } while (after);
      return [...all.values()];
    },
    async visibility(id, area, hidden, signal) {
      return call(itemPath(id) + '/visibility', { method: 'POST', body: command({ area, hidden }), signal });
    },
    async detail(id, signal) {
      const result = await call(itemPath(id), { signal });
      if (checkedItem(result?.item).id.toLowerCase() !== id.toLowerCase()) throw Error('Invalid file response.');
      return result;
    },
    async children(id, params = {}, signal) {
      const query = new URLSearchParams();
      for (const [key, value] of Object.entries(params)) if (value) query.set(key, String(value));
      const result = await call(itemPath(id) + '/children' + (query.size ? '?' + query : ''), { signal });
      if (result?.folder?.kind !== 'folder' || checkedItem(result.folder).id.toLowerCase() !== id.toLowerCase() ||
        !Array.isArray(result.items)) throw Error('Invalid folder response.');
      result.items.forEach(checkedItem);
      return result;
    },
    async createFolder({ name, parentId = null, signal, commandId = crypto.randomUUID() }) {
      return call(root + '/folders', { method: 'POST', body: command({ name, parentId, commandId }), signal });
    },
    async rename(id, name, signal, expectedUpdatedAt) {
      return call(itemPath(id) + '/rename', { method: 'POST', body: command({ name, ...(expectedUpdatedAt ? { expectedUpdatedAt } : {}) }), signal });
    },
    async reviewMove(id, parentId, signal) {
      const url = itemPath(id) + '/move-review' + (parentId ? '?parentId=' + checkedId(parentId) : '');
      return checkedMoveReview(await call(url, { signal }), id, parentId);
    },
    async move(id, parentId, signal, expectedUpdatedAt, audience = null, sourceAudience, commandId) {
      const result = await call(itemPath(id) + '/move', { method: 'POST', body: command({ parentId,
        ...(expectedUpdatedAt ? { expectedUpdatedAt, audience } : {}),
        ...(sourceAudience !== undefined ? { sourceAudience } : {}),
        ...(commandId ? { commandId: checkedId(commandId) } : {}),
      }), signal });
      if (!result?.item || checkedItem(result.item).id !== id || result.item.parentId !== parentId) throw Error('Invalid move receipt.');
      return result;
    },
    async duplicate(id, parentId = null, signal, expectedUpdatedAt, audience = null, commandId) {
      return call(itemPath(id) + '/duplicate', { method: 'POST', body: command({ parentId, ...(expectedUpdatedAt ? { expectedUpdatedAt, audience } : {}), ...(commandId ? { commandId } : {}) }), signal });
    },
    async star(id, starred, signal, commandId) {
      return call(itemPath(id) + '/star', { method: 'POST', body: command({ starred, ...(commandId ? { commandId: checkedId(commandId) } : {}) }), signal });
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
    async resolveComment(id, commentId, resolved, signal) {
      return call(itemPath(id) + '/comments/' + checkedId(commentId) + '/resolution', { method: 'POST', body: command({ resolved }), signal });
    },
    async addAnchoredComment(id, body, anchor, signal) {
      if (!validCommentPoint(anchor)) throw Error('Invalid comment location.');
      const result = await call(itemPath(id) + '/comments', { method: 'POST', body: command({ body, anchor }), signal });
      if (result?.itemId !== id || result.comment?.itemId !== id || result.comment.parentId != null ||
        !sameCommentPoint(anchor, result.comment.anchor)) throw Error('Invalid comment response.');
      checkedId(result.comment.id);
      return result;
    },
    async addComment(id, body, signal, parentId = null) {
      const result = await call(itemPath(id) + '/comments', { method: 'POST', body: command({ body, ...(parentId ? { parentId } : {}) }), signal });
      if (!result?.comment?.id) throw Error('Invalid comment response.');
      return result;
    },
    async trash(id, signal, guard) {
      return call(itemPath(id) + '/trash', { method: 'POST', body: command({ withUndo: true, ...batchGuard(guard) }), signal });
    },
    async restore(id, signal, trashToken, guard) {
      return call(itemPath(id) + '/restore', { method: 'POST', body: command({ ...(trashToken ? { trashToken } : {}), ...batchGuard(guard) }), signal });
    },
    async deleteForever(id, signal, guard) {
      return call(itemPath(id) + '/delete', { method: 'POST', body: command(batchGuard(guard)), signal });
    },
    async opened(id, signal) {
      return call(itemPath(id) + '/open', { method: 'POST', body: command({}), signal });
    },
    async describe(id, description, signal, expectedDescription) {
      return call(itemPath(id) + '/description', { method: 'POST', body: command({ description, ...(expectedDescription === undefined ? {} : { expectedDescription }) }), signal });
    },
    async requestAccess(id, capability, signal) {
      return call(itemPath(id) + '/requests', { method: 'POST', body: command({ capability }), signal });
    },
    async resolveAccess(id, requestId, decision, signal) {
      return call(itemPath(id) + '/requests/' + checkedId(requestId) + '/resolve', {
        method: 'POST', body: command({ decision }), signal,
      });
    },
    async fileAssignments(id, after, signal) {
      const query = new URLSearchParams({ file: checkedId(id) });
      if (after) query.set('after', checkedId(after));
      const result = await call('/workspaces/' + encodeURIComponent(workspaceId) + '/classes/file-assignments?' + query, { signal });
      if (!result || result.uid !== getAccountId() || result.workspaceId !== workspaceId || result.fileId !== id
        || result.role !== 'teacher' || !Array.isArray(result.items)) throw Error('Unexpected class response.');
      return result;
    },
    async shares(id, signal) {
      return call(itemPath(id) + '/shares', { signal });
    },
    async addShare(id, email, capability, signal, expiresAt) {
      const result = await call(itemPath(id) + '/shares', { method: 'POST', signal,
        body: command({ email, capability, ...(expiresAt !== undefined && { expiresAt }) }) });
      if (expiresAt !== undefined && (result?.itemId !== id || !result.shares?.some(row =>
        row.sourceItemId === id && !row.inherited && !row.viaLink && row.active === true &&
        row.recipientEmail?.toLowerCase() === email.toLowerCase() && row.expiresAt === expiresAt &&
        row.capability === capability))) throw Object.assign(Error('Sharing changed.'), { code: 'share_changed' });
      return result;
    },
    async changeShare(id, share, { expiresAt = share.expiresAt, capability = share.capability }, signal) {
      if (share.sourceItemId !== id || share.inherited || share.viaLink) throw Error('Invalid direct permission.');
      const result = await call(itemPath(id) + '/shares', { method: 'POST', signal, body: command({
        shareId: checkedId(share.id), expectedCapability: share.capability, expectedExpiresAt: share.expiresAt, capability, expiresAt,
      }) });
      if (result?.itemId !== id || !result.shares?.some(row => row.id === share.id && row.sourceItemId === id &&
        !row.inherited && !row.viaLink && row.active === true && row.capability === capability && row.expiresAt === expiresAt)) {
        throw Object.assign(Error('Sharing changed.'), { code: 'share_changed' });
      }
      return result;
    },
    async addShares(id, plan, signal) {
      const result = await call(itemPath(id) + '/shares', { method: 'POST', signal, body: command({
        emails: plan.emails, capability: plan.capability, commandId: checkedId(plan.commandId),
        ...(plan.expiresAt !== undefined && { expiresAt: plan.expiresAt }),
      }) });
      if (result?.itemId !== id || !Array.isArray(result.shares) || !Array.isArray(result.requests)) {
        throw Error('Invalid sharing receipt.');
      }
      const direct = new Set(result.shares.filter(row => row?.sourceItemId === id && row.active === true &&
        (plan.expiresAt === undefined || row.expiresAt === plan.expiresAt) &&
        !row.inherited && !row.viaLink && row.capability === plan.capability).map(row => row.recipientEmail?.toLowerCase()));
      if (!plan.emails.every(email => direct.has(email))) {
        throw Object.assign(Error('Sharing changed.'), { code: 'command_conflict' });
      }
      return result;
    },
    async revokeShare(id, shareId, signal) {
      return call(itemPath(id) + '/shares/' + encodeURIComponent(checkedId(shareId)) + '/revoke', { method: 'POST', body: command({}), signal });
    },
    async links(id, signal) {
      return call(itemPath(id) + '/links', { signal });
    },
    async createLink(id, capability, expires, signal) {
      // Older callers pass hours (or null); the expiry editor passes an absolute
      // ISO instant so the chosen date and time survive time zone changes.
      const body = typeof expires === 'number' ? { capability, expiresInHours: expires }
        : typeof expires === 'string' ? { capability, expiresAt: expires }
        : expires && typeof expires === 'object' ? { capability, ...expires }
        : { capability, expiresInHours: null };
      return call(itemPath(id) + '/links', { method: 'POST', body: command(body), signal });
    },
    async updateLink(id, linkId, change, signal) {
      const result = await call(itemPath(id) + '/links/' + encodeURIComponent(checkedId(linkId)), { method: 'POST', signal, body: command({
        capability: change.capability, expiresAt: change.expiresAt,
        expectedCapability: change.expectedCapability, expectedExpiresAt: change.expectedExpiresAt,
      }) });
      if (result?.itemId !== id || result?.link?.id !== linkId) throw Error('Invalid link response.');
      return result;
    },
    async revokeLink(id, linkId, signal) {
      return call(itemPath(id) + '/links/' + encodeURIComponent(checkedId(linkId)) + '/revoke', { method: 'POST', body: command({}), signal });
    },
    async emptyBin(signal) {
      const result = await call(root + '/trash/empty', { method: 'POST', body: command({}), signal });
      if (!result || !Number.isSafeInteger(result.deleted) || result.deleted < 0) throw Error('Invalid bin response.');
      return result;
    },
    async activity(after = null, signal) {
      const result = await call(root + '/activity' + (after ? '?after=' + encodeURIComponent(after) : ''), { signal });
      if (!result || !Array.isArray(result.items)) throw Error('Invalid activity response.');
      for (const event of result.items) {
        if (!event || typeof event.id !== 'string' || typeof event.kind !== 'string' || !Number.isFinite(Date.parse(event.at)) ||
          !event.item || !uuid.test(event.item.id) || typeof event.item.name !== 'string') throw Error('Invalid activity response.');
      }
      return result;
    },
    async redeemLink(token, signal) {
      return call(root + '/links/redeem', { method: 'POST', body: command({ token }), signal });
    },
    async versionHistory(id, before = null, signal) {
      if (before !== null && (!Number.isSafeInteger(before) || before < 1)) throw Error('Invalid version.');
      const reply = await call(itemPath(id) + '/versions' + (before ? '?before=' + before : ''), { signal });
      return checkedVersionHistory(reply, id, before);
    },
    async manageVersion(review, signal) {
      const { itemId, revision, command: change } = review;
      if (!Number.isSafeInteger(revision) || revision < 1) throw Error('Invalid version.');
      const reply = await call(itemPath(itemId) + '/versions/' + revision + '/manage', {
        method: 'POST', signal, body: { version: 1, ...change, reviewed: true },
      });
      return checkedVersionChange(reply, review);
    },
    restoreVersion: versionRestorer((id, revision, options) => call(itemPath(id) + '/versions/' + revision + '/restore', options)),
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
    async upload(file, { parentId = null, targetItemId = null, expectedRevision, transfer = {}, signal, onProgress = () => {}, onStart = () => {} }) {
      guard();
      const mime = fileTypeFor(file.name, file.type || '');
      if (!mime) throw Object.assign(new Error('unsupported_type'), { code: 'unsupported_type' });
      if (file.size < 1) throw Object.assign(new Error('empty_file'), { code: 'empty_file' });
      if (file.size > maxBytes) throw Object.assign(new Error('too_large'), { code: 'too_large' });
      signal?.throwIfAborted();
      onProgress({ received: 0, total: file.size, state: 'hashing' });
      const expectedDigest = await sha256(await file.arrayBuffer());
      signal?.throwIfAborted();
      // A network error may arrive after either write has committed. Keep both
      // command IDs until a receipt arrives. Only the server knows the next offset.
      transfer.beginId ??= crypto.randomUUID();
      transfer.finishId ??= crypto.randomUUID();
      const resume = Boolean(transfer.uploadId || transfer.started);
      transfer.started = true;
      if (!transfer.uploadId) {
        const started = await call(root + '/uploads', { method: 'POST', signal, body: command({
          commandId: transfer.beginId, name: file.name, declaredType: mime, declaredSize: file.size, expectedDigest, parentId, targetItemId, ...(targetItemId && expectedRevision ? { expectedRevision } : {}),
        }) });
        transfer.uploadId = checkedId(started?.uploadId);
        transfer.progress = started;
      }
      const uploadId = checkedId(transfer.uploadId);
      onStart(uploadId);
      // Completion removes the upload row. A lost response must replay the
      // completion receipt directly, even if GET would now return 404.
      const complete = () => call(root + '/uploads/' + uploadId + '/complete', {
        method: 'POST', signal, body: command({ commandId: transfer.finishId }),
      });
      if (transfer.finishing) {
        onProgress({ received: file.size, total: file.size, state: 'finishing' });
        const receipt = await complete();
        checkedItem(receipt?.item);
        return receipt;
      }
      let progress = resume ? await call(root + '/uploads/' + uploadId, { signal }) : transfer.progress;
      if (progress.uploadId !== uploadId || (progress.expectedDigest && progress.expectedDigest !== expectedDigest)
        || !Number.isSafeInteger(progress.bytesReceived) || progress.bytesReceived < 0 || progress.bytesReceived > file.size) {
        throw Error('Unexpected upload state.');
      }
      onProgress({ received: progress.bytesReceived, total: file.size, state: progress.state });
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
      transfer.finishing = true;
      onProgress({ received: file.size, total: file.size, state: 'finishing' });
      const result = await complete();
      checkedItem(result?.item);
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
