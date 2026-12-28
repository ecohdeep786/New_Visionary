// Only complete chains from this workspace's root are navigable. Never turn
// an orphan into a root or use a breadcrumb to invent a missing parent.
export function fileDirectory(folders, workspaceId) {
  const entries = new Map(), groups = new Map();
  for (const row of folders) {
    if (!row || typeof row.id !== 'string' || !row.id) continue;
    const valid = typeof row.name === 'string' && row.name.trim() && !row.shared && !row.trashedAt
      && (row.workspaceId === undefined || row.workspaceId === workspaceId)
      && (row.kind === undefined || row.kind === 'folder');
    entries.set(row.id, valid && !entries.has(row.id)
      ? { id: row.id, name: row.name, parentId: row.parentId } : null);
  }
  for (const row of entries.values()) {
    if (!row) continue;
    if (!groups.has(row.parentId)) groups.set(row.parentId, []);
    groups.get(row.parentId).push(row);
  }
  const nodes = new Map();
  const roots = groups.get(null) || [];
  const queue = [...roots];
  for (const folder of queue) {
    folder.children = groups.get(folder.id) || [];
    for (const child of folder.children) queue.push(child);
    nodes.set(folder.id, folder);
  }
  return { roots, nodes };
}

export function directoryAncestors(tree, id) {
  const path = [];
  let row = tree.nodes.get(id);
  while (row?.parentId) {
    path.push(row.parentId);
    row = tree.nodes.get(row.parentId);
  }
  return path.reverse();
}

export function directoryRows(tree, expanded) {
  const visible = [], stack = [];
  function add(children, level) {
    for (let i = children.length - 1; i >= 0; --i) {
      const folder = children[i];
      stack.push({
        id: folder.id, name: folder.name, parentId: folder.parentId,
        level, position: i + 1, size: children.length,
        expanded: folder.children.length ? expanded.has(folder.id) : undefined,
      });
    }
  }
  add(tree.roots, 1);
  while (stack.length) {
    const row = stack.pop();
    visible.push(row);
    if (row.expanded) add(tree.nodes.get(row.id).children, row.level + 1);
  }
  return visible;
}

// Focus travels independently of navigation. A disclosure never opens a
// location, changes permissions or marks a folder as read.
export function directoryKey(rows, index, key) {
  const row = rows[index];
  if (!row) return null;
  switch (key) {
    case 'ArrowUp': return { focus: rows[Math.max(index - 1, 0)].id };
    case 'ArrowDown': return { focus: rows[Math.min(index + 1, rows.length - 1)].id };
    case 'Home': return { focus: rows[0].id };
    case 'End': return { focus: rows.at(-1).id };
    case 'ArrowRight':
      if (row.expanded === false) return { toggle: true };
      return { focus: row.expanded ? rows[index + 1].id : row.id };
    case 'ArrowLeft': return row.expanded ? { toggle: true } : { focus: row.parentId || row.id };
    case ' ':
    case 'Enter': return { open: true };
    default: return null;
  }
}

export function directoryMatch(rows, index, prefix) {
  const word = prefix.normalize('NFC').toLowerCase();
  for (let offset = 1; offset <= rows.length; offset++) {
    const row = rows[(index + offset) % rows.length];
    if (row.name.normalize('NFC').toLowerCase().startsWith(word)) return row.id;
  }
  return null;
}
