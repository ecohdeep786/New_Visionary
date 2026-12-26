// Coalesce autosave and explicit navigation. Never close an editor after
// a failed write or leave a newer keystroke waiting behind the first request.
export function flushWrites(saving, dirty, commit) {
  if (saving.current) return saving.current;
  const drain = async () => {
    while (dirty()) {
      if (!await commit()) return false;
    }
    return true;
  };
  saving.current = drain().finally(() => { saving.current = null; });
  return saving.current;
}

// A legacy file can have a different display name. Only an explicit edit to
// the title should rename it. Bind that change to the last acknowledged name.
export function editedFileName(capabilities, saved, title) {
  if (!capabilities?.saveWithName || !saved?.name || typeof title !== 'string') return false;
  return Boolean(title.trim() && title.trim() !== saved.name && title !== saved.title);
}

// Editors initialize their draft once. Marking the cached detail stale still
// supplies the old title on first render, before the network refresh finishes.
export function forgetRenamedItem(cache, accountId, workspaceId, itemId, app) {
  if (!accountId || !workspaceId || !app || !itemId) return;
  const root = ['account', accountId, 'workspace-apps', workspaceId, 'apps'];
  cache.removeQueries({ queryKey: [...root, 'item', itemId], exact: true, type: 'inactive' });
  void cache.invalidateQueries({ queryKey: [...root, app, 'list'] });
}
