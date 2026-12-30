import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { recognizedWorkspaceMedia } from './workspace-files.media';

export const workspaceFilesUnavailable = () => new NotFoundException({
  code: 'files_unavailable',
  message: 'Files is not available in this workspace yet.',
});
export const workspaceFileMissing = () => new NotFoundException({
  code: 'file_unavailable',
  message: 'This file or folder is no longer available.',
});
export const workspaceFileConflict = (code: string, message: string) => new ConflictException({ code, message });
export const workspaceLinkUnavailable = () => new NotFoundException({
  code: 'link_unavailable',
  message: 'This link has expired or was turned off.',
});
const invalid = () => new BadRequestException('Check the file details and try again.');

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[0-9a-f]{4}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const digestPattern = /^[a-f0-9]{64}$/;
export const MAX_WORKSPACE_FILE_BYTES = 25 * 1024 * 1024;
export const WORKSPACE_FILE_CHUNK_BYTES = 512 * 1024;
export const WORKSPACE_FILES_QUOTA_BYTES = 500 * 1024 * 1024;

export function fileId(value: unknown): string {
  if (typeof value !== 'string' || !uuid.test(value)) throw workspaceFileMissing();
  return value.toLowerCase();
}
export function commandId(value: unknown): string {
  if (typeof value !== 'string' || !uuid.test(value)) throw invalid();
  return value.toLowerCase();
}
export function workspaceId(value: unknown): string {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_:~-]{1,160}$/.test(value)) throw invalid();
  return value;
}
export function workspaceName(value: unknown): string {
  if (typeof value !== 'string') throw invalid();
  const name = value.trim();
  if (!name || name.length > 180 || /[\x00-\x1f\x7f/\\]/u.test(name) || /[\p{Surrogate}]/u.test(name))
    throw invalid();
  return name;
}
export function email(value: unknown): string {
  if (typeof value !== 'string') throw invalid();
  const address = value.trim().toLowerCase();
  if (!/^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,24}$/.test(address) || address.length > 254) throw invalid();
  return address;
}
export function recipientEmails(value: unknown): string[] {
  const malformed = () => new BadRequestException({
    code: 'invalid_recipients', message: 'Enter 2 to 20 different email addresses.',
  });
  if (!Array.isArray(value) || value.length < 2 || value.length > 20) throw malformed();
  const addresses = new Set<string>();
  for (const entry of value) {
    if (typeof entry !== 'string' || /[\x00-\x1f\x7f,;:<>()\u005b\u005d\\"]/u.test(entry)) throw malformed();
    let address: string;
    try { address = email(entry); } catch { throw malformed(); }
    const [local, domain] = address.split('@');
    if (local.startsWith('.') || local.endsWith('.') || address.includes('..') ||
        domain.split('.').some(label => !/^[\p{Letter}\p{Number}](?:[\p{Letter}\p{Number}-]{0,61}[\p{Letter}\p{Number}])?$/u.test(label)) ||
        addresses.has(address)) throw malformed();
    addresses.add(address);
  }
  return [...addresses];
}

export function capability(value: unknown): 'viewer' | 'commenter' | 'editor' {
  if (value !== 'viewer' && value !== 'commenter' && value !== 'editor') throw invalid();
  return value;
}
export function fileDescription(value: unknown): string {
  if (typeof value !== 'string' || value.length > 1000 || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\p{Surrogate}]/u.test(value)) throw invalid();
  return value.trim();
}
export function linkExpiryHours(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (!Number.isSafeInteger(value) || (value as number) < 1 || (value as number) > 24 * 365) throw invalid();
  return value as number;
}
export function linkToken(value: unknown): string {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(value)) throw workspaceLinkUnavailable();
  return value;
}
export function revisionNumber(value: unknown): number {
  const parsed = typeof value === 'string' && /^[1-9][0-9]{0,6}$/.test(value) ? Number(value) : value;
  if (!Number.isSafeInteger(parsed) || (parsed as number) < 1) throw invalid();
  return parsed as number;
}

export function parseVersionRestore(input: unknown) {
  const { commandId, expectedHead } = parseCommand(input, ['expectedHead'] as const);
  if (typeof expectedHead !== 'number') throw invalid();
  return { commandId, expectedHead: revisionNumber(expectedHead) };
}

export type FileMime = {
  mime: string;
  extension: string;
  preview: 'text' | 'image' | 'pdf' | 'audio' | 'video' | 'none';
  binary?: boolean;
};
const types: Record<string, FileMime> = {
  'text/plain': { mime: 'text/plain', extension: 'txt', preview: 'text' },
  'text/markdown': { mime: 'text/markdown', extension: 'md', preview: 'text' },
  'text/csv': { mime: 'text/csv', extension: 'csv', preview: 'text' },
  'application/json': { mime: 'application/json', extension: 'json', preview: 'text' },
  'application/pdf': { mime: 'application/pdf', extension: 'pdf', preview: 'pdf', binary: true },
  'image/png': { mime: 'image/png', extension: 'png', preview: 'image', binary: true },
  'image/jpeg': { mime: 'image/jpeg', extension: 'jpg', preview: 'image', binary: true },
  'image/webp': { mime: 'image/webp', extension: 'webp', preview: 'image', binary: true },
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': {
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', extension: 'docx', preview: 'none', binary: true,
  },
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': {
    mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', extension: 'xlsx', preview: 'none', binary: true,
  },
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': {
    mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', extension: 'pptx', preview: 'none', binary: true,
  },
  'application/vnd.oasis.opendocument.presentation': {
    mime: 'application/vnd.oasis.opendocument.presentation', extension: 'odp', preview: 'none', binary: true,
  },
  'audio/mpeg': { mime: 'audio/mpeg', extension: 'mp3', preview: 'audio', binary: true },
  'audio/wav': { mime: 'audio/wav', extension: 'wav', preview: 'audio', binary: true },
  'video/mp4': { mime: 'video/mp4', extension: 'mp4', preview: 'video', binary: true },
  'video/webm': { mime: 'video/webm', extension: 'webm', preview: 'video', binary: true },
  'application/zip': { mime: 'application/zip', extension: 'zip', preview: 'none', binary: true },
};
const byExtension: Record<string, FileMime> = {
  txt: types['text/plain'], log: types['text/plain'], md: types['text/markdown'], markdown: types['text/markdown'],
  csv: types['text/csv'], json: types['application/json'], pdf: types['application/pdf'],
  png: types['image/png'], jpg: types['image/jpeg'], jpeg: types['image/jpeg'], webp: types['image/webp'],
  docx: types['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  xlsx: types['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  pptx: types['application/vnd.openxmlformats-officedocument.presentationml.presentation'],
  odp: types['application/vnd.oasis.opendocument.presentation'],
  mp3: types['audio/mpeg'], wav: types['audio/wav'], mp4: types['video/mp4'], webm: types['video/webm'],
  zip: types['application/zip'],
};
export function allowedFileType(name: string, declaredType: unknown): FileMime | null {
  const extension = name.includes('.') ? name.split('.').pop()!.toLowerCase() : '';
  const inferred = Object.prototype.hasOwnProperty.call(byExtension, extension) ? byExtension[extension] : null;
  if (!inferred) return null;
  const declared = typeof declaredType === 'string' ? declaredType.split(';')[0].trim().toLowerCase() : '';
  if (declared && declared !== 'application/octet-stream' && declared !== inferred.mime) {
    // Browsers disagree about CSV/JSON and markdown; the extension is canonical
    // for the small explicit allowlist, while a conflicting binary type is rejected.
    if (inferred.binary && !(inferred.mime === 'audio/wav' && ['audio/x-wav','audio/wave'].includes(declared)) &&
        !(inferred.mime === 'audio/mpeg' && declared === 'audio/mp3')) return null;
  }
  return inferred;
}
export function mimeDetails(mime: string | null | undefined): FileMime | null {
  if (!mime) return null;
  return Object.values(types).find(item => item.mime === mime) || null;
}
export function verifyFileBytes(mime: string, bytes: Buffer) {
  const info = mimeDetails(mime);
  if (!info) throw invalid();
  if (info.binary) {
    const ok = info.mime === 'application/pdf' ? bytes.subarray(0, 5).toString('latin1') === '%PDF-'
      : info.mime === 'image/png' ? bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
      : info.mime === 'image/jpeg' ? bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
      : info.mime === 'image/webp' ? bytes.subarray(0, 4).toString('latin1') === 'RIFF' && bytes.subarray(8, 12).toString('latin1') === 'WEBP'
      : ['application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'application/vnd.openxmlformats-officedocument.presentationml.presentation',
          'application/vnd.oasis.opendocument.presentation',
          'application/zip'].includes(info.mime)
        ? bytes[0] === 0x50 && bytes[1] === 0x4b && (bytes[2] === 0x03 || bytes[2] === 0x05)/* ZIP local / empty archive */
        : recognizedWorkspaceMedia(mime, bytes);
    if (!ok) throw new BadRequestException('The file contents do not match its type.');
    return;
  }
  if (bytes.includes(0)) throw new BadRequestException('This text file contains unsupported binary content.');
  try { new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch { throw new BadRequestException('This text file is not valid UTF-8.'); }
}

export const listViews = ['home', 'my', 'shared', 'recent', 'starred', 'trash', 'storage', 'requests'] as const;
export type ListView = typeof listViews[number];
export const listSorts = ['name', 'updated', 'size', 'relevance'] as const;
export type ListSort = typeof listSorts[number];
export const listDates = ['any', 'today', 'yesterday', '7days', '30days', '90days', 'year', 'custom'] as const;
export type ListDate = typeof listDates[number];
export const listOwners = ['any', 'me', 'others'] as const;
export type ListOwner = typeof listOwners[number];
export const listTypes = [
  'all', 'folder', 'file', 'shortcut', 'document', 'sheet', 'slide', 'form', 'canvas',
  'project', 'pdf', 'image', 'text', 'audio', 'video', 'archive', 'other',
] as const;
export type ListType = typeof listTypes[number];
export const folderColors = ['red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple', 'pink', 'gray'] as const;
export type FolderColor = typeof folderColors[number];
export function folderColor(value: unknown): FolderColor | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string' || !folderColors.includes(value as FolderColor)) throw invalid();
  return value as FolderColor;
}
function dateBound(value: unknown) {
  if (value === undefined || value === null || value === '') return null;
  // PostgreSQL has no year zero. The ISO round trip also rejects rollover
  // dates such as February 29 in a non-leap year.
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) throw invalid();
  const parsed = new Date(value + 'T00:00:00.000Z');
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) throw invalid();
  return value;
}
function listTimeZone(value: unknown) {
  if (value === undefined) return null;
  // Intl can accept numeric offsets and ambiguous abbreviations. The list
  // accepts only UTC and named IANA regions, including browser aliases.
  if (typeof value !== 'string' || value.length > 100 ||
      !/^(?:UTC|[A-Za-z]+(?:\/[A-Za-z][A-Za-z0-9_+-]*)+)$/.test(value)) throw invalid();
  try {
    const canonical = new Intl.DateTimeFormat('en', { timeZone: value }).resolvedOptions().timeZone;
    return { name: value, canonical };
  } catch { throw invalid(); }
}
export function parseListQuery(query: Record<string, unknown>) {
  const allowed = ['view', 'parentId', 'q', 'type', 'sort', 'direction', 'scope', 'after', 'date', 'owner', 'from', 'to', 'timeZone', 'folders'];
  if (Object.keys(query).some(key => !allowed.includes(key))) throw invalid();
  const view = (query.view ?? 'my') as ListView;
  if (!listViews.includes(view)) throw invalid();
  const type = (query.type ?? 'all') as ListType;
  if (!listTypes.includes(type)) throw invalid();
  const sort = (query.sort ?? (view === 'storage' ? 'size' : ['recent', 'home', 'trash'].includes(view) ? 'updated' : 'name')) as ListSort;
  if (!listSorts.includes(sort)) throw invalid();
  const direction = query.direction ?? (sort === 'name' ? 'asc' : 'desc');
  if (direction !== 'asc' && direction !== 'desc') throw invalid();
  const scope = query.scope ?? 'all';
  if (scope !== 'name' && scope !== 'all') throw invalid();
  const date = (query.date ?? 'any') as ListDate;
  if (!listDates.includes(date)) throw invalid();
  const owner = (query.owner ?? 'any') as ListOwner;
  if (!listOwners.includes(owner)) throw invalid();
  const from = dateBound(query.from);
  const to = dateBound(query.to);
  const timeZone = listTimeZone(query.timeZone);
  if (from && to && from > to) throw invalid();
  if (query.q !== undefined && typeof query.q !== 'string') throw invalid();
  const search = typeof query.q === 'string' ? query.q.trim() : '';
  if (search.length > 100 || /[\x00-\x1f\x7f]/u.test(search)) throw invalid();
  const parentId = query.parentId === undefined || query.parentId === '' ? null : fileId(query.parentId);
  if ((view === 'storage' || view === 'requests') && parentId) throw invalid();
  let after = 0;
  if (query.after !== undefined && query.after !== '') {
    if (typeof query.after !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(query.after)) throw invalid();
    let decoded: any;
    try { decoded = JSON.parse(Buffer.from(query.after, 'base64url').toString('utf8')); } catch { throw invalid(); }
    if (!decoded || decoded.v !== 1 || !Number.isSafeInteger(decoded.offset) || decoded.offset < 0 || decoded.offset > 100000) throw invalid();
    after = decoded.offset;
  }
  const folders = query.folders ?? 'mixed';
  if (!['mixed', 'first'].includes(String(folders)) || typeof folders !== 'string') throw invalid();
  return { view, parentId, search, type, sort, direction, scope, after, date, owner, from, to, timeZone, folders };
}
export type FilePeople = Partial<Record<'owner' | 'creator' | 'from' | 'to', string>>;

// This contract stays separate from GET list. Addresses must not become
// URL parameters or be silently ignored by a previous version of the API.
export function parseSearchRequest(input: unknown) {
  const fields = (value: unknown, keys?: readonly string[]) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)
      || (keys && Object.keys(value).some(key => !keys.includes(key)))) throw invalid();
    return value as Record<string, unknown>;
  };
  const body = fields(input, ['version', 'query', 'people', 'recursive', 'starred', 'paths', 'title']);
  if (body.version !== 1) throw invalid();
  const query = parseListQuery(fields(body.query));
  const people: FilePeople = {};
  for (const [key, value] of Object.entries(fields(body.people, ['owner', 'creator', 'from', 'to']))) {
    if (typeof value !== 'string' || /[\x00-\x1f\x7f,;:<>()\u005b\u005d\\"]/u.test(value)) throw invalid();
    const address = value.trim().toLowerCase();
    people[key as keyof FilePeople] = address === 'me' ? 'me' : email(address);
  }
  const { recursive = false, starred = false, paths = false, title = '' } = body;
  if (typeof title !== 'string' || title.length > 100 || /[\x00-\x1f\x7f]/u.test(title)) throw invalid();
  if (typeof recursive !== 'boolean' || typeof starred !== 'boolean' || typeof paths !== 'boolean'
    || (people.owner && query.owner !== 'any')
    || ((recursive || query.parentId) && !['my', 'shared', 'home'].includes(query.view))
    || (paths && (query.view !== 'home' || query.type !== 'folder' || query.parentId))) throw invalid();
  return { query, people, recursive, starred, paths, title: title.trim() };
}
export function nextCursor(offset: number) {
  return Buffer.from(JSON.stringify({ v: 1, offset })).toString('base64url');
}
export function parseCommand<T extends string>(input: unknown, fields: readonly T[]): { version: 1; commandId: string } & Record<T, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw invalid();
  const row = input as Record<string, unknown>;
  const expected = ['version', 'commandId', ...fields];
  if (Object.keys(row).length !== expected.length || !expected.every(key => Object.prototype.hasOwnProperty.call(row, key)) || row.version !== 1)
    throw invalid();
  return { ...row, version: 1 as const, commandId: commandId(row.commandId) } as { version: 1; commandId: string } & Record<T, unknown>;
}
export function optionalParent(value: unknown): string | null {
  return value === null || value === undefined ? null : fileId(value);
}
export function digest(value: unknown): string {
  if (typeof value !== 'string' || !digestPattern.test(value)) throw invalid();
  return value;
}
export function declaredSize(value: unknown): number {
  if (!Number.isSafeInteger(value) || (value as number) < 1 || (value as number) > MAX_WORKSPACE_FILE_BYTES) throw invalid();
  return value as number;
}
