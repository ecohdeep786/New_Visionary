import { normalizeStoredZones } from '../lib/calendarZones.ts';

// Device-local read-through cache boundary. It retains only bounded display
// preferences, unsubmitted local drafts and device-local self-check evidence.
// Credentials, access grants, authority receipts and server-confirmed records
// never belong here. Account/workspace scoping appears only to keep a shared
// device from mixing one user's local draft or evidence with another's.

type JsonRecord = Record<string, unknown>;
type StorageLike = Pick<Storage, 'getItem' | 'setItem'> & Partial<Pick<Storage, 'removeItem'>>;

function isRecord(value: unknown): value is JsonRecord {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function browserStorage(): StorageLike | null {
  if (typeof window === 'undefined') return null;
  try { return window.localStorage; } catch { return null; }
}

function readRaw(key: string): string | null {
  const store = browserStorage();
  if (!store) return null;
  try { return store.getItem(key); } catch { return null; }
}

function readJsonValue(key: string): unknown {
  const raw = readRaw(key);
  if (!raw) return null;
  try { return JSON.parse(raw) as unknown; } catch { return null; }
}

function writeRaw(key: string, value: string): boolean {
  const store = browserStorage();
  if (!store) return false;
  try { store.setItem(key, value); return true; } catch { return false; }
}

function writeJsonValue(key: string, value: unknown): boolean {
  let raw: string;
  try { raw = JSON.stringify(value); } catch { return false; }
  return writeRaw(key, raw);
}

function removeRaw(key: string): boolean {
  const store = browserStorage();
  if (!store) return false;
  try {
    if (typeof store.removeItem === 'function') store.removeItem(key);
    return true;
  } catch { return false; }
}

const SAFE_KEY_PART = /^[A-Za-z0-9_.:@-]{1,200}$/;
function safeKeyPart(value: unknown): value is string {
  return typeof value === 'string' && SAFE_KEY_PART.test(value);
}

// Preserve the existing user/workspace/project namespace across upgrades.
export function previewDraftKey({ personId, workspaceId }: { personId: string; workspaceId: string }, id: string) {
  if (!personId || !workspaceId || !id) throw new Error('Missing project scope.');
  return 'visionary:build:preview:visionary:build-preview:1:' + JSON.stringify([personId, workspaceId, id]);
}

function previewValues(value: unknown): value is Record<string, string> {
  return isRecord(value) && Object.values(value).every(entry => typeof entry === 'string');
}

export function readPreviewDraft(key: string) {
  const raw = readRaw(key);
  if (!raw || raw.length > 24000) return {};
  try {
    const value: unknown = JSON.parse(raw);
    return previewValues(value) ? value : {};
  } catch { return {}; }
}

export function savePreviewDraft(key: string, value: unknown) {
  if (!previewValues(value)) return false;
  const raw = JSON.stringify(value);
  return raw.length <= 24000 && writeRaw(key, raw);
}

export function removePreviewDraft(key: string) {
  return removeRaw(key);
}

/* Files home display preferences. */
const key = 'visionary.files.preferences.v1';
function displayChoices(value: unknown) {
  const input = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  return {
    startPage: input.startPage === 'my' ? 'my' : 'home',
    density: input.density === 'compact' ? 'compact' : 'comfortable',
    previewCards: input.previewCards !== false,
    foldersFirst: input.foldersFirst === true,
    rememberSearches: input.rememberSearches !== false,
    fullPdf: input.fullPdf === true,
  };
}

export function readFilePreferences() {
  return displayChoices(readJsonValue(key));
}

export function cacheFilePreferences(value: unknown) {
  const store = browserStorage();
  if (!store) return false;
  try {
    // Earlier builds used a shared, unscoped suggestion list. Never read it.
    store.removeItem?.('visionary.files.recent-searches.v1');
    store.setItem(key, JSON.stringify(displayChoices(value)));
    return true;
  } catch { return false; }
}

/* Calendar device preferences and world-clock zones. */
const zoneKey = 'visionary-calendar-zones';

export function readCalendarZones(): string[] {
  return normalizeStoredZones(readRaw(zoneKey));
}

export function cacheCalendarZones(value: unknown): boolean {
  return writeJsonValue(zoneKey, normalizeStoredZones(value));
}

const calendarSettingsKey = 'visionary-calendar-settings';
const calendarReminderKey = 'visionary-calendar-reminders';
const calendarViewKey = 'visionary-calendar-view';

function boundedReminderMap(value: unknown): JsonRecord {
  if (!isRecord(value)) return {};
  return Object.fromEntries(Object.entries(value).slice(0, 500));
}

export function readCalendarSettings(): JsonRecord | null {
  const value = readJsonValue(calendarSettingsKey);
  return isRecord(value) ? value : null;
}

export function cacheCalendarSettings(value: unknown): boolean {
  return isRecord(value) ? writeJsonValue(calendarSettingsKey, value) : false;
}

export function readCalendarReminders(): { hidden: JsonRecord; snoozed: JsonRecord } {
  const value = readJsonValue(calendarReminderKey);
  const record = isRecord(value) ? value : {};
  return { hidden: boundedReminderMap(record.hidden), snoozed: boundedReminderMap(record.snoozed) };
}

export function cacheCalendarReminders(value: unknown): boolean {
  if (!isRecord(value)) return false;
  return writeJsonValue(calendarReminderKey, {
    hidden: boundedReminderMap(value.hidden),
    snoozed: boundedReminderMap(value.snoozed),
  });
}

export function readCalendarView(): string | null {
  const value = readRaw(calendarViewKey);
  return value && /^[A-Za-z0-9_-]{1,40}$/.test(value) ? value : null;
}

export function cacheCalendarView(value: unknown): boolean {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(value)
    ? writeRaw(calendarViewKey, value)
    : false;
}

/* Local Explore self-check evidence, scoped to the signed-in account and workspace. */
const exploreVersion = 1;
const exploreLimit = 60;

function exploreCheckKey(accountId: string, workspaceId: string) {
  return `visionary:explore-checks:v${exploreVersion}:${accountId}:${workspaceId}`;
}

export function readExploreCheckRecords(accountId: string, workspaceId: string): unknown[] {
  if (!safeKeyPart(accountId) || !safeKeyPart(workspaceId)) return [];
  const value = readJsonValue(exploreCheckKey(accountId, workspaceId));
  return Array.isArray(value) ? value.slice(0, exploreLimit) : [];
}

export function cacheExploreCheckRecords(accountId: string, workspaceId: string, rows: unknown[]): boolean {
  if (!safeKeyPart(accountId) || !safeKeyPart(workspaceId) || !Array.isArray(rows)) return false;
  return writeJsonValue(exploreCheckKey(accountId, workspaceId), rows.slice(0, exploreLimit));
}

// Private practice on an authored lesson is separate from both a single
// Explore check and an assessed, server-backed assignment.
function practiceKey(accountId: string, workspaceId: string) {
  return 'visionary:topic-practice:v1:' + JSON.stringify([accountId, workspaceId]);
}

export function readPracticeRecords(accountId: string, workspaceId: string): unknown[] {
  if (!safeKeyPart(accountId) || !safeKeyPart(workspaceId)) return [];
  const rows = readJsonValue(practiceKey(accountId, workspaceId));
  return Array.isArray(rows) ? rows : [];
}

export function savePracticeRecords(accountId: string, workspaceId: string, rows: unknown[]): boolean {
  return safeKeyPart(accountId) && safeKeyPart(workspaceId) && Array.isArray(rows)
    && writeJsonValue(practiceKey(accountId, workspaceId), rows);
}

/* Documents offline copies plus local library and editor view preferences. */
const documentLayoutKey = 'visionary.docs.layout';
const documentViewPrefix = 'visionary.docs.view.';
const offlineIndexLimit = 200;

export interface WorkspaceDraftScope {
  accountId: string;
  workspaceId: string;
  computer: boolean;
}

// A plain item ID never identifies a person or storage provider. Leave old
// unscoped entries untouched because their owner cannot be verified locally.
function draftScopeKey(scope: WorkspaceDraftScope): string | null {
  if (!safeKeyPart(scope?.accountId) || !safeKeyPart(scope?.workspaceId) || typeof scope?.computer !== 'boolean') return null;
  return JSON.stringify([scope.accountId, scope.workspaceId, scope.computer ? 'computer' : 'hosted']);
}

function offlineKey(scope: WorkspaceDraftScope, id?: string): string | null {
  const owner = draftScopeKey(scope);
  if (!owner || (id !== undefined && !safeKeyPart(id))) return null;
  return 'visionary.docs.offline.v2.' + owner + (id === undefined ? '.index' : '.item.' + id);
}

function documentViewKey(id: string) { return documentViewPrefix + id; }

export function readOfflineDocumentIndex(scope: WorkspaceDraftScope): string[] {
  const key = offlineKey(scope);
  const value = key ? readJsonValue(key) : null;
  if (!Array.isArray(value)) return [];
  return value.filter(entry => safeKeyPart(entry)).slice(0, offlineIndexLimit);
}

export function readOfflineDocument(scope: WorkspaceDraftScope, id: string): JsonRecord | null {
  const key = offlineKey(scope, id);
  if (!key || !readOfflineDocumentIndex(scope).includes(id)) return null;
  const value = readJsonValue(key);
  return isRecord(value) && isRecord(value.item) && value.item.id === id ? value : null;
}

export function cacheOfflineDocument(scope: WorkspaceDraftScope, id: string, data: unknown): boolean {
  const key = offlineKey(scope, id);
  if (!key || !isRecord(data) || !isRecord(data.item) || data.item.id !== id || !readOfflineDocumentIndex(scope).includes(id)) return false;
  return writeJsonValue(key, { ...data, cachedAt: new Date().toISOString() });
}

export function setOfflineDocumentEnabled(scope: WorkspaceDraftScope, id: string, enabled: boolean): boolean {
  const indexKey = offlineKey(scope);
  const key = offlineKey(scope, id);
  if (!indexKey || !key || !safeKeyPart(id)) return false;
  const next = new Set(readOfflineDocumentIndex(scope));
  if (enabled) next.add(id); else next.delete(id);
  if (next.size > offlineIndexLimit || !writeJsonValue(indexKey, [...next])) return false;
  return enabled || removeRaw(key);
}

export function readDocumentLayout(): 'grid' | 'list' {
  return readRaw(documentLayoutKey) === 'list' ? 'list' : 'grid';
}

export function cacheDocumentLayout(value: unknown): boolean {
  return value === 'list' || value === 'grid' ? writeRaw(documentLayoutKey, value) : false;
}

export interface DocumentViewPreference {
  zoom?: number;
  ruler?: boolean;
  whileTyping?: boolean;
}

export function readDocumentView(itemId: string): DocumentViewPreference {
  if (!safeKeyPart(itemId)) return {};
  const value = readJsonValue(documentViewKey(itemId));
  if (!isRecord(value)) return {};
  const out: DocumentViewPreference = {};
  if (typeof value.zoom === 'number' && Number.isFinite(value.zoom) && value.zoom >= 50 && value.zoom <= 200) out.zoom = value.zoom;
  if (typeof value.ruler === 'boolean') out.ruler = value.ruler;
  if (typeof value.whileTyping === 'boolean') out.whileTyping = value.whileTyping;
  return out;
}

export function cacheDocumentView(itemId: string, value: unknown): boolean {
  if (!safeKeyPart(itemId) || !isRecord(value)) return false;
  const zoom = typeof value.zoom === 'number' && Number.isFinite(value.zoom) && value.zoom >= 50 && value.zoom <= 200 ? value.zoom : 100;
  return writeJsonValue(documentViewKey(itemId), {
    zoom,
    ruler: value.ruler === true,
    whileTyping: value.whileTyping === true,
  });
}

/* Response drafts are private to a signed-in person on one provider. */
function formDraftStorageKey(itemId: unknown, scope: WorkspaceDraftScope): string | null {
  const owner = draftScopeKey(scope);
  return owner && safeKeyPart(itemId) ? 'visionary-forms-draft:v2:' + owner + ':' + itemId : null;
}

export interface FormDraft {
  answers: JsonRecord;
  otherActive: JsonRecord;
  savedAt?: number;
}

export function readFormDraft(itemId: string, scope: WorkspaceDraftScope): FormDraft {
  const storageKey = formDraftStorageKey(itemId, scope);
  if (!storageKey) return { answers: {}, otherActive: {} };
  const value = readJsonValue(storageKey);
  if (!isRecord(value) || !isRecord(value.answers)) return { answers: {}, otherActive: {} };
  return {
    answers: value.answers,
    otherActive: isRecord(value.otherActive) ? value.otherActive : {},
    savedAt: typeof value.savedAt === 'number' && Number.isFinite(value.savedAt) ? value.savedAt : undefined,
  };
}

export function cacheFormDraft(itemId: string, scope: WorkspaceDraftScope, value: unknown): boolean {
  const storageKey = formDraftStorageKey(itemId, scope);
  if (!storageKey || !isRecord(value) || !isRecord(value.answers)) return false;
  return writeJsonValue(storageKey, {
    answers: value.answers,
    otherActive: isRecord(value.otherActive) ? value.otherActive : {},
    savedAt: Date.now(),
  });
}

export function clearFormDraft(itemId: string, scope: WorkspaceDraftScope): boolean {
  const storageKey = formDraftStorageKey(itemId, scope);
  return storageKey ? removeRaw(storageKey) : false;
}

/* Meetings settings and the dismissed-notification-prompt marker. */
// Keep these keys aligned with MEETING_SETTINGS_STORAGE_KEY in lib/meetingFormat.js.
const meetingsSettingsKey = 'visionary:meetings-settings';
const meetingsNotificationDismissedKey = 'visionary:meetings-notification-dismissed';

export function readMeetingSettings(): unknown {
  return readJsonValue(meetingsSettingsKey);
}

export function cacheMeetingSettings(value: unknown): boolean {
  return isRecord(value) ? writeJsonValue(meetingsSettingsKey, value) : false;
}

export function readMeetingNotificationDismissed(): boolean {
  return readRaw(meetingsNotificationDismissedKey) === '1';
}

export function cacheMeetingNotificationDismissed(): boolean {
  return writeRaw(meetingsNotificationDismissedKey, '1');
}

/* Messages display preferences and device-local composer drafts. */
const chatPreferenceKeys = new Set([
  'visionary-chat-mode',
  'visionary-chat-density',
  'visionary-chat-live-markdown',
  'visionary-chat-link-previews',
  'visionary-chat-desktop-notifications',
  'visionary-chat-dnd',
  'visionary-chat-shortcuts',
]);
const chatPreferenceLimit = 200_000;

export function readChatDrafts(scope: WorkspaceDraftScope): string {
  const owner = draftScopeKey(scope);
  return owner ? readRaw('visionary-chat-drafts:v2:' + owner) ?? '' : '';
}

export function cacheChatDrafts(scope: WorkspaceDraftScope, value: string): boolean {
  const owner = draftScopeKey(scope);
  if (!owner || typeof value !== 'string' || value.length > chatPreferenceLimit) return false;
  return writeRaw('visionary-chat-drafts:v2:' + owner, value);
}

export function readChatPreference(key: string, fallback = ''): string {
  if (!chatPreferenceKeys.has(key)) return fallback;
  return readRaw(key) ?? fallback;
}

export function cacheChatPreference(key: string, value: unknown): boolean {
  if (!chatPreferenceKeys.has(key)) return false;
  const text = String(value ?? '');
  if (text.length > chatPreferenceLimit) return false;
  return writeRaw(key, text);
}

/* Notes display settings, custom labels, fired-reminder markers and layout. */
const notesLayoutKey = 'visionary:notes-layout';
const notesSettingsKey = 'visionary:notes-settings';
const notesLabelsKey = 'visionary:notes-labels';
const notesRemindersFiredKey = 'visionary:notes-reminders-fired';
const notesLabelLimit = 50;
const notesFiredLimit = 300;

export function readNoteLayout(): 'grid' | 'list' | null {
  const value = readRaw(notesLayoutKey);
  return value === 'list' || value === 'grid' ? value : null;
}

export function cacheNoteLayout(value: unknown): boolean {
  return value === 'list' || value === 'grid' ? writeRaw(notesLayoutKey, value) : false;
}

export function readNoteSettings(): { addNewItemsToBottom: boolean; moveCheckedToBottom: boolean } {
  const value = readJsonValue(notesSettingsKey);
  const stored = isRecord(value) ? value : {};
  return {
    addNewItemsToBottom: stored.addNewItemsToBottom === true,
    moveCheckedToBottom: stored.moveCheckedToBottom === true,
  };
}

export function cacheNoteSettings(value: unknown): boolean {
  const stored = isRecord(value) ? value : {};
  return writeJsonValue(notesSettingsKey, {
    addNewItemsToBottom: stored.addNewItemsToBottom === true,
    moveCheckedToBottom: stored.moveCheckedToBottom === true,
  });
}

export function readNoteLabels(scope: WorkspaceDraftScope): string[] {
  const owner = draftScopeKey(scope);
  const value = owner ? readJsonValue(notesLabelsKey + ':v2:' + owner) : null;
  return Array.isArray(value)
    ? value.filter((label): label is string => typeof label === 'string' && label.trim().length > 0).slice(0, notesLabelLimit)
    : [];
}

export function cacheNoteLabels(scope: WorkspaceDraftScope, value: unknown): boolean {
  const owner = draftScopeKey(scope);
  if (!owner || !Array.isArray(value)) return false;
  const labels = value.filter((label): label is string => typeof label === 'string' && label.trim().length > 0).slice(0, notesLabelLimit);
  return writeJsonValue(notesLabelsKey + ':v2:' + owner, labels);
}

export function readNoteFiredReminders(scope: WorkspaceDraftScope): string[] {
  const owner = draftScopeKey(scope);
  const value = owner ? readJsonValue(notesRemindersFiredKey + ':v2:' + owner) : null;
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === 'string').slice(-notesFiredLimit)
    : [];
}

export function cacheNoteFiredReminders(scope: WorkspaceDraftScope, value: unknown): boolean {
  const owner = draftScopeKey(scope);
  if (!owner || !Array.isArray(value)) return false;
  const entries = value.filter((entry): entry is string => typeof entry === 'string').slice(-notesFiredLimit);
  return writeJsonValue(notesRemindersFiredKey + ':v2:' + owner, entries);
}

/* Slides view mode preference. */
const slidesViewKey = 'visionary:slides-view';

export function readSlideViewPreference(): string | null {
  const value = readRaw(slidesViewKey);
  return value && /^[a-z0-9-]{1,24}$/.test(value) ? value : null;
}

export function cacheSlideViewPreference(value: unknown): boolean {
  return typeof value === 'string' && /^[a-z0-9-]{1,24}$/.test(value)
    ? writeRaw(slidesViewKey, value)
    : false;
}

/* Tasks sort preference, scoped to the current list or smart view. */
const taskSortPrefix = 'visionary.tasks.sort.';

export function readTaskSortPreference(scopeId: unknown): string | null {
  if (!safeKeyPart(scopeId)) return null;
  const value = readRaw(taskSortPrefix + scopeId);
  return value && /^[a-z0-9-]{1,40}$/.test(value) ? value : null;
}

export function cacheTaskSortPreference(scopeId: unknown, value: unknown): boolean {
  if (!safeKeyPart(scopeId) || typeof value !== 'string' || !/^[a-z0-9-]{1,40}$/.test(value)) return false;
  return writeRaw(taskSortPrefix + scopeId, value);
}
