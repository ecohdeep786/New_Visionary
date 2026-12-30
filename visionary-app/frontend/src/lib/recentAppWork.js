// These seven libraries already store editable work independently of binary uploads.
// Never follow server-provided paths or ask for file contents in this read-only view.
const sources = {
  documents: 'document', notes: 'note', sheets: 'sheet', slides: 'slide',
  forms: 'form', canvas: 'canvas', projects: 'project',
};
export const appForKind = Object.freeze(Object.fromEntries(Object.entries(sources).map(([app, kind]) => [kind, app])));
export const nativeLabels = Object.freeze({ document: 'Documents', note: 'Notes', sheet: 'Sheets', slide: 'Slides', form: 'Forms', canvas: 'Canvas', project: 'Projects', tasklist: 'Tasks' });
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[0-9a-f]{4}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
// nativeList returns the newest items first and has no next-page signal.
const nativeListLimit = 120;

const libraryViews = ['home', 'my', 'recent'];
const supported = { view: libraryViews, scope: ['name', 'all'], type: ['all'], owner: ['any'], date: ['any'],
  sort: ['updated'], direction: ['desc'], display: ['grid', 'list'] };

// Only the explicit missing-service response permits a native library fallback.
export const storageDisconnected = error => error?.status === 404 && error?.code === 'files_unavailable';

// Strip the token without dropping the failed-link context on reload.
export const failedFileLink = error => '/dashboard/files?linkError=' +
  (storageDisconnected(error) ? 'storage' : !error || error?.status === 404 ? 'expired' : 'unavailable');
export const isFailedFileLink = params => params.has('linkError') ||
  (params.has('link') && (!params.get('link') || params.getAll('link').length !== 1));

export function canReadAppWork(error, { online, folderId, selectedId, linkToken, view, params }) {
  if (params) {
    for (const [key, value] of params) {
      if (params.getAll(key).length !== 1 || (key !== 'q' &&
        (!Object.hasOwn(supported, key) || !supported[key].includes(value)))) return false;
    }
  }
  return online && !folderId && !selectedId && !linkToken &&
    libraryViews.includes(view) && storageDisconnected(error);
}

export const appAccessLost = error => [401, 403, 409].includes(error?.status) ||
  ['file_unavailable', 'workspace_unavailable'].includes(error?.code);

export async function recentAppWork(client, signal, { reportLimits = false, ownedOnly = false } = {}) {
  const items = new Map();
  const searchLimits = {};
  const missing = [];
  const apps = Object.keys(sources);
  async function readNext() {
    while (apps.length) {
      signal.throwIfAborted();
      const app = apps.shift();
      try {
        const result = await client.appList(app, {}, signal);
        if (result?.app !== app || !Array.isArray(result.items)) throw Error('Invalid app list');
        // An entire page can be shared or filtered out by My files. The raw
        // page size still determines how far back the local search can see.
        if (reportLimits && result.items.length >= nativeListLimit) searchLimits[sources[app]] = result.items.length;
        for (const item of result.items) {
          if (!item || item.trashedAt || item.app !== app || item.kind !== sources[app] ||
            !uuid.test(item.id) || typeof item.name !== 'string' || !item.name.trim() ||
            !Number.isFinite(Date.parse(item.updatedAt))) continue;
          if (ownedOnly && item.shared !== false) continue;
          const { id, name, kind, updatedAt } = item;
          items.set(id, { id, name, kind, app, updatedAt, shared: item.shared === true });
        }
      } catch (error) {
        signal.throwIfAborted();
        // An account or workspace change invalidates the entire result.
        if (appAccessLost(error) || error?.status === 429) {
          apps.length = 0;
          throw error;
        }
        missing.push(app);
      }
    }
  }
  await Promise.all([readNext(), readNext(), readNext()]);
  signal.throwIfAborted();
  if (missing.length === Object.keys(sources).length) throw Error('No app library responded.');
  return {
    items: [...items.values()].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt) || a.id.localeCompare(b.id)),
    partial: missing.length > 0,
    ...(reportLimits && { searchLimits }),
  };
}
