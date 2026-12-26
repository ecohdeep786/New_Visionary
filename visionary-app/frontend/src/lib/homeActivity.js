import { appForKind, recentAppWork } from './recentAppWork.js';

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const targets = { folder: 'files', file: 'files', shortcut: 'files', tasklist: 'tasks', task: 'tasks', meeting: 'meetings', conversation: 'messages', event: 'calendar', ...appForKind };
const learningKeys = new Set(['learn', 'ask', 'practice', 'build', 'classes', 'prepare', 'learners', 'insights', 'growth', 'library', 'career', 'progress', 'connections', 'curriculum', 'cohorts', 'analytics', 'people', 'reports', 'child']);
// The dashboard index and the named Home route render the same role view.
export const isHomePath = pathname => /^\/dashboard(?:\/home)?\/*$/i.test(pathname);
export const isLearningTool = key => learningKeys.has(key);
const validId = id => typeof id === 'string' && uuid.test(id);
export const homeScope = (accountId, workspaceId, role) => JSON.stringify([accountId, workspaceId, role]);

export const editorReturnKey = ({ personId, workspaceId, role }) =>
  ['account', personId, 'editor-return', homeScope(personId, workspaceId, role)];

export function workPath({ app, id, kind, listId, startsAt, shared }) {
  if (!validId(id) || !Object.hasOwn(targets, kind) || targets[kind] !== app) return null;
  const base = '/dashboard/' + app;
  switch (kind) {
    case 'folder': return base + (shared === true ? '?view=shared&folder=' : '?view=my&folder=') + id;
    case 'conversation': return base + '?c=' + id;
    case 'meeting': return base + '?meeting=' + id;
    case 'tasklist': return base + '?list=' + id;
    case 'task': return base + '?' + (validId(listId) ? 'list=' + listId + '&' : 'view=all&') + 'task=' + id;
    case 'event': {
      if (!Number.isFinite(Date.parse(startsAt))) return null;
      return base + '?' + new URLSearchParams({ event: id, date: new Date(startsAt).toISOString() });
    }
    default: return base + '?item=' + id;
  }
}

export function checkedWork(rows = [], sortByTime = true) {
  if (!Array.isArray(rows)) throw Error('Invalid workspace activity');
  const seen = new Set();
  const items = [];
  for (const row of rows) {
    if (!row || typeof row.name !== 'string' || !row.name.trim() || !Number.isFinite(Date.parse(row.at))) continue;
    const to = workPath(row);
    if (!to || seen.has(to)) continue;
    seen.add(to);
    const { id, name, app, at, action, kind } = row;
    items.push({ id, name, app, at, kind, action, to, ...(row.shared === true && { shared: true }) });
  }
  return sortByTime ? items.sort((a, b) => Date.parse(b.at) - Date.parse(a.at)) : items;
}

// Keep local and hosted File records separate, including during scope changes.
export function activitySources({ history, storage, localHistory, blocked, editor, computerMode = false }) {
  if (blocked) return [];
  const readable = source => source?.isSuccess && !source.isError && !source.isPaused;
  const items = readable(history) ? history.data.items : [];
  // The fresh authorized response is the only source of titles and routes.
  // An editor shortcut cannot restore a missing or revoked library item.
  const remote = history?.data?.legacy && editor ? items.map(row =>
    row.action === 'libraryUpdate' && row.id === editor.id && Date.parse(editor.at) > Date.parse(row.at)
      ? { ...row, at: editor.at, action: 'opened' } : row
  ).sort((a, b) => Date.parse(b.at) - Date.parse(a.at)) : items;
  if (computerMode) return readable(storage) && storage.data.computer && storage.data.workspaceApps === true ? remote : [];
  if (!readable(storage) || storage.data.workspaceApps === true) return remote.filter(row => row.app !== 'files');
  if (!storage.data.computer) return remote;
  return [...remote.filter(row => row.app !== 'files'), ...(readable(localHistory) ? localHistory.data.items : [])]
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

// One return point per app. A library edit can belong to a collaborator,
// so only show it behind the viewer's own work and never as a personal action.
const personalActions = new Set(['created', 'opened', 'updated', 'saved', 'commented',
  'submitted', 'completed', 'joined', 'sent', 'responded', 'starred']);
export function recentUpdates(rows) {
  const items = rows.filter(row => row.action === 'libraryUpdate' || personalActions.has(row.action))
    .sort((a, b) => Number(a.action === 'libraryUpdate') - Number(b.action === 'libraryUpdate') ||
      Date.parse(b.at) - Date.parse(a.at));
  const byApp = new Map();
  for (const item of items) {
    if (!byApp.has(item.app)) byApp.set(item.app, item);
    if (byApp.size === 4) break;
  }
  return [...byApp.values()];
}

export function matchesHome(query, ...labels) {
  const normalize = value => String(value || '').normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ').trim();
  const text = labels.map(normalize).join(' ');
  return normalize(query).split(' ').every(word => text.includes(word));
}

export function homeStorageKey({ personId, workspaceId, role }) {
  return ['account', personId, 'home-activity', workspaceId, role, 'storage'];
}

export { checkedUsage } from './fileStorage.js';

// Older connected workspaces can expose the seven editor libraries before the
// unified activity endpoint ships. Their timestamps describe changes, not visits.
export async function loadActivity(client, params, signal) {
  try {
    const data = await client.activity(params, signal);
    return { items: checkedWork(data.items, !params.q), hasMore: Boolean(data.hasMore) };
  } catch (error) {
    signal.throwIfAborted();
    if (error?.status !== 404 || params.after || params.q || params.app || ['workspace_unavailable', 'file_unavailable'].includes(error.code)) throw error;
    const saved = await recentAppWork(client, signal);
    return { legacy: true, partial: saved.partial, items: checkedWork(saved.items.map(row => ({
      ...row, action: 'libraryUpdate', at: row.updatedAt,
    }))) };
  }
}

export function nextActivityPage(page) {
  const last = page.items.at(-1);
  return page.hasMore && last ? [Date.parse(last.at), last.app, last.id].join('~') : undefined;
}

export function collectActivityPages({ pages }) {
  const seen = new Set();
  const items = pages.flatMap(page => page.items).filter(row => {
    if (seen.has(row.to)) return false;
    seen.add(row.to);
    return true;
  });
  return { ...pages[0], items, hasMore: pages.at(-1)?.hasMore };
}
