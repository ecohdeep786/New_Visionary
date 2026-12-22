// These seven libraries already store editable work independently of binary uploads.
// Never follow server-provided paths or ask for file contents in this read-only view.
const sources = {
  documents: 'document', notes: 'note', sheets: 'sheet', slides: 'slide',
  forms: 'form', canvas: 'canvas', projects: 'project',
};
export const appForKind = Object.freeze(Object.fromEntries(Object.entries(sources).map(([app, kind]) => [kind, app])));
export const nativeLabels = Object.freeze({ document: 'Documents', note: 'Notes', sheet: 'Sheets', slide: 'Slides', form: 'Forms', canvas: 'Canvas', project: 'Projects', tasklist: 'Tasks' });
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[0-9a-f]{4}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;

export function canReadAppWork(error, { online, folderId, selectedId, linkToken, view }) {
  return online && !folderId && !selectedId && !linkToken &&
    ['home', 'recent', 'my'].includes(view) &&
    error?.status === 404 && error?.code === 'files_unavailable';
}

export const appAccessLost = error => [401, 403, 409].includes(error?.status) || error?.code === 'file_unavailable';

export async function recentAppWork(client, signal) {
  const items = new Map();
  const missing = [];
  const apps = Object.keys(sources);
  async function readNext() {
    while (apps.length) {
      signal.throwIfAborted();
      const app = apps.shift();
      try {
        const result = await client.appList(app, {}, signal);
        if (result?.app !== app || !Array.isArray(result.items)) throw Error('Invalid app list');
        for (const item of result.items) {
          if (!item || item.trashedAt || item.app !== app || item.kind !== sources[app] ||
            !uuid.test(item.id) || typeof item.name !== 'string' || !item.name.trim() ||
            !Number.isFinite(Date.parse(item.updatedAt))) continue;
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
  };
}
