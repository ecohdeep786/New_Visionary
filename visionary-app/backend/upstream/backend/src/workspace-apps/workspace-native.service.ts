import { BadRequestException, Injectable, NotFoundException, Optional, ServiceUnavailableException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { FirebaseAdminService } from '../auth/firebase/firebase-admin.service';
import { EmailService } from '../email/email.service';
import { WorkspaceFilesService } from '../workspace-files/workspace-files.service';
import { workspaceActivity } from './workspace-activity';
import { WorkspaceAppsAuthority, sha, type Actor, type ItemRow, type Tx } from './workspace-apps.authority';
import { WorkspaceCollabHub } from './workspace-collab.hub';
import {
  appConflict, boundedInteger, escapeCsv, invalidAppRequest, iso, nativeApps, nativeContentReferencesItem, nativeKindToApp,
  parseAppCommand, parseCommandFlexible, resourceMissing, safeJson, scoreForm, unsupportedApp, validateFormAnswers, validateNativeContent,
  type NativeApp,
} from './workspace-apps.contract';
import { fileId } from '../workspace-files/workspace-files.contract';
import { evaluateWorkbook, isFormulaError } from './workspace-sheet-formula';

const isApp = (value: string): value is NativeApp => Object.prototype.hasOwnProperty.call(nativeApps, value);
const formDisplayTypes = new Set(['title_description', 'image', 'video', 'section']);
function formValueEmpty(value: unknown): boolean {
  if (value === undefined || value === null) return true;
  if (typeof value === 'string') return value.trim() === '';
  if (Array.isArray(value)) return value.length === 0;
  if (typeof value === 'object') return Object.keys(value as object).length === 0
    || Object.values(value as Record<string, unknown>).every(entry => formValueEmpty(entry));
  return false;
}
function formatFormAnswer(question: Record<string, any>, value: unknown): string {
  if (formValueEmpty(value)) return '';
  if (question?.type === 'checkbox_grid') {
    return (Array.isArray(question.rows) ? question.rows : []).map((row: string) => {
      const selected = Array.isArray((value as any)?.[row]) ? (value as any)[row] : [];
      return selected.length ? `${row}: ${selected.join(', ')}` : '';
    }).filter(Boolean).join('; ');
  }
  if (question?.type === 'multiple_choice_grid') {
    return (Array.isArray(question.rows) ? question.rows : []).map((row: string) => (
      (value as any)?.[row] ? `${row}: ${(value as any)[row]}` : ''
    )).filter(Boolean).join('; ');
  }
  if (question?.type === 'file_upload' && Array.isArray(value)) {
    return value.map((file: any) => String(file?.name || '')).filter(Boolean).join('; ');
  }
  if (Array.isArray(value)) return value.map(entry => typeof entry === 'object' ? String((entry as any)?.name || '') : String(entry)).filter(Boolean).join('; ');
  return String(value);
}
function responseEmailMode(content: Record<string, any>): 'none' | 'verified' | 'input' {
  if (['none', 'verified', 'input'].includes(content.collectEmailMode)) return content.collectEmailMode;
  return content.collectEmail === false ? 'none' : 'verified';
}
type DirectoryProfile = { displayName: string; photoURL: string; email: string };
function directoryDisplayName(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\x00-\x1f\x7f]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 120);
}
function directoryPhotoURL(value: unknown): string {
  if (typeof value !== 'string') return '';
  const url = value.trim();
  if (!url || url.length > 500 || !/^https?:\/\//i.test(url)) return '';
  return url;
}
function responseSheetColumnLetter(index: number): string {
  let value = Number(index) + 1;
  let out = '';
  while (value > 0) {
    const rem = (value - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    value = Math.floor((value - 1) / 26);
  }
  return out;
}
function responseSheetCellPosition(key: string): { col: number; row: number } | null {
  const match = /^([A-Z]{1,3})([1-9][0-9]{0,4})$/.exec(key);
  if (!match) return null;
  let col = 0;
  for (const char of match[1]) col = col * 26 + (char.charCodeAt(0) - 64);
  return { col, row: Number(match[2]) };
}
function responseSheetAnswerValue(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (Array.isArray(value)) {
    return value.map(entry => {
      if (entry && typeof entry === 'object') return String((entry as any).name || (entry as any).itemId || '');
      return String(entry);
    }).filter(Boolean).join(', ');
  }
  if (typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>)
      .filter(([, entry]) => !formValueEmpty(entry))
      .map(([key, entry]) => `${key}: ${responseSheetAnswerValue(entry)}`).join('; ');
  }
  return String(value);
}
function formatResponseSheetAnswer(question: Record<string, any>, value: unknown): string {
  if (formValueEmpty(value)) return '';
  if (question?.type === 'checkbox_grid') {
    return (Array.isArray(question.rows) ? question.rows : []).map((row: string) => {
      const selected = Array.isArray((value as any)?.[row]) ? (value as any)[row] : [];
      return selected.length ? `${row}: ${selected.join(', ')}` : '';
    }).filter(Boolean).join('; ');
  }
  if (question?.type === 'multiple_choice_grid') {
    return (Array.isArray(question.rows) ? question.rows : []).map((row: string) => (
      (value as any)?.[row] ? `${row}: ${(value as any)[row]}` : ''
    )).filter(Boolean).join('; ');
  }
  return responseSheetAnswerValue(value);
}
function responseCopyMode(content: Record<string, any>): 'off' | 'when_requested' | 'always' {
  return ['off', 'when_requested', 'always'].includes(content.sendResponseCopy) ? content.sendResponseCopy : 'off';
}
function mapFormResponseRow(row: any, content: Record<string, any>) {
  return {
    id: row.id, respondentUid: row.respondent_uid, respondentEmail: row.respondent_email || null,
    schemaRevision: row.schema_revision, answers: safeJson(row.answers, {}), score: row.score,
    submittedAt: row.submitted_at, feedbackReleased: content.releaseFeedback === true || Boolean(row.feedback_released),
    reviewedAt: iso(row.reviewed_at ?? null), reviewedBy: row.reviewed_by || null,
  };
}
const SHEET_SERIAL_EPOCH = Date.UTC(1899, 11, 30);
function sheetDateValue(value: unknown): Date | null {
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value : null;
  if (typeof value === 'number' && Number.isFinite(value)) {
    const date = new Date(SHEET_SERIAL_EPOCH + value * 86400000);
    return Number.isFinite(date.getTime()) ? date : null;
  }
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (!text) return null;
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}(?:\.\d+)?))?)?$/.exec(text);
  if (iso) {
    const year = Number(iso[1]), month = Number(iso[2]), day = Number(iso[3]);
    const hour = Number(iso[4] || 0), minute = Number(iso[5] || 0), second = Number(iso[6] || 0);
    const date = new Date(Date.UTC(year, month - 1, day, hour, minute, Math.floor(second), Math.round((second % 1) * 1000)));
    return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date : null;
  }
  const timeOnly = /^(\d{1,2}):(\d{2})(?::(\d{2}(?:\.\d+)?))?\s*(AM|PM)?$/i.exec(text);
  if (timeOnly) {
    let hour = Number(timeOnly[1]); const minute = Number(timeOnly[2]); const second = Number(timeOnly[3] || 0);
    if (timeOnly[4]) {
      if (hour < 1 || hour > 12) return null;
      const pm = /pm/i.test(timeOnly[4]);
      if (pm && hour !== 12) hour += 12;
      if (!pm && hour === 12) hour = 0;
    }
    if (hour > 23 || minute > 59 || second >= 60) return null;
    return new Date(SHEET_SERIAL_EPOCH + (hour * 3600 + minute * 60 + second) * 1000);
  }
  const parsed = Date.parse(text);
  return Number.isFinite(parsed) ? new Date(parsed) : null;
}
function sheetDatePattern(pattern: string): boolean {
  const bare = String(pattern).replace(/"([^"]*)"/g, '').replace(/\\./g, '');
  return /(?:y{2,}|d{1,4}|h{1,2}|s{1,2}|am\/pm|a\/p)/i.test(bare) && !/[0#]/.test(bare);
}
function formatSheetDatePattern(date: Date, pattern: string): string {
  const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const hour = date.getUTCHours(), minute = date.getUTCMinutes(), second = date.getUTCSeconds();
  const hour12 = hour % 12 === 0 ? 12 : hour % 12;
  const hasAmPm = /am\/pm|a\/p/i.test(pattern);
  let out = '';
  let index = 0;
  const tokens = /^(yyyy|yy|mmmm|mmm|mm|m|dddd|ddd|dd|d|hh|h|ss|s|am\/pm|a\/p)/i;
  while (index < pattern.length) {
    const char = pattern[index];
    if (char === '"') {
      let end = index + 1; let literal = '';
      while (end < pattern.length && pattern[end] !== '"') { literal += pattern[end]; end += 1; }
      out += literal; index = Math.min(pattern.length, end + 1); continue;
    }
    if (char === '\\' && index + 1 < pattern.length) { out += pattern[index + 1]; index += 2; continue; }
    const rest = pattern.slice(index);
    const match = tokens.exec(rest);
    if (match) {
      const token = match[0].toLowerCase();
      const prev = out.slice(-2), next = pattern.slice(index + token.length, index + token.length + 2);
      const isMinute = (token === 'm' || token === 'mm') && (/[hH]/.test(prev) || /^s/i.test(next));
      if (token === 'yyyy') out += String(date.getUTCFullYear());
      else if (token === 'yy') out += String(date.getUTCFullYear()).slice(-2);
      else if (token === 'mmmm') out += months[date.getUTCMonth()];
      else if (token === 'mmm') out += months[date.getUTCMonth()].slice(0, 3);
      else if (isMinute) out += token === 'mm' ? String(minute).padStart(2, '0') : String(minute);
      else if (token === 'mm') out += String(date.getUTCMonth() + 1).padStart(2, '0');
      else if (token === 'm') out += String(date.getUTCMonth() + 1);
      else if (token === 'dddd') out += days[date.getUTCDay()];
      else if (token === 'ddd') out += days[date.getUTCDay()].slice(0, 3);
      else if (token === 'dd') out += String(date.getUTCDate()).padStart(2, '0');
      else if (token === 'd') out += String(date.getUTCDate());
      else if (token === 'hh') out += String(hasAmPm ? hour12 : hour).padStart(2, '0');
      else if (token === 'h') out += String(hasAmPm ? hour12 : hour);
      else if (token === 'ss') out += String(second).padStart(2, '0');
      else if (token === 's') out += String(second);
      else if (token === 'am/pm') out += hour < 12 ? 'AM' : 'PM';
      else if (token === 'a/p') out += hour < 12 ? 'A' : 'P';
      else out += match[0];
      index += match[0].length; continue;
    }
    out += char; index += 1;
  }
  return out;
}
function formatSheetCustomNumber(value: number, pattern: string): string {
  const source = String(pattern || '');
  if (!source) return String(value);
  const sections = source.split(';');
  let section = sections[0]; let negative = value < 0;
  if (negative && sections.length >= 2) { section = sections[1]; negative = false; }
  else if (value === 0 && sections.length >= 3) section = sections[2];
  const cleaned = section.replace(/"([^"]*)"/g, '$1').replace(/\\(.)/g, '$1');
  const match = /[0#][0#,]*(\.[0#]+)?/.exec(cleaned);
  if (!match) return cleaned;
  const token = match[0];
  let prefix = cleaned.slice(0, match.index);
  let suffix = cleaned.slice(match.index + token.length);
  let percent = false;
  if (suffix.includes('%')) { percent = true; suffix = suffix.replace('%', ''); }
  if (prefix.includes('%')) { percent = true; prefix = prefix.replace('%', ''); }
  const dot = token.indexOf('.');
  const integerPart = dot >= 0 ? token.slice(0, dot) : token;
  const decimals = dot >= 0 ? token.slice(dot + 1).length : 0;
  const grouping = integerPart.includes(',');
  const minimumInteger = integerPart.replace(/[,#]/g, '').length;
  const scaled = Math.abs(value) * (percent ? 100 : 1);
  let formatted = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: decimals, maximumFractionDigits: decimals, useGrouping: grouping,
  }).format(scaled);
  if (minimumInteger > 1) {
    const [integerPartText, fraction] = formatted.split('.');
    const digits = integerPartText.replace(/,/g, '').padStart(minimumInteger, '0');
    const grouped = grouping ? digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : digits;
    formatted = fraction !== undefined ? `${grouped}.${fraction}` : grouped;
  }
  return `${negative ? '-' : ''}${prefix}${formatted}${suffix}${percent ? '%' : ''}`;
}
function formatSheetCellValue(raw: unknown, cell: Record<string, any>): string {
  if (raw === null || raw === undefined) return '';
  const format = String(cell?.numberFormat || 'general');
  if (typeof raw === 'string' && raw.startsWith('#')) return raw;
  if (format === 'text') return typeof raw === 'boolean' ? (raw ? 'TRUE' : 'FALSE') : String(raw);
  if (format === 'date' || format === 'time' || format === 'datetime') {
    const date = sheetDateValue(raw);
    if (!date) return String(raw);
    const dateText = new Intl.DateTimeFormat('en-US', { year: 'numeric', month: 'numeric', day: 'numeric', timeZone: 'UTC' }).format(date);
    const timeText = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', second: '2-digit', timeZone: 'UTC' }).format(date).replace(/\u202f/g, ' ');
    return format === 'date' ? dateText : format === 'time' ? timeText : `${dateText}, ${timeText}`;
  }
  if (format === 'custom') {
    const pattern = typeof cell?.numberPattern === 'string' ? cell.numberPattern.trim() : '';
    if (!pattern) return formatSheetCellValue(raw, { ...cell, numberFormat: 'general' });
    if (sheetDatePattern(pattern)) {
      const date = sheetDateValue(raw);
      if (date) return formatSheetDatePattern(date, pattern);
      if (typeof raw !== 'number') return String(raw);
    }
    if (typeof raw === 'number' && Number.isFinite(raw)) return formatSheetCustomNumber(raw, pattern);
    return pattern.includes('@') ? pattern.replace(/@/g, String(raw)) : String(raw);
  }
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return typeof raw === 'boolean' ? (raw ? 'TRUE' : 'FALSE') : String(raw);
  if (format === 'general') return String(raw);
  const digits = Number.isInteger(cell?.decimals) ? Math.max(0, Math.min(4, cell.decimals)) : format === 'percent' ? 0 : 2;
  if (format === 'scientific') {
    const [mantissa, exponent] = raw.toExponential(digits).split('e');
    const sign = exponent.startsWith('-') ? '-' : '+';
    return `${mantissa}E${sign}${exponent.replace(/^[+-]/, '').padStart(2, '0')}`;
  }
  try {
    if (format === 'currency') return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: digits, maximumFractionDigits: digits }).format(raw);
    if (format === 'percent') return new Intl.NumberFormat('en-US', { style: 'percent', minimumFractionDigits: digits, maximumFractionDigits: digits }).format(raw);
    return new Intl.NumberFormat('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(raw);
  } catch { return String(raw); }
}
function escapeCsvCell(text: string, sourceIsText: boolean): string {
  const literal = sourceIsText && /^[=+\-@]/.test(text);
  if (/[",\r\n]/.test(text)) return `"${(literal ? "'" : '') + text.replace(/"/g, '""')}"`;
  return literal ? "'" + text : text;
}

@Injectable()
export class WorkspaceNativeService {
  constructor(
    private readonly authority: WorkspaceAppsAuthority,
    private readonly admin: FirebaseAdminService,
    private readonly files: WorkspaceFilesService,
    @Optional() private readonly collab?: WorkspaceCollabHub,
    @Optional() private readonly email?: EmailService,
  ) {}

  private publish(itemId: string, event: Record<string, unknown>) {
    try { this.collab?.publish(itemId, event); } catch { /* presence delivery is best effort */ }
  }

  private async loadDirectoryProfiles(uids: string[]): Promise<Map<string, DirectoryProfile>> {
    const map = new Map<string, DirectoryProfile>();
    const missing = [...new Set(uids.filter(uid => typeof uid === 'string' && uid))];
    if (!missing.length) return map;
    const auth: any = this.admin.getAuth();
    if (typeof auth?.getUsers === 'function') {
      for (let index = 0; index < missing.length; index += 100) {
        const chunk = missing.slice(index, index + 100);
        try {
          const result = await auth.getUsers(chunk.map(uid => ({ uid })));
          for (const user of result?.users || []) {
            if (!user?.uid) continue;
            map.set(user.uid, {
              displayName: directoryDisplayName(user.displayName),
              photoURL: directoryPhotoURL(user.photoURL),
              email: String(user.email || '').toLowerCase(),
            });
          }
          for (const row of result?.notFound || []) {
            const uid = typeof row === 'string' ? row : row?.uid;
            if (uid && !map.has(uid)) map.set(uid, { displayName: '', photoURL: '', email: '' });
          }
        } catch { /* fall back to per-user lookups below */ }
      }
    }
    for (const uid of missing) {
      if (map.has(uid)) continue;
      try {
        const user = await auth.getUser(uid);
        map.set(uid, {
          displayName: directoryDisplayName(user?.displayName),
          photoURL: directoryPhotoURL(user?.photoURL),
          email: String(user?.email || '').toLowerCase(),
        });
      } catch {
        map.set(uid, { displayName: '', photoURL: '', email: '' });
      }
    }
    return map;
  }

  async directory(actor: Actor, query: Record<string, unknown>) {
    const raw = query?.q;
    if (raw !== undefined && typeof raw !== 'string') throw invalidAppRequest();
    const q = typeof raw === 'string' ? raw.trim().slice(0, 100).toLowerCase() : '';
    return this.authority.transaction(async tx => {
      await this.authority.requireWorkspaceRead(tx, actor);
      const members = await this.authority.workspaceMembers(tx, actor.workspaceId);
      const roleByUid = new Map<string, string>();
      for (const member of members) {
        const prior = roleByUid.get(member.uid);
        if (!prior || member.role === 'OWNER') roleByUid.set(member.uid, member.role);
      }
      const profiles = await this.loadDirectoryProfiles([...roleByUid.keys()]);
      const people: Array<{ uid: string; email: string; displayName: string; photoURL: string; role: string; self: boolean }> = [];
      for (const [uid, role] of roleByUid) {
        const profile = profiles.get(uid) || { displayName: '', photoURL: '', email: '' };
        const email = String(profile.email || '').toLowerCase();
        if (!email) continue;
        if (q && !profile.displayName.toLowerCase().includes(q) && !email.includes(q)) continue;
        people.push({
          uid, email, displayName: profile.displayName, photoURL: profile.photoURL, role, self: uid === actor.uid,
        });
      }
      people.sort((left, right) => Number(right.self) - Number(left.self)
        || (left.displayName || left.email).localeCompare(right.displayName || right.email, 'en', { sensitivity: 'base' })
        || left.uid.localeCompare(right.uid));
      return { people: people.slice(0, 100) };
    });
  }

  async embeddedMedia(actor: Actor, parentItemValue: string, fileItemValue: string) {
    const parentId = fileId(parentItemValue);
    const targetId = fileId(fileItemValue);
    const inspect = () => this.authority.transaction(async tx => {
      await this.authority.requireWorkspaceRead(tx, actor);
      const { access, doc } = await this.authority.requireNative(tx, actor, parentId);
      if (access.item.trashed_at) throw resourceMissing();
      const content = safeJson<Record<string, any>>(doc.content, {});
      if (!nativeContentReferencesItem(doc.app, content, targetId)) throw resourceMissing();
      const [file] = await tx.$queryRaw<ItemRow[]>`
        SELECT i.* FROM workspace_items i WHERE i.id = ${targetId}::uuid`;
      if (!file || file.trashed_at || file.workspace_id !== access.item.workspace_id
        || file.kind === 'folder' || file.kind === 'shortcut' || !file.storage_key) throw resourceMissing();
      return { workspaceId: access.item.workspace_id, revision: file.current_revision, storageKey: file.storage_key };
    });
    const scope = await inspect();
    const media = await this.files.readEmbeddedContent(scope.workspaceId, targetId, scope.revision, scope.storageKey);
    const fresh = await inspect();
    if (fresh.revision !== scope.revision || fresh.storageKey !== scope.storageKey) throw resourceMissing();
    return media;
  }

  async formResponderLink(actor: Actor, itemId: string, input: unknown) {
    parseAppCommand(input, [] as const);
    const id = fileId(itemId);
    return this.authority.transaction(async tx => {
      await this.authority.lockItemForEdit(tx, actor, id, false);
      const { access, doc } = await this.authority.requireNative(tx, actor, id, 'forms');
      const content = safeJson<Record<string, any>>(doc.content, {});
      if (content.published !== true) throw appConflict('form_not_published', 'Publish this form before copying a response link.');
      return { url: `/dashboard/forms?item=${encodeURIComponent(access.item.id)}&fill=1` };
    });
  }

  async collabTicket(actor: Actor, itemId: string) {
    if (!this.collab) throw new ServiceUnavailableException({ code: 'collab_unavailable', message: 'Live collaboration is not available right now.' });
    const admission = await this.authority.transaction(async tx => {
      await this.authority.requireWorkspaceRead(tx, actor);
      const { access, doc } = await this.authority.requireNative(tx, actor, itemId);
      const canEdit = (access.role === 'owner' || access.role === 'editor') && !access.item.trashed_at;
      return {
        itemId: access.item.id, app: doc.app, revision: access.item.current_revision, name: access.item.name, role: access.role,
        canEdit, canComment: canEdit || access.role === 'commenter',
      };
    });
    let displayName = '';
    try {
      const user = await this.admin.getAuth().getUser(actor.uid);
      displayName = user.displayName || user.email || '';
    } catch { displayName = ''; }
    const ticket = this.collab.issueTicket({
      uid: actor.uid, workspaceId: actor.workspaceId, itemId: admission.itemId,
      sessionId: actor.sessionId || '', displayName,
    });
    return { version: 1, ...admission, ...ticket };
  }

  async activity(actor: Actor, query: Record<string, unknown>) {
    return workspaceActivity(this.authority, actor, query, this.files.metadataEnabled());
  }

  private requireApp(appValue: string) {
    const app = appValue as NativeApp;
    if (!isApp(app)) throw unsupportedApp();
    return { app, kind: nativeApps[app] };
  }

  async list(actor: Actor, appValue: string, query: Record<string, unknown>) {
    const { app, kind } = this.requireApp(appValue);
    return this.authority.nativeList(actor, app, kind, query);
  }

  async create(actor: Actor, appValue: string, input: unknown) {
    const { app, kind } = this.requireApp(appValue);
    const result = await this.authority.nativeCreate(actor, app, kind, input);
    return result;
  }

  async detail(actor: Actor, itemId: string) {
    return this.authority.nativeDetail(actor, itemId);
  }

  async save(actor: Actor, itemId: string, input: unknown) {
    const result = await this.authority.nativeSave(actor, itemId, input);
    this.publish(result.item.id, { type: 'document-changed', revision: result.revision, updatedBy: actor.uid, app: result.app, updatedAt: result.updatedAt });
    return result;
  }

  async rename(actor: Actor, itemId: string, input: unknown) {
    const result = await this.authority.nativeRename(actor, itemId, input);
    this.publish(result.item.id, { type: 'document-changed', revision: result.revision, updatedBy: actor.uid, app: result.app, updatedAt: result.updatedAt, renamed: true });
    return result;
  }

  async trash(actor: Actor, itemId: string, input: unknown) {
    const result = await this.authority.nativeTrash(actor, itemId, input);
    this.publish(result.item.id, { type: 'document-changed', revision: result.revision, updatedBy: actor.uid, app: result.app, updatedAt: result.updatedAt, trashed: true });
    return result;
  }

  async restore(actor: Actor, itemId: string, input: unknown) {
    const result = await this.authority.nativeRestore(actor, itemId, input);
    this.publish(result.item.id, { type: 'document-changed', revision: result.revision, updatedBy: actor.uid, app: result.app, updatedAt: result.updatedAt, restored: true });
    return result;
  }

  async deleteForever(actor: Actor, itemId: string, input: unknown) {
    return this.authority.nativeDeleteForever(actor, itemId, input);
  }

  async emptyTrash(actor: Actor, query: Record<string, unknown>, input: unknown) {
    if (!query || typeof query !== 'object' || Array.isArray(query)
      || Object.keys(query).some(key => key !== 'app') || typeof query.app !== 'string') {
      throw invalidAppRequest();
    }
    const { app, kind } = this.requireApp(query.app);
    return this.authority.nativeEmptyTrash(actor, app, kind, input);
  }

  async revisions(actor: Actor, itemId: string) {
    return this.authority.nativeRevisions(actor, itemId);
  }

  async restoreRevision(actor: Actor, itemId: string, revision: unknown, input: unknown) {
    const result = await this.authority.nativeRestoreRevision(actor, itemId, revision, input);
    this.publish(result.item.id, { type: 'document-changed', revision: result.revision, updatedBy: actor.uid, app: result.app, updatedAt: result.updatedAt, restoredFrom: Number(revision) || null });
    return result;
  }

  async comments(actor: Actor, itemId: string, query: Record<string, unknown> = {}) {
    return this.authority.listNativeComments(actor, itemId, query);
  }
  async addComment(actor: Actor, itemId: string, input: unknown) {
    const result = await this.authority.addNativeComment(actor, itemId, input);
    this.publish(itemId, { type: 'comment-added', comment: result.comment });
    return result;
  }
  async editComment(actor: Actor, commentId: string, input: unknown) {
    const result = await this.authority.editNativeComment(actor, commentId, input);
    this.publish(result.itemId, { type: 'comment-updated', comment: result.comment });
    return result;
  }
  async deleteComment(actor: Actor, commentId: string, input: unknown) {
    const result = await this.authority.deleteNativeComment(actor, commentId, input);
    this.publish(result.itemId, { type: 'comment-deleted', commentId: result.commentId, deletedIds: result.deletedIds || [result.commentId] });
    return result;
  }
  async assignComment(actor: Actor, commentId: string, input: unknown) {
    const result = await this.authority.assignNativeComment(actor, commentId, input);
    this.publish(result.itemId, { type: 'comment-updated', comment: result.comment });
    return result;
  }
  async reactComment(actor: Actor, commentId: string, input: unknown) {
    const result = await this.authority.reactNativeComment(actor, commentId, input);
    this.publish(result.itemId, { type: 'comment-reaction', commentId: result.commentId, reactions: result.reactions });
    return result;
  }
  async resolveComment(actor: Actor, commentId: string, input: unknown) {
    const result = await this.authority.resolveNativeComment(actor, commentId, input);
    this.publish(result.itemId, { type: 'comment-updated', comment: result.comment });
    return result;
  }
  async acceptSuggestion(actor: Actor, commentId: string, input: unknown) {
    const result = await this.authority.acceptNativeSuggestion(actor, commentId, input);
    this.publish(result.item.id, { type: 'document-changed', revision: result.revision, updatedBy: actor.uid, app: result.app, updatedAt: result.updatedAt });
    this.publish(result.item.id, { type: 'comment-updated', comment: result.comment });
    return result;
  }
  async decideInlineSuggestion(actor: Actor, itemId: string, suggestionId: string, input: unknown) {
    const result = await this.authority.decideInlineSuggestion(actor, itemId, suggestionId, input);
    this.publish(result.item.id, { type: 'document-changed', revision: result.revision, updatedBy: actor.uid, app: result.app, updatedAt: result.updatedAt, suggestionId });
    return result;
  }

  async evaluateSheets(actor: Actor, input: unknown) {
    await this.authority.transaction(async tx => { await this.authority.requireWorkspaceRead(tx, actor); });
    if (!input || typeof input !== 'object' || !Array.isArray((input as any).sheets)) throw invalidAppRequest('Workbook data is invalid.');
    try {
      const values = evaluateWorkbook((input as any).sheets);
      return { values };
    } catch (error: any) {
      if (isFormulaError(error)) throw invalidAppRequest(`Formula error: ${error.error}`);
      throw invalidAppRequest('Workbook formulas could not be calculated.');
    }
  }

  // ---------- Forms ----------
  private async syncLinkedFormSheet(tx: Tx, actor: Actor, formItem: ItemRow, formContent: Record<string, any>) {
    const rawSheetId = formContent?.linkedSheetId;
    if (rawSheetId === undefined || rawSheetId === null || rawSheetId === '') return null;
    if (typeof rawSheetId !== 'string' || !/^[a-f0-9-]{36}$/i.test(rawSheetId)) return { synced: false, error: 'invalid_link' };
    const sheetId = rawSheetId;
    const [sheet] = await tx.$queryRaw<any[]>`
      SELECT i.id, i.workspace_id, i.owner_uid, i.kind, i.name, i.current_revision, i.trashed_at, d.app, d.content
      FROM workspace_items i JOIN workspace_native_documents d ON d.item_id = i.id
      WHERE i.id = ${sheetId}::uuid AND i.workspace_id = ${formItem.workspace_id}
      FOR UPDATE`;
    if (!sheet || sheet.trashed_at || sheet.kind !== 'sheet' || sheet.app !== 'sheets') {
      return { synced: false, error: 'sheet_unavailable' };
    }
    const workbook = safeJson<Record<string, any>>(sheet.content, {});
    if (!workbook || typeof workbook !== 'object' || !Array.isArray(workbook.sheets) || !workbook.sheets.length) {
      return { synced: false, sheetId, error: 'sheet_unavailable' };
    }
    const sheets = workbook.sheets.map((entry: any) => entry && typeof entry === 'object' ? { ...entry } : entry);
    let targetIndex = sheets.findIndex((entry: any) => entry?.id === 'sheet-1');
    if (targetIndex < 0) targetIndex = sheets.findIndex((entry: any) => entry?.name === 'Form Responses 1');
    if (targetIndex < 0) targetIndex = 0;
    const target = sheets[targetIndex];
    if (!target || typeof target !== 'object' || Array.isArray(target)) return { synced: false, sheetId, error: 'sheet_unavailable' };

    const responses = await tx.$queryRaw<any[]>`
      SELECT id, respondent_email, answers, score, submitted_at
      FROM workspace_form_responses WHERE form_item_id = ${formItem.id}::uuid
      ORDER BY submitted_at DESC, id DESC LIMIT 1000`;
    // The workbook has at most 1,000 rows including its header. Never
    // replace a complete snapshot with a truncated set and report success.
    if (responses.length >= 1000) return { synced: false, sheetId, error: 'workbook_limit' };
    const questions = Array.isArray(formContent.questions) ? formContent.questions : [];
    const answerable = questions.filter((question: any) => question && typeof question === 'object' && !formDisplayTypes.has(String(question.type)));
    const headers = ['Timestamp', 'Respondent', 'Score', ...answerable.map((question: any) => String(question.title || 'Question').slice(0, 200))];
    const existingCells = target.cells && typeof target.cells === 'object' && !Array.isArray(target.cells) ? { ...target.cells } : {};
    const cellNonEmpty = (cell: any) => Boolean(cell && ((cell.v !== undefined && cell.v !== null && cell.v !== '') || (cell.f !== undefined && cell.f !== '')));
    let oldHeaderWidth = 0;
    for (let col = 1; col <= 200; col += 1) {
      if (!cellNonEmpty(existingCells[responseSheetColumnLetter(col - 1) + '1'])) break;
      oldHeaderWidth = col;
    }
    const scanWidth = Math.max(oldHeaderWidth, headers.length);
    let oldDataRows = 0;
    for (let row = 2; row <= 1001; row += 1) {
      let any = false;
      for (let col = 1; col <= scanWidth; col += 1) {
        if (cellNonEmpty(existingCells[responseSheetColumnLetter(col - 1) + row])) { any = true; break; }
      }
      if (!any) break;
      oldDataRows = row - 1;
    }
    const maxWidth = scanWidth;
    const maxRow = Math.max(oldDataRows + 1, responses.length + 1);
    const setCell = (key: string, value: unknown, header = false) => {
      const existing = existingCells[key];
      const { v: _oldV, f: _oldF, ...style } = existing && typeof existing === 'object' && !Array.isArray(existing) ? existing : {};
      const hasStyle = Object.keys(style).length > 0;
      if (value === '' || value === null || value === undefined) {
        if (hasStyle) existingCells[key] = style;
        else delete existingCells[key];
        return;
      }
      existingCells[key] = { ...style, v: value, ...(header && existing === undefined ? { bold: true } : {}) };
    };
    for (const key of Object.keys(existingCells)) {
      const position = responseSheetCellPosition(key);
      if (position && position.row <= maxRow && position.col <= maxWidth) setCell(key, '');
    }
    headers.forEach((header, index) => setCell(responseSheetColumnLetter(index) + '1', String(header).slice(0, 1000), true));
    responses.forEach((response, index) => {
      const answers = safeJson<Record<string, any>>(response.answers, {});
      const submitted = response.submitted_at ? new Date(response.submitted_at) : null;
      const timestamp = submitted && Number.isFinite(submitted.getTime()) ? submitted.toISOString() : '';
      const values: unknown[] = [
        timestamp, response.respondent_email || '', response.score ?? '',
        ...answerable.map((question: any) => formatResponseSheetAnswer(question, answers[question.id])),
      ];
      values.forEach((raw, column) => {
        if (raw === '' || raw === null || raw === undefined) return;
        const value = typeof raw === 'string' ? raw.slice(0, 1000) : raw;
        setCell(responseSheetColumnLetter(column) + (index + 2), value);
      });
    });
    const nextTarget = {
      ...target,
      id: target.id || 'sheet-1',
      name: target.name || 'Form Responses 1',
      cells: existingCells,
      rowCount: Math.min(1000, Math.max(Number(target.rowCount) || 0, 200, responses.length + 40)),
      colCount: Math.min(1000, Math.max(Number(target.colCount) || 0, 26, headers.length)),
    };
    sheets[targetIndex] = nextTarget;
    const nextWorkbook: Record<string, any> = {
      ...workbook,
      sheets,
      linkedFormId: formItem.id,
      linkedFormTitle: String(formContent.title || formItem.name || 'Form').slice(0, 180),
    };
    if (!nextWorkbook.activeSheetId || !sheets.some((entry: any) => entry?.id === nextWorkbook.activeSheetId)) {
      nextWorkbook.activeSheetId = nextTarget.id;
    }
    let validated: Record<string, any>;
    try { validated = validateNativeContent('sheets', nextWorkbook); }
    catch { return { synced: false, sheetId, error: 'workbook_limit' }; }
    if (JSON.stringify(validated) === JSON.stringify(workbook)) return { synced: true, sheetId };
    const nextRevision = Number(sheet.current_revision) + 1;
    await tx.$executeRaw`
      UPDATE workspace_native_documents SET content = ${JSON.stringify(validated)}::jsonb, revision = ${nextRevision},
        updated_by = ${actor.uid}, updated_at = clock_timestamp() WHERE item_id = ${sheetId}::uuid`;
    await tx.$executeRaw`
      UPDATE workspace_items SET current_revision = ${nextRevision}, updated_by = ${actor.uid}, updated_at = clock_timestamp()
      WHERE id = ${sheetId}::uuid`;
    await tx.$executeRaw`
      INSERT INTO workspace_item_revisions(id, item_id, revision, kind, name, size_bytes, created_by)
      VALUES (${randomUUID()}::uuid, ${sheetId}::uuid, ${nextRevision}, ${sheet.kind}, ${sheet.name}, 0, ${actor.uid})`;
    await tx.$executeRaw`
      INSERT INTO workspace_resource_revisions(id, item_id, revision, content, created_by)
      VALUES (${randomUUID()}::uuid, ${sheetId}::uuid, ${nextRevision}, ${JSON.stringify(validated)}::jsonb, ${actor.uid})`;
    return { synced: true, sheetId, revision: nextRevision };
  }

  async publishForm(actor: Actor, itemId: string, input: unknown) {
    const command = parseAppCommand(input, ['published'] as const);
    if (typeof command.published !== 'boolean') throw invalidAppRequest();
    const payloadDigest = sha(['forms.publish', itemId, command.published]);
    return this.authority.transaction(async tx => {
      const replay = await this.authority.replayCommand(tx, actor.uid, command.commandId, 'apps.forms.publish', payloadDigest);
      if (replay) return replay;
      await this.authority.lockItemForEdit(tx, actor, itemId, false);
      const { access, doc } = await this.authority.requireNative(tx, actor, itemId, 'forms');
      const content = safeJson<Record<string, any>>(doc.content, {});
      if (command.published && !(Array.isArray(content.questions) && content.questions.length)) throw invalidAppRequest('Add at least one question before publishing.');
      const next = validateNativeContent('forms', {
        ...content,
        ...(command.published ? { acceptingResponses: content.acceptingResponses !== false } : {}),
        published: command.published,
        publishedRevision: access.item.current_revision + 1,
      });
      await this.authority.updateNativeContent(tx, actor, itemId, next, access.item.current_revision);
      const fresh = await this.authority.requireNative(tx, actor, itemId, 'forms');
      const result = await this.authority.nativeDetailValue(tx, actor, fresh.access, fresh.doc);
      await this.authority.recordCommand(tx, actor.uid, access.item.workspace_id, command.commandId, 'apps.forms.publish', payloadDigest, result);
      return result;
    });
  }

  private async actorEmail(uid: string) {
    try {
      const user = await this.admin.getAuth().getUser(uid);
      if (!user?.email) throw Error();
      return user.email.toLowerCase();
    } catch { throw new NotFoundException({ code: 'recipient_unavailable', message: 'Your verified account email is unavailable.' }); }
  }

  async submitForm(actor: Actor, itemId: string, input: unknown) {
    const command = parseAppCommand(input, ['answers'] as const);
    const payloadDigest = sha(['forms.submit', itemId, command.answers]);
    const outcome = await this.authority.transaction(async tx => {
      await this.authority.requireWorkspaceRead(tx, actor);
      // Follow File's lock order. A shared lock prevents a simultaneous
      // grant change or workbook save while allowing other respondents.
      const initial = await this.authority.requireItem(tx, actor, itemId);
      await tx.$queryRaw`SELECT uid FROM persons WHERE uid IN (${actor.uid}, ${initial.item.owner_uid}) ORDER BY uid FOR SHARE`;
      // A first response has no row to lock. Serialize on the form before
      // checking capacity or retries, then recheck access after any wait.
      await tx.$queryRaw`SELECT item_id FROM workspace_native_documents
        WHERE item_id = ${initial.item.id}::uuid AND app = 'forms' FOR NO KEY UPDATE`;
      await this.authority.requireWorkspaceRead(tx, actor);
      const { access, doc } = await this.authority.requireNative(tx, actor, itemId, 'forms');
      const canManage = access.workspaceAccess && access.role !== 'viewer';
      const replay = await this.authority.replayCommand(tx, actor.uid, command.commandId, 'apps.forms.submit', payloadDigest);
      if (replay) {
        // Older receipts included the private workbook ID and revision.
        if (!canManage) delete replay.sheetSync;
        return { result: replay, copy: null };
      }
      const content = safeJson<Record<string, any>>(doc.content, {});
      if (content.published !== true) throw appConflict('form_not_published', 'This form is not accepting responses.');
      const closedMessage = typeof content.closedMessage === 'string' && content.closedMessage.trim()
        ? content.closedMessage.trim() : 'This form is no longer accepting responses.';
      if (content.acceptingResponses === false) throw appConflict('not_accepting_responses', closedMessage);
      if (typeof content.closeDate === 'string' && content.closeDate.trim()) {
        const closes = Date.parse(content.closeDate);
        if (Number.isFinite(closes) && closes <= Date.now()) throw appConflict('not_accepting_responses', closedMessage);
      }
      const [existing] = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM workspace_form_responses
        WHERE form_item_id = ${access.item.id}::uuid AND respondent_uid = ${actor.uid}
        ORDER BY submitted_at DESC, id DESC LIMIT 1 FOR UPDATE`;
      const editing = Boolean(existing) && content.allowResponseEditing === true;
      const limit = Number.isInteger(content.responseLimit) ? content.responseLimit : 0;
      if (!editing && limit > 0) {
        const [countRow] = await tx.$queryRaw<{ count: number }[]>`
          SELECT count(*)::int AS count FROM workspace_form_responses WHERE form_item_id = ${access.item.id}::uuid`;
        if (Number(countRow?.count || 0) >= limit) throw appConflict('response_limit_reached', closedMessage);
      }
      const answers = validateFormAnswers(content, command.answers);
      const rawAnswers = command.answers && typeof command.answers === 'object' && !Array.isArray(command.answers)
        ? command.answers as Record<string, any> : {};
      const emailMode = responseEmailMode(content);
      let respondentEmail = '';
      if (emailMode === 'verified') respondentEmail = await this.actorEmail(actor.uid);
      else if (emailMode === 'input') {
        const supplied = typeof rawAnswers.__respondentEmail === 'string' ? rawAnswers.__respondentEmail.trim().toLowerCase() : '';
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(supplied) || supplied.length > 254) throw invalidAppRequest('Enter a valid email address.');
        respondentEmail = supplied;
      }
      if (existing && !editing && content.allowMultiple !== true) throw appConflict('already_submitted', 'You have already submitted this form.');
      const scored = scoreForm(content, answers);
      const released = content.releaseFeedback === true;
      const schemaRevision = access.item.current_revision;
      let responseId: string;
      if (editing) {
        responseId = existing.id;
        await tx.$executeRaw`
          UPDATE workspace_form_responses SET answers = ${JSON.stringify(answers)}::jsonb, score = ${scored.score},
            schema_revision = ${schemaRevision}, schema_snapshot = ${JSON.stringify(content)}::jsonb,
            feedback_released = ${released}, submitted_at = clock_timestamp(), updated_at = clock_timestamp()
          WHERE id = ${responseId}::uuid AND form_item_id = ${access.item.id}::uuid`;
      } else {
        responseId = randomUUID();
        await tx.$executeRaw`
          INSERT INTO workspace_form_responses(id, form_item_id, respondent_uid, respondent_email, schema_revision, schema_snapshot, answers, score, feedback_released)
          VALUES (${responseId}::uuid, ${access.item.id}::uuid, ${actor.uid}, ${respondentEmail}, ${schemaRevision},
            ${JSON.stringify(content)}::jsonb, ${JSON.stringify(answers)}::jsonb, ${scored.score}, ${released})`;
      }
      const result: Record<string, any> = {
        submitted: true, edited: editing, responseId, formId: access.item.id, schemaRevision,
        feedbackReleased: released, score: released ? scored.score : null, maxScore: released ? scored.maxScore : null,
        ...(released ? { feedback: scored.feedback } : {}),
      };
      const sheetSync = await this.syncLinkedFormSheet(tx, actor, access.item, content);
      if (sheetSync && canManage) result.sheetSync = sheetSync;
      await this.authority.recordCommand(tx, actor.uid, actor.workspaceId, command.commandId, 'apps.forms.submit', payloadDigest, result);
      const copyMode = responseCopyMode(content);
      let copy: { email: string; formTitle: string; summary: string } | null = null;
      const wantsCopy = copyMode === 'always' || (copyMode === 'when_requested' && rawAnswers.__sendCopy === true);
      if (wantsCopy) {
        const recipient = emailMode === 'none'
          ? (typeof rawAnswers.__copyEmail === 'string' ? rawAnswers.__copyEmail.trim().toLowerCase() : '')
          : respondentEmail;
        if (recipient) {
          const questions = Array.isArray(content.questions)
            ? content.questions.filter((question: any) => !formDisplayTypes.has(String(question.type))) : [];
          const summary = questions.map((question: any) => `${String(question.title || question.id)}: ${formatFormAnswer(question, answers[question.id])}`).join('\n');
          copy = { email: recipient, formTitle: String(content.title || 'Form'), summary };
        }
      }
      return { result, copy };
    });
    if (outcome.copy && this.email) {
      try { await this.email.sendFormResponseCopy(outcome.copy.email, outcome.copy.formTitle, outcome.copy.summary); }
      catch { /* response copy delivery is best effort and must not fail the saved response */ }
    }
    return outcome.result;
  }

  async myFormResponse(actor: Actor, itemId: string) {
    return this.authority.transaction(async tx => {
      await this.authority.requireWorkspaceRead(tx, actor);
      const { access, doc } = await this.authority.requireNative(tx, actor, itemId, 'forms');
      const content = safeJson<Record<string, any>>(doc.content, {});
      const [row] = await tx.$queryRaw<any[]>`
        SELECT id, schema_revision, schema_snapshot, answers, score, submitted_at, feedback_released
        FROM workspace_form_responses
        WHERE form_item_id = ${access.item.id}::uuid AND respondent_uid = ${actor.uid}
        ORDER BY submitted_at DESC LIMIT 1`;
      if (!row) return { submitted: false, response: null };
      const released = content.releaseFeedback === true || Boolean(row.feedback_released);
      const answers = safeJson<Record<string, any>>(row.answers, {});
      const snapshot = safeJson<Record<string, any>>(row.schema_snapshot, content);
      const scored = scoreForm(snapshot, answers);
      return {
        submitted: true,
        allowResponseEditing: content.allowResponseEditing === true,
        response: {
          id: row.id, schemaRevision: row.schema_revision, answers,
          submittedAt: row.submitted_at, feedbackReleased: released,
          score: released ? row.score : null,
          maxScore: released ? scored.maxScore : null,
          ...(released ? { feedback: scored.feedback } : {}),
        },
      };
    });
  }

  async formResponses(actor: Actor, itemId: string) {
    return this.authority.transaction(async tx => {
      await this.authority.requireWorkspaceRead(tx, actor);
      const { access, doc } = await this.authority.requireNative(tx, actor, itemId, 'forms');
      const content = safeJson<Record<string, any>>(doc.content, {});
      const canManage = access.workspaceAccess && access.role !== 'viewer';
      const summaryOnly = access.workspaceAccess && content.published === true && content.showResultsSummary === true;
      if (!canManage && !summaryOnly) throw resourceMissing();
      const rows = await tx.$queryRaw<any[]>`
        SELECT id, respondent_uid, respondent_email, schema_revision, answers, score, submitted_at, feedback_released, reviewed_at, reviewed_by
        FROM workspace_form_responses WHERE form_item_id = ${access.item.id}::uuid ORDER BY submitted_at DESC LIMIT 1000`;
      const questions = Array.isArray(content.questions) ? content.questions : [];
      const summary = questions.map((question: any) => {
        const rawValues = rows.map(row => safeJson<Record<string, any>>(row.answers, {})[question.id]);
        const values = rawValues.filter(value => !formValueEmpty(value));
        const counts: Record<string, number> = {};
        const numericValues: number[] = [];
        if (['multiple_choice', 'dropdown', 'checkboxes', 'picture_choice', 'rating', 'star_rating', 'date', 'time'].includes(question.type)) {
          for (const value of values) {
            if (question.type === 'rating' || question.type === 'star_rating') {
              const numeric = typeof value === 'number' ? value : Number(value);
              if (Number.isFinite(numeric)) {
                numericValues.push(numeric);
                counts[String(numeric)] = (counts[String(numeric)] || 0) + 1;
              }
              continue;
            }
            for (const option of Array.isArray(value) ? value : [value]) {
              if (formValueEmpty(option)) continue;
              counts[String(option)] = (counts[String(option)] || 0) + 1;
            }
          }
        } else if (question.type === 'number') {
          for (const value of values) {
            const numeric = typeof value === 'number' ? value : Number(value);
            if (Number.isFinite(numeric)) numericValues.push(numeric);
          }
        }
        const item: Record<string, any> = {
          id: question.id, title: question.title, type: question.type, answered: values.length, counts,
          average: ['number', 'rating', 'star_rating'].includes(question.type) && numericValues.length
            ? numericValues.reduce((a, b) => a + b, 0) / numericValues.length : null,
        };
        if (question.type === 'multiple_choice_grid' || question.type === 'checkbox_grid') {
          const rowLabels = Array.isArray(question.rows) ? question.rows : [];
          const colLabels = Array.isArray(question.columns) ? question.columns : [];
          const rowCounts: Record<string, Record<string, number>> = {};
          const colCounts: Record<string, number> = {};
          for (const rowLabel of rowLabels) rowCounts[rowLabel] = {};
          for (const colLabel of colLabels) colCounts[colLabel] = 0;
          for (const value of values) {
            if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
            for (const rowLabel of rowLabels) {
              const selected = question.type === 'checkbox_grid'
                ? (Array.isArray((value as any)[rowLabel]) ? (value as any)[rowLabel] : [])
                : ((value as any)[rowLabel] ? [(value as any)[rowLabel]] : []);
              for (const column of selected) {
                if (!colLabels.includes(column)) continue;
                rowCounts[rowLabel][column] = (rowCounts[rowLabel][column] || 0) + 1;
                colCounts[column] += 1;
              }
            }
          }
          item.gridRows = rowLabels.map((label: string) => ({ label, counts: rowCounts[label] }));
          item.gridColumns = colLabels.map((label: string) => ({ label, count: colCounts[label] }));
        }
        return item;
      });
      const scoredMeta = scoreForm(content, {});
      return {
        formId: access.item.id, schemaRevision: access.item.current_revision, published: Boolean(content.published),
        maxScore: scoredMeta.graded ? scoredMeta.maxScore : null,
        total: rows.length,
        responses: canManage ? rows.map(row => mapFormResponseRow(row, content)) : [],
        summary,
      };
    });
  }

  async exportFormCsv(actor: Actor, itemId: string) {
    const data = await this.formResponses(actor, itemId);
    const detail = await this.authority.nativeDetail(actor, itemId, 'forms');
    const allQuestions = Array.isArray(detail.content.questions) ? detail.content.questions : [];
    const questions = allQuestions.filter((question: any) => !formDisplayTypes.has(String(question.type)));
    const graded = scoreForm(detail.content, {}).graded;
    const header = ['Submitted at', 'Respondent', ...(graded ? ['Score'] : []), ...questions.map((q: any) => {
      const title = String(q.title || q.id);
      return title;
    })];
    const lines = [header.map(escapeCsv).join(',')];
    for (const response of data.responses) {
      const row = [response.submittedAt ? new Date(response.submittedAt).toISOString() : '', response.respondentEmail || ''];
      if (graded) row.push(response.score ?? '');
      for (const question of questions) row.push(formatFormAnswer(question, response.answers?.[question.id]));
      lines.push(row.map(escapeCsv).join(','));
    }
    return { filename: `form-${itemId}.csv`, csv: lines.join('\r\n') + '\r\n' };
  }

  async updateFormResponse(actor: Actor, itemId: string, responseIdValue: unknown, input: unknown) {
    const command = parseCommandFlexible(input, ['score', 'feedbackReleased'] as const);
    if (command.score === undefined && command.feedbackReleased === undefined) throw invalidAppRequest();
    if (command.score !== undefined && command.score !== null
      && (typeof command.score !== 'number' || !Number.isFinite(command.score) || command.score < 0 || command.score > 100000)) throw invalidAppRequest('Check the score.');
    if (command.feedbackReleased !== undefined && typeof command.feedbackReleased !== 'boolean') throw invalidAppRequest('Check the release state.');
    const responseId = fileId(responseIdValue);
    const payloadDigest = sha(['forms.response.review', itemId, responseId, command.score ?? null, command.feedbackReleased ?? null]);
    return this.authority.transaction(async tx => {
      const access = await this.authority.lockItemForEdit(tx, actor, itemId, false);
      const { access: freshAccess, doc } = await this.authority.requireNative(tx, actor, itemId, 'forms');
      const replay = await this.authority.replayCommand(tx, actor.uid, command.commandId, 'apps.forms.response.review', payloadDigest);
      if (replay) return replay;
      const [existing] = await tx.$queryRaw<any[]>`
        SELECT id FROM workspace_form_responses WHERE id = ${responseId}::uuid AND form_item_id = ${freshAccess.item.id}::uuid`;
      if (!existing) throw resourceMissing();
      const content = safeJson<Record<string, any>>(doc.content, {});
      if (command.score !== undefined && command.feedbackReleased !== undefined) {
        await tx.$executeRaw`
          UPDATE workspace_form_responses SET score = ${command.score}, feedback_released = ${command.feedbackReleased},
            reviewed_at = clock_timestamp(), reviewed_by = ${actor.uid}, updated_at = clock_timestamp()
          WHERE id = ${responseId}::uuid AND form_item_id = ${freshAccess.item.id}::uuid`;
      } else if (command.score !== undefined) {
        await tx.$executeRaw`
          UPDATE workspace_form_responses SET score = ${command.score},
            reviewed_at = clock_timestamp(), reviewed_by = ${actor.uid}, updated_at = clock_timestamp()
          WHERE id = ${responseId}::uuid AND form_item_id = ${freshAccess.item.id}::uuid`;
      } else {
        await tx.$executeRaw`
          UPDATE workspace_form_responses SET feedback_released = ${command.feedbackReleased},
            reviewed_at = clock_timestamp(), reviewed_by = ${actor.uid}, updated_at = clock_timestamp()
          WHERE id = ${responseId}::uuid AND form_item_id = ${freshAccess.item.id}::uuid`;
      }
      const [row] = await tx.$queryRaw<any[]>`
        SELECT id, respondent_uid, respondent_email, schema_revision, answers, score, submitted_at, feedback_released, reviewed_at, reviewed_by
        FROM workspace_form_responses WHERE id = ${responseId}::uuid AND form_item_id = ${freshAccess.item.id}::uuid`;
      const result: Record<string, any> = mapFormResponseRow(row, content);
      const sheetSync = await this.syncLinkedFormSheet(tx, actor, access.item, content);
      if (sheetSync) result.sheetSync = sheetSync;
      await this.authority.recordCommand(tx, actor.uid, access.item.workspace_id, command.commandId, 'apps.forms.response.review', payloadDigest, result);
      return result;
    });
  }

  async deleteFormResponse(actor: Actor, itemId: string, responseIdValue: unknown, input: unknown) {
    const command = parseAppCommand(input, [] as const);
    const responseId = fileId(responseIdValue);
    const payloadDigest = sha(['forms.response.delete', itemId, responseId]);
    return this.authority.transaction(async tx => {
      const access = await this.authority.lockItemForEdit(tx, actor, itemId, false);
      const { doc } = await this.authority.requireNative(tx, actor, itemId, 'forms');
      const replay = await this.authority.replayCommand(tx, actor.uid, command.commandId, 'apps.forms.response.delete', payloadDigest);
      if (replay) return replay;
      const rows = await tx.$queryRaw<{ id: string }[]>`
        DELETE FROM workspace_form_responses WHERE id = ${responseId}::uuid AND form_item_id = ${access.item.id}::uuid RETURNING id`;
      if (!rows.length) throw resourceMissing();
      const content = safeJson<Record<string, any>>(doc.content, {});
      const result: Record<string, any> = { responseId, deleted: true };
      const sheetSync = await this.syncLinkedFormSheet(tx, actor, access.item, content);
      if (sheetSync) result.sheetSync = sheetSync;
      await this.authority.recordCommand(tx, actor.uid, access.item.workspace_id, command.commandId, 'apps.forms.response.delete', payloadDigest, result);
      return result;
    });
  }

  async deleteAllFormResponses(actor: Actor, itemId: string, input: unknown) {
    const command = parseAppCommand(input, [] as const);
    const payloadDigest = sha(['forms.responses.clear', itemId]);
    return this.authority.transaction(async tx => {
      const access = await this.authority.lockItemForEdit(tx, actor, itemId, false);
      const { doc } = await this.authority.requireNative(tx, actor, itemId, 'forms');
      const replay = await this.authority.replayCommand(tx, actor.uid, command.commandId, 'apps.forms.responses.clear', payloadDigest);
      if (replay) return replay;
      const deleted = await tx.$executeRaw`DELETE FROM workspace_form_responses WHERE form_item_id = ${access.item.id}::uuid`;
      const content = safeJson<Record<string, any>>(doc.content, {});
      const result: Record<string, any> = { deleted: Number(deleted) || 0 };
      const sheetSync = await this.syncLinkedFormSheet(tx, actor, access.item, content);
      if (sheetSync) result.sheetSync = sheetSync;
      await this.authority.recordCommand(tx, actor.uid, access.item.workspace_id, command.commandId, 'apps.forms.responses.clear', payloadDigest, result);
      return result;
    });
  }

  async exportSheetCsv(actor: Actor, itemId: string) {
    return this.authority.transaction(async tx => {
      await this.authority.requireWorkspaceRead(tx, actor);
      const { access, doc } = await this.authority.requireNative(tx, actor, itemId, 'sheets');
      const content = safeJson<Record<string, any>>(doc.content, {});
      const sheets = Array.isArray(content.sheets) ? content.sheets : [];
      const active = sheets.find((sheet: any) => sheet.id === content.activeSheetId) || sheets[0];
      if (!active) throw invalidAppRequest('This workbook has no worksheet.');
      let evaluated: Record<string, any> = {};
      try { evaluated = evaluateWorkbook(sheets)[String(active.id)] || {}; }
      catch { throw invalidAppRequest('Workbook formulas could not be calculated.'); }
      // Export the populated extent, including spilled formula values.
      // Visit stored cells rather than scanning every possible position.
      const rows = Math.min(Number(active.rowCount) || 1000, 1000);
      const cols = Math.min(Number(active.colCount) || 1000, 1000);
      const cells = active.cells && typeof active.cells === 'object' ? active.cells : {};
      const grid: string[][] = [];
      let width = 0;
      for (const key of new Set([...Object.keys(cells), ...Object.keys(evaluated)])) {
        const position = responseSheetCellPosition(key);
        if (!position || position.row > rows || position.col > cols) continue;
        const cell = cells[key];
        const raw = Object.prototype.hasOwnProperty.call(evaluated, key) ? evaluated[key] : cell?.v;
        if ((raw === '' || raw == null) && cell?.f === undefined) continue;
        const row = grid[position.row - 1] ??= [];
        row[position.col - 1] = escapeCsvCell(formatSheetCellValue(raw, cell || {}), typeof raw === 'string');
        width = Math.max(width, position.col);
      }
      const filename = `sheet-${access.item.id}.csv`;
      if (!grid.length) return { filename, csv: '' };
      const lines: string[] = [];
      for (const row of grid) {
        if (!row) { lines.push(','.repeat(width - 1)); continue; }
        row.length = width;
        lines.push(row.join(','));
      }
      return { filename, csv: lines.join('\r\n') + '\r\n' };
    });
  }

}
