// Pure spreadsheet helpers for Visionary Sheets: coordinates, cell formats, TSV/CSV and formula help.
export function colName(index) {
  let n = index + 1, out = '';
  while (n > 0) { const r = (n - 1) % 26; out = String.fromCharCode(65 + r) + out; n = Math.floor((n - 1) / 26); }
  return out;
}
export function colIndex(letters) {
  return letters.toUpperCase().split('').reduce((sum, char) => sum * 26 + char.charCodeAt(0) - 64, 0) - 1;
}
export const cellKey = (row, col) => colName(col) + String(row + 1);
export function cellRef(key) {
  const match = /^\$?([A-Z]+)\$?([1-9][0-9]*)$/i.exec(String(key || '').trim());
  if (!match) return null;
  const col = colIndex(match[1]), row = Number(match[2]) - 1;
  if (col < 0 || col > 16383 || row < 0 || row > 99999) return null;
  return { col, row, key: cellKey(row, col) };
}
export function parseRaw(raw) {
  const text = String(raw ?? '');
  if (text === '') return null;
  if (text.startsWith("'")) return { v: text.slice(1, 1001) };
  if (text.startsWith('=')) return { f: text.slice(0, 500) };
  const trimmed = text.trim();
  if (/^-?\d+(\.\d+)?%$/.test(trimmed)) return { v: Number(trimmed.slice(0, -1)) / 100, numberFormat: 'percent' };
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) return { v: Number(trimmed) };
  return { v: text.slice(0, 1000) };
}
export function rawOf(cell) {
  if (cell?.f !== undefined) return cell.f;
  const value = cell?.v;
  // Keep literal values literal when the user edits or copies a cell.
  if (typeof value === 'string' && (/^['=]/.test(value) || /^-?\d+(\.\d+)?%?$/.test(value.trim()))) return "'" + value;
  return String(value ?? '');
}
export function parseRange(range) {
  const parts = String(range || '').toUpperCase().split(':');
  const start = cellRef(parts[0] || ''), end = cellRef(parts[1] || parts[0] || '');
  if (!start || !end) return null;
  return { c1: Math.min(start.col, end.col), c2: Math.max(start.col, end.col), r1: Math.min(start.row, end.row), r2: Math.max(start.row, end.row) };
}
export function selectionBox(anchorKey, focusKey) {
  const a = cellRef(anchorKey), b = cellRef(focusKey || anchorKey);
  if (!a || !b) return null;
  return { c1: Math.min(a.col, b.col), c2: Math.max(a.col, b.col), r1: Math.min(a.row, b.row), r2: Math.max(a.row, b.row) };
}
export function rangeLabel(anchorKey, focusKey) {
  if (!focusKey || focusKey === anchorKey) return anchorKey;
  return `${anchorKey}:${focusKey}`;
}
export function rangeCellKeys(anchorKey, focusKey, maxRows = 200, maxCols = 26) {
  const box = selectionBox(anchorKey, focusKey);
  if (!box) return [anchorKey];
  const keys = [];
  for (let r = Math.max(0, box.r1); r <= Math.min(box.r2, maxRows - 1); r++) {
    for (let c = Math.max(0, box.c1); c <= Math.min(box.c2, maxCols - 1); c++) keys.push(cellKey(r, c));
  }
  return keys;
}

export function formatCellValue(value, cell = {}, locale = 'en') {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string' && value.startsWith('#')) return value;
  if (typeof value !== 'number' || !Number.isFinite(value)) return String(value);
  const format = cell?.numberFormat || 'general';
  if (format === 'general') return String(Number(value.toFixed(10)));
  const digits = Number.isInteger(cell?.decimals) ? Math.max(0, Math.min(4, cell.decimals)) : format === 'percent' ? 0 : 2;
  try {
    if (format === 'currency') return new Intl.NumberFormat(locale || 'en', { style: 'currency', currency: 'USD', minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value);
    if (format === 'percent') return new Intl.NumberFormat(locale || 'en', { style: 'percent', minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value);
    return new Intl.NumberFormat(locale || 'en', { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value);
  } catch { return String(value); }
}

export const numberFormats = [
  { value: 'general', label: 'General' },
  { value: 'number', label: 'Number' },
  { value: 'currency', label: 'Currency' },
  { value: 'percent', label: 'Percent' },
];
export const sheetPalette = [
  { value: '', label: 'None' },
  { value: '#dbeafe', label: 'Blue' },
  { value: '#dcfce7', label: 'Green' },
  { value: '#ffedd5', label: 'Orange' },
  { value: '#ede9fe', label: 'Purple' },
  { value: '#fee2e2', label: 'Red' },
  { value: '#fef3c7', label: 'Yellow' },
  { value: '#e5e7eb', label: 'Gray' },
];

export const formulaGroups = [
  { label: 'Math and statistics', description: 'Totals, averages, counts, products, median, rounding, powers and roots.', functions: ['SUM', 'AVERAGE', 'MIN', 'MAX', 'COUNT', 'COUNTA', 'MEDIAN', 'PRODUCT', 'ROUND', 'ROUNDUP', 'ROUNDDOWN', 'ABS', 'SQRT', 'POWER'] },
  { label: 'Logic and conditional maths', description: 'Branching, error fallbacks and totals or counts that match a condition.', functions: ['IF', 'IFERROR', 'AND', 'OR', 'NOT', 'SUMIF', 'COUNTIF', 'AVERAGEIF', 'COUNTBLANK'] },
  { label: 'Lookup', description: 'Find values in a range or return a cell by row and column.', functions: ['VLOOKUP', 'INDEX', 'MATCH'] },
  { label: 'Text', description: 'Join, measure, clean, change case or extract parts of text.', functions: ['CONCAT', 'LEN', 'UPPER', 'LOWER', 'TRIM', 'LEFT', 'RIGHT', 'MID', 'VALUE'] },
  { label: 'Dates', description: 'Today, the current date and time, or a calendar date string.', functions: ['TODAY', 'NOW', 'DATE'] },
];
export const formulaFunctions = formulaGroups.flatMap(group => group.functions);

const ERROR_HELP = {
  '#DIV/0!': 'A number is being divided by zero. Check the divisor.',
  '#NAME?': 'That function name is not supported. Check the spelling or open Functions.',
  '#VALUE!': 'A value has the wrong type for this formula. Check numbers and text.',
  '#REF!': 'A cell or sheet reference could not be found. Check the referenced range.',
  '#CIRCULAR!': 'This formula refers back to itself. Remove the loop of cell references.',
  '#NUM!': 'The result is not a valid number. Check the values used by the formula.',
  '#N/A': 'The lookup value was not found in the range.',
};
export function formulaErrorHelp(value) {
  const code = typeof value === 'string' && value.startsWith('#') ? value.split(/[:\s]/)[0] : '';
  return ERROR_HELP[code] || '';
}
export function formulaSuggestions(text) {
  const raw = String(text || '');
  if (!raw.startsWith('=')) return [];
  const match = /([A-Za-z][A-Za-z0-9_.]*)$/.exec(raw);
  if (!match) return [];
  const prefix = match[1].toUpperCase();
  if (prefix.length < 1) return [];
  return formulaFunctions.filter(name => name.startsWith(prefix) && name !== prefix).slice(0, 6);
}
export function applyFunctionSuggestion(text, name) {
  return String(text || '').replace(/([A-Za-z][A-Za-z0-9_.]*)$/, name + '(');
}

export function parseCsv(text, { strict = false } = {}) {
  const rows = []; let row = [], field = '', quoted = false, closed = false;
  function endField() {
    if (strict && (row.length >= 26 || field.length > 1000)) throw new RangeError('CSV cell limit');
    row.push(field); field = ''; closed = false;
  }
  function endRow() {
    endField();
    if (strict && rows.length >= 200) throw new RangeError('CSV row limit');
    if (strict && rows.length && row.length !== rows[0].length) throw new SyntaxError('CSV column count');
    rows.push(row); row = [];
  }
  if (strict) text = text.replace(/\r\n?/g, '\n');
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') { quoted = false; closed = true; } else field += ch;
    } else if (ch === ',') endField();
    else if (ch === '\n') endRow();
    else if (strict && closed) throw new SyntaxError('Unexpected text after CSV quote');
    else if (ch === '"') {
      if (strict && field) throw new SyntaxError('Unexpected CSV quote');
      quoted = true;
    }
    else if (ch !== '\r') field += ch;
  }
  if (strict && quoted) throw new SyntaxError('Unclosed CSV quote');
  if (field || row.length || (strict && closed)) endRow();
  return strict ? rows : rows.slice(0, 200);
}
export function csvEscape(value) {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
}
export function parseClipboardTable(text) {
  const clean = String(text || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  if (!clean) return [];
  const source = clean.includes('\t') ? clean.split('\t') : null;
  if (source) return clean.replace(/\n$/, '').split('\n').map(line => line.split('\t'));
  return parseCsv(clean.replace(/\n$/, '')).map(row => row.map(cell => cell));
}
export function serializeClipboardTable(rows) {
  return rows.map(row => row.join('\t')).join('\n');
}
export function csvRowsFromSheet(sheet, values, limitRows = 200, limitCols = 26) {
  const rows = Math.min(sheet.rowCount || 60, limitRows), cols = Math.min(sheet.colCount || 12, limitCols);
  const lines = [];
  for (let r = 0; r < rows; r++) {
    const row = [];
    let has = false;
    for (let c = 0; c < cols; c++) {
      const key = cellKey(r, c);
      if (sheet.cells?.[key]) has = true;
      const value = values[key];
      const data = value ?? sheet.cells?.[key]?.v ?? '';
      // A literal string must not become an expression in another spreadsheet.
      const literal = typeof data === 'string' && /^\s*[=+@-]/.test(data);
      row.push(csvEscape(literal ? "'" + data : data));
    }
    if (has) lines.push(row.join(','));
  }
  return lines.join('\r\n') + (lines.length ? '\r\n' : '');
}
export function sortSheetRows(sheet, column, direction, locale = 'en', values = {}) {
  const cells = { ...(sheet.cells || {}) };
  const maxRow = Math.min(sheet.rowCount || 60, 200);
  const maxCol = Math.min(sheet.colCount || 12, 26);
  const start = sheet.frozenRows ? 1 : 0;
  const rows = [];
  for (let r = start; r < maxRow; r++) {
    const rowCells = Array.from({ length: maxCol }, (_, c) => ({ ...(cells[cellKey(r, c)] || {}) }));
    if (rowCells.some(cell => Object.keys(cell).length)) rows.push({ r, rowCells });
  }
  rows.sort((a, b) => {
    const cellA = a.rowCells[column], cellB = b.rowCells[column];
    const keyA = cellKey(a.r, column), keyB = cellKey(b.r, column);
    const va = values[keyA] ?? cellA?.v ?? cellA?.f ?? '', vb = values[keyB] ?? cellB?.v ?? cellB?.f ?? '';
    const na = Number(va), nb = Number(vb);
    let cmp;
    if (String(va).trim() !== '' && String(vb).trim() !== '' && Number.isFinite(na) && Number.isFinite(nb)) cmp = na - nb;
    else cmp = String(va).localeCompare(String(vb), locale, { numeric: true });
    return direction === 'desc' ? -cmp : cmp;
  });
  for (let r = start; r < maxRow; r++) for (let c = 0; c < maxCol; c++) delete cells[cellKey(r, c)];
  rows.forEach(({ rowCells }, index) => rowCells.forEach((cell, c) => { if (Object.keys(cell).length) cells[cellKey(start + index, c)] = cell; }));
  return cells;
}
