import { connectLocalFiles, requireBackend } from './local-files.database.mjs';
const { ensureWorkspace, fileRequestBudget, localDirectory, verifiedActor } =
  await import('./local-files.identity.mjs' + new URL(import.meta.url).search);

export { initializeLocalFiles } from './local-files.database.mjs';

const { WorkspaceFileStorage } = requireBackend('./dist/src/workspace-files/workspace-files.storage.js');
const { WorkspaceFilesService } = requireBackend('./dist/src/workspace-files/workspace-files.service.js');
const { adultFileSharingOnly } = requireBackend('./dist/src/workspace-files/workspace-files.access.js');
const { fileId } = requireBackend('./dist/src/workspace-files/workspace-files.contract.js');
const { fileUsage } = requireBackend('./dist/src/workspace-files/workspace-files.usage.js');
const { WorkspaceAppsAuthority } = requireBackend('./dist/src/workspace-apps/workspace-apps.authority.js');
const { workspaceActivity } = requireBackend('./dist/src/workspace-apps/workspace-activity.js');
const { HttpException } = requireBackend('@nestjs/common');

const failure = (status, message, code = 'file_request_failed') => new HttpException({ code, message }, status);
const malformed = () => failure(400, 'Check the File request.');
const missing = () => failure(404, 'File route unavailable.');
const restricted = () => failure(403, 'Sharing requires verified adult accounts on this computer.', 'local_sharing_restricted');
const invalidPart = () => failure(409, 'Check the current upload progress and continue.');

// Explicit allowlist. Neither an exported method name nor another application
// route should become callable merely because the compiled service changed.
const routes = new Map([
  ['GET files', 'list'], ['POST files/search', 'search'],
  ['GET files/folders', 'folders'], ['POST files/folders', 'createFolder'],
  ['GET files/usage', 'usage'], ['GET files/activity', 'activity'], ['GET apps/activity', 'activity'],
  ['GET files/items/:id', 'detail'], ['GET files/items/:id/content', 'content'],
  ['GET files/items/:id/children', 'children'], ['GET files/items/:id/move-review', 'moveReview'],
  ['GET files/items/:id/comments', 'comments'], ['GET files/items/:id/shares', 'shares'],
  ['GET files/items/:id/links', 'links'], ['POST files/links/redeem', 'redeemLink'],
  ['POST files/items/:id/comments/:value/resolution', 'resolveComment'],
  ['POST files/items/:id/shares/:value/revoke', 'revokeShare'],
  ['POST files/items/:id/requests/:value/resolve', 'resolveRequest'],
  ['POST files/items/:id/links/:value', 'updateLink'],
  ['POST files/items/:id/links/:value/revoke', 'revokeLink'],
  ['GET files/items/:id/versions', 'versionHistory'],
  ['POST files/items/:id/versions/:value/manage', 'manageVersion'],
  ['POST files/items/:id/versions/:value/restore', 'restoreVersion'],
  ['POST files/uploads', 'beginUpload'], ['GET files/uploads/:id', 'uploadProgress'],
  ['PUT files/uploads/:id/parts/:value', 'appendUpload'],
  ['POST files/uploads/:id/complete', 'completeUpload'], ['POST files/uploads/:id/cancel', 'cancelUpload'],
  ...Object.entries({
    open: 'openItem', visibility: 'setVisibility', rename: 'renameItem', description: 'setDescription',
    move: 'moveItem', duplicate: 'duplicateItem', star: 'starItem', shortcut: 'createShortcut', color: 'setColor',
    comments: 'addComment', trash: 'trashItem', restore: 'restoreItem', delete: 'deleteItem',
    shares: 'addShare', requests: 'requestAccess', links: 'createLink',
  }).map(([path, action]) => ['POST files/items/:id/' + path, action]),
]);
const sharing = new Set(['shares', 'addShare', 'revokeShare', 'resolveRequest', 'requestAccess',
  'links', 'createLink', 'updateLink', 'revokeLink', 'redeemLink']);
const withQuery = new Set(['activity', 'list', 'folders', 'children', 'moveReview', 'versionHistory']);

function route(req) {
  if (typeof req.url !== 'string' || req.url.length > 8192) throw malformed();
  const match = /^\/api\/workspaces\/([^/?]+)\/((?:files|apps)(?:\/[A-Za-z0-9_-]+)*)\/?(?:\?(.*))?$/.exec(req.url);
  if (!match) throw missing();
  let workspace;
  try { workspace = decodeURIComponent(match[1]); } catch { throw malformed(); }
  const parts = match[2].split('/');
  const args = [];
  if (parts.length >= 3 && ['uploads', 'items'].includes(parts[1])) {
    args.push(parts[2]);
    parts[2] = ':id';
  }
  if (parts.length >= 5) {
    args.push(parts[4]);
    parts[4] = ':value';
  }
  const action = routes.get(req.method + ' ' + parts.join('/'));
  if (!action) throw missing();
  const query = Object.create(null);
  for (const [key, value] of new URLSearchParams(match[3])) {
    if (Object.hasOwn(query, key)) throw malformed();
    query[key] = value;
  }
  if (req.method !== 'GET' && Object.keys(query).length) throw malformed();
  return { action, args, query, workspace };
}

async function body(req, size = null, jsonLimit = 256 * 1024) {
  const type = req.headers['content-type']?.toLowerCase() || '';
  if ((req.headers['content-encoding'] || 'identity') !== 'identity'
    || (size === null ? !/^application\/json(?:;\s*charset=utf-8)?$/.test(type) : type !== 'application/octet-stream')) {
    throw failure(415, 'Use uncompressed JSON or an uncompressed upload part.');
  }
  const max = size ?? jsonLimit;
  const large = () => failure(413, 'File request is too large.');
  if (Number(req.headers['content-length']) > max) throw large();
  const chunks = [];
  let length = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    if (!Buffer.isBuffer(chunk)) throw malformed();
    length += chunk.length;
    if (length > max) throw large();
    chunks.push(chunk);
  }
  const data = Buffer.concat(chunks, length);
  if (size !== null) {
    if (length !== size) throw malformed();
    return data;
  }
  try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data)); }
  catch { throw malformed(); }
}

async function uploadPart(files, actor, req, [upload, value]) {
  if (!/^(0|[1-9][0-9]{0,8})$/.test(value)) throw malformed();
  const offset = Number(value);
  const progress = await files.uploadProgress(actor, fileId(upload));
  if (progress.state !== 'uploading' || offset >= progress.declaredSize
    || offset % progress.chunkBytes !== 0 || offset !== progress.bytesReceived) throw invalidPart();
  const expected = Math.min(progress.chunkBytes, progress.declaredSize - offset);
  return files.appendUpload(actor, upload, offset, await body(req, expected));
}

function send(res, status, value) {
  const bytes = Buffer.from(JSON.stringify(value));
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Length', String(bytes.length));
  res.end(bytes);
}

async function download(files, actor, res, item, query) {
  if (query.download !== undefined && !['0', '1'].includes(query.download)) throw malformed();
  const result = await files.content(actor, item, query.version, query.download === '1');
  res.statusCode = 200;
  res.setHeader('Content-Type', result.mimeType);
  res.setHeader('Content-Length', String(result.bytes.length));
  res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'");
  res.setHeader('Content-Disposition', (result.inline ? 'inline' : 'attachment') + "; filename*=UTF-8''" + encodeURIComponent(result.name));
  res.end(result.bytes);
}

/** Local Vite adapter only. Never start a listener, proxy credentials, load a
 * cloud provider or return storage paths. The host verifies each request first.
 */
export async function createLocalFiles(options) {
  const runtime = await connectLocalFiles(options);
  const { root, client, identity } = runtime;
  const settings = {
    NODE_ENV: 'development', DATA_WORKSPACE_FILES_ENABLED: 'true', DATA_WORKSPACE_DATABASE_MODE: 'synthetic',
    DATA_WORKSPACE_FILES_STORAGE_MODE: 'local', DATA_WORKSPACE_FILES_STORAGE_ROOT: root,
  };
  const config = { get: key => settings[key] };
  const storage = new WorkspaceFileStorage(config);
  const connection = { connect: () => ({ client, identity }) };
  const directory = localDirectory(client);
  const files = new WorkspaceFilesService(connection, storage, directory, config);
  const authority = new WorkspaceAppsAuthority(connection, config);
  const rateLimit = fileRequestBudget();
  // Keep legacy installations File-only, even when the application modules
  // are present on disk. Only the bound host can enable unified storage.
  const workspaceApps = options.workspaceApps === true;
  let parseAppRoute, dispatchApp, classroomDocument;
  if (workspaceApps) {
    try {
      const apps = await import('./local-workspace-apps.mjs' + new URL(import.meta.url).search);
      ({ classroomDocument } = await import('./local-classroom-documents.mjs' + new URL(import.meta.url).search));
      parseAppRoute = apps.appRoute;
      dispatchApp = apps.localApps(authority, directory, files, JSON.stringify([root, identity]));
    } catch (cause) {
      await client.$disconnect();
      throw cause;
    }
  }
  let closed = false;

  async function dispatch(req, res, principal, isApp) {
    res.removeHeader('Access-Control-Allow-Origin');
    res.removeHeader('Access-Control-Allow-Credentials');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    try {
      if (closed) throw Error();
      if (isApp && !workspaceApps) throw missing();
      const matched = isApp ? parseAppRoute(req) : route(req);
      const { action, args, query, workspace } = matched;
      const write = req.method !== 'GET';
      const user = verifiedActor(req, principal, workspace, write);
      const actor = { uid: user.uid, workspaceId: user.workspaceId };
      rateLimit(actor, write);
      await ensureWorkspace(runtime, user);
      if (isApp) {
        if (matched.service === 'classroom') {
          if (!user.canShare) throw restricted();
          const input = write && (action === 'attach' || req.headers['content-type']) ? await body(req, null, 1024) : undefined;
          const result = await classroomDocument(authority, user, principal, matched, input);
          return send(res, action === 'attach' ? 201 : 200, result);
        }
        const input = write ? await body(req, null, 2 * 1024 * 1024) : undefined;
        let response = await dispatchApp(matched, user, input, res, send, principal.sessionBinding);
        if (action === 'signalRead' || res.writableEnded || res.destroyed) return;
        if (action === 'activity' || action === 'list') {
          response = { ...response, storageLocation: 'computer', workspaceApps: true, canShareLocally: user.canShare };
        }
        return send(res, req.method === 'POST' ? 201 : 200, response);
      }
      if (sharing.has(action) && !user.canShare) throw restricted();

      let response;
      if (action === 'content') return await download(files, actor, res, args[0], query);
      if (action === 'appendUpload') response = await uploadPart(files, actor, req, args);
      else if (action === 'usage') {
        response = await authority.transaction(async tx => {
          await authority.requireWorkspaceRead(tx, actor);
          return { usage: await fileUsage(tx, workspace) };
        });
      } else if (action === 'activity' && !workspaceApps && (query.app || query.q !== undefined || req.url.split('?')[0].endsWith('/apps/activity'))) {
        // The legacy split installation still supplies Home's File history.
        // Unified Home uses apps/activity and File has its own event feed.
        if (query.app && query.app !== 'files') throw malformed();
        response = await workspaceActivity(authority, actor, { ...query, app: 'files' }, true);
      } else {
        if (withQuery.has(action)) args.push(query);
        if (write) args.push(await body(req));
        response = await files[action](actor, ...args);
      }
      if (['list', 'search', 'children', 'folders', 'activity', 'usage'].includes(action)) {
        response = { ...response, storageLocation: 'computer', canShareLocally: user.canShare, ...(workspaceApps ? { workspaceApps: true } : {}) };
      }
      if (response?.capabilities && !user.canShare) {
        response = { ...response, capabilities: { ...response.capabilities, share: false }, shares: [], requests: [] };
      }
      send(res, req.method === 'POST' ? 201 : 200, response);
    } catch (error) {
      if (!req.readableEnded && !req.destroyed) req.resume();
      if (res.headersSent || res.destroyed) return;
      const status = error instanceof HttpException ? error.getStatus() : 503;
      if (isApp && status >= 500) {
        if (status === 501) return send(res, status, error.getResponse());
        return send(res, 503, { code: 'apps_unavailable', message: 'Workspace apps on this computer are unavailable.' });
      }
      if (status >= 500) {
        return send(res, 503, { code: 'files_unavailable', message: 'Files on this computer are unavailable.' });
      }
      const payload = error.getResponse();
      if (status === 429) res.setHeader('Retry-After', '60');
      send(res, status, typeof payload === 'string' ? { message: payload } : payload);
    }
  }

  async function close() {
    if (closed) return;
    closed = true;
    dispatchApp?.close();
    await client.$disconnect();
  }
  return {
    handle: (req, res, principal) => adultFileSharingOnly(() => dispatch(req, res, principal, false)),
    handleApps: (req, res, principal) => adultFileSharingOnly(() => dispatch(req, res, principal, true)),
    ...(workspaceApps ? { handleCollaboration: (...args) => adultFileSharingOnly(() => dispatchApp.upgrade(...args)) } : {}),
    close,
  };
}
