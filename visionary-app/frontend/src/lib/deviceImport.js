import { newBlock, normalizeDocumentContent, parseImportedDocument } from './documentFormat.js';
import { cellKey, parseCsv } from './sheetFormat.js';

export const deviceTypes = { documents: '.txt,.md,.markdown', sheets: '.csv' };
export const sourceLimit = 20 * 1024;
// The production HTTP parser checks the whole JSON command before the app validators.
const commandLimit = 24 * 1024;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[0-9a-f]{4}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const unsafeName = /[\p{Cc}\u202a-\u202e\u2066-\u2069]/u;

export class DeviceImportError extends Error {}

function documentCopy(text, markdown) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  if (!markdown && lines.length > 2500) throw new DeviceImportError('documentLimit');
  if (markdown) {
    // The Markdown reader consumes fences and table separators. Never let it
    // consume an unfinished fence or a row of actual text as a separator.
    let inCode = false;
    for (const [index, line] of lines.entries()) {
      if (/^\x60{3}/.test(line.trim())) {
        if (inCode && line.trim().length !== 3) throw new DeviceImportError('markdown');
        inCode = !inCode;
      } else if (!inCode && index && /^\s*\|.*\|\s*$/.test(lines[index - 1]) && /^\s*\|?\s*:?-{3,}/.test(line)) {
        const cells = line.trim().replace(/^\||\|$/g, '').split('|');
        if (cells.some(cell => !/^:?-{3,}:?$/.test(cell.trim()))) throw new DeviceImportError('markdown');
      }
    }
    if (inCode) throw new DeviceImportError('markdown');
  }
  const content = markdown
    ? parseImportedDocument('document.md', lines.join('\n'))
    : normalizeDocumentContent({ blocks: lines.map(line => newBlock('paragraph', line)) });
  if (content.blocks.length > 2500) throw new DeviceImportError('documentLimit');
  for (const block of content.blocks) {
    if (block.runs?.some(run => run.text.length > 8000) || block.items?.length > 200 ||
        block.code?.length > 20000 || block.language?.length > 24 || block.rows?.length > 100 ||
        block.rows?.some(row => row.length > 20 || row.some(cell => cell.length > 500))) {
      throw new DeviceImportError('documentLimit');
    }
    if (block.rows?.some(row => row.length !== block.rows[0].length)) throw new DeviceImportError('markdown');
  }
  return { ...content, title: '' };
}

export function csvCopy(text) {
  let rows;
  try { rows = parseCsv(text, { strict: true }); }
  catch (error) { throw new DeviceImportError(error instanceof RangeError ? 'csvLimit' : 'csv'); }
  const cells = {};
  rows.forEach((row, r) => row.forEach((value, c) => {
    if (value === '') return;
    // Never pass file data to the interactive formula parser. Only convert
    // numbers when the exact original text survives a round trip.
    const number = Number(value);
    const numeric = /^-?\d+(\.\d+)?$/.test(value) && Math.abs(number) <= Number.MAX_SAFE_INTEGER && String(number) === value;
    cells[cellKey(r, c)] = { v: numeric ? number : value };
  }));
  if (!rows.some(row => row.some(cell => cell.trim()))) throw new DeviceImportError('empty');
  return { cells, rows: rows.length, columns: rows[0].length };
}

export function workbookCopy(text) {
  const { cells, rows, columns } = csvCopy(text);
  return {
    title: '', activeSheetId: 'sheet-1',
    sheets: [{
      id: 'sheet-1', name: 'Sheet 1', cells, frozenRows: rows > 1 ? 1 : 0, frozenCols: 0, charts: [],
      rowCount: Math.min(200, Math.max(60, rows + 10)), colCount: Math.min(26, Math.max(12, columns + 2)),
    }],
  };
}

function fitsCommand(fields) {
  const command = { version: 1, commandId: '0'.repeat(36), ...fields };
  return new TextEncoder().encode(JSON.stringify(command)).length <= commandLimit;
}

export function sheetReplacement(workbook, sheetId, csv, expectedRevision) {
  const sheet = workbook.sheets.find(row => row.id === sheetId);
  if (!sheet) throw new DeviceImportError('changed');
  const replacement = {
    ...sheet, cells: csv.cells,
    rowCount: Math.max(sheet.rowCount || 60, Math.min(200, csv.rows + 10)),
    colCount: Math.max(sheet.colCount || 12, Math.min(26, csv.columns + 2)),
  };
  const sheets = workbook.sheets.map(row => row === sheet ? replacement : row);
  if (!fitsCommand({ content: { ...workbook, sheets }, expectedRevision })) throw new DeviceImportError('convertedLimit');
  return replacement;
}

export function importIssue(title, content) {
  if (!title.trim() || title.length > 180 || unsafeName.test(title)) return 'titleError';
  return fitsCommand({ name: title.trim(), content: { ...content, title: title.trim() } }) ? '' : 'convertedLimit';
}

function fileExtension(app, file) {
  const extension = /\.[a-z]+$/i.exec(file.name)?.[0].toLowerCase();
  if (!deviceTypes[app]?.split(',').includes(extension) || unsafeName.test(file.name) || /[\\/]/.test(file.name)) {
    throw new DeviceImportError(app === 'documents' ? 'documentType' : 'sheetType');
  }
  return extension;
}

export async function readImportText(file) {
  if (!Number.isSafeInteger(file.size) || file.size > sourceLimit) throw new DeviceImportError('sourceLimit');
  if (!file.size) throw new DeviceImportError('empty');
  const bytes = await file.arrayBuffer();
  if (bytes.byteLength !== file.size) throw new DeviceImportError('unreadable');
  let text;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch { throw new DeviceImportError('encoding'); }
  if (/\p{Cc}/u.test(text.replace(/[\r\n\t]/g, ''))) throw new DeviceImportError('encoding');
  if (!text.trim()) throw new DeviceImportError('empty');
  return text;
}

export async function readDeviceCsv(file) {
  fileExtension('sheets', file);
  return csvCopy(await readImportText(file));
}

export async function readDeviceImport(app, file) {
  const extension = fileExtension(app, file);
  const text = await readImportText(file);
  const content = app === 'sheets' ? workbookCopy(text) : documentCopy(text, extension !== '.txt');
  if (importIssue('a', content)) throw new DeviceImportError('convertedLimit');
  return content;
}

// The database may reorder JSON object keys. Check the actual saved copy,
// including all cell values and text blocks, before opening its editor.
function sameContent(expected, actual) {
  if (expected === actual) return true;
  if (!expected || !actual || typeof expected !== 'object' || typeof actual !== 'object') return false;
  const keys = Object.keys(expected);
  return Array.isArray(expected) === Array.isArray(actual) && keys.length === Object.keys(actual).length &&
    keys.every(key => Object.hasOwn(actual, key) && sameContent(expected[key], actual[key]));
}

export function confirmedCopy(created, app, workspaceId, content) {
  const item = created?.item;
  return Boolean(workspaceId && uuid.test(item?.id) && created.app === app && item.app === app &&
    item.kind === (app === 'documents' ? 'document' : 'sheet') && item.workspaceId === workspaceId &&
    item.name === content.title && item.shared === false && created.capabilities?.edit === true &&
    created.revision === 1 && item.revision === 1 && sameContent(content, created.content));
}
