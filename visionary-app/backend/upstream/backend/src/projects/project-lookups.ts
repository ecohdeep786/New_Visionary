import { createHash } from 'node:crypto';
import { ProjectError, type ProjectRevision } from './project-types';

export const payloadLimit = 65536;
export function contentDigest(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

// Preserve one canonical JSON representation for replay, history and restore.
// Reject values that cannot round-trip through JSON or PostgreSQL text.
export function encodePayload(payload: unknown): string {
  let nodes = 0;
  function normalize(value: unknown, depth: number): unknown {
    if (++nodes > 8192 || depth > 32) throw new ProjectError('invalid_project');
    if (value === null || typeof value === 'boolean' || typeof value === 'string') return value;
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (Array.isArray(value)) return Array.from(value, (item) => normalize(item, depth + 1));
    if (
      typeof value !== 'object' ||
      !value ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(value))
    )
      throw new ProjectError('invalid_project');
    const record = value as Record<string, unknown>;
    return Object.fromEntries(
      Object.keys(record)
        .sort()
        .map((key) => [key, normalize(record[key], depth + 1)]),
    );
  }
  const text = JSON.stringify(normalize(payload, 0));
  if (Buffer.byteLength(text, 'utf8') > payloadLimit) throw new ProjectError('invalid_project');
  return text;
}

export function commandKey(value: string): string {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(value))
    throw new ProjectError('invalid_project');
  return value;
}

/** Keep the encoded response inside the private-project-history contract. */
export function projectHistoryPage(rows: ProjectRevision[]) {
  let bytes = Buffer.byteLength(JSON.stringify({ items: [], next: 2147483647 }));
  const items: ProjectRevision[] = [];
  for (const row of rows) {
    const size = Buffer.byteLength(JSON.stringify(row)) + (items.length ? 1 : 0);
    if (items.length === 30 || bytes + size > 1024 * 1024) break;
    bytes += size;
    items.push(row);
  }
  if (rows.length && !items.length) throw new ProjectError('integrity');
  return { items, next: items.length < rows.length ? items[items.length - 1].revisionNo : null };
}
