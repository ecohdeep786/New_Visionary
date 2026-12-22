// DirectoryReader may split a directory into many batches. Read every batch,
// including the terminating empty batch, before considering a drop complete.
async function readEntry(entry, parents, result) {
  if (entry.isFile) {
    const file = await new Promise((resolve, reject) => entry.file(resolve, reject));
    result.push({ file, parents });
    return;
  }
  if (!entry.isDirectory) throw new Error('Unsupported drop.');
  const reader = entry.createReader();
  const path = [...parents, entry.name];
  result.push({ file: null, parents: path });
  for (;;) {
    const batch = await new Promise((resolve, reject) => reader.readEntries(resolve, reject));
    if (!batch.length) break;
    for (const child of batch) await readEntry(child, path, result);
  }
}

export function pickedFiles(files) {
  return Array.from(files, file => ({
    file, parents: file.webkitRelativePath ? file.webkitRelativePath.split('/').slice(0, -1) : [],
  }));
}

export async function droppedFiles(data) {
  // Extract handles synchronously while the data store is still readable.
  const items = Array.from(data.items || []).filter(item => item.kind === 'file');
  const entries = items.map(item => item.webkitGetAsEntry?.() || item.getAsFile());
  if (!entries.length) return pickedFiles(data.files);
  const result = [];
  for (const entry of entries) {
    if (!entry) throw new Error('Unreadable drop.');
    if (entry.isFile || entry.isDirectory) await readEntry(entry, [], result);
    else result.push({ file: entry, parents: [] });
  }
  return result;
}

// Never merge into an unrelated folder of the same name. Child records use the
// new folder's canonical ID, shared only within this particular selection.
export function createDirectoryWriter(client, root) {
  const folders = new Map();
  return async function ensure(path, signal) {
    let parentId = root;
    for (const raw of path) {
      signal?.throwIfAborted();
      const name = raw.trim();
      if (!name || name === '.' || name === '..' || name.length > 180 || /[\\/]/.test(name)) throw Error('Invalid folder name.');
      const key = JSON.stringify([parentId, name]);
      let node = folders.get(key);
      if (!node) {
        node = { commandId: crypto.randomUUID() };
        folders.set(key, node);
      }
      if (!node.id) {
        const result = await client.createFolder({ parentId, name, commandId: node.commandId, signal });
        if (result?.item?.kind !== 'folder' || !result.item.id) throw Error('Folder could not be verified.');
        node.id = result.item.id;
      }
      parentId = node.id;
    }
    return parentId;
  };
}

export async function matchingUpload(client, parentId, name, signal) {
  let after, match = null;
  do {
    const page = await client.list({ view: 'my', type: 'file', parentId, q: name.slice(0, 98), scope: 'name', after }, signal);
    for (const item of page.items) {
      if (item.kind !== 'file' || item.shared || item.name !== name || item.parentId !== parentId) continue;
      if (match && item.id !== match.id) return { ambiguous: true };
      match = item;
    }
    after = page.nextCursor;
  } while (after);
  return match;
}
