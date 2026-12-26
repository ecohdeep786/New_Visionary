import { validNote } from './assignmentMaterials.js';
import { canOfferFileShare } from '../lib/fileStorageScope.js';

const uuid = /[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[89ab][a-f0-9]{3}-[a-f0-9]{12}/i;
const textBlock = new Set(['paragraph', 'heading1', 'heading2', 'heading3']);
const listBlock = new Set(['bullets', 'numbers', 'checklist']);
const changed = () => Error('Document access or revision changed.');

export function localDocumentAccount(scope, profile, computer) {
  return computer === true && !!scope?.personId && !!scope.workspaceId && ['teacher', 'student'].includes(scope.role) &&
    profile?.id === scope.personId && profile.identity === scope.role && profile.onboarding_complete === true && profile.age_band === 'adult' &&
    typeof profile.email === 'string' && profile.email.includes('@') &&
    (!profile.admission || profile.admission.classification === 'adult');
}

function owned(item, scope) {
  return !!scope.personId && !!scope.workspaceId && ['teacher', 'student'].includes(scope.role) &&
    item?.app === 'documents' && item.kind === 'document' && typeof item.id === 'string' && item.id.length === 36 && uuid.test(item.id) &&
    item.workspaceId === scope.workspaceId && item.ownerUid === scope.personId && item.createdBy === scope.personId &&
    item.capability === 'owner' && item.shared === false && item.trashedAt === null &&
    item.originKind === null && item.originId === null && typeof item.name === 'string' && !!item.name.trim() &&
    Number.isSafeInteger(item.revision) && item.revision > 0 && Number.isFinite(Date.parse(item.updatedAt));
}

export function classroomDocuments(page, scope) {
  if (!page || page.pages !== undefined || !canOfferFileShare({ isSuccess: true, data: page }, true) || page.app !== 'documents' ||
      !Array.isArray(page.items) || page.items.length > 120) throw changed();
  return page.items.filter(item => owned(item, scope));
}

// A copy is plain, visible prose. Never export document metadata, hyperlinks,
// footnotes, code, proposals, hidden cells, chips, signatures or other tabs.
const excluded = part => !part || part.hidden || part.isHidden || part.visible === false || part.deleted || part.private ||
  part.isPrivate || part.href || part.link ||
  part.fieldKey || part.footnoteId || part.footnoteText || part.strike || part.suggestion;
const unsafe = value => typeof value !== 'string' || uuid.test(value) ||
  /(?:\/\/|(?:https?|ftp|file|data|blob|javascript|mailto|tel):|www\.|localhost\b|\/(?:dashboard|api)\/|[?&](?:link|ticket|token)=|[a-z0-9_-]{40,}|[^\s@]+@[^\s@]+|[\u202a-\u202e\u2066-\u2069])/iu.test(value) ||
  /(?:^|\s)[\p{L}\d-]+(?:\.[\p{L}\d-]+)*\.[\p{L}]{2,}(?:\b|\/)/iu.test(value);

function bodyText(block) {
  if (excluded(block) || block.role) return null;
  if (textBlock.has(block.type) && Array.isArray(block.runs) &&
      block.runs.every(run => !excluded(run) && typeof run.text === 'string')) {
    return block.runs.map(run => run.text).join('');
  }
  if (listBlock.has(block.type) && Array.isArray(block.items) &&
      block.items.every(row => typeof row === 'string' || (!excluded(row) && typeof row.text === 'string'))) {
    return block.items.map(row => typeof row === 'string' ? row : row.text).join('\n');
  }
  return null;
}

function textTabs(content) {
  const tabs = content?.tabs === undefined ? [{ title: '', blocks: content?.blocks }] : content.tabs;
  if (!Array.isArray(tabs) || tabs.length === 0 || tabs.length > 50) throw changed();
  const suggestions = new Set((content.inlineSuggestions ?? []).map(row => row.blockId));
  return tabs.filter(tab => !excluded(tab)).map(tab => {
    if (typeof tab.title !== 'string' || !Array.isArray(tab.blocks)) throw changed();
    const lines = [];
    let omitted = false;
    for (const block of tab.blocks) {
      const text = suggestions.has(block?.id) ? null : bodyText(block);
      if (unsafe(text)) omitted = true;
      else lines.push(text);
    }
    return { id: tab.id, label: tab.title, text: lines.join('\n'), omitted };
  });
}

// The computer adapter uses the same projection as the preview. A live view
// follows an immutable tab identity, never whichever tab later occupies a slot.
export function liveClassroomTab(detail, owner, selection) {
  const item = detail?.item;
  if (owner.role !== 'teacher' || detail?.app !== 'documents' || !owned(item, owner) ||
      detail.capabilities?.share !== true || detail.capabilities?.manage !== true ||
      item.id !== selection.documentId || item.revision !== detail.revision) return null;
  const source = detail.content?.tabs;
  if (!Array.isArray(source) || source.some(tab => typeof tab?.id !== 'string' || !tab.id.trim() || tab.id.length > 100) ||
      new Set(source.map(tab => tab.id)).size !== source.length) return null;
  const tabs = textTabs(detail.content);
  const tab = typeof selection.tabId === 'string' ? tabs.find(row => row.id === selection.tabId) :
    Number.isSafeInteger(selection.tabIndex) && detail.revision === selection.revision && tabs[selection.tabIndex];
  if (!tab || !validNote(tab.text) || unsafe(tab.text)) return null;
  return { tabId: tab.id, text: tab.text, omitted: tab.omitted, revision: detail.revision };
}

export async function reviewClassroomDocument(client, scope, item, signal, active) {
  const guard = () => {
    signal.throwIfAborted();
    if (!active() || !owned(item, scope)) throw changed();
  };
  guard();
  const fresh = await client.detail(item.id, signal);
  guard();
  if (fresh?.app !== 'documents' || fresh.capabilities?.share !== true || fresh.capabilities?.manage !== true ||
      !owned(fresh.item, scope) || fresh.revision !== item.revision ||
      ['id', 'revision', 'updatedAt', 'name'].some(key => fresh.item[key] !== item[key])) throw changed();
  const tabs = textTabs(fresh.content);
  if (!tabs.length) throw changed();
  return { item, tabs };
}

export function classworkAnswer(answer, text) {
  if (typeof answer !== 'string' || unsafe(text) || !validNote(text)) return null;
  const next = answer ? answer + '\n\n' + text : text;
  return next.length <= 3000 && validNote(next) ? next : null;
}

export function classroomDocumentNote(title, text) {
  if (unsafe(text) || !validNote(text) || unsafe(title) || !title.trim() || title.trim().length > 100 ||
      /[\x00-\x1f\x7f\p{Surrogate}]/u.test(title)) return null;
  return { kind: 'note', title: title.trim(), content: text };
}
