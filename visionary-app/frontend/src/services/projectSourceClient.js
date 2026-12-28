export const sourceFileLimit = 8192;
export const sourceSelectionStart = Object.freeze({ start: 0, end: 0, scrollTop: 0 });
const encoder = new TextEncoder();
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const sha256 = /^[a-f0-9]{64}$/;
const range = (value, lower = 0, upper = 2147483647) => Number.isSafeInteger(value) && value >= lower && value <= upper;
const unconfirmed = () => Object.assign(new Error('The source draft could not be confirmed.'), { status: 503 });
const reservedName = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:[.]|$)/i;

export function validSourcePath(value) {
  if (typeof value !== 'string' || value.length > 220) return false;
  const parts = value.split('/');
  return parts.length <= 12 && parts.every(part => /^(?![.]{1,2}$)[a-z0-9_.-]{1,64}(?<![.])$/i.test(part) && !reservedName.test(part));
}

export function sourceSize(text) { return encoder.encode(text).length; }
export function validSourceText(text) { return !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\p{Surrogate}]/u.test(text); }

export function sourceRevisionParameter(value) {
  if (value === null) return null;
  if (typeof value !== 'string' || !/^[1-9]\d{0,9}$/.test(value) || !range(Number(value), 1)) return NaN;
  return Number(value);
}

function entry(value) {
  return validSourcePath(value?.path) && range(value.size, 0, sourceFileLimit) && sha256.test(value.digest ?? '');
}

function file(value) {
  return value === null || validSourcePath(value?.path) && typeof value.text === 'string' && sourceSize(value.text) <= sourceFileLimit;
}

function selection(value, maximum = sourceFileLimit) {
  return range(value?.start, 0, maximum) && range(value.end, value.start, maximum) && range(value.scrollTop, 0, 1000000);
}

export function projectSourceClient(uid, workspaceId, projectPath, send) {
  const base = projectId => projectPath(projectId) + '/drafts';
  const owned = (value, id) => value?.version === 1 && value.projectId === id && value.workspaceId === workspaceId && value.uid === uid;
  return {
    async read(id, { path, revision = null, signal } = {}) {
      if (revision !== null && !range(revision, 1) || path !== undefined && !validSourcePath(path))
        throw Object.assign(new Error('Invalid source reference.'), { status: 404 });
      const query = new URLSearchParams({ ...(path && { path }), ...(revision !== null && { revision }) });
      const view = await send(base(id) + (query.size ? '?' + query : ''), { signal });
      if (!owned(view, id) || view.mode !== (revision === null ? 'draft' : 'revision') ||
          !range(view.headRevision) || !range(view.baseRevision, 0, view.headRevision) ||
          !range(view.revision) || !sha256.test(view.manifestDigest ?? '') ||
          (revision !== null && (view.baseRevision !== revision || view.revision !== 0)) ||
          typeof view.changed !== 'boolean' || !Array.isArray(view.files) || view.files.length > 64 || !view.files.every(entry) ||
          !Array.isArray(view.removed) || view.removed.length > 64 || !view.removed.every(entry) ||
          (view.selectedPath !== null && !view.files.some(item => item.path === view.selectedPath)) ||
          !file(view.file) || !file(view.baseFile) ||
          (view.file && !view.files.some(item => item.path === view.file.path && item.size === sourceSize(view.file.text))) ||
          (path && (view.file ?? view.baseFile)?.path !== path) ||
          !selection(view.selection, view.file && view.file.path === view.selectedPath ? view.file.text.length : sourceFileLimit) ||
          (view.updatedAt !== null && !Number.isFinite(Date.parse(view.updatedAt)))) throw unconfirmed();
      return view;
    },
    async command(id, command, signal) {
      const body = { version: 1, ...command };
      if (sourceSize(JSON.stringify(body)) > 24 * 1024) throw Object.assign(Error(), { status: 413 });
      const receipt = await send(base(id), { method: 'POST', body, signal });
      if (!owned(receipt, id) || !uuid.test(receipt.commandId ?? '') || receipt.commandId !== command.commandId ||
          receipt.revision !== command.expectedDraftRevision + 1 || !sha256.test(receipt.manifestDigest ?? '') ||
          typeof receipt.replayed !== 'boolean') throw unconfirmed();
      return receipt;
    },
  };
}
