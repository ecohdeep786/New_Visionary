import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { fileId, parseCommand } from '../workspace-files/workspace-files.contract';

export const nativeApps = {
  documents: 'document', notes: 'note', sheets: 'sheet', slides: 'slide', forms: 'form',
  canvas: 'canvas', projects: 'project',
} as const;
export type NativeApp = keyof typeof nativeApps;
export type NativeKind = typeof nativeApps[NativeApp];
export const nativeKinds = Object.values(nativeApps) as NativeKind[];
export const nativeKindToApp: Record<string, NativeApp> = Object.fromEntries(
  Object.entries(nativeApps).map(([app, kind]) => [kind, app]),
) as Record<string, NativeApp>;
export const taskListKind = 'tasklist';

export const nativeRoutes: Record<string, string> = {
  document: '/dashboard/documents', note: '/dashboard/notes', sheet: '/dashboard/sheets', slide: '/dashboard/slides',
  form: '/dashboard/forms', canvas: '/dashboard/canvas',
  project: '/dashboard/projects', tasklist: '/dashboard/tasks',
};

export const unsupportedApp = () => new NotFoundException({ code: 'app_unavailable', message: 'This app is not available yet.' });
export const workspaceUnavailable = () => new NotFoundException({ code: 'file_unavailable', message: 'This workspace is not available.' });
export const resourceMissing = () => new NotFoundException({ code: 'file_unavailable', message: 'This item is no longer available.' });
export const invalidAppRequest = (message = 'Check the details and try again.') => new BadRequestException(message);
export const appConflict = (code: string, message: string, extra: Record<string, unknown> = {}) => new ConflictException({ code, message, ...extra });

export function appName(value: unknown, max = 180): string {
  if (typeof value !== 'string') throw invalidAppRequest();
  const name = value.trim();
  if (!name || name.length > max || /[\x00-\x1f\x7f]/u.test(name)) throw invalidAppRequest();
  return name;
}
export function appText(value: unknown, max = 10000, optional = false): string {
  if ((value === undefined || value === null) && optional) return '';
  if (typeof value !== 'string') throw invalidAppRequest();
  const text = value.trim();
  if (text.length > max) throw invalidAppRequest('This text is too long.');
  return text;
}
export function safeJson<T>(value: unknown, fallback: T): T {
  if (value === null || value === undefined) return fallback;
  if (typeof value === 'string') { try { return JSON.parse(value) as T; } catch { return fallback; } }
  return value as T;
}
export function iso(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}
export function isoRequired(value: Date | string): string { return iso(value) || new Date(0).toISOString(); }
export function optionalUuid(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  return fileId(value);
}
export function safeHttpUrl(value: unknown, optional = true): string {
  if ((value === null || value === undefined || value === '') && optional) return '';
  if (typeof value !== 'string' || value.length > 2000) throw invalidAppRequest('Enter a valid link.');
  const url = value.trim();
  if (!/^(https?:|mailto:)/i.test(url)) throw invalidAppRequest('Only http, https and mailto links are allowed.');
  try { if (url.startsWith('mailto:')) return url; const parsed = new URL(url); return parsed.toString(); }
  catch { throw invalidAppRequest('Enter a valid link.'); }
}
export function validDateOnly(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}
export function safeSlug(value: unknown): string {
  if (typeof value !== 'string') throw invalidAppRequest('Enter a valid page address.');
  const slug = value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64);
  if (!slug || slug.length < 2) throw invalidAppRequest('Enter a valid page address.');
  return slug;
}
export function validTimeZone(value: unknown, fallback = 'UTC'): string {
  const zone = typeof value === 'string' && value.trim() ? value.trim() : fallback;
  if (zone.length > 64) throw invalidAppRequest('Choose a valid time zone.');
  try { new Intl.DateTimeFormat('en', { timeZone: zone }).format(new Date()); return zone; }
  catch { throw invalidAppRequest('Choose a valid time zone.'); }
}
export function parseAppCommand<T extends string>(input: unknown, fields: readonly T[]) {
  return parseCommand(input, fields);
}
/** Flexible command envelope for domain services with optional/nullable fields. */
export function parseCommandFlexible<T extends string>(input: unknown, allowed: readonly T[], required: readonly T[] = []): { version: 1; commandId: string } & Record<T, any> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw invalidAppRequest();
  const row = input as Record<string, unknown>;
  if (row.version !== 1 || typeof row.commandId !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-[0-9a-f]{4}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(row.commandId)) throw invalidAppRequest();
  for (const key of Object.keys(row)) if (key !== 'version' && key !== 'commandId' && !allowed.includes(key as T)) throw invalidAppRequest();
  for (const key of required) if (!Object.prototype.hasOwnProperty.call(row, key)) throw invalidAppRequest();
  return { ...row, version: 1, commandId: row.commandId.toLowerCase() } as any;
}
export function parseDate(value: unknown, required = false): Date | null {
  if (value === null || value === undefined || value === '') { if (required) throw invalidAppRequest('Choose a valid date and time.'); return null; }
  const date = new Date(String(value));
  if (!Number.isFinite(date.getTime())) throw invalidAppRequest('Choose a valid date and time.');
  return date;
}
export function boundedInteger(value: unknown, min: number, max: number, fallback: number): number {
  if (value === null || value === undefined || value === '') return fallback;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) throw invalidAppRequest();
  return parsed;
}

/** Validate native content structure and cap payload size. No HTML is stored; renderers use structured React output. */
export function validateNativeContent(app: NativeApp | 'tasks', content: unknown): Record<string, any> {
  if (!content || typeof content !== 'object' || Array.isArray(content)) throw invalidAppRequest('The app content is invalid.');
  const size = Buffer.byteLength(JSON.stringify(content), 'utf8');
  if (size > 1_500_000) throw invalidAppRequest('This item is too large to save.');
  const value = content as Record<string, any>;
  if (Array.isArray(value.blocks) && value.blocks.length > 2500) throw invalidAppRequest('This item has too many blocks.');
  if (app === 'notes') validateBlocks(value.blocks, 2500);
  if (app === 'documents') {
    const texts = (check: any) => { if (check !== undefined && (typeof check !== 'string' || check.length > 180)) throw invalidAppRequest('Check the document details.'); };
    texts(value.title);
    const validateDocumentBlocks = (blocks: any, limit: number) => {
      if (blocks === undefined) return;
      validateBlocks(blocks, limit);
      for (const block of blocks || []) {
        if (!block || typeof block !== 'object') throw invalidAppRequest();
        const type = String(block.type || 'paragraph');
        if (!['heading1', 'heading2', 'heading3', 'paragraph', 'bullets', 'numbers', 'checklist', 'table', 'image', 'math', 'divider', 'pageBreak', 'code', 'chips', 'bookmark', 'signature'].includes(type)) throw invalidAppRequest('Unsupported document block.');
        if (type === 'table') {
          if (!Array.isArray(block.rows) || block.rows.length > 100 || block.rows.some((row: any) => !Array.isArray(row) || row.length > 20 || row.some((cell: any) => typeof cell !== 'string' || cell.length > 500))) throw invalidAppRequest('Check the table contents.');
        }
        if (type === 'image' && block.itemId && !/^[a-f0-9-]{36}$/i.test(String(block.itemId))) throw invalidAppRequest('Check the attached image.');
        if (type === 'image' && block.src) safeHttpUrl(block.src);
        if (type === 'code') {
          if (typeof block.code !== 'string' || block.code.length > 20000) throw invalidAppRequest('Check the code block.');
          if (block.language !== undefined && (typeof block.language !== 'string' || block.language.length > 24)) throw invalidAppRequest('Check the code language.');
        }
        if (type === 'chips') {
          if (!Array.isArray(block.chips) || block.chips.length > 20) throw invalidAppRequest('Check the smart chips.');
          for (const chip of block.chips) {
            if (!chip || typeof chip !== 'object' || !['date', 'person', 'file', 'event', 'task', 'status'].includes(chip.kind)) throw invalidAppRequest('Check the smart chips.');
            if (typeof chip.label !== 'string' || chip.label.length > 200 || (chip.detail !== undefined && (typeof chip.detail !== 'string' || chip.detail.length > 300))) throw invalidAppRequest('Check the smart chips.');
            if (chip.itemId && !/^[a-f0-9-]{36}$/i.test(String(chip.itemId))) throw invalidAppRequest('Check the smart chips.');
          }
        }
        if (type === 'bookmark') {
          if (typeof block.url !== 'string' || block.url.length > 2000) throw invalidAppRequest('Check the bookmark.');
          safeHttpUrl(block.url);
          if (block.title !== undefined && (typeof block.title !== 'string' || block.title.length > 300)) throw invalidAppRequest('Check the bookmark.');
          if (block.description !== undefined && (typeof block.description !== 'string' || block.description.length > 1000)) throw invalidAppRequest('Check the bookmark.');
        }
        if (type === 'signature') {
          for (const key of ['signer', 'role', 'date', 'note']) if (block[key] !== undefined && (typeof block[key] !== 'string' || block[key].length > 500)) throw invalidAppRequest('Check the sign-off.');
        }
        if (Array.isArray(block.items) && block.items.length > 200) throw invalidAppRequest('This list is too long.');
        if (Array.isArray(block.runs)) validateRuns(block.runs);
      }
    };
    validateDocumentBlocks(value.blocks, 2500);
    if (value.tabs !== undefined) {
      if (!Array.isArray(value.tabs) || value.tabs.length < 1 || value.tabs.length > 50) throw invalidAppRequest('A document needs between 1 and 50 tabs.');
      for (const tab of value.tabs) {
        if (!tab || typeof tab !== 'object' || typeof tab.id !== 'string' || !tab.id || tab.id.length > 100 || typeof tab.title !== 'string' || !tab.title.trim() || tab.title.length > 180) throw invalidAppRequest('Check the document tabs.');
        validateDocumentBlocks(tab.blocks, 2500);
      }
      if (value.activeTabId !== undefined && !value.tabs.some((tab: any) => tab.id === value.activeTabId)) throw invalidAppRequest('Check the active document tab.');
    }
    if (value.reusableBlocks !== undefined) {
      if (!Array.isArray(value.reusableBlocks) || value.reusableBlocks.length > 40) throw invalidAppRequest('Too many saved blocks.');
      for (const saved of value.reusableBlocks) {
        if (!saved || typeof saved !== 'object' || typeof saved.id !== 'string' || typeof saved.name !== 'string' || !saved.name.trim() || saved.name.length > 120) throw invalidAppRequest('Check the saved block.');
        validateDocumentBlocks(saved.blocks, 20);
      }
    }
    if (value.pageless !== undefined && typeof value.pageless !== 'boolean') throw invalidAppRequest('Check the page setup.');
    if (value.orientation !== undefined && !['portrait', 'landscape'].includes(value.orientation)) throw invalidAppRequest('Check the page orientation.');
    if (value.paperSize !== undefined && !['A4', 'Letter'].includes(value.paperSize)) throw invalidAppRequest('Check the paper size.');
    if (value.margins !== undefined && !['narrow', 'normal', 'wide'].includes(value.margins)) throw invalidAppRequest('Check the page margins.');
    for (const key of ['header', 'footer']) if (value[key] !== undefined && (typeof value[key] !== 'string' || value[key].length > 2000)) throw invalidAppRequest('Check the document header or footer.');
  }
  if (app === 'notes') {
    if (value.title !== undefined && (typeof value.title !== 'string' || value.title.length > 180)) throw invalidAppRequest('Check the note title.');
    if (value.notebook !== undefined && (typeof value.notebook !== 'string' || value.notebook.length > 80)) throw invalidAppRequest('Check the notebook name.');
    if (value.pinned !== undefined && typeof value.pinned !== 'boolean') throw invalidAppRequest('Check the note pin.');
    if (value.tags !== undefined) {
      if (!Array.isArray(value.tags) || value.tags.length > 30 || value.tags.some((tag: any) => typeof tag !== 'string' || tag.length > 40)) throw invalidAppRequest('Use fewer tags.');
    }
    if (value.checklist !== undefined) {
      if (!Array.isArray(value.checklist) || value.checklist.length > 300) throw invalidAppRequest('This checklist is too long.');
      for (const item of value.checklist) {
        if (!item || typeof item !== 'object' || typeof item.text !== 'string' || item.text.length > 1000 || typeof item.done !== 'boolean') throw invalidAppRequest('Check the checklist.');
      }
    }
    const noteFile = (file: any) => {
      if (!file || typeof file !== 'object' || typeof file.itemId !== 'string' || !/^[a-f0-9-]{36}$/i.test(file.itemId)) throw invalidAppRequest('Check the note attachment.');
      if (typeof file.name !== 'string' || !file.name || file.name.length > 200) throw invalidAppRequest('Check the note attachment.');
      if (file.mimeType !== undefined && (typeof file.mimeType !== 'string' || file.mimeType.length > 120)) throw invalidAppRequest('Check the note attachment.');
    };
    if (value.attachment !== undefined && value.attachment !== null) noteFile(value.attachment);
    if (value.attachments !== undefined) {
      if (!Array.isArray(value.attachments) || value.attachments.length > 20) throw invalidAppRequest('A note can have up to 20 attachments.');
      value.attachments.forEach(noteFile);
    }
    if (value.linkedNotes !== undefined) {
      if (!Array.isArray(value.linkedNotes) || value.linkedNotes.length > 30) throw invalidAppRequest('Too many linked notes.');
      for (const link of value.linkedNotes) {
        if (!link || typeof link !== 'object' || typeof link.id !== 'string' || !link.id || link.id.length > 100 || typeof link.title !== 'string' || link.title.length > 180) throw invalidAppRequest('Check the linked note.');
      }
    }
    if (value.reminderAt !== undefined && value.reminderAt !== null && (typeof value.reminderAt !== 'string' || value.reminderAt.length > 40 || Number.isNaN(Date.parse(value.reminderAt)))) throw invalidAppRequest('Check the note reminder.');
  }
  if (app === 'sheets') {
    if (!Array.isArray(value.sheets) || value.sheets.length < 1 || value.sheets.length > 20) throw invalidAppRequest('A workbook needs between 1 and 20 sheets.');
    if (value.activeSheetId !== undefined && (typeof value.activeSheetId !== 'string' || value.activeSheetId.length > 100)) throw invalidAppRequest('Check the active sheet.');
    if (value.activeSheetId !== undefined && !value.sheets.some((sheet: any) => sheet?.id === value.activeSheetId)) throw invalidAppRequest('Check the active sheet.');
    const hexColor = (input: unknown) => typeof input === 'string' && /^#[0-9a-f]{6}$/i.test(input);
    let cells = 0;
    for (const sheet of value.sheets) {
      if (!sheet || typeof sheet !== 'object' || typeof sheet.name !== 'string' || !sheet.name.trim() || sheet.name.length > 80) throw invalidAppRequest('Check the worksheet name.');
      if (sheet.id !== undefined && (typeof sheet.id !== 'string' || !sheet.id || sheet.id.length > 100)) throw invalidAppRequest('Check the worksheet.');
      if (sheet.cells && (typeof sheet.cells !== 'object' || Array.isArray(sheet.cells))) throw invalidAppRequest();
      const entries = Object.entries(sheet.cells || {});
      cells += entries.length;
      if (cells > 6000) throw invalidAppRequest('This workbook has too many populated cells.');
      for (const [key, cell] of entries) {
        if (!/^[A-Z]{1,3}[1-9][0-9]{0,4}$/.test(key)) throw invalidAppRequest('Check the cell references.');
        if (!cell || typeof cell !== 'object' || Array.isArray(cell)) throw invalidAppRequest('Check the cell contents.');
        const valueCell = cell as Record<string, unknown>;
        if (valueCell.f !== undefined && (typeof valueCell.f !== 'string' || valueCell.f.length > 500)) throw invalidAppRequest('This formula is too long.');
        if (valueCell.v !== undefined && valueCell.v !== null) {
          if (typeof valueCell.v === 'number') { if (!Number.isFinite(valueCell.v)) throw invalidAppRequest('Check the cell value.'); }
          else if (typeof valueCell.v === 'string') { if (valueCell.v.length > 1000) throw invalidAppRequest('This cell text is too long.'); }
          else if (typeof valueCell.v !== 'boolean') throw invalidAppRequest('Check the cell value.');
        }
        for (const flag of ['bold', 'italic', 'underline']) if (valueCell[flag] !== undefined && typeof valueCell[flag] !== 'boolean') throw invalidAppRequest('Check the cell formatting.');
        if (valueCell.align !== undefined && !['left', 'center', 'right'].includes(String(valueCell.align))) throw invalidAppRequest('Check the cell alignment.');
        if (valueCell.numberFormat !== undefined && !['general', 'number', 'currency', 'percent'].includes(String(valueCell.numberFormat))) throw invalidAppRequest('Check the cell number format.');
        if (valueCell.decimals !== undefined && (!Number.isInteger(valueCell.decimals) || (valueCell.decimals as number) < 0 || (valueCell.decimals as number) > 4)) throw invalidAppRequest('Check the cell number format.');
        for (const colorKey of ['color', 'fill']) if (valueCell[colorKey] !== undefined && !hexColor(valueCell[colorKey])) throw invalidAppRequest('Check the cell color.');
      }
      for (const field of ['rowCount', 'colCount', 'frozenRows', 'frozenCols']) if (sheet[field] !== undefined && (!Number.isInteger(sheet[field]) || sheet[field] < 0 || sheet[field] > 1000)) throw invalidAppRequest('Check the worksheet size.');
      if (sheet.color !== undefined && !hexColor(sheet.color)) throw invalidAppRequest('Check the worksheet color.');
      if (sheet.filter !== undefined) {
        if (!sheet.filter || typeof sheet.filter !== 'object' || Array.isArray(sheet.filter) || !Number.isInteger(sheet.filter.col) || sheet.filter.col < 0 || sheet.filter.col > 25 || typeof sheet.filter.value !== 'string' || sheet.filter.value.length > 300) throw invalidAppRequest('Check the worksheet filter.');
      }
      if (sheet.charts !== undefined) {
        if (!Array.isArray(sheet.charts) || sheet.charts.length > 20) throw invalidAppRequest('A sheet can contain up to 20 charts.');
        for (const chart of sheet.charts) {
          if (!chart || typeof chart !== 'object' || typeof chart.id !== 'string' || !chart.id || chart.id.length > 100) throw invalidAppRequest('Check the chart.');
          if (!['bar', 'line', 'pie'].includes(String(chart.type))) throw invalidAppRequest('Unsupported chart type.');
          if (typeof chart.range !== 'string' || chart.range.length > 40) throw invalidAppRequest('Check the chart range.');
          if (chart.title !== undefined && (typeof chart.title !== 'string' || chart.title.length > 120)) throw invalidAppRequest('Check the chart title.');
        }
      }
    }
  }
  if (app === 'slides') {
    if (!Array.isArray(value.slides) || value.slides.length < 1 || value.slides.length > 120) throw invalidAppRequest('A deck needs between 1 and 120 slides.');
    const hex = (input: unknown) => typeof input === 'string' && /^#[0-9a-f]{6}$/i.test(input);
    if (value.theme !== undefined) {
      if (!value.theme || typeof value.theme !== 'object' || Array.isArray(value.theme)) throw invalidAppRequest('Check the deck theme.');
      for (const key of ['background', 'foreground', 'accent']) if (value.theme[key] !== undefined && !hex(value.theme[key])) throw invalidAppRequest('Check the deck theme colors.');
      if (value.theme.font !== undefined && !['system', 'serif'].includes(String(value.theme.font))) throw invalidAppRequest('Check the deck theme font.');
      if (value.theme.id !== undefined && (typeof value.theme.id !== 'string' || value.theme.id.length > 40)) throw invalidAppRequest('Check the deck theme.');
    }
    for (const slide of value.slides) {
      if (!slide || typeof slide !== 'object') throw invalidAppRequest();
      if (slide.id !== undefined && (typeof slide.id !== 'string' || !slide.id || slide.id.length > 100)) throw invalidAppRequest('Check the slide.');
      if (slide.hidden !== undefined && typeof slide.hidden !== 'boolean') throw invalidAppRequest('Check whether the slide is hidden.');
      if (slide.background !== undefined && !hex(slide.background)) throw invalidAppRequest('Check the slide background.');
      if (slide.notes !== undefined && (typeof slide.notes !== 'string' || slide.notes.length > 6000)) throw invalidAppRequest('This slide note is too long.');
      if (slide.elements !== undefined && !Array.isArray(slide.elements)) throw invalidAppRequest('Check the slide objects.');
      if (Array.isArray(slide.elements) && slide.elements.length > 120) throw invalidAppRequest('This slide has too many objects.');
      for (const el of slide.elements || []) {
        if (!el || typeof el !== 'object' || !['text', 'shape', 'image', 'line', 'chart'].includes(el.type)) throw invalidAppRequest('Unsupported slide object.');
        if (el.text !== undefined && (typeof el.text !== 'string' || el.text.length > 6000)) throw invalidAppRequest('This slide text is too long.');
        if (el.src) safeHttpUrl(el.src);
        for (const key of ['x', 'y', 'w', 'h']) if (el[key] !== undefined && (typeof el[key] !== 'number' || !Number.isFinite(el[key]) || el[key] < -5000 || el[key] > 5000)) throw invalidAppRequest('Check the slide object position.');
        if (el.itemId !== undefined && el.itemId !== null && !/^[a-f0-9-]{36}$/i.test(String(el.itemId))) throw invalidAppRequest('Check the slide image.');
        if (el.alt !== undefined && (typeof el.alt !== 'string' || el.alt.length > 300)) throw invalidAppRequest('Check the slide image description.');
        for (const key of ['color', 'fill']) if (el[key] !== undefined && !hex(el[key])) throw invalidAppRequest('Check the slide object color.');
        if (el.size !== undefined && (typeof el.size !== 'number' || !Number.isFinite(el.size) || el.size < 8 || el.size > 240)) throw invalidAppRequest('Check the slide text size.');
        if (el.weight !== undefined && (typeof el.weight !== 'number' || !Number.isFinite(el.weight) || el.weight < 100 || el.weight > 900)) throw invalidAppRequest('Check the slide text weight.');
        if (el.align !== undefined && !['left', 'center', 'right'].includes(String(el.align))) throw invalidAppRequest('Check the slide text alignment.');
        for (const flag of ['italic', 'underline']) if (el[flag] !== undefined && typeof el[flag] !== 'boolean') throw invalidAppRequest('Check the slide text style.');
        if (el.shape !== undefined && !['rect', 'pill', 'circle', 'line', 'triangle', 'star'].includes(String(el.shape))) throw invalidAppRequest('Unsupported slide shape.');
        if (el.radius !== undefined && (typeof el.radius !== 'string' || el.radius.length > 12)) throw invalidAppRequest('Check the slide shape.');
        if (el.chartType !== undefined && !['bar', 'line', 'pie'].includes(String(el.chartType))) throw invalidAppRequest('Unsupported slide chart type.');
        for (const key of ['labels', 'values']) if (el[key] !== undefined && (typeof el[key] !== 'string' || el[key].length > 1000)) throw invalidAppRequest('Check the slide chart data.');
      }
    }
  }
  if (app === 'forms') {
    const formCopy = (input: unknown, max: number) => { if (input !== undefined && input !== null && (typeof input !== 'string' || input.length > max)) throw invalidAppRequest('Check the form text.'); };
    formCopy(value.welcomeTitle, 180); formCopy(value.welcomeDescription, 2000); formCopy(value.buttonLabel, 40);
    formCopy(value.confirmationTitle, 180); formCopy(value.confirmationMessage, 2000);
    if (value.questions !== undefined && !Array.isArray(value.questions)) throw invalidAppRequest();
    if (!Array.isArray(value.questions) || value.questions.length > 100) throw invalidAppRequest('A form can contain up to 100 questions.');
    const formTypes = ['short_text', 'long_text', 'multiple_choice', 'checkboxes', 'dropdown', 'date', 'number', 'rating', 'picture_choice'];
    for (const q of value.questions) {
      if (!q || typeof q !== 'object' || !formTypes.includes(q.type)) throw invalidAppRequest('Unsupported question type.');
      if (!Array.isArray(q.options || [])) throw invalidAppRequest();
      if (Array.isArray(q.options) && (q.options.length > 100 || q.options.some((option: any) => typeof option !== 'string' || option.length > 200))) throw invalidAppRequest('Check the question options.');
      if (q.description !== undefined && (typeof q.description !== 'string' || q.description.length > 1000)) throw invalidAppRequest('This question description is too long.');
      if (q.type === 'rating') {
        const min = q.scaleMin === undefined ? 1 : q.scaleMin; const max = q.scaleMax === undefined ? 5 : q.scaleMax;
        if (!Number.isInteger(min) || !Number.isInteger(max) || (min !== 0 && min !== 1) || max > 10 || max - min < 1) throw invalidAppRequest('Check the rating scale.');
        if (q.lowLabel !== undefined && (typeof q.lowLabel !== 'string' || q.lowLabel.length > 60)) throw invalidAppRequest('Check the rating labels.');
        if (q.highLabel !== undefined && (typeof q.highLabel !== 'string' || q.highLabel.length > 60)) throw invalidAppRequest('Check the rating labels.');
      }
      if (q.type === 'picture_choice') {
        if (!Array.isArray(q.options) || !q.options.length) throw invalidAppRequest('Add at least one picture option.');
        if (q.optionImages !== undefined) {
          if (!Array.isArray(q.optionImages) || q.optionImages.length > 100) throw invalidAppRequest('Check the picture options.');
          for (const image of q.optionImages) if (image !== null && image !== undefined && image !== '' && (typeof image !== 'string' || !/^[a-f0-9-]{36}$/i.test(image))) throw invalidAppRequest('Check the picture option image.');
        }
      }
    }
    if (value.theme !== undefined) {
      if (!value.theme || typeof value.theme !== 'object' || Array.isArray(value.theme)) throw invalidAppRequest('Check the form theme.');
      if (value.theme.accent !== undefined && (typeof value.theme.accent !== 'string' || !/^#[0-9a-f]{6}$/i.test(value.theme.accent))) throw invalidAppRequest('Check the form theme color.');
      if (value.theme.style !== undefined && !['card', 'plain'].includes(String(value.theme.style))) throw invalidAppRequest('Check the form theme style.');
    }
  }
  if (app === 'canvas') {
    if (!Array.isArray(value.nodes) || value.nodes.length > 600) throw invalidAppRequest('This board has too many objects.');
    if (value.edges !== undefined && !Array.isArray(value.edges)) throw invalidAppRequest();
    if (Array.isArray(value.edges) && value.edges.length > 1200) throw invalidAppRequest('This board has too many connectors.');
    const boardColor = (input: unknown) => typeof input === 'string' && /^#[0-9a-f]{6}$/i.test(input);
    const boardNodeIds = new Set<string>();
    for (const node of value.nodes) {
      if (!node || typeof node !== 'object' || !['sticky', 'shape', 'text', 'image', 'group'].includes(node.type)) throw invalidAppRequest('Unsupported board object.');
      if (typeof node.id !== 'string' || !node.id || node.id.length > 100 || boardNodeIds.has(node.id)) throw invalidAppRequest('Check the board object.');
      boardNodeIds.add(node.id);
      for (const key of ['x', 'y', 'w', 'h']) if (!Number.isFinite(Number(node[key]))) throw invalidAppRequest('Check the board object position.');
      if (node.text !== undefined && (typeof node.text !== 'string' || node.text.length > 6000)) throw invalidAppRequest('This board text is too long.');
      if (node.color !== undefined && !boardColor(node.color)) throw invalidAppRequest('Check the board object color.');
      if (node.shape !== undefined && !['rect', 'circle'].includes(String(node.shape))) throw invalidAppRequest('Unsupported board shape.');
      if (node.itemId !== undefined && node.itemId !== null && (typeof node.itemId !== 'string' || !/^[a-f0-9-]{36}$/i.test(node.itemId))) throw invalidAppRequest('Check the board image.');
      if (node.groupId !== undefined && node.groupId !== null && (typeof node.groupId !== 'string' || node.groupId.length > 100)) throw invalidAppRequest('Check the board group.');
      if (node.votes !== undefined) {
        if (!Array.isArray(node.votes) || node.votes.length > 200 || node.votes.some((vote: any) => typeof vote !== 'string' || !vote || vote.length > 128)) throw invalidAppRequest('Check the board votes.');
      }
      if (node.src) safeHttpUrl(node.src);
    }
    const boardEdgeIds = new Set<string>();
    for (const edge of value.edges || []) {
      if (!edge || typeof edge !== 'object' || typeof edge.id !== 'string' || !edge.id || edge.id.length > 100 || boardEdgeIds.has(edge.id)) throw invalidAppRequest('Check the board connector.');
      boardEdgeIds.add(edge.id);
      if (typeof edge.from !== 'string' || typeof edge.to !== 'string' || !boardNodeIds.has(edge.from) || !boardNodeIds.has(edge.to) || edge.from === edge.to) throw invalidAppRequest('Check the board connector endpoints.');
      if (edge.label !== undefined && (typeof edge.label !== 'string' || edge.label.length > 120)) throw invalidAppRequest('This connector label is too long.');
      if (edge.style !== undefined && !['solid', 'dashed'].includes(String(edge.style))) throw invalidAppRequest('Check the connector style.');
    }
    if (value.viewport !== undefined) {
      if (!value.viewport || typeof value.viewport !== 'object' || Array.isArray(value.viewport)) throw invalidAppRequest('Check the board view.');
      for (const key of ['x', 'y', 'zoom']) if (value.viewport[key] !== undefined && !Number.isFinite(Number(value.viewport[key]))) throw invalidAppRequest('Check the board view.');
    }
  }
  if (app === 'projects') {
    if (value.status !== undefined && !['active', 'paused', 'done'].includes(String(value.status))) throw invalidAppRequest('Choose a valid project status.');
    if (value.summary !== undefined && (typeof value.summary !== 'string' || value.summary.length > 2000)) throw invalidAppRequest('This summary is too long.');
    if (value.notes !== undefined && (typeof value.notes !== 'string' || value.notes.length > 12000)) throw invalidAppRequest('These notes are too long.');
    if (value.milestones !== undefined && (!Array.isArray(value.milestones) || value.milestones.length > 100)) throw invalidAppRequest('This project has too many milestones.');
    for (const milestone of value.milestones || []) {
      if (!milestone || typeof milestone !== 'object' || typeof milestone.title !== 'string' || milestone.title.length > 200 || typeof milestone.done !== 'boolean') throw invalidAppRequest('Check the milestone.');
      if (milestone.id !== undefined && (typeof milestone.id !== 'string' || !milestone.id || milestone.id.length > 100)) throw invalidAppRequest('Check the milestone.');
      if (milestone.due !== undefined && milestone.due !== '' && !validDateOnly(milestone.due)) throw invalidAppRequest('Check the milestone due date.');
    }
    if (value.links !== undefined && (!Array.isArray(value.links) || value.links.length > 50)) throw invalidAppRequest('This project has too many links.');
    for (const link of value.links || []) {
      if (!link || typeof link !== 'object' || typeof link.label !== 'string' || !link.label.trim() || link.label.length > 120) throw invalidAppRequest('Check the project link.');
      safeHttpUrl(link.url, false);
      if (link.id !== undefined && (typeof link.id !== 'string' || !link.id || link.id.length > 100)) throw invalidAppRequest('Check the project link.');
    }
    if (value.artifacts !== undefined && (!Array.isArray(value.artifacts) || value.artifacts.length > 100)) throw invalidAppRequest('This project has too many artifacts.');
    const projectArtifactKinds = ['file', ...nativeKinds];
    for (const artifact of value.artifacts || []) {
      if (!artifact || typeof artifact !== 'object' || typeof artifact.id !== 'string' || !artifact.id || artifact.id.length > 100 || typeof artifact.name !== 'string' || !artifact.name || artifact.name.length > 200 || !projectArtifactKinds.includes(String(artifact.kind))) throw invalidAppRequest('Check the project artifact.');
      if (artifact.mimeType !== undefined && artifact.mimeType !== null && (typeof artifact.mimeType !== 'string' || artifact.mimeType.length > 120)) throw invalidAppRequest('Check the project artifact.');
    }
    if (value.updates !== undefined && (!Array.isArray(value.updates) || value.updates.length > 200)) throw invalidAppRequest('This project has too many updates.');
    for (const update of value.updates || []) {
      if (!update || typeof update !== 'object' || typeof update.text !== 'string' || !update.text.trim() || update.text.length > 2000) throw invalidAppRequest('Check the project update.');
      if (!['on-track', 'at-risk', 'off-track'].includes(String(update.health))) throw invalidAppRequest('Check the project update health.');
      if (!update.createdAt || typeof update.createdAt !== 'string' || Number.isNaN(Date.parse(update.createdAt))) throw invalidAppRequest('Check the project update date.');
      if (update.id !== undefined && (typeof update.id !== 'string' || !update.id || update.id.length > 100)) throw invalidAppRequest('Check the project update.');
    }
  }
  return value;
}
function validateBlocks(blocks: any, limit: number) {
  if (blocks === undefined) return;
  if (!Array.isArray(blocks) || blocks.length > limit) throw invalidAppRequest('This page has too many blocks.');
  for (const block of blocks) {
    if (!block || typeof block !== 'object' || typeof block.type !== 'string') throw invalidAppRequest();
    if (block.blocks && Array.isArray(block.blocks)) validateBlocks(block.blocks, 30);
    if (block.href) safeHttpUrl(block.href);
    if (block.runs) validateRuns(block.runs);
  }
}
function validateRuns(runs: any) {
  if (!Array.isArray(runs) || runs.length > 500) throw invalidAppRequest();
  for (const run of runs) {
    if (!run || typeof run !== 'object' || typeof run.text !== 'string' || run.text.length > 8000) throw invalidAppRequest();
    if (run.href) safeHttpUrl(run.href);
  }
}
export function sanitizeNativeContentForActor(app: NativeApp, content: Record<string, any>, canManage: boolean) {
  if (app === 'forms' && !canManage) {
    return {
      ...content,
      questions: (content.questions || []).map((question: Record<string, any>) => {
        const { correct: _correct, points: _points, ...rest } = question;
        return rest;
      }),
    };
  }
  return content;
}

/** Native content defaults used when creating an app item with no content. */
export function defaultNativeContent(app: NativeApp, name: string): Record<string, any> {
  if (app === 'documents') return { title: name, blocks: [{ id: randomUUID(), type: 'paragraph', runs: [{ text: '' }], align: 'left' }], header: '', footer: '', margins: 'normal' };
  if (app === 'notes') return { title: name, blocks: [{ id: randomUUID(), type: 'paragraph', runs: [{ text: '' }] }], checklist: [], tags: [], pinned: false, notebook: 'Inbox' };
  if (app === 'sheets') return { title: name, activeSheetId: 'sheet-1', sheets: [{ id: 'sheet-1', name: 'Sheet 1', rowCount: 200, colCount: 26, cells: {}, frozenRows: 0, frozenCols: 0, charts: [] }] };
  if (app === 'slides') return { title: name, theme: { background: '#ffffff', foreground: '#1d1d1f', accent: '#0071e3', font: 'system' }, slides: [{ id: randomUUID(), background: '#ffffff', notes: '', elements: [{ id: randomUUID(), type: 'text', x: 80, y: 160, w: 800, h: 160, text: name, size: 44, weight: 600, color: '#1d1d1f', align: 'left' }] }] };
  if (app === 'forms') return { title: name, description: '', questions: [], published: false, allowMultiple: false, collectEmail: true, releaseFeedback: false, theme: { accent: '#0071e3', style: 'card' }, welcomeTitle: '', welcomeDescription: '', buttonLabel: '', confirmationTitle: '', confirmationMessage: '' };
  if (app === 'canvas') return { title: name, nodes: [], edges: [], viewport: { x: 0, y: 0, zoom: 1 } };
  if (app === 'projects') return { title: name, summary: '', status: 'active', milestones: [], links: [], artifacts: [], updates: [], artifactIds: [], notes: '' };
  return { title: name };
}

export function visibleFormQuestions(content: Record<string, any>, answers: Record<string, any>) {
  const questions = Array.isArray(content.questions) ? content.questions : [];
  const out: any[] = [];
  const seen = new Set<string>();
  let index = 0;
  while (index >= 0 && index < questions.length && out.length < 150) {
    const question = questions[index];
    if (!question || seen.has(question.id)) break;
    seen.add(question.id);
    out.push(question);
    const jump = question.branchTo && question.branchWhen !== undefined && question.branchWhen !== null && question.branchWhen !== ''
      && String(answers[question.id] ?? '') === String(question.branchWhen) ? questions.findIndex((row: any) => row.id === question.branchTo) : -1;
    index = jump >= 0 ? jump : index + 1;
  }
  return out;
}

/** Native schema snapshot for form responses. */
export function validateFormAnswers(content: Record<string, any>, rawAnswers: unknown) {
  if (!rawAnswers || typeof rawAnswers !== 'object' || Array.isArray(rawAnswers)) throw invalidAppRequest('Check the answers and try again.');
  const answers = rawAnswers as Record<string, any>;
  if (Object.keys(answers).length > 200) throw invalidAppRequest();
  const questions = visibleFormQuestions(content, answers);
  const visibleIds = new Set(questions.map((q: any) => q.id));
  for (const key of Object.keys(answers)) {
    if (!visibleIds.has(key)) throw invalidAppRequest('This form changed. Reload and try again.');
  }
  for (const question of questions) {
    const value = answers[question.id];
    if (question.required && (value === undefined || value === null || value === '' || (Array.isArray(value) && value.length === 0))) {
      throw invalidAppRequest(`Answer required: ${String(question.title || 'Question').slice(0, 80)}`);
    }
    if (value === undefined || value === null || value === '') continue;
    if (question.type === 'number') {
      if (typeof value !== 'number' || !Number.isFinite(value)) throw invalidAppRequest('Enter a valid number.');
    } else if (question.type === 'rating') {
      const min = question.scaleMin === 0 ? 0 : 1; const max = Number.isInteger(question.scaleMax) ? question.scaleMax : 5;
      if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) throw invalidAppRequest('Choose a rating on the scale.');
    } else if (question.type === 'multiple_choice' || question.type === 'dropdown' || question.type === 'picture_choice') {
      if (typeof value !== 'string' || !(question.options || []).includes(value)) throw invalidAppRequest('Choose one of the options.');
    } else if (question.type === 'checkboxes') {
      if (!Array.isArray(value) || value.some((item: any) => typeof item !== 'string' || !(question.options || []).includes(item))) throw invalidAppRequest('Choose valid options.');
    } else if (question.type === 'date') {
      if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw invalidAppRequest('Choose a valid date.');
    } else {
      if (typeof value !== 'string' || value.length > (question.type === 'long_text' ? 8000 : 500)) throw invalidAppRequest('Check the answer length.');
    }
  }
  return answers;
}
export function scoreForm(content: Record<string, any>, answers: Record<string, any>) {
  const questions = visibleFormQuestions(content, answers);
  let score = 0, max = 0, graded = false;
  for (const question of questions) {
    if (question.correct === undefined || question.correct === null || question.correct === '') continue;
    graded = true;
    const points = Number.isFinite(Number(question.points)) ? Math.max(0, Number(question.points)) : 1;
    max += points;
    const given = answers[question.id];
    if (Array.isArray(question.correct)) {
      if (Array.isArray(given) && [...given].sort().join('\u0001') === [...question.correct].sort().join('\u0001')) score += points;
    } else if (typeof question.correct === 'number' ? given === question.correct : String(given ?? '').trim().toLowerCase() === String(question.correct).trim().toLowerCase()) score += points;
  }
  return { graded, score: graded ? score : null, maxScore: graded ? max : null };
}
export function escapeCsv(value: unknown): string {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",\r\n]/.test(text) || /^[=+\-@]/.test(text) ? `"${(/^[=+\-@]/.test(text) ? "'" : '') + text.replace(/"/g, '""')}"` : text;
}
export function mapNativeRow(row: any, app: string, extras: { starred?: boolean; capability?: string; shared?: boolean } = {}) {
  return {
    id: row.id, kind: row.kind, app, name: row.name, revision: row.current_revision,
    updatedAt: iso(row.updated_at), createdAt: iso(row.created_at), createdBy: row.created_by, updatedBy: row.updated_by,
    ownerUid: row.owner_uid, workspaceId: row.workspace_id, parentId: row.parent_id,
    trashedAt: iso(row.trashed_at), originKind: row.origin_kind || null, originId: row.origin_id || null,
    starred: Boolean(extras.starred), capability: extras.capability || 'viewer', shared: Boolean(extras.shared),
    route: nativeRoutes[row.kind] || null,
  };
}

