const encoder = new TextEncoder();
const crcTable = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes) {
  let crc = 0xffffffff;
  for (let index = 0; index < bytes.length; index += 1) crc = crcTable[(crc ^ bytes[index]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function dosDateTime(date = new Date()) {
  const year = Math.max(1980, date.getFullYear());
  const time = (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2);
  const day = ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  return { time, day };
}

export function createStoredZip(entries, now = new Date()) {
  const { time, day } = dosDateTime(now);
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const entry of entries) {
    const name = encoder.encode(entry.name);
    const data = entry.bytes instanceof Uint8Array ? entry.bytes : new Uint8Array(entry.bytes || []);
    const checksum = crc32(data);
    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, 0, true);
    lv.setUint16(10, time, true);
    lv.setUint16(12, day, true);
    lv.setUint32(14, checksum, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, name.length, true);
    lv.setUint16(28, 0, true);
    local.set(name, 30);
    locals.push(local, data);

    const central = new Uint8Array(46 + name.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, time, true);
    cv.setUint16(14, day, true);
    cv.setUint32(16, checksum, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, name.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, entry.directory ? 0x10 : 0, true);
    cv.setUint32(42, offset, true);
    central.set(name, 46);
    centrals.push(central);
    offset += local.length + data.length;
  }
  const centralSize = centrals.reduce((sum, part) => sum + part.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);
  return new Blob([...locals, ...centrals, end], { type: 'application/zip' });
}

function archiveName(name, used) {
  let safe = String(name || 'File').normalize('NFC').replace(/[\\/:*?"<>|]+/g, '-').replace(/[. ]+$/, '');
  if (!safe || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(safe)) safe = '_' + safe;
  const dot = safe.lastIndexOf('.');
  const stem = dot > 0 ? safe.slice(0, dot) : safe;
  const ext = dot > 0 ? safe.slice(dot) : '';
  let candidate = safe;
  for (let n = 2; used.has(candidate.toLowerCase()); n++) candidate = stem + ' (' + n + ')' + ext;
  used.add(candidate.toLowerCase());
  return candidate;
}

export async function collectFolderArchive(folder, client, onProgress = () => {}) {
  const rootName = archiveName(folder.name, new Set());
  const nodes = [];
  const skipped = [];
  const tooLarge = () => Object.assign(new Error('Folder is too large to download at once.'), { code: 'folder_too_large' });
  let total = 0;
  async function visit(item, path, depth) {
    if (++total > 400 || depth > 24) throw tooLarge();
    if (item.kind === 'folder') {
      nodes.push({ kind: 'folder', name: path + '/' });
      const used = new Set();
      const response = await client.children(item.id, { sort: 'name' });
      if (response.nextCursor) throw tooLarge();
      for (const child of response.items) {
        await visit(child, path + '/' + archiveName(child.name, used), depth + 1);
      }
    } else if (item.kind === 'file') {
      nodes.push({ kind: 'file', item, name: path });
    } else skipped.push(item.name);
  }
  await visit(folder, rootName, 0);
  const files = nodes.filter(node => node.kind === 'file');
  const entries = [];
  let completed = 0;
  let bytes = 0;
  for (const node of nodes) {
    if (node.kind === 'folder') {
      entries.push({ name: node.name, bytes: new Uint8Array(0), directory: true });
      continue;
    }
    onProgress({ phase: 'zipping', done: completed, total: files.length, current: node.item.name });
    const { blob } = await client.content(node.item.id);
    const data = new Uint8Array(await blob.arrayBuffer());
    entries.push({ name: node.name, bytes: data });
    completed += 1;
    bytes += data.length;
    onProgress({ phase: 'zipping', done: completed, total: files.length, current: node.item.name });
  }
  onProgress({ phase: 'packaging', done: files.length, total: files.length });
  const blob = createStoredZip(entries);
  return { blob, fileName: `${rootName}.zip`, files: files.length, bytes, skipped };
}
