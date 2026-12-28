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
    const plain = (input: unknown) => Boolean(input && typeof input === 'object' && !Array.isArray(input));
    const texts = (check: any, max = 180) => { if (check !== undefined && (typeof check !== 'string' || check.length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(check))) throw invalidAppRequest('Check the document details.'); };
    const bool = (check: any, label = 'Check the document details.') => { if (check !== undefined && typeof check !== 'boolean') throw invalidAppRequest(label); };
    const num = (check: any, min: number, max: number, label = 'Check the document details.') => {
      if (check !== undefined && (typeof check !== 'number' || !Number.isFinite(check) || check < min || check > max)) throw invalidAppRequest(label);
    };
    const color = (check: any, label = 'Check the document details.') => {
      if (check !== undefined && (typeof check !== 'string' || !/^#[0-9a-f]{3}(?:[0-9a-f]{3})?$/i.test(check))) throw invalidAppRequest(label);
    };
    const uuidOrNull = (check: any, label: string) => {
      if (check !== undefined && check !== null && check !== '' && !/^[a-f0-9]{8}-[a-f0-9]{4}-[0-9a-f]{4}-[89ab][0-9a-f]{3}-[a-f0-9]{12}$/i.test(String(check))) throw invalidAppRequest(label);
    };
    const docMark = (key: string, max = 120) => {
      if (key !== undefined && (typeof key !== 'string' || !key || key.length > max)) throw invalidAppRequest('Check the document details.');
    };
    texts(value.title);
    bool(value.titleOverride);
    bool(value.starredLocal);
    const validateDocumentBlocks = (blocks: any, limit: number) => {
      if (blocks === undefined) return;
      validateBlocks(blocks, limit);
      for (const block of blocks || []) {
        if (!block || typeof block !== 'object') throw invalidAppRequest();
        const type = String(block.type || 'paragraph');
        if (!['heading1', 'heading2', 'heading3', 'paragraph', 'bullets', 'numbers', 'checklist', 'table', 'image', 'math', 'divider', 'pageBreak', 'code', 'chips', 'bookmark', 'signature', 'drawing', 'chart'].includes(type)) throw invalidAppRequest('Unsupported document block.');
        docMark(block.id);
        if (block.direction !== undefined && !['ltr', 'rtl'].includes(String(block.direction))) throw invalidAppRequest('Check the text direction.');
        bool(block.headerRow, 'Check the table contents.');
        if (block.paragraphStyle !== undefined && !['normal', 'title', 'subtitle', 'heading4', 'heading5', 'heading6'].includes(String(block.paragraphStyle))) throw invalidAppRequest('Check the document paragraph style.');
        if (block.align !== undefined && !['left', 'center', 'right', 'justify'].includes(String(block.align))) throw invalidAppRequest('Check the paragraph alignment.');
        if (block.role !== undefined && !(type === 'paragraph' && block.role === 'toc') && type !== 'signature') throw invalidAppRequest('Check the document block.');
        bool(block.smallCaps); bool(block.border); bool(block.keepWithNext); bool(block.keepLinesTogether); bool(block.preventSingleLines); bool(block.pageBreakBefore);
        num(block.lineHeight, 0.5, 4); num(block.spaceBefore, 0, 240); num(block.spaceAfter, 0, 240);
        num(block.indent, 0, 20); num(block.leftIndent, 0, 400); num(block.rightIndent, 0, 400); num(block.firstLineIndent, -120, 400);
        num(block.fontSize, 6, 144); num(block.fontWeight, 100, 900); num(block.startNumber, 1, 100000); num(block.columns, 1, 10);
        color(block.color); color(block.shading); color(block.borderColor); color(block.backgroundColor);
        if (block.fontFamily !== undefined && (typeof block.fontFamily !== 'string' || !/^[a-zA-Z0-9 ,"'\-\s]{1,80}$/.test(block.fontFamily))) throw invalidAppRequest('Check the font family.');
        num(block.borderWidth, 1, 12);
        if (block.borderStyle !== undefined && !['solid', 'dashed', 'dotted', 'double'].includes(String(block.borderStyle))) throw invalidAppRequest('Check the border style.');
        if (type === 'pageBreak' && block.breakType !== undefined && !['page', 'column', 'section', 'section-continuous'].includes(String(block.breakType))) throw invalidAppRequest('Check the page break.');
        if (type === 'math' && (typeof block.text !== 'string' || block.text.length > 4000)) throw invalidAppRequest('Check the equation.');
        if (type === 'table') {
          if (!Array.isArray(block.rows) || block.rows.length > 100 || block.rows.some((row: any) => !Array.isArray(row) || row.length > 20 || row.some((cell: any) => typeof cell !== 'string' || cell.length > 500))) throw invalidAppRequest('Check the table contents.');
          if (block.merges !== undefined) {
            if (!Array.isArray(block.merges) || block.merges.length > 100) throw invalidAppRequest('Check the table merges.');
            const rowCount = block.rows.length, colCount = block.rows[0]?.length || 0, used = new Set<string>();
            for (const merge of block.merges) {
              if (!merge || typeof merge !== 'object' || Array.isArray(merge)) throw invalidAppRequest('Check the table merges.');
              const { r, c, rs, cs } = merge;
              if (![r, c, rs, cs].every(Number.isInteger) || r < 0 || c < 0 || rs < 1 || cs < 1 || r + rs > rowCount || c + cs > colCount) throw invalidAppRequest('Check the table merges.');
              for (let rr = r; rr < r + rs; rr++) for (let cc = c; cc < c + cs; cc++) {
                const key = `${rr}:${cc}`;
                if (used.has(key)) throw invalidAppRequest('Check the table merges.');
                used.add(key);
              }
            }
          }
          if (block.tableStyle !== undefined) {
            const style = block.tableStyle;
            if (!plain(style)) throw invalidAppRequest('Check the table style.');
            for (const key of ['borderColor', 'cellBackground', 'headerBackground', 'headerColor']) color(style[key], 'Check the table style.');
            num(style.borderWidth, 0, 12, 'Check the table style.');
            num(style.cellPadding, 0, 24, 'Check the table style.');
            if (style.verticalAlign !== undefined && !['top', 'middle', 'bottom'].includes(String(style.verticalAlign))) throw invalidAppRequest('Check the table style.');
            if (style.borderStyle !== undefined && !['solid', 'dashed', 'dotted', 'double'].includes(String(style.borderStyle))) throw invalidAppRequest('Check the table style.');
            const borderSides = (value: unknown, label: string, allowed: string[]) => {
              if (!plain(value)) throw invalidAppRequest(label);
              for (const [side, spec] of Object.entries(value as Record<string, unknown>)) {
                if (!allowed.includes(side)) throw invalidAppRequest(label);
                if (!plain(spec)) throw invalidAppRequest(label);
                const border = spec as Record<string, unknown>;
                if (Object.keys(border).some(key => !['width', 'style', 'color'].includes(key))) throw invalidAppRequest(label);
                if (border.width !== undefined && (!Number.isInteger(border.width) || (border.width as number) < 0 || (border.width as number) > 12)) throw invalidAppRequest(label);
                if (border.style !== undefined && !['solid', 'dashed', 'dotted', 'double'].includes(String(border.style))) throw invalidAppRequest(label);
                if (border.color !== undefined && (typeof border.color !== 'string' || !/^#[0-9a-f]{3}(?:[0-9a-f]{3})?$/i.test(border.color))) throw invalidAppRequest(label);
              }
            };
            if (style.borders !== undefined) borderSides(style.borders, 'Check the table style.', ['top', 'right', 'bottom', 'left', 'insideH', 'insideV']);
          }
          const tableRowCount = block.rows.length, tableColCount = block.rows[0]?.length || 0;
          if (block.colWidths !== undefined) {
            if (!Array.isArray(block.colWidths) || block.colWidths.length !== tableColCount || block.colWidths.some((width: unknown) => typeof width !== 'number' || !Number.isFinite(width) || width <= 0 || width > 100)) throw invalidAppRequest('Check the table column widths.');
          }
          if (block.rowHeights !== undefined) {
            if (!Array.isArray(block.rowHeights) || block.rowHeights.length !== tableRowCount || block.rowHeights.some((height: unknown) => !Number.isInteger(height) || (height as number) < 0 || (height as number) > 1200)) throw invalidAppRequest('Check the table row heights.');
          }
          if (block.cellStyles !== undefined) {
            if (!plain(block.cellStyles) || Object.keys(block.cellStyles).length > tableRowCount * tableColCount) throw invalidAppRequest('Check the table cell styles.');
            const allowedCellStyleKeys = ['backgroundColor', 'textColor', 'bold', 'italic', 'align', 'verticalAlign', 'borderColor', 'borderWidth', 'borderStyle', 'borderSides'];
            for (const [key, style] of Object.entries(block.cellStyles)) {
              const match = /^(\d+):(\d+)$/.exec(key);
              if (!match || Number(match[1]) >= tableRowCount || Number(match[2]) >= tableColCount) throw invalidAppRequest('Check the table cell styles.');
              if (!plain(style)) throw invalidAppRequest('Check the table cell styles.');
              if (Object.keys(style as object).some(styleKey => !allowedCellStyleKeys.includes(styleKey))) throw invalidAppRequest('Check the table cell styles.');
              const cellStyle = style as Record<string, any>;
              for (const colorKey of ['backgroundColor', 'textColor', 'borderColor']) if (cellStyle[colorKey] !== undefined && (typeof cellStyle[colorKey] !== 'string' || !/^#[0-9a-f]{6}$/i.test(cellStyle[colorKey]))) throw invalidAppRequest('Check the table cell styles.');
              for (const flag of ['bold', 'italic']) if (cellStyle[flag] !== undefined && typeof cellStyle[flag] !== 'boolean') throw invalidAppRequest('Check the table cell styles.');
              if (cellStyle.align !== undefined && !['left', 'center', 'right'].includes(String(cellStyle.align))) throw invalidAppRequest('Check the table cell styles.');
              if (cellStyle.verticalAlign !== undefined && !['top', 'middle', 'bottom'].includes(String(cellStyle.verticalAlign))) throw invalidAppRequest('Check the table cell styles.');
              if (cellStyle.borderWidth !== undefined && (!Number.isInteger(cellStyle.borderWidth) || cellStyle.borderWidth < 0 || cellStyle.borderWidth > 12)) throw invalidAppRequest('Check the table cell styles.');
              if (cellStyle.borderStyle !== undefined && !['solid', 'dashed', 'dotted', 'double'].includes(String(cellStyle.borderStyle))) throw invalidAppRequest('Check the table cell styles.');
              if (cellStyle.borderSides !== undefined) {
                if (!plain(cellStyle.borderSides)) throw invalidAppRequest('Check the table cell styles.');
                for (const [side, spec] of Object.entries(cellStyle.borderSides as Record<string, unknown>)) {
                  if (!['top', 'right', 'bottom', 'left'].includes(side) || !plain(spec)) throw invalidAppRequest('Check the table cell styles.');
                  const border = spec as Record<string, unknown>;
                  if (Object.keys(border).some(borderKey => !['width', 'style', 'color'].includes(borderKey))) throw invalidAppRequest('Check the table cell styles.');
                  if (border.width !== undefined && (!Number.isInteger(border.width) || (border.width as number) < 0 || (border.width as number) > 12)) throw invalidAppRequest('Check the table cell styles.');
                  if (border.style !== undefined && !['solid', 'dashed', 'dotted', 'double'].includes(String(border.style))) throw invalidAppRequest('Check the table cell styles.');
                  if (border.color !== undefined && (typeof border.color !== 'string' || !/^#[0-9a-f]{3}(?:[0-9a-f]{3})?$/i.test(border.color))) throw invalidAppRequest('Check the table cell styles.');
                }
              }
            }
          }
        }
        if (type === 'image') {
          if (block.itemId && !/^[a-f0-9-]{36}$/i.test(String(block.itemId))) throw invalidAppRequest('Check the attached image.');
          if (block.src) safeHttpUrl(block.src);
          num(block.width, 10, 100, 'Check the image size.');
          if (block.align !== undefined && !['left', 'center', 'right'].includes(String(block.align))) throw invalidAppRequest('Check the image alignment.');
          num(block.rotation, -180, 180, 'Check the image rotation.');
          num(block.borderWidth, 0, 12, 'Check the image border.');
          color(block.borderColor, 'Check the image border.');
          if (block.borderStyle !== undefined && !['solid', 'dashed', 'dotted', 'double'].includes(String(block.borderStyle))) throw invalidAppRequest('Check the image border.');
          if (block.recolor !== undefined && !['none', 'light1', 'light2', 'light3', 'dark1', 'dark2', 'dark3'].includes(String(block.recolor))) throw invalidAppRequest('Check the image adjustments.');
          num(block.opacity, 0.1, 1, 'Check the image opacity.');
          if (block.wrap !== undefined && !['inline', 'left', 'right', 'break'].includes(String(block.wrap))) throw invalidAppRequest('Check the image wrapping.');
          num(block.offsetX, -200, 200, 'Check the image position.'); num(block.offsetY, -200, 200, 'Check the image position.');
          num(block.brightness, 0, 200, 'Check the image adjustments.'); num(block.contrast, 0, 200, 'Check the image adjustments.'); num(block.saturation, 0, 200, 'Check the image adjustments.');
          if (block.crop !== undefined) {
            const crop = block.crop;
            if (!plain(crop)) throw invalidAppRequest('Check the image crop.');
            for (const key of ['top', 'right', 'bottom', 'left']) {
              if (crop[key] !== undefined && (!Number.isInteger(crop[key]) || crop[key] < 0 || crop[key] > 45)) throw invalidAppRequest('Check the image crop.');
            }
            if ((Number(crop.left) || 0) + (Number(crop.right) || 0) > 88 || (Number(crop.top) || 0) + (Number(crop.bottom) || 0) > 88) throw invalidAppRequest('Check the image crop.');
          }
          texts(block.alt, 300); texts(block.caption, 500);
        }
        if (type === 'code') {
          if (typeof block.code !== 'string' || block.code.length > 20000) throw invalidAppRequest('Check the code block.');
          if (block.language !== undefined && (typeof block.language !== 'string' || block.language.length > 24)) throw invalidAppRequest('Check the code language.');
        }
        if (type === 'chips') {
          if (!Array.isArray(block.chips) || block.chips.length > 20) throw invalidAppRequest('Check the smart chips.');
          for (const chip of block.chips) {
            if (!chip || typeof chip !== 'object' || !['date', 'person', 'file', 'event', 'place', 'dropdown', 'task', 'status'].includes(chip.kind)) throw invalidAppRequest('Check the smart chips.');
            if (typeof chip.label !== 'string' || chip.label.length > 200 || (chip.detail !== undefined && (typeof chip.detail !== 'string' || chip.detail.length > 300))) throw invalidAppRequest('Check the smart chips.');
            uuidOrNull(chip.itemId, 'Check the smart chips.');
            // Optional live-source identifiers (eventId, taskId, email, uid, sheetId, chartId, ...)
            // are presentation metadata resolved by the owning app and intentionally ignored here.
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
        if (type === 'drawing') {
          num(block.width, 1, 4000, 'Check the drawing.');
          num(block.height, 1, 4000, 'Check the drawing.');
          const drawingColor = (value: unknown, label: string) => {
            if (value !== undefined && value !== '' && (typeof value !== 'string' || !/^#[0-9a-f]{3}(?:[0-9a-f]{3})?$/i.test(value))) throw invalidAppRequest(label);
          };
          drawingColor(block.background, 'Check the drawing.');
          if (!Array.isArray(block.elements) || block.elements.length > 200) throw invalidAppRequest('Check the drawing elements.');
          const elementIds = new Set<string>();
          const numberIn = (value: unknown, min: number, max: number, label: string) => {
            if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) throw invalidAppRequest(label);
          };
          for (const element of block.elements) {
            if (!plain(element)) throw invalidAppRequest('Check the drawing elements.');
            if (typeof element.id !== 'string' || !element.id || element.id.length > 80 || elementIds.has(element.id)) throw invalidAppRequest('Check the drawing elements.');
            elementIds.add(element.id);
            if (!['rect', 'roundRect', 'ellipse', 'triangle', 'diamond', 'line', 'arrow', 'text', 'path'].includes(String(element.kind))) throw invalidAppRequest('Check the drawing elements.');
            const label = 'Check the drawing elements.';
            if (['line', 'arrow'].includes(element.kind)) {
              numberIn(element.x1, 0, 800, label); numberIn(element.y1, 0, 450, label);
              numberIn(element.x2, 0, 800, label); numberIn(element.y2, 0, 450, label);
              drawingColor(element.stroke, label);
              if (element.strokeWidth !== undefined) numberIn(element.strokeWidth, 0, 24, label);
              continue;
            }
            if (element.kind === 'path') {
              if (!Array.isArray(element.points) || element.points.length < 2 || element.points.length > 400) throw invalidAppRequest(label);
              for (const point of element.points) {
                if (!Array.isArray(point) || point.length !== 2) throw invalidAppRequest(label);
                numberIn(point[0], 0, 800, label); numberIn(point[1], 0, 450, label);
              }
              drawingColor(element.stroke, label);
              if (element.strokeWidth !== undefined) numberIn(element.strokeWidth, 1, 24, label);
              continue;
            }
            numberIn(element.x, 0, 800, label); numberIn(element.y, 0, 450, label);
            numberIn(element.w, 4, 800, label); numberIn(element.h, 4, 450, label);
            if (element.x + element.w > 800 || element.y + element.h > 450) throw invalidAppRequest(label);
            if (element.kind === 'text') {
              if (typeof element.text !== 'string' || element.text.length > 500) throw invalidAppRequest(label);
              if (element.fontSize !== undefined) numberIn(element.fontSize, 8, 96, label);
              if (element.textAlign !== undefined && !['left', 'center', 'right'].includes(String(element.textAlign))) throw invalidAppRequest(label);
              if (element.fontWeight !== undefined && !['normal', 'bold'].includes(String(element.fontWeight))) throw invalidAppRequest(label);
              if (element.fontFamily !== undefined && (typeof element.fontFamily !== 'string' || !/^[a-zA-Z0-9 ,"'\-\s]{1,80}$/.test(element.fontFamily))) throw invalidAppRequest(label);
              drawingColor(element.fill, label);
              continue;
            }
            drawingColor(element.fill, label); drawingColor(element.stroke, label);
            if (element.strokeWidth !== undefined) numberIn(element.strokeWidth, 0, 24, label);
            if (element.opacity !== undefined) numberIn(element.opacity, 0.05, 1, label);
          }
        }
        if (type === 'chart') {
          const label = 'Check the chart.';
          if (!['column', 'bar', 'line', 'pie'].includes(String(block.chartType))) throw invalidAppRequest('Unsupported chart type.');
          if (block.title !== undefined && (typeof block.title !== 'string' || block.title.length > 120)) throw invalidAppRequest(label);
          if (!Array.isArray(block.labels) || block.labels.length < 1 || block.labels.length > 12 || block.labels.some((entry: unknown) => typeof entry !== 'string' || entry.length > 80)) throw invalidAppRequest(label);
          if (!Array.isArray(block.values) || block.values.length < 1 || block.values.length > 12 || block.values.length !== block.labels.length
            || block.values.some((entry: unknown) => typeof entry !== 'number' || !Number.isFinite(entry) || entry < -1000000000 || entry > 1000000000)) throw invalidAppRequest(label);
          color(block.color, 'Check the chart.');
          for (const flag of ['showLegend', 'showValues', 'gridlines']) bool(block[flag], label);
        }
        if (Array.isArray(block.items)) {
          if (block.items.length > 200) throw invalidAppRequest('This list is too long.');
          for (const item of block.items) {
            if (typeof item === 'string') { if (item.length > 2000) throw invalidAppRequest('This list item is too long.'); continue; }
            if (!item || typeof item !== 'object' || typeof item.text !== 'string' || item.text.length > 2000) throw invalidAppRequest('Check the list items.');
            if (item.done !== undefined && typeof item.done !== 'boolean') throw invalidAppRequest('Check the checklist.');
          }
        }
        if (Array.isArray(block.runs)) validateRuns(block.runs);
      }
    };
    validateDocumentBlocks(value.blocks, 2500);
    if (value.tabs !== undefined) {
      if (!Array.isArray(value.tabs) || value.tabs.length < 1 || value.tabs.length > 50) throw invalidAppRequest('A document needs between 1 and 50 tabs.');
      const tabIds = new Set(value.tabs.map((tab: any) => tab?.id));
      for (const tab of value.tabs) {
        if (!tab || typeof tab !== 'object' || typeof tab.id !== 'string' || !tab.id || tab.id.length > 100 || typeof tab.title !== 'string' || !tab.title.trim() || tab.title.length > 180) throw invalidAppRequest('Check the document tabs.');
        if (tab.icon !== undefined && (typeof tab.icon !== 'string' || tab.icon.length > 40)) throw invalidAppRequest('Check the document tabs.');
        if (tab.parentId !== undefined) {
          if (typeof tab.parentId !== 'string' || !tab.parentId || tab.parentId.length > 100 || tab.parentId === tab.id || !tabIds.has(tab.parentId)) throw invalidAppRequest('Check the document tabs.');
        }
        bool(tab.showOutline, 'Check the document tabs.');
        validateDocumentBlocks(tab.blocks, 2500);
      }
      for (const tab of value.tabs) {
        const seen = new Set<string>();
        let cursor: any = tab;
        while (cursor?.parentId) {
          if (seen.has(cursor.id)) throw invalidAppRequest('Check the document tabs.');
          seen.add(cursor.id);
          cursor = value.tabs.find((row: any) => row.id === cursor.parentId);
        }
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
    if (value.paperSize !== undefined && !['Letter', 'Legal', 'Tabloid', 'Executive', 'A3', 'A4', 'A5', 'B5'].includes(value.paperSize)) throw invalidAppRequest('Check the paper size.');
    if (value.margins !== undefined && !['narrow', 'normal', 'wide'].includes(value.margins)) throw invalidAppRequest('Check the page margins.');
    for (const key of ['header', 'footer']) if (value[key] !== undefined && (typeof value[key] !== 'string' || value[key].length > 2000)) throw invalidAppRequest('Check the document header or footer.');
    bool(value.differentFirstPage, 'Check the page setup.');
    if (value.columns !== undefined && (!Number.isInteger(value.columns) || value.columns < 1 || value.columns > 3)) throw invalidAppRequest('Check the document columns.');
    num(value.columnGap, 12, 96, 'Check the document columns.');
    bool(value.columnLine, 'Check the document columns.');
    if (value.textWidth !== undefined && !['narrow', 'medium', 'wide', 'full'].includes(value.textWidth)) throw invalidAppRequest('Check the document text width.');
    color(value.pageColor);
    if (value.language !== undefined && (typeof value.language !== 'string' || !/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(value.language))) throw invalidAppRequest('Check the document language.');
    if (value.customMargins !== undefined) {
      if (!plain(value.customMargins)) throw invalidAppRequest('Check the page margins.');
      for (const key of ['top', 'right', 'bottom', 'left']) {
        if (value.customMargins[key] !== undefined) num(value.customMargins[key], 0, 1000, 'Check the page margins.');
      }
      if (Object.keys(value.customMargins).some(key => !['top', 'right', 'bottom', 'left'].includes(key))) throw invalidAppRequest('Check the page margins.');
    }
    if (value.pageNumberConfig !== undefined) {
      const config = value.pageNumberConfig;
      if (!plain(config)) throw invalidAppRequest('Check the page numbers.');
      bool(config.enabled, 'Check the page numbers.'); bool(config.showOnFirstPage, 'Check the page numbers.');
      if (config.position !== undefined && !['header', 'footer'].includes(config.position)) throw invalidAppRequest('Check the page numbers.');
      if (config.align !== undefined && !['left', 'center', 'right'].includes(config.align)) throw invalidAppRequest('Check the page numbers.');
      if (config.format !== undefined && !['1', 'i', 'I', 'a', 'A'].includes(config.format)) throw invalidAppRequest('Check the page numbers.');
    }
    if (value.watermark !== undefined) {
      const watermark = value.watermark;
      if (!plain(watermark)) throw invalidAppRequest('Check the watermark.');
      bool(watermark.enabled, 'Check the watermark.'); texts(watermark.text, 80);
      num(watermark.opacity, 0, 1, 'Check the watermark.'); num(watermark.rotation, -90, 90, 'Check the watermark.');
      color(watermark.color, 'Check the watermark.');
    }
    if (value.coverImage !== undefined) {
      const cover = value.coverImage;
      if (!plain(cover)) throw invalidAppRequest('Check the cover image.');
      bool(cover.enabled, 'Check the cover image.');
      uuidOrNull(cover.itemId, 'Check the cover image.');
      if (cover.src) safeHttpUrl(cover.src);
      texts(cover.alt, 300); num(cover.height, 120, 420, 'Check the cover image.');
    }
    if (value.inlineSuggestions !== undefined) {
      if (!Array.isArray(value.inlineSuggestions) || value.inlineSuggestions.length > 120) throw invalidAppRequest('Too many suggestions.');
      const seen = new Set<string>();
      for (const suggestion of value.inlineSuggestions) {
        if (!plain(suggestion) || typeof suggestion.id !== 'string' || !suggestion.id || suggestion.id.length > 80 || seen.has(suggestion.id)) throw invalidAppRequest('Check the suggestion.');
        seen.add(suggestion.id);
        if (typeof suggestion.blockId !== 'string' || !suggestion.blockId || suggestion.blockId.length > 120) throw invalidAppRequest('Check the suggestion.');
        if (!Array.isArray(suggestion.originalRuns) || suggestion.originalRuns.length > 500 || !Array.isArray(suggestion.proposedRuns) || suggestion.proposedRuns.length > 500) throw invalidAppRequest('Check the suggestion.');
        validateRuns(suggestion.originalRuns); validateRuns(suggestion.proposedRuns);
        texts(suggestion.authorUid, 128); texts(suggestion.authorEmail, 254);
        if (suggestion.createdAt !== undefined && (typeof suggestion.createdAt !== 'string' || suggestion.createdAt.length > 40 || Number.isNaN(Date.parse(suggestion.createdAt)))) throw invalidAppRequest('Check the suggestion.');
      }
    }
    if (value.footnotes !== undefined) {
      if (!Array.isArray(value.footnotes) || value.footnotes.length > 100) throw invalidAppRequest('Check the footnotes.');
      for (const note of value.footnotes) {
        if (!plain(note) || typeof note.id !== 'string' || !note.id || note.id.length > 100 || typeof note.text !== 'string' || note.text.length > 2000) throw invalidAppRequest('Check the footnotes.');
      }
    }
    if (value.docFields !== undefined) {
      const fields = value.docFields;
      const invalid = () => invalidAppRequest('Check the citations and variables.');
      if (!plain(fields) || !['MLA', 'APA', 'Chicago'].includes(fields.style)) throw invalid();
      for (const group of ['sources', 'variables']) {
        const rows = fields[group];
        if (!Array.isArray(rows) || rows.length > 100) throw invalid();
        const ids = new Set<string>();
        for (const row of rows) {
          if (!plain(row) || typeof row.id !== 'string' || !/^[\w-]{1,80}$/.test(row.id) || ids.has(row.id)) throw invalid();
          ids.add(row.id);
          if (group === 'variables') {
            texts(row.name, 64); texts(row.value, 240);
            if (!row.name?.trim() || !row.value?.trim()) throw invalid();
          } else {
            if (!['Book', 'Book section', 'Website', 'Journal article', 'Newspaper article', 'Film', 'TV series', 'TV episode', 'Miscellaneous'].includes(row.kind)) throw invalid();
            texts(row.title, 250); texts(row.author, 140); texts(row.given, 100); texts(row.container, 180);
            texts(row.publisher, 140); texts(row.pages, 40); texts(row.year, 4); texts(row.url, 1024);
            if (!row.title?.trim() || (row.year && !/^\d{4}$/.test(row.year))) throw invalid();
            if (row.url) {
              const url = new URL(safeHttpUrl(row.url, false));
              if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw invalid();
            }
          }
        }
      }
    }
    if (value.namedVersions !== undefined) {
      if (!plain(value.namedVersions) || Object.keys(value.namedVersions).length > 100) throw invalidAppRequest('Check the named versions.');
      for (const [revision, name] of Object.entries(value.namedVersions)) {
        if (!/^[1-9][0-9]{0,6}$/.test(revision) || typeof name !== 'string' || !name.trim() || name.length > 120) throw invalidAppRequest('Check the named versions.');
      }
    }
    if (value.docPreferences !== undefined) {
      if (!plain(value.docPreferences)) throw invalidAppRequest('Check the document preferences.');
      for (const key of ['smartQuotes', 'autoCapitalize', 'detectLinks']) bool(value.docPreferences[key], 'Check the document preferences.');
    }
    if (value.lineNumbers !== undefined) {
      const config = value.lineNumbers;
      if (!plain(config)) throw invalidAppRequest('Check the line numbers.');
      bool(config.enabled, 'Check the line numbers.');
      if (config.every !== undefined && ![1, 2, 5, 10].includes(config.every)) throw invalidAppRequest('Check the line numbers.');
      if (config.restart !== undefined && !['continuous', 'page'].includes(String(config.restart))) throw invalidAppRequest('Check the line numbers.');
    }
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
    if (value.linkedEventId !== undefined && value.linkedEventId !== null && value.linkedEventId !== ''
      && (typeof value.linkedEventId !== 'string' || !/^[a-f0-9-]{36}$/i.test(value.linkedEventId))) throw invalidAppRequest('Check the linked event.');
    if (value.theme !== undefined && !['default', 'groceries', 'food', 'music', 'recipes', 'notes', 'places', 'travel', 'video', 'celebration'].includes(String(value.theme))) throw invalidAppRequest('Check the note theme.');
    if (value.order !== undefined && (typeof value.order !== 'number' || !Number.isFinite(value.order) || !Number.isInteger(value.order) || value.order < -1_000_000_000 || value.order > 1_000_000_000)) throw invalidAppRequest('Check the note order.');
    if (value.drawings !== undefined) {
      if (!Array.isArray(value.drawings) || value.drawings.length > 20) throw invalidAppRequest('Check the note drawings.');
      for (const drawing of value.drawings) {
        if (!drawing || typeof drawing !== 'object' || Array.isArray(drawing)
          || typeof drawing.id !== 'string' || !drawing.id || drawing.id.length > 100
          || !Array.isArray(drawing.strokes) || drawing.strokes.length > 400) throw invalidAppRequest('Check the note drawings.');
        for (const stroke of drawing.strokes) {
          if (!stroke || typeof stroke !== 'object' || Array.isArray(stroke)
            || typeof stroke.id !== 'string' || !stroke.id || stroke.id.length > 100
            || !['pen', 'marker', 'highlighter'].includes(String(stroke.tool))
            || typeof stroke.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(stroke.color)
            || typeof stroke.size !== 'number' || !Number.isFinite(stroke.size) || stroke.size < 1 || stroke.size > 64
            || !Array.isArray(stroke.points) || stroke.points.length > 1500) throw invalidAppRequest('Check the note drawings.');
          for (const point of stroke.points) {
            if (!Array.isArray(point) || point.length !== 2
              || point.some((entry: unknown) => typeof entry !== 'number' || !Number.isFinite(entry))
              || point[0] < 0 || point[0] > 1000 || point[1] < 0 || point[1] > 750) throw invalidAppRequest('Check the note drawings.');
          }
        }
      }
    }
  }
  if (app === 'sheets') {
    if (value.title !== undefined && (typeof value.title !== 'string' || value.title.length > 180)) throw invalidAppRequest('Check the workbook title.');
    if (value.linkedFormId !== undefined && value.linkedFormId !== null && value.linkedFormId !== ''
      && (typeof value.linkedFormId !== 'string' || !/^[a-f0-9-]{36}$/i.test(value.linkedFormId))) throw invalidAppRequest('Check the linked form.');
    if (value.linkedFormTitle !== undefined && value.linkedFormTitle !== null
      && (typeof value.linkedFormTitle !== 'string' || value.linkedFormTitle.length > 180)) throw invalidAppRequest('Check the linked form.');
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
        for (const flag of ['bold', 'italic', 'underline', 'strikethrough']) if (valueCell[flag] !== undefined && typeof valueCell[flag] !== 'boolean') throw invalidAppRequest('Check the cell formatting.');
        if (valueCell.align !== undefined && !['left', 'center', 'right'].includes(String(valueCell.align))) throw invalidAppRequest('Check the cell alignment.');
        if (valueCell.verticalAlign !== undefined && !['top', 'middle', 'bottom'].includes(String(valueCell.verticalAlign))) throw invalidAppRequest('Check the cell alignment.');
        if (valueCell.textWrap !== undefined && !['overflow', 'wrap', 'clip'].includes(String(valueCell.textWrap))) throw invalidAppRequest('Check the cell wrapping.');
        if (valueCell.fontFamily !== undefined && !['Arial', 'Calibri', 'Cambria', 'Consolas', 'Courier New', 'Georgia', 'Roboto', 'Times New Roman', 'Trebuchet MS', 'Verdana'].includes(String(valueCell.fontFamily))) throw invalidAppRequest('Check the cell font.');
        if (valueCell.fontSize !== undefined && (typeof valueCell.fontSize !== 'number' || !Number.isFinite(valueCell.fontSize) || valueCell.fontSize < 6 || valueCell.fontSize > 96)) throw invalidAppRequest('Check the cell font size.');
        if (valueCell.numberFormat !== undefined && !['general', 'number', 'currency', 'percent', 'scientific', 'date', 'time', 'datetime', 'text', 'custom'].includes(String(valueCell.numberFormat))) throw invalidAppRequest('Check the cell number format.');
        if (valueCell.numberFormat === 'custom') {
          if (typeof valueCell.numberPattern !== 'string' || !valueCell.numberPattern.trim() || valueCell.numberPattern.length > 120 || /[\u0000-\u001f]/.test(valueCell.numberPattern)) throw invalidAppRequest('Check the cell number format.');
        } else if (valueCell.numberPattern !== undefined) throw invalidAppRequest('Check the cell number format.');
        if (valueCell.decimals !== undefined && (!Number.isInteger(valueCell.decimals) || (valueCell.decimals as number) < 0 || (valueCell.decimals as number) > 4)) throw invalidAppRequest('Check the cell number format.');
        if (valueCell.textRotation !== undefined && !(valueCell.textRotation === 'stack' || (Number.isInteger(valueCell.textRotation) && Math.abs(valueCell.textRotation as number) >= 1 && Math.abs(valueCell.textRotation as number) <= 180))) throw invalidAppRequest('Check the cell rotation.');
        if (valueCell.note !== undefined && (typeof valueCell.note !== 'string' || !valueCell.note.trim() || valueCell.note.length > 2000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(valueCell.note))) throw invalidAppRequest('Check the cell note.');
        if (valueCell.link !== undefined) safeHttpUrl(valueCell.link, false);
        if (valueCell.borders !== undefined) {
          if (!valueCell.borders || typeof valueCell.borders !== 'object' || Array.isArray(valueCell.borders)) throw invalidAppRequest('Check the cell borders.');
          for (const [side, spec] of Object.entries(valueCell.borders as Record<string, unknown>)) {
            if (!['top', 'right', 'bottom', 'left'].includes(side)) throw invalidAppRequest('Check the cell borders.');
            const border = spec as Record<string, unknown>;
            if (!border || typeof border !== 'object' || Array.isArray(border)
              || !['solid', 'dashed', 'dotted', 'double'].includes(String(border.style))
              || !Number.isInteger(border.width) || (border.width as number) < 1 || (border.width as number) > 4
              || !hexColor(border.color)) throw invalidAppRequest('Check the cell borders.');
          }
        }
        for (const colorKey of ['color', 'fill']) if (valueCell[colorKey] !== undefined && !hexColor(valueCell[colorKey])) throw invalidAppRequest('Check the cell color.');
      }
      for (const field of ['rowCount', 'colCount', 'frozenRows', 'frozenCols']) if (sheet[field] !== undefined && (!Number.isInteger(sheet[field]) || sheet[field] < 0 || sheet[field] > 1000)) throw invalidAppRequest('Check the worksheet size.');
      if (sheet.color !== undefined && !hexColor(sheet.color)) throw invalidAppRequest('Check the worksheet color.');
      if (sheet.hidden !== undefined && typeof sheet.hidden !== 'boolean') throw invalidAppRequest('Check whether the worksheet is hidden.');
      if (sheet.filter !== undefined) {
        const allowedFilterOperators = ['equal', 'notEqual', 'contains', 'notContains', 'startsWith', 'endsWith', 'greaterThan', 'greaterThanOrEqual', 'lessThan', 'lessThanOrEqual', 'between', 'empty', 'notEmpty'];
        if (!sheet.filter || typeof sheet.filter !== 'object' || Array.isArray(sheet.filter)
          || !Number.isInteger(sheet.filter.col) || sheet.filter.col < 0 || sheet.filter.col > 25
          || typeof sheet.filter.value !== 'string' || sheet.filter.value.length > 300
          || (sheet.filter.op !== undefined && !allowedFilterOperators.includes(String(sheet.filter.op)))
          || (sheet.filter.value2 !== undefined && (typeof sheet.filter.value2 !== 'string' || sheet.filter.value2.length > 300))
          || (sheet.filter.op === 'between' && (typeof sheet.filter.value2 !== 'string' || !sheet.filter.value2.trim()))) throw invalidAppRequest('Check the worksheet filter.');
      }
      if (sheet.charts !== undefined) {
        if (!Array.isArray(sheet.charts) || sheet.charts.length > 20) throw invalidAppRequest('A sheet can contain up to 20 charts.');
        for (const chart of sheet.charts) {
          if (!chart || typeof chart !== 'object' || typeof chart.id !== 'string' || !chart.id || chart.id.length > 100) throw invalidAppRequest('Check the chart.');
          if (!['bar', 'column', 'line', 'area', 'pie', 'doughnut'].includes(String(chart.type))) throw invalidAppRequest('Unsupported chart type.');
          if (typeof chart.range !== 'string' || chart.range.length > 40 || !/^[A-Z]{1,3}[1-9][0-9]{0,4}(?::[A-Z]{1,3}[1-9][0-9]{0,4})?$/i.test(chart.range.trim())) throw invalidAppRequest('Check the chart range.');
          if (chart.title !== undefined && (typeof chart.title !== 'string' || chart.title.length > 120)) throw invalidAppRequest('Check the chart title.');
          if (chart.showLegend !== undefined && typeof chart.showLegend !== 'boolean') throw invalidAppRequest('Check the chart title.');
        }
      }
      if (sheet.columnWidths !== undefined) {
        if (!sheet.columnWidths || typeof sheet.columnWidths !== 'object' || Array.isArray(sheet.columnWidths) || Object.keys(sheet.columnWidths).length > 52) throw invalidAppRequest('Check the column widths.');
        for (const [col, width] of Object.entries(sheet.columnWidths)) {
          if (!/^[A-Z]{1,3}$/.test(col) || typeof width !== 'number' || !Number.isFinite(width) || width < 40 || width > 360) throw invalidAppRequest('Check the column widths.');
        }
      }
      if (sheet.rowHeights !== undefined) {
        if (!sheet.rowHeights || typeof sheet.rowHeights !== 'object' || Array.isArray(sheet.rowHeights) || Object.keys(sheet.rowHeights).length > 300) throw invalidAppRequest('Check the row heights.');
        for (const [row, height] of Object.entries(sheet.rowHeights)) {
          if (!/^[1-9][0-9]{0,4}$/.test(row) || typeof height !== 'number' || !Number.isFinite(height) || height < 20 || height > 260) throw invalidAppRequest('Check the row heights.');
        }
      }
      if (sheet.conditionalFormats !== undefined) {
        if (!Array.isArray(sheet.conditionalFormats) || sheet.conditionalFormats.length > 30) throw invalidAppRequest('A sheet can contain up to 30 conditional formatting rules.');
        const seenRules = new Set<string>();
        const allowedRuleOperators = ['greaterThan', 'lessThan', 'greaterThanOrEqual', 'lessThanOrEqual', 'equal', 'notEqual', 'between', 'notBetween', 'contains', 'notContains', 'startsWith', 'endsWith', 'notEmpty', 'empty'];
        for (const rule of sheet.conditionalFormats) {
          if (!rule || typeof rule !== 'object' || typeof rule.id !== 'string' || !rule.id || rule.id.length > 100 || seenRules.has(rule.id)) throw invalidAppRequest('Check the conditional formatting rule.');
          seenRules.add(rule.id);
          if (typeof rule.range !== 'string' || rule.range.length > 40 || !/^[A-Z]{1,3}[1-9][0-9]{0,4}(?::[A-Z]{1,3}[1-9][0-9]{0,4})?$/i.test(rule.range.trim())) throw invalidAppRequest('Check the conditional formatting range.');
          const ruleType = String(rule.type ?? 'singleColor');
          if (!['singleColor', 'colorScale', 'dataBar'].includes(ruleType)) throw invalidAppRequest('Check the conditional formatting rule.');
          if (ruleType === 'singleColor') {
            if (!allowedRuleOperators.includes(String(rule.operator))) throw invalidAppRequest('Check the conditional formatting rule.');
          } else {
            if (rule.operator !== undefined && !allowedRuleOperators.includes(String(rule.operator))) throw invalidAppRequest('Check the conditional formatting rule.');
            for (const key of ['minColor', 'midColor', 'maxColor', 'color']) if (rule[key] !== undefined && !hexColor(rule[key])) throw invalidAppRequest('Check the conditional formatting colour.');
          }
          for (const flag of ['bold', 'italic', 'underline', 'strikethrough']) if (rule[flag] !== undefined && typeof rule[flag] !== 'boolean') throw invalidAppRequest('Check the conditional formatting style.');
          if (rule.value !== undefined && (typeof rule.value !== 'string' || rule.value.length > 200)) throw invalidAppRequest('Check the conditional formatting rule.');
          if (rule.value2 !== undefined && (typeof rule.value2 !== 'string' || rule.value2.length > 200)) throw invalidAppRequest('Check the conditional formatting rule.');
          if (rule.fill !== undefined && !hexColor(rule.fill)) throw invalidAppRequest('Check the conditional formatting color.');
          if (rule.color !== undefined && !hexColor(rule.color)) throw invalidAppRequest('Check the conditional formatting color.');
        }
      }
      const rangePattern = /^[A-Z]{1,3}[1-9][0-9]{0,4}(?::[A-Z]{1,3}[1-9][0-9]{0,4})?$/i;
      const rangeBox = (input: unknown) => {
        if (typeof input !== 'string' || input.length > 40 || !rangePattern.test(input.trim())) return null;
        const toCell = (text: string) => {
          const match = /^([A-Z]{1,3})([1-9][0-9]{0,4})$/i.exec(text);
          if (!match) return null;
          let col = 0;
          for (const char of match[1].toUpperCase()) col = col * 26 + (char.charCodeAt(0) - 64);
          return { row: Number(match[2]) - 1, col: col - 1 };
        };
        const [startText, endText] = input.trim().split(':');
        const start = toCell(startText);
        const end = toCell(endText || startText);
        if (!start || !end) return null;
        return { r1: Math.min(start.row, end.row), r2: Math.max(start.row, end.row), c1: Math.min(start.col, end.col), c2: Math.max(start.col, end.col) };
      };
      if (sheet.merges !== undefined) {
        if (!Array.isArray(sheet.merges) || sheet.merges.length > 100) throw invalidAppRequest('A sheet can contain up to 100 merged ranges.');
        const boxes: Array<{ r1: number; r2: number; c1: number; c2: number }> = [];
        for (const merge of sheet.merges) {
          const box = rangeBox(merge);
          if (!box) throw invalidAppRequest('Check the merged cell range.');
          if (boxes.some(other => box.r1 <= other.r2 && box.r2 >= other.r1 && box.c1 <= other.c2 && box.c2 >= other.c1)) throw invalidAppRequest('Merged cell ranges cannot overlap.');
          boxes.push(box);
        }
      }
      if (sheet.validations !== undefined) {
        if (!Array.isArray(sheet.validations) || sheet.validations.length > 30) throw invalidAppRequest('A sheet can contain up to 30 data validation rules.');
        const seenValidations = new Set<string>();
        for (const rule of sheet.validations) {
          if (!rule || typeof rule !== 'object' || Array.isArray(rule) || typeof rule.id !== 'string' || !rule.id || rule.id.length > 100 || seenValidations.has(rule.id)) throw invalidAppRequest('Check the data validation rule.');
          seenValidations.add(rule.id);
          if (!rangeBox(rule.range)) throw invalidAppRequest('Check the data validation range.');
          if (!['list', 'number', 'text', 'date', 'checkbox'].includes(String(rule.type))) throw invalidAppRequest('Check the data validation rule.');
          if (rule.operator !== undefined && !['greaterThan', 'greaterThanOrEqual', 'lessThan', 'lessThanOrEqual', 'equal', 'notEqual', 'between', 'notBetween', 'contains', 'notContains', 'startsWith', 'endsWith', 'isOneOf', 'checkbox'].includes(String(rule.operator))) throw invalidAppRequest('Check the data validation rule.');
          if (rule.type === 'date') {
            if (typeof rule.value !== 'string' || !rule.value.trim() || Number.isNaN(Date.parse(rule.value))) throw invalidAppRequest('Check the data validation rule.');
            if (['between', 'notBetween'].includes(String(rule.operator)) && (typeof rule.value2 !== 'string' || Number.isNaN(Date.parse(rule.value2)))) throw invalidAppRequest('Check the data validation rule.');
          }
          if (rule.allowBlank !== undefined && typeof rule.allowBlank !== 'boolean') throw invalidAppRequest('Check the data validation rule.');
          if (rule.value !== undefined && (typeof rule.value !== 'string' || rule.value.length > 200)) throw invalidAppRequest('Check the data validation rule.');
          if (rule.value2 !== undefined && (typeof rule.value2 !== 'string' || rule.value2.length > 200)) throw invalidAppRequest('Check the data validation rule.');
          if (rule.checkedValue !== undefined && (typeof rule.checkedValue !== 'string' || rule.checkedValue.length > 120)) throw invalidAppRequest('Check the data validation rule.');
          if (rule.uncheckedValue !== undefined && (typeof rule.uncheckedValue !== 'string' || rule.uncheckedValue.length > 120)) throw invalidAppRequest('Check the data validation rule.');
          if (rule.message !== undefined && (typeof rule.message !== 'string' || rule.message.length > 300)) throw invalidAppRequest('Check the data validation message.');
          if (rule.options !== undefined) {
            if (Array.isArray(rule.options)) {
              if (rule.options.length > 50 || rule.options.some((option: unknown) => typeof option !== 'string' || option.length > 120)) throw invalidAppRequest('Check the data validation options.');
            } else if (typeof rule.options !== 'string' || rule.options.length > 2000) throw invalidAppRequest('Check the data validation options.');
          }
        }
      }
    }
    if (value.sheets.every((sheet: any) => sheet.hidden === true)) throw invalidAppRequest('A workbook needs at least one visible sheet.');
    if (value.namedRanges !== undefined) {
      if (!Array.isArray(value.namedRanges) || value.namedRanges.length > 50) throw invalidAppRequest('A workbook can contain up to 50 named ranges.');
      const sheetIds = new Set(value.sheets.map((sheet: any) => sheet?.id).filter(Boolean));
      const seenNames = new Set<string>();
      const namedRangePattern = /^[A-Za-z_][A-Za-z0-9_.]{0,99}$/;
      const cellLike = /^[A-Za-z]{1,3}[0-9]{1,5}$/;
      for (const row of value.namedRanges) {
        if (!row || typeof row !== 'object' || Array.isArray(row) || typeof row.id !== 'string' || !row.id || row.id.length > 100) throw invalidAppRequest('Check the named range.');
        if (typeof row.name !== 'string' || !namedRangePattern.test(row.name.trim()) || cellLike.test(row.name.trim())) throw invalidAppRequest('Check the named range name.');
        const normalized = row.name.trim().toLowerCase();
        if (seenNames.has(normalized)) throw invalidAppRequest('Named range names must be unique.');
        seenNames.add(normalized);
        if (typeof row.sheetId !== 'string' || !sheetIds.has(row.sheetId)) throw invalidAppRequest('Check the named range sheet.');
        if (typeof row.range !== 'string' || row.range.length > 40 || !/^[A-Z]{1,3}[1-9][0-9]{0,4}(?::[A-Z]{1,3}[1-9][0-9]{0,4})?$/i.test(row.range.trim())) throw invalidAppRequest('Check the named range.');
      }
    }
  }
  if (app === 'slides') {
    if (!Array.isArray(value.slides) || value.slides.length < 1 || value.slides.length > 120) throw invalidAppRequest('A deck needs between 1 and 120 slides.');
    if (value.slideNumbers !== undefined && typeof value.slideNumbers !== 'boolean') throw invalidAppRequest('Check the slide numbers setting.');
    const hex = (input: unknown) => typeof input === 'string' && /^#[0-9a-f]{6}$/i.test(input);
    const slideShapes = ['rect', 'pill', 'circle', 'ellipse', 'line', 'triangle', 'star', 'diamond', 'hexagon', 'arrowRight', 'arrowLeft', 'parallelogram', 'trapezoid', 'pentagon', 'cross', 'heart', 'speech', 'chevron'];
    const slideChartTypes = ['bar', 'line', 'pie', 'doughnut', 'area', 'horizontalBar'];
    const slideFonts = ['system', 'serif', 'rounded', 'mono'];
    const slideDirections = ['left', 'right', 'up', 'down'];
    if (value.theme !== undefined) {
      if (!value.theme || typeof value.theme !== 'object' || Array.isArray(value.theme)) throw invalidAppRequest('Check the deck theme.');
      for (const key of ['background', 'foreground', 'accent', 'surface']) if (value.theme[key] !== undefined && !hex(value.theme[key])) throw invalidAppRequest('Check the deck theme colors.');
      if (value.theme.font !== undefined && !slideFonts.includes(String(value.theme.font))) throw invalidAppRequest('Check the deck theme font.');
      if (value.theme.id !== undefined && (typeof value.theme.id !== 'string' || value.theme.id.length > 40)) throw invalidAppRequest('Check the deck theme.');
      if (value.theme.label !== undefined && (typeof value.theme.label !== 'string' || value.theme.label.length > 60)) throw invalidAppRequest('Check the deck theme.');
    }
    if (value.customThemes !== undefined) {
      if (!Array.isArray(value.customThemes) || value.customThemes.length > 8) throw invalidAppRequest('Check the deck themes.');
      const themeIds = new Set<string>();
      for (const theme of value.customThemes) {
        if (!theme || typeof theme !== 'object' || Array.isArray(theme)
          || typeof theme.id !== 'string' || !theme.id || theme.id.length > 40 || themeIds.has(theme.id)
          || typeof theme.label !== 'string' || !theme.label || theme.label.length > 60
          || !['background', 'foreground', 'accent', 'surface'].every(key => hex(theme[key]))
          || !slideFonts.includes(String(theme.font))) throw invalidAppRequest('Check the deck themes.');
        themeIds.add(theme.id);
      }
    }
    const shapeVariants: Record<string, string> = {
      rightTriangle: 'triangle', star4: 'star', star6: 'star', star8: 'star', star12: 'star',
      arrowDouble: 'arrowRight', arrowUp: 'arrowRight', arrowDown: 'arrowRight', arrowLeftRight: 'arrowRight', arrowBent: 'arrowRight', arrowUTurn: 'arrowRight',
      calloutRound: 'speech', calloutOval: 'speech', calloutCloud: 'speech',
      octagon: 'hexagon', cloud: 'rect', lightning: 'rect', frame: 'rect',
      sun: 'circle', moon: 'circle', donut: 'circle', teardrop: 'circle',
    };
    const hasNoCredentials = (url: URL) => !url.username && !url.password;
    const mediaEmbedValid = (kind: string, raw: string) => {
      if (typeof raw !== 'string' || raw.length > 2000 || !/^https?:\/\//i.test(raw)) return false;
      let url: URL;
      try { url = new URL(raw); } catch { return false; }
      if (!['http:', 'https:'].includes(url.protocol) || !hasNoCredentials(url)) return false;
      const path = url.pathname;
      if (kind === 'video') {
        const host = url.hostname.toLowerCase();
        if (['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtube-nocookie.com', 'www.youtube-nocookie.com'].includes(host)) {
          const v = url.searchParams.get('v') || '';
          if (/^[A-Za-z0-9_-]{6,20}$/.test(v)) return true;
          const match = /^\/(?:embed|shorts)\/([A-Za-z0-9_-]{6,20})(?:\/|$)/.exec(path);
          return Boolean(match);
        }
        if (host === 'youtu.be') return /^\/[A-Za-z0-9_-]{6,20}\/?$/.test(path);
        if (['vimeo.com', 'www.vimeo.com', 'player.vimeo.com'].includes(host)) return /\/\d{1,12}(?:[/?#]|$)/.test(path);
        return /\.(?:mp4|webm|ogv|mov|m4v)$/i.test(path);
      }
      if (kind === 'audio') return /\.(?:mp3|wav|ogg|oga|m4a|aac|flac)$/i.test(path);
      return false;
    };
    for (const slide of value.slides) {
      if (!slide || typeof slide !== 'object') throw invalidAppRequest();
      if (slide.id !== undefined && (typeof slide.id !== 'string' || !slide.id || slide.id.length > 100)) throw invalidAppRequest('Check the slide.');
      if (slide.hidden !== undefined && typeof slide.hidden !== 'boolean') throw invalidAppRequest('Check whether the slide is hidden.');
      if (slide.slideNumber !== undefined && typeof slide.slideNumber !== 'boolean') throw invalidAppRequest('Check the slide number setting.');
      if (slide.background !== undefined && !hex(slide.background)) throw invalidAppRequest('Check the slide background.');
      if (slide.notes !== undefined && (typeof slide.notes !== 'string' || slide.notes.length > 6000)) throw invalidAppRequest('This slide note is too long.');
      if (slide.layout !== undefined && (typeof slide.layout !== 'string' || slide.layout.length > 40)) throw invalidAppRequest('Check the slide layout.');
      if (slide.transition !== undefined) {
        const transition = slide.transition;
        if (!transition || typeof transition !== 'object' || Array.isArray(transition)) throw invalidAppRequest('Check the slide transition.');
        if (transition.type !== undefined && !['none', 'fade', 'slide', 'push', 'zoom'].includes(String(transition.type))) throw invalidAppRequest('Unsupported slide transition.');
        if (transition.duration !== undefined && (typeof transition.duration !== 'number' || !Number.isFinite(transition.duration) || transition.duration < 100 || transition.duration > 3000)) throw invalidAppRequest('Check the slide transition duration.');
        if (transition.direction !== undefined && !slideDirections.includes(String(transition.direction))) throw invalidAppRequest('Check the slide transition direction.');
      }
      if (slide.elements !== undefined && !Array.isArray(slide.elements)) throw invalidAppRequest('Check the slide objects.');
      if (Array.isArray(slide.elements) && slide.elements.length > 120) throw invalidAppRequest('This slide has too many objects.');
      for (const el of slide.elements || []) {
        if (!el || typeof el !== 'object' || !['text', 'shape', 'image', 'line', 'chart', 'table'].includes(el.type)) throw invalidAppRequest('Unsupported slide object.');
        if (el.text !== undefined && (typeof el.text !== 'string' || el.text.length > 6000)) throw invalidAppRequest('This slide text is too long.');
        if (el.src) safeHttpUrl(el.src);
        if (el.link) safeHttpUrl(el.link);
        for (const key of ['x', 'y', 'w', 'h']) if (el[key] !== undefined && (typeof el[key] !== 'number' || !Number.isFinite(el[key]) || el[key] < -5000 || el[key] > 5000)) throw invalidAppRequest('Check the slide object position.');
        if (el.itemId !== undefined && el.itemId !== null && !/^[a-f0-9-]{36}$/i.test(String(el.itemId))) throw invalidAppRequest('Check the slide image.');
        if (el.alt !== undefined && (typeof el.alt !== 'string' || el.alt.length > 300)) throw invalidAppRequest('Check the slide image description.');
        if (el.placeholder !== undefined && (typeof el.placeholder !== 'string' || el.placeholder.length > 40)) throw invalidAppRequest('Check the slide object.');
        if (el.groupId !== undefined && (typeof el.groupId !== 'string' || !el.groupId || el.groupId.length > 100)) throw invalidAppRequest('Check the slide object grouping.');
        for (const key of ['color', 'fill', 'borderColor', 'highlight', 'headerFill']) if (el[key] !== undefined && !hex(el[key])) throw invalidAppRequest('Check the slide object color.');
        if (el.size !== undefined && (typeof el.size !== 'number' || !Number.isFinite(el.size) || el.size < 8 || el.size > 240)) throw invalidAppRequest('Check the slide text size.');
        if (el.weight !== undefined && (typeof el.weight !== 'number' || !Number.isFinite(el.weight) || el.weight < 100 || el.weight > 900)) throw invalidAppRequest('Check the slide text weight.');
        if (el.align !== undefined && !['left', 'center', 'right'].includes(String(el.align))) throw invalidAppRequest('Check the slide text alignment.');
        for (const flag of ['italic', 'underline', 'strike', 'shadow']) if (el[flag] !== undefined && typeof el[flag] !== 'boolean') throw invalidAppRequest('Check the slide text style.');
        if (el.shape !== undefined && !slideShapes.includes(String(el.shape))) throw invalidAppRequest('Unsupported slide shape.');
        if (el.shapeVariant !== undefined) {
          if (typeof el.shapeVariant !== 'string' || !Object.prototype.hasOwnProperty.call(shapeVariants, el.shapeVariant) || shapeVariants[el.shapeVariant] !== el.shape) throw invalidAppRequest('Unsupported slide shape variant.');
        }
        if (el.linePath !== undefined && !['straight', 'elbow', 'curved'].includes(String(el.linePath))) throw invalidAppRequest('Check the slide line path.');
        for (const key of ['startArrow', 'endArrow']) if (el[key] !== undefined && !['none', 'triangle', 'open', 'circle', 'diamond', 'square'].includes(String(el[key]))) throw invalidAppRequest('Check the slide arrowheads.');
        if (el.baseline !== undefined && !['normal', 'super', 'sub'].includes(String(el.baseline))) throw invalidAppRequest('Check the slide text baseline.');
        if (el.autofit !== undefined && !['none', 'shrink', 'resize'].includes(String(el.autofit))) throw invalidAppRequest('Check the slide text fitting.');
        if (el.listStyle !== undefined && !['disc', 'circle', 'square', 'decimal', 'lowerAlpha', 'upperAlpha', 'lowerRoman', 'upperRoman'].includes(String(el.listStyle))) throw invalidAppRequest('Check the slide list style.');
        if (el.listStart !== undefined && (!Number.isInteger(el.listStart) || el.listStart < 1 || el.listStart > 99)) throw invalidAppRequest('Check the slide list start.');
        if (el.mediaKind !== undefined) {
          const kind = String(el.mediaKind);
          if (!['video', 'audio'].includes(kind)) throw invalidAppRequest('Check the slide media link.');
          const hasItem = el.itemId !== undefined && el.itemId !== null && el.itemId !== '';
          if (hasItem) {
            if (typeof el.itemId !== 'string' || !/^[a-f0-9-]{36}$/i.test(el.itemId)) throw invalidAppRequest('Check the slide media link.');
            // Item-backed media streams from Files; an external embed URL cannot
            // be combined with a linked workspace item.
            if (el.src !== undefined && el.src !== null && el.src !== '') throw invalidAppRequest('Check the slide media link.');
          } else if (typeof el.src !== 'string' || !mediaEmbedValid(kind, el.src)) throw invalidAppRequest('Check the slide media link.');
        }
        if (el.radius !== undefined && (typeof el.radius !== 'string' || el.radius.length > 12)) throw invalidAppRequest('Check the slide shape.');
        if (el.chartType !== undefined && !slideChartTypes.includes(String(el.chartType))) throw invalidAppRequest('Unsupported slide chart type.');
        for (const key of ['labels', 'values']) if (el[key] !== undefined && (typeof el[key] !== 'string' || el[key].length > 1000)) throw invalidAppRequest('Check the slide chart data.');
        if (el.title !== undefined && (typeof el.title !== 'string' || el.title.length > 120)) throw invalidAppRequest('Check the slide chart title.');
        for (const flag of ['showLegend', 'showValues', 'gridlines']) if (el[flag] !== undefined && typeof el[flag] !== 'boolean') throw invalidAppRequest('Check the slide chart options.');
        if (el.rot !== undefined && (typeof el.rot !== 'number' || !Number.isFinite(el.rot) || el.rot < -180 || el.rot > 180)) throw invalidAppRequest('Check the slide object rotation.');
        if (el.opacity !== undefined && (typeof el.opacity !== 'number' || !Number.isFinite(el.opacity) || el.opacity < 0.05 || el.opacity > 1)) throw invalidAppRequest('Check the slide object opacity.');
        if (el.type !== 'table' && el.borderWidth !== undefined && (typeof el.borderWidth !== 'number' || !Number.isFinite(el.borderWidth) || el.borderWidth < 0 || el.borderWidth > 24)) throw invalidAppRequest('Check the slide object border.');
        if (el.type !== 'table' && el.lineStyle !== undefined && !['solid', 'dashed', 'dotted'].includes(String(el.lineStyle))) throw invalidAppRequest('Check the slide line style.');
        if (el.font !== undefined && !slideFonts.includes(String(el.font))) throw invalidAppRequest('Check the slide text font.');
        if (el.lineHeight !== undefined && (typeof el.lineHeight !== 'number' || !Number.isFinite(el.lineHeight) || el.lineHeight < 0.8 || el.lineHeight > 3)) throw invalidAppRequest('Check the slide text spacing.');
        if (el.letterSpacing !== undefined && (typeof el.letterSpacing !== 'number' || !Number.isFinite(el.letterSpacing) || el.letterSpacing < -2 || el.letterSpacing > 30)) throw invalidAppRequest('Check the slide text spacing.');
        if (el.verticalAlign !== undefined && !['top', 'middle', 'bottom'].includes(String(el.verticalAlign))) throw invalidAppRequest('Check the slide text alignment.');
        if (el.padding !== undefined && (typeof el.padding !== 'number' || !Number.isFinite(el.padding) || el.padding < 0 || el.padding > 80)) throw invalidAppRequest('Check the slide text padding.');
        if (el.list !== undefined && !['none', 'bullet', 'number'].includes(String(el.list))) throw invalidAppRequest('Check the slide list style.');
        if (el.fit !== undefined && !['contain', 'cover'].includes(String(el.fit))) throw invalidAppRequest('Check how the image fits the frame.');
        if (el.animation !== undefined) {
          const animation = el.animation;
          if (!animation || typeof animation !== 'object' || Array.isArray(animation)) throw invalidAppRequest('Check the slide animation.');
          if (animation.effect !== undefined && !['none', 'fade', 'rise', 'zoom', 'left', 'right', 'pop'].includes(String(animation.effect))) throw invalidAppRequest('Unsupported slide animation.');
          if (animation.order !== undefined && (!Number.isInteger(animation.order) || animation.order < 1 || animation.order > 20)) throw invalidAppRequest('Check the slide animation order.');
          if (animation.duration !== undefined && (typeof animation.duration !== 'number' || !Number.isFinite(animation.duration) || animation.duration < 100 || animation.duration > 3000)) throw invalidAppRequest('Check the slide animation duration.');
          if (animation.delay !== undefined && (typeof animation.delay !== 'number' || !Number.isFinite(animation.delay) || animation.delay < 0 || animation.delay > 5000)) throw invalidAppRequest('Check the slide animation delay.');
          if (animation.trigger !== undefined && !['onClick', 'withPrevious', 'afterPrevious'].includes(String(animation.trigger))) throw invalidAppRequest('Check the slide animation trigger.');
        }
        if (el.type === 'table') {
          const tableRows = el.rows === undefined ? 3 : el.rows;
          const tableCols = el.cols === undefined ? 3 : el.cols;
          if (!Number.isInteger(tableRows) || tableRows < 1 || tableRows > 20) throw invalidAppRequest('A table can have between 1 and 20 rows.');
          if (!Number.isInteger(tableCols) || tableCols < 1 || tableCols > 10) throw invalidAppRequest('A table can have between 1 and 10 columns.');
          if (el.header !== undefined && typeof el.header !== 'boolean') throw invalidAppRequest('Check the table header.');
          if (el.cells !== undefined) {
            if (!Array.isArray(el.cells) || el.cells.length > 300 || el.cells.some((cell: any) => typeof cell !== 'string' || cell.length > 1000)) throw invalidAppRequest('Check the table contents.');
          }
          if (el.merges !== undefined) {
            if (!Array.isArray(el.merges) || el.merges.length > 100) throw invalidAppRequest('Check the table merges.');
            const used = new Set<string>();
            for (const merge of el.merges) {
              if (!merge || typeof merge !== 'object' || Array.isArray(merge)) throw invalidAppRequest('Check the table merges.');
              const { r, c, rs, cs } = merge;
              if (![r, c, rs, cs].every(Number.isInteger) || r < 0 || c < 0 || rs < 1 || cs < 1 || r + rs > tableRows || c + cs > tableCols || (rs === 1 && cs === 1)) throw invalidAppRequest('Check the table merges.');
              for (let rr = r; rr < r + rs; rr++) for (let cc = c; cc < c + cs; cc++) {
                const key = `${rr}:${cc}`;
                if (used.has(key)) throw invalidAppRequest('Check the table merges.');
                used.add(key);
              }
            }
          }
          if (el.cellStyles !== undefined) {
            if (!el.cellStyles || typeof el.cellStyles !== 'object' || Array.isArray(el.cellStyles) || Object.keys(el.cellStyles).length > tableRows * tableCols) throw invalidAppRequest('Check the table cell styles.');
            const allowed = ['fill', 'color', 'borderColor', 'bold', 'italic', 'underline', 'strike', 'align', 'verticalAlign', 'size', 'borderWidth', 'lineStyle'];
            for (const [key, style] of Object.entries(el.cellStyles as Record<string, unknown>)) {
              const match = /^(\d+):(\d+)$/.exec(key);
              if (!match || Number(match[1]) >= tableRows || Number(match[2]) >= tableCols || !style || typeof style !== 'object' || Array.isArray(style)) throw invalidAppRequest('Check the table cell styles.');
              const cell = style as Record<string, unknown>;
              if (Object.keys(cell).some(field => !allowed.includes(field))) throw invalidAppRequest('Check the table cell styles.');
              for (const colorKey of ['fill', 'color', 'borderColor']) if (cell[colorKey] !== undefined && !hex(cell[colorKey])) throw invalidAppRequest('Check the table cell styles.');
              for (const flag of ['bold', 'italic', 'underline', 'strike']) if (cell[flag] !== undefined && typeof cell[flag] !== 'boolean') throw invalidAppRequest('Check the table cell styles.');
              if (cell.align !== undefined && !['left', 'center', 'right'].includes(String(cell.align))) throw invalidAppRequest('Check the table cell styles.');
              if (cell.verticalAlign !== undefined && !['top', 'middle', 'bottom'].includes(String(cell.verticalAlign))) throw invalidAppRequest('Check the table cell styles.');
              if (cell.size !== undefined && (typeof cell.size !== 'number' || !Number.isFinite(cell.size) || cell.size < 8 || cell.size > 80)) throw invalidAppRequest('Check the table cell styles.');
              if (cell.borderWidth !== undefined && (typeof cell.borderWidth !== 'number' || !Number.isFinite(cell.borderWidth) || cell.borderWidth < 0 || cell.borderWidth > 24)) throw invalidAppRequest('Check the table cell styles.');
              if (cell.lineStyle !== undefined && !['solid', 'dashed', 'dotted'].includes(String(cell.lineStyle))) throw invalidAppRequest('Check the table cell styles.');
            }
          }
          if (el.colWidths !== undefined) {
            if (!Array.isArray(el.colWidths) || el.colWidths.length !== tableCols || el.colWidths.some((width: unknown) => typeof width !== 'number' || !Number.isFinite(width) || width <= 0 || width > 100)) throw invalidAppRequest('Check the table column widths.');
          }
          if (el.rowHeights !== undefined) {
            if (!Array.isArray(el.rowHeights) || el.rowHeights.length !== tableRows || el.rowHeights.some((height: unknown) => typeof height !== 'number' || !Number.isFinite(height) || height <= 0 || height > 100)) throw invalidAppRequest('Check the table row heights.');
          }
          if (el.borderWidth !== undefined && (typeof el.borderWidth !== 'number' || !Number.isFinite(el.borderWidth) || el.borderWidth < 0 || el.borderWidth > 24)) throw invalidAppRequest('Check the table style.');
          if (el.lineStyle !== undefined && !['solid', 'dashed', 'dotted'].includes(String(el.lineStyle))) throw invalidAppRequest('Check the table style.');
          if (el.cellPadding !== undefined && (typeof el.cellPadding !== 'number' || !Number.isFinite(el.cellPadding) || el.cellPadding < 0 || el.cellPadding > 40)) throw invalidAppRequest('Check the table style.');
        }
      }
    }
  }
  if (app === 'forms') {
    const formCopy = (input: unknown, max: number) => { if (input !== undefined && input !== null && (typeof input !== 'string' || input.length > max)) throw invalidAppRequest('Check the form text.'); };
    formCopy(value.welcomeTitle, 180); formCopy(value.welcomeDescription, 2000); formCopy(value.buttonLabel, 40);
    formCopy(value.confirmationTitle, 180); formCopy(value.confirmationMessage, 2000);
    const formBool = (input: unknown, label = 'Check the form settings.') => { if (input !== undefined && typeof input !== 'boolean') throw invalidAppRequest(label); };
    for (const key of ['published', 'acceptingResponses', 'allowMultiple', 'allowResponseEditing', 'showProgressBar', 'shuffleQuestions',
      'showSubmitAnother', 'showResultsSummary', 'disableAutosave', 'quiz', 'releaseFeedback', 'showMissedQuestions',
      'showCorrectAnswers', 'showPointValues', 'collectEmail']) formBool(value[key]);
    if (value.defaultPoints !== undefined && (typeof value.defaultPoints !== 'number' || !Number.isFinite(value.defaultPoints) || value.defaultPoints < 0 || value.defaultPoints > 100)) throw invalidAppRequest('Check the form settings.');
    if (value.responseLimit !== undefined && (!Number.isInteger(value.responseLimit) || value.responseLimit < 0 || value.responseLimit > 100000)) throw invalidAppRequest('Check the form settings.');
    if (value.collectEmailMode !== undefined && !['none', 'verified', 'input'].includes(String(value.collectEmailMode))) throw invalidAppRequest('Check the form settings.');
    if (value.sendResponseCopy !== undefined && !['off', 'when_requested', 'always'].includes(String(value.sendResponseCopy))) throw invalidAppRequest('Check the form settings.');
    if (value.closeDate !== undefined) {
      if (value.closeDate !== null && (typeof value.closeDate !== 'string' || value.closeDate.length > 40
        || (value.closeDate !== '' && (Number.isNaN(Date.parse(value.closeDate)) || !/^\d{4}-\d{2}-\d{2}T/.test(value.closeDate))))) throw invalidAppRequest('Check the form close date.');
    }
    if (value.closedMessage !== undefined && (typeof value.closedMessage !== 'string' || value.closedMessage.length > 2000)) throw invalidAppRequest('Check the form text.');
    if (value.linkedSheetId !== undefined && value.linkedSheetId !== null && value.linkedSheetId !== ''
      && (typeof value.linkedSheetId !== 'string' || !/^[a-f0-9-]{36}$/i.test(value.linkedSheetId))) throw invalidAppRequest('Check the form settings.');
    if (value.theme !== undefined) {
      const theme = value.theme;
      if (!theme || typeof theme !== 'object' || Array.isArray(theme)) throw invalidAppRequest('Check the form theme.');
      if (theme.accent !== undefined && (typeof theme.accent !== 'string' || !/^#[0-9a-f]{6}$/i.test(theme.accent))) throw invalidAppRequest('Check the form theme color.');
      if (theme.style !== undefined && !['card', 'plain'].includes(String(theme.style))) throw invalidAppRequest('Check the form theme style.');
      if (theme.background !== undefined && (typeof theme.background !== 'string' || !/^#[0-9a-f]{6}$/i.test(theme.background))) throw invalidAppRequest('Check the form theme color.');
      const fonts = ['Roboto', 'Open Sans', 'Georgia', 'Arial', 'Verdana', 'Trebuchet MS', 'Courier New'];
      for (const key of ['fontHeader', 'fontQuestion', 'fontBody']) if (theme[key] !== undefined && !fonts.includes(String(theme[key]))) throw invalidAppRequest('Check the form theme.');
      if (theme.headerSize !== undefined && ![20, 24, 28, 32].includes(theme.headerSize)) throw invalidAppRequest('Check the form theme.');
      if (theme.questionSize !== undefined && ![10, 12, 14, 16].includes(theme.questionSize)) throw invalidAppRequest('Check the form theme.');
      if (theme.bodySize !== undefined && ![9, 11, 13, 14].includes(theme.bodySize)) throw invalidAppRequest('Check the form theme.');
      for (const key of ['headerImageId', 'backgroundImageId']) {
        if (theme[key] !== undefined && theme[key] !== null && theme[key] !== '' && (typeof theme[key] !== 'string' || !/^[a-f0-9-]{36}$/i.test(theme[key]))) throw invalidAppRequest('Check the form theme.');
      }
    }
    if (value.questions !== undefined && !Array.isArray(value.questions)) throw invalidAppRequest();
    if (!Array.isArray(value.questions) || value.questions.length > 100) throw invalidAppRequest('A form can contain up to 100 items.');
    const formTypes = ['short_text', 'long_text', 'multiple_choice', 'checkboxes', 'dropdown', 'file_upload',
      'rating', 'star_rating', 'multiple_choice_grid', 'checkbox_grid', 'date', 'time', 'number', 'picture_choice',
      'title_description', 'image', 'video', 'section'];
    const displayTypes = ['title_description', 'image', 'video', 'section'];
    const optionTypes = ['multiple_choice', 'checkboxes', 'dropdown', 'picture_choice'];
    const validateFeedback = (feedback: any) => {
      if (!feedback || typeof feedback !== 'object' || Array.isArray(feedback)) throw invalidAppRequest('Check the question feedback.');
      if (Object.keys(feedback).some(key => !['correct', 'incorrect'].includes(key))) throw invalidAppRequest('Check the question feedback.');
      for (const key of ['correct', 'incorrect']) if (feedback[key] !== undefined && (typeof feedback[key] !== 'string' || feedback[key].length > 500)) throw invalidAppRequest('Check the question feedback.');
    };
    const validateQuestionValidation = (question: any) => {
      const validation = question.validation;
      if (validation === undefined || validation === null) return;
      if (!['short_text', 'long_text', 'number'].includes(question.type) || !validation || typeof validation !== 'object' || Array.isArray(validation)) throw invalidAppRequest('Check the response validation.');
      if (!['number', 'length', 'text', 'regex'].includes(String(validation.type))) throw invalidAppRequest('Check the response validation.');
      if (validation.message !== undefined && (typeof validation.message !== 'string' || validation.message.length > 300)) throw invalidAppRequest('Check the response validation.');
      if (validation.type === 'number' || validation.type === 'length') {
        if (!['greater_than', 'greater_than_or_equal', 'less_than', 'less_than_or_equal', 'equal_to', 'not_equal_to', 'between', 'not_between'].includes(String(validation.operator))) throw invalidAppRequest('Check the response validation.');
        const numeric = (entry: unknown) => typeof entry === 'string' && entry.length <= 40 && entry.trim() !== '' && Number.isFinite(Number(entry));
        if (!numeric(validation.value)) throw invalidAppRequest('Check the response validation.');
        if (['between', 'not_between'].includes(String(validation.operator))) { if (!numeric(validation.value2)) throw invalidAppRequest('Check the response validation.'); }
        else if (validation.value2 !== undefined && !numeric(validation.value2)) throw invalidAppRequest('Check the response validation.');
      } else if (validation.type === 'text') {
        if (!['contains', 'does_not_contain', 'starts_with', 'ends_with'].includes(String(validation.operator))) throw invalidAppRequest('Check the response validation.');
        if (typeof validation.value !== 'string' || validation.value.length > 200) throw invalidAppRequest('Check the response validation.');
      } else if (validation.type === 'regex') {
        if (typeof validation.pattern !== 'string' || !validation.pattern || validation.pattern.length > 200) throw invalidAppRequest('Check the response validation.');
        try { new RegExp(validation.pattern); } catch { throw invalidAppRequest('Check the response validation.'); }
      }
    };
    const seenIds = new Set<string>();
    for (const q of value.questions) {
      if (!q || typeof q !== 'object' || Array.isArray(q) || !formTypes.includes(String(q.type))) throw invalidAppRequest('Unsupported question type.');
      if (typeof q.id !== 'string' || !q.id || q.id.length > 100 || seenIds.has(q.id)) throw invalidAppRequest('Check the question details.');
      seenIds.add(q.id);
      if (q.title !== undefined && (typeof q.title !== 'string' || q.title.length > 300)) throw invalidAppRequest('Check the question title.');
      if (q.description !== undefined && (typeof q.description !== 'string' || q.description.length > 1000)) throw invalidAppRequest('This question description is too long.');
      if (q.sectionTitle !== undefined && (typeof q.sectionTitle !== 'string' || q.sectionTitle.length > 180)) throw invalidAppRequest('Check the section title.');
      if (q.sectionDescription !== undefined && (typeof q.sectionDescription !== 'string' || q.sectionDescription.length > 1000)) throw invalidAppRequest('This section description is too long.');
      if (displayTypes.includes(q.type)) {
        if (['options', 'correct', 'points', 'required', 'rows', 'columns', 'fileUpload'].some(key => q[key] !== undefined)) throw invalidAppRequest('Check the question details.');
        if (q.type === 'image' && q.imageItemId !== undefined && q.imageItemId !== null && q.imageItemId !== ''
          && (typeof q.imageItemId !== 'string' || !/^[a-f0-9-]{36}$/i.test(q.imageItemId))) throw invalidAppRequest('Check the question image.');
        if (q.type === 'video' && q.videoUrl !== undefined && q.videoUrl !== null && q.videoUrl !== ''
          && (typeof q.videoUrl !== 'string' || q.videoUrl.length > 500 || !q.videoUrl.startsWith('https://'))) throw invalidAppRequest('Check the video link.');
        continue;
      }
      if (q.required !== undefined && typeof q.required !== 'boolean') throw invalidAppRequest('Check the question details.');
      if (q.imageItemId !== undefined && q.imageItemId !== null && q.imageItemId !== ''
        && (typeof q.imageItemId !== 'string' || !/^[a-f0-9-]{36}$/i.test(q.imageItemId))) throw invalidAppRequest('Check the question image.');
      if (q.shuffleOptions !== undefined && typeof q.shuffleOptions !== 'boolean') throw invalidAppRequest('Check the question details.');
      if (q.allowOther !== undefined && typeof q.allowOther !== 'boolean') throw invalidAppRequest('Check the question details.');
      if (!optionTypes.includes(q.type) && q.allowOther === true) throw invalidAppRequest('Check the question details.');
      if (q.feedback !== undefined) validateFeedback(q.feedback);
      validateQuestionValidation(q);
      if (optionTypes.includes(q.type)) {
        if (!Array.isArray(q.options) || q.options.length < 1 || q.options.length > 100 || q.options.some((option: any) => typeof option !== 'string' || option.length > 200)) {
          if (q.type === 'picture_choice' && Array.isArray(q.options) && !q.options.length) throw invalidAppRequest('Add at least one picture option.');
          throw invalidAppRequest('Check the question options.');
        }
        if (q.optionImages !== undefined) {
          if (q.type === 'dropdown') throw invalidAppRequest('Check the question options.');
          if (!Array.isArray(q.optionImages) || q.optionImages.length > 100) throw invalidAppRequest('Check the picture options.');
          for (const image of q.optionImages) if (image !== null && image !== undefined && image !== '' && (typeof image !== 'string' || !/^[a-f0-9-]{36}$/i.test(image))) throw invalidAppRequest('Check the picture option image.');
        }
        if (q.type === 'checkboxes') {
          if (q.correct !== undefined) {
            if (!Array.isArray(q.correct) || q.correct.length > 100 || q.correct.some((entry: any) => typeof entry !== 'string' || entry.length > 200 || !q.options.includes(entry))) throw invalidAppRequest('Check the question answer.');
          }
        } else if (q.type === 'multiple_choice' || q.type === 'dropdown') {
          if (q.correct !== undefined && (typeof q.correct !== 'string' || q.correct.length > 200 || (q.correct !== '' && !q.options.includes(q.correct)))) throw invalidAppRequest('Check the question answer.');
        } else if (q.correct !== undefined) {
          if (!(typeof q.correct === 'string' && q.correct.length <= 200 && (q.correct === '' || q.options.includes(q.correct)))) throw invalidAppRequest('Check the question answer.');
        }
        if (q.points !== undefined && (typeof q.points !== 'number' || !Number.isFinite(q.points) || q.points < 0 || q.points > 100)) throw invalidAppRequest('Check the question points.');
        if (q.type === 'picture_choice' && q.validation !== undefined && q.validation !== null) throw invalidAppRequest('Check the response validation.');
      } else if (q.type === 'rating') {
        const min = q.scaleMin === undefined ? 1 : q.scaleMin; const max = q.scaleMax === undefined ? 5 : q.scaleMax;
        if (!Number.isInteger(min) || !Number.isInteger(max) || (min !== 0 && min !== 1) || max > 10 || max - min < 1) throw invalidAppRequest('Check the rating scale.');
        if (q.lowLabel !== undefined && (typeof q.lowLabel !== 'string' || q.lowLabel.length > 60)) throw invalidAppRequest('Check the rating labels.');
        if (q.highLabel !== undefined && (typeof q.highLabel !== 'string' || q.highLabel.length > 60)) throw invalidAppRequest('Check the rating labels.');
        if (q.correct !== undefined || q.points !== undefined) throw invalidAppRequest('Check the question details.');
        if (q.validation !== undefined && q.validation !== null) throw invalidAppRequest('Check the response validation.');
      } else if (q.type === 'star_rating') {
        if (q.ratingIcon !== undefined && !['star', 'heart', 'thumbs_up'].includes(String(q.ratingIcon))) throw invalidAppRequest('Check the rating icon.');
        if (q.scaleMax !== undefined && (!Number.isInteger(q.scaleMax) || q.scaleMax < 2 || q.scaleMax > 10)) throw invalidAppRequest('Check the rating scale.');
        if (q.lowLabel !== undefined && (typeof q.lowLabel !== 'string' || q.lowLabel.length > 60)) throw invalidAppRequest('Check the rating labels.');
        if (q.highLabel !== undefined && (typeof q.highLabel !== 'string' || q.highLabel.length > 60)) throw invalidAppRequest('Check the rating labels.');
        if (q.correct !== undefined || q.points !== undefined) throw invalidAppRequest('Check the question details.');
        if (q.validation !== undefined && q.validation !== null) throw invalidAppRequest('Check the response validation.');
      } else if (q.type === 'multiple_choice_grid' || q.type === 'checkbox_grid') {
        const checkLabels = (list: unknown) => Array.isArray(list) && list.length >= 1 && list.length <= 20 && list.every((entry: any) => typeof entry === 'string' && entry.length <= 200);
        if (!checkLabels(q.rows) || !checkLabels(q.columns)) throw invalidAppRequest('Check the grid rows and columns.');
        for (const flag of ['requireOnePerRow', 'limitOnePerColumn', 'shuffleOptions']) if (q[flag] !== undefined && typeof q[flag] !== 'boolean') throw invalidAppRequest('Check the question details.');
        if (q.options !== undefined || q.correct !== undefined || q.points !== undefined) throw invalidAppRequest('Check the question details.');
        if (q.validation !== undefined && q.validation !== null) throw invalidAppRequest('Check the response validation.');
      } else if (q.type === 'file_upload') {
        if (q.fileUpload !== undefined) {
          const config = q.fileUpload;
          if (!config || typeof config !== 'object' || Array.isArray(config)) throw invalidAppRequest('Check the file upload settings.');
          if (!Array.isArray(config.allowedTypes) || config.allowedTypes.length < 1 || config.allowedTypes.length > 9
            || config.allowedTypes.some((entry: any) => !['any', 'document', 'spreadsheet', 'presentation', 'pdf', 'image', 'video', 'audio'].includes(String(entry)))
            || (config.allowedTypes.includes('any') && config.allowedTypes.length !== 1)) throw invalidAppRequest('Check the file upload settings.');
          if (![1, 3, 5, 10].includes(config.maxFiles)) throw invalidAppRequest('Check the file upload settings.');
          if (!Number.isInteger(config.maxSizeMb) || config.maxSizeMb < 1 || config.maxSizeMb > 100) throw invalidAppRequest('Check the file upload settings.');
        }
        if (q.options !== undefined || q.correct !== undefined || q.points !== undefined) throw invalidAppRequest('Check the question details.');
        if (q.validation !== undefined && q.validation !== null) throw invalidAppRequest('Check the response validation.');
      } else if (q.type === 'time' || q.type === 'date') {
        if (q.options !== undefined || q.correct !== undefined || q.points !== undefined) throw invalidAppRequest('Check the question details.');
        if (q.validation !== undefined && q.validation !== null) throw invalidAppRequest('Check the response validation.');
      } else if (q.type === 'long_text') {
        if (q.correct !== undefined || q.points !== undefined) throw invalidAppRequest('Check the question details.');
      } else if (q.type === 'short_text' || q.type === 'number') {
        if (q.type === 'short_text') {
          if (q.correct !== undefined && (typeof q.correct !== 'string' || q.correct.length > 500)) throw invalidAppRequest('Check the question answer.');
        } else if (q.correct !== undefined && q.correct !== null && (typeof q.correct !== 'number' || !Number.isFinite(q.correct))) throw invalidAppRequest('Check the question answer.');
        if (q.points !== undefined && (typeof q.points !== 'number' || !Number.isFinite(q.points) || q.points < 0 || q.points > 100)) throw invalidAppRequest('Check the question points.');
      }
    }
  }
  if (app === 'canvas') {
    if (!Array.isArray(value.nodes) || value.nodes.length > 600) throw invalidAppRequest('This board has too many objects.');
    if (value.edges !== undefined && !Array.isArray(value.edges)) throw invalidAppRequest();
    if (Array.isArray(value.edges) && value.edges.length > 1200) throw invalidAppRequest('This board has too many connectors.');
    const boardColor = (input: unknown) => typeof input === 'string' && /^#[0-9a-f]{6}$/i.test(input);
    if (value.background !== undefined && !boardColor(value.background)) throw invalidAppRequest('Check the board background.');
    const boardNodeIds = new Set<string>();
    for (const node of value.nodes) {
      if (!node || typeof node !== 'object' || !['sticky', 'shape', 'text', 'image', 'group', 'drawing'].includes(node.type)) throw invalidAppRequest('Unsupported board object.');
      if (typeof node.id !== 'string' || !node.id || node.id.length > 100 || boardNodeIds.has(node.id)) throw invalidAppRequest('Check the board object.');
      boardNodeIds.add(node.id);
      for (const key of ['x', 'y', 'w', 'h']) if (!Number.isFinite(Number(node[key]))) throw invalidAppRequest('Check the board object position.');
      if (node.text !== undefined && (typeof node.text !== 'string' || node.text.length > 6000)) throw invalidAppRequest('This board text is too long.');
      if (node.color !== undefined && !boardColor(node.color)) throw invalidAppRequest('Check the board object color.');
      if (node.shape !== undefined && !['rect', 'circle'].includes(String(node.shape))) throw invalidAppRequest('Unsupported board shape.');
      if (node.type === 'drawing') {
        if (!boardColor(node.color)) throw invalidAppRequest('Check the drawing color.');
        if (!Array.isArray(node.points) || node.points.length < 2 || node.points.length > 1000) throw invalidAppRequest('Check the drawing points.');
        for (const point of node.points) {
          if (!Array.isArray(point) || point.length !== 2 || !point.every((value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1)) throw invalidAppRequest('Check the drawing points.');
        }
        if (node.strokeWidth !== undefined && (typeof node.strokeWidth !== 'number' || !Number.isFinite(node.strokeWidth) || node.strokeWidth < 1 || node.strokeWidth > 64)) throw invalidAppRequest('Check the drawing stroke width.');
      }
      if (node.itemId !== undefined && node.itemId !== null && (typeof node.itemId !== 'string' || !/^[a-f0-9-]{36}$/i.test(node.itemId))) throw invalidAppRequest('Check the board image.');
      if (node.groupId !== undefined && node.groupId !== null && (typeof node.groupId !== 'string' || node.groupId.length > 100)) throw invalidAppRequest('Check the board group.');
      if (node.votes !== undefined) {
        if (!Array.isArray(node.votes) || node.votes.length > 200 || node.votes.some((vote: any) => typeof vote !== 'string' || !vote || vote.length > 128)) throw invalidAppRequest('Check the board votes.');
      }
      if (node.src) safeHttpUrl(node.src);
      if (node.fontSize !== undefined && ![12, 14, 16, 20, 24, 32].includes(Number(node.fontSize))) throw invalidAppRequest('Check the board text size.');
      for (const flag of ['bold', 'italic']) if (node[flag] !== undefined && typeof node[flag] !== 'boolean') throw invalidAppRequest('Check the board text style.');
      if (node.align !== undefined && !['left', 'center', 'right'].includes(String(node.align))) throw invalidAppRequest('Check the board text alignment.');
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
  if ((app as string) === 'tasks') {
    if (value.color !== undefined && (typeof value.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(value.color))) throw invalidAppRequest('Check the list color.');
    if (value.position !== undefined && (typeof value.position !== 'number' || !Number.isSafeInteger(value.position) || value.position < -100000 || value.position > 100000)) throw invalidAppRequest('Check the list position.');
  }
  if (app === 'projects') {
    if (value.status !== undefined && !['active', 'paused', 'done'].includes(String(value.status))) throw invalidAppRequest('Choose a valid project status.');
    if (value.summary !== undefined && (typeof value.summary !== 'string' || value.summary.length > 2000)) throw invalidAppRequest('This summary is too long.');
    if (value.notes !== undefined && (typeof value.notes !== 'string' || value.notes.length > 12000)) throw invalidAppRequest('These notes are too long.');
    if (value.milestones !== undefined && (!Array.isArray(value.milestones) || value.milestones.length > 100)) throw invalidAppRequest('This project has too many milestones.');
    const projectMilestoneIds = new Set<string>();
    for (const milestone of value.milestones || []) {
      if (!milestone || typeof milestone !== 'object' || typeof milestone.title !== 'string' || milestone.title.length > 200 || typeof milestone.done !== 'boolean') throw invalidAppRequest('Check the milestone.');
      if (milestone.id !== undefined) {
        if (typeof milestone.id !== 'string' || !milestone.id || milestone.id.length > 100 || projectMilestoneIds.has(milestone.id)) throw invalidAppRequest('Check the milestone.');
        projectMilestoneIds.add(milestone.id);
      }
      if (milestone.due !== undefined && milestone.due !== '' && !validDateOnly(milestone.due)) throw invalidAppRequest('Check the milestone due date.');
    }
    if (value.links !== undefined && (!Array.isArray(value.links) || value.links.length > 50)) throw invalidAppRequest('This project has too many links.');
    const projectLinkIds = new Set<string>();
    for (const link of value.links || []) {
      if (!link || typeof link !== 'object' || typeof link.label !== 'string' || !link.label.trim() || link.label.length > 120) throw invalidAppRequest('Check the project link.');
      safeHttpUrl(link.url, false);
      if (link.id !== undefined) {
        if (typeof link.id !== 'string' || !link.id || link.id.length > 100 || projectLinkIds.has(link.id)) throw invalidAppRequest('Check the project link.');
        projectLinkIds.add(link.id);
      }
    }
    if (value.artifacts !== undefined && (!Array.isArray(value.artifacts) || value.artifacts.length > 100)) throw invalidAppRequest('This project has too many artifacts.');
    const projectArtifactKinds = ['file', ...nativeKinds];
    const projectArtifactIds = new Set<string>();
    for (const artifact of value.artifacts || []) {
      if (!artifact || typeof artifact !== 'object' || typeof artifact.id !== 'string' || !artifact.id || artifact.id.length > 100 || projectArtifactIds.has(artifact.id) || typeof artifact.name !== 'string' || !artifact.name || artifact.name.length > 200 || !projectArtifactKinds.includes(String(artifact.kind))) throw invalidAppRequest('Check the project artifact.');
      projectArtifactIds.add(artifact.id);
      if (artifact.mimeType !== undefined && artifact.mimeType !== null && (typeof artifact.mimeType !== 'string' || artifact.mimeType.length > 120)) throw invalidAppRequest('Check the project artifact.');
    }
    if (value.updates !== undefined && (!Array.isArray(value.updates) || value.updates.length > 200)) throw invalidAppRequest('This project has too many updates.');
    const projectUpdateIds = new Set<string>();
    for (const update of value.updates || []) {
      if (!update || typeof update !== 'object' || typeof update.text !== 'string' || !update.text.trim() || update.text.length > 2000) throw invalidAppRequest('Check the project update.');
      if (!['on-track', 'at-risk', 'off-track'].includes(String(update.health))) throw invalidAppRequest('Check the project update health.');
      if (!update.createdAt || typeof update.createdAt !== 'string' || Number.isNaN(Date.parse(update.createdAt))) throw invalidAppRequest('Check the project update date.');
      if (update.id !== undefined) {
        if (typeof update.id !== 'string' || !update.id || update.id.length > 100 || projectUpdateIds.has(update.id)) throw invalidAppRequest('Check the project update.');
        projectUpdateIds.add(update.id);
      }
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
    for (const key of ['bold', 'italic', 'underline', 'strike', 'smallCaps', 'superscript', 'subscript']) {
      if (run[key] !== undefined && typeof run[key] !== 'boolean') throw invalidAppRequest('Check the text formatting.');
    }
    for (const key of ['color', 'backgroundColor']) {
      if (run[key] !== undefined && run[key] !== '' && (typeof run[key] !== 'string' || !/^#[0-9a-f]{3}(?:[0-9a-f]{3})?$/i.test(run[key]))) throw invalidAppRequest('Check the text color.');
    }
    if (run.fontFamily !== undefined && run.fontFamily !== '' && (typeof run.fontFamily !== 'string' || !/^[a-zA-Z0-9 ,"'\-\s]{1,80}$/.test(run.fontFamily))) throw invalidAppRequest('Check the font family.');
    if (run.fontSize !== undefined && (typeof run.fontSize !== 'number' || !Number.isFinite(run.fontSize) || run.fontSize < 6 || run.fontSize > 144)) throw invalidAppRequest('Check the font size.');
    if (run.fieldKey !== undefined && (typeof run.fieldKey !== 'string' || !/^(?:v:[\w-]{1,80}|c:[\w-]{1,80}:[^:\r\n]{0,24})$/.test(run.fieldKey))) throw invalidAppRequest('Check the text field.');
    if (run.footnoteId !== undefined && (typeof run.footnoteId !== 'string' || run.footnoteId.length > 100)) throw invalidAppRequest('Check the footnote.');
    if (run.footnoteText !== undefined && (typeof run.footnoteText !== 'string' || run.footnoteText.length > 2000)) throw invalidAppRequest('Check the footnote.');
    if (run.direction !== undefined && !['ltr', 'rtl'].includes(String(run.direction))) throw invalidAppRequest('Check the text direction.');
  }
}
export function sanitizeNativeContentForActor(app: NativeApp, content: Record<string, any>, canManage: boolean) {
  if (app === 'forms' && !canManage) {
    const { linkedSheetId: _linkedSheetId, ...restContent } = content;
    return {
      ...restContent,
      questions: (content.questions || []).map((question: Record<string, any>) => {
        const { correct: _correct, points: _points, feedback: _feedback, ...rest } = question;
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
  if (app === 'forms') return {
    title: name, description: '', questions: [], published: false, acceptingResponses: true,
    allowMultiple: false, collectEmail: true, collectEmailMode: 'verified', sendResponseCopy: 'off',
    allowResponseEditing: false, showProgressBar: false, shuffleQuestions: false,
    showSubmitAnother: true, showResultsSummary: false, disableAutosave: false,
    closeDate: '', responseLimit: 0, closedMessage: '', linkedSheetId: '',
    releaseFeedback: false, quiz: false, showMissedQuestions: true, showCorrectAnswers: true,
    showPointValues: true, defaultPoints: 1,
    theme: { accent: '#0071e3', style: 'card', fontHeader: 'Roboto', fontQuestion: 'Roboto',
      fontBody: 'Roboto', headerSize: 24, questionSize: 12, bodySize: 11, background: '#ffffff',
      headerImageId: null, backgroundImageId: null },
    welcomeTitle: '', welcomeDescription: '', buttonLabel: '',
    confirmationTitle: '', confirmationMessage: '',
  };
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

const FORM_DISPLAY_TYPES = new Set(['title_description', 'image', 'video', 'section']);
const FORM_GRADED_TYPES = new Set(['short_text', 'number', 'multiple_choice', 'dropdown', 'checkboxes']);
const formEmailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
function formEmailValid(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 254 && formEmailPattern.test(value);
}
function formAnswerEmpty(question: Record<string, any>, value: unknown): boolean {
  if (question.type === 'multiple_choice_grid' || question.type === 'checkbox_grid') {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return true;
    const rows = Array.isArray(question.rows) ? question.rows : [];
    if (!rows.length) return !Object.keys(value as object).length;
    return rows.every(row => {
      const entry = (value as Record<string, any>)[row];
      if (question.type === 'multiple_choice_grid') return typeof entry !== 'string' || !entry.trim();
      return !Array.isArray(entry) || entry.length === 0;
    });
  }
  if (value === undefined || value === null) return true;
  if (typeof value === 'string') return value.trim() === '';
  if (Array.isArray(value)) return value.length === 0;
  if (typeof value === 'object') return Object.keys(value as object).length === 0
    || Object.values(value as Record<string, unknown>).every(item => item === undefined || item === null || item === '' || (Array.isArray(item) && !item.length));
  return false;
}
function formFileTypeAllowed(allowedTypes: unknown, name: string, mimeType: string): boolean {
  if (!Array.isArray(allowedTypes) || !allowedTypes.length || allowedTypes.includes('any')) return true;
  const type = String(mimeType || '').toLowerCase();
  const fileName = String(name || '').toLowerCase();
  return allowedTypes.some(kind => {
    if (kind === 'image') return type.startsWith('image/');
    if (kind === 'video') return type.startsWith('video/');
    if (kind === 'audio') return type.startsWith('audio/');
    if (kind === 'pdf') return type === 'application/pdf' || fileName.endsWith('.pdf');
    if (kind === 'spreadsheet') return /spreadsheet|excel|csv/.test(type) || /\.(xlsx?|csv|ods)$/.test(fileName);
    if (kind === 'presentation') return /presentation|powerpoint/.test(type) || /\.(pptx?|odp)$/.test(fileName);
    if (kind === 'document') return /word|document|text\//.test(type) || /\.(docx?|odt|rtf|txt)$/.test(fileName);
    return false;
  });
}
function compareValidationNumber(actual: number, operator: string, expected: number, expected2: number) {
  if (operator === 'greater_than') return actual > expected;
  if (operator === 'greater_than_or_equal') return actual >= expected;
  if (operator === 'less_than') return actual < expected;
  if (operator === 'less_than_or_equal') return actual <= expected;
  if (operator === 'equal_to') return actual === expected;
  if (operator === 'not_equal_to') return actual !== expected;
  if (operator === 'between') return actual >= Math.min(expected, expected2) && actual <= Math.max(expected, expected2);
  if (operator === 'not_between') return actual < Math.min(expected, expected2) || actual > Math.max(expected, expected2);
  return true;
}
function applyFormAnswerValidation(question: Record<string, any>, value: unknown): void {
  const validation = question.validation;
  if (!validation || typeof validation !== 'object') return;
  const custom = typeof validation.message === 'string' && validation.message.trim() ? validation.message : '';
  const text = typeof value === 'string' ? value.trim() : String(value ?? '').trim();
  if (validation.type === 'number') {
    const actual = typeof value === 'number' ? value : Number(text);
    if (text === '' || !Number.isFinite(actual)) throw invalidAppRequest(custom || 'Enter a valid number.');
    const expected = Number(validation.value);
    const expected2 = validation.value2 === undefined ? expected : Number(validation.value2);
    if (!compareValidationNumber(actual, String(validation.operator), expected, expected2)) throw invalidAppRequest(custom || 'Check the number range.');
  } else if (validation.type === 'length') {
    const actual = text.length;
    const expected = Number(validation.value);
    const expected2 = validation.value2 === undefined ? expected : Number(validation.value2);
    if (!compareValidationNumber(actual, String(validation.operator), expected, expected2)) throw invalidAppRequest(custom || 'Check the answer length.');
  } else if (validation.type === 'text') {
    const expected = String(validation.value ?? '');
    const ok = validation.operator === 'contains' ? text.includes(expected)
      : validation.operator === 'does_not_contain' ? !text.includes(expected)
        : validation.operator === 'starts_with' ? text.startsWith(expected)
          : validation.operator === 'ends_with' ? text.endsWith(expected) : true;
    if (!ok) throw invalidAppRequest(custom || 'Check the answer text.');
  } else if (validation.type === 'regex') {
    let matched = false;
    try { matched = new RegExp(String(validation.pattern || '')).test(text); } catch { matched = false; }
    if (!matched) throw invalidAppRequest(custom || 'Check the answer format.');
  }
}

/** Native schema snapshot for form responses. */
export function validateFormAnswers(content: Record<string, any>, rawAnswers: unknown) {
  if (!rawAnswers || typeof rawAnswers !== 'object' || Array.isArray(rawAnswers)) throw invalidAppRequest('Check the answers and try again.');
  const raw = rawAnswers as Record<string, any>;
  if (Object.keys(raw).length > 200) throw invalidAppRequest();
  const emailMode = ['none', 'verified', 'input'].includes(content.collectEmailMode)
    ? content.collectEmailMode : (content.collectEmail === false ? 'none' : 'verified');
  const copyMode = ['off', 'when_requested', 'always'].includes(content.sendResponseCopy) ? content.sendResponseCopy : 'off';
  if (raw.__respondentEmail !== undefined) {
    if (emailMode !== 'input' || !formEmailValid(raw.__respondentEmail)) throw invalidAppRequest('Enter a valid email address.');
  }
  if (raw.__sendCopy !== undefined && typeof raw.__sendCopy !== 'boolean') throw invalidAppRequest('Check the answers and try again.');
  if (raw.__copyEmail !== undefined) {
    if (copyMode !== 'when_requested' || emailMode !== 'none' || !formEmailValid(raw.__copyEmail)) throw invalidAppRequest('Enter a valid email address.');
  }
  const answers: Record<string, any> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!key.startsWith('__')) answers[key] = value;
  }
  const questions = visibleFormQuestions(content, answers);
  const answerable = questions.filter((q: any) => !FORM_DISPLAY_TYPES.has(String(q.type)));
  const visibleIds = new Set(answerable.map((q: any) => q.id));
  for (const key of Object.keys(answers)) {
    if (!visibleIds.has(key)) throw invalidAppRequest('This form changed. Reload and try again.');
  }
  for (const question of answerable) {
    const value = answers[question.id];
    const gridType = question.type === 'multiple_choice_grid' || question.type === 'checkbox_grid';
    const gridRows = Array.isArray(question.rows) ? question.rows : [];
    const gridObject = gridType && value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, any> : {};
    const gridMissing = gridType ? gridRows.filter(row => question.type === 'multiple_choice_grid'
      ? (typeof gridObject[row] !== 'string' || !gridObject[row].trim())
      : (!Array.isArray(gridObject[row]) || gridObject[row].length === 0)) : [];
    const requiredEmpty = gridType
      ? (!value || typeof value !== 'object' || Array.isArray(value) || !Object.keys(gridObject).length || gridMissing.length > 0)
      : formAnswerEmpty(question, value);
    if (question.required && requiredEmpty) {
      throw invalidAppRequest(`Answer required: ${String(question.title || 'Question').slice(0, 80)}`);
    }
    if (gridType) {
      if (value !== undefined && value !== null && (typeof value !== 'object' || Array.isArray(value))) throw invalidAppRequest(question.type === 'checkbox_grid' ? 'Choose valid options.' : 'Choose one of the options.');
      const rows = gridRows;
      const columns = Array.isArray(question.columns) ? question.columns : [];
      const grid = gridObject;
      for (const row of Object.keys(grid)) {
        if (!rows.includes(row)) throw invalidAppRequest(question.type === 'checkbox_grid' ? 'Choose valid options.' : 'Choose one of the options.');
      }
      const missingRows = gridMissing;
      if (question.requireOnePerRow === true && missingRows.length > 0 && !formAnswerEmpty(question, value)) throw invalidAppRequest('Choose one option in each row.');
      if (question.type === 'multiple_choice_grid') {
        for (const selected of Object.values(grid)) {
          if (selected === undefined || selected === null || selected === '') continue;
          if (typeof selected !== 'string' || !columns.includes(selected)) throw invalidAppRequest('Choose one of the options.');
        }
      } else {
        const seenColumns = new Map<string, string>();
        for (const [row, selected] of Object.entries(grid)) {
          if (!Array.isArray(selected)) throw invalidAppRequest('Choose valid options.');
          const rowSeen = new Set<string>();
          for (const item of selected) {
            if (typeof item !== 'string' || !columns.includes(item)) throw invalidAppRequest('Choose valid options.');
            if (rowSeen.has(item)) throw invalidAppRequest('Choose valid options.');
            rowSeen.add(item);
            if (question.limitOnePerColumn === true) {
              if (seenColumns.has(item) && seenColumns.get(item) !== row) throw invalidAppRequest('Limit to one response per column.');
              seenColumns.set(item, row);
            }
          }
        }
      }
      continue;
    }
    if (value === undefined || value === null || (typeof value === 'string' && value.trim() === '')) continue;
    if (question.type === 'number') {
      if (typeof value !== 'number' || !Number.isFinite(value)) throw invalidAppRequest('Enter a valid number.');
      applyFormAnswerValidation(question, value);
    } else if (question.type === 'rating') {
      const min = question.scaleMin === 0 ? 0 : 1; const max = Number.isInteger(question.scaleMax) ? question.scaleMax : 5;
      if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) throw invalidAppRequest('Choose a rating on the scale.');
    } else if (question.type === 'star_rating') {
      const max = Number.isInteger(question.scaleMax) ? question.scaleMax : 5;
      if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > max) throw invalidAppRequest('Choose a rating.');
    } else if (question.type === 'multiple_choice' || question.type === 'dropdown' || question.type === 'picture_choice') {
      if (typeof value !== 'string' || !value.trim() || value.length > 500) throw invalidAppRequest('Choose one of the options.');
      if (!(question.options || []).includes(value) && !(question.allowOther === true && value.trim().length <= 500)) throw invalidAppRequest('Choose one of the options.');
    } else if (question.type === 'checkboxes') {
      if (!Array.isArray(value) || value.length > 100) throw invalidAppRequest('Choose valid options.');
      for (const item of value) {
        if (typeof item !== 'string' || !item.trim() || item.length > 500) throw invalidAppRequest('Choose valid options.');
        if (!(question.options || []).includes(item) && question.allowOther !== true) throw invalidAppRequest('Choose valid options.');
      }
    } else if (question.type === 'time') {
      if (typeof value !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) throw invalidAppRequest('Enter a valid time.');
    } else if (question.type === 'file_upload') {
      if (!Array.isArray(value)) throw invalidAppRequest('Upload valid files.');
      const config = question.fileUpload && typeof question.fileUpload === 'object' ? question.fileUpload : {};
      const maxFiles = [1, 3, 5, 10].includes(config.maxFiles) ? config.maxFiles : 1;
      const maxSizeMb = Number.isInteger(config.maxSizeMb) && config.maxSizeMb >= 1 && config.maxSizeMb <= 100 ? config.maxSizeMb : 10;
      if (value.length > maxFiles) throw invalidAppRequest('Too many files.');
      for (const file of value) {
        if (!file || typeof file !== 'object' || Array.isArray(file)
          || typeof file.itemId !== 'string' || !/^[a-f0-9-]{36}$/i.test(file.itemId)
          || typeof file.name !== 'string' || !file.name || file.name.length > 255
          || !Number.isInteger(file.size) || file.size < 0
          || typeof file.mimeType !== 'string' || file.mimeType.length > 120) throw invalidAppRequest('Upload valid files.');
        if (file.size > maxSizeMb * 1024 * 1024) throw invalidAppRequest(`File is larger than ${maxSizeMb} MB.`);
        if (!formFileTypeAllowed(config.allowedTypes, file.name, file.mimeType)) throw invalidAppRequest('This file type is not allowed.');
      }
    } else if (question.type === 'date') {
      if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw invalidAppRequest('Choose a valid date.');
    } else {
      if (typeof value !== 'string' || value.length > (question.type === 'long_text' ? 8000 : 500)) throw invalidAppRequest('Check the answer length.');
      applyFormAnswerValidation(question, value);
    }
  }
  return answers;
}
export function scoreForm(content: Record<string, any>, answers: Record<string, any>) {
  const questions = visibleFormQuestions(content, answers);
  let score = 0, max = 0, graded = false;
  const feedback: Record<string, { correct: boolean; feedback: string }> = {};
  for (const question of questions) {
    if (FORM_DISPLAY_TYPES.has(String(question.type)) || !FORM_GRADED_TYPES.has(String(question.type))) continue;
    const correct = question.correct;
    if (correct === undefined || correct === null || correct === ''
      || (Array.isArray(correct) && correct.length === 0)) continue;
    graded = true;
    const points = Number.isFinite(Number(question.points)) ? Math.max(0, Number(question.points)) : 1;
    max += points;
    const given = answers[question.id];
    let earned = false;
    if (Array.isArray(correct)) {
      earned = Array.isArray(given) && [...given].sort().join('\u0001') === [...correct].sort().join('\u0001');
    } else if (typeof correct === 'number') {
      earned = given === correct;
    } else {
      earned = String(given ?? '').trim().toLowerCase() === String(correct).trim().toLowerCase();
    }
    if (earned) score += points;
    const message = earned ? question.feedback?.correct : question.feedback?.incorrect;
    if (typeof message === 'string' && message.trim()) feedback[question.id] = { correct: earned, feedback: message.trim() };
  }
  return { graded, score: graded ? score : null, maxScore: graded ? max : null, feedback };
}
export function escapeCsv(value: unknown): string {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",\r\n]/.test(text) || /^[=+\-@]/.test(text) ? `"${(/^[=+\-@]/.test(text) ? "'" : '') + text.replace(/"/g, '""')}"` : text;
}
/** Keep the native document's display title coherent when the item is renamed without touching app-specific fields. */
export function renameNativeContent(content: unknown, name: string, app?: string): Record<string, any> {
  const base = content && typeof content === 'object' && !Array.isArray(content) ? content as Record<string, any> : {};
  const renamed: Record<string, any> = { ...base, title: name };
  // Only a successful rename makes the metadata authoritative again. Ordinary
  // saves and restored snapshots cannot rename a workspace item.
  if (app === 'documents') delete renamed.titleOverride;
  return renamed;
}
export function mapNativeRow(row: any, app: string, extras: { starred?: boolean; capability?: string; shared?: boolean } = {}) {
  const trashRetentionDays = app === 'notes' ? 7 : null;
  const trashedMs = row.trashed_at ? new Date(row.trashed_at).getTime() : Number.NaN;
  const purgeMs = trashRetentionDays && Number.isFinite(trashedMs) ? trashedMs + trashRetentionDays * 86400000 : null;
  return {
    id: row.id, kind: row.kind, app, name: row.name, revision: row.current_revision,
    updatedAt: iso(row.updated_at), createdAt: iso(row.created_at), createdBy: row.created_by, updatedBy: row.updated_by,
    ownerUid: row.owner_uid, workspaceId: row.workspace_id, parentId: row.parent_id,
    trashedAt: iso(row.trashed_at), trashedBy: row.trashed_by || null,
    trashPurgeAt: purgeMs === null ? null : iso(new Date(purgeMs)),
    trashDaysRemaining: purgeMs === null ? null : Math.max(0, Math.ceil((purgeMs - Date.now()) / 86400000)),
    trashRetentionDays,
    originKind: row.origin_kind || null, originId: row.origin_id || null,
    starred: Boolean(extras.starred), capability: extras.capability || 'viewer', shared: Boolean(extras.shared),
    route: nativeRoutes[row.kind] || null,
  };
}

/** True only when the structured native content explicitly embeds the file item as visual/media content. */
export function nativeContentReferencesItem(app: string, content: unknown, itemId: string): boolean {
  const target = typeof itemId === 'string' ? itemId.toLowerCase() : '';
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[0-9a-f]{4}-[89ab][0-9a-f]{3}-[a-f0-9]{12}$/i.test(target)
    || !content || typeof content !== 'object' || Array.isArray(content)) return false;
  const plain = (value: unknown): value is Record<string, any> => Boolean(value && typeof value === 'object' && !Array.isArray(value));
  const matches = (value: unknown) => typeof value === 'string' && value.toLowerCase() === target;
  if (app === 'documents') {
    const root = content as Record<string, any>;
    if (plain(root.coverImage) && matches(root.coverImage.itemId)) return true;
    let visited = 0;
    const blocksMatch = (blocks: unknown, depth: number): boolean => {
      if (!Array.isArray(blocks) || depth > 8) return false;
      for (const block of blocks) {
        if (++visited > 5000) return false;
        if (!plain(block)) continue;
        if (block.type === 'image' && matches(block.itemId)) return true;
        if (block.type === 'chips' && Array.isArray(block.chips)
          && block.chips.some((chip: unknown) => plain(chip) && chip.kind === 'file' && matches(chip.itemId))) return true;
        if (Array.isArray(block.blocks) && blocksMatch(block.blocks, depth + 1)) return true;
      }
      return false;
    };
    if (blocksMatch(root.blocks, 0)) return true;
    if (Array.isArray(root.tabs) && root.tabs.some((tab: unknown) => plain(tab) && blocksMatch(tab.blocks, 0))) return true;
    if (Array.isArray(root.reusableBlocks) && root.reusableBlocks.some((saved: unknown) => plain(saved) && blocksMatch(saved.blocks, 0))) return true;
    return false;
  }
  if (app === 'slides') {
    const root = content as Record<string, any>;
    if (!Array.isArray(root.slides)) return false;
    for (const slide of root.slides.slice(0, 150)) {
      if (!plain(slide) || !Array.isArray(slide.elements)) continue;
      for (const element of slide.elements.slice(0, 150)) {
        if (!plain(element) || !matches(element.itemId)) continue;
        if (element.type === 'image' || element.mediaKind === 'video' || element.mediaKind === 'audio') return true;
      }
    }
    return false;
  }
  if (app === 'notes') {
    const root = content as Record<string, any>;
    if (plain(root.attachment) && matches(root.attachment.itemId)) return true;
    if (Array.isArray(root.attachments) && root.attachments.some((file: unknown) => plain(file) && matches(file.itemId))) return true;
    if (Array.isArray(root.blocks)) {
      let count = 0;
      const blocksMatch = (blocks: unknown[], depth: number): boolean => {
        if (depth > 8) return false;
        for (const block of blocks) {
          if (++count > 3000) return false;
          if (!plain(block)) continue;
          if ((block.type === 'image' || block.type === 'file') && matches(block.itemId)) return true;
          if (Array.isArray(block.blocks) && blocksMatch(block.blocks, depth + 1)) return true;
        }
        return false;
      };
      if (blocksMatch(root.blocks, 0)) return true;
    }
    return false;
  }
  if (app === 'forms') {
    const root = content as Record<string, any>;
    if (plain(root.theme) && (matches(root.theme.headerImageId) || matches(root.theme.backgroundImageId))) return true;
    if (!Array.isArray(root.questions)) return false;
    for (const question of root.questions.slice(0, 150)) {
      if (!plain(question)) continue;
      if (matches(question.imageItemId)) return true;
      if (Array.isArray(question.optionImages) && question.optionImages.slice(0, 150).some(matches)) return true;
    }
    return false;
  }
  if (app === 'canvas') {
    const root = content as Record<string, any>;
    if (!Array.isArray(root.nodes)) return false;
    return root.nodes.slice(0, 700).some((node: unknown) => plain(node) && node.type === 'image' && matches(node.itemId));
  }
  if (app === 'projects') {
    const root = content as Record<string, any>;
    if (!Array.isArray(root.artifacts)) return false;
    return root.artifacts.slice(0, 150).some((artifact: unknown) => plain(artifact) && matches(artifact.id));
  }
  return false;
}

