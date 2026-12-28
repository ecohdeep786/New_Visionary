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

// ---------------------------------------------------------------------------
// Number format engine: Google-style automatic/number/currency/percent plus
// scientific, date, time, date time, plain text and custom patterns. Pure and
// deterministic (dates are rendered in UTC so server and browser agree).

const SHEET_SERIAL_EPOCH = Date.UTC(1899, 11, 30);
const SHEET_MONTHS_FULL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const SHEET_MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const SHEET_DAYS_FULL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const SHEET_DAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export const SHEET_NUMBER_FORMAT_VALUES = ['general', 'number', 'currency', 'percent', 'scientific', 'date', 'time', 'datetime', 'text', 'custom'];
// Google-style "More formats" order. numberFormats stays the legacy four-entry
// list used by existing menus/tests; the extended list powers the full picker.
export const numberFormats = [
  { value: 'general', label: 'Automatic' },
  { value: 'number', label: 'Number' },
  { value: 'percent', label: 'Percent' },
  { value: 'currency', label: 'Currency' },
];
export const sheetNumberFormats = [
  { value: 'general', label: 'Automatic' },
  { value: 'number', label: 'Number' },
  { value: 'percent', label: 'Percent' },
  { value: 'scientific', label: 'Scientific' },
  { value: 'currency', label: 'Currency' },
  { value: 'date', label: 'Date' },
  { value: 'time', label: 'Time' },
  { value: 'datetime', label: 'Date time' },
  { value: 'text', label: 'Plain text' },
  { value: 'custom', label: 'Custom number format' },
];

export function parseSheetDateValue(value) {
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
    if (date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day) return date;
    return null;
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

const DATE_PATTERN_TOKENS = /yyyy|yy|mmmm|mmm|mm|m|dddd|ddd|dd|d|hh|h|ss|s|am\/pm|a\/p/g;
function isDatePattern(pattern) {
  const bare = String(pattern).replace(/"[^"]*"/g, '').replace(/\\./g, '');
  return /(?:y{2,}|d{1,4}|h{1,2}|s{1,2}|am\/pm|a\/p)/i.test(bare) && !/[0#]/.test(bare);
}
function formatDatePattern(date, pattern) {
  const hasAmPm = /am\/pm|a\/p/i.test(pattern.replace(/"[^"]*"/g, ''));
  const tokens = [];
  let literal = '', i = 0;
  const pushLiteral = () => { if (literal) { tokens.push({ type: 'lit', value: literal }); literal = ''; } };
  while (i < pattern.length) {
    const ch = pattern[i];
    if (ch === '"') {
      let j = i + 1;
      while (j < pattern.length && pattern[j] !== '"') j += 1;
      literal += pattern.slice(i + 1, j); i = Math.min(pattern.length, j + 1); continue;
    }
    if (ch === '\\' && i + 1 < pattern.length) { literal += pattern[i + 1]; i += 2; continue; }
    const rest = pattern.slice(i);
    const match = DATE_PATTERN_TOKENS.exec(rest);
    DATE_PATTERN_TOKENS.lastIndex = 0;
    if (match && match.index === 0) {
      pushLiteral();
      tokens.push({ type: 'tok', value: match[0].toLowerCase() });
      i += match[0].length; continue;
    }
    literal += ch; i += 1;
  }
  pushLiteral();
  const hour = date.getUTCHours(), minute = date.getUTCMinutes(), second = date.getUTCSeconds();
  const hour12 = hour % 12 === 0 ? 12 : hour % 12;
  let out = '';
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token.type === 'lit') { out += token.value; continue; }
    const value = token.value;
    let prev = '', next = '';
    for (let back = index - 1; back >= 0; back -= 1) { if (tokens[back].type === 'tok') { prev = tokens[back].value; break; } }
    for (let forward = index + 1; forward < tokens.length; forward += 1) { if (tokens[forward].type === 'tok') { next = tokens[forward].value; break; } }
    const isMinute = (value === 'm' || value === 'mm') && (prev.startsWith('h') || next.startsWith('s'));
    if (value === 'yyyy') out += String(date.getUTCFullYear());
    else if (value === 'yy') out += String(date.getUTCFullYear()).slice(-2);
    else if (value === 'mmmm') out += SHEET_MONTHS_FULL[date.getUTCMonth()];
    else if (value === 'mmm') out += SHEET_MONTHS_SHORT[date.getUTCMonth()];
    else if (isMinute) out += value === 'mm' ? String(minute).padStart(2, '0') : String(minute);
    else if (value === 'mm') out += String(date.getUTCMonth() + 1).padStart(2, '0');
    else if (value === 'm') out += String(date.getUTCMonth() + 1);
    else if (value === 'dddd') out += SHEET_DAYS_FULL[date.getUTCDay()];
    else if (value === 'ddd') out += SHEET_DAYS_SHORT[date.getUTCDay()];
    else if (value === 'dd') out += String(date.getUTCDate()).padStart(2, '0');
    else if (value === 'd') out += String(date.getUTCDate());
    else if (value === 'hh') out += String(hasAmPm ? hour12 : hour).padStart(2, '0');
    else if (value === 'h') out += String(hasAmPm ? hour12 : hour);
    else if (value === 'ss') out += String(second).padStart(2, '0');
    else if (value === 's') out += String(second);
    else if (value === 'am/pm') out += hour < 12 ? 'AM' : 'PM';
    else if (value === 'a/p') out += hour < 12 ? 'A' : 'P';
    else out += value;
  }
  return out;
}

function splitPatternSections(pattern) {
  const sections = [];
  let current = '', i = 0;
  while (i < pattern.length) {
    const ch = pattern[i];
    if (ch === '"') {
      current += ch; i += 1;
      while (i < pattern.length) { current += pattern[i]; if (pattern[i] === '"') { i += 1; break; } i += 1; }
      continue;
    }
    if (ch === '\\' && i + 1 < pattern.length) { current += ch + pattern[i + 1]; i += 2; continue; }
    if (ch === ';') { sections.push(current); current = ''; i += 1; continue; }
    current += ch; i += 1;
  }
  sections.push(current);
  return sections;
}
function decodePatternLiterals(text) {
  return text.replace(/"([^"]*)"/g, '$1').replace(/\\(.)/g, '$1');
}
function roundHalfAwayFrontend(value, digits) {
  const factor = Math.pow(10, digits);
  const shifted = Number((value * factor).toPrecision(12));
  const rounded = Math.sign(shifted) * Math.round(Math.abs(shifted));
  return rounded / factor;
}
function formatScientific(value, digits, pattern = '') {
  const exponentDigitsMatch = /E[+-]([0#]+)/i.exec(pattern);
  const expWidth = exponentDigitsMatch ? Math.max(1, Math.min(6, exponentDigitsMatch[1].length)) : 2;
  const upper = /E/.test(pattern) || !pattern;
  const [mantissa, exponent] = value.toExponential(Math.max(0, digits)).split('e');
  const sign = exponent.startsWith('-') ? '-' : '+';
  const exp = exponent.replace(/^[+-]/, '').padStart(expWidth, '0');
  return `${mantissa}${upper ? 'E' : 'e'}${sign}${exp}`;
}
export function formatNumberPattern(value, pattern) {
  const source = String(pattern ?? '');
  if (!source) return String(value);
  if (isDatePattern(source)) {
    const date = parseSheetDateValue(value);
    return date ? formatDatePattern(date, source) : String(value);
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    if (source.includes('@')) return decodePatternLiterals(source.replace(/@/g, String(value ?? '')));
    return String(value ?? '');
  }
  const sections = splitPatternSections(source);
  let section = sections[0];
  let negative = value < 0;
  if (negative && sections.length >= 2) { section = sections[1]; negative = false; }
  else if (value === 0 && sections.length >= 3) section = sections[2];
  const decoded = section.replace(/"([^"]*)"/g, (_, literal) => '\u0001' + literal + '\u0001');
  const sci = /[0#]+(?:\.[0#]+)?E[+-][0#]+/i.exec(decoded);
  if (sci) {
    const prefix = decodePatternLiterals(decoded.slice(0, sci.index)).replace(/\u0001/g, '');
    const suffix = decodePatternLiterals(decoded.slice(sci.index + sci[0].length)).replace(/\u0001/g, '');
    const dot = sci[0].indexOf('.');
    const decimals = dot >= 0 ? sci[0].slice(dot + 1).split(/E/i)[0].length : 0;
    const formatted = formatScientific(Math.abs(value), decimals, sci[0]);
    return `${negative ? '-' : ''}${prefix}${formatted}${suffix}`;
  }
  const placeholder = /[0#][0#,]*(\.[0#]+)?/.exec(decoded);
  if (!placeholder) return decodePatternLiterals(section);
  const token = placeholder[0];
  const restore = text => decodePatternLiterals(text).replace(/\u0001/g, '');
  let prefix = restore(decoded.slice(0, placeholder.index));
  let suffix = restore(decoded.slice(placeholder.index + token.length));
  let percent = false;
  if (suffix.includes('%')) { percent = true; suffix = suffix.replace('%', ''); }
  if (prefix.includes('%')) { percent = true; prefix = prefix.replace('%', ''); }
  const dot = token.indexOf('.');
  const integerPart = dot >= 0 ? token.slice(0, dot) : token;
  const decimals = dot >= 0 ? token.slice(dot + 1).length : 0;
  const grouping = integerPart.includes(',');
  const minimumInteger = integerPart.replace(/[,#]/g, '').length;
  const scaled = roundHalfAwayFrontend(percent ? Math.abs(value) * 100 : Math.abs(value), decimals);
  let formatted = new Intl.NumberFormat('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals, useGrouping: grouping }).format(scaled);
  if (minimumInteger > 1) {
    const [intPart, fraction] = formatted.split('.');
    const digits = intPart.replace(/,/g, '').padStart(minimumInteger, '0');
    const grouped = grouping ? digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : digits;
    formatted = fraction !== undefined ? `${grouped}.${fraction}` : grouped;
  }
  return `${negative ? '-' : ''}${prefix}${formatted}${suffix}${percent ? '%' : ''}`;
}
function intlDateTime(value, format, locale) {
  const date = parseSheetDateValue(value);
  if (!date) return null;
  try {
    const lang = locale || 'en';
    const dateText = new Intl.DateTimeFormat(lang, { year: 'numeric', month: 'numeric', day: 'numeric', timeZone: 'UTC' }).format(date);
    const timeText = new Intl.DateTimeFormat(lang, { hour: 'numeric', minute: '2-digit', second: '2-digit', timeZone: 'UTC' }).format(date).replace(/\u202f/g, ' ');
    if (format === 'date') return dateText;
    if (format === 'time') return timeText;
    return `${dateText}, ${timeText}`;
  } catch {
    return date.toISOString().slice(0, format === 'date' ? 10 : format === 'time' ? 8 : 19).replace('T', ' ');
  }
}
export function formatCellValue(value, cell = {}, locale = 'en') {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string' && value.startsWith('#')) return value;
  const format = cell?.numberFormat || 'general';
  if (format === 'text') return typeof value === 'boolean' ? (value ? 'TRUE' : 'FALSE') : String(value);
  if (format === 'date' || format === 'time' || format === 'datetime') {
    const text = intlDateTime(value, format, locale);
    if (text !== null) return text;
    return String(value);
  }
  if (format === 'custom') {
    const pattern = String(cell?.numberPattern || '').trim();
    if (!pattern) return formatCellValue(value, { ...cell, numberFormat: 'general' }, locale);
    if (isDatePattern(pattern)) {
      const date = parseSheetDateValue(value);
      if (date) return formatDatePattern(date, pattern);
      if (typeof value !== 'number') return String(value);
    }
    return formatNumberPattern(value, pattern);
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) return String(value);
  if (format === 'general') return String(Number(value.toFixed(10)));
  const digits = Number.isInteger(cell?.decimals) ? Math.max(0, Math.min(4, cell.decimals)) : format === 'percent' ? 0 : 2;
  if (format === 'scientific') return formatScientific(value, digits);
  try {
    if (format === 'currency') return new Intl.NumberFormat(locale || 'en', { style: 'currency', currency: 'USD', minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value);
    if (format === 'percent') return new Intl.NumberFormat(locale || 'en', { style: 'percent', minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value);
    return new Intl.NumberFormat(locale || 'en', { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value);
  } catch { return String(value); }
}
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

export const CONDITIONAL_OPERATORS = [
  { value: 'greaterThan', label: 'Greater than' },
  { value: 'lessThan', label: 'Less than' },
  { value: 'greaterThanOrEqual', label: 'Greater than or equal' },
  { value: 'lessThanOrEqual', label: 'Less than or equal' },
  { value: 'equal', label: 'Is equal to' },
  { value: 'notEqual', label: 'Is not equal to' },
  { value: 'between', label: 'Is between' },
  { value: 'notBetween', label: 'Is not between' },
  { value: 'contains', label: 'Contains text' },
  { value: 'notContains', label: 'Does not contain' },
  { value: 'startsWith', label: 'Starts with' },
  { value: 'endsWith', label: 'Ends with' },
  { value: 'notEmpty', label: 'Is not empty' },
  { value: 'empty', label: 'Is empty' },
];
// Operators accepted by the legacy server contract; the UI gates newer
// operators/rules behind the sheetRuleVersion capability.
export const LEGACY_CONDITIONAL_OPERATORS = ['greaterThan', 'lessThan', 'greaterThanOrEqual', 'lessThanOrEqual', 'equal', 'notEqual', 'between', 'contains', 'notEmpty', 'empty'];
// Passed through to the legacy contract for the 4 original single-color
// formats. Additional fields are additive and validated by the shared request.
export const CONDITIONAL_RULE_TYPES = [
  { value: 'singleColor', label: 'Single colour' },
  { value: 'colorScale', label: 'Colour scale' },
  { value: 'dataBar', label: 'Data bar' },
];
export const COLOR_SCALE_PRESETS = [
  { value: 'redGreen', label: 'Red to green', min: '#f8696b', mid: '#ffeb84', max: '#63be7b' },
  { value: 'greenRed', label: 'Green to red', min: '#63be7b', mid: '#ffeb84', max: '#f8696b' },
  { value: 'whiteGreen', label: 'White to green', min: '#ffffff', mid: '#d9ead3', max: '#63be7b' },
  { value: 'blueWhiteRed', label: 'Blue to white to red', min: '#5a8ac6', mid: '#ffffff', max: '#f8696b' },
];
export function interpolateHexColor(from, to, ratio) {
  if (!isHexColor(from) || !isHexColor(to)) return from;
  const t = Math.max(0, Math.min(1, Number.isFinite(ratio) ? ratio : 0));
  const parse = hex => [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16));
  const a = parse(from), b = parse(to);
  const mix = a.map((value, index) => Math.round(value + (b[index] - value) * t));
  return '#' + mix.map(value => value.toString(16).padStart(2, '0')).join('');
}
export function colorScaleForRule(rule, value, rangeValues = []) {
  const numeric = typeof value === 'number' ? value : (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value)) ? Number(value) : null);
  if (numeric === null) return rule.minColor || '#ffffff';
  const numbers = (Array.isArray(rangeValues) ? rangeValues : []).map(item => typeof item === 'number' ? item : (typeof item === 'string' && item.trim() !== '' && Number.isFinite(Number(item)) ? Number(item) : null)).filter(item => item !== null);
  const min = rule.minType === 'number' && Number.isFinite(Number(rule.minValue)) ? Number(rule.minValue) : numbers.length ? Math.min(...numbers) : 0;
  const max = rule.maxType === 'number' && Number.isFinite(Number(rule.maxValue)) ? Number(rule.maxValue) : numbers.length ? Math.max(...numbers) : 1;
  const mid = rule.midType === 'number' && Number.isFinite(Number(rule.midValue)) ? Number(rule.midValue) : rule.midType === 'percentile' && Number.isFinite(Number(rule.midValue)) ? min + (max - min) * (Number(rule.midValue) / 100) : (min + max) / 2;
  const minColor = isHexColor(rule.minColor) ? rule.minColor : '#f8696b';
  const midColor = isHexColor(rule.midColor) ? rule.midColor : '#ffeb84';
  const maxColor = isHexColor(rule.maxColor) ? rule.maxColor : '#63be7b';
  if (max <= min) return midColor;
  const ratio = (numeric - min) / (max - min);
  if (ratio <= 0.5) return interpolateHexColor(minColor, midColor, Math.max(0, ratio) * 2);
  return interpolateHexColor(midColor, maxColor, Math.min(1, (ratio - 0.5) * 2));
}
export function dataBarRatioForRule(rule, value, rangeValues = []) {
  const numeric = typeof value === 'number' ? value : (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value)) ? Number(value) : null);
  if (numeric === null) return 0;
  const numbers = (Array.isArray(rangeValues) ? rangeValues : []).map(item => typeof item === 'number' ? item : (typeof item === 'string' && item.trim() !== '' && Number.isFinite(Number(item)) ? Number(item) : null)).filter(item => item !== null);
  const min = rule.minType === 'number' && Number.isFinite(Number(rule.minValue)) ? Number(rule.minValue) : numbers.length ? Math.min(...numbers, 0) : 0;
  const max = rule.maxType === 'number' && Number.isFinite(Number(rule.maxValue)) ? Number(rule.maxValue) : numbers.length ? Math.max(...numbers) : 1;
  if (max <= min) return numeric > min ? 1 : 0;
  return Math.max(0, Math.min(1, (numeric - min) / (max - min)));
}
export function rangeValuesForRule(sheet, rule, values = {}) {
  const box = parseRange(rule?.range);
  if (!box) return [];
  const out = [];
  for (let r = box.r1; r <= box.r2; r += 1) for (let c = box.c1; c <= box.c2; c += 1) {
    const key = cellKey(r, c);
    const cell = sheet?.cells?.[key];
    const value = values && Object.prototype.hasOwnProperty.call(values, key) ? values[key] : cell?.v;
    if (typeof value === 'number' && Number.isFinite(value)) out.push(value);
  }
  return out;
}
export function columnWidthOf(sheet, col, fallback = 112) {
  const value = Number(sheet?.columnWidths?.[colName(col)]);
  return Number.isFinite(value) && value >= 40 ? Math.min(360, value) : fallback;
}
export function rowHeightOf(sheet, row, fallback = 36) {
  const value = Number(sheet?.rowHeights?.[String(row + 1)]);
  return Number.isFinite(value) && value >= 20 ? Math.min(260, value) : fallback;
}
export function conditionalFormatMatches(rule, value) {
  if (!rule || typeof rule !== 'object') return false;
  if (rule.type === 'colorScale' || rule.type === 'dataBar') return true;
  const operator = rule.operator || 'greaterThan';
  const blank = value === null || value === undefined || value === '';
  if (operator === 'empty') return blank;
  if (operator === 'notEmpty') return !blank;
  if (blank) return false;
  const text = String(value).trim().toLowerCase();
  const criterion = String(rule.value ?? '').trim();
  const targetNumber = Number(value), criterionNumber = Number(criterion);
  const numeric = criterion !== '' && Number.isFinite(targetNumber) && Number.isFinite(criterionNumber);
  if (operator === 'contains') return text.includes(criterion.toLowerCase());
  if (operator === 'notContains') return !text.includes(criterion.toLowerCase());
  if (operator === 'startsWith') return text.startsWith(criterion.toLowerCase());
  if (operator === 'endsWith') return text.endsWith(criterion.toLowerCase());
  if (operator === 'equal') return numeric ? targetNumber === criterionNumber : text === criterion.toLowerCase();
  if (operator === 'notEqual') return numeric ? targetNumber !== criterionNumber : text !== criterion.toLowerCase();
  if (operator === 'between' || operator === 'notBetween') {
    const second = Number(rule.value2);
    if (!Number.isFinite(targetNumber) || !Number.isFinite(criterionNumber) || !Number.isFinite(second)) return false;
    const inside = targetNumber >= Math.min(criterionNumber, second) && targetNumber <= Math.max(criterionNumber, second);
    return operator === 'between' ? inside : !inside;
  }
  if (!numeric) return false;
  if (operator === 'greaterThan') return targetNumber > criterionNumber;
  if (operator === 'lessThan') return targetNumber < criterionNumber;
  if (operator === 'greaterThanOrEqual') return targetNumber >= criterionNumber;
  if (operator === 'lessThanOrEqual') return targetNumber <= criterionNumber;
  return false;
}
export function conditionalStyleFor(sheet, key, value, values = null) {
  if (!Array.isArray(sheet?.conditionalFormats) || !sheet.conditionalFormats.length) return null;
  const ref = cellRef(key);
  if (!ref) return null;
  for (const rule of sheet.conditionalFormats) {
    const box = parseRange(rule?.range);
    if (!box || ref.row < box.r1 || ref.row > box.r2 || ref.col < box.c1 || ref.col > box.c2) continue;
    if (rule.type === 'colorScale') {
      const rangeValues = rangeValuesForRule(sheet, rule, values || {});
      const fill = colorScaleForRule(rule, value, rangeValues);
      return { fill, color: null, ruleId: rule.id, type: 'colorScale' };
    }
    if (rule.type === 'dataBar') {
      const rangeValues = rangeValuesForRule(sheet, rule, values || {});
      const ratio = dataBarRatioForRule(rule, value, rangeValues);
      return { fill: null, color: null, ruleId: rule.id, type: 'dataBar', dataBar: { color: isHexColor(rule.color) ? rule.color : '#1a73e8', ratio } };
    }
    if (!conditionalFormatMatches(rule, value)) continue;
    const style = { fill: rule.fill || null, color: rule.color || null, ruleId: rule.id };
    for (const flag of ['bold', 'italic', 'underline', 'strikethrough']) if (rule[flag] === true) style[flag] = true;
    return style;
  }
  return null;
}

export const formulaGroups = [
  { label: 'Math and statistics', description: 'Totals, averages, counts, products, median, rounding, powers, roots, variance, ranking, percentiles, trigonometry, subtotals and conditional aggregates.', functions: ['SUM', 'AVERAGE', 'MIN', 'MAX', 'COUNT', 'COUNTA', 'COUNTUNIQUE', 'MEDIAN', 'PRODUCT', 'ROUND', 'ROUNDUP', 'ROUNDDOWN', 'MROUND', 'ABS', 'SQRT', 'POWER', 'MOD', 'INT', 'TRUNC', 'CEILING', 'FLOOR', 'SIGN', 'EXP', 'LN', 'LOG', 'LOG10', 'PI', 'SIN', 'COS', 'TAN', 'ASIN', 'ACOS', 'ATAN', 'ATAN2', 'RADIANS', 'DEGREES', 'STDEV', 'STDEVP', 'VAR', 'VARP', 'RANK', 'LARGE', 'SMALL', 'PERCENTILE', 'QUARTILE', 'MODE', 'GEOMEAN', 'HARMEAN', 'SUMPRODUCT', 'SUMSQ', 'SUMIFS', 'AVERAGEIFS', 'MAXIFS', 'MINIFS', 'SUBTOTAL', 'QUOTIENT', 'GCD', 'LCM', 'FACT', 'COMBIN', 'RAND', 'RANDBETWEEN'] },
  { label: 'Logic and conditional maths', description: 'Branching, error fallbacks and totals or counts that match a condition.', functions: ['IF', 'IFERROR', 'IFNA', 'IFS', 'SWITCH', 'AND', 'OR', 'NOT', 'XOR', 'TRUE', 'FALSE', 'ISBLANK', 'ISNUMBER', 'ISTEXT', 'ISLOGICAL', 'ISERROR', 'ISERR', 'ISNA', 'ISODD', 'ISEVEN', 'TYPE', 'ERROR.TYPE', 'NA', 'SUMIF', 'COUNTIF', 'AVERAGEIF', 'COUNTIFS', 'COUNTBLANK'] },
  { label: 'Lookup', description: 'Find values in a range or return a cell by row, column or position.', functions: ['VLOOKUP', 'HLOOKUP', 'XLOOKUP', 'XMATCH', 'LOOKUP', 'INDEX', 'MATCH', 'CHOOSE', 'ROW', 'COLUMN', 'ROWS', 'COLUMNS', 'ADDRESS'] },
  { label: 'Text', description: 'Join, split, measure, format, clean, change case, search, replace or match regular expressions.', functions: ['CONCAT', 'CONCATENATE', 'TEXTJOIN', 'SPLIT', 'TEXT', 'LEN', 'CHAR', 'CODE', 'UNICHAR', 'UNICODE', 'UPPER', 'LOWER', 'PROPER', 'TRIM', 'CLEAN', 'LEFT', 'RIGHT', 'MID', 'VALUE', 'FIXED', 'DOLLAR', 'SUBSTITUTE', 'REPLACE', 'FIND', 'SEARCH', 'REPT', 'EXACT', 'REGEXMATCH', 'REGEXEXTRACT', 'REGEXREPLACE'] },
  { label: 'Dates', description: 'Today, the current date and time, calendar dates, weekdays, workdays, month boundaries and day differences.', functions: ['TODAY', 'NOW', 'DATE', 'DATEVALUE', 'TIME', 'TIMEVALUE', 'YEAR', 'MONTH', 'DAY', 'HOUR', 'MINUTE', 'SECOND', 'WEEKDAY', 'WEEKNUM', 'ISOWEEKNUM', 'DAYS', 'DAYS360', 'DATEDIF', 'YEARFRAC', 'EDATE', 'EOMONTH', 'NETWORKDAYS', 'WORKDAY'] },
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
export function formulaSuggestions(text, names = formulaFunctions) {
  const raw = String(text || '');
  if (!raw.startsWith('=')) return [];
  const match = /([A-Za-z][A-Za-z0-9_.]*)$/.exec(raw);
  if (!match) return [];
  const prefix = match[1].toUpperCase();
  if (prefix.length < 1) return [];
  return names.filter(name => name.startsWith(prefix) && name !== prefix).slice(0, 6);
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
// Build the displayed table for CSV/TSV/print exports: values are formatted
// with their cell number format and trailing unused columns/rows are trimmed.
export function trimmedSheetTable(sheet, values = {}, limitRows = 200, limitCols = 26, locale = 'en') {
  const rows = Math.min(sheet?.rowCount || 60, limitRows), cols = Math.min(sheet?.colCount || 12, limitCols);
  const lookup = values && typeof values === 'object' ? values : {};
  let lastRow = -1, lastCol = -1;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const key = cellKey(r, c);
      const cell = sheet?.cells?.[key];
      const hasValue = Object.prototype.hasOwnProperty.call(lookup, key);
      const raw = hasValue ? lookup[key] : cell?.v;
      const blank = (raw === undefined || raw === null || raw === '') && !cell?.f;
      if (blank) continue;
      if (c > lastCol) lastCol = c;
      if (r > lastRow) lastRow = r;
    }
  }
  if (lastRow < 0 || lastCol < 0) return [];
  const table = [];
  for (let r = 0; r <= lastRow; r++) {
    const row = [];
    for (let c = 0; c <= lastCol; c++) {
      const key = cellKey(r, c);
      const cell = sheet?.cells?.[key] || {};
      const hasValue = Object.prototype.hasOwnProperty.call(lookup, key);
      const raw = hasValue ? lookup[key] : cell?.v;
      const display = formatCellValue(raw ?? '', cell, locale);
      row.push({ key, cell, raw, value: raw ?? '', display: String(display), literalText: typeof raw === 'string' });
    }
    table.push(row);
  }
  return table;
}
export function csvRowsFromSheet(sheet, values = {}, limitRows = 200, limitCols = 26, locale = 'en') {
  const table = trimmedSheetTable(sheet, values, limitRows, limitCols, locale);
  if (!table.length) return '';
  const lines = table.map(row => row.map(({ display, literalText }) => {
    // A literal string must not become an expression in another spreadsheet.
    const literal = literalText && /^\s*[=+@-]/.test(display);
    return csvEscape(literal ? "'" + display : display);
  }).join(','));
  return lines.join('\r\n') + '\r\n';
}
export function sortSheetRows(sheet, column, direction, locale = 'en', values = {}) {
  const cells = { ...(sheet.cells || {}) };
  const maxRow = Math.min(sheet.rowCount || 60, 200);
  const maxCol = Math.min(sheet.colCount || 12, 26);
  const start = Math.min(sheet.frozenRows || 0, Math.max(0, maxRow - 1));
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

// ---------------------------------------------------------------------------
// Google Sheets parity helpers: fonts, styles, named ranges, data validation,
// merged cells, frozen panes, structural edits, selection summaries and find.
// These helpers are pure so the editor and the tests share one contract.

export const SHEET_FONTS = [
  ['', 'Default (Arial)'], ['Arial', 'Arial'], ['Calibri', 'Calibri'], ['Cambria', 'Cambria'], ['Consolas', 'Consolas'],
  ['Courier New', 'Courier New'], ['Georgia', 'Georgia'], ['Roboto', 'Roboto'], ['Times New Roman', 'Times New Roman'],
  ['Trebuchet MS', 'Trebuchet MS'], ['Verdana', 'Verdana'],
];
export const SHEET_FONT_SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48, 60, 72];
export const SHEET_COLOR_ROWS = [
  ['#000000', '#434343', '#666666', '#999999', '#b7b7b7', '#cccccc', '#d9d9d9', '#efefef', '#f3f3f3', '#ffffff'],
  ['#980000', '#ff0000', '#ff9900', '#ffff00', '#00ff00', '#00ffff', '#4a86e8', '#0000ff', '#9900ff', '#ff00ff'],
  ['#e6b8af', '#f4cccc', '#fce5cd', '#fff2cc', '#d9ead3', '#d0e0e3', '#c9daf8', '#cfe2f3', '#d9d2e9', '#ead1dc'],
  ['#dd7e6b', '#ea9999', '#f9cb9c', '#ffe599', '#b6d7a8', '#a2c4c9', '#a4c2f4', '#9fc5e8', '#b4a7d6', '#d5a6bd'],
  ['#cc4125', '#e06666', '#f6b26b', '#ffd966', '#93c47d', '#76a5af', '#6d9eeb', '#6fa8dc', '#8e7cc3', '#c27ba0'],
  ['#a61c00', '#cc0000', '#e69138', '#f1c232', '#6aa84f', '#45818e', '#3c78d8', '#3d85c6', '#674ea7', '#a64d79'],
  ['#85200c', '#990000', '#b45f06', '#bf9000', '#38761d', '#134f5c', '#1155cc', '#0b5394', '#351c75', '#741b47'],
  ['#5b0f00', '#660000', '#783f04', '#7f6000', '#274e13', '#0c343d', '#1c4587', '#073763', '#20124d', '#4c1130'],
];
// Compact grid density that matches the reference spreadsheet surface.
export const SHEET_ROW_HEADER_WIDTH = 46;
// Live reference spreadsheet 2026 column header strip is 24px tall (screens/sheets.png + live DOM).
export const SHEET_COL_HEADER_HEIGHT = 24;
export const SHEET_DEFAULT_ROW_HEIGHT = 21;
export const SHEET_DEFAULT_COL_WIDTH = 100;
export const SHEET_MAX_ROWS = 200;
export const SHEET_MAX_COLS = 26;
export const SHEET_ZOOM_LEVELS = [50, 75, 90, 100, 110, 125, 150, 200];
export const SHEET_QUICK_FUNCTIONS = ['SUM', 'AVERAGE', 'COUNT', 'MAX', 'MIN'];
const HEX_COLOR = /^#[0-9a-f]{6}$/i;
const isHexColor = value => typeof value === 'string' && HEX_COLOR.test(value);
export const SHEET_BORDER_SIDES = ['top', 'right', 'bottom', 'left'];
export const SHEET_BORDER_STYLES = [
  { value: 'solid', label: 'Solid' },
  { value: 'dashed', label: 'Dashed' },
  { value: 'dotted', label: 'Dotted' },
  { value: 'double', label: 'Double' },
];
export const SHEET_BORDER_WIDTHS = [
  { value: 1, label: '1 px' },
  { value: 2, label: '2 px' },
  { value: 3, label: '3 px' },
];
export const SHEET_BORDER_PRESETS = [
  { value: 'all', label: 'All borders' },
  { value: 'outer', label: 'Outer borders' },
  { value: 'inner', label: 'Inner borders' },
  { value: 'top', label: 'Top border' },
  { value: 'bottom', label: 'Bottom border' },
  { value: 'left', label: 'Left border' },
  { value: 'right', label: 'Right border' },
  { value: 'none', label: 'Clear borders' },
];
export const SHEET_TEXT_ROTATIONS = [
  { value: 0, label: 'None' },
  { value: 45, label: 'Rotate up' },
  { value: -45, label: 'Rotate down' },
  { value: 90, label: 'Rotate up (vertical)' },
  { value: -90, label: 'Rotate down (vertical)' },
  { value: 'stack', label: 'Stack vertically' },
];
export function safeSheetLink(value) {
  const text = String(value ?? '').trim();
  if (!text || text.length > 2000) return '';
  try {
    const url = new URL(text);
    if (!/^(https?:|mailto:)$/i.test(url.protocol)) return '';
    if (/[\u0000-\u001f]/.test(text)) return '';
    return url.href.length <= 2000 ? text : '';
  } catch { return ''; }
}
export function cleanBorders(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const out = {};
  for (const side of SHEET_BORDER_SIDES) {
    const spec = value[side];
    if (!spec || typeof spec !== 'object' || Array.isArray(spec)) continue;
    const style = ['solid', 'dashed', 'dotted', 'double'].includes(spec.style) ? spec.style : null;
    const width = Number(spec.width);
    const color = isHexColor(spec.color) ? spec.color.toLowerCase() : null;
    if (!style || !Number.isInteger(width) || width < 1 || width > 4 || !color) continue;
    out[side] = { style, width, color };
  }
  return Object.keys(out).length ? out : undefined;
}

export const SHEET_STYLE_KEYS = ['bold', 'italic', 'underline', 'strikethrough', 'fontFamily', 'fontSize', 'align', 'verticalAlign', 'textWrap', 'fill', 'color', 'numberFormat', 'decimals', 'numberPattern', 'textRotation', 'borders'];
export function cleanCell(cell) {
  const out = { ...(cell || {}) };
  for (const flag of ['bold', 'italic', 'underline', 'strikethrough']) if (out[flag] !== true) delete out[flag];
  if (!out.align || out.align === 'left' || !['left', 'center', 'right'].includes(out.align)) delete out.align;
  if (!out.verticalAlign || out.verticalAlign === 'middle' || !['top', 'middle', 'bottom'].includes(out.verticalAlign)) delete out.verticalAlign;
  if (!out.textWrap || out.textWrap === 'overflow' || !['overflow', 'wrap', 'clip'].includes(out.textWrap)) delete out.textWrap;
  if (!out.fill || !isHexColor(out.fill)) delete out.fill;
  if (!out.color || !isHexColor(out.color)) delete out.color;
  if (!out.fontFamily || !SHEET_FONTS.some(([value]) => value && value === out.fontFamily)) delete out.fontFamily;
  if (out.fontSize === undefined || out.fontSize === null || out.fontSize === '') delete out.fontSize;
  else {
    const size = Number(out.fontSize);
    if (!Number.isFinite(size) || size < 6 || size > 96) delete out.fontSize;
    else out.fontSize = Math.round(size);
  }
  if (!out.numberFormat || out.numberFormat === 'general' || !SHEET_NUMBER_FORMAT_VALUES.includes(out.numberFormat)) delete out.numberFormat;
  if (out.numberFormat === 'custom') {
    const pattern = typeof out.numberPattern === 'string' ? out.numberPattern.replace(/[\u0000-\u001f]/g, '').slice(0, 120) : '';
    if (pattern.trim()) out.numberPattern = pattern;
    else { delete out.numberPattern; delete out.numberFormat; }
  } else delete out.numberPattern;
  if (!Number.isInteger(out.decimals) || out.decimals < 0 || out.decimals > 4) delete out.decimals;
  if (out.textRotation === undefined || out.textRotation === null || out.textRotation === '' || out.textRotation === 0) delete out.textRotation;
  else if (out.textRotation === 'stack') out.textRotation = 'stack';
  else {
    const angle = Number(out.textRotation);
    if (!Number.isFinite(angle) || angle < -180 || angle > 180 || Math.abs(angle) < 0.5) delete out.textRotation;
    else out.textRotation = Math.round(angle);
  }
  const borders = cleanBorders(out.borders);
  if (borders) out.borders = borders; else delete out.borders;
  if (out.note !== undefined && out.note !== null) {
    const note = String(out.note).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').slice(0, 2000);
    if (note.trim()) out.note = note; else delete out.note;
  } else delete out.note;
  if (out.link !== undefined && out.link !== null) {
    const link = safeSheetLink(out.link);
    if (link) out.link = link; else delete out.link;
  } else delete out.link;
  return out;
}

// Apply a Google-style border preset to every cell in the selection. Borders
// live per cell and side so adjacent cells can keep independent lines.
export function applyBorderPreset(sheet, anchorKey, focusKey, preset, options = {}) {
  const box = selectionBox(anchorKey, focusKey);
  if (!box) return { error: 'Select a cell or range.' };
  if (!SHEET_BORDER_PRESETS.some(entry => entry.value === preset)) return { error: 'Choose a border style.' };
  const style = ['solid', 'dashed', 'dotted', 'double'].includes(options.style) ? options.style : 'solid';
  const width = Number.isInteger(options.width) && options.width >= 1 && options.width <= 4 ? options.width : 1;
  const color = isHexColor(options.color) ? options.color.toLowerCase() : '#000000';
  const spec = { style, width, color };
  const cells = { ...(sheet?.cells || {}) };
  for (let r = box.r1; r <= box.r2; r += 1) {
    for (let c = box.c1; c <= box.c2; c += 1) {
      const key = cellKey(r, c);
      const existing = cells[key] || {};
      const borders = { ...(existing.borders || {}) };
      const setSide = (side, present) => {
        if (present) borders[side] = { ...spec };
        else delete borders[side];
      };
      if (preset === 'none') {
        for (const side of SHEET_BORDER_SIDES) delete borders[side];
      } else if (preset === 'all') {
        for (const side of SHEET_BORDER_SIDES) borders[side] = { ...spec };
      } else if (preset === 'outer') {
        setSide('top', r === box.r1); setSide('bottom', r === box.r2);
        setSide('left', c === box.c1); setSide('right', c === box.c2);
      } else if (preset === 'inner') {
        setSide('bottom', r < box.r2); setSide('right', c < box.c2);
      } else if (preset === 'top') setSide('top', r === box.r1);
      else if (preset === 'bottom') setSide('bottom', r === box.r2);
      else if (preset === 'left') setSide('left', c === box.c1);
      else if (preset === 'right') setSide('right', c === box.c2);
      const next = cleanCell({ ...existing, borders: Object.keys(borders).length ? borders : undefined });
      if (Object.keys(next).length) cells[key] = next; else delete cells[key];
    }
  }
  return { cells, preset, style: spec };
}

// Selection/cell helpers for notes and hyperlinks.
export function cellWithNote(cell, note) {
  return cleanCell({ ...(cell || {}), note: note === null || note === undefined ? undefined : String(note) });
}
export function cellWithLink(cell, link) {
  return cleanCell({ ...(cell || {}), link: link === null || link === undefined ? undefined : String(link) });
}
export function sheetStyleOf(cell) {
  const out = {};
  for (const key of SHEET_STYLE_KEYS) if (cell && cell[key] !== undefined) out[key] = cell[key];
  return out;
}
export function cellWithRaw(existing, raw) {
  const parsed = parseRaw(raw);
  let nextCell = { ...(existing || {}) };
  if (parsed) {
    if (parsed.f !== undefined) { nextCell.f = parsed.f; delete nextCell.v; }
    else { nextCell.v = parsed.v; delete nextCell.f; }
    if (parsed.numberFormat) nextCell.numberFormat = parsed.numberFormat;
  } else {
    delete nextCell.f; delete nextCell.v;
  }
  return cleanCell(nextCell);
}
export function adjustCellDecimals(cell, delta) {
  const format = cell?.numberFormat || 'general';
  const current = Number.isInteger(cell?.decimals) ? cell.decimals : format === 'percent' ? 0 : format === 'number' || format === 'currency' ? 2 : 0;
  const max = 4;
  if (format === 'general') {
    const decimals = Math.max(0, Math.min(max, (delta > 0 ? 1 : 0)));
    return { numberFormat: 'number', decimals };
  }
  return { numberFormat: format, decimals: Math.max(0, Math.min(max, current + delta)) };
}

// ---------------------------------------------------------------------------
// Named ranges
export function normalizeRangeString(range) {
  const box = parseRange(range);
  if (!box) return '';
  const start = cellKey(box.r1, box.c1), end = cellKey(box.r2, box.c2);
  return start === end ? start : `${start}:${end}`;
}
export function isValidNamedRangeName(name) {
  const text = String(name || '').trim();
  if (!/^[A-Za-z_][A-Za-z0-9_.]{0,99}$/.test(text)) return false;
  if (cellRef(text)) return false;
  if (formulaFunctions.includes(text.toUpperCase())) return false;
  return true;
}
export function namedRangeForSelection(namedRanges, sheetId, anchorKey, focusKey) {
  if (!Array.isArray(namedRanges) || !namedRanges.length) return null;
  const range = normalizeRangeString(rangeLabel(anchorKey, focusKey));
  return namedRanges.find(row => row && row.sheetId === sheetId && normalizeRangeString(row.range) === range) || null;
}
function quoteSheetReference(name) {
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(name) ? name : `'${String(name).replace(/'/g, "''")}'`;
}
export function expandNamedRangesInFormula(formula, namedRanges, sheetId, sheets = []) {
  const source = String(formula || '');
  if (!source.startsWith('=') || !Array.isArray(namedRanges) || !namedRanges.length) return source;
  const names = namedRanges
    .filter(row => row && isValidNamedRangeName(row.name) && normalizeRangeString(row.range))
    .map(row => ({ ...row, upper: String(row.name).trim().toUpperCase(), ref: normalizeRangeString(row.range) }))
    .sort((a, b) => b.upper.length - a.upper.length);
  if (!names.length) return source;
  let out = '', i = 0;
  while (i < source.length) {
    const ch = source[i];
    if (ch === '"') {
      let j = i + 1;
      while (j < source.length) {
        if (source[j] === '"') { if (source[j + 1] === '"') { j += 2; continue; } j += 1; break; }
        j += 1;
      }
      out += source.slice(i, j); i = j; continue;
    }
    if (ch === "'") {
      let j = i + 1;
      while (j < source.length) {
        if (source[j] === "'") { if (source[j + 1] === "'") { j += 2; continue; } j += 1; break; }
        j += 1;
      }
      out += source.slice(i, j); i = j; continue;
    }
    if (/[A-Za-z_]/.test(ch) && !(i > 0 && /[A-Za-z0-9_.!]/.test(source[i - 1]))) {
      let j = i + 1;
      while (j < source.length && /[A-Za-z0-9_.]/.test(source[j])) j += 1;
      const word = source.slice(i, j);
      const match = names.find(row => row.upper === word.toUpperCase());
      if (match && source[j] !== '(' && source[j] !== '!') {
        const sheet = (Array.isArray(sheets) ? sheets : []).find(row => row.id === match.sheetId);
        const sameSheet = !match.sheetId || match.sheetId === sheetId || !sheet;
        out += sameSheet ? match.ref : `${quoteSheetReference(sheet.name || '')}!${match.ref}`;
        i = j; continue;
      }
      out += word; i = j; continue;
    }
    out += ch; i += 1;
  }
  return out;
}
export function expandNamedRangesInSheets(sheets, namedRanges) {
  if (!Array.isArray(sheets)) return sheets;
  if (!Array.isArray(namedRanges) || !namedRanges.length) return sheets;
  return sheets.map(sheet => {
    const cells = {};
    for (const [key, cell] of Object.entries(sheet.cells || {})) {
      cells[key] = cell && typeof cell.f === 'string'
        ? { ...cell, f: expandNamedRangesInFormula(cell.f, namedRanges, sheet.id, sheets) }
        : cell;
    }
    return { ...sheet, cells };
  });
}
export function namedRangeNameError(name, namedRanges, excludeId = null) {
  const text = String(name ?? '').trim();
  if (!isValidNamedRangeName(text)) return 'Use letters, numbers and underscores for the name. Do not use a cell reference or function name.';
  const duplicate = (Array.isArray(namedRanges) ? namedRanges : [])
    .some(row => row && row.id !== excludeId && String(row.name || '').trim().toLowerCase() === text.toLowerCase());
  if (duplicate) return 'A named range with this name already exists.';
  return '';
}
export function updateNamedRange(namedRanges, id, patch = {}) {
  const list = Array.isArray(namedRanges) ? namedRanges : [];
  const index = list.findIndex(row => row && row.id === id);
  if (index === -1) return { error: 'Named range not found.' };
  const current = list[index];
  const name = patch.name !== undefined ? String(patch.name).trim() : String(current.name || '').trim();
  const error = namedRangeNameError(name, list, id);
  if (error) return { error };
  const range = normalizeRangeString(patch.range !== undefined ? patch.range : current.range);
  if (!range || !parseRange(range)) return { error: 'Enter a valid cell range such as A1:B5.' };
  const sheetId = patch.sheetId !== undefined ? String(patch.sheetId) : String(current.sheetId || '');
  const namedRange = { ...current, name, sheetId, range };
  return {
    namedRanges: list.map((row, rowIndex) => rowIndex === index ? namedRange : row),
    previous: current,
    namedRange,
    renamed: String(current.name || '').trim() !== name,
  };
}
// Renaming a named range also rewrites stored formulas that reference the old
// name, so client-side expansion keeps resolving after the rename.
export function renameNamedRangeInFormula(formula, oldName, newName) {
  const source = String(formula || '');
  const from = String(oldName ?? '').trim();
  const to = String(newName ?? '').trim();
  if (!source.startsWith('=') || !from || !to || from === to) return source;
  const target = from.toUpperCase();
  let out = '', i = 0;
  while (i < source.length) {
    const ch = source[i];
    if (ch === '"') {
      let j = i + 1;
      while (j < source.length) {
        if (source[j] === '"') { if (source[j + 1] === '"') { j += 2; continue; } j += 1; break; }
        j += 1;
      }
      out += source.slice(i, j); i = j; continue;
    }
    if (ch === "'") {
      let j = i + 1;
      while (j < source.length) {
        if (source[j] === "'") { if (source[j + 1] === "'") { j += 2; continue; } j += 1; break; }
        j += 1;
      }
      out += source.slice(i, j); i = j; continue;
    }
    if (/[A-Za-z_]/.test(ch) && !(i > 0 && /[A-Za-z0-9_.!]/.test(source[i - 1]))) {
      let j = i + 1;
      while (j < source.length && /[A-Za-z0-9_.]/.test(source[j])) j += 1;
      const word = source.slice(i, j);
      if (word.toUpperCase() === target && source[j] !== '(' && source[j] !== '!') { out += to; i = j; continue; }
      out += word; i = j; continue;
    }
    out += ch; i += 1;
  }
  return out;
}
export function renameNamedRangeInSheets(sheets, oldName, newName) {
  if (!Array.isArray(sheets) || !String(oldName || '').trim() || !String(newName || '').trim()) return sheets;
  return sheets.map(sheet => {
    let changed = false;
    const cells = {};
    for (const [key, cell] of Object.entries(sheet?.cells || {})) {
      if (cell && typeof cell.f === 'string') {
        const nextFormula = renameNamedRangeInFormula(cell.f, oldName, newName);
        if (nextFormula !== cell.f) { cells[key] = { ...cell, f: nextFormula }; changed = true; continue; }
      }
      cells[key] = cell;
    }
    return changed ? { ...sheet, cells } : sheet;
  });
}

// ---------------------------------------------------------------------------
// Worksheet rename formula rewriting
// Rewrites cross-sheet references (quoted or unquoted, including ranges) across
// all sheets when a worksheet is renamed. Quoted names escape apostrophes by
// doubling them, matching spreadsheet formula syntax.
export function renameSheetInFormula(formula, oldName, newName) {
  const source = String(formula || '');
  const from = String(oldName ?? '').trim();
  const to = String(newName ?? '').trim();
  if (!source.startsWith('=') || !from || !to || from === to) return source;
  const target = from.toLowerCase();
  const replacement = quoteSheetReference(to);
  let out = '', i = 0;
  while (i < source.length) {
    const ch = source[i];
    if (ch === '"') {
      let j = i + 1;
      while (j < source.length) {
        if (source[j] === '"') { if (source[j + 1] === '"') { j += 2; continue; } j += 1; break; }
        j += 1;
      }
      out += source.slice(i, j); i = j; continue;
    }
    if (ch === "'") {
      let j = i + 1, name = '', closed = false;
      while (j < source.length) {
        if (source[j] === "'") {
          if (source[j + 1] === "'") { name += "'"; j += 2; continue; }
          closed = true; j += 1; break;
        }
        name += source[j]; j += 1;
      }
      if (closed && source[j] === '!') {
        out += name.toLowerCase() === target ? `${replacement}!` : source.slice(i, j + 1);
        i = j + 1; continue;
      }
      out += source.slice(i, j); i = j; continue;
    }
    if (ch === '#' && /^#[A-Za-z0-9/]+!?/.test(source.slice(i))) {
      const errorLiteral = /^#[A-Za-z0-9/]+!?/.exec(source.slice(i))[0];
      out += errorLiteral; i += errorLiteral.length; continue;
    }
    if (/[A-Za-z_]/.test(ch) && !(i > 0 && /[A-Za-z0-9_.]/.test(source[i - 1]))) {
      let j = i;
      while (j < source.length && /[A-Za-z0-9_ ]/.test(source[j])) j += 1;
      let end = j;
      while (end > i && source[end - 1] === ' ') end -= 1;
      if (end > i && source[end] === '!') {
        const name = source.slice(i, end);
        out += name.toLowerCase() === target ? `${replacement}!` : source.slice(i, end + 1);
        i = end + 1; continue;
      }
      out += source.slice(i, j); i = j; continue;
    }
    out += ch; i += 1;
  }
  return out;
}
export function renameSheetReferences(sheets, oldName, newName) {
  if (!Array.isArray(sheets) || !String(oldName ?? '').trim() || !String(newName ?? '').trim()) return sheets;
  return sheets.map(sheet => {
    let changed = false;
    const cells = {};
    for (const [key, cell] of Object.entries(sheet?.cells || {})) {
      if (cell && typeof cell.f === 'string') {
        const nextFormula = renameSheetInFormula(cell.f, oldName, newName);
        if (nextFormula !== cell.f) { cells[key] = { ...cell, f: nextFormula }; changed = true; continue; }
      }
      cells[key] = cell;
    }
    return changed ? { ...sheet, cells } : sheet;
  });
}

// ---------------------------------------------------------------------------
// Chart input validation shared by create and edit flows
export const LEGACY_CHART_TYPES = ['bar', 'line', 'pie'];
export const CHART_TYPES = [
  { value: 'bar', label: 'Bar chart' },
  { value: 'column', label: 'Column chart' },
  { value: 'line', label: 'Line chart' },
  { value: 'area', label: 'Area chart' },
  { value: 'pie', label: 'Pie chart' },
  { value: 'doughnut', label: 'Doughnut chart' },
];
export function normalizeChartInput(draft, id, options = {}) {
  const chartId = String(id ?? draft?.id ?? '').trim();
  if (!chartId || chartId.length > 100) return { error: 'Chart not found.' };
  const type = String(draft?.type ?? '');
  const allowed = Array.isArray(options?.allowedTypes) && options.allowedTypes.length ? options.allowedTypes : LEGACY_CHART_TYPES;
  if (!allowed.includes(type)) return { error: allowed.length === LEGACY_CHART_TYPES.length ? 'Choose a bar, line or pie chart.' : 'Choose a supported chart type.' };
  const rangeText = String(draft?.range ?? '').trim().toUpperCase();
  const range = rangeText.length <= 40 ? normalizeRangeString(rangeText) : '';
  if (!range || !parseRange(range)) return { error: 'Enter a valid cell range such as A1:B5.' };
  const rawTitle = String(draft?.title ?? '').trim();
  if (rawTitle.length > 120) return { error: 'Chart title is too long.' };
  const base = options?.base && typeof options.base === 'object' ? options.base : {};
  const title = rawTitle || String(options?.fallbackTitle ?? 'Untitled chart');
  const showLegend = draft?.showLegend === undefined ? (base.showLegend !== false) : Boolean(draft.showLegend);
  return { chart: { ...base, id: chartId, type, range, title, showLegend } };
}

// ---------------------------------------------------------------------------
// Data validation
export const DATA_VALIDATION_TYPES = [
  { value: 'list', label: 'Drop-down' },
  { value: 'number', label: 'Number' },
  { value: 'text', label: 'Text' },
  { value: 'date', label: 'Date' },
  { value: 'checkbox', label: 'Checkbox' },
];
export const DATA_VALIDATION_OPERATORS = [
  { value: 'greaterThan', label: 'Greater than' },
  { value: 'greaterThanOrEqual', label: 'Greater than or equal' },
  { value: 'lessThan', label: 'Less than' },
  { value: 'lessThanOrEqual', label: 'Less than or equal' },
  { value: 'equal', label: 'Is equal to' },
  { value: 'notEqual', label: 'Is not equal to' },
  { value: 'between', label: 'Is between' },
  { value: 'notBetween', label: 'Is not between' },
  { value: 'contains', label: 'Contains text' },
  { value: 'notContains', label: 'Does not contain' },
  { value: 'startsWith', label: 'Starts with' },
  { value: 'endsWith', label: 'Ends with' },
];
export const LEGACY_VALIDATION_TYPES = ['list', 'number', 'text', 'checkbox'];
export const LEGACY_VALIDATION_OPERATORS = ['greaterThan', 'greaterThanOrEqual', 'lessThan', 'lessThanOrEqual', 'equal', 'notEqual', 'between', 'contains', 'notContains'];
export function checkboxRuleValues(rule) {
  const checked = rule?.checkedValue !== undefined && String(rule.checkedValue) !== '' ? String(rule.checkedValue) : null;
  const unchecked = rule?.uncheckedValue !== undefined && String(rule.uncheckedValue) !== '' ? String(rule.uncheckedValue) : null;
  return { checked, unchecked };
}
export function checkboxCellState(rule, cell) {
  const { checked, unchecked } = checkboxRuleValues(rule);
  const value = cell?.v;
  if (checked === null && unchecked === null) return value === true;
  if (value === true) return true;
  return checked !== null && String(value ?? '') === checked;
}
export function checkboxCellNextValue(rule, cell) {
  const { checked, unchecked } = checkboxRuleValues(rule);
  const current = checkboxCellState(rule, cell);
  if (checked !== null || unchecked !== null) {
    if (current) return unchecked !== null ? unchecked : false;
    return checked !== null ? checked : true;
  }
  return !current;
}
export function parseValidationOptions(text) {
  if (Array.isArray(text)) return text.map(value => String(value).trim()).filter(Boolean).slice(0, 50);
  const raw = String(text ?? '').replace(/\r?\n/g, ',');
  const rows = parseCsv(raw);
  const values = (rows[0] || []).map(value => value.trim()).filter(Boolean);
  const unique = [];
  for (const value of values) if (!unique.includes(value)) unique.push(value);
  return unique.slice(0, 50);
}
export function dataValidationRuleForCell(sheet, key) {
  const ref = cellRef(key);
  if (!ref) return null;
  for (const rule of sheet?.validations || []) {
    const box = parseRange(rule?.range);
    if (!box) continue;
    if (ref.row >= box.r1 && ref.row <= box.r2 && ref.col >= box.c1 && ref.col <= box.c2) return rule;
  }
  return null;
}
export function validationIssue(rule, raw, evaluated = raw) {
  if (!rule || typeof rule !== 'object') return '';
  const formula = typeof raw === 'string' && raw.startsWith('=');
  const blank = formula
    ? evaluated === '' || evaluated === null || evaluated === undefined
    : raw === '' || raw === null || raw === undefined || (typeof raw === 'string' && raw.trim() === '');
  if (blank && rule.allowBlank !== false) return '';
  const type = rule.type || 'list';
  if (type === 'checkbox') {
    if (blank || typeof raw === 'boolean' || typeof evaluated === 'boolean') return '';
    const { checked, unchecked } = checkboxRuleValues(rule);
    if (checked === null && unchecked === null) return rule.message || 'Use the checkbox to set this cell.';
    const value = String(evaluated ?? raw ?? '');
    if (value === checked || value === unchecked) return '';
    return rule.message || 'Use the checkbox to set this cell.';
  }
  if (type === 'list') {
    const options = Array.isArray(rule.options) ? rule.options.map(String) : parseValidationOptions(rule.options);
    if (!options.length) return '';
    const value = String(evaluated ?? raw ?? '');
    if (options.includes(value) || options.includes(String(raw ?? ''))) return '';
    return rule.message || 'Choose a value from the list.';
  }
  if (type === 'number') {
    const num = Number(evaluated ?? raw);
    if (!Number.isFinite(num)) return rule.message || 'Enter a number.';
    const target = Number(rule.value), second = Number(rule.value2);
    switch (rule.operator || 'greaterThan') {
      case 'greaterThan': return num > target ? '' : rule.message || 'Enter a number greater than the allowed value.';
      case 'greaterThanOrEqual': return num >= target ? '' : rule.message || 'Enter a number greater than or equal to the allowed value.';
      case 'lessThan': return num < target ? '' : rule.message || 'Enter a number less than the allowed value.';
      case 'lessThanOrEqual': return num <= target ? '' : rule.message || 'Enter a number less than or equal to the allowed value.';
      case 'equal': return num === target ? '' : rule.message || 'Enter the allowed number.';
      case 'notEqual': return num !== target ? '' : rule.message || 'Choose a different number.';
      case 'between': return Number.isFinite(second) && num >= Math.min(target, second) && num <= Math.max(target, second) ? '' : rule.message || 'Enter a number within the allowed range.';
      case 'notBetween': return Number.isFinite(second) && (num < Math.min(target, second) || num > Math.max(target, second)) ? '' : rule.message || 'Enter a number outside the allowed range.';
      default: return '';
    }
  }
  if (type === 'date') {
    const date = parseSheetDateValue(evaluated ?? raw);
    if (!date) return rule.message || 'Enter a valid date.';
    const target = parseSheetDateValue(rule.value);
    const second = parseSheetDateValue(rule.value2);
    const valueTime = date.getTime();
    const targetTime = target?.getTime();
    const secondTime = second?.getTime();
    switch (rule.operator || 'greaterThan') {
      case 'greaterThan': return targetTime !== undefined && valueTime > targetTime ? '' : rule.message || 'Enter a date after the allowed date.';
      case 'greaterThanOrEqual': return targetTime !== undefined && valueTime >= targetTime ? '' : rule.message || 'Enter a date on or after the allowed date.';
      case 'lessThan': return targetTime !== undefined && valueTime < targetTime ? '' : rule.message || 'Enter a date before the allowed date.';
      case 'lessThanOrEqual': return targetTime !== undefined && valueTime <= targetTime ? '' : rule.message || 'Enter a date on or before the allowed date.';
      case 'equal': return targetTime !== undefined && valueTime === targetTime ? '' : rule.message || 'Enter the allowed date.';
      case 'notEqual': return targetTime !== undefined && valueTime !== targetTime ? '' : rule.message || 'Choose a different date.';
      case 'between': return targetTime !== undefined && secondTime !== undefined && valueTime >= Math.min(targetTime, secondTime) && valueTime <= Math.max(targetTime, secondTime) ? '' : rule.message || 'Enter a date within the allowed range.';
      case 'notBetween': return targetTime !== undefined && secondTime !== undefined && (valueTime < Math.min(targetTime, secondTime) || valueTime > Math.max(targetTime, secondTime)) ? '' : rule.message || 'Enter a date outside the allowed range.';
      default: return '';
    }
  }
  if (type === 'text') {
    const text = String(evaluated ?? raw ?? '').trim().toLowerCase();
    const criterion = String(rule.value ?? '').trim().toLowerCase();
    switch (rule.operator || 'contains') {
      case 'contains': return text.includes(criterion) ? '' : rule.message || 'Enter text that contains the required words.';
      case 'notContains': return !text.includes(criterion) ? '' : rule.message || 'Enter text that does not contain those words.';
      case 'startsWith': return text.startsWith(criterion) ? '' : rule.message || 'Enter text that starts with the required words.';
      case 'endsWith': return text.endsWith(criterion) ? '' : rule.message || 'Enter text that ends with the required words.';
      case 'equal': return text === criterion ? '' : rule.message || 'Enter the required text.';
      case 'notEqual': return text !== criterion ? '' : rule.message || 'Enter different text.';
      default: return '';
    }
  }
  return '';
}
export function validationIssueForCell(sheet, key, raw, evaluated = raw) {
  const rule = dataValidationRuleForCell(sheet, key);
  if (!rule) return null;
  const message = validationIssue(rule, raw, evaluated);
  return message ? { ruleId: rule.id, message, rule } : null;
}

// ---------------------------------------------------------------------------
// Merged cells
export function normalizeMerges(merges, maxRows = SHEET_MAX_ROWS, maxCols = SHEET_MAX_COLS) {
  const out = [];
  for (const entry of Array.isArray(merges) ? merges : []) {
    const raw = typeof entry === 'string' ? entry : entry?.range;
    const range = normalizeRangeString(raw);
    if (!range || !range.includes(':')) continue;
    const box = parseRange(range);
    if (!box || box.r2 >= maxRows || box.c2 >= maxCols) continue;
    let overlaps = false;
    for (const other of out) {
      const b = parseRange(other);
      if (!(box.r2 < b.r1 || box.r1 > b.r2 || box.c2 < b.c1 || box.c1 > b.c2)) { overlaps = true; break; }
    }
    if (!overlaps) out.push(range);
  }
  return out;
}
export function mergeGridMap(sheet) {
  const maxRows = Math.min(sheet?.rowCount || 60, SHEET_MAX_ROWS), maxCols = Math.min(sheet?.colCount || 12, SHEET_MAX_COLS);
  const anchors = {}, covered = new Map();
  for (const range of normalizeMerges(sheet?.merges, maxRows, maxCols)) {
    const box = parseRange(range);
    if (!box) continue;
    const anchorKey = cellKey(box.r1, box.c1);
    anchors[anchorKey] = { range, rowSpan: box.r2 - box.r1 + 1, colSpan: box.c2 - box.c1 + 1, box };
    for (let r = box.r1; r <= box.r2; r++) for (let c = box.c1; c <= box.c2; c++) {
      if (r === box.r1 && c === box.c1) continue;
      covered.set(cellKey(r, c), anchorKey);
    }
  }
  return { anchors, covered };
}
export function mergedAnchorFor(sheet, key) {
  const ref = cellRef(key);
  if (!ref) return String(key || '');
  const canonical = cellKey(ref.row, ref.col);
  const maxRows = Math.min(sheet?.rowCount || 60, SHEET_MAX_ROWS), maxCols = Math.min(sheet?.colCount || 12, SHEET_MAX_COLS);
  for (const range of normalizeMerges(sheet?.merges, maxRows, maxCols)) {
    const box = parseRange(range);
    if (!box) continue;
    if (ref.row >= box.r1 && ref.row <= box.r2 && ref.col >= box.c1 && ref.col <= box.c2) return cellKey(box.r1, box.c1);
  }
  return canonical;
}
// mode 'all' merges the whole selection; 'rows' merges across each selected row
// (horizontal); 'columns' merges down each selected column (vertical).
export function mergePlan(sheet, anchorKey, focusKey, mode = 'all') {
  const range = normalizeRangeString(rangeLabel(anchorKey, focusKey));
  const box = parseRange(range);
  if (!box || (box.r1 === box.r2 && box.c1 === box.c2)) return { error: 'Select two or more cells to merge.' };
  const maxRows = Math.min(sheet?.rowCount || 60, SHEET_MAX_ROWS), maxCols = Math.min(sheet?.colCount || 12, SHEET_MAX_COLS);
  if (box.r2 >= maxRows || box.c2 >= maxCols) return { error: 'Select two or more cells to merge.' };
  const existing = normalizeMerges(sheet?.merges, maxRows, maxCols);
  const targets = [];
  if (mode === 'rows') {
    if (box.c1 === box.c2) return { error: 'Select two or more columns to merge.' };
    for (let r = box.r1; r <= box.r2; r++) targets.push({ r1: r, r2: r, c1: box.c1, c2: box.c2 });
  } else if (mode === 'columns') {
    if (box.r1 === box.r2) return { error: 'Select two or more rows to merge.' };
    for (let c = box.c1; c <= box.c2; c++) targets.push({ r1: box.r1, r2: box.r2, c1: c, c2: c });
  } else targets.push(box);
  const added = [];
  for (const target of targets) {
    const targetRange = `${cellKey(target.r1, target.c1)}:${cellKey(target.r2, target.c2)}`;
    let same = false;
    for (const other of existing) {
      const b = parseRange(other);
      if (!b) continue;
      if (b.r1 === target.r1 && b.r2 === target.r2 && b.c1 === target.c1 && b.c2 === target.c2) { same = true; break; }
      if (!(target.r2 < b.r1 || target.r1 > b.r2 || target.c2 < b.c1 || target.c1 > b.c2)) return { error: 'Merged cells cannot overlap partially.' };
    }
    if (!same) added.push(targetRange);
  }
  if (targets.length === 1 && added.length === 0) return { merges: existing, merged: range, already: true };
  return { merges: [...existing, ...added], merged: added[0] || range, mergedRanges: added };
}
export function unmergePlan(sheet, key) {
  const anchor = mergedAnchorFor(sheet, key);
  const ref = cellRef(anchor);
  const maxRows = Math.min(sheet?.rowCount || 60, SHEET_MAX_ROWS), maxCols = Math.min(sheet?.colCount || 12, SHEET_MAX_COLS);
  const existing = normalizeMerges(sheet?.merges, maxRows, maxCols);
  const kept = existing.filter(range => {
    const box = parseRange(range);
    return !box || !(ref && ref.row >= box.r1 && ref.row <= box.r2 && ref.col >= box.c1 && ref.col <= box.c2);
  });
  if (!ref || kept.length === existing.length) return { error: 'Select a merged cell to unmerge.' };
  return { merges: kept };
}

// ---------------------------------------------------------------------------
// Frozen panes and status summaries
export function frozenOffsets(sheet, frozenRows, frozenCols, rowCount, colCount) {
  const maxRows = Math.min(sheet?.rowCount || rowCount || 60, SHEET_MAX_ROWS), maxCols = Math.min(sheet?.colCount || colCount || 12, SHEET_MAX_COLS);
  const rows = Math.max(0, Math.min(Number(frozenRows) || 0, maxRows));
  const cols = Math.max(0, Math.min(Number(frozenCols) || 0, maxCols));
  const rowOffsets = [];
  let top = SHEET_COL_HEADER_HEIGHT;
  for (let r = 0; r < rows; r++) { rowOffsets[r] = top; top += rowHeightOf(sheet, r, SHEET_DEFAULT_ROW_HEIGHT); }
  const colOffsets = [];
  let left = SHEET_ROW_HEADER_WIDTH;
  for (let c = 0; c < cols; c++) { colOffsets[c] = left; left += columnWidthOf(sheet, c, SHEET_DEFAULT_COL_WIDTH); }
  return { frozenRows: rows, frozenCols: cols, rowOffsets, colOffsets };
}
export function summarizeSelection(sheet, anchorKey, focusKey, values = {}) {
  const rows = Math.min(sheet?.rowCount || 60, SHEET_MAX_ROWS), cols = Math.min(sheet?.colCount || 12, SHEET_MAX_COLS);
  const keys = rangeCellKeys(anchorKey, focusKey, rows, cols);
  let count = 0, numericCount = 0, sum = 0, min = Infinity, max = -Infinity;
  for (const key of keys) {
    const cell = sheet?.cells?.[key];
    const value = Object.prototype.hasOwnProperty.call(values, key) ? values[key] : cell?.v;
    if (value === null || value === undefined || value === '') continue;
    count += 1;
    if (typeof value === 'number' && Number.isFinite(value)) {
      numericCount += 1; sum += value; min = Math.min(min, value); max = Math.max(max, value);
    }
  }
  return { count, numericCount, sum, average: numericCount ? sum / numericCount : null, min: numericCount ? min : null, max: numericCount ? max : null };
}

// ---------------------------------------------------------------------------
// Find, replace and TSV export
export const FIND_MAX_PATTERN_LENGTH = 200;
const escapeFindLiteral = text => String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Conservative guard against patterns that can backtrack catastrophically in JS.
// Regular expressions here follow a small RE2-like subset: no backreferences,
// no lookaround, no nested quantifiers and no quantified top-level alternation.
function hasUnsafeFindRegex(pattern) {
  if (/\\[1-9]/.test(pattern) || /\\k</.test(pattern)) return true;
  const stack = [{ hasQuantifier: false, hasAlternation: false }];
  const quantifierAt = index => {
    const ch = pattern[index];
    if (ch === '*' || ch === '+' || ch === '?') return { quant: true, next: index + 1 };
    if (ch === '{') {
      const match = /^\{\d+(?:,\d*)?\}/.exec(pattern.slice(index));
      if (match) return { quant: true, next: index + match[0].length };
    }
    return { quant: false, next: index };
  };
  let i = 0, unbounded = 0;
  const countUnbounded = (index, next) => {
    const token = pattern.slice(index, next);
    if (token === '*' || token === '+' || (token.startsWith('{') && /,\s*\}/.test(token))) {
      unbounded += 1;
      if (unbounded > 4) return true;
    }
    return false;
  };
  while (i < pattern.length) {
    const ch = pattern[i];
    if (ch === '\\') { i += 2; continue; }
    if (ch === '[') {
      i += 1;
      if (pattern[i] === '^') i += 1;
      if (pattern[i] === ']') i += 1;
      while (i < pattern.length && pattern[i] !== ']') { if (pattern[i] === '\\') i += 1; i += 1; }
      i += 1; continue;
    }
    if (ch === '(') {
      let start = i + 1;
      if (pattern[start] === '?') {
        if (pattern[start + 1] === ':') start += 2;
        else return true;
      }
      stack.push({ hasQuantifier: false, hasAlternation: false });
      i = start; continue;
    }
    if (ch === '|') { stack[stack.length - 1].hasAlternation = true; i += 1; continue; }
    if (ch === ')') {
      const group = stack.pop();
      if (!stack.length) return true;
      i += 1;
      const q = quantifierAt(i);
      if (q.quant) {
        if (group.hasQuantifier || (group.hasAlternation && (pattern[i] === '+' || pattern[i] === '*'))) return true;
        if (countUnbounded(i, q.next)) return true;
        stack[stack.length - 1].hasQuantifier = true;
        i = q.next;
        if (pattern[i] === '?') i += 1;
      }
      continue;
    }
    const q = quantifierAt(i);
    if (q.quant) {
      if (countUnbounded(i, q.next)) return true;
      stack[stack.length - 1].hasQuantifier = true;
      i = q.next;
      if (pattern[i] === '?') i += 1;
      continue;
    }
    i += 1;
  }
  return stack.length !== 1;
}

// Compile one option set for both find highlighting and replacement.
// Semantics: literal queries search case-insensitively unless matchCase is set;
// wholeCell anchors the query to the entire raw value or display string; regex
// mode accepts a bounded, safe JS regular expression. Replacement always edits
// stored cell content (raw text or formula source), never evaluated results.
export function compileFindMatcher(query, options = {}) {
  const text = String(query ?? '');
  const matchCase = Boolean(options?.matchCase);
  const wholeCell = Boolean(options?.wholeCell);
  const regex = Boolean(options?.regex);
  if (!text) return { ok: false, empty: true, error: '', regex, wholeCell, matchCase };
  if (text.length > FIND_MAX_PATTERN_LENGTH) {
    return { ok: false, empty: false, error: 'Search pattern is too long.', regex, wholeCell, matchCase };
  }
  if (regex) {
    try {
      // Syntax errors are reported as invalid before the complexity guard runs.
      new RegExp(text, matchCase ? '' : 'i');
    } catch {
      return { ok: false, empty: false, error: 'Invalid regular expression.', regex, wholeCell, matchCase };
    }
    if (hasUnsafeFindRegex(text)) {
      return { ok: false, empty: false, error: 'This regular expression is too complex to run safely.', regex, wholeCell, matchCase };
    }
  }
  let source = regex ? text : escapeFindLiteral(text);
  if (wholeCell) source = `^(?:${source})$`;
  try {
    new RegExp(source, matchCase ? '' : 'i');
  } catch {
    return { ok: false, empty: false, error: 'Invalid regular expression.', regex, wholeCell, matchCase };
  }
  const build = global => new RegExp(source, (matchCase ? '' : 'i') + (global ? 'g' : ''));
  return {
    ok: true, empty: false, error: '', regex, wholeCell, matchCase, source,
    test(value) { return build(false).test(String(value ?? '')); },
    replace(value, replacement, global = true) {
      const input = String(value ?? '');
      const textReplacement = String(replacement ?? '');
      if (!regex) return input.replace(build(global), () => textReplacement);
      return input.replace(build(global), textReplacement);
    },
    count(value) {
      const re = build(true);
      const input = String(value ?? '');
      let count = 0, match;
      while ((match = re.exec(input))) {
        count += 1;
        if (match[0] === '') re.lastIndex += 1;
        if (count > 1000) break;
      }
      return count;
    },
  };
}

export function findCellMatches(sheet, values, query, locale = 'en', options = {}) {
  const matcher = compileFindMatcher(query, options);
  if (!matcher.ok) return [];
  const rows = Math.min(sheet?.rowCount || 60, SHEET_MAX_ROWS), cols = Math.min(sheet?.colCount || 12, SHEET_MAX_COLS);
  const lookup = values && typeof values === 'object' ? values : {};
  const matches = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const key = cellKey(r, c), cell = sheet?.cells?.[key];
    const hasValue = Object.prototype.hasOwnProperty.call(lookup, key);
    if (!cell && !hasValue) continue;
    const raw = rawOf(cell);
    const value = hasValue ? lookup[key] : cell?.v;
    const display = formatCellValue(value ?? '', cell || {}, locale);
    if (raw === '' && display === '') continue;
    if (matcher.test(raw) || matcher.test(display)) matches.push({ key, raw, display });
  }
  return matches;
}

export function findWorkbookMatches(sheets, values, query, locale = 'en', options = {}) {
  const matcher = compileFindMatcher(query, options);
  if (!matcher.ok) return [];
  const list = Array.isArray(sheets) ? sheets : [];
  const scope = options?.scope === 'workbook' ? 'workbook' : 'sheet';
  const targets = scope === 'workbook' ? list : list.filter(sheet => sheet && sheet.id === options?.sheetId);
  const out = [];
  for (const sheet of targets) {
    const sheetValues = values && typeof values === 'object' ? values[sheet.id] || {} : {};
    for (const match of findCellMatches(sheet, sheetValues, query, locale, options)) {
      out.push({ ...match, sheetId: sheet.id, sheetName: sheet.name || '' });
    }
  }
  return out;
}

export function replaceInRaw(raw, query, replacement, matchCase = false, options = {}) {
  const settings = matchCase && typeof matchCase === 'object' ? matchCase : (options || {});
  const caseSensitive = typeof matchCase === 'boolean' ? matchCase : Boolean(settings.matchCase);
  const matcher = compileFindMatcher(query, { matchCase: caseSensitive, wholeCell: Boolean(settings.wholeCell), regex: Boolean(settings.regex) });
  if (!matcher.ok) return String(raw ?? '');
  return matcher.replace(raw, replacement, true);
}

// Replace stored cell content for the provided find matches across sheets.
// Styles stay on the cell, formulas are rewritten as formula source, and a
// match that only hit an evaluated display value is skipped and reported.
export function replaceWorkbookMatches(sheets, matches, query, replacement, options = {}) {
  const sourceSheets = Array.isArray(sheets) ? sheets : [];
  const matcher = compileFindMatcher(query, options);
  const list = Array.isArray(matches) ? matches : [];
  if (!matcher.ok || !list.length) return { sheets: sourceSheets, changed: 0, occurrences: 0, skipped: 0, changedMatches: [] };
  const bySheet = new Map();
  for (const match of list) {
    if (!match || !match.sheetId || !match.key) continue;
    if (!bySheet.has(match.sheetId)) bySheet.set(match.sheetId, []);
    bySheet.get(match.sheetId).push(match);
  }
  let changed = 0, occurrences = 0, skipped = 0;
  const changedMatches = [];
  const nextSheets = sourceSheets.map(sheet => {
    const sheetMatches = bySheet.get(sheet?.id);
    if (!sheetMatches) return sheet;
    const cells = { ...(sheet.cells || {}) };
    let sheetChanged = false;
    for (const match of sheetMatches) {
      const existing = cells[match.key] || null;
      const current = rawOf(existing);
      const nextRaw = matcher.replace(current, replacement, true);
      if (nextRaw === current) { skipped += 1; continue; }
      const count = Math.max(1, matcher.count(current));
      const nextCell = cellWithRaw(existing, nextRaw);
      if (!nextRaw && !Object.keys(nextCell).length) delete cells[match.key]; else cells[match.key] = nextCell;
      changed += 1; occurrences += count; sheetChanged = true;
      changedMatches.push({ sheetId: sheet.id, key: match.key, raw: nextRaw });
    }
    return sheetChanged ? { ...sheet, cells } : sheet;
  });
  return { sheets: nextSheets, changed, occurrences, skipped, changedMatches };
}
export function tsvEscape(value) {
  const text = value === null || value === undefined ? '' : String(value);
  return /[\t\n\r"]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
}
export function tsvRowsFromSheet(sheet, values = {}, limitRows = SHEET_MAX_ROWS, limitCols = SHEET_MAX_COLS, locale = 'en') {
  const table = trimmedSheetTable(sheet, values, limitRows, limitCols, locale);
  if (!table.length) return '';
  const lines = table.map(row => row.map(({ raw, display }) => {
    const data = typeof raw === 'boolean' ? (raw ? 'TRUE' : 'FALSE') : display;
    return tsvEscape(data);
  }).join('\t'));
  return lines.join('\r\n') + '\r\n';
}

// ---------------------------------------------------------------------------
// Structural edits with formula, merge and rule reference shifting.
const FORMULA_REFERENCE = /^(\$?)([A-Za-z]{1,3})(\$?)([1-9][0-9]{0,4})(?::(\$?)([A-Za-z]{1,3})(\$?)([1-9][0-9]{0,4}))?/;
function shiftBounds(lo, hi, index, mode) {
  if (mode === 'insert') {
    if (lo >= index) return [lo + 1, hi + 1];
    if (hi >= index) return [lo, hi + 1];
    return [lo, hi];
  }
  if (hi < index) return [lo, hi];
  const nextLo = lo > index ? lo - 1 : lo;
  const nextHi = hi - 1;
  if (nextLo > nextHi) return null;
  return [nextLo, nextHi];
}
function transformCoordinate(lo, hi, index, mode, single) {
  if (single) {
    if (mode === 'insert') {
      const next = lo >= index ? lo + 1 : lo;
      return [next, next];
    }
    if (lo === index) return null;
    const next = lo > index ? lo - 1 : lo;
    return [next, next];
  }
  return shiftBounds(lo, hi, index, mode);
}
export function transformFormulaReferences(formula, axis, index, mode) {
  const source = String(formula || '');
  if (!source.startsWith('=') || !['row', 'col'].includes(axis) || !['insert', 'delete'].includes(mode)) return source;
  const at = Math.max(0, Number(index) || 0);
  let out = '', i = 0;
  while (i < source.length) {
    const ch = source[i];
    if (ch === '"') {
      let j = i + 1;
      while (j < source.length) {
        if (source[j] === '"') { if (source[j + 1] === '"') { j += 2; continue; } j += 1; break; }
        j += 1;
      }
      out += source.slice(i, j); i = j; continue;
    }
    if (ch === "'") {
      let j = i + 1;
      while (j < source.length) {
        if (source[j] === "'") { if (source[j + 1] === "'") { j += 2; continue; } j += 1; break; }
        j += 1;
      }
      out += source.slice(i, j); i = j; continue;
    }
    if ((ch === '$' || /[A-Za-z]/.test(ch)) && !(i > 0 && /[A-Za-z0-9_.]/.test(source[i - 1]))) {
      const rest = source.slice(i);
      const match = FORMULA_REFERENCE.exec(rest);
      const tail = match ? rest.slice(match[0].length) : '';
      if (match && !/^[A-Za-z0-9_(!]/.test(tail)) {
        const startCol = colIndex(match[2]), startRow = Number(match[4]) - 1;
        const hasRange = Boolean(match[6]);
        const endCol = hasRange ? colIndex(match[6]) : startCol;
        const endRow = hasRange ? Number(match[8]) - 1 : startRow;
        const colLo = Math.min(startCol, endCol), colHi = Math.max(startCol, endCol);
        const rowLo = Math.min(startRow, endRow), rowHi = Math.max(startRow, endRow);
        const isSingle = !hasRange;
        const nextRows = axis === 'row' ? transformCoordinate(rowLo, rowHi, at, mode, isSingle) : [rowLo, rowHi];
        const nextCols = axis === 'col' ? transformCoordinate(colLo, colHi, at, mode, isSingle) : [colLo, colHi];
        if (!nextRows || !nextCols) {
          out += '#REF!'; i += match[0].length; continue;
        }
        const startKey = `${match[1]}${colName(nextCols[0])}${match[3]}${nextRows[0] + 1}`;
        if (!hasRange) out += startKey;
        else out += `${startKey}:${match[5]}${colName(nextCols[1])}${match[7]}${nextRows[1] + 1}`;
        i += match[0].length; continue;
      }
      if (match) { out += match[0]; i += match[0].length; continue; }
      const word = /^[A-Za-z0-9_.]+/.exec(rest);
      if (word) { out += word[0]; i += word[0].length; continue; }
    }
    out += ch; i += 1;
  }
  return out;
}
export function transformRangeString(range, axis, index, mode) {
  const parts = String(range || '').trim().toUpperCase().split(':');
  const start = cellRef(parts[0] || ''), end = cellRef(parts[1] || parts[0] || '');
  if (!start || !end) return '';
  const at = Math.max(0, Number(index) || 0);
  const single = parts.length < 2 || (start.col === end.col && start.row === end.row);
  const rowLo = Math.min(start.row, end.row), rowHi = Math.max(start.row, end.row);
  const colLo = Math.min(start.col, end.col), colHi = Math.max(start.col, end.col);
  let rows = [rowLo, rowHi], cols = [colLo, colHi];
  if (axis === 'row') {
    const next = transformCoordinate(rowLo, rowHi, at, mode, single);
    if (!next) return '';
    rows = next;
  } else {
    const next = transformCoordinate(colLo, colHi, at, mode, single);
    if (!next) return '';
    cols = next;
  }
  const first = cellKey(rows[0], cols[0]);
  if (single) return first;
  return `${first}:${cellKey(rows[1], cols[1])}`;
}
function transformCellFormulas(cells, axis, index, mode) {
  const out = {};
  for (const [key, cell] of Object.entries(cells || {})) {
    out[key] = cell && typeof cell.f === 'string'
      ? { ...cell, f: transformFormulaReferences(cell.f, axis, index, mode) }
      : cell;
  }
  return out;
}
function transformRangeRules(rules, axis, index, mode) {
  if (!Array.isArray(rules)) return rules;
  const out = [];
  for (const rule of rules) {
    const nextRange = transformRangeString(rule?.range, axis, index, mode);
    if (nextRange) out.push({ ...rule, range: nextRange });
  }
  return out;
}
function transformCharts(charts, axis, index, mode) {
  if (!Array.isArray(charts)) return charts;
  const out = [];
  for (const chart of charts) {
    const nextRange = transformRangeString(chart?.range, axis, index, mode);
    if (nextRange) out.push({ ...chart, range: nextRange });
  }
  return out;
}
function optionalValue(target, key, value) {
  if (Array.isArray(value) ? value.length : value && Object.keys(value).length) target[key] = value;
  else delete target[key];
  return target;
}
export function insertSheetRow(sheet, index) {
  const maxRows = Math.min(sheet?.rowCount || 60, SHEET_MAX_ROWS);
  const at = Math.max(0, Math.min(maxRows, Number(index) || 0));
  const nextRowCount = Math.min(1000, Math.max(sheet?.rowCount || 60, maxRows + 1));
  const cells = {};
  for (const [key, cell] of Object.entries(sheet?.cells || {})) {
    const ref = cellRef(key);
    if (!ref) { cells[key] = cell; continue; }
    const row = ref.row >= at ? ref.row + 1 : ref.row;
    if (row > 99999) continue;
    const nextKey = cellKey(row, ref.col);
    cells[nextKey] = cell && typeof cell.f === 'string' ? { ...cell, f: transformFormulaReferences(cell.f, 'row', at, 'insert') } : cell;
  }
  const rowHeights = {};
  for (const [key, height] of Object.entries(sheet?.rowHeights || {})) {
    const rowNumber = Number(key);
    if (!Number.isInteger(rowNumber) || rowNumber < 1) continue;
    const nextNumber = (rowNumber - 1) >= at ? rowNumber + 1 : rowNumber;
    rowHeights[String(nextNumber)] = height;
  }
  const next = { ...sheet, rowCount: nextRowCount, cells };
  optionalValue(next, 'rowHeights', rowHeights);
  optionalValue(next, 'merges', transformRangeRules((sheet?.merges || []).map(range => ({ range })), 'row', at, 'insert').map(rule => rule.range));
  optionalValue(next, 'conditionalFormats', transformRangeRules(sheet?.conditionalFormats, 'row', at, 'insert'));
  optionalValue(next, 'validations', transformRangeRules(sheet?.validations, 'row', at, 'insert'));
  optionalValue(next, 'charts', transformCharts(sheet?.charts, 'row', at, 'insert'));
  return next;
}
export function deleteSheetRow(sheet, index) {
  const maxRows = Math.min(sheet?.rowCount || 60, SHEET_MAX_ROWS);
  const at = Math.max(0, Math.min(maxRows - 1, Number(index) || 0));
  const cells = {};
  for (const [key, cell] of Object.entries(sheet?.cells || {})) {
    const ref = cellRef(key);
    if (!ref) { cells[key] = cell; continue; }
    if (ref.row === at) continue;
    const row = ref.row > at ? ref.row - 1 : ref.row;
    const nextKey = cellKey(row, ref.col);
    cells[nextKey] = cell && typeof cell.f === 'string' ? { ...cell, f: transformFormulaReferences(cell.f, 'row', at, 'delete') } : cell;
  }
  const rowHeights = {};
  for (const [key, height] of Object.entries(sheet?.rowHeights || {})) {
    const rowNumber = Number(key);
    if (!Number.isInteger(rowNumber) || rowNumber < 1) continue;
    const rowIndex = rowNumber - 1;
    if (rowIndex === at) continue;
    rowHeights[String(rowIndex > at ? rowNumber - 1 : rowNumber)] = height;
  }
  const next = { ...sheet, cells };
  optionalValue(next, 'rowHeights', rowHeights);
  optionalValue(next, 'merges', transformRangeRules((sheet?.merges || []).map(range => ({ range })), 'row', at, 'delete').map(rule => rule.range));
  optionalValue(next, 'conditionalFormats', transformRangeRules(sheet?.conditionalFormats, 'row', at, 'delete'));
  optionalValue(next, 'validations', transformRangeRules(sheet?.validations, 'row', at, 'delete'));
  optionalValue(next, 'charts', transformCharts(sheet?.charts, 'row', at, 'delete'));
  return next;
}
export function insertSheetColumn(sheet, index) {
  const maxCols = Math.min(sheet?.colCount || 12, SHEET_MAX_COLS);
  const at = Math.max(0, Math.min(maxCols, Number(index) || 0));
  const nextColCount = Math.min(1000, Math.max(sheet?.colCount || 12, maxCols + 1));
  const cells = {};
  for (const [key, cell] of Object.entries(sheet?.cells || {})) {
    const ref = cellRef(key);
    if (!ref) { cells[key] = cell; continue; }
    const col = ref.col >= at ? ref.col + 1 : ref.col;
    if (col > 16383) continue;
    const nextKey = cellKey(ref.row, col);
    cells[nextKey] = cell && typeof cell.f === 'string' ? { ...cell, f: transformFormulaReferences(cell.f, 'col', at, 'insert') } : cell;
  }
  const columnWidths = {};
  for (const [letter, width] of Object.entries(sheet?.columnWidths || {})) {
    const ref = cellRef(letter + '1');
    if (!ref) continue;
    const nextCol = ref.col >= at ? ref.col + 1 : ref.col;
    columnWidths[colName(nextCol)] = width;
  }
  const next = { ...sheet, colCount: nextColCount, cells };
  optionalValue(next, 'columnWidths', columnWidths);
  optionalValue(next, 'merges', transformRangeRules((sheet?.merges || []).map(range => ({ range })), 'col', at, 'insert').map(rule => rule.range));
  optionalValue(next, 'conditionalFormats', transformRangeRules(sheet?.conditionalFormats, 'col', at, 'insert'));
  optionalValue(next, 'validations', transformRangeRules(sheet?.validations, 'col', at, 'insert'));
  optionalValue(next, 'charts', transformCharts(sheet?.charts, 'col', at, 'insert'));
  if (sheet?.filter) {
    next.filter = { ...sheet.filter, col: sheet.filter.col >= at ? sheet.filter.col + 1 : sheet.filter.col };
  }
  return next;
}
export function deleteSheetColumn(sheet, index) {
  const maxCols = Math.min(sheet?.colCount || 12, SHEET_MAX_COLS);
  const at = Math.max(0, Math.min(maxCols - 1, Number(index) || 0));
  const cells = {};
  for (const [key, cell] of Object.entries(sheet?.cells || {})) {
    const ref = cellRef(key);
    if (!ref) { cells[key] = cell; continue; }
    if (ref.col === at) continue;
    const col = ref.col > at ? ref.col - 1 : ref.col;
    const nextKey = cellKey(ref.row, col);
    cells[nextKey] = cell && typeof cell.f === 'string' ? { ...cell, f: transformFormulaReferences(cell.f, 'col', at, 'delete') } : cell;
  }
  const columnWidths = {};
  for (const [letter, width] of Object.entries(sheet?.columnWidths || {})) {
    const ref = cellRef(letter + '1');
    if (!ref || ref.col === at) continue;
    columnWidths[colName(ref.col > at ? ref.col - 1 : ref.col)] = width;
  }
  const next = { ...sheet, cells };
  optionalValue(next, 'columnWidths', columnWidths);
  optionalValue(next, 'merges', transformRangeRules((sheet?.merges || []).map(range => ({ range })), 'col', at, 'delete').map(rule => rule.range));
  optionalValue(next, 'conditionalFormats', transformRangeRules(sheet?.conditionalFormats, 'col', at, 'delete'));
  optionalValue(next, 'validations', transformRangeRules(sheet?.validations, 'col', at, 'delete'));
  optionalValue(next, 'charts', transformCharts(sheet?.charts, 'col', at, 'delete'));
  if (sheet?.filter) {
    if (sheet.filter.col === at) delete next.filter;
    else if (sheet.filter.col > at) next.filter = { ...sheet.filter, col: sheet.filter.col - 1 };
  }
  return next;
}

// ---------------------------------------------------------------------------
// Google-style editor helpers: tool finder, name box, filter menu and fill handle.

// Flatten nested menu definitions into searchable commands for the Menus (tool finder) pill.
export function flattenMenuEntries(menus, t = key => key) {
  const out = [];
  const walk = (items, path) => {
    for (const item of Array.isArray(items) ? items : []) {
      if (!item || item.type === 'separator') continue;
      const label = t(item.label, item.labelReplacements || {});
      if (Array.isArray(item.items)) { walk(item.items, [...path, label]); continue; }
      if (typeof item.onSelect !== 'function') continue;
      out.push({ id: item.id || [...path, label].join('/'), label, path: path.join(' › '), disabled: Boolean(item.disabled), onSelect: item.onSelect });
    }
  };
  for (const menu of Array.isArray(menus) ? menus : []) walk(menu.items, [t(menu.label)]);
  return out;
}
export function searchMenuEntries(entries, query, limit = 8) {
  const words = String(query || '').toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const out = [];
  for (const entry of Array.isArray(entries) ? entries : []) {
    const haystack = `${entry.label || ''} ${entry.path || ''}`.toLowerCase();
    if (words.every(word => haystack.includes(word))) { out.push(entry); if (out.length >= limit) break; }
  }
  return out;
}

// Resolve what the user typed in the name box: a named range or an A1 / A1:B5 (optionally Sheet!A1) range.
// Filter-by-condition helpers shared by the grid and tests. A persisted filter
// is { col, value, op? }; legacy filters omit op and compare displayed values.
export function filterMatchesCell(filter, value, cell = {}, locale = 'en') {
  if (!filter) return true;
  const op = filter.op || 'equal';
  const raw = value ?? cell?.v ?? '';
  const display = String(formatCellValue(raw, cell, locale));
  const rawText = String(raw ?? '');
  const target = String(filter.value ?? '');
  const blank = raw === '' || raw === null || raw === undefined;
  if (op === 'empty') return blank;
  if (op === 'notEmpty') return !blank;
  if (blank) return false;
  if (op === 'equal') return display === target || rawText === target;
  if (op === 'notEqual') return display !== target && rawText !== target;
  if (op === 'contains') return display.toLowerCase().includes(target.toLowerCase()) || rawText.toLowerCase().includes(target.toLowerCase());
  if (op === 'notContains') return !display.toLowerCase().includes(target.toLowerCase()) && !rawText.toLowerCase().includes(target.toLowerCase());
  if (op === 'startsWith') return display.toLowerCase().startsWith(target.toLowerCase()) || rawText.toLowerCase().startsWith(target.toLowerCase());
  if (op === 'endsWith') return display.toLowerCase().endsWith(target.toLowerCase()) || rawText.toLowerCase().endsWith(target.toLowerCase());
  const numeric = Number(raw), targetNumber = Number(target);
  if (target === '' || !Number.isFinite(numeric) || !Number.isFinite(targetNumber)) return false;
  if (op === 'greaterThan') return numeric > targetNumber;
  if (op === 'greaterThanOrEqual') return numeric >= targetNumber;
  if (op === 'lessThan') return numeric < targetNumber;
  if (op === 'lessThanOrEqual') return numeric <= targetNumber;
  if (op === 'between') {
    const second = Number(filter.value2);
    if (!Number.isFinite(second)) return false;
    return numeric >= Math.min(targetNumber, second) && numeric <= Math.max(targetNumber, second);
  }
  return true;
}
export function visibleRowIndicesForSheet(sheet, values = {}, locale = 'en') {
  const rows = Math.min(sheet?.rowCount || 60, SHEET_MAX_ROWS);
  const headerRows = Math.max(1, sheet?.frozenRows || 0);
  const filter = sheet?.filter;
  const out = [];
  for (let r = 0; r < rows; r += 1) {
    if (filter && r >= headerRows) {
      const key = cellKey(r, filter.col);
      const cell = sheet?.cells?.[key];
      const value = Object.prototype.hasOwnProperty.call(values, key) ? values[key] : cell?.v ?? cell?.f ?? '';
      if (!filterMatchesCell(filter, value, cell, locale)) continue;
    }
    out.push(r);
  }
  return out;
}

// Sort a selected range in place (Google Data > Sort range). Cells outside
// the range columns stay untouched; header rows stay pinned.
export function sortSheetRange(sheet, anchorKey, focusKey, options = {}) {
  const box = selectionBox(anchorKey, focusKey);
  if (!box) return { error: 'Select a range with at least two rows to sort.' };
  const hasHeaderRow = options.hasHeaderRow !== false;
  const startRow = box.r1 + (hasHeaderRow ? 1 : 0);
  if (box.r1 === box.r2 || startRow > box.r2) return { error: 'Select a range with at least two rows to sort.' };
  const sortCol = Math.max(box.c1, Math.min(box.c2, Number.isInteger(options.column) ? options.column : box.c1));
  const direction = options.direction === 'desc' ? 'desc' : 'asc';
  const locale = options.locale || 'en';
  const values = options.values || {};
  const cells = { ...(sheet?.cells || {}) };
  const maxCol = Math.min(sheet?.colCount || 12, SHEET_MAX_COLS);
  const columnIndex = sortCol > box.c2 ? box.c1 : sortCol;
  const rows = [];
  for (let r = startRow; r <= box.r2; r += 1) {
    const rowCells = [];
    for (let c = box.c1; c <= Math.min(box.c2, maxCol - 1); c += 1) rowCells.push({ ...(cells[cellKey(r, c)] || {}) });
    rows.push({ r, rowCells });
  }
  rows.sort((a, b) => {
    const index = columnIndex - box.c1;
    const keyA = cellKey(a.r, columnIndex), keyB = cellKey(b.r, columnIndex);
    const va = values[keyA] ?? a.rowCells[index]?.v ?? a.rowCells[index]?.f ?? '';
    const vb = values[keyB] ?? b.rowCells[index]?.v ?? b.rowCells[index]?.f ?? '';
    const na = Number(va), nb = Number(vb);
    let cmp;
    if (String(va).trim() !== '' && String(vb).trim() !== '' && Number.isFinite(na) && Number.isFinite(nb)) cmp = na - nb;
    else if (String(va).trim() === '') cmp = String(vb).trim() === '' ? 0 : 1;
    else if (String(vb).trim() === '') cmp = -1;
    else cmp = String(va).localeCompare(String(vb), locale, { numeric: true });
    return direction === 'desc' ? -cmp : cmp;
  });
  for (let r = startRow; r <= box.r2; r += 1) for (let c = box.c1; c <= Math.min(box.c2, maxCol - 1); c += 1) delete cells[cellKey(r, c)];
  rows.forEach(({ rowCells }, index) => rowCells.forEach((cell, offset) => {
    if (Object.keys(cell).length) cells[cellKey(startRow + index, box.c1 + offset)] = cell;
  }));
  return { cells, range: normalizeRangeString(`${cellKey(box.r1, box.c1)}:${cellKey(box.r2, Math.min(box.c2, maxCol - 1))}`) };
}

// Printable HTML used by print preview and the print frame.
export function buildSheetPrintHtml({ title = '', sheet, values = {}, locale = 'en', options = {} }) {
  const table = options.selectionOnly && options.box
    ? trimmedSheetTable({ ...sheet, rowCount: options.box.r2 + 1, colCount: options.box.c2 + 1 }, values, SHEET_MAX_ROWS, SHEET_MAX_COLS, locale)
      .slice(options.box.r1, options.box.r2 + 1)
      .map(row => row.slice(options.box.c1, options.box.c2 + 1))
    : trimmedSheetTable(sheet, values, SHEET_MAX_ROWS, SHEET_MAX_COLS, locale);
  const esc = text => String(text ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const borderCss = borders => {
    if (!borders) return '';
    const map = { solid: 'solid', dashed: 'dashed', dotted: 'dotted', double: 'double' };
    return Object.entries(borders).map(([side, spec]) => `border-${side}:${spec.width}px ${map[spec.style] || 'solid'} ${spec.color}`).join(';');
  };
  const rowsHtml = table.map(row => `<tr>${row.map(({ cell, display }) => {
    const style = [
      cell?.bold ? 'font-weight:600' : '', cell?.italic ? 'font-style:italic' : '',
      cell?.underline ? 'text-decoration:underline' : '', cell?.strikethrough ? 'text-decoration:line-through' : '',
      cell?.color ? `color:${cell.color}` : '', cell?.fill ? `background:${cell.fill}` : '',
      cell?.fontFamily ? `font-family:${cell.fontFamily}` : '', cell?.fontSize ? `font-size:${cell.fontSize}pt` : '',
      cell?.align ? `text-align:${cell.align}` : '', cell?.verticalAlign ? `vertical-align:${cell.verticalAlign === 'middle' ? 'middle' : cell.verticalAlign}` : '',
      cell?.textWrap === 'wrap' ? 'white-space:pre-wrap' : 'white-space:nowrap',
      borderCss(cell?.borders),
    ].filter(Boolean).join(';');
    const safeLink = cell?.link ? safeSheetLink(cell.link) : '';
    const content = safeLink ? `<a href="${esc(safeLink)}" rel="noopener noreferrer">${esc(display)}</a>` : esc(display);
    return `<td style="${esc(style)}">${content}</td>`;
  }).join('')}</tr>`).join('');
  const gridlines = options.gridlines === false ? 'border:0' : 'border:1px solid #c7c7c7';
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>
    @page { size: ${options.landscape ? 'landscape' : 'portrait'}; margin: 12mm; }
    body { font-family: Arial, sans-serif; font-size: 10pt; color: #202124; margin: 0; }
    h1 { font-size: 14pt; margin: 0 0 8px; }
    table { border-collapse: collapse; width: 100%; table-layout: auto; }
    td { padding: 3px 5px; ${gridlines}; vertical-align: middle; }
    @media print { h1 { display: none; } }
  </style></head><body>${title ? `<h1>${esc(title)}</h1>` : ''}<table><tbody>${rowsHtml}</tbody></table></body></html>`;
}

// ---------------------------------------------------------------------------
// Pure-JS XLSX and ODS downloads (stored ZIP container, no paid dependencies).
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();
export function crc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
const textEncoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;
function encodeUtf8(text) {
  if (textEncoder) return textEncoder.encode(text);
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i) & 0xff;
  return out;
}
export function zipStore(entries) {
  const files = (entries || []).map(entry => {
    const payload = entry.data !== undefined ? entry.data : entry.xml;
    return {
      name: String(entry.name),
      data: typeof payload === 'string' ? encodeUtf8(payload) : new Uint8Array(payload || []),
    };
  });
  const nameBytes = files.map(file => encodeUtf8(file.name));
  const crcs = files.map(file => crc32(file.data));
  const localSize = files.reduce((sum, file, index) => sum + 30 + nameBytes[index].length + file.data.length, 0);
  const centralSize = files.reduce((sum, file, index) => sum + 46 + nameBytes[index].length, 0);
  const total = localSize + centralSize + 22;
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  const dosDate = ((2026 - 1980) << 9) | (1 << 5) | 1;
  let offset = 0;
  const writeU16 = value => { view.setUint16(offset, value, true); offset += 2; };
  const writeU32 = value => { view.setUint32(offset, value >>> 0, true); offset += 4; };
  const offsets = [];
  files.forEach((file, index) => {
    offsets.push(offset);
    writeU32(0x04034b50); writeU16(20); writeU16(0x0800); writeU16(0); writeU16(0); writeU16(dosDate);
    writeU32(crcs[index]); writeU32(file.data.length); writeU32(file.data.length);
    writeU16(nameBytes[index].length); writeU16(0);
    out.set(nameBytes[index], offset); offset += nameBytes[index].length;
    out.set(file.data, offset); offset += file.data.length;
  });
  const centralStart = offset;
  files.forEach((file, index) => {
    writeU32(0x02014b50); writeU16(20); writeU16(20); writeU16(0x0800); writeU16(0); writeU16(0); writeU16(dosDate);
    writeU32(crcs[index]); writeU32(file.data.length); writeU32(file.data.length);
    writeU16(nameBytes[index].length); writeU16(0); writeU16(0); writeU16(0); writeU16(0);
    writeU32(0); writeU32(offsets[index]);
    out.set(nameBytes[index], offset); offset += nameBytes[index].length;
  });
  writeU32(0x06054b50); writeU16(0); writeU16(0); writeU16(files.length); writeU16(files.length);
  writeU32(offset - centralStart); writeU32(centralStart); writeU16(0);
  return out;
}
const xmlEscape = value => String(value ?? '')
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

function excelNumberFormatForCell(cell) {
  const format = cell?.numberFormat || 'general';
  const digits = Number.isInteger(cell?.decimals) ? Math.max(0, Math.min(4, cell.decimals)) : format === 'percent' ? 0 : 2;
  if (format === 'general') return { id: 0, code: null };
  if (format === 'number') return { id: null, code: digits === 0 ? '#,##0' : `#,##0.${'0'.repeat(digits)}` };
  if (format === 'percent') return { id: null, code: digits === 0 ? '0%' : `0.${'0'.repeat(digits)}%` };
  if (format === 'currency') return { id: null, code: digits === 0 ? '"$"#,##0' : `"$"#,##0.${'0'.repeat(digits)}` };
  if (format === 'scientific') return { id: null, code: `0.${'0'.repeat(digits)}E+00` };
  if (format === 'date') return { id: null, code: 'yyyy-mm-dd' };
  if (format === 'time') return { id: null, code: 'hh:mm:ss' };
  if (format === 'datetime') return { id: null, code: 'yyyy-mm-dd hh:mm:ss' };
  if (format === 'text') return { id: 49, code: null };
  if (format === 'custom') {
    const pattern = String(cell?.numberPattern || '').trim();
    return pattern ? { id: null, code: pattern.slice(0, 120) } : { id: 0, code: null };
  }
  return { id: 0, code: null };
}
function excelBorderStyle(style, width) {
  if (style === 'double') return 'double';
  if (style === 'dashed') return width >= 2 ? 'mediumDashed' : 'dashed';
  if (style === 'dotted') return 'dotted';
  return width >= 3 ? 'thick' : width === 2 ? 'medium' : 'thin';
}
function columnNameFromIndex(index) {
  let value = index + 1, out = '';
  while (value > 0) { const rem = (value - 1) % 26; out = String.fromCharCode(65 + rem) + out; value = Math.floor((value - 1) / 26); }
  return out;
}
function sheetCellEntries(sheet, evaluated = {}) {
  const keys = new Set();
  for (const [key, cell] of Object.entries(sheet?.cells || {})) if (cell && typeof cell === 'object' && Object.keys(cell).length) keys.add(key.toUpperCase());
  for (const key of Object.keys(evaluated || {})) if (cellRef(key)) keys.add(key.toUpperCase());
  return [...keys].map(key => ({ key, ref: cellRef(key) })).filter(entry => entry.ref).sort((a, b) => a.ref.row - b.ref.row || a.ref.col - b.ref.col);
}

export function buildXlsxWorkbook(workbook, evaluatedValues = {}) {
  const sheets = Array.isArray(workbook?.sheets) && workbook.sheets.length ? workbook.sheets : [{ id: 'sheet-1', name: 'Sheet 1', cells: {} }];
  const fonts = [{ bold: false, italic: false, underline: false, strike: false, color: null, family: null, size: null }];
  const fills = [null, 'gray125'];
  const borders = [null];
  const numFmts = new Map();
  const xfs = [{ font: 0, fill: 0, border: 0, numFmtId: 0, align: null }];
  const xfIndex = new Map([['{}', 0]]);
  const intern = (list, value, keyOf) => {
    const key = keyOf(value);
    const found = list.findIndex(entry => entry !== null && entry !== undefined && keyOf(entry) === key);
    if (found >= 0) return found;
    list.push(value); return list.length - 1;
  };
  let numFmtNext = 164;
  function styleIndexFor(cell) {
    if (!cell) return 0;
    const fmt = excelNumberFormatForCell(cell);
    let numFmtId = fmt.id;
    if (numFmtId === null) {
      if (!numFmts.has(fmt.code)) numFmts.set(fmt.code, numFmtNext++);
      numFmtId = numFmts.get(fmt.code);
    }
    const font = {
      bold: cell.bold === true, italic: cell.italic === true, underline: cell.underline === true, strike: cell.strikethrough === true,
      color: cell.color || null, family: cell.fontFamily || null, size: cell.fontSize || null,
    };
    const fontId = intern(fonts, font, value => JSON.stringify(value));
    const fillId = cell.fill ? intern(fills, cell.fill, value => String(value)) : (() => { const idx = fills.indexOf(cell.fill || null); return idx >= 0 ? idx : 0; })();
    const borderId = cell.borders ? intern(borders, cell.borders, value => JSON.stringify(value)) : 0;
    const align = (cell.align && cell.align !== 'left') || (cell.verticalAlign && cell.verticalAlign !== 'middle') || (cell.textWrap && cell.textWrap !== 'overflow')
      ? { h: cell.align || null, v: cell.verticalAlign || null, wrap: cell.textWrap === 'wrap' }
      : null;
    const key = JSON.stringify({ fontId, fillId: cell.fill ? fillId : 0, borderId, numFmtId, align });
    if (xfIndex.has(key)) return xfIndex.get(key);
    const index = xfs.length;
    xfs.push({ font: fontId, fill: cell.fill ? fillId : 0, border: borderId, numFmtId, align });
    xfIndex.set(key, index);
    return index;
  }
  const sheetXmls = [];
  const sheetRels = [];
  const commentXmls = [];
  const vmlXmls = [];
  let commentCounter = 0;
  let vmlCounter = 0;
  sheets.forEach((sheet, sheetIndex) => {
    const evaluated = evaluatedValues?.[sheet.id] || {};
    const entries = sheetCellEntries(sheet, evaluated);
    const rowsMap = new Map();
    for (const entry of entries) {
      const cell = sheet.cells?.[entry.key] || {};
      const row = rowsMap.get(entry.ref.row) || [];
      row.push({ ...entry, cell });
      rowsMap.set(entry.ref.row, row);
    }
    const rowParts = [];
    for (const [rowIndex, rowCells] of [...rowsMap.entries()].sort((a, b) => a[0] - b[0])) {
      const height = Number(sheet.rowHeights?.[String(rowIndex + 1)]);
      const attrs = [`r="${rowIndex + 1}"`];
      if (Number.isFinite(height) && height >= 20) attrs.push(`ht="${(height * 0.75).toFixed(2)}" customHeight="1"`);
      const cellParts = rowCells.map(({ key, cell }) => {
        const style = styleIndexFor(cell);
        const styleAttr = style ? ` s="${style}"` : '';
        const evaluatedValue = Object.prototype.hasOwnProperty.call(evaluated, key) ? evaluated[key] : undefined;
        const formula = typeof cell.f === 'string' && cell.f.trim().startsWith('=') ? cell.f.trim().slice(1) : null;
        if (formula) {
          const value = evaluatedValue !== undefined ? evaluatedValue : cell.v;
          let typeAttr = '', valueXml = '';
          if (typeof value === 'number' && Number.isFinite(value)) valueXml = `<v>${value}</v>`;
          else if (typeof value === 'boolean') { typeAttr = ' t="b"'; valueXml = `<v>${value ? 1 : 0}</v>`; }
          else if (typeof value === 'string' && value.startsWith('#')) { typeAttr = ' t="e"'; valueXml = `<v>${xmlEscape(value)}</v>`; }
          else if (value !== null && value !== undefined && value !== '') { typeAttr = ' t="str"'; valueXml = `<v>${xmlEscape(value)}</v>`; }
          return `<c r="${key}"${styleAttr}${typeAttr}><f>${xmlEscape(formula)}</f>${valueXml}</c>`;
        }
        const value = cell.v;
        if (value === null || value === undefined || value === '') return styleAttr ? `<c r="${key}"${styleAttr}/>` : '';
        if (typeof value === 'number' && Number.isFinite(value)) return `<c r="${key}"${styleAttr}><v>${value}</v></c>`;
        if (typeof value === 'boolean') return `<c r="${key}"${styleAttr} t="b"><v>${value ? 1 : 0}</v></c>`;
        const fmt = cell.numberFormat || 'general';
        const dateFormatted = fmt === 'date' || fmt === 'time' || fmt === 'datetime'
          || (fmt === 'custom' && /(?:y{2,}|d{1,4}|h{1,2}|s{1,2})/i.test(String(cell.numberPattern || '')) && !/[0#]/.test(String(cell.numberPattern || '')));
        if (dateFormatted) {
          const date = parseSheetDateValue(value);
          if (date) {
            const serial = (date.getTime() - SHEET_SERIAL_EPOCH) / 86400000;
            return `<c r="${key}"${styleAttr}><v>${Number(serial.toFixed(10))}</v></c>`;
          }
        }
        return `<c r="${key}"${styleAttr} t="inlineStr"><is><t xml:space="preserve">${xmlEscape(value)}</t></is></c>`;
      }).filter(Boolean).join('');
      rowParts.push(`<row ${attrs.join(' ')}>${cellParts}</row>`);
    }
    const parts = [];
    parts.push('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>');
    parts.push('<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">');
    const lastCol = entries.reduce((max, entry) => Math.max(max, entry.ref.col), 0);
    const lastRow = entries.reduce((max, entry) => Math.max(max, entry.ref.row), 0);
    parts.push(`<dimension ref="A1:${columnNameFromIndex(lastCol)}${lastRow + 1}"/>`);
    const frozenRows = Math.max(0, Number(sheet.frozenRows) || 0), frozenCols = Math.max(0, Number(sheet.frozenCols) || 0);
    parts.push('<sheetViews><sheetView workbookViewId="0">');
    if (frozenRows || frozenCols) {
      const topLeft = `${columnNameFromIndex(frozenCols)}${frozenRows + 1}`;
      const activePane = frozenCols ? (frozenRows ? 'bottomRight' : 'topRight') : 'bottomLeft';
      const paneAttrs = [];
      if (frozenCols) paneAttrs.push(`xSplit="${frozenCols}"`);
      if (frozenRows) paneAttrs.push(`ySplit="${frozenRows}"`);
      paneAttrs.push(`topLeftCell="${topLeft}"`, `activePane="${activePane}"`, 'state="frozen"');
      parts.push(`<pane ${paneAttrs.join(' ')}/>`);
    }
    parts.push('</sheetView></sheetViews>');
    parts.push('<sheetFormatPr defaultRowHeight="15"/>');
    const colWidths = Object.entries(sheet.columnWidths || {}).map(([letter, width]) => {
      const ref = cellRef(letter + '1');
      if (!ref) return '';
      return `<col min="${ref.col + 1}" max="${ref.col + 1}" width="${Math.max(1, Number(width) / 7).toFixed(2)}" customWidth="1"/>`;
    }).filter(Boolean);
    if (colWidths.length) parts.push(`<cols>${colWidths.join('')}</cols>`);
    parts.push(`<sheetData>${rowParts.join('')}</sheetData>`);
    const merges = normalizeMerges(sheet.merges);
    if (merges.length) parts.push(`<mergeCells count="${merges.length}">${merges.map(range => `<mergeCell ref="${range}"/>`).join('')}</mergeCells>`);
    const validations = Array.isArray(sheet.validations) ? sheet.validations.filter(rule => rule && parseRange(rule.range)) : [];
    if (validations.length) {
      const partsV = validations.map(rule => {
        if (rule.type === 'list') {
          const options = Array.isArray(rule.options) ? rule.options : parseValidationOptions(rule.options);
          return `<dataValidation type="list" allowBlank="${rule.allowBlank === false ? 0 : 1}" showErrorMessage="1" sqref="${xmlEscape(normalizeRangeString(rule.range))}"><formula1>${xmlEscape('"' + options.join(',') + '"')}</formula1></dataValidation>`;
        }
        if (rule.type === 'number') {
          const map = { greaterThan: 'greaterThan', greaterThanOrEqual: 'greaterThanOrEqual', lessThan: 'lessThan', lessThanOrEqual: 'lessThanOrEqual', equal: 'equal', notEqual: 'notEqual', between: 'between', notBetween: 'notBetween' };
          const operator = map[rule.operator] || 'greaterThan';
          const formula2 = (operator === 'between' || operator === 'notBetween') && rule.value2 !== undefined ? `<formula2>${xmlEscape(rule.value2)}</formula2>` : '';
          return `<dataValidation type="decimal" operator="${operator}" allowBlank="${rule.allowBlank === false ? 0 : 1}" showErrorMessage="1" sqref="${xmlEscape(normalizeRangeString(rule.range))}"><formula1>${xmlEscape(rule.value)}</formula1>${formula2}</dataValidation>`;
        }
        if (rule.type === 'checkbox') {
          return `<dataValidation type="list" allowBlank="1" showErrorMessage="1" sqref="${xmlEscape(normalizeRangeString(rule.range))}"><formula1>"TRUE,FALSE"</formula1></dataValidation>`;
        }
        return '';
      }).filter(Boolean);
      if (partsV.length) parts.push(`<dataValidations count="${partsV.length}">${partsV.join('')}</dataValidations>`);
    }
    const cellForEntry = entry => sheet.cells?.[entry.key] || {};
    const links = entries.filter(entry => {
      const cell = cellForEntry(entry);
      return cell.link && safeSheetLink(cell.link);
    });
    const relEntries = [];
    if (links.length) {
      parts.push(`<hyperlinks>${links.map(({ key }) => {
        const cell = cellForEntry({ key });
        const relId = `rId${relEntries.length + 1}`;
        relEntries.push(`<Relationship Id="${relId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${xmlEscape(safeSheetLink(cell.link))}" TargetMode="External"/>`);
        return `<hyperlink ref="${key}" r:id="${relId}"/>`;
      }).join('')}</hyperlinks>`);
    }
    parts.push('<pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/>');
    const notes = entries.filter(entry => {
      const cell = cellForEntry(entry);
      return typeof cell.note === 'string' && cell.note.trim();
    });
    if (notes.length) {
      commentCounter += 1; vmlCounter += 1;
      const commentsRelId = `rId${relEntries.length + 1}`;
      relEntries.push(`<Relationship Id="${commentsRelId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments" Target="../comments${commentCounter}.xml"/>`);
      const vmlRelId = `rId${relEntries.length + 1}`;
      relEntries.push(`<Relationship Id="${vmlRelId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/vmlDrawing" Target="../drawings/vmlDrawing${vmlCounter}.vml"/>`);
      parts.push(`<legacyDrawing r:id="${vmlRelId}"/>`);
      commentXmls.push({ name: `xl/comments${commentCounter}.xml`, xml: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><comments xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><authors><author>Visionary</author></authors><commentList>${notes.map(({ key }) => `<comment ref="${key}" authorId="0"><text><t xml:space="preserve">${xmlEscape(cellForEntry({ key }).note)}</t></text></comment>`).join('')}</commentList></comments>` });
      const shapes = notes.map(({ ref }, index) => `<v:shape id="_x0000_s${1025 + index}" type="#_x0000_t202" style="position:absolute;margin-left:80pt;margin-top:5pt;width:120pt;height:60pt;visibility:hidden" fillcolor="#ffffe1" o:insetmode="auto"><v:fill color2="#ffffe1"/><v:shadow on="t" color="black" obscured="t"/><v:path o:connecttype="none"/><v:textbox><div/></v:textbox><x:ClientData ObjectType="Note"><x:MoveWithCells/><x:SizeWithCells/><x:AutoFill>False</x:AutoFill><x:Row>${ref.row}</x:Row><x:Column>${ref.col}</x:Column></x:ClientData></v:shape>`).join('');
      vmlXmls.push({ name: `xl/drawings/vmlDrawing${vmlCounter}.vml`, xml: `<?xml version="1.0" encoding="UTF-8"?><xml xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel"><o:shapelayout v:ext="edit"><o:idmap v:ext="edit" data="1"/></o:shapelayout><v:shapetype id="_x0000_t202" coordsize="21600,21600" o:spt="202" path="m,l,21600r21600,l21600,xe"><v:stroke joinstyle="miter"/><v:path gradientshapeok="t" o:connecttype="rect"/></v:shapetype>${shapes}</xml>` });
    }
    parts.push('</worksheet>');
    sheetXmls.push({ name: `xl/worksheets/sheet${sheetIndex + 1}.xml`, xml: parts.join('') });
    if (relEntries.length) sheetRels.push({ name: `xl/worksheets/_rels/sheet${sheetIndex + 1}.xml.rels`, xml: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${relEntries.join('')}</Relationships>` });
  });
  const numFmtXml = [...numFmts.entries()].map(([code, id]) => `<numFmt numFmtId="${id}" formatCode="${xmlEscape(code)}"/>`).join('');
  const fontsXml = fonts.map(font => `<font>${font.bold ? '<b/>' : ''}${font.italic ? '<i/>' : ''}${font.underline ? '<u/>' : ''}${font.strike ? '<strike/>' : ''}${font.size ? `<sz val="${font.size}"/>` : '<sz val="10"/>'}${font.color ? `<color rgb="FF${font.color.replace('#', '').toUpperCase()}"/>` : ''}${font.family ? `<name val="${xmlEscape(font.family)}"/>` : '<name val="Arial"/>'}</font>`).join('');
  const fillsXml = fills.map(fill => fill === null
    ? '<fill><patternFill patternType="none"/></fill>'
    : fill === 'gray125'
      ? '<fill><patternFill patternType="gray125"/></fill>'
      : `<fill><patternFill patternType="solid"><fgColor rgb="FF${String(fill).replace('#', '').toUpperCase()}"/><bgColor indexed="64"/></patternFill></fill>`).join('');
  const borderSideXml = (side, spec) => !spec ? `<${side}/>` : `<${side} style="${excelBorderStyle(spec.style, spec.width)}"><color rgb="FF${spec.color.replace('#', '').toUpperCase()}"/></${side}>`;
  const bordersXml = borders.map(border => border === null
    ? '<border><left/><right/><top/><bottom/><diagonal/></border>'
    : `<border>${borderSideXml('left', border.left)}${borderSideXml('right', border.right)}${borderSideXml('top', border.top)}${borderSideXml('bottom', border.bottom)}<diagonal/></border>`).join('');
  const xfsXml = xfs.map(xf => {
    const attrs = [`numFmtId="${xf.numFmtId}"`, `fontId="${xf.font}"`, `fillId="${xf.fill}"`, `borderId="${xf.border}"`, 'xfId="0"'];
    if (xf.numFmtId) attrs.push('applyNumberFormat="1"');
    if (xf.font) attrs.push('applyFont="1"');
    if (xf.fill) attrs.push('applyFill="1"');
    if (xf.border) attrs.push('applyBorder="1"');
    if (xf.align) attrs.push('applyAlignment="1"');
    const alignment = xf.align ? `<alignment${xf.align.h ? ` horizontal="${xf.align.h}"` : ''}${xf.align.v === 'middle' ? ' vertical="center"' : xf.align.v ? ` vertical="${xf.align.v}"` : ''}${xf.align.wrap ? ' wrapText="1"' : ''}/>` : '';
    return `<xf ${attrs.join(' ')}>${alignment}</xf>`;
  }).join('');
  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${numFmtXml ? `<numFmts count="${numFmts.size}">${numFmtXml}</numFmts>` : ''}<fonts count="${fonts.length}">${fontsXml}</fonts><fills count="${fills.length}">${fillsXml}</fills><borders count="${borders.length}">${bordersXml}</borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${xfs.length}">${xfsXml}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
  const usedSheetNames = new Set();
  const safeSheetNames = sheets.map((sheet, index) => {
    let base = String(sheet.name || `Sheet ${index + 1}`).replace(/[\[\]:*?\/\\]/g, '_').replace(/^'+|'+$/g, '').trim().slice(0, 31) || `Sheet ${index + 1}`;
    let candidate = base, suffix = 2;
    while (usedSheetNames.has(candidate.toLowerCase())) {
      const tail = ` (${suffix++})`;
      candidate = `${base.slice(0, 31 - tail.length)}${tail}`;
    }
    usedSheetNames.add(candidate.toLowerCase());
    return candidate;
  });
  const workbookSheetsXml = sheets.map((sheet, index) => `<sheet name="${xmlEscape(safeSheetNames[index])}" sheetId="${index + 1}"${sheet.hidden ? ' state="hidden"' : ''} r:id="rId${index + 1}"/>`).join('');
  const activeSheetIndex = Math.max(0, sheets.findIndex(sheet => sheet.id === workbook?.activeSheetId));
  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView activeTab="${activeSheetIndex}"/></bookViews><sheets>${workbookSheetsXml}</sheets></workbook>`;
  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, index) => `<Relationship Id="rId${index + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`;
  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="vml" ContentType="application/vnd.openxmlformats-officedocument.vmlDrawing"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, index) => `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}${commentXmls.map(comment => `<Override PartName="/${comment.name}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.comments+xml"/>`).join('')}</Types>`;
  const rootRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>';
  return zipStore([
    { name: '[Content_Types].xml', data: contentTypes },
    { name: '_rels/.rels', data: rootRels },
    { name: 'xl/workbook.xml', data: workbookXml },
    { name: 'xl/_rels/workbook.xml.rels', data: workbookRelsXml },
    { name: 'xl/styles.xml', data: stylesXml },
    ...sheetXmls, ...sheetRels, ...commentXmls, ...vmlXmls,
  ]);
}

function odsFormulaToCalc(formula) {
  const source = String(formula || '').replace(/^=/, '');
  let out = '', i = 0;
  while (i < source.length) {
    const ch = source[i];
    if (ch === '"') {
      let j = i + 1;
      while (j < source.length) { if (source[j] === '"') { if (source[j + 1] === '"') { j += 2; continue; } j += 1; break; } j += 1; }
      out += source.slice(i, j); i = j; continue;
    }
    const sheetMatch = /^(?:'((?:[^']|'')+)'|([A-Za-z_][A-Za-z0-9_ ]*))!(\$?[A-Za-z]{1,3}\$?[1-9][0-9]{0,4})/.exec(source.slice(i));
    if (sheetMatch) {
      const sheetName = (sheetMatch[1] || sheetMatch[2] || '').replace(/''/g, "'");
      out += `[$${sheetName.includes(' ') ? `'${sheetName}'` : sheetName}.${sheetMatch[3].replace(/\$/g, '')}]`;
      i += sheetMatch[0].length; continue;
    }
    const rangeMatch = /^(\$?[A-Za-z]{1,3}\$?[1-9][0-9]{0,4}):(\$?[A-Za-z]{1,3}\$?[1-9][0-9]{0,4})/.exec(source.slice(i));
    if (rangeMatch) { out += `[.${rangeMatch[1].replace(/\$/g, '')}:.${rangeMatch[2].replace(/\$/g, '')}]`; i += rangeMatch[0].length; continue; }
    const cellMatch = /^(\$?[A-Za-z]{1,3}\$?[1-9][0-9]{0,4})(?![A-Za-z0-9_(])/.exec(source.slice(i));
    if (cellMatch && !(i > 0 && /[A-Za-z0-9_.]/.test(source[i - 1]))) { out += `[.${cellMatch[1].replace(/\$/g, '')}]`; i += cellMatch[0].length; continue; }
    if (ch === ',') { out += ';'; i += 1; continue; }
    out += ch; i += 1;
  }
  return 'of:=' + out;
}

export function buildOdsWorkbook(workbook, evaluatedValues = {}) {
  const sheets = Array.isArray(workbook?.sheets) && workbook.sheets.length ? workbook.sheets : [{ id: 'sheet-1', name: 'Sheet 1', cells: {} }];
  const numberStyles = [];
  const styleMap = new Map();
  const tableStyleMap = new Map();
  const numberStyleCache = new Map();
  const addNumberStyle = (xml, key) => {
    if (numberStyleCache.has(key)) return numberStyleCache.get(key);
    const name = `N${numberStyles.length + 1}`;
    numberStyles.push(xml(name));
    numberStyleCache.set(key, name);
    return name;
  };
  const dataStyleForCell = cell => {
    if (!cell) return null;
    const format = cell.numberFormat || 'general';
    const digits = Number.isInteger(cell?.decimals) ? Math.max(0, Math.min(4, cell.decimals)) : format === 'percent' ? 0 : 2;
    if (format === 'number') return addNumberStyle(name => `<number:number-style style:name="${name}"><number:number number:decimal-places="${digits}" number:min-integer-digits="1" number:grouping="true"/></number:number-style>`, `number:${digits}`);
    if (format === 'percent') return addNumberStyle(name => `<number:percentage-style style:name="${name}"><number:number number:decimal-places="${digits}" number:min-integer-digits="1"/><number:text>%</number:text></number:percentage-style>`, `percent:${digits}`);
    if (format === 'currency') return addNumberStyle(name => `<number:currency-style style:name="${name}"><number:currency-symbol>$</number:currency-symbol><number:number number:decimal-places="${digits}" number:min-integer-digits="1" number:grouping="true"/></number:currency-style>`, `currency:${digits}`);
    if (format === 'scientific') return addNumberStyle(name => `<number:number-style style:name="${name}"><number:scientific-number number:decimal-places="${digits}" number:min-exponent-digits="2" number:min-integer-digits="1"/></number:number-style>`, `scientific:${digits}`);
    if (format === 'date') return addNumberStyle(name => `<number:date-style style:name="${name}"><number:year number:style="long"/><number:text>-</number:text><number:month number:style="long"/><number:text>-</number:text><number:day number:style="long"/></number:date-style>`, 'date');
    if (format === 'time') return addNumberStyle(name => `<number:time-style style:name="${name}"><number:hours number:style="long"/><number:text>:</number:text><number:minutes number:style="long"/><number:text>:</number:text><number:seconds number:style="long"/></number:time-style>`, 'time');
    if (format === 'datetime') return addNumberStyle(name => `<number:date-style style:name="${name}"><number:year number:style="long"/><number:text>-</number:text><number:month number:style="long"/><number:text>-</number:text><number:day number:style="long"/><number:text> </number:text><number:hours number:style="long"/><number:text>:</number:text><number:minutes number:style="long"/><number:text>:</number:text><number:seconds number:style="long"/></number:date-style>`, 'datetime');
    if (format === 'text') return addNumberStyle(name => `<number:text-style style:name="${name}"><number:text-content/></number:text-style>`, 'text');
    if (format === 'custom') {
      const pattern = String(cell?.numberPattern || '').trim();
      if (!pattern) return null;
      if (/(?:y{2,}|d{1,4}|h{1,2}|s{1,2})/i.test(pattern) && !/[0#]/.test(pattern)) {
        return addNumberStyle(name => `<number:date-style style:name="${name}"><number:year number:style="long"/><number:text>-</number:text><number:month number:style="long"/><number:text>-</number:text><number:day number:style="long"/></number:date-style>`, 'custom-date:' + pattern);
      }
      const decimals = /\.([0#]+)/.exec(pattern)?.[1]?.length || 0;
      const grouping = /[0#],[0#]/.test(pattern);
      const percent = pattern.includes('%');
      const key = `custom:${decimals}:${grouping}:${percent}`;
      if (percent) return addNumberStyle(name => `<number:percentage-style style:name="${name}"><number:number number:decimal-places="${decimals}" number:min-integer-digits="1"${grouping ? ' number:grouping="true"' : ''}/><number:text>%</number:text></number:percentage-style>`, key);
      return addNumberStyle(name => `<number:number-style style:name="${name}"><number:number number:decimal-places="${decimals}" number:min-integer-digits="1"${grouping ? ' number:grouping="true"' : ''}/></number:number-style>`, key);
    }
    return null;
  };
  const cellStyleFor = cell => {
    if (!cell) return null;
    const dataStyle = dataStyleForCell(cell);
    const borders = cell.borders || {};
    const props = [];
    for (const side of SHEET_BORDER_SIDES) {
      const spec = borders[side];
      if (spec) props.push(`fo:border-${side}="${(spec.width * 0.5).toFixed(2)}pt ${spec.style} ${spec.color}"`);
    }
    const key = JSON.stringify({
      bold: cell.bold, italic: cell.italic, underline: cell.underline, strike: cell.strikethrough, color: cell.color, fill: cell.fill,
      fontFamily: cell.fontFamily, fontSize: cell.fontSize, align: cell.align, vertical: cell.verticalAlign, wrap: cell.textWrap,
      rotation: cell.textRotation, dataStyle, borders,
    });
    if (!cell.bold && !cell.italic && !cell.underline && !cell.strikethrough && !cell.color && !cell.fill && !cell.fontFamily && !cell.fontSize && (!cell.align || cell.align === 'left') && (!cell.verticalAlign || cell.verticalAlign === 'middle') && (!cell.textWrap || cell.textWrap === 'overflow') && !cell.textRotation && !dataStyle && !Object.keys(borders).length) return null;
    if (styleMap.has(key)) return styleMap.get(key);
    const name = `ce${styleMap.size + 1}`;
    const textProps = [];
    if (cell.bold) textProps.push('fo:font-weight="bold"');
    if (cell.italic) textProps.push('fo:font-style="italic"');
    if (cell.underline) textProps.push('style:text-underline-style="solid" style:text-underline-type="single"');
    if (cell.strikethrough) textProps.push('style:text-line-through-style="solid"');
    if (cell.color) textProps.push(`fo:color="${cell.color}"`);
    if (cell.fontFamily) textProps.push(`fo:font-family="${xmlEscape(cell.fontFamily)}"`);
    if (cell.fontSize) textProps.push(`fo:font-size="${cell.fontSize}pt"`);
    if (cell.textRotation === 'stack') textProps.push('style:rotation-angle="-90" style:rotation-scale="100"');
    else if (cell.textRotation) textProps.push(`style:rotation-angle="${cell.textRotation}" style:rotation-scale="100"`);
    const cellProps = [];
    if (cell.fill) cellProps.push(`fo:background-color="${cell.fill}"`);
    cellProps.push(...props);
    if (cell.verticalAlign === 'top' || cell.verticalAlign === 'bottom') cellProps.push(`style:vertical-align="${cell.verticalAlign}"`);
    if (cell.textWrap === 'wrap') cellProps.push('fo:wrap-option="wrap"');
    const paraProps = cell.align && cell.align !== 'left' ? ` fo:text-align="${cell.align === 'center' ? 'center' : 'end'}"` : '';
    styleMap.set(key, name);
    numberStyles.push(`<style:style style:name="${name}" style:family="table-cell"${dataStyle ? ` style:data-style-name="${dataStyle}"` : ''}>${cellProps.length ? `<style:table-cell-properties ${cellProps.join(' ')}/>` : ''}${paraProps ? `<style:paragraph-properties${paraProps}/>` : ''}${textProps.length ? `<style:text-properties ${textProps.join(' ')}/>` : ''}</style:style>`);
    return name;
  };
  const tableStyleFor = (sheet, index) => {
    const widths = Object.entries(sheet.columnWidths || {}).map(([letter, width]) => {
      const ref = cellRef(letter + '1');
      if (!ref) return '';
      return `<style:style style:name="co${index}-${ref.col + 1}" style:family="table-column"><style:table-column-properties style:column-width="${(Number(width) / 96).toFixed(3)}in"/></style:style>`;
    }).filter(Boolean);
    const heights = Object.entries(sheet.rowHeights || {}).map(([row, height]) => `<style:style style:name="ro${index}-${row}" style:family="table-row"><style:table-row-properties style:row-height="${(Number(height) / 96).toFixed(3)}in" style:use-optimal-row-height="false"/></style:style>`).join('');
    tableStyleMap.set(index, widths.join('') + heights);
    return widths.join('') + heights;
  };
  const sheetXmlParts = [];
  sheets.forEach((sheet, sheetIndex) => {
    tableStyleFor(sheet, sheetIndex);
    const evaluated = evaluatedValues?.[sheet.id] || {};
    const entries = sheetCellEntries(sheet, evaluated);
    const grid = new Map();
    for (const entry of entries) {
      const row = grid.get(entry.ref.row) || new Map();
      row.set(entry.ref.col, { ...entry, cell: sheet.cells?.[entry.key] || {} });
      grid.set(entry.ref.row, row);
    }
    const maxRow = Math.max(0, ...entries.map(entry => entry.ref.row));
    const maxCol = Math.max(0, ...entries.map(entry => entry.ref.col));
    const merges = normalizeMerges(sheet.merges).map(range => ({ range, box: parseRange(range) })).filter(entry => entry.box);
    const covered = new Set();
    const anchorMap = new Map();
    for (const merge of merges) {
      anchorMap.set(cellKey(merge.box.r1, merge.box.c1), merge.box);
      for (let r = merge.box.r1; r <= merge.box.r2; r += 1) for (let c = merge.box.c1; c <= merge.box.c2; c += 1) if (r !== merge.box.r1 || c !== merge.box.c1) covered.add(cellKey(r, c));
    }
    const rowXml = [];
    for (let r = 0; r <= maxRow; r += 1) {
      const rowStyle = sheet.rowHeights?.[String(r + 1)] ? ` table:style-name="ro${sheetIndex}-${r + 1}"` : '';
      const cellsXml = [];
      for (let c = 0; c <= maxCol; c += 1) {
        const key = cellKey(r, c);
        if (covered.has(key)) { cellsXml.push('<table:covered-table-cell/>'); continue; }
        const entry = grid.get(r)?.get(c);
        const cell = entry?.cell || {};
        const styleName = cellStyleFor(cell);
        const anchor = anchorMap.get(key);
        const attrs = [];
        if (styleName) attrs.push(`table:style-name="${styleName}"`);
        if (anchor) {
          if (anchor.c2 > anchor.c1) attrs.push(`table:number-columns-spanned="${anchor.c2 - anchor.c1 + 1}"`);
          if (anchor.r2 > anchor.r1) attrs.push(`table:number-rows-spanned="${anchor.r2 - anchor.r1 + 1}"`);
        }
        if (!entry && !anchor) { cellsXml.push('<table:table-cell/>'); continue; }
        const evaluatedValue = Object.prototype.hasOwnProperty.call(evaluated, key) ? evaluated[key] : undefined;
        const formula = typeof cell.f === 'string' && cell.f.trim().startsWith('=') ? cell.f.trim() : null;
        const value = formula ? (evaluatedValue !== undefined ? evaluatedValue : cell.v) : cell.v;
        if (formula) attrs.push(`table:formula="${xmlEscape(odsFormulaToCalc(formula))}"`);
        let content = '';
        const cellFormat = cell.numberFormat || 'general';
        const cellDate = (cellFormat === 'date' || cellFormat === 'time' || cellFormat === 'datetime'
          || (cellFormat === 'custom' && /(?:y{2,}|d{1,4}|h{1,2}|s{1,2})/i.test(String(cell.numberPattern || '')) && !/[0#]/.test(String(cell.numberPattern || ''))))
          && typeof value === 'string' ? parseSheetDateValue(value) : null;
        if (typeof value === 'number' && Number.isFinite(value)) {
          attrs.push('office:value-type="float"', `office:value="${value}"`);
          content = `<text:p>${xmlEscape(formatCellValue(value, cell, 'en'))}</text:p>`;
        } else if (typeof value === 'boolean') {
          attrs.push('office:value-type="boolean"', `office:boolean-value="${value ? 'true' : 'false'}"`);
          content = `<text:p>${value ? 'TRUE' : 'FALSE'}</text:p>`;
        } else if (cellDate) {
          if (cellFormat === 'time') {
            const totalSeconds = Math.round(((cellDate.getTime() - SHEET_SERIAL_EPOCH) % 86400000) / 1000);
            const h = Math.floor(totalSeconds / 3600), m = Math.floor((totalSeconds % 3600) / 60), s = totalSeconds % 60;
            attrs.push('office:value-type="time"', `office:time-value="PT${h}H${m}M${s}S"`);
          } else {
            const iso = cellDate.toISOString();
            attrs.push('office:value-type="date"', `office:date-value="${cellFormat === 'date' ? iso.slice(0, 10) : iso.slice(0, 19)}"`);
          }
          content = `<text:p>${xmlEscape(formatCellValue(value, cell, 'en'))}</text:p>`;
        } else if (value !== null && value !== undefined && value !== '') {
          const text = String(value);
          attrs.push('office:value-type="string"');
          const escapedText = cell.link && safeSheetLink(cell.link)
            ? `<text:a xlink:type="simple" xlink:href="${xmlEscape(safeSheetLink(cell.link))}">${xmlEscape(text)}</text:a>`
            : xmlEscape(text);
          content = `<text:p>${escapedText}</text:p>`;
        }
        const annotation = typeof cell.note === 'string' && cell.note.trim()
          ? `<office:annotation><dc:creator>Visionary</dc:creator>${cell.note.split('\n').map(line => `<text:p>${xmlEscape(line)}</text:p>`).join('')}</office:annotation>`
          : '';
        cellsXml.push(`<table:table-cell${attrs.length ? ' ' + attrs.join(' ') : ''}>${annotation}${content}</table:table-cell>`);
      }
      rowXml.push(`<table:table-row${rowStyle}>${cellsXml.join('')}</table:table-row>`);
    }
    sheetXmlParts.push(`<table:table table:name="${xmlEscape(String(sheet.name || `Sheet ${sheetIndex + 1}`))}" table:style-name="ta${sheetIndex + 1}"${sheet.hidden ? ' table:display="false"' : ''}>${Array.from({ length: maxCol + 1 }, (_, c) => `<table:table-column${sheet.columnWidths?.[columnNameFromIndex(c)] ? ` table:style-name="co${sheetIndex}-${c + 1}"` : ''}/>`).join('')}${rowXml.join('')}</table:table>`);
  });
  const tableStyles = sheets.map((sheet, index) => `<style:style style:name="ta${index + 1}" style:family="table"><style:table-properties style:width="${Math.max(1, sheet.colCount || 12) * 0.9}in" table:align="margins"${sheet.hidden ? ' table:display="false"' : ''}/></style:style>${tableStyleMap.get(index) || ''}`).join('');
  const contentXml = `<?xml version="1.0" encoding="UTF-8"?><office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" xmlns:number="urn:oasis:names:tc:opendocument:xmlns:datastyle:1.0" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0" xmlns:of="urn:oasis:names:tc:opendocument:xmlns:of:1.2" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:meta="urn:oasis:names:tc:opendocument:xmlns:meta:1.0" xmlns:calcext="urn:org:documentfoundation:names:experimental:calc:xmlns:calcext:1.0" office:version="1.2"><office:automatic-styles>${numberStyles.join('')}${tableStyles}</office:automatic-styles><office:body><office:spreadsheet>${sheetXmlParts.join('')}</office:spreadsheet></office:body></office:document-content>`;
  const stylesXml = `<?xml version="1.0" encoding="UTF-8"?><office:document-styles xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0" office:version="1.2"><office:font-face-decls><style:font-face style:name="Arial" svg:font-family="Arial"/></office:font-face-decls><office:styles><style:default-style style:family="table-cell"><style:text-properties style:font-name="Arial" fo:font-size="10pt"/></style:default-style></office:styles></office:document-styles>`;
  const metaXml = `<?xml version="1.0" encoding="UTF-8"?><office:document-meta xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:meta="urn:oasis:names:tc:opendocument:xmlns:meta:1.0" office:version="1.2"><office:meta><meta:generator>Visionary Sheets</meta:generator><meta:title>${xmlEscape(workbook?.title || '')}</meta:title></office:meta></office:document-meta>`;
  const settingsXml = '<?xml version="1.0" encoding="UTF-8"?><office:document-settings xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" office:version="1.2"><office:settings/></office:document-settings>';
  const manifestXml = `<?xml version="1.0" encoding="UTF-8"?><manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.2"><manifest:file-entry manifest:full-path="/" manifest:version="1.2" manifest:media-type="application/vnd.oasis.opendocument.spreadsheet"/><manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/><manifest:file-entry manifest:full-path="styles.xml" manifest:media-type="text/xml"/><manifest:file-entry manifest:full-path="meta.xml" manifest:media-type="text/xml"/><manifest:file-entry manifest:full-path="settings.xml" manifest:media-type="text/xml"/></manifest:manifest>`;
  return zipStore([
    { name: 'mimetype', data: 'application/vnd.oasis.opendocument.spreadsheet' },
    { name: 'content.xml', data: contentXml },
    { name: 'styles.xml', data: stylesXml },
    { name: 'meta.xml', data: metaXml },
    { name: 'settings.xml', data: settingsXml },
    { name: 'META-INF/manifest.xml', data: manifestXml },
  ]);
}

export function resolveNameBoxTarget(text, sheet, namedRanges = []) {
  const input = String(text ?? '').trim();
  if (!input) return null;
  const named = (Array.isArray(namedRanges) ? namedRanges : []).find(row => String(row?.name || '').toLowerCase() === input.toLowerCase());
  if (named) return { type: 'named', name: named.name, sheetId: named.sheetId, range: named.range };
  const bang = input.lastIndexOf('!');
  const sheetPart = bang >= 0 ? input.slice(0, bang).trim() : '';
  const rangePart = (bang >= 0 ? input.slice(bang + 1) : input).trim().replace(/\$/g, '').replace(/\s+/g, '');
  const normalized = normalizeRangeString(rangePart);
  const box = normalized ? parseRange(normalized) : null;
  const ref = box ? cellRef(normalized.split(':')[0]) : null;
  if (!box || !ref) return null;
  const maxRows = Math.min(sheet?.rowCount || 60, SHEET_MAX_ROWS), maxCols = Math.min(sheet?.colCount || 12, SHEET_MAX_COLS);
  if (box.r2 >= maxRows || box.c2 >= maxCols) return null;
  return { type: 'range', range: normalized, sheetName: sheetPart ? sheetPart.replace(/^'|'$/g, '').replace(/''/g, "'") : null };
}

// Distinct displayed values below the header rows of one column, for the header filter menu.
export function filterValuesForColumn(sheet, values, col, headerRows = 1, locale = 'en', limit = 100) {
  const rows = Math.min(sheet?.rowCount || 60, SHEET_MAX_ROWS);
  const seen = new Set();
  const out = [];
  for (let r = Math.max(0, headerRows); r < rows; r++) {
    const key = cellKey(r, col);
    const cell = sheet?.cells?.[key];
    const raw = values && Object.prototype.hasOwnProperty.call(values, key) ? values[key] : (cell?.v ?? cell?.f ?? '');
    if (raw === '' || raw === null || raw === undefined) continue;
    const display = String(formatCellValue(raw, cell, locale));
    if (seen.has(display)) continue;
    seen.add(display);
    out.push(display);
    if (out.length >= limit) break;
  }
  return out;
}

// Shift relative A1 references in a formula (used by the fill handle); absolute $ parts stay fixed.
export function shiftFormulaReferences(formula, dRow, dCol) {
  const text = String(formula ?? '');
  if (!text.startsWith('=') || (!dRow && !dCol)) return text;
  let out = '';
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '"') {
      let j = i + 1;
      while (j < text.length) {
        if (text[j] === '"') { if (text[j + 1] === '"') { j += 2; continue; } j += 1; break; }
        j += 1;
      }
      out += text.slice(i, j); i = j; continue;
    }
    if (ch === "'") {
      let j = i + 1;
      while (j < text.length) {
        if (text[j] === "'") { if (text[j + 1] === "'") { j += 2; continue; } j += 1; break; }
        j += 1;
      }
      out += text.slice(i, j); i = j; continue;
    }
    if (/[A-Za-z_$]/.test(ch)) {
      const rest = text.slice(i);
      const prev = i > 0 ? text[i - 1] : '';
      const match = /^(\$?)([A-Za-z]{1,3})(\$?)([1-9][0-9]{0,4})(?![A-Za-z0-9_(])/.exec(rest);
      if (match && !/[A-Za-z0-9_]/.test(prev)) {
        const ref = cellRef(match[2] + match[4]);
        if (ref) {
          const row = ref.row + (match[3] ? 0 : dRow);
          const col = ref.col + (match[1] ? 0 : dCol);
          out += row < 0 || col < 0 ? '#REF!' : `${match[1]}${colName(col)}${match[3]}${row + 1}`;
          i += match[0].length; continue;
        }
      }
      const ident = /^[A-Za-z_][A-Za-z0-9_.]*/.exec(rest);
      if (ident) { out += ident[0]; i += ident[0].length; continue; }
    }
    out += ch; i += 1;
  }
  return out;
}

// Fill-handle drag: repeat the source selection pattern across the extended box, shifting formulas.
export function applyFill(sheet, anchorKey, focusKey, targetKey) {
  const source = selectionBox(anchorKey, focusKey);
  const target = cellRef(targetKey);
  if (!source || !target) return { error: 'Choose a cell to fill.' };
  const maxRows = Math.min(sheet?.rowCount || 60, SHEET_MAX_ROWS), maxCols = Math.min(sheet?.colCount || 12, SHEET_MAX_COLS);
  const outR = target.row < source.r1 ? source.r1 - target.row : target.row > source.r2 ? target.row - source.r2 : 0;
  const outC = target.col < source.c1 ? source.c1 - target.col : target.col > source.c2 ? target.col - source.c2 : 0;
  if (!outR && !outC) return { error: 'Drag the fill handle over more cells.' };
  const box = outR >= outC
    ? { ...source, r1: Math.min(source.r1, target.row), r2: Math.max(source.r2, target.row) }
    : { ...source, c1: Math.min(source.c1, target.col), c2: Math.max(source.c2, target.col) };
  if (box.r2 >= maxRows || box.c2 >= maxCols) return { error: 'The fill range is outside this sheet.' };
  const height = source.r2 - source.r1 + 1, width = source.c2 - source.c1 + 1;
  const cells = { ...(sheet?.cells || {}) };
  // A one-dimensional selection of two or more plain numbers extends as a linear series (10, 20 -> 30, 40),
  // while formulas and mixed content repeat the source pattern with shifted references.
  const vertical = outR >= outC;
  let series = null;
  if ((vertical && width === 1 && height >= 2) || (!vertical && height === 1 && width >= 2)) {
    const templates = [];
    if (vertical) for (let r = source.r1; r <= source.r2; r++) templates.push(sheet?.cells?.[cellKey(r, source.c1)]);
    else for (let c = source.c1; c <= source.c2; c++) templates.push(sheet?.cells?.[cellKey(source.r1, c)]);
    const numeric = templates.every(cell => cell && typeof cell.v === 'number' && Number.isFinite(cell.v) && !cell.f);
    if (numeric) {
      const n = templates.length, ys = templates.map(cell => cell.v);
      const meanX = (n - 1) / 2, meanY = ys.reduce((a, b) => a + b, 0) / n;
      let covariance = 0, variance = 0;
      for (let i = 0; i < n; i++) { covariance += (i - meanX) * (ys[i] - meanY); variance += (i - meanX) ** 2; }
      const slope = variance ? covariance / variance : 0;
      series = { slope, intercept: meanY - slope * meanX, templates };
    }
  }
  let filled = 0;
  for (let r = box.r1; r <= box.r2; r++) {
    for (let c = box.c1; c <= box.c2; c++) {
      if (r >= source.r1 && r <= source.r2 && c >= source.c1 && c <= source.c2) continue;
      const key = cellKey(r, c);
      if (series) {
        const index = vertical ? r - source.r1 : c - source.c1;
        const template = series.templates[((index % series.templates.length) + series.templates.length) % series.templates.length];
        const copy = JSON.parse(JSON.stringify(template));
        copy.v = Number((series.intercept + series.slope * index).toPrecision(12));
        delete copy.f;
        cells[key] = cleanCell(copy);
        filled += 1;
        continue;
      }
      const srcRow = source.r1 + (((r - source.r1) % height) + height) % height;
      const srcCol = source.c1 + (((c - source.c1) % width) + width) % width;
      const src = sheet?.cells?.[cellKey(srcRow, srcCol)];
      if (!src) { delete cells[key]; filled += 1; continue; }
      const copy = JSON.parse(JSON.stringify(src));
      if (copy.f) copy.f = shiftFormulaReferences(copy.f, r - srcRow, c - srcCol);
      cells[key] = cleanCell(copy);
      filled += 1;
    }
  }
  return { cells, filled, box };
}

// ---------------------------------------------------------------------------
// XLSX / ODS import (pure JS, no external dependencies) and Sheets metadata.
const SHEET_UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[0-9a-f]{4}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const ZIP_MAX_ENTRIES = 1024;
const ZIP_MAX_ENTRY_BYTES = 16 * 1024 * 1024;
const ZIP_MAX_TOTAL_BYTES = 48 * 1024 * 1024;

export class SheetImportError extends Error {
  constructor(code, message) {
    super(message || code);
    this.name = 'SheetImportError';
    this.code = code;
  }
}

function sheetRandomId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return 'id-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
}

// Sheet images are Files item references rendered over the grid. Unknown
// fields are cleaned here so imported or older workbooks stay renderable.
export function normalizeSheetImages(value, limit = 20) {
  const out = [];
  for (const entry of Array.isArray(value) ? value : []) {
    if (out.length >= limit) break;
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const itemId = typeof entry.itemId === 'string' ? entry.itemId.trim() : '';
    if (!SHEET_UUID.test(itemId)) continue;
    const id = typeof entry.id === 'string' && entry.id.trim() && entry.id.length <= 100 ? entry.id.trim() : sheetRandomId();
    const rawName = String(entry.name || '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 180);
    const mimeType = /^image\/[a-z0-9.+-]+$/i.test(String(entry.mimeType || '')) ? String(entry.mimeType).toLowerCase() : '';
    const anchor = typeof entry.anchor === 'string' && cellRef(entry.anchor) ? cellRef(entry.anchor).key : '';
    const width = Math.max(40, Math.min(800, Math.round(Number(entry.width) || 240)));
    const height = Math.max(40, Math.min(600, Math.round(Number(entry.height) || 160)));
    const image = { id, itemId, name: rawName || 'Image', width, height };
    if (mimeType) image.mimeType = mimeType;
    if (anchor) image.anchor = anchor;
    out.push(image);
  }
  return out;
}

export function linkedFormForSheet(content) {
  const id = typeof content?.linkedFormId === 'string' ? content.linkedFormId.trim() : '';
  if (!SHEET_UUID.test(id)) return null;
  const title = typeof content?.linkedFormTitle === 'string' && content.linkedFormTitle.trim() ? content.linkedFormTitle.trim().slice(0, 180) : '';
  return { id, title };
}

// A copy is no longer the form's synced responses sheet, so it must not keep
// backlink metadata. Charts, images and all rows are retained.
export function copyWorkbookContent(content) {
  const next = content && typeof content === 'object' ? JSON.parse(JSON.stringify(content)) : {};
  delete next.linkedFormId;
  delete next.linkedFormTitle;
  return next;
}

export function sheetImportFormat(fileName, mimeType = '') {
  const name = String(fileName || '').trim().toLowerCase();
  const mime = String(mimeType || '').split(';')[0].trim().toLowerCase();
  const ext = /\.[a-z0-9]+$/.exec(name)?.[0] || '';
  if (ext === '.xlsx' || mime === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') return 'xlsx';
  if (ext === '.ods' || mime === 'application/vnd.oasis.opendocument.spreadsheet') return 'ods';
  if (ext === '.xls' || mime === 'application/vnd.ms-excel') return 'xls';
  if (['.csv', '.tsv', '.txt'].includes(ext) || ['text/csv', 'text/tab-separated-values', 'text/plain'].includes(mime)) return 'text';
  return 'unknown';
}

export function isImportableSheetFile(file) {
  const format = sheetImportFormat(file?.name, file?.mimeType);
  return format === 'xlsx' || format === 'ods' || format === 'text';
}

export function workbookFromTableRows(rows, { sheetName = 'Sheet 1', title = '' } = {}) {
  if (!Array.isArray(rows) || !rows.length) throw new SheetImportError('empty', 'This file is empty. Choose a file with content.');
  if (rows.length > SHEET_MAX_ROWS) throw new SheetImportError('limit', 'Use up to 200 rows, 26 columns and 1,000 characters per cell.');
  const cells = {};
  let maxCols = 0;
  rows.forEach((row, r) => {
    if (!Array.isArray(row) || row.length > SHEET_MAX_COLS) throw new SheetImportError('limit', 'Use up to 200 rows, 26 columns and 1,000 characters per cell.');
    maxCols = Math.max(maxCols, row.length);
    row.forEach((value, c) => {
      const text = value === null || value === undefined ? '' : String(value);
      if (text.length > 1000) throw new SheetImportError('limit', 'Use up to 200 rows, 26 columns and 1,000 characters per cell.');
      if (text === '') return;
      const number = Number(text);
      const numeric = /^-?\d+(\.\d+)?$/.test(text) && Math.abs(number) <= Number.MAX_SAFE_INTEGER && String(number) === text;
      cells[cellKey(r, c)] = { v: numeric ? number : text };
    });
  });
  if (!Object.keys(cells).length) throw new SheetImportError('empty', 'This file is empty. Choose a file with content.');
  return {
    title, activeSheetId: 'sheet-1',
    sheets: [{
      id: 'sheet-1', name: String(sheetName || 'Sheet 1').slice(0, 80), cells, frozenRows: rows.length > 1 ? 1 : 0, frozenCols: 0, charts: [],
      rowCount: Math.min(SHEET_MAX_ROWS, Math.max(60, rows.length + 10)),
      colCount: Math.min(SHEET_MAX_COLS, Math.max(12, maxCols + 2)),
    }],
  };
}

function decodeUtf8Bytes(bytes, fatal = false) {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (typeof TextDecoder !== 'undefined') {
    try { return new TextDecoder('utf-8', { fatal }).decode(view); }
    catch { if (fatal) throw new SheetImportError('encoding', 'Save the file as UTF-8 text and choose it again.'); }
  }
  let out = '';
  for (let i = 0; i < view.length; i++) out += String.fromCharCode(view[i]);
  return out;
}

// ---------------------------------------------------------------------------
// RFC 1951 raw DEFLATE decoder (used by real-world XLSX/ODS archives).
function inflateRawData(source) {
  const src = source instanceof Uint8Array ? source : new Uint8Array(source);
  let inPos = 0, bitBuf = 0, bitCount = 0;
  let out = new Uint8Array(1024), length = 0;
  function readByte() {
    if (inPos >= src.length) throw new SheetImportError('corrupt', 'The compressed spreadsheet data is incomplete.');
    return src[inPos++];
  }
  function ensure(extra) {
    if (length + extra > ZIP_MAX_TOTAL_BYTES) throw new SheetImportError('limit', 'The spreadsheet archive is too large to import.');
    if (length + extra <= out.length) return;
    let size = out.length;
    while (size < length + extra) size = Math.min(ZIP_MAX_TOTAL_BYTES, size * 2);
    const next = new Uint8Array(size);
    next.set(out.subarray(0, length));
    out = next;
  }
  function readBits(n) {
    while (bitCount < n) { bitBuf |= readByte() << bitCount; bitCount += 8; }
    const value = bitBuf & ((1 << n) - 1);
    bitBuf >>>= n; bitCount -= n;
    return value;
  }
  function makeHuffman(lengths) {
    const counts = new Uint16Array(16);
    for (const len of lengths) { if (len < 0 || len > 15) throw new SheetImportError('corrupt', 'The compressed spreadsheet data is invalid.'); counts[len] += 1; }
    counts[0] = 0;
    const offsets = new Uint16Array(16);
    let sum = 0;
    for (let len = 1; len <= 15; len += 1) { offsets[len] = sum; sum += counts[len]; }
    const symbols = new Uint16Array(sum);
    for (let symbol = 0; symbol < lengths.length; symbol += 1) { const len = lengths[symbol]; if (len) { symbols[offsets[len]] = symbol; offsets[len] += 1; } }
    return { counts, symbols };
  }
  function decodeSymbol(huffman) {
    let code = 0, first = 0, index = 0;
    for (let len = 1; len <= 15; len += 1) {
      code |= readBits(1);
      const count = huffman.counts[len];
      if (code - first < count) return huffman.symbols[index + (code - first)];
      index += count;
      first = (first + count) << 1;
      code <<= 1;
    }
    throw new SheetImportError('corrupt', 'The compressed spreadsheet data is invalid.');
  }
  const lengthBase = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
  const lengthExtra = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
  const distBase = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
  const distExtra = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
  const codeOrder = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
  let fixedLit = null, fixedDist = null;
  function fixedTrees() {
    if (!fixedLit) {
      const litLengths = new Uint8Array(288);
      for (let i = 0; i <= 143; i += 1) litLengths[i] = 8;
      for (let i = 144; i <= 255; i += 1) litLengths[i] = 9;
      for (let i = 256; i <= 279; i += 1) litLengths[i] = 7;
      for (let i = 280; i <= 287; i += 1) litLengths[i] = 8;
      fixedLit = makeHuffman(litLengths);
      fixedDist = makeHuffman(new Uint8Array(32).fill(5));
    }
    return { lit: fixedLit, dist: fixedDist };
  }
  let finalBlock = false;
  while (!finalBlock) {
    finalBlock = readBits(1) === 1;
    const type = readBits(2);
    let trees;
    if (type === 0) {
      bitBuf = 0; bitCount = 0;
      const len = readByte() | (readByte() << 8);
      const nlen = readByte() | (readByte() << 8);
      if ((len ^ 0xffff) !== nlen) throw new SheetImportError('corrupt', 'The compressed spreadsheet data is invalid.');
      ensure(len);
      for (let i = 0; i < len; i += 1) out[length++] = readByte();
      continue;
    } else if (type === 1) {
      trees = fixedTrees();
    } else if (type === 2) {
      const hlit = readBits(5) + 257, hdist = readBits(5) + 1, hclen = readBits(4) + 4;
      if (hlit > 286 || hdist > 30) throw new SheetImportError('corrupt', 'The compressed spreadsheet data is invalid.');
      const codeLengths = new Uint8Array(19);
      for (let i = 0; i < hclen; i += 1) codeLengths[codeOrder[i]] = readBits(3);
      const codeTree = makeHuffman(codeLengths);
      const lengths = new Uint8Array(hlit + hdist);
      let pos = 0;
      while (pos < lengths.length) {
        const symbol = decodeSymbol(codeTree);
        if (symbol <= 15) { lengths[pos++] = symbol; continue; }
        let repeat = 0, value = 0;
        if (symbol === 16) { if (!pos) throw new SheetImportError('corrupt', 'The compressed spreadsheet data is invalid.'); value = lengths[pos - 1]; repeat = readBits(2) + 3; }
        else if (symbol === 17) repeat = readBits(3) + 3;
        else if (symbol === 18) repeat = readBits(7) + 11;
        else throw new SheetImportError('corrupt', 'The compressed spreadsheet data is invalid.');
        if (pos + repeat > lengths.length) throw new SheetImportError('corrupt', 'The compressed spreadsheet data is invalid.');
        for (let i = 0; i < repeat; i += 1) lengths[pos++] = value;
      }
      if (lengths[256] === 0) throw new SheetImportError('corrupt', 'The compressed spreadsheet data is invalid.');
      trees = { lit: makeHuffman(lengths.subarray(0, hlit)), dist: makeHuffman(lengths.subarray(hlit)) };
    } else {
      throw new SheetImportError('corrupt', 'The compressed spreadsheet data is invalid.');
    }
    for (;;) {
      const symbol = decodeSymbol(trees.lit);
      if (symbol < 256) { ensure(1); out[length++] = symbol; continue; }
      if (symbol === 256) break;
      if (symbol < 257 || symbol > 285) throw new SheetImportError('corrupt', 'The compressed spreadsheet data is invalid.');
      const lenIndex = symbol - 257;
      const copyLength = lengthBase[lenIndex] + (lengthExtra[lenIndex] ? readBits(lengthExtra[lenIndex]) : 0);
      const distSymbol = decodeSymbol(trees.dist);
      if (distSymbol > 29) throw new SheetImportError('corrupt', 'The compressed spreadsheet data is invalid.');
      const distance = distBase[distSymbol] + (distExtra[distSymbol] ? readBits(distExtra[distSymbol]) : 0);
      if (distance > length) throw new SheetImportError('corrupt', 'The compressed spreadsheet data is invalid.');
      ensure(copyLength);
      for (let i = 0; i < copyLength; i += 1) { out[length] = out[length - distance]; length += 1; }
    }
  }
  return out.slice(0, length);
}

function readZipEntries(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (!bytes || bytes.length < 22) throw new SheetImportError('corrupt', 'This file is not a readable spreadsheet archive.');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  const stop = Math.max(0, bytes.length - 65557);
  for (let i = bytes.length - 22; i >= stop; i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new SheetImportError('corrupt', 'This file is not a readable spreadsheet archive.');
  const disk = view.getUint16(eocd + 4, true), cdDisk = view.getUint16(eocd + 6, true);
  const totalEntries = view.getUint16(eocd + 10, true);
  const cdSize = view.getUint32(eocd + 12, true);
  const cdOffset = view.getUint32(eocd + 16, true);
  if (disk !== 0 || cdDisk !== 0 || totalEntries === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    throw new SheetImportError('unsupported', 'Multi-part or ZIP64 spreadsheets are not supported.');
  }
  if (!totalEntries || totalEntries > ZIP_MAX_ENTRIES) throw new SheetImportError('corrupt', 'This spreadsheet archive has an unsupported number of parts.');
  if (cdOffset + cdSize > bytes.length) throw new SheetImportError('corrupt', 'This spreadsheet archive is incomplete.');
  const entries = new Map();
  let p = cdOffset, total = 0;
  for (let index = 0; index < totalEntries; index += 1) {
    if (p + 46 > bytes.length || view.getUint32(p, true) !== 0x02014b50) throw new SheetImportError('corrupt', 'This spreadsheet archive is damaged.');
    const flags = view.getUint16(p + 8, true);
    const method = view.getUint16(p + 10, true);
    const crc = view.getUint32(p + 16, true);
    const compSize = view.getUint32(p + 20, true);
    const uncompSize = view.getUint32(p + 24, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const localOffset = view.getUint32(p + 42, true);
    if (flags & 1) throw new SheetImportError('unsupported', 'Password-protected spreadsheets are not supported.');
    if (compSize === 0xffffffff || uncompSize === 0xffffffff || localOffset === 0xffffffff) throw new SheetImportError('unsupported', 'ZIP64 spreadsheets are not supported.');
    if (uncompSize > ZIP_MAX_ENTRY_BYTES) throw new SheetImportError('limit', 'This spreadsheet has a part that is too large to import.');
    if (p + 46 + nameLen + extraLen + commentLen > bytes.length) throw new SheetImportError('corrupt', 'This spreadsheet archive is damaged.');
    const rawName = decodeUtf8Bytes(bytes.subarray(p + 46, p + 46 + nameLen)).replace(/\\/g, '/').replace(/^\/+/, '');
    p += 46 + nameLen + extraLen + commentLen;
    if (!rawName || rawName.endsWith('/')) continue;
    if (localOffset + 30 > bytes.length || view.getUint32(localOffset, true) !== 0x04034b50) throw new SheetImportError('corrupt', 'This spreadsheet archive is damaged.');
    const localNameLen = view.getUint16(localOffset + 26, true), localExtraLen = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compSize;
    if (dataEnd > bytes.length) throw new SheetImportError('corrupt', 'This spreadsheet archive is damaged.');
    const compressed = bytes.subarray(dataStart, dataEnd);
    let data;
    if (method === 0) {
      if (compSize !== uncompSize) throw new SheetImportError('corrupt', 'This spreadsheet archive is damaged.');
      data = compressed.slice();
    } else if (method === 8) {
      data = inflateRawData(compressed);
    } else {
      throw new SheetImportError('unsupported', 'This spreadsheet uses an unsupported compression method.');
    }
    if (data.length !== uncompSize) throw new SheetImportError('corrupt', 'This spreadsheet archive is damaged.');
    if (crc32(data) !== (crc >>> 0)) throw new SheetImportError('corrupt', 'This spreadsheet failed its integrity check.');
    total += data.length;
    if (total > ZIP_MAX_TOTAL_BYTES) throw new SheetImportError('limit', 'The spreadsheet archive is too large to import.');
    entries.set(rawName, data);
  }
  return entries;
}

function zipEntry(entries, name) {
  if (!entries || !name) return null;
  if (entries.has(name)) return entries.get(name);
  const lower = name.toLowerCase();
  for (const [key, value] of entries) if (key.toLowerCase() === lower) return value;
  return null;
}

function resolveZipPath(baseDir, target) {
  const raw = String(target || '').replace(/\\/g, '/');
  const combined = raw.startsWith('/') ? raw.slice(1) : (baseDir ? baseDir + '/' + raw : raw);
  const parts = [];
  for (const part of combined.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') parts.pop(); else parts.push(part);
  }
  return parts.join('/');
}

// ---------------------------------------------------------------------------
// Small dependency-free XML reader (elements, attributes, text, CDATA, entities).
function decodeXmlEntities(text) {
  return String(text).replace(/&(#x[0-9a-f]+|#[0-9]+|lt|gt|amp|quot|apos);/gi, (match, body) => {
    const lower = body.toLowerCase();
    if (lower === 'lt') return '<';
    if (lower === 'gt') return '>';
    if (lower === 'amp') return '&';
    if (lower === 'quot') return '"';
    if (lower === 'apos') return "'";
    if (lower.startsWith('#x')) {
      const code = parseInt(lower.slice(2), 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    }
    if (lower.startsWith('#')) {
      const code = parseInt(lower.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    }
    return match;
  });
}

function parseXmlDocument(text) {
  const source = String(text || '').replace(/^\uFEFF/, '');
  const root = { name: '#document', local: '#document', attrs: {}, children: [] };
  const stack = [root];
  let i = 0;
  const length = source.length;
  const current = () => stack[stack.length - 1];
  const pushText = value => { if (value) current().children.push(decodeXmlEntities(value)); };
  while (i < length) {
    const lt = source.indexOf('<', i);
    if (lt < 0) { pushText(source.slice(i)); break; }
    if (lt > i) pushText(source.slice(i, lt));
    if (source.startsWith('<!--', lt)) {
      const end = source.indexOf('-->', lt + 4);
      if (end < 0) throw new SheetImportError('corrupt', 'The spreadsheet XML is incomplete.');
      i = end + 3; continue;
    }
    if (source.startsWith('<![CDATA[', lt)) {
      const end = source.indexOf(']]>', lt + 9);
      if (end < 0) throw new SheetImportError('corrupt', 'The spreadsheet XML is incomplete.');
      current().children.push(source.slice(lt + 9, end));
      i = end + 3; continue;
    }
    if (source.startsWith('<?', lt)) {
      const end = source.indexOf('?>', lt + 2);
      if (end < 0) throw new SheetImportError('corrupt', 'The spreadsheet XML is incomplete.');
      i = end + 2; continue;
    }
    if (source.startsWith('<!', lt)) {
      let j = lt + 2, depth = 0, quote = '';
      while (j < length) {
        const ch = source[j];
        if (quote) { if (ch === quote) quote = ''; }
        else if (ch === '"' || ch === "'") quote = ch;
        else if (ch === '[') depth += 1;
        else if (ch === ']') depth = Math.max(0, depth - 1);
        else if (ch === '>' && !depth) { j += 1; break; }
        j += 1;
      }
      i = j; continue;
    }
    let gt = lt + 1, quoteChar = '';
    while (gt < length) {
      const ch = source[gt];
      if (quoteChar) { if (ch === quoteChar) quoteChar = ''; }
      else if (ch === '"' || ch === "'") quoteChar = ch;
      else if (ch === '>') break;
      gt += 1;
    }
    if (gt >= length) throw new SheetImportError('corrupt', 'The spreadsheet XML is incomplete.');
    const raw = source.slice(lt + 1, gt);
    if (raw.startsWith('/')) {
      const name = raw.slice(1).trim();
      const node = stack.pop();
      if (!node || node.name !== name || stack.length < 1) throw new SheetImportError('corrupt', 'The spreadsheet XML is malformed.');
      i = gt + 1; continue;
    }
    const selfClosing = /\/\s*$/.test(raw);
    const body = selfClosing ? raw.replace(/\/\s*$/, '') : raw;
    let pos = 0;
    while (pos < body.length && !/\s/.test(body[pos])) pos += 1;
    const name = body.slice(0, pos);
    if (!name || name.startsWith('!')) { i = gt + 1; continue; }
    const colon = name.indexOf(':');
    const node = { name, local: colon >= 0 ? name.slice(colon + 1) : name, attrs: {}, children: [] };
    while (pos < body.length) {
      while (pos < body.length && /\s/.test(body[pos])) pos += 1;
      if (pos >= body.length) break;
      const start = pos;
      while (pos < body.length && !/[\s=]/.test(body[pos])) pos += 1;
      const attrName = body.slice(start, pos);
      while (pos < body.length && /\s/.test(body[pos])) pos += 1;
      let value = '';
      if (body[pos] === '=') {
        pos += 1;
        while (pos < body.length && /\s/.test(body[pos])) pos += 1;
        const quote = body[pos];
        if (quote === '"' || quote === "'") {
          pos += 1;
          const end = body.indexOf(quote, pos);
          if (end < 0) throw new SheetImportError('corrupt', 'The spreadsheet XML is malformed.');
          value = decodeXmlEntities(body.slice(pos, end));
          pos = end + 1;
        } else {
          const valueStart = pos;
          while (pos < body.length && !/\s/.test(body[pos])) pos += 1;
          value = decodeXmlEntities(body.slice(valueStart, pos));
        }
      }
      if (attrName) {
        node.attrs[attrName] = value;
        const attrColon = attrName.indexOf(':');
        if (attrColon >= 0) {
          const alias = attrName.slice(attrColon + 1);
          if (!Object.prototype.hasOwnProperty.call(node.attrs, alias)) node.attrs[alias] = value;
        }
      }
    }
    current().children.push(node);
    if (!selfClosing) {
      if (stack.length > 512) throw new SheetImportError('corrupt', 'The spreadsheet XML is too deeply nested.');
      stack.push(node);
    }
    i = gt + 1;
  }
  if (stack.length !== 1) throw new SheetImportError('corrupt', 'The spreadsheet XML is incomplete.');
  return root;
}

function xmlChildren(node, local) {
  return (node?.children || []).filter(child => child && typeof child === 'object' && child.local === local);
}

function xmlFirst(node, local) {
  for (const child of node?.children || []) if (child && typeof child === 'object' && child.local === local) return child;
  return null;
}

function xmlDescendants(node, local, out = []) {
  for (const child of node?.children || []) {
    if (!child || typeof child !== 'object') continue;
    if (child.local === local) out.push(child);
    xmlDescendants(child, local, out);
  }
  return out;
}

function xmlText(node, { skip = [] } = {}) {
  let out = '';
  const walk = current => {
    for (const child of current?.children || []) {
      if (typeof child === 'string') { out += child; continue; }
      if (!child || typeof child !== 'object' || skip.includes(child.local)) continue;
      if (child.local === 's') {
        const count = Number(child.attrs['text:c'] ?? child.attrs.c ?? 1);
        out += ' '.repeat(Math.min(200, Math.max(1, Number.isFinite(count) ? count : 1)));
        continue;
      }
      if (child.local === 'tab') { out += '\t'; continue; }
      if (child.local === 'line-break') { out += '\n'; continue; }
      walk(child);
    }
  };
  walk(node);
  return out;
}

function cleanImportString(value, maxLength = 1000) {
  return String(value ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').slice(0, maxLength);
}

function clampInt(value, min, max, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.max(min, Math.min(max, Math.round(number)));
}

function finalizeImportedSheet({ id, name, cells, maxRow, maxCol, merges, frozenRows, frozenCols, columnWidths, rowHeights, hidden }) {
  const sheet = {
    id, name: cleanImportString(name, 80).trim() || 'Sheet',
    rowCount: Math.min(SHEET_MAX_ROWS, Math.max(60, maxRow + 11)),
    colCount: Math.min(SHEET_MAX_COLS, Math.max(12, maxCol + 3)),
    cells,
    frozenRows: clampInt(frozenRows, 0, SHEET_MAX_ROWS - 1, 0),
    frozenCols: clampInt(frozenCols, 0, SHEET_MAX_COLS - 1, 0),
    charts: [],
  };
  const cleanMerges = normalizeMerges(merges, sheet.rowCount, sheet.colCount);
  if (cleanMerges.length) sheet.merges = cleanMerges;
  const widths = {};
  for (const [col, width] of Object.entries(columnWidths || {})) {
    const ref = cellRef(col + '1');
    const value = Number(width);
    if (ref && ref.col < SHEET_MAX_COLS && value >= 40 && value <= 360) widths[col.toUpperCase()] = Math.round(value);
  }
  if (Object.keys(widths).length) sheet.columnWidths = widths;
  const heights = {};
  for (const [row, height] of Object.entries(rowHeights || {})) {
    const value = Number(height);
    if (/^[1-9][0-9]{0,4}$/.test(row) && value >= 20 && value <= 260) heights[row] = Math.round(value);
  }
  if (Object.keys(heights).length) sheet.rowHeights = heights;
  if (hidden) sheet.hidden = true;
  return sheet;
}

// ---------------------------------------------------------------------------
// XLSX
const XLSX_BUILTIN_FORMATS = {
  0: 'General', 1: '0', 2: '0.00', 3: '#,##0', 4: '#,##0.00', 9: '0%', 10: '0.00%', 11: '0.00E+00',
  12: '# ?/?', 13: '# ??/??', 14: 'mm-dd-yy', 15: 'd-mmm-yy', 16: 'd-mmm', 17: 'mmm-yy',
  18: 'h:mm AM/PM', 19: 'h:mm:ss AM/PM', 20: 'h:mm', 21: 'h:mm:ss', 22: 'm/d/yy h:mm',
  37: '#,##0 ;(#,##0)', 38: '#,##0 ;[Red](#,##0)', 39: '#,##0.00;(#,##0.00)', 40: '#,##0.00;[Red](#,##0.00)',
  45: 'mm:ss', 46: '[h]:mm:ss', 47: 'mmss.0', 48: '##0.0E+0', 49: '@',
};

function xlsxColor(value) {
  const rgb = value?.attrs?.rgb;
  if (typeof rgb === 'string' && /^[0-9a-f]{6}([0-9a-f]{2})?$/i.test(rgb)) {
    const six = rgb.length === 8 ? rgb.slice(2) : rgb;
    return '#' + six.toLowerCase();
  }
  return null;
}

function xlsxBoolFlag(node) {
  if (!node) return false;
  const val = node.attrs?.val;
  return !(val === '0' || val === 'false' || val === 'none');
}

function parseXlsxFormatCode(code) {
  const source = cleanImportString(code, 200).trim();
  if (!source || /^general$/i.test(source)) return null;
  if (source === '@') return { numberFormat: 'text' };
  const bare = source.replace(/"[^"]*"/g, '').replace(/\\./g, '').replace(/\[[^\]]*\]/g, '');
  if (!bare.trim()) return { numberFormat: 'custom', numberPattern: source.slice(0, 120) };
  if (/^#,##0(?:\.0+)?$/.test(bare) || /^0(?:\.0+)?$/.test(bare)) {
    return { numberFormat: 'number', decimals: /\.([0]+)/.exec(bare)?.[1]?.length || 0 };
  }
  const decimalCount = /\.([0#]+)/.exec(bare)?.[1]?.length;
  const hasDate = /[yd]/i.test(bare);
  const hasTime = /[hs]/i.test(bare);
  if (hasDate && hasTime) return { numberFormat: 'datetime' };
  if (hasDate) return { numberFormat: 'date' };
  if (hasTime) return { numberFormat: 'time' };
  if (bare.includes('%')) return { numberFormat: 'percent', decimals: clampInt(decimalCount, 0, 4, 0) };
  if (/[$€£¥]/.test(source) || /\[\$[^\]]+\]/.test(source)) return { numberFormat: 'currency', decimals: clampInt(decimalCount, 0, 4, 0) };
  if (/E[+-][0#]+/i.test(bare)) return { numberFormat: 'scientific', decimals: clampInt(/([0#]+)E/i.exec(bare)?.[1]?.length, 0, 4, 2) };
  return { numberFormat: 'custom', numberPattern: source.slice(0, 120) };
}

function parseXlsxStyles(entries) {
  const stylesBytes = zipEntry(entries, 'xl/styles.xml');
  const result = { numFmts: new Map(Object.entries(XLSX_BUILTIN_FORMATS).map(([id, code]) => [Number(id), code])), fonts: [], fills: [], borders: [], xfs: [] };
  if (!stylesBytes) return result;
  const doc = parseXmlDocument(decodeUtf8Bytes(stylesBytes));
  const styleRoot = xmlFirst(doc, 'styleSheet') || doc;
  const numFmtsNode = xmlFirst(styleRoot, 'numFmts');
  for (const node of xmlChildren(numFmtsNode, 'numFmt')) {
    const id = Number(node.attrs.numFmtId);
    if (Number.isInteger(id) && node.attrs.formatCode) result.numFmts.set(id, node.attrs.formatCode);
  }
  const fontsNode = xmlFirst(styleRoot, 'fonts');
  for (const fontNode of xmlChildren(fontsNode, 'font')) {
    const font = { bold: false, italic: false, underline: false, strike: false, color: null, size: null, name: null };
    for (const child of fontNode.children) {
      if (!child || typeof child !== 'object') continue;
      if (child.local === 'b') font.bold = xlsxBoolFlag(child);
      else if (child.local === 'i') font.italic = xlsxBoolFlag(child);
      else if (child.local === 'u') font.underline = child.attrs?.val !== 'none';
      else if (child.local === 'strike') font.strike = xlsxBoolFlag(child);
      else if (child.local === 'color') font.color = xlsxColor(child);
      else if (child.local === 'sz') { const size = Number(child.attrs?.val); if (Number.isFinite(size)) font.size = size; }
      else if (child.local === 'name') font.name = child.attrs?.val || null;
    }
    result.fonts.push(font);
  }
  const fillsNode = xmlFirst(styleRoot, 'fills');
  for (const fillNode of xmlChildren(fillsNode, 'fill')) {
    const pattern = xmlFirst(fillNode, 'patternFill');
    let color = null;
    if (pattern && pattern.attrs.patternType === 'solid') {
      color = xlsxColor(xmlFirst(pattern, 'fgColor')) || xlsxColor(xmlFirst(pattern, 'bgColor'));
    }
    result.fills.push(color);
  }
  const bordersNode = xmlFirst(styleRoot, 'borders');
  for (const borderNode of xmlChildren(bordersNode, 'border')) {
    const border = {};
    for (const side of SHEET_BORDER_SIDES) {
      const sideNode = xmlFirst(borderNode, side);
      const rawStyle = sideNode?.attrs?.style;
      if (!sideNode || !rawStyle || rawStyle === 'none') continue;
      let style = 'solid', width = 1;
      if (rawStyle === 'double') style = 'double';
      else if (/dash/i.test(rawStyle)) { style = 'dashed'; width = /medium/i.test(rawStyle) ? 2 : 1; }
      else if (/dot/i.test(rawStyle)) style = 'dotted';
      else if (/thick/i.test(rawStyle)) width = 3;
      else if (/medium/i.test(rawStyle)) width = 2;
      const color = xlsxColor(xmlFirst(sideNode, 'color')) || '#000000';
      border[side] = { style, width, color };
    }
    result.borders.push(border);
  }
  const xfsNode = xmlFirst(styleRoot, 'cellXfs');
  for (const xfNode of xmlChildren(xfsNode, 'xf')) {
    const alignNode = xmlFirst(xfNode, 'alignment');
    const horizontal = alignNode?.attrs?.horizontal;
    const vertical = alignNode?.attrs?.vertical;
    result.xfs.push({
      numFmtId: Number(xfNode.attrs.numFmtId) || 0,
      fontId: Number(xfNode.attrs.fontId) || 0,
      fillId: Number(xfNode.attrs.fillId) || 0,
      borderId: Number(xfNode.attrs.borderId) || 0,
      align: horizontal === 'center' || horizontal === 'centerContinuous' ? 'center' : horizontal === 'right' ? 'right' : horizontal === 'left' ? 'left' : null,
      vertical: vertical === 'top' ? 'top' : vertical === 'bottom' ? 'bottom' : vertical === 'center' ? 'middle' : null,
      wrap: alignNode?.attrs?.wrapText === '1' || alignNode?.attrs?.wrapText === 'true',
    });
  }
  return result;
}

function xlsxStyleForCell(styles, index) {
  const xf = styles.xfs[index];
  if (!xf) return { props: {}, format: null };
  const props = {};
  const font = xf.fontId > 0 ? styles.fonts[xf.fontId] : null;
  if (font) {
    if (font.bold) props.bold = true;
    if (font.italic) props.italic = true;
    if (font.underline) props.underline = true;
    if (font.strike) props.strikethrough = true;
    if (font.color) props.color = font.color;
    if (font.size && font.size >= 6 && font.size <= 96 && Math.round(font.size) !== 10) props.fontSize = Math.round(font.size);
    if (font.name && font.name !== 'Arial') props.fontFamily = font.name;
  }
  const fill = styles.fills[xf.fillId];
  if (fill) props.fill = fill;
  const border = styles.borders[xf.borderId];
  if (border && Object.keys(border).length) props.borders = border;
  if (xf.align && xf.align !== 'left') props.align = xf.align;
  if (xf.vertical && xf.vertical !== 'middle') props.verticalAlign = xf.vertical;
  if (xf.wrap) props.textWrap = 'wrap';
  const code = styles.numFmts.get(xf.numFmtId);
  const format = code ? parseXlsxFormatCode(code) : null;
  return { props, format };
}

function xlsxSerialToDateString(serial, kind) {
  const date = new Date(SHEET_SERIAL_EPOCH + serial * 86400000);
  if (!Number.isFinite(date.getTime())) return String(serial);
  const pad = value => String(value).padStart(2, '0');
  const time = `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}`;
  const day = `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
  if (kind === 'date') return day;
  if (kind === 'time') return time;
  return `${day} ${time}`;
}

export function parseXlsxWorkbook(inputBytes) {
  const entries = readZipEntries(inputBytes);
  const warnings = [];
  const warn = message => { if (!warnings.includes(message)) warnings.push(message); };
  const workbookBytes = zipEntry(entries, 'xl/workbook.xml');
  if (!workbookBytes) throw new SheetImportError('unsupported', 'This file is not a valid Excel workbook (.xlsx).');
  const workbookDoc = parseXmlDocument(decodeUtf8Bytes(workbookBytes));
  const workbookNode = xmlFirst(workbookDoc, 'workbook');
  const sheetDefs = xmlChildren(xmlFirst(workbookNode, 'sheets'), 'sheet');
  if (!workbookNode || !sheetDefs.length) throw new SheetImportError('corrupt', 'The Excel workbook has no worksheets.');
  const rels = new Map();
  const relsBytes = zipEntry(entries, 'xl/_rels/workbook.xml.rels');
  if (relsBytes) {
    const relsDoc = parseXmlDocument(decodeUtf8Bytes(relsBytes));
    for (const rel of xmlDescendants(relsDoc, 'Relationship')) {
      const id = rel.attrs.Id || rel.attrs.id, target = rel.attrs.Target;
      if (id && target) rels.set(id, String(target));
    }
  }
  const sharedStrings = [];
  const sharedBytes = zipEntry(entries, 'xl/sharedStrings.xml');
  if (sharedBytes) {
    const sharedDoc = parseXmlDocument(decodeUtf8Bytes(sharedBytes));
    for (const si of xmlDescendants(sharedDoc, 'si')) sharedStrings.push(xmlText(si, { skip: ['rPh', 'phoneticPr'] }));
  }
  const styles = parseXlsxStyles(entries);
  const sheets = [];
  let totalCells = 0;
  const maxSheets = Math.min(sheetDefs.length, 20);
  if (sheetDefs.length > 20) warn('Only the first 20 worksheets were imported.');
  for (let index = 0; index < maxSheets; index += 1) {
    const def = sheetDefs[index];
    const name = cleanImportString(def.attrs.name, 80).trim() || `Sheet ${index + 1}`;
    const relId = def.attrs['r:id'] || def.attrs.id;
    let target = relId ? rels.get(relId) : null;
    if (!target) target = `worksheets/sheet${index + 1}.xml`;
    const sheetPath = resolveZipPath('xl', target);
    const sheetBytes = zipEntry(entries, sheetPath) || zipEntry(entries, `xl/worksheets/sheet${index + 1}.xml`);
    if (!sheetBytes) throw new SheetImportError('corrupt', `Worksheet "${name}" is missing from this workbook.`);
    const sheetDoc = parseXmlDocument(decodeUtf8Bytes(sheetBytes));
    const sheetRoot = xmlFirst(sheetDoc, 'worksheet');
    if (!sheetRoot) throw new SheetImportError('corrupt', `Worksheet "${name}" is damaged.`);
    const cells = {};
    const merges = [];
    const rowHeights = {};
    const columnWidths = {};
    const sharedFormulas = new Map();
    let frozenRows = 0, frozenCols = 0, maxRow = 0, maxCol = 0;
    let truncated = false;
    // Freeze panes.
    const sheetViews = xmlFirst(sheetRoot, 'sheetViews');
    if (sheetViews) {
      const pane = xmlDescendants(sheetViews, 'pane')[0];
      if (pane && (pane.attrs.state === 'frozen' || pane.attrs.state === 'frozenSplit')) {
        frozenCols = clampInt(pane.attrs.xSplit, 0, SHEET_MAX_COLS - 1, 0);
        frozenRows = clampInt(pane.attrs.ySplit, 0, SHEET_MAX_ROWS - 1, 0);
      }
    }
    // Column widths.
    const colsNode = xmlFirst(sheetRoot, 'cols');
    for (const colNode of xmlChildren(colsNode, 'col')) {
      const min = Number(colNode.attrs.min), max = Number(colNode.attrs.max ?? colNode.attrs.min), width = Number(colNode.attrs.width);
      if (!Number.isFinite(min) || !Number.isFinite(width) || colNode.attrs.hidden === '1') continue;
      const last = Number.isFinite(max) ? Math.min(SHEET_MAX_COLS, max) : min;
      for (let c = Math.max(1, min); c <= last; c += 1) {
        const px = Math.max(40, Math.min(360, Math.round(width * 7)));
        columnWidths[colName(c - 1)] = px;
      }
    }
    const sheetData = xmlFirst(sheetRoot, 'sheetData');
    let nextRow = 0;
    for (const rowNode of xmlChildren(sheetData, 'row')) {
      const rowAttr = Number(rowNode.attrs.r);
      const rowIndex = Number.isInteger(rowAttr) && rowAttr >= 1 ? rowAttr - 1 : nextRow;
      nextRow = rowIndex + 1;
      const ht = Number(rowNode.attrs.ht);
      if (Number.isFinite(ht) && rowIndex < SHEET_MAX_ROWS && rowNode.attrs.customHeight === '1') {
        const px = Math.round(ht / 0.75);
        if (px >= 20 && px <= 260) rowHeights[String(rowIndex + 1)] = px;
      }
      let nextCol = 0;
      for (const cellNode of xmlChildren(rowNode, 'c')) {
        const ref = cellRef(cellNode.attrs.r || '');
        const row = ref ? ref.row : rowIndex;
        const col = ref ? ref.col : nextCol;
        nextCol = col + 1;
        if (row >= SHEET_MAX_ROWS || col >= SHEET_MAX_COLS) { truncated = true; continue; }
        const type = String(cellNode.attrs.t || '');
        const vNode = xmlFirst(cellNode, 'v');
        const vText = vNode ? xmlText(vNode) : '';
        const fNode = xmlFirst(cellNode, 'f');
        let fText = fNode ? xmlText(fNode).trim() : '';
        let hasValue = false, rawValue;
        if (type === 'inlineStr') {
          const isNode = xmlFirst(cellNode, 'is');
          if (isNode) { rawValue = xmlText(isNode, { skip: ['rPh', 'phoneticPr'] }); hasValue = true; }
        } else if (type === 's') {
          if (vText !== '') {
            const sharedIndex = Number(vText);
            rawValue = Number.isInteger(sharedIndex) && sharedIndex >= 0 && sharedIndex < sharedStrings.length ? sharedStrings[sharedIndex] : '';
            hasValue = true;
          }
        } else if (type === 'b') {
          if (vText !== '') { rawValue = vText === '1' || vText.toLowerCase() === 'true'; hasValue = true; }
        } else if (type === 'e' || type === 'str' || type === 'd') {
          if (vText !== '') { rawValue = cleanImportString(vText, 1000); hasValue = true; }
        } else if (vText !== '') {
          const number = Number(vText);
          if (Number.isFinite(number)) { rawValue = number; hasValue = true; }
          else { rawValue = cleanImportString(vText, 1000); hasValue = true; }
        }
        if (fNode && !fText && fNode.attrs.t === 'shared') {
          const si = fNode.attrs.si;
          const master = sharedFormulas.get(si);
          if (master) fText = shiftFormulaReferences(master.formula, row - master.row, col - master.col).replace(/^=/, '');
        }
        let formula = '';
        if (fText) {
          formula = fText.startsWith('=') ? fText : '=' + fText;
          if (formula.length > 500) { formula = formula.slice(0, 500); warn('Long formulas were shortened to fit the workbook limit.'); }
          if (fNode?.attrs.t === 'shared' && fNode.attrs.si && !sharedFormulas.has(fNode.attrs.si)) sharedFormulas.set(fNode.attrs.si, { formula, row, col });
        }
        const styleIndex = Number(cellNode.attrs.s || 0);
        const styled = xlsxStyleForCell(styles, styleIndex);
        const cell = { ...styled.props };
        const format = styled.format;
        if (format?.numberFormat) {
          cell.numberFormat = format.numberFormat;
          if (['number', 'percent', 'currency', 'scientific'].includes(format.numberFormat) && Number.isInteger(format.decimals)) cell.decimals = format.decimals;
          if (format.numberFormat === 'custom' && format.numberPattern) cell.numberPattern = format.numberPattern;
        }
        if (hasValue) {
          if (typeof rawValue === 'number' && ['date', 'time', 'datetime'].includes(cell.numberFormat)) rawValue = xlsxSerialToDateString(rawValue, cell.numberFormat);
          if (typeof rawValue === 'string') {
            if (rawValue.length > 1000) { rawValue = rawValue.slice(0, 1000); warn('Long cell text was shortened to fit the workbook limit.'); }
            // Date strings stored with t="d" and no date style.
            if (type === 'd' && !cell.numberFormat) {
              cell.numberFormat = /[T ]\d/.test(rawValue) ? 'datetime' : 'date';
              rawValue = rawValue.replace('T', ' ').replace(/Z$/i, '');
            }
          }
          cell.v = rawValue;
        }
        if (formula) { cell.f = formula; if (hasValue && cell.v === '') delete cell.v; }
        const cleaned = cleanCell(cell);
        if (!Object.keys(cleaned).length) continue;
        if (totalCells >= 5990) { truncated = true; continue; }
        cells[cellKey(row, col)] = cleaned;
        totalCells += 1;
        if (row > maxRow) maxRow = row;
        if (col > maxCol) maxCol = col;
      }
    }
    // Merges.
    const mergesNode = xmlFirst(sheetRoot, 'mergeCells');
    for (const mergeNode of xmlChildren(mergesNode, 'mergeCell')) {
      const box = parseRange(mergeNode.attrs.ref || '');
      if (!box) continue;
      if (box.r2 >= SHEET_MAX_ROWS || box.c2 >= SHEET_MAX_COLS) { truncated = true; continue; }
      const range = normalizeRangeString(mergeNode.attrs.ref);
      if (range && range.includes(':')) merges.push(range);
    }
    // Hyperlinks (external targets come from sheet relationships).
    const linksNode = xmlFirst(sheetRoot, 'hyperlinks');
    if (linksNode) {
      const baseName = sheetPath.split('/').pop();
      const baseDir = sheetPath.slice(0, sheetPath.length - baseName.length - 1);
      const sheetRelsBytes = zipEntry(entries, `${baseDir}/_rels/${baseName}.rels`);
      const targets = new Map();
      if (sheetRelsBytes) {
        const relsDoc = parseXmlDocument(decodeUtf8Bytes(sheetRelsBytes));
        for (const rel of xmlDescendants(relsDoc, 'Relationship')) {
          const id = rel.attrs.Id || rel.attrs.id, target = rel.attrs.Target;
          if (id && target) targets.set(id, String(target));
        }
      }
      for (const linkNode of xmlChildren(linksNode, 'hyperlink')) {
        const ref = cellRef(linkNode.attrs.ref || '');
        if (!ref) continue;
        const rid = linkNode.attrs['r:id'] || linkNode.attrs.id;
        const href = targets.get(rid) || linkNode.attrs.location || '';
        const safe = safeSheetLink(href);
        if (!safe) continue;
        const key = cellKey(ref.row, ref.col);
        if (cells[key]) cells[key] = cleanCell({ ...cells[key], link: safe });
      }
    }
    if (truncated) warn('Only the first 200 rows, 26 columns and 5,990 cells were imported.');
    const sheet = finalizeImportedSheet({
      id: `sheet-${index + 1}`, name, cells, maxRow, maxCol, merges, frozenRows, frozenCols, columnWidths, rowHeights,
      hidden: def.attrs.state === 'hidden' || def.attrs.state === 'veryHidden',
    });
    sheets.push(sheet);
  }
  if (sheets.every(sheet => sheet.hidden)) delete sheets[0].hidden;
  let activeIndex = 0;
  const bookViews = xmlFirst(workbookNode, 'bookViews');
  const viewNode = xmlChildren(bookViews, 'workbookView')[0];
  if (viewNode && viewNode.attrs.activeTab !== undefined) activeIndex = clampInt(viewNode.attrs.activeTab, 0, sheets.length - 1, 0);
  if (sheets[activeIndex]?.hidden) activeIndex = Math.max(0, sheets.findIndex(sheet => !sheet.hidden));
  const workbook = { title: '', activeSheetId: sheets[activeIndex]?.id || 'sheet-1', sheets };
  return { workbook, warnings };
}

// ---------------------------------------------------------------------------
// ODS
function parseOdsBorder(raw) {
  const text = String(raw || '').trim();
  const match = /^([0-9.]+)\s*(?:pt|px)?\s+(\w+)\s+(#[0-9a-f]{6})/i.exec(text);
  if (!match) return null;
  const size = Number(match[1]);
  const width = clampInt(size * 2, 1, 4, 1);
  const style = /double/i.test(match[2]) ? 'double' : /dash/i.test(match[2]) ? 'dashed' : /dot/i.test(match[2]) ? 'dotted' : 'solid';
  return { style, width, color: match[3].toLowerCase() };
}

function parseOdsDecimals(node, fallback) {
  const numberNode = xmlDescendants(node, 'number')[0] || xmlDescendants(node, 'scientific-number')[0];
  const raw = numberNode?.attrs?.['number:decimal-places'];
  return clampInt(raw, 0, 4, fallback);
}

function parseOdsDataStyles(doc, dataStyles) {
  for (const local of ['number-style', 'percentage-style', 'currency-style', 'date-style', 'time-style', 'text-style', 'boolean-style']) {
    for (const node of xmlDescendants(doc, local)) {
      const name = node.attrs['style:name'];
      if (!name) continue;
      if (local === 'percentage-style') dataStyles.set(name, { numberFormat: 'percent', decimals: parseOdsDecimals(node, 0) });
      else if (local === 'currency-style') dataStyles.set(name, { numberFormat: 'currency', decimals: parseOdsDecimals(node, 2) });
      else if (local === 'text-style') dataStyles.set(name, { numberFormat: 'text' });
      else if (local === 'time-style') dataStyles.set(name, { numberFormat: 'time' });
      else if (local === 'date-style') {
        const hasTime = ['hours', 'minutes', 'seconds'].some(part => xmlDescendants(node, part).length > 0);
        dataStyles.set(name, { numberFormat: hasTime ? 'datetime' : 'date' });
      } else if (local === 'number-style') {
        if (xmlDescendants(node, 'scientific-number').length) dataStyles.set(name, { numberFormat: 'scientific', decimals: parseOdsDecimals(node, 2) });
        else dataStyles.set(name, { numberFormat: 'number', decimals: parseOdsDecimals(node, 2) });
      }
    }
  }
}

function parseOdsCellStyles(doc, dataStyles, out) {
  for (const styleNode of xmlDescendants(doc, 'style')) {
    const family = styleNode.attrs['style:family'];
    const name = styleNode.attrs['style:name'];
    if (!name) continue;
    if (family === 'table-cell') {
      const style = {};
      const format = {};
      const dataName = styleNode.attrs['style:data-style-name'];
      if (dataName && dataStyles.has(dataName)) Object.assign(format, dataStyles.get(dataName));
      for (const child of styleNode.children) {
        if (!child || typeof child !== 'object') continue;
        const a = child.attrs || {};
        if (child.local === 'text-properties') {
          if (/bold/i.test(a['fo:font-weight'] || '') || Number(a['fo:font-weight']) >= 600) style.bold = true;
          if (/italic|oblique/i.test(a['fo:font-style'] || '')) style.italic = true;
          if (a['style:text-underline-style'] && a['style:text-underline-style'] !== 'none') style.underline = true;
          if (a['style:text-line-through-style'] && a['style:text-line-through-style'] !== 'none') style.strikethrough = true;
          if (/^#[0-9a-f]{6}$/i.test(a['fo:color'] || '')) style.color = a['fo:color'].toLowerCase();
          const familyName = (a['fo:font-family'] || a['style:font-name'] || '').replace(/^['"]|['"]$/g, '').split(',')[0].trim();
          if (familyName) style.fontFamily = familyName;
          const sizeMatch = /([0-9.]+)\s*pt/i.exec(a['fo:font-size'] || '') || /^([0-9.]+)$/.exec(a['fo:font-size'] || '');
          if (sizeMatch) { const size = Number(sizeMatch[1]); if (size >= 6 && size <= 96) style.fontSize = Math.round(size); }
          if (a['style:rotation-angle'] !== undefined) {
            const angle = Number(a['style:rotation-angle']);
            if (Number.isFinite(angle) && Math.abs(angle) >= 1) style.textRotation = angle === -90 && a['style:rotation-scale'] === '100' ? 'stack' : Math.max(-180, Math.min(180, Math.round(angle)));
          }
        } else if (child.local === 'table-cell-properties') {
          if (/^#[0-9a-f]{6}$/i.test(a['fo:background-color'] || '')) style.fill = a['fo:background-color'].toLowerCase();
          const borders = {};
          for (const side of SHEET_BORDER_SIDES) {
            const spec = parseOdsBorder(a['fo:border-' + side]);
            if (spec) borders[side] = spec;
          }
          if (Object.keys(borders).length) style.borders = borders;
          if (a['style:vertical-align'] === 'top' || a['style:vertical-align'] === 'bottom') style.verticalAlign = a['style:vertical-align'];
          if (a['fo:wrap-option'] === 'wrap') style.textWrap = 'wrap';
        } else if (child.local === 'paragraph-properties') {
          if (a['fo:text-align'] === 'center') style.align = 'center';
          else if (a['fo:text-align'] === 'end' || a['fo:text-align'] === 'right') style.align = 'right';
        }
      }
      out.cellStyles.set(name, { style, format });
    } else if (family === 'table-column') {
      const props = styleNode.children.find(child => child && typeof child === 'object' && child.local === 'table-column-properties');
      const raw = props?.attrs?.['style:column-width'] || '';
      const match = /([0-9.]+)\s*in/i.exec(raw);
      if (match) out.columnStyles.set(name, clampInt(Number(match[1]) * 96, 40, 360, 96));
    } else if (family === 'table-row') {
      const props = styleNode.children.find(child => child && typeof child === 'object' && child.local === 'table-row-properties');
      const raw = props?.attrs?.['style:row-height'] || '';
      const match = /([0-9.]+)\s*in/i.exec(raw);
      if (match) out.rowStyles.set(name, clampInt(Number(match[1]) * 96, 20, 260, 24));
    }
  }
}

function odsTimeToString(value) {
  const match = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?$/i.exec(String(value || '').trim());
  if (!match) return '';
  const hours = Number(match[1] || 0), minutes = Number(match[2] || 0), seconds = Math.floor(Number(match[3] || 0));
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function convertOdsReference(inner) {
  const text = String(inner || '').trim();
  if (!text) return '';
  const parts = text.split(':');
  const converted = parts.map(part => {
    let value = part.trim();
    let sheet = '';
    const dot = value.lastIndexOf('.');
    if (dot >= 0) { sheet = value.slice(0, dot); value = value.slice(dot + 1); }
    let prefix = '';
    if (sheet) {
      sheet = sheet.replace(/^\$/, '');
      if (sheet.startsWith("'") && sheet.endsWith("'")) sheet = sheet.slice(1, -1).replace(/''/g, "'");
      else if (sheet.startsWith('$')) sheet = sheet.slice(1);
      prefix = /[^A-Za-z0-9_.]/.test(sheet) || /^[0-9]/.test(sheet) ? `'${sheet.replace(/'/g, "''")}'` : sheet;
    }
    const cell = value.replace(/\$/g, '').toUpperCase();
    return prefix ? `${prefix}!${cell}` : cell;
  });
  if (converted.length === 1) return converted[0];
  const first = converted[0];
  const second = converted[1];
  const secondBang = second.lastIndexOf('!');
  return `${first}:${secondBang >= 0 ? second.slice(secondBang + 1) : second}`;
}

function odsFormulaToVisionary(raw) {
  let text = String(raw || '').trim();
  if (!text) return '';
  if (/^of:/i.test(text)) text = text.slice(3);
  else if (/^oooc:/i.test(text)) text = text.slice(5);
  if (!text.startsWith('=')) text = '=' + text;
  let out = '';
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '"') {
      let j = i + 1;
      while (j < text.length) {
        if (text[j] === '"') { if (text[j + 1] === '"') { j += 2; continue; } j += 1; break; }
        j += 1;
      }
      out += text.slice(i, j); i = j; continue;
    }
    if (ch === "'") {
      let j = i + 1;
      while (j < text.length) {
        if (text[j] === "'") { if (text[j + 1] === "'") { j += 2; continue; } j += 1; break; }
        j += 1;
      }
      out += text.slice(i, j); i = j; continue;
    }
    if (ch === '[') {
      const end = text.indexOf(']', i + 1);
      if (end > i) { out += convertOdsReference(text.slice(i + 1, end)); i = end + 1; continue; }
    }
    if (ch === ';') { out += ','; i += 1; continue; }
    out += ch; i += 1;
  }
  return out.slice(0, 500);
}

function odsCellContent(cellNode) {
  const paragraphs = [];
  const parse = node => {
    for (const child of node?.children || []) {
      if (!child || typeof child !== 'object') continue;
      if (child.local === 'annotation') continue;
      if (child.local === 'p') { paragraphs.push(xmlText(child)); continue; }
      if (child.local === 'list' || child.local === 'list-item' || child.local === 'list-header') parse(child);
    }
  };
  parse(cellNode);
  if (!paragraphs.length) {
    let fallback = '';
    for (const child of cellNode?.children || []) {
      if (typeof child === 'string') fallback += child;
      else if (child && typeof child === 'object' && child.local !== 'annotation') fallback += xmlText(child);
    }
    if (fallback) paragraphs.push(fallback);
  }
  return paragraphs.join('\n');
}

function odsCellLink(cellNode) {
  let found = '';
  const walk = node => {
    for (const child of node?.children || []) {
      if (found || !child || typeof child !== 'object' || child.local === 'annotation') continue;
      if (child.local === 'a') {
        const href = safeSheetLink(child.attrs['xlink:href'] || child.attrs.href || '');
        if (href) { found = href; return; }
      }
      walk(child);
    }
  };
  walk(cellNode);
  return found;
}

function odsCellNote(cellNode) {
  const annotation = xmlChildren(cellNode, 'annotation')[0];
  if (!annotation) return '';
  const paragraphs = xmlDescendants(annotation, 'p').map(node => xmlText(node)).filter(Boolean);
  return cleanImportString(paragraphs.join('\n'), 2000).trim();
}

export function parseOdsWorkbook(inputBytes) {
  const entries = readZipEntries(inputBytes);
  const warnings = [];
  const warn = message => { if (!warnings.includes(message)) warnings.push(message); };
  const mimetypeBytes = zipEntry(entries, 'mimetype');
  if (mimetypeBytes) {
    const mimetype = decodeUtf8Bytes(mimetypeBytes).trim();
    if (mimetype && mimetype !== 'application/vnd.oasis.opendocument.spreadsheet') {
      throw new SheetImportError('unsupported', 'This OpenDocument file is not a spreadsheet.');
    }
  }
  const contentBytes = zipEntry(entries, 'content.xml');
  if (!contentBytes) throw new SheetImportError('unsupported', 'This file is not a valid OpenDocument spreadsheet (.ods).');
  const contentDoc = parseXmlDocument(decodeUtf8Bytes(contentBytes));
  const dataStyles = new Map();
  parseOdsDataStyles(contentDoc, dataStyles);
  const styles = { cellStyles: new Map(), columnStyles: new Map(), rowStyles: new Map() };
  parseOdsCellStyles(contentDoc, dataStyles, styles);
  const stylesBytes = zipEntry(entries, 'styles.xml');
  if (stylesBytes) {
    const stylesDoc = parseXmlDocument(decodeUtf8Bytes(stylesBytes));
    parseOdsDataStyles(stylesDoc, dataStyles);
    parseOdsCellStyles(stylesDoc, dataStyles, styles);
  }
  const spreadsheet = xmlDescendants(contentDoc, 'spreadsheet')[0];
  const tableNodes = xmlChildren(spreadsheet, 'table');
  if (!spreadsheet || !tableNodes.length) throw new SheetImportError('corrupt', 'The OpenDocument spreadsheet has no worksheets.');
  const sheets = [];
  let totalCells = 0;
  const maxSheets = Math.min(tableNodes.length, 20);
  if (tableNodes.length > 20) warn('Only the first 20 worksheets were imported.');
  for (let tableIndex = 0; tableIndex < maxSheets; tableIndex += 1) {
    const table = tableNodes[tableIndex];
    const name = cleanImportString(table.attrs['table:name'], 80).trim() || `Sheet ${tableIndex + 1}`;
    const cells = {};
    const merges = [];
    const rowHeights = {};
    const columnWidths = {};
    let maxRow = 0, maxCol = 0, truncated = false;
    const addCell = (row, col, cell) => {
      if (row < 0 || col < 0 || row >= SHEET_MAX_ROWS || col >= SHEET_MAX_COLS) { truncated = true; return; }
      if (!cell || !Object.keys(cell).length) return;
      if (totalCells >= 5990) { truncated = true; return; }
      cells[cellKey(row, col)] = cell;
      totalCells += 1;
      if (row > maxRow) maxRow = row;
      if (col > maxCol) maxCol = col;
    };
    // Column widths.
    let columnIndex = 0;
    for (const columnNode of xmlChildren(table, 'table-column')) {
      const repeat = clampInt(columnNode.attrs['table:number-columns-repeated'], 1, SHEET_MAX_COLS, 1);
      const styleName = columnNode.attrs['table:style-name'];
      const width = styleName ? styles.columnStyles.get(styleName) : null;
      if (width) for (let c = 0; c < repeat && columnIndex + c < SHEET_MAX_COLS; c += 1) columnWidths[colName(columnIndex + c)] = width;
      columnIndex += repeat;
      if (columnIndex >= SHEET_MAX_COLS) break;
    }
    let rowIndex = 0;
    for (const rowNode of xmlChildren(table, 'table-row')) {
      if (rowIndex >= SHEET_MAX_ROWS) {
        if (xmlChildren(rowNode, 'table-cell').length || xmlChildren(rowNode, 'covered-table-cell').length) truncated = true;
        break;
      }
      const rowRepeat = clampInt(rowNode.attrs['table:number-rows-repeated'], 1, SHEET_MAX_ROWS + 1, 1);
      const rowStyleName = rowNode.attrs['table:style-name'];
      const rowHeight = rowStyleName ? styles.rowStyles.get(rowStyleName) : null;
      const rowCells = [];
      let colIndex = 0;
      for (const cellNode of rowNode.children) {
        if (!cellNode || typeof cellNode !== 'object') continue;
        if (cellNode.local !== 'table-cell' && cellNode.local !== 'covered-table-cell') continue;
        const colRepeat = clampInt(cellNode.attrs['table:number-columns-repeated'], 1, SHEET_MAX_COLS + 1, 1);
        if (cellNode.local === 'covered-table-cell') { colIndex += colRepeat; if (colIndex > SHEET_MAX_COLS + 1) break; continue; }
        if (colIndex >= SHEET_MAX_COLS) { truncated = true; break; }
        const attrs = cellNode.attrs;
        const styleName = attrs['table:style-name'];
        const styleInfo = styleName ? styles.cellStyles.get(styleName) : null;
        const cellExtra = { ...(styleInfo?.style || {}) };
        const format = { ...(styleInfo?.format || {}) };
        const valueType = attrs['office:value-type'] || '';
        const formulaRaw = attrs['table:formula'] || '';
        const formula = odsFormulaToVisionary(formulaRaw);
        if (formulaRaw && formula.length >= 500) warn('Long formulas were shortened to fit the workbook limit.');
        const text = cleanImportString(odsCellContent(cellNode), 1000);
        const link = odsCellLink(cellNode);
        const note = odsCellNote(cellNode);
        let hasValue = false, rawValue;
        if (valueType === 'float' || valueType === 'percentage' || valueType === 'currency') {
          const number = Number(attrs['office:value']);
          if (Number.isFinite(number)) { rawValue = number; hasValue = true; }
          if (!format.numberFormat && valueType === 'percentage') Object.assign(format, { numberFormat: 'percent', decimals: parseOdsDecimals(cellNode, 0) });
          if (!format.numberFormat && valueType === 'currency') format.numberFormat = 'currency';
        } else if (valueType === 'boolean') {
          if (attrs['office:boolean-value'] !== undefined) { rawValue = String(attrs['office:boolean-value']).toLowerCase() === 'true'; hasValue = true; }
          else if (text) { rawValue = /^true$/i.test(text); hasValue = true; }
        } else if (valueType === 'date') {
          if (attrs['office:date-value'] !== undefined) {
            rawValue = cleanImportString(attrs['office:date-value'], 1000).replace('T', ' ').replace(/Z$/i, '');
            hasValue = true;
            if (!format.numberFormat) format.numberFormat = /[ T]\d{1,2}:\d{2}/.test(attrs['office:date-value']) ? 'datetime' : 'date';
          }
        } else if (valueType === 'time') {
          if (attrs['office:time-value'] !== undefined) {
            rawValue = odsTimeToString(attrs['office:time-value']) || cleanImportString(text, 1000);
            hasValue = true;
            if (!format.numberFormat) format.numberFormat = 'time';
          } else if (text) { rawValue = text; hasValue = true; }
        } else if (valueType === 'string' || attrs['office:string-value'] !== undefined) {
          if (attrs['office:string-value'] !== undefined) { rawValue = cleanImportString(attrs['office:string-value'], 1000); hasValue = true; }
          else if (text !== '') { rawValue = text; hasValue = true; }
        } else if (text !== '') {
          rawValue = text; hasValue = true;
        }
        const cell = { ...cellExtra };
        if (format.numberFormat) {
          cell.numberFormat = format.numberFormat;
          if (['number', 'percent', 'currency', 'scientific'].includes(format.numberFormat) && Number.isInteger(format.decimals)) cell.decimals = format.decimals;
        }
        if (hasValue) cell.v = rawValue;
        if (formula) cell.f = formula;
        if (link) cell.link = link;
        if (note) cell.note = note;
        if (!Object.keys(cell).length) { colIndex += colRepeat; continue; }
        const spanCols = clampInt(attrs['table:number-columns-spanned'], 1, SHEET_MAX_COLS, 1);
        const spanRows = clampInt(attrs['table:number-rows-spanned'], 1, SHEET_MAX_ROWS, 1);
        const baseCell = cleanCell(cell);
        const effectiveRepeat = Math.min(colRepeat, SHEET_MAX_COLS - colIndex);
        if (colRepeat > effectiveRepeat) truncated = true;
        for (let repeatIndex = 0; repeatIndex < effectiveRepeat; repeatIndex += 1) {
          rowCells.push({ col: colIndex + repeatIndex, cell: repeatIndex === 0 && effectiveRepeat === 1 ? baseCell : JSON.parse(JSON.stringify(baseCell)), spanCols: repeatIndex === 0 ? spanCols : 1, spanRows: repeatIndex === 0 ? spanRows : 1 });
        }
        colIndex += colRepeat;
      }
      const meaningful = rowCells.length > 0;
      if (!meaningful) {
        rowIndex += rowRepeat;
        if (rowIndex > SHEET_MAX_ROWS) { truncated = true; break; }
        continue;
      }
      const effectiveRepeat = Math.min(rowRepeat, SHEET_MAX_ROWS - rowIndex);
      if (rowRepeat > effectiveRepeat) truncated = true;
      for (let repeatIndex = 0; repeatIndex < effectiveRepeat; repeatIndex += 1) {
        const r = rowIndex + repeatIndex;
        if (rowHeight) rowHeights[String(r + 1)] = rowHeight;
        for (const entry of rowCells) {
          const shifted = repeatIndex === 0 ? entry.cell : JSON.parse(JSON.stringify(entry.cell));
          if (shifted.f) shifted.f = shiftFormulaReferences(shifted.f, repeatIndex, 0);
          addCell(r, entry.col, shifted);
          if ((entry.spanCols > 1 || entry.spanRows > 1) && entry.col + entry.spanCols <= SHEET_MAX_COLS && r + entry.spanRows <= SHEET_MAX_ROWS) {
            merges.push(`${cellKey(r, entry.col)}:${cellKey(r + entry.spanRows - 1, entry.col + entry.spanCols - 1)}`);
          }
        }
      }
      rowIndex += rowRepeat;
    }
    if (truncated) warn('Only the first 200 rows, 26 columns and 5,990 cells were imported.');
    const sheet = finalizeImportedSheet({
      id: `sheet-${tableIndex + 1}`, name, cells, maxRow, maxCol, merges, frozenRows: 0, frozenCols: 0, columnWidths, rowHeights,
      hidden: table.attrs['table:display'] === 'false',
    });
    sheets.push(sheet);
  }
  if (sheets.every(sheet => sheet.hidden)) delete sheets[0].hidden;
  const activeSheet = sheets.find(sheet => !sheet.hidden) || sheets[0];
  const workbook = { title: '', activeSheetId: activeSheet?.id || 'sheet-1', sheets };
  return { workbook, warnings };
}

export function parseWorkbookFile(bytes, fileNameOrFormat, mimeType = '') {
  const format = ['xlsx', 'ods', 'xls', 'text', 'unknown'].includes(String(fileNameOrFormat || '').toLowerCase())
    ? String(fileNameOrFormat).toLowerCase()
    : sheetImportFormat(fileNameOrFormat, mimeType);
  if (format === 'xlsx') return { format, ...parseXlsxWorkbook(bytes) };
  if (format === 'ods') return { format, ...parseOdsWorkbook(bytes) };
  if (format === 'xls') throw new SheetImportError('unsupported', 'Excel 97-2003 (.xls) files are not supported. Save the workbook as .xlsx or .csv and try again.');
  if (format === 'text') throw new SheetImportError('unsupported', 'Use the text import path for CSV, TSV and text files.');
  throw new SheetImportError('unsupported', 'Choose an Excel (.xlsx), OpenDocument (.ods), CSV, TSV or text file.');
}

/** A linked range is a view preference. Never persist it as a workbook change. */
export function sheetSourcePath({ sourceSheetId, sourceTabId, sourceRange }) {
  const query = new URLSearchParams({ item: sourceSheetId });
  if (sourceTabId) query.set('sheet', sourceTabId);
  if (sourceRange) query.set('range', sourceRange);
  return '/dashboard/sheets?' + query.toString();
}

export function sheetSourceSelection(workbook, query) {
  const sheets = workbook.sheets.filter(sheet => !sheet.hidden);
  const requested = query.get('sheet') || workbook.activeSheetId;
  const target = sheets.find(sheet => sheet.id === requested);
  const sheet = target || sheets.find(sheet => sheet.id === workbook.activeSheetId) || sheets[0];
  const raw = query.get('range') || '';
  const bounds = target && raw.length <= 40 && raw.split(':').length <= 2 && parseRange(raw);
  if (!bounds || bounds.r2 >= Math.min(sheet.rowCount || 60, 200) || bounds.c2 >= Math.min(sheet.colCount || 12, 26)) {
    return { sheet, anchor: 'A1', focus: 'A1' };
  }
  return { sheet, anchor: cellKey(bounds.r1, bounds.c1), focus: cellKey(bounds.r2, bounds.c2) };
}
