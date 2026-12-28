// Use the same, complete My files listing the person can see. Do not open
// documents, consult other people's activity or look up a destination by ID.
const looseKinds = new Set(['file', 'document', 'note', 'sheet', 'slide', 'canvas', 'form']);
const generic = new Set([
  'files', 'folder', 'new folder', 'untitled', 'documents', 'notes', 'project', 'archive',
  'फ़ाइलें', 'फाइलें', 'फ़ोल्डर', 'फोल्डर', 'नया फ़ोल्डर', 'नया फोल्डर', 'नोट्स', 'दस्तावेज़',
  'ফাইল', 'ফোল্ডার', 'নতুন ফোল্ডার', 'নোট', 'নথি',
].map(value => value.normalize('NFC')));

function normalName(name) {
  if (typeof name !== 'string' || /[\p{Cc}\p{Bidi_Control}]/u.test(name)) return '';
  return name.normalize('NFC').toLowerCase().replace(/[\s_–—-]+/gu, ' ').trim();
}

function meaningful(label) {
  return !generic.has(label) && /\p{L}/u.test(label) && (label.match(/[\p{L}\p{M}\p{N}]/gu)?.length || 0) >= 4;
}

// A folder name must match a whole prefix, so Class 1 never matches Class 10.
// Ambiguous names are intentionally silent, even for recent destinations.
export function suggestedMove(items, { accountId, workspaceId, parentId, recent = [] }) {
  if (!accountId || !workspaceId || !Array.isArray(items)) return null;
  const folders = new Map(), files = new Map();
  for (const item of items) {
    if (item?.workspaceId !== workspaceId || item.parentId !== parentId || item.ownerUid !== accountId ||
        item.shared !== false || item.trashedAt !== null || item.capability !== 'owner' || !item.id) continue;
    const name = normalName(item.name);
    if (!name) continue;
    if (item.kind === 'folder' && meaningful(name)) folders.set(name, folders.has(name) ? null : item);
    if (looseKinds.has(item.kind) && Number.isFinite(Date.parse(item.updatedAt))) files.set(name, files.has(name) ? null : item);
  }
  if (!folders.size) return null;
  let best = null;
  for (const [name, item] of files) {
    if (!item) continue;
    const stem = item.kind === 'file' ? name.replace(/\.[a-z0-9]{1,12}$/, '') : name;
    let folder, prefix = '';
    for (const word of stem.split(' ')) {
      prefix = prefix ? prefix + ' ' + word : word;
      if (!folders.has(prefix)) continue;
      if (folder || !folders.get(prefix)) { folder = null; break; }
      folder = folders.get(prefix);
    }
    if (!folder || folder.id === item.id) continue;
    const rank = recent.includes(folder.id) ? recent.indexOf(folder.id) : recent.length;
    if (!best || rank < best.rank || (rank === best.rank && Date.parse(item.updatedAt) > Date.parse(best.item.updatedAt))) {
      best = { item, folder, rank };
    }
  }
  if (!best) return null;
  const { item, folder, rank } = best;
  return { item, folder, recent: rank < recent.length, key: JSON.stringify([item.id, folder.id]) };
}
