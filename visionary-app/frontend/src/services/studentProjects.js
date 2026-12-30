import { validSketch } from '../lib/buildSketch.js';

// Keep drafts on this device, with an independent key per project. A stale
// tab can't silently replace a newer iteration of the same draft.
const prefix = scope => 'visionary:student-build:1:' + JSON.stringify([scope.personId, scope.workspaceId]) + ':';
const isId = id => typeof id === 'string' && /^[a-f0-9-]{36}$/.test(id);
function readEntry(raw) {
  if (!raw) return null;
  const item = JSON.parse(raw);
  if (!isId(item?.id) || !Number.isSafeInteger(item.revision) || item.revision < 1 ||
      !Number.isFinite(item.updated) || !validSketch(item.spec) ||
      !Array.isArray(item.history) || !item.history.every(line => typeof line === 'string') ||
      (item.origin && (typeof item.origin.title !== 'string' || typeof item.origin.to !== 'string' ||
        !item.origin.to.startsWith('/dashboard/learn?'))) ||
      (item.remote && (!isId(item.remote.id) || !Number.isSafeInteger(item.remote.revision)))) return null;
  return item;
}
export function studentProjects(scope, storage) {
  const base = prefix(scope);
  const get = id => isId(id) ? readEntry(storage.getItem(base + id)) : null;
  return {
    get,
    list() {
      const rows = [];
      for (let i = 0; i < storage.length; i++) {
        const key = storage.key(i);
        if (!key?.startsWith(base)) continue;
        try {
          const row = get(key.slice(base.length));
          if (row) rows.push(row);
        } catch { /* Skip an unreadable entry without replacing it. */ }
      }
      return rows.sort((a,b) => b.updated-a.updated);
    },
    save(item) {
      const prior = get(item.id);
      if (item.revision !== (prior?.revision || 0)) throw Error('This project changed in another tab. Reopen it before making changes.');
      const next = { ...item, revision: item.revision + 1, updated: Date.now() };
      const raw = JSON.stringify(next);
      if (!readEntry(raw)) throw Error('Invalid project.');
      storage.setItem(base + item.id, raw);
      return next;
    },
    remove(item) {
      if (item.revision !== get(item.id)?.revision) throw Error('The project changed.');
      storage.removeItem(base + item.id);
    },
  };
}

export async function openBuildProject(client, id, signal) {
  const saved = await client.detail(id, signal);
  if (saved?.item?.id !== id || saved.item.kind !== 'project' || saved.trashedAt || !validSketch(saved.content?.build) ||
      !Number.isSafeInteger(saved.revision) || saved.capabilities?.edit !== true) throw Error('This project cannot be edited here.');
  return saved;
}

// Save only the reviewed app definition. Local conversation history and
// private curriculum URLs must never be copied to a shareable project.
export async function saveBuildProject(client, item, signal) {
  const {spec,remote} = item;
  if (!validSketch(spec)) throw Error('Invalid project.');
  let result;
  if (remote) {
    const current = await openBuildProject(client, remote.id, signal);
    if (current.revision !== remote.revision) throw Object.assign(Error('Review the latest project first.'), {code:'revision_conflict'});
    result = await client.save(remote.id, { ...current.content, build:spec }, current.revision, signal);
  } else {
    result = await client.appCreate('projects', spec.title, {
      title:spec.title, summary:spec.description, status:'active', milestones:[], notes:'',
      links:[], artifacts:[], updates:[], build:spec,
    }, signal);
  }
  if (!isId(result?.item?.id) || (remote && result.item.id !== remote.id) ||
      result.item.kind !== 'project' || !Number.isSafeInteger(result.revision) ||
      !validSketch(result.content?.build) || Object.keys(spec).some(k=>JSON.stringify(result.content.build[k])!==JSON.stringify(spec[k])))
    throw Error('Your app save could not be confirmed.');
  return result;
}
