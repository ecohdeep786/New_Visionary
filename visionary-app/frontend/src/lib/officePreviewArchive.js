import { crc32 } from './workspaceFilesZip.js';

// Office packages have a small, named set of previewable parts. Index only
// ordinary, single-disk ZIPs and inflate just the parts the viewer requests.
const MiB = 1024 * 1024;
const decoder = new TextDecoder('utf-8', { fatal: true });

export function requirePart(condition) {
  if (!condition) throw new Error('This Office file cannot be previewed safely.');
}

function partName(bytes) {
  const name = decoder.decode(bytes);
  requirePart(name && name.length <= 512 && !/[\\:%?#\u0000-\u001f\u007f]/.test(name));
  requirePart(name.replace(/\/$/, '').split('/').every(part => part && part !== '.' && part !== '..'));
  return name;
}

function directory(data) {
  const view = new DataView(data.buffer, data.byteOffset, data.length);
  const short = offset => view.getUint16(offset, true);
  const long = offset => view.getUint32(offset, true);
  requirePart(data.length >= 22 && long(0) === 0x04034b50);
  let end = data.length - 22;
  const first = Math.max(0, end - 65535);
  while (end >= first && (long(end) !== 0x06054b50 || end + 22 + short(end + 20) !== data.length)) end--;
  requirePart(end >= first && long(end + 4) === 0);
  const count = short(end + 10);
  const start = long(end + 16);
  requirePart(count > 0 && count <= 1024 && short(end + 8) === count && start + long(end + 12) === end);
  const entries = new Map();
  const names = new Set();
  let offset = start, total = 0;
  for (let n = 0; n < count; n++) {
    requirePart(offset + 46 <= end && long(offset) === 0x02014b50 && short(offset + 34) === 0);
    const flags = short(offset + 8), method = short(offset + 10);
    const checksum = long(offset + 16), compressed = long(offset + 20), size = long(offset + 24);
    const local = long(offset + 42), length = short(offset + 28);
    const next = offset + 46 + length + short(offset + 30) + short(offset + 32);
    requirePart(next <= end && (flags & ~0x080e) === 0 && (method === 8 || (method === 0 && size === compressed)));
    const name = partName(data.subarray(offset + 46, offset + 46 + length));
    requirePart(!names.has(name.toLowerCase()) && !/(?:^|\/)(?:vbaproject\.bin|activex|embeddings)(?:\/|$)/i.test(name));
    names.add(name.toLowerCase());
    total += size;
    requirePart(total <= 96 * MiB && size <= Math.max(64 * 1024, compressed * 300));
    requirePart(local + 30 <= start && long(local) === 0x04034b50 && short(local + 6) === flags &&
      short(local + 8) === method && short(local + 26) === length);
    const from = local + 30 + length + short(local + 28);
    let until = from + compressed;
    requirePart(until <= start && partName(data.subarray(local + 30, local + 30 + length)) === name);
    if (flags & 8) {
      // A streaming ZIP puts these values in a descriptor after its data.
      if (long(until) === 0x08074b50) until += 4;
      requirePart(until + 12 <= start && long(until) === checksum &&
        long(until + 4) === compressed && long(until + 8) === size);
      until += 12;
    } else {
      requirePart(long(local + 14) === checksum && long(local + 18) === compressed && long(local + 22) === size);
    }
    entries.set(name, { local, until, method, size, checksum, bytes: data.subarray(from, from + compressed) });
    offset = next;
  }
  requirePart(offset === end);
  let last = 0;
  for (const part of [...entries.values()].sort((a, b) => a.local - b.local)) {
    requirePart(part.local >= last);
    last = part.until;
  }
  return entries;
}

async function inflate({ bytes, method, size, checksum }) {
  let output = bytes;
  if (method === 8) {
    output = new Uint8Array(size);
    const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
    let offset = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        // The directory can lie. Stop streaming before the first excess byte.
        requirePart(offset + value.byteLength <= size);
        output.set(value, offset);
        offset += value.byteLength;
      }
      requirePart(offset === size);
    } finally {
      await reader.cancel().catch(() => {});
    }
  }
  requirePart(crc32(output) === checksum);
  return output;
}

export async function officeArchive(blob) {
  requirePart(blob.size > 0 && blob.size <= 25 * MiB);
  const entries = directory(new Uint8Array(await blob.arrayBuffer()));
  let remaining = 24 * MiB;
  return {
    has: name => entries.has(name),
    async read(name, limit = 6 * MiB) {
      const entry = entries.get(name);
      requirePart(entry && entry.size > 0 && entry.size <= limit && entry.size <= remaining);
      remaining -= entry.size;
      return inflate(entry);
    },
  };
}
