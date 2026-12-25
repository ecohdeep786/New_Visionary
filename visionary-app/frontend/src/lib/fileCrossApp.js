// Cross-app helpers owned by Files: native app copies made from Drive, safe
// internal links, and Chat attachment eligibility. Pure functions only so the
// copy contract can be unit-tested without mounting the page.
import { normalizeDocumentContent } from './documentFormat.js';
import { duplicateDeckContent } from './slideFormat.js';
import { normalizeNote } from './noteFormat.js';
import { normalizeFormContent } from './formFormat.js';
import { normalizeBoard } from './canvasFormat.js';
import { normalizeProjectContent } from './projectFormat.js';

export const NATIVE_APP_BY_KIND = Object.freeze({
  document: 'documents', sheet: 'sheets', slide: 'slides', form: 'forms',
  note: 'notes', canvas: 'canvas', project: 'projects',
});
export const NATIVE_ROUTES = Object.freeze({
  document: '/dashboard/documents', note: '/dashboard/notes', sheet: '/dashboard/sheets',
  slide: '/dashboard/slides', form: '/dashboard/forms', canvas: '/dashboard/canvas',
  project: '/dashboard/projects', tasklist: '/dashboard/tasks',
});
export const NATIVE_COPY_KINDS = Object.freeze(Object.keys(NATIVE_APP_BY_KIND));

export const isNativeAppKind = kind => Object.prototype.hasOwnProperty.call(NATIVE_APP_BY_KIND, kind);
export const isNativeCopyKind = kind => isNativeAppKind(kind);
export const nativeAppForKind = kind => NATIVE_APP_BY_KIND[kind] || '';
export const nativeRouteForKind = kind => NATIVE_ROUTES[kind] || '';

/** Drive-style copy name, capped to the native item name limit (180 chars). */
export function nativeCopyName(name, format = null) {
  const source = String(name || '').trim() || 'Untitled';
  const template = typeof format === 'function'
    ? format('Copy of {name}', { name: source.slice(0, 172) })
    : `Copy of ${source.slice(0, 172)}`;
  return String(template).trim().slice(0, 180) || 'Copy of Untitled';
}

// The Files detail payload is already valid native content. Copies still need
// app-specific resets: forms must not stay published or linked to the source
// response sheet, notes must not stay pinned/archived, and a document copy must
// point at its active tab blocks. Normalizers mirror what each owning editor
// uses before appCreate, and unknown/immutable fields are dropped.
export function nativeCopyContent(kind, content, name) {
  if (!isNativeCopyKind(kind)) throw Error('This item cannot be copied here.');
  if (!content || typeof content !== 'object' || Array.isArray(content)) return null;
  const source = JSON.parse(JSON.stringify(content));
  const title = String(name || '').trim().slice(0, 180) || 'Untitled';
  if (kind === 'document') {
    if (Array.isArray(source.tabs) && source.tabs.length) {
      const active = source.tabs.find(tab => tab?.id === source.activeTabId) || source.tabs[0];
      if (active) {
        source.activeTabId = active.id;
        source.blocks = active.blocks || [];
      }
    }
    return normalizeDocumentContent({ ...source, title });
  }
  if (kind === 'slide') return duplicateDeckContent(source, title);
  if (kind === 'note') {
    return { ...normalizeNote({ ...source, title }, title), title, archived: false, pinned: false, order: null };
  }
  if (kind === 'form') {
    return {
      ...normalizeFormContent({ ...source, title }, title),
      title, published: false, acceptingResponses: true, linkedSheetId: '',
    };
  }
  if (kind === 'canvas') return normalizeBoard({ ...source, title }, title);
  if (kind === 'project') return normalizeProjectContent({ ...source, title }, title);
  // Sheets content is already validated by the detail response; only rename it.
  return { ...source, title };
}

/**
 * Copy a native document/sheet/slide/form/note/canvas/project from Files via
 * the shared native app API. Google Drive copies into the source folder; files
 * shared from another workspace copy into the caller's My Drive root.
 */
export async function copyNativeItemWith(client, item, parentId = null, format = null) {
  const app = nativeAppForKind(item?.kind);
  if (!app || !client?.detail || !client?.appCreate) throw Error('This item cannot be copied here.');
  const detail = await client.detail(item.id);
  if (!detail?.item) throw Error('This item is no longer available.');
  const name = nativeCopyName(detail.item.name || item.name, format);
  const content = nativeCopyContent(item.kind, detail.content, name);
  const created = await client.appCreate(app, name, content, undefined, parentId || null);
  if (!created?.item?.id) throw Error('Invalid app response.');
  return created;
}

/** Internal route for a Files item: native kinds open in their owning app. */
export function itemLinkPath(item) {
  const id = item?.id ? encodeURIComponent(item.id) : '';
  const route = nativeRouteForKind(item?.kind) || '/dashboard/files';
  return route + (id ? '?item=' + id : '');
}

export function itemShareLink(item, origin = '') {
  const base = origin || (typeof window !== 'undefined' ? window.location.origin : 'http://localhost');
  return new URL(itemLinkPath(item), base).href;
}

/** Messages accepts files and native app items as attachments; folders/shortcuts do not. */
export function canAttachInChat(item) {
  return Boolean(item?.id && !item.trashedAt && (item.kind === 'file' || isNativeAppKind(item.kind)));
}

export function chatShareBody(item, link) {
  const name = String(item?.name || '').trim() || 'Shared item';
  return `${name}\n${link}`;
}
