/**
 * Small deterministic spreadsheet formula engine for Visionary Sheets.
 * Supported syntax: + - * / ^ %, comparisons, strings, parentheses, inline
 * array literals ({1,2;3,4}), cell/range references (including Sheet!A1 and
 * quoted 'Sheet Name'!A1), and the documented functions in sheetFormat.js:
 * aggregates/statistics (SUM, AVERAGE, COUNT*, MEDIAN, PRODUCT, ROUND*,
 * STDEV*, VAR*, RANK, LARGE/SMALL, PERCENTILE, QUARTILE, MODE, SUBTOTAL...),
 * logic/errors (IF, IFS, SWITCH, IFERROR/IFNA, AND/OR/XOR/NOT, IS*, NA),
 * lookup (VLOOKUP, HLOOKUP, XLOOKUP, XMATCH, LOOKUP, INDEX, MATCH, CHOOSE,
 * ROW/COLUMN/ADDRESS), text (CONCAT*, TEXTJOIN, SPLIT, TEXT, FIND, SEARCH with
 * wildcards, SUBSTITUTE, REPLACE, REGEX*, CHAR/CODE, FIXED/DOLLAR) and dates
 * (DATE*, TIME*, EDATE, EOMONTH, NETWORKDAYS, WORKDAY, DAYS360, DATEDIF,
 * YEARFRAC, WEEKDAY/WEEKNUM/ISOWEEKNUM). Argument errors are captured for
 * IF/IFERROR/IS* handlers and propagate through arithmetic and aggregate
 * functions like Google Sheets. SPLIT/REGEXEXTRACT return array values that
 * spill into adjacent empty cells. No eval/new Function, external data calls or
 * macros are accepted.
 */
type Cell = { f?: string; v?: string | number | boolean | null };
type Sheet = { id: string; name: string; cells?: Record<string, Cell> };
type RangeValue = { __range: true; rows: FormulaValue[][]; rowCount: number; colCount: number };
type ArrayValue = { __array: true; values: FormulaValue[] };
export type FormulaValue = number | string | boolean | null | { error: string };
export type EvaluatedWorkbook = Record<string, Record<string, string | number | boolean | null>>;

const ERROR = (code: string): FormulaValue => ({ error: code });
export const isFormulaError = (value: FormulaValue): value is { error: string } => Boolean(value && typeof value === 'object' && 'error' in value);
const isRange = (value: unknown): value is RangeValue => Boolean(value && typeof value === 'object' && '__range' in (value as any));
const isArrayValue = (value: unknown): value is ArrayValue => Boolean(value && typeof value === 'object' && '__array' in (value as any));
const errText = (value: FormulaValue) => isFormulaError(value) ? value.error : null;

function colIndex(letters: string) {
  let value = 0;
  for (const char of letters.toUpperCase()) value = value * 26 + (char.charCodeAt(0) - 64);
  return value - 1;
}
function colName(index: number) {
  let value = index + 1, out = '';
  while (value > 0) { const rem = (value - 1) % 26; out = String.fromCharCode(65 + rem) + out; value = Math.floor((value - 1) / 26); }
  return out;
}
export function parseCellAddress(address: string) {
  const match = /^\$?([A-Za-z]{1,3})\$?([1-9][0-9]{0,4})$/.exec(address.trim());
  if (!match) return null;
  const col = colIndex(match[1]), row = Number(match[2]) - 1;
  if (col < 0 || col > 16383 || row < 0 || row > 99999) return null;
  return { col, row, key: colName(col) + String(row + 1) };
}

type Token = { type: 'num' | 'str' | 'ref' | 'ident' | 'op' | 'punc' | 'eof'; value: string; sheet?: string };
function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const text = source.trim().replace(/^=/, '');
  while (i < text.length) {
    const rest = text.slice(i);
    let match: RegExpExecArray | null;
    if (/^\s/.test(rest)) { i++; continue; }
    if ((match = /^#[A-Z0-9/!?]+/.exec(rest))) { tokens.push({ type: 'str', value: match[0] }); i += match[0].length; continue; }
    if ((match = /^"(?:[^"]|"")*"/.exec(rest))) { tokens.push({ type: 'str', value: match[0].slice(1, -1).replace(/""/g, '"') }); i += match[0].length; continue; }
    if ((match = /^(?:'((?:[^']|'')+)'|([A-Za-z_][A-Za-z0-9_ ]*))!(\$?[A-Za-z]{1,3}\$?[1-9][0-9]{0,4})/.exec(rest))) {
      tokens.push({ type: 'ref', value: match[3], sheet: (match[1] || match[2] || '').replace(/''/g, "'") }); i += match[0].length; continue;
    }
    if ((match = /^(\$?[A-Za-z]{1,3}\$?[1-9][0-9]{0,4})(?![A-Za-z0-9_(])/.exec(rest))) {
      tokens.push({ type: 'ref', value: match[1] }); i += match[0].length; continue;
    }
    if ((match = /^([0-9]+(?:\.[0-9]+)?|\.[0-9]+)/.exec(rest))) { tokens.push({ type: 'num', value: match[1] }); i += match[1].length; continue; }
    if ((match = /^[A-Za-z_][A-Za-z0-9_.]*/.exec(rest))) { tokens.push({ type: 'ident', value: match[0] }); i += match[0].length; continue; }
    if ((match = /^(<=|>=|<>|[+\-*/^%&<>=])/.exec(rest))) { tokens.push({ type: 'op', value: match[1] }); i += match[1].length; continue; }
    if ((match = /^[(),:;{}]/.exec(rest))) { tokens.push({ type: 'punc', value: match[0] }); i += match[0].length; continue; }
    throw ERROR('#VALUE!');
  }
  tokens.push({ type: 'eof', value: '' });
  return tokens;
}

const parseNumberText = (text: string): number | null => {
  let source = text.trim();
  if (!source) return null;
  let negative = false;
  if (/^\(.*\)$/.test(source)) { negative = true; source = source.slice(1, -1).trim(); }
  let percent = false;
  if (source.endsWith('%')) { percent = true; source = source.slice(0, -1).trim(); }
  source = source.replace(/^[$€£¥₹]\s*/, '').replace(/\s*[$€£¥₹]$/, '').replace(/,/g, '');
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(source)) return null;
  let parsed = Number(source);
  if (!Number.isFinite(parsed)) return null;
  if (negative) parsed = -Math.abs(parsed);
  if (percent) parsed /= 100;
  return parsed;
};
const asNumber = (value: FormulaValue): number => {
  if (isFormulaError(value)) throw value;
  if (value === null || value === '') return 0;
  if (typeof value === 'number') return value;
  if (typeof value === 'boolean') return value ? 1 : 0;
  const parsed = parseNumberText(String(value));
  if (parsed === null || !Number.isFinite(parsed)) throw ERROR('#VALUE!');
  return parsed;
};
const asText = (value: any): string => {
  if (isFormulaError(value)) throw value;
  if (isArrayValue(value)) return asText(value.values[0] ?? '');
  if (isRange(value)) return asText(value.rows[0]?.[0] ?? '');
  if (value === null || value === undefined) return '';
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  return String(value);
};
const asBool = (value: FormulaValue): boolean => {
  if (isFormulaError(value)) throw value;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  return Boolean(value);
};
const flatten = (values: any[]): FormulaValue[] => values.flatMap(value => isRange(value) ? flatten(value.rows.flat()) : isArrayValue(value) ? flatten(value.values) : Array.isArray(value) ? flatten(value) : [value]);
const asRange = (value: FormulaValue | RangeValue | ArrayValue): RangeValue => isRange(value)
  ? value
  : isArrayValue(value)
    ? { __range: true, rows: [value.values], rowCount: 1, colCount: value.values.length }
    : { __range: true, rows: [[value as FormulaValue]], rowCount: 1, colCount: 1 };
// Aggregate functions propagate the first error found in their ranges/arguments, matching spreadsheet behaviour.
const throwIfError = (values: FormulaValue[]) => {
  const bad = values.find(value => isFormulaError(value));
  if (bad) throw bad;
};
const wildcard = (text: string) => new RegExp('^' + String(text).replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$', 'i');
const matchesCriteria = (value: unknown, criteria: unknown): boolean => {
  if (isFormulaError(value as FormulaValue)) return false;
  if (typeof criteria === 'number') return Number(value) === criteria;
  if (typeof criteria === 'boolean') return Boolean(value) === criteria;
  const raw = typeof criteria === 'string' ? criteria.trim() : String(criteria ?? '');
  const parsed = /^(>=|<=|<>|>|<|=)(.*)$/.exec(raw);
  const op = parsed ? parsed[1] : '=';
  const rhs = parsed ? parsed[2].trim() : raw;
  const rhsNumber = rhs !== '' && Number.isFinite(Number(rhs)) ? Number(rhs) : null;
  const leftNumber = typeof value === 'number' ? value : (typeof value !== 'boolean' && value !== null && value !== '' && Number.isFinite(Number(value)) ? Number(value) : null);
  if (op === '=' || op === '<>') {
    let equal: boolean;
    if (rhsNumber !== null && leftNumber !== null) equal = leftNumber === rhsNumber;
    else if (rhs === '' && (value === null || value === '')) equal = true;
    else if (/[*?]/.test(rhs) && op === '=') equal = typeof value === 'string' && wildcard(rhs).test(value);
    else equal = String(value ?? '').toLowerCase() === rhs.toLowerCase();
    return op === '=' ? equal : !equal;
  }
  if (leftNumber === null || rhsNumber === null) return false;
  if (op === '>') return leftNumber > rhsNumber;
  if (op === '>=') return leftNumber >= rhsNumber;
  if (op === '<') return leftNumber < rhsNumber;
  return leftNumber <= rhsNumber;
};
const compareLookup = (left: unknown, right: unknown): number => {
  const a = typeof left === 'number' ? left : Number(left);
  const b = typeof right === 'number' ? right : Number(right);
  if (String(left ?? '').trim() !== '' && String(right ?? '').trim() !== '' && Number.isFinite(a) && Number.isFinite(b)) return a - b;
  return String(left ?? '').toLowerCase().localeCompare(String(right ?? '').toLowerCase());
};
const numericValue = (value: FormulaValue): number | null => {
  if (isFormulaError(value)) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) return Number(value);
  return null;
};
const equalValues = (left: FormulaValue, right: FormulaValue): boolean => {
  if (isFormulaError(left) || isFormulaError(right)) return false;
  if (typeof left === 'number' && typeof right === 'number') return left === right;
  if (typeof left === 'boolean' && typeof right === 'boolean') return left === right;
  return String(left ?? '').toLowerCase() === String(right ?? '').toLowerCase();
};
const SHEET_EPOCH_MS = Date.UTC(1899, 11, 30);
const parseSheetDate = (value: FormulaValue): Date | null => {
  if (isFormulaError(value) || (typeof value !== 'string' && typeof value !== 'number')) return null;
  if (typeof value === 'number') {
    const date = new Date(SHEET_EPOCH_MS + value * 86400000);
    return Number.isFinite(date.getTime()) ? date : null;
  }
  const text = String(value).trim();
  if (!text) return null;
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}(?:\.\d+)?))?)?$/.exec(text);
  if (match) {
    const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
    const hour = Number(match[4] || 0), minute = Number(match[5] || 0), second = Number(match[6] || 0);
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
    return new Date(SHEET_EPOCH_MS + (hour * 3600 + minute * 60 + second) * 1000);
  }
  const parsed = Date.parse(text);
  return Number.isFinite(parsed) ? new Date(parsed) : null;
};
const isoDate = (date: Date) => date.toISOString().slice(0, 10);
const dateAddDays = (date: Date, days: number) => new Date(date.getTime() + Math.round(days) * 86400000);
const dateAddMonths = (date: Date, months: number) => {
  const targetMonth = date.getUTCMonth() + Math.trunc(months);
  const year = date.getUTCFullYear() + Math.floor(targetMonth / 12);
  const month = ((targetMonth % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(date.getUTCDate(), lastDay)));
};
const weekend = (date: Date) => { const day = date.getUTCDay(); return day === 0 || day === 6; };
const dateKey = (date: Date) => isoDate(date);
const collectHolidays = (args: FormulaValue[], index: number): Set<string> => {
  const out = new Set<string>();
  if (args[index] === undefined) return out;
  for (const value of flatten([args[index]])) {
    const date = parseSheetDate(value);
    if (!date) throw ERROR('#VALUE!');
    out.add(dateKey(date));
  }
  return out;
};
const roundTo = (value: number, digits = 10) => Number(value.toPrecision(digits));
const properCase = (text: string) => text.toLowerCase().replace(/(^|[^A-Za-z'])([a-z])/g, (_, prefix, letter) => prefix + letter.toUpperCase());
// Decimal-correct rounding: shift the exponent through the decimal string so 1.005 rounds like Sheets, not binary floating point.
const shiftDecimal = (value: number, digits: number) => {
  const text = String(value);
  return /e/i.test(text) ? value * Math.pow(10, digits) : Number(text + 'e' + digits);
};
const unshiftDecimal = (value: number, digits: number) => {
  const text = String(value);
  return /e/i.test(text) ? value / Math.pow(10, digits) : Number(text + 'e' + (-digits));
};
const roundHalfAway = (value: number, digits = 0) => {
  if (!Number.isFinite(value)) return value;
  const shifted = shiftDecimal(value, digits);
  const rounded = Math.sign(shifted) * Math.round(Math.abs(shifted));
  const result = unshiftDecimal(rounded, digits);
  return Object.is(result, -0) ? 0 : result;
};
const roundDirected = (value: number, digits: number, up: boolean) => {
  if (!Number.isFinite(value)) return value;
  const shifted = shiftDecimal(value, digits);
  const magnitude = Math.abs(shifted);
  const rounded = up ? Math.ceil(magnitude - 1e-9) : Math.floor(magnitude + 1e-9);
  const result = unshiftDecimal(Math.sign(shifted) * rounded, digits);
  return Object.is(result, -0) ? 0 : result;
};
const MONTHS_FULL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS_FULL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const DAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DATE_TOKENS = /yyyy|yy|mmmm|mmm|mm|m|dddd|ddd|dd|d|hh|h|ss|s|am\/pm|a\/p/gi;
const formatSheetDateText = (date: Date, pattern: string) => {
  const hasAmPm = /am\/pm|a\/p/i.test(pattern.replace(/"[^"]*"/g, ''));
  const tokens: Array<{ type: 'lit' | 'tok'; value: string }> = [];
  let literal = '';
  let i = 0;
  const flush = () => { if (literal) { tokens.push({ type: 'lit', value: literal }); literal = ''; } };
  while (i < pattern.length) {
    const ch = pattern[i];
    if (ch === '"') {
      let j = i + 1;
      while (j < pattern.length && pattern[j] !== '"') j += 1;
      literal += pattern.slice(i + 1, j); i = Math.min(pattern.length, j + 1); continue;
    }
    if (ch === '\\' && i + 1 < pattern.length) { literal += pattern[i + 1]; i += 2; continue; }
    const rest = pattern.slice(i);
    const match = DATE_TOKENS.exec(rest);
    DATE_TOKENS.lastIndex = 0;
    if (match && match.index === 0) { flush(); tokens.push({ type: 'tok', value: match[0].toLowerCase() }); i += match[0].length; continue; }
    literal += ch; i += 1;
  }
  flush();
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
    else if (value === 'mmmm') out += MONTHS_FULL[date.getUTCMonth()];
    else if (value === 'mmm') out += MONTHS_SHORT[date.getUTCMonth()];
    else if (isMinute) out += value === 'mm' ? String(minute).padStart(2, '0') : String(minute);
    else if (value === 'mm') out += String(date.getUTCMonth() + 1).padStart(2, '0');
    else if (value === 'm') out += String(date.getUTCMonth() + 1);
    else if (value === 'dddd') out += DAYS_FULL[date.getUTCDay()];
    else if (value === 'ddd') out += DAYS_SHORT[date.getUTCDay()];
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
};
const isSheetDatePattern = (pattern: string) => {
  const bare = pattern.replace(/"[^"]*"/g, '').replace(/\\./g, '');
  return /(?:y{2,}|d{1,4}|h{1,2}|s{1,2}|am\/pm|a\/p)/i.test(bare) && !/[0#]/.test(bare);
};
const formatSheetNumberText = (value: number, pattern: string): string | null => {
  const sections: string[] = [];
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
  let section = sections[0];
  let negative = value < 0;
  if (negative && sections.length >= 2) { section = sections[1]; negative = false; }
  else if (value === 0 && sections.length >= 3) section = sections[2];
  const unquoted = section.replace(/"([^"]*)"/g, (_, literal) => '\u0001' + literal + '\u0001').replace(/\\(.)/g, '$1');
  const sci = /[0#]+(?:\.[0#]+)?E[+-][0#]+/i.exec(unquoted);
  if (sci) {
    const restore = (text: string) => text.replace(/\u0001([^\u0001]*)\u0001/g, '$1');
    const prefix = restore(unquoted.slice(0, sci.index));
    const suffix = restore(unquoted.slice(sci.index + sci[0].length));
    const dot = sci[0].indexOf('.');
    const decimals = dot >= 0 ? sci[0].slice(dot + 1).split(/E/i)[0].length : 0;
    const exponentDigits = /E[+-]([0#]+)/i.exec(sci[0])?.[1].length || 2;
    const [mantissa, exponent] = Math.abs(value).toExponential(decimals).split('e');
    const expSign = exponent.startsWith('-') ? '-' : '+';
    return `${negative ? '-' : ''}${prefix}${mantissa}${/e/i.test(unquoted) ? (sci[0].includes('E') ? 'E' : 'e') : 'E'}${expSign}${exponent.replace(/^[+-]/, '').padStart(exponentDigits, '0')}${suffix}`;
  }
  const placeholder = /[0#][0#,]*(\.[0#]+)?/.exec(unquoted);
  if (!placeholder) return null;
  const token = placeholder[0];
  const restore = (text: string) => text.replace(/\u0001([^\u0001]*)\u0001/g, '$1');
  let prefix = restore(unquoted.slice(0, placeholder.index));
  let suffix = restore(unquoted.slice(placeholder.index + token.length));
  let percent = false;
  if (suffix.includes('%')) { percent = true; suffix = suffix.replace('%', ''); }
  if (prefix.includes('%')) { percent = true; prefix = prefix.replace('%', ''); }
  const dot = token.indexOf('.');
  const integerPart = dot >= 0 ? token.slice(0, dot) : token;
  const decimals = dot >= 0 ? token.slice(dot + 1).length : 0;
  const grouping = integerPart.includes(',');
  const minimumInteger = integerPart.replace(/[,#]/g, '').length;
  const scaled = roundHalfAway((negative ? -1 : 1) * (percent ? Math.abs(value) * 100 : Math.abs(value)), decimals);
  const magnitude = Math.abs(scaled);
  let formatted = new Intl.NumberFormat('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals, useGrouping: grouping }).format(magnitude);
  if (minimumInteger > 1) {
    const [intPart, fraction] = formatted.split('.');
    const digits = intPart.replace(/,/g, '').padStart(minimumInteger, '0');
    const grouped = grouping ? digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : digits;
    formatted = fraction !== undefined ? `${grouped}.${fraction}` : grouped;
  }
  return `${negative ? '-' : ''}${prefix}${formatted}${suffix}${percent ? '%' : ''}`;
};
const formatSheetText = (value: any, pattern: FormulaValue): FormulaValue => {
  if (isFormulaError(value)) return value;
  if (isFormulaError(pattern)) return pattern;
  const fmt = asText(pattern);
  if (!fmt) return ERROR('#VALUE!');
  if (isSheetDatePattern(fmt)) {
    const date = parseSheetDate(value);
    return date ? formatSheetDateText(date, fmt) : ERROR('#VALUE!');
  }
  if (fmt.includes('@')) return fmt.replace(/@/g, asText(value));
  const numeric = typeof value === 'number' ? value
    : typeof value === 'boolean' ? (value ? 1 : 0)
      : (String(value ?? '').trim() !== '' && Number.isFinite(Number(value)) ? Number(value) : null);
  if (numeric === null) return /[0#]/.test(fmt) ? ERROR('#VALUE!') : fmt;
  const formatted = formatSheetNumberText(numeric, fmt);
  return formatted === null ? fmt : formatted;
};
const safeRegex = (pattern: string, flags = ''): RegExp => {
  if (!pattern || pattern.length > 200) throw ERROR('#VALUE!');
  if (/\\[1-9]|\\k<|\(\?[=!<]/.test(pattern)) throw ERROR('#VALUE!');
  try { return new RegExp(pattern, flags); } catch { throw ERROR('#VALUE!'); }
};
const wildcardSearch = (needle: string, haystack: string, start: number): number => {
  let source = '';
  for (let i = 0; i < needle.length; i += 1) {
    const ch = needle[i];
    if (ch === '~' && i + 1 < needle.length) { source += needle[i + 1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); i += 1; }
    else if (ch === '*') source += '.*';
    else if (ch === '?') source += '.';
    else source += ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  const match = new RegExp(source, 'i').exec(haystack.slice(start));
  return match ? start + match.index : -1;
};
const errorRank: Record<string, number> = { '#NULL!': 1, '#DIV/0!': 2, '#VALUE!': 3, '#REF!': 4, '#NAME?': 5, '#NUM!': 6, '#N/A': 7 };

export function evaluateWorkbook(sheetsInput: unknown): EvaluatedWorkbook {
  if (!Array.isArray(sheetsInput) || sheetsInput.length === 0 || sheetsInput.length > 20) throw ERROR('#VALUE!');
  const sheets = sheetsInput as Sheet[];
  const byId = new Map(sheets.map(sheet => [String(sheet.id), sheet]));
  const byName = new Map(sheets.map(sheet => [String(sheet.name || '').toLowerCase(), sheet]));
  byName.set(sheets[0].id.toLowerCase(), sheets[0]);
  const cache = new Map<string, FormulaValue>();
  const spillValues = new Map<string, FormulaValue[]>();
  const visiting = new Set<string>();
  const locate = (ref: string, sheetName?: string, currentSheet?: Sheet) => {
    const address = parseCellAddress(ref);
    if (!address) throw ERROR('#REF!');
    const target = sheetName ? (byName.get(sheetName.toLowerCase()) || byId.get(sheetName)) : currentSheet;
    if (!target) throw ERROR('#REF!');
    return { sheet: target, key: address.key };
  };
  const cellValue = (sheet: Sheet, key: string, raw = false): FormulaValue => {
    const cacheKey = `${sheet.id}!${key.toUpperCase()}`;
    if (!raw && cache.has(cacheKey)) return cache.get(cacheKey)!;
    if (!raw && visiting.has(cacheKey)) return ERROR('#CIRCULAR!');
    const cell = sheet.cells?.[key] || sheet.cells?.[key.toUpperCase()];
    if (!cell) return null;
    if (typeof cell.f === 'string' && cell.f.trim().startsWith('=')) {
      if (!raw) { visiting.add(cacheKey); }
      let value: any;
      try { value = evaluateExpression(cell.f, sheet, key); }
      catch (error) { value = isFormulaError(error as any) ? error as FormulaValue : ERROR('#VALUE!'); }
      if (isArrayValue(value)) {
        const values = value.values.length ? value.values : [null];
        spillValues.set(`${sheet.id}!${key.toUpperCase()}`, values);
        value = values[0] ?? null;
      }
      if (!raw) { visiting.delete(cacheKey); cache.set(cacheKey, value); }
      return value;
    }
    if (cell.v === undefined || cell.v === null) return null;
    return cell.v;
  };
  const rangeValue = (start: Token, end: Token, currentSheet: Sheet): RangeValue => {
    const a = locate(start.value, start.sheet, currentSheet), b = locate(end.value, end.sheet || start.sheet, currentSheet);
    if (a.sheet !== b.sheet) throw ERROR('#REF!');
    const c1 = parseCellAddress(a.key)!.col, r1 = parseCellAddress(a.key)!.row;
    const c2 = parseCellAddress(b.key)!.col, r2 = parseCellAddress(b.key)!.row;
    const count = (Math.abs(c2 - c1) + 1) * (Math.abs(r2 - r1) + 1);
    if (count > 6000) throw ERROR('#REF!');
    const rows: FormulaValue[][] = [];
    for (let r = Math.min(r1, r2); r <= Math.max(r1, r2); r++) {
      const row: FormulaValue[] = [];
      for (let c = Math.min(c1, c2); c <= Math.max(c1, c2); c++) row.push(cellValue(a.sheet, colName(c) + String(r + 1)));
      rows.push(row);
    }
    return { __range: true, rows, rowCount: rows.length, colCount: rows[0]?.length || 0, origin: { row: Math.min(r1, r2), col: Math.min(c1, c2) } } as any;
  };
  const evaluateExpression = (formula: string, sheet: Sheet, currentKey = 'A1'): FormulaValue => {
    const tokens = tokenize(formula);
    let pos = 0;
    const peek = () => tokens[pos];
    const next = () => tokens[pos++];
    const eat = (value: string) => { if (peek().value === value) { pos++; return true; } return false; };
    const expect = (value: string) => { if (!eat(value)) throw ERROR('#VALUE!'); };
    const primary = (): FormulaValue => {
      const token = next();
      if (token.type === 'num') return Number(token.value);
      if (token.type === 'str') { if (/^#[A-Z0-9/!?]+$/.test(token.value)) return ERROR(token.value); return token.value; }
      if (token.type === 'op' && token.value === '-') return -asNumber(primary());
      if (token.type === 'op' && token.value === '+') return asNumber(primary());
      if (token.type === 'punc' && token.value === '(') { const value = comparison(); expect(')'); return value; }
      if (token.type === 'punc' && token.value === '{') {
        const rows: FormulaValue[][] = [];
        let row: FormulaValue[] = [];
        if (eat('}')) return { __array: true, values: [] } as any;
        for (;;) {
          row.push(comparison());
          if (eat(',')) continue;
          if (eat(';')) { rows.push(row); row = []; continue; }
          expect('}'); rows.push(row); break;
        }
        if (rows.length === 1) return { __array: true, values: rows[0] } as any;
        return { __range: true, rows, rowCount: rows.length, colCount: rows[0].length } as any;
      }
      if (token.type === 'ref') {
        if (peek().type === 'punc' && peek().value === ':') {
          next(); const end = next(); if (end.type !== 'ref') throw ERROR('#VALUE!');
          return rangeValue(token, end, sheet) as any;
        }
        const target = locate(token.value, token.sheet, sheet);
        return cellValue(target.sheet, target.key);
      }
      if (token.type === 'ident') {
        const name = token.value.toUpperCase();
        if ((name === 'TRUE' || name === 'FALSE') && !(peek().type === 'punc' && peek().value === '(')) return name === 'TRUE';
        if (peek().type === 'punc' && peek().value === '(') {
          next();
          const args: FormulaValue[] = [];
          if (!eat(')')) {
            do {
              const first = peek();
              const second = tokens[pos + 1];
              // Capture argument errors as values so IF/IFERROR/IS* can inspect them; other
              // functions rethrow them (asNumber/asText/aggregate helpers) like Sheets does.
              try {
                if (first.type === 'ref' && second?.type === 'punc' && second.value === ':') {
                  next(); next(); const end = next(); if (end.type !== 'ref') throw ERROR('#VALUE!');
                  args.push(rangeValue(first, end, sheet) as any);
                } else args.push(comparison());
              } catch (error) {
                if (isFormulaError(error as any)) args.push(error as FormulaValue);
                else throw error;
              }
            } while (eat(',') || eat(';'));
            expect(')');
          }
          return callFunction(name, args);
        }
        throw ERROR('#NAME?');
      }
      throw ERROR('#VALUE!');
    };
    const power = (): FormulaValue => {
      let left = primary();
      while (peek().type === 'op' && (peek().value === '^' || peek().value === '%')) {
        const op = next().value;
        if (op === '%') left = asNumber(left) / 100;
        else { const right = primary(); left = Math.pow(asNumber(left), asNumber(right)); if (!Number.isFinite(asNumber(left))) throw ERROR('#NUM!'); }
      }
      return left;
    };
    const unary = () => power();
    const multiplicative = (): FormulaValue => {
      let left = unary();
      while (peek().type === 'op' && ['*', '/'].includes(peek().value)) {
        const op = next().value; const right = unary();
        if (op === '/') {
          const divisor = asNumber(right);
          if (divisor === 0) throw ERROR('#DIV/0!');
          left = asNumber(left) / divisor;
        } else left = asNumber(left) * asNumber(right);
        if (!Number.isFinite(asNumber(left))) throw ERROR('#NUM!');
      }
      return left;
    };
    const additive = (): FormulaValue => {
      let left = multiplicative();
      while (peek().type === 'op' && ['+', '-', '&'].includes(peek().value)) {
        const op = next().value; const right = multiplicative();
        if (op === '+') left = asNumber(left) + asNumber(right);
        else if (op === '-') left = asNumber(left) - asNumber(right);
        else left = asText(left) + asText(right);
      }
      return left;
    };
    const comparison = (): FormulaValue => {
      let left = additive();
      while (peek().type === 'op' && ['=', '<>', '<', '<=', '>', '>='].includes(peek().value)) {
        const op = next().value; const right = additive();
        const bothNumbers = typeof left === 'number' && typeof right === 'number';
        const a: any = bothNumbers ? left : asText(left).toLowerCase();
        const b: any = bothNumbers ? right : asText(right).toLowerCase();
        left = op === '=' ? a === b : op === '<>' ? a !== b : op === '<' ? a < b : op === '<=' ? a <= b : op === '>' ? a > b : a >= b;
      }
      return left;
    };
    const callFunction = (name: string, args: FormulaValue[]): FormulaValue => {
      try {
        if (name === 'IF') {
          if (args.length < 2 || args.length > 3) return ERROR('#VALUE!');
          if (isFormulaError(args[0])) return args[0];
          const condition = asBool(args[0]); const picked = condition ? args[1] : (args[2] ?? false);
          if (isRange(picked) || Array.isArray(picked)) return ERROR('#VALUE!');
          return picked;
        }
        if (name === 'IFERROR') {
          if (args.length < 1 || args.length > 2) return ERROR('#VALUE!');
          const first = args[0];
          if (isFormulaError(first)) return args[1] ?? '';
          return first;
        }
        const flat = flatten(args);
        // Direct numeric/boolean arguments count as numbers (TRUE=1), while text and booleans inside
        // cell ranges are ignored — the same rule spreadsheets use for SUM/COUNT/AVERAGE.
        const numbersFrom = (list: any[]) => list.flatMap(arg => {
          if (isRange(arg)) return arg.rows.flat().filter((value): value is number => typeof value === 'number' && Number.isFinite(value));
          if (isArrayValue(arg)) return arg.values.filter((value): value is number => typeof value === 'number' && Number.isFinite(value));
          if (Array.isArray(arg)) return [];
          if (typeof arg === 'number' && Number.isFinite(arg)) return [arg];
          if (typeof arg === 'boolean') return [arg ? 1 : 0];
          return [];
        });
        const numbers = () => numbersFrom(args);
        // SUM/AVERAGE/MIN/MAX/MEDIAN/PRODUCT and friends surface errors inside their ranges.
        if (['SUM', 'AVERAGE', 'MIN', 'MAX', 'MEDIAN', 'PRODUCT', 'SUMSQ'].includes(name)) throwIfError(flat);
        if (name === 'SUM') return numbers().reduce((a, b) => a + b, 0);
        if (name === 'AVERAGE') { const list = numbers(); if (!list.length) return ERROR('#DIV/0!'); return list.reduce((a, b) => a + b, 0) / list.length; }
        if (name === 'MIN') { const list = numbers(); return list.length ? Math.min(...list) : 0; }
        if (name === 'MAX') { const list = numbers(); return list.length ? Math.max(...list) : 0; }
        if (name === 'COUNT') return numbers().length;
        // COUNTA counts every non-empty entry including errors and empty-text formula results, matching Sheets.
        if (name === 'COUNTA') return flat.filter(value => value !== null).length;
        if (name === 'COUNTBLANK') return flatten(args).filter(value => value === null || value === '').length;
        if (name === 'AND') { if (!args.length) return ERROR('#VALUE!'); return flat.every(value => asBool(value === null ? false : value)); }
        if (name === 'OR') { if (!args.length) return ERROR('#VALUE!'); return flat.some(value => asBool(value === null ? false : value)); }
        if (name === 'NOT') { if (args.length !== 1) return ERROR('#VALUE!'); return !asBool(args[0] ?? false); }
        if (name === 'ROUND') {
          if (args.length < 1 || args.length > 2) return ERROR('#VALUE!');
          const digits = args[1] === undefined ? 0 : Math.trunc(asNumber(args[1]));
          return roundHalfAway(asNumber(args[0]), digits);
        }
        if (name === 'ROUNDUP' || name === 'ROUNDDOWN') {
          if (args.length < 1 || args.length > 2) return ERROR('#VALUE!');
          const digits = args[1] === undefined ? 0 : Math.trunc(asNumber(args[1]));
          return roundDirected(asNumber(args[0]), digits, name === 'ROUNDUP');
        }
        if (name === 'ABS') return Math.abs(asNumber(args[0] ?? 0));
        if (name === 'SQRT') { const n = asNumber(args[0] ?? 0); if (n < 0) return ERROR('#NUM!'); return Math.sqrt(n); }
        if (name === 'POWER') { const result = Math.pow(asNumber(args[0] ?? 0), asNumber(args[1] ?? 0)); if (!Number.isFinite(result)) return ERROR('#NUM!'); return result; }
        if (name === 'MEDIAN') { const list = numbers().sort((a, b) => a - b); if (!list.length) return ERROR('#NUM!'); const mid = Math.floor(list.length / 2); return list.length % 2 ? list[mid] : (list[mid - 1] + list[mid]) / 2; }
        if (name === 'PRODUCT') { const list = numbers(); return list.length ? list.reduce((a, b) => a * b, 1) : 0; }
        if (name === 'SUMIF' || name === 'AVERAGEIF') {
          if (args.length < 2 || args.length > 3) return ERROR('#VALUE!');
          const source = asRange(args[0]), target = args[2] === undefined ? source : asRange(args[2]);
          let total = 0, count = 0;
          for (let r = 0; r < source.rowCount; r++) for (let c = 0; c < source.colCount; c++) {
            if (!matchesCriteria(source.rows[r][c], args[1])) continue;
            const raw = target.rows[r]?.[c];
            const numeric = typeof raw === 'number' ? raw : (typeof raw === 'string' && raw.trim() !== '' && Number.isFinite(Number(raw)) ? Number(raw) : null);
            if (numeric !== null) { total += numeric; count += 1; }
          }
          if (name === 'SUMIF') return total;
          return count ? total / count : ERROR('#DIV/0!');
        }
        if (name === 'COUNTIF') {
          if (args.length !== 2) return ERROR('#VALUE!');
          const range = asRange(args[0]);
          let count = 0;
          for (const row of range.rows) for (const value of row) if (matchesCriteria(value, args[1])) count += 1;
          return count;
        }
        if (name === 'VLOOKUP') {
          if (args.length < 3 || args.length > 4 || !isRange(args[1])) return ERROR('#VALUE!');
          if (isFormulaError(args[0])) return args[0];
          const table = args[1], column = Math.trunc(asNumber(args[2]));
          if (column < 1 || column > table.colCount) return ERROR('#REF!');
          const approximate = args[3] === undefined ? true : asBool(args[3]);
          let found: FormulaValue | undefined;
          if (!approximate) {
            for (const row of table.rows) if (matchesCriteria(row[0], args[0])) { found = row[column - 1]; break; }
          } else {
            for (const row of table.rows) if (compareLookup(row[0], args[0]) <= 0) found = row[column - 1];
          }
          if (found === undefined) return ERROR('#N/A');
          return found ?? '';
        }
        if (name === 'INDEX') {
          if (args.length < 2 || args.length > 3 || (!isRange(args[0]) && !isArrayValue(args[0]))) return ERROR('#VALUE!');
          const table = asRange(args[0]), rowIndex = Math.trunc(asNumber(args[1])), columnIndex = args[2] === undefined ? 1 : Math.trunc(asNumber(args[2]));
          if (rowIndex < 1 || rowIndex > table.rowCount || columnIndex < 1 || columnIndex > table.colCount) return ERROR('#REF!');
          return table.rows[rowIndex - 1][columnIndex - 1] ?? '';
        }
        if (name === 'MATCH') {
          if (args.length < 2 || args.length > 3) return ERROR('#VALUE!');
          const list = flatten([args[1]]), mode = args[2] === undefined ? 1 : Math.trunc(asNumber(args[2]));
          let index = -1;
          for (let i = 0; i < list.length; i++) {
            const value = list[i];
            if (mode === 0) { if (matchesCriteria(value, args[0])) { index = i; break; } }
            else if (mode > 0) { if (compareLookup(value, args[0]) <= 0) index = i; else if (index >= 0) break; }
            else { if (compareLookup(value, args[0]) >= 0) index = i; else if (index >= 0) break; }
          }
          return index >= 0 ? index + 1 : ERROR('#N/A');
        }
        if (name === 'CONCAT') return flat.map(value => asText(value)).join('');
        if (name === 'TEXT') {
          if (args.length !== 2) return ERROR('#VALUE!');
          return formatSheetText(args[0], args[1]);
        }
        if (name === 'LEN') return asText(args[0] ?? '').length;
        if (name === 'UPPER') return asText(args[0] ?? '').toUpperCase();
        if (name === 'LOWER') return asText(args[0] ?? '').toLowerCase();
        if (name === 'TRIM') return asText(args[0] ?? '').trim().replace(/\s+/g, ' ');
        if (name === 'LEFT') { const count = args[1] === undefined ? 1 : Math.max(0, Math.trunc(asNumber(args[1]))); return asText(args[0] ?? '').slice(0, count); }
        if (name === 'RIGHT') { const count = args[1] === undefined ? 1 : Math.max(0, Math.trunc(asNumber(args[1]))); const text = asText(args[0] ?? ''); return count ? text.slice(-count) : ''; }
        if (name === 'MID') { const start = Math.max(1, Math.trunc(asNumber(args[1] ?? 1))), count = Math.max(0, Math.trunc(asNumber(args[2] ?? 0))); return asText(args[0] ?? '').slice(start - 1, start - 1 + count); }
        if (name === 'VALUE') {
          if (args.length !== 1) return ERROR('#VALUE!');
          const text = asText(args[0]).trim();
          const number = parseNumberText(text);
          if (number === null) return ERROR('#VALUE!');
          return number;
        }
        if (name === 'TODAY') { if (args.length) return ERROR('#VALUE!'); return new Date().toISOString().slice(0, 10); }
        if (name === 'NOW') { if (args.length) return ERROR('#VALUE!'); return new Date().toISOString().slice(0, 16).replace('T', ' '); }
        if (name === 'DATE') {
          if (args.length !== 3) return ERROR('#VALUE!');
          const year = Math.trunc(asNumber(args[0])), month = Math.trunc(asNumber(args[1])), day = Math.trunc(asNumber(args[2]));
          if (year < 1900 || year > 9999) return ERROR('#NUM!');
          const date = new Date(Date.UTC(year, month - 1, day));
          if (!Number.isFinite(date.getTime()) || date.getUTCFullYear() < 1900 || date.getUTCFullYear() > 9999) return ERROR('#NUM!');
          return isoDate(date);
        }
        if (name === 'IFS') {
          if (args.length < 2 || args.length % 2 !== 0) return ERROR('#VALUE!');
          for (let i = 0; i < args.length; i += 2) if (asBool(args[i])) return args[i + 1];
          return ERROR('#N/A');
        }
        if (name === 'SWITCH') {
          if (args.length < 3) return ERROR('#VALUE!');
          const subject = args[0];
          if (isFormulaError(subject)) return subject;
          let index = 1;
          while (index + 1 < args.length) {
            if (equalValues(subject, args[index])) return args[index + 1];
            index += 2;
          }
          return index < args.length ? args[index] : ERROR('#N/A');
        }
        if (name === 'IFNA') {
          if (args.length !== 2) return ERROR('#VALUE!');
          return isFormulaError(args[0]) && args[0].error === '#N/A' ? args[1] : args[0];
        }
        if (name === 'NA') return args.length ? ERROR('#VALUE!') : ERROR('#N/A');
        if (name === 'ISBLANK') return args.length === 1 && (args[0] === null || args[0] === '');
        if (name === 'ISNUMBER') return args.length === 1 && typeof args[0] === 'number' && Number.isFinite(args[0]);
        if (name === 'ISTEXT') return args.length === 1 && typeof args[0] === 'string';
        if (name === 'ISLOGICAL') return args.length === 1 && typeof args[0] === 'boolean';
        if (name === 'ISERROR') return args.length === 1 && isFormulaError(args[0]);
        if (name === 'ERROR.TYPE') return args.length === 1 && isFormulaError(args[0]) ? (errorRank[args[0].error] ?? ERROR('#N/A')) : ERROR('#N/A');
        if (name === 'MOD') {
          if (args.length !== 2) return ERROR('#VALUE!');
          const divisor = asNumber(args[1]); if (divisor === 0) return ERROR('#DIV/0!');
          const dividend = asNumber(args[0]); return ((dividend % divisor) + divisor) % divisor;
        }
        if (name === 'INT') return args.length === 1 ? Math.floor(asNumber(args[0])) : ERROR('#VALUE!');
        if (name === 'TRUNC') {
          if (args.length < 1 || args.length > 2) return ERROR('#VALUE!');
          const digits = args[1] === undefined ? 0 : Math.trunc(asNumber(args[1]));
          const factor = Math.pow(10, digits);
          return Math.trunc(roundTo(asNumber(args[0]) * factor, 12)) / factor;
        }
        if (name === 'CEILING' || name === 'FLOOR') {
          if (args.length < 1 || args.length > 2) return ERROR('#VALUE!');
          const value = asNumber(args[0]), significance = args[1] === undefined ? 1 : asNumber(args[1]);
          if (significance === 0) return 0;
          if (significance < 0) return ERROR('#NUM!');
          const scaled = roundTo(value / significance, 12);
          return (name === 'CEILING' ? Math.ceil(scaled) : Math.floor(scaled)) * significance;
        }
        if (name === 'SIGN') return args.length === 1 ? Math.sign(asNumber(args[0])) : ERROR('#VALUE!');
        if (name === 'EXP') return args.length === 1 ? Math.exp(asNumber(args[0])) : ERROR('#VALUE!');
        if (name === 'LN' || name === 'LOG10' || name === 'LOG') {
          if (name === 'LOG' ? (args.length < 1 || args.length > 2) : args.length !== 1) return ERROR('#VALUE!');
          const value = asNumber(args[0]); if (value <= 0) return ERROR('#NUM!');
          if (name === 'LN') return Math.log(value);
          const base = name === 'LOG10' ? 10 : (args[1] === undefined ? 10 : asNumber(args[1]));
          if (base <= 0 || base === 1) return ERROR('#NUM!');
          return Math.log(value) / Math.log(base);
        }
        if (name === 'STDEV' || name === 'STDEVP' || name === 'VAR' || name === 'VARP') {
          throwIfError(flat);
          const list = numbers(), sample = name === 'STDEV' || name === 'VAR';
          if (list.length < (sample ? 2 : 1)) return ERROR('#DIV/0!');
          const mean = list.reduce((sum, value) => sum + value, 0) / list.length;
          const variance = list.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (list.length - (sample ? 1 : 0));
          return name.startsWith('STDEV') ? Math.sqrt(variance) : variance;
        }
        if (name === 'SUMPRODUCT') {
          if (!args.length) return ERROR('#VALUE!');
          throwIfError(flatten(args));
          const arrays = args.map(arg => isRange(arg) ? arg.rows.flat() : [arg]);
          const length = arrays[0].length;
          if (arrays.some(array => array.length !== length)) return ERROR('#VALUE!');
          let total = 0;
          for (let i = 0; i < length; i += 1) {
            let product = 1;
            for (const array of arrays) { const value = numericValue(array[i]); product *= value === null ? 0 : value; }
            total += product;
          }
          return total;
        }
        if (name === 'SUMSQ') return numbers().reduce((sum, value) => sum + value * value, 0);
        if (name === 'COUNTIFS') {
          if (args.length < 2 || args.length % 2 !== 0) return ERROR('#VALUE!');
          const pairs: { range: RangeValue; criteria: FormulaValue }[] = [];
          for (let i = 0; i < args.length; i += 2) pairs.push({ range: asRange(args[i]), criteria: args[i + 1] });
          if (!pairs.every(pair => pair.range.rowCount === pairs[0].range.rowCount && pair.range.colCount === pairs[0].range.colCount)) return ERROR('#VALUE!');
          let count = 0;
          for (let r = 0; r < pairs[0].range.rowCount; r += 1) for (let c = 0; c < pairs[0].range.colCount; c += 1) {
            if (pairs.every(pair => matchesCriteria(pair.range.rows[r][c], pair.criteria))) count += 1;
          }
          return count;
        }
        if (name === 'SUMIFS' || name === 'AVERAGEIFS' || name === 'MAXIFS' || name === 'MINIFS') {
          if (args.length < 3 || args.length % 2 === 0) return ERROR('#VALUE!');
          const target = asRange(args[0]);
          const pairs: { range: RangeValue; criteria: FormulaValue }[] = [];
          for (let i = 1; i < args.length; i += 2) pairs.push({ range: asRange(args[i]), criteria: args[i + 1] });
          if (!pairs.every(pair => pair.range.rowCount === target.rowCount && pair.range.colCount === target.colCount)) return ERROR('#VALUE!');
          let total = 0, count = 0, extreme: number | null = null;
          for (let r = 0; r < target.rowCount; r += 1) for (let c = 0; c < target.colCount; c += 1) {
            if (!pairs.every(pair => matchesCriteria(pair.range.rows[r][c], pair.criteria))) continue;
            const value = numericValue(target.rows[r][c]);
            if (value === null) continue;
            total += value; count += 1;
            extreme = extreme === null ? value : name === 'MAXIFS' ? Math.max(extreme, value) : Math.min(extreme, value);
          }
          if (name === 'SUMIFS') return total;
          if (name === 'AVERAGEIFS') return count ? total / count : ERROR('#DIV/0!');
          return extreme === null ? 0 : extreme;
        }
        if (name === 'HLOOKUP') {
          if (args.length < 3 || args.length > 4 || !isRange(args[1])) return ERROR('#VALUE!');
          if (isFormulaError(args[0])) return args[0];
          const table = args[1], rowIndex = Math.trunc(asNumber(args[2]));
          if (rowIndex < 1 || rowIndex > table.rowCount) return ERROR('#REF!');
          const approximate = args[3] === undefined ? true : asBool(args[3]);
          let found: FormulaValue | undefined, column = -1;
          const header = table.rows[0] || [];
          if (!approximate) {
            for (let c = 0; c < header.length; c += 1) if (matchesCriteria(header[c], args[0])) { column = c; break; }
          } else {
            for (let c = 0; c < header.length; c += 1) if (compareLookup(header[c], args[0]) <= 0) column = c; else if (column >= 0) break;
          }
          if (column >= 0) found = table.rows[rowIndex - 1]?.[column];
          return found === undefined ? ERROR('#N/A') : (found ?? '');
        }
        if (name === 'XLOOKUP') {
          if (args.length < 3 || args.length > 6) return ERROR('#VALUE!');
          if (isFormulaError(args[0])) return args[0];
          const lookupList = flatten([args[1]]), returnList = flatten([args[2]]);
          if (!lookupList.length || lookupList.length !== returnList.length) return ERROR('#VALUE!');
          const matchMode = args[4] === undefined ? 0 : Math.trunc(asNumber(args[4]));
          const searchMode = args[5] === undefined ? 1 : Math.trunc(asNumber(args[5]));
          const order = [...lookupList.keys()];
          if (searchMode === -1) order.reverse();
          let found = -1;
          if (matchMode === 0 || matchMode === 2) {
            for (const index of order) {
              const item = lookupList[index];
              const matched = matchMode === 2 ? (typeof item === 'string' && typeof args[0] === 'string' && wildcard(args[0]).test(item)) : matchesCriteria(item, args[0]);
              if (matched) { found = index; break; }
            }
          } else {
            let best: number | null = null;
            for (const index of order) {
              const item = lookupList[index];
              if (equalValues(item, args[0])) { found = index; break; }
              const orderValue = compareLookup(item, args[0]);
              if (matchMode === -1 && orderValue < 0 && (best === null || compareLookup(item, lookupList[best]) > 0)) best = index;
              if (matchMode === 1 && orderValue > 0 && (best === null || compareLookup(item, lookupList[best]) < 0)) best = index;
            }
            if (found < 0 && best !== null) found = best;
          }
          if (found < 0) return args[3] !== undefined ? args[3] : ERROR('#N/A');
          return returnList[found] ?? '';
        }
        if (name === 'CHOOSE') {
          if (args.length < 2) return ERROR('#VALUE!');
          const index = Math.trunc(asNumber(args[0]));
          if (index < 1 || index >= args.length) return ERROR('#VALUE!');
          return args[index];
        }
        if (name === 'CONCATENATE') return flat.map(value => asText(value)).join('');
        if (name === 'TEXTJOIN') {
          if (args.length < 3) return ERROR('#VALUE!');
          const delimiter = asText(args[0]), ignoreEmpty = asBool(args[1]);
          const values = flatten(args.slice(2)).map(value => asText(value));
          return values.filter(value => !ignoreEmpty || value !== '').join(delimiter);
        }
        if (name === 'SUBSTITUTE') {
          if (args.length < 3 || args.length > 4) return ERROR('#VALUE!');
          const text = asText(args[0]), search = asText(args[1]), replacement = asText(args[2]);
          if (!search) return text;
          if (args[3] === undefined) return text.split(search).join(replacement);
          const instance = Math.trunc(asNumber(args[3]));
          if (instance < 1) return ERROR('#VALUE!');
          let seen = 0, index = -1;
          while (seen < instance) {
            index = text.indexOf(search, index + 1);
            if (index < 0) return text;
            seen += 1;
          }
          return text.slice(0, index) + replacement + text.slice(index + search.length);
        }
        if (name === 'REPLACE') {
          if (args.length !== 4) return ERROR('#VALUE!');
          const text = asText(args[0]), start = Math.trunc(asNumber(args[1])), count = Math.max(0, Math.trunc(asNumber(args[2])));
          if (start < 1) return ERROR('#VALUE!');
          return text.slice(0, start - 1) + asText(args[3]) + text.slice(start - 1 + count);
        }
        if (name === 'FIND' || name === 'SEARCH') {
          if (args.length < 2 || args.length > 3) return ERROR('#VALUE!');
          const needle = asText(args[0]), haystack = asText(args[1]);
          const start = args[2] === undefined ? 1 : Math.trunc(asNumber(args[2]));
          if (start < 1 || start > haystack.length + 1) return ERROR('#VALUE!');
          if (name === 'SEARCH') {
            const index = wildcardSearch(needle, haystack, start - 1);
            return index < 0 ? ERROR('#VALUE!') : index + 1;
          }
          const index = haystack.indexOf(needle, start - 1);
          return index < 0 ? ERROR('#VALUE!') : index + 1;
        }
        if (name === 'REPT') {
          if (args.length !== 2) return ERROR('#VALUE!');
          const count = Math.trunc(asNumber(args[1]));
          if (count < 0 || count > 10000) return ERROR('#VALUE!');
          return asText(args[0]).repeat(count).slice(0, 32767);
        }
        if (name === 'EXACT') return args.length === 2 ? asText(args[0]) === asText(args[1]) : ERROR('#VALUE!');
        if (name === 'PROPER') return args.length === 1 ? properCase(asText(args[0])) : ERROR('#VALUE!');
        if (name === 'CLEAN') return args.length === 1 ? asText(args[0]).replace(/[\u0000-\u001f\u007f]/g, '') : ERROR('#VALUE!');
        if (name === 'DATEVALUE') {
          if (args.length !== 1) return ERROR('#VALUE!');
          const date = parseSheetDate(args[0]);
          return date ? date.toISOString().slice(0, 10) : ERROR('#VALUE!');
        }
        if (name === 'YEAR' || name === 'MONTH' || name === 'DAY') {
          if (args.length !== 1) return ERROR('#VALUE!');
          const date = parseSheetDate(args[0]); if (!date) return ERROR('#VALUE!');
          return name === 'YEAR' ? date.getUTCFullYear() : name === 'MONTH' ? date.getUTCMonth() + 1 : date.getUTCDate();
        }
        if (name === 'WEEKDAY') {
          if (args.length < 1 || args.length > 2) return ERROR('#VALUE!');
          const date = parseSheetDate(args[0]); if (!date) return ERROR('#VALUE!');
          const type = args[1] === undefined ? 1 : Math.trunc(asNumber(args[1]));
          const day = date.getUTCDay();
          if (type === 1 || type === 17) return day + 1;
          if (type === 2 || type === 11 || type === 21) return ((day + 6) % 7) + 1;
          if (type === 3) return (day + 6) % 7;
          const starts: Record<number, number> = { 12: 2, 13: 3, 14: 4, 15: 5, 16: 6 };
          if (type in starts) return ((day - starts[type] + 7) % 7) + 1;
          return ERROR('#NUM!');
        }
        if (name === 'DAYS') {
          if (args.length !== 2) return ERROR('#VALUE!');
          const end = parseSheetDate(args[0]), start = parseSheetDate(args[1]);
          if (!end || !start) return ERROR('#VALUE!');
          return Math.round((end.getTime() - start.getTime()) / 86400000);
        }
        // ---- Extended logic and information functions ----
        if (name === 'TRUE') return args.length ? ERROR('#VALUE!') : true;
        if (name === 'FALSE') return args.length ? ERROR('#VALUE!') : false;
        if (name === 'XOR') {
          if (!args.length) return ERROR('#VALUE!');
          let truthy = 0;
          for (const value of flat) { if (value === null || value === '') continue; if (asBool(value)) truthy += 1; }
          return truthy % 2 === 1;
        }
        if (name === 'ISERR') return args.length === 1 && isFormulaError(args[0]) && args[0].error !== '#N/A';
        if (name === 'ISNA') return args.length === 1 && isFormulaError(args[0]) && args[0].error === '#N/A';
        if (name === 'ISODD' || name === 'ISEVEN') {
          if (args.length !== 1) return ERROR('#VALUE!');
          if (isFormulaError(args[0])) return args[0];
          const numeric = typeof args[0] === 'number' ? Math.trunc(args[0]) : (typeof args[0] === 'string' && args[0].trim() !== '' && Number.isFinite(Number(args[0])) ? Math.trunc(Number(args[0])) : null);
          if (numeric === null) return ERROR('#VALUE!');
          const odd = Math.abs(numeric) % 2 === 1;
          return name === 'ISODD' ? odd : !odd;
        }
        if (name === 'TYPE') {
          if (args.length !== 1) return ERROR('#VALUE!');
          const value = args[0];
          if (isFormulaError(value)) return 16;
          if (isRange(value) || isArrayValue(value)) return 64;
          if (typeof value === 'number') return 1;
          if (typeof value === 'string') return 2;
          if (typeof value === 'boolean') return 4;
          return 1;
        }
        // ---- Extended statistics and maths ----
        if (name === 'COUNTUNIQUE') {
          throwIfError(flat);
          const seen = new Set<string>();
          for (const value of flat) {
            if (value === null || value === '') continue;
            const key = typeof value === 'string' ? `s:${value.toLowerCase()}` : `${typeof value}:${String(value)}`;
            seen.add(key);
          }
          return seen.size;
        }
        if (name === 'RANK' || name === 'RANK.EQ') {
          if (args.length < 2 || args.length > 3) return ERROR('#VALUE!');
          const target = asNumber(args[0]);
          const list = flatten([args[1]]).map(numericValue).filter((value): value is number => value !== null);
          const order = args[2] === undefined ? 0 : asNumber(args[2]);
          if (!list.includes(target)) return ERROR('#N/A');
          list.sort((a, b) => order ? a - b : b - a);
          return list.indexOf(target) + 1;
        }
        if (name === 'LARGE' || name === 'SMALL') {
          if (args.length !== 2) return ERROR('#VALUE!');
          const list = flatten([args[0]]).map(numericValue).filter((value): value is number => value !== null).sort((a, b) => name === 'LARGE' ? b - a : a - b);
          const k = Math.trunc(asNumber(args[1]));
          if (k < 1 || k > list.length) return ERROR('#NUM!');
          return list[k - 1];
        }
        if (name === 'PERCENTILE' || name === 'PERCENTILE.INC' || name === 'QUARTILE' || name === 'QUARTILE.INC') {
          if (args.length !== 2) return ERROR('#VALUE!');
          const list = flatten([args[0]]).map(numericValue).filter((value): value is number => value !== null).sort((a, b) => a - b);
          if (!list.length) return ERROR('#NUM!');
          let p: number;
          if (name.startsWith('QUARTILE')) {
            const quart = Math.trunc(asNumber(args[1]));
            if (quart < 0 || quart > 4) return ERROR('#NUM!');
            p = quart / 4;
          } else {
            p = asNumber(args[1]);
            if (p < 0 || p > 1) return ERROR('#NUM!');
          }
          const rank = (list.length - 1) * p;
          const lower = Math.floor(rank), upper = Math.ceil(rank);
          return list[lower] + (list[upper] - list[lower]) * (rank - lower);
        }
        if (name === 'MODE' || name === 'MODE.SNGL') {
          if (!args.length) return ERROR('#VALUE!');
          const list = flatten(args).map(numericValue).filter((value): value is number => value !== null);
          const counts = new Map<number, number>();
          for (const value of list) counts.set(value, (counts.get(value) || 0) + 1);
          let best: number | null = null, bestCount = 1;
          for (const value of list) {
            const count = counts.get(value) || 0;
            if (count > bestCount) { best = value; bestCount = count; }
          }
          return best === null ? ERROR('#N/A') : best;
        }
        if (name === 'GEOMEAN' || name === 'HARMEAN') {
          throwIfError(flat);
          const list = numbers();
          if (!list.length || list.some(value => value <= 0)) return ERROR('#NUM!');
          if (name === 'GEOMEAN') return Math.exp(list.reduce((sum, value) => sum + Math.log(value), 0) / list.length);
          return list.length / list.reduce((sum, value) => sum + 1 / value, 0);
        }
        if (name === 'MROUND') {
          if (args.length !== 2) return ERROR('#VALUE!');
          const value = asNumber(args[0]), multiple = asNumber(args[1]);
          if (multiple === 0) return 0;
          if (value * multiple < 0) return ERROR('#NUM!');
          return roundHalfAway(value / multiple, 0) * multiple;
        }
        if (name === 'QUOTIENT') {
          if (args.length !== 2) return ERROR('#VALUE!');
          const divisor = asNumber(args[1]);
          if (divisor === 0) return ERROR('#DIV/0!');
          return Math.trunc(asNumber(args[0]) / divisor);
        }
        if (name === 'GCD' || name === 'LCM') {
          if (!args.length) return ERROR('#VALUE!');
          const list = flatten(args).map(numericValue).filter((value): value is number => value !== null);
          if (!list.length) return ERROR('#VALUE!');
          if (list.some(value => value < 0 || !Number.isInteger(value))) return ERROR('#NUM!');
          const gcd = (a: number, b: number): number => b === 0 ? a : gcd(b, a % b);
          if (name === 'GCD') return list.reduce((a, b) => gcd(Math.abs(a), Math.abs(b)), 0);
          if (list.some(value => value === 0)) return 0;
          return list.reduce((a, b) => Math.abs(a * b) / gcd(Math.abs(a), Math.abs(b)), 1);
        }
        if (name === 'FACT') {
          if (args.length !== 1) return ERROR('#VALUE!');
          const n = Math.trunc(asNumber(args[0]));
          if (n < 0 || n > 170) return ERROR('#NUM!');
          let total = 1;
          for (let i = 2; i <= n; i += 1) total *= i;
          return total;
        }
        if (name === 'COMBIN') {
          if (args.length !== 2) return ERROR('#VALUE!');
          const n = Math.trunc(asNumber(args[0])), k = Math.trunc(asNumber(args[1]));
          if (n < 0 || k < 0 || k > n) return ERROR('#NUM!');
          if (k === 0 || k === n) return 1;
          let result = 1;
          for (let i = 1; i <= Math.min(k, n - k); i += 1) result = result * (n - Math.min(k, n - k) + i) / i;
          return Math.round(result);
        }
        if (name === 'PI') return args.length ? ERROR('#VALUE!') : Math.PI;
        if (['SIN', 'COS', 'TAN', 'ASIN', 'ACOS', 'ATAN', 'RADIANS', 'DEGREES'].includes(name)) {
          if (args.length !== 1) return ERROR('#VALUE!');
          const value = asNumber(args[0]);
          if (name === 'SIN') return Math.sin(value);
          if (name === 'COS') return Math.cos(value);
          if (name === 'TAN') return Math.tan(value);
          if (name === 'ASIN' || name === 'ACOS') { if (value < -1 || value > 1) return ERROR('#NUM!'); return name === 'ASIN' ? Math.asin(value) : Math.acos(value); }
          if (name === 'ATAN') return Math.atan(value);
          if (name === 'RADIANS') return value * Math.PI / 180;
          return value * 180 / Math.PI;
        }
        if (name === 'ATAN2') {
          if (args.length !== 2) return ERROR('#VALUE!');
          const x = asNumber(args[0]), y = asNumber(args[1]);
          if (x === 0 && y === 0) return ERROR('#DIV/0!');
          return Math.atan2(y, x);
        }
        if (name === 'RAND') return args.length ? ERROR('#VALUE!') : Math.random();
        if (name === 'RANDBETWEEN') {
          if (args.length !== 2) return ERROR('#VALUE!');
          const low = Math.ceil(asNumber(args[0])), high = Math.floor(asNumber(args[1]));
          if (low > high) return ERROR('#NUM!');
          return low + Math.floor(Math.random() * (high - low + 1));
        }
        if (name === 'SUBTOTAL') {
          if (args.length < 2) return ERROR('#VALUE!');
          const code = Math.trunc(asNumber(args[0])) % 100;
          const list = numbersFrom(args.slice(1));
          const errorList = flatten(args.slice(1));
          if (![1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].includes(code)) return ERROR('#VALUE!');
          if ([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].includes(code)) throwIfError(errorList);
          if (code === 1) { if (!list.length) return ERROR('#DIV/0!'); return list.reduce((a, b) => a + b, 0) / list.length; }
          if (code === 2) return list.length;
          if (code === 3) return errorList.filter(value => value !== null && value !== '').length;
          if (code === 4) return list.length ? Math.max(...list) : 0;
          if (code === 5) return list.length ? Math.min(...list) : 0;
          if (code === 6) return list.length ? list.reduce((a, b) => a * b, 1) : 0;
          if (code === 7 || code === 8) {
            if (list.length < 2) return ERROR('#DIV/0!');
            const mean = list.reduce((a, b) => a + b, 0) / list.length;
            const variance = list.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (list.length - 1);
            return code === 7 ? Math.sqrt(variance) : variance;
          }
          if (code === 9) return list.reduce((a, b) => a + b, 0);
          if (code === 10 || code === 11) {
            if (!list.length) return ERROR('#DIV/0!');
            const mean = list.reduce((a, b) => a + b, 0) / list.length;
            const variance = list.reduce((sum, value) => sum + (value - mean) ** 2, 0) / list.length;
            return code === 10 ? variance : Math.sqrt(variance);
          }
        }
        // ---- Extended lookup functions ----
        if (name === 'ROW' || name === 'COLUMN') {
          if (args.length > 1) return ERROR('#VALUE!');
          if (!args.length) {
            const address = parseCellAddress(currentKey);
            if (!address) return ERROR('#VALUE!');
            return name === 'ROW' ? address.row + 1 : address.col + 1;
          }
          if (isRange(args[0]) && (args[0] as any).origin) {
            const origin = (args[0] as any).origin;
            return name === 'ROW' ? origin.row + 1 : origin.col + 1;
          }
          return ERROR('#VALUE!');
        }
        if (name === 'ROWS' || name === 'COLUMNS') {
          if (args.length !== 1) return ERROR('#VALUE!');
          const source = args[0];
          if (isRange(source)) return name === 'ROWS' ? source.rowCount : source.colCount;
          if (isArrayValue(source)) return name === 'ROWS' ? 1 : source.values.length;
          return 1;
        }
        if (name === 'ADDRESS') {
          if (args.length < 2 || args.length > 5) return ERROR('#VALUE!');
          const row = Math.trunc(asNumber(args[0])), col = Math.trunc(asNumber(args[1]));
          if (row < 1 || col < 1 || row > 100000 || col > 16384) return ERROR('#VALUE!');
          const absNum = args[2] === undefined ? 1 : Math.trunc(asNumber(args[2]));
          if (absNum < 1 || absNum > 4) return ERROR('#VALUE!');
          const a1 = args[3] === undefined ? true : asBool(args[3]);
          let reference: string;
          if (a1) {
            const colAbs = absNum === 1 || absNum === 3 ? '$' : '';
            const rowAbs = absNum === 1 || absNum === 2 ? '$' : '';
            reference = `${colAbs}${colName(col - 1)}${rowAbs}${row}`;
          } else {
            const rowAbs = absNum === 1 || absNum === 2 ? 'R' + row : 'R[' + row + ']';
            const colAbs = absNum === 1 || absNum === 3 ? 'C' + col : 'C[' + col + ']';
            reference = `${rowAbs}${colAbs}`;
          }
          if (args[4] !== undefined) {
            const sheetName = asText(args[4]);
            const quoted = /^[A-Za-z_][A-Za-z0-9_]*$/.test(sheetName) ? sheetName : `'${sheetName.replace(/'/g, "''")}'`;
            reference = `${quoted}!${reference}`;
          }
          return reference;
        }
        if (name === 'XMATCH') {
          if (args.length < 2 || args.length > 4) return ERROR('#VALUE!');
          if (isFormulaError(args[0])) return args[0];
          const lookupList = flatten([args[1]]);
          if (!lookupList.length) return ERROR('#N/A');
          const matchMode = args[2] === undefined ? 0 : Math.trunc(asNumber(args[2]));
          const searchMode = args[3] === undefined ? 1 : Math.trunc(asNumber(args[3]));
          const order = [...lookupList.keys()];
          if (searchMode === -1) order.reverse();
          let found = -1;
          if (matchMode === 0 || matchMode === 2) {
            for (const index of order) {
              const item = lookupList[index];
              const matched = matchMode === 2 ? (typeof item === 'string' && typeof args[0] === 'string' && wildcard(args[0]).test(item)) : matchesCriteria(item, args[0]);
              if (matched) { found = index; break; }
            }
          } else {
            let best: number | null = null;
            for (const index of order) {
              const item = lookupList[index];
              if (equalValues(item, args[0])) { found = index; break; }
              const orderValue = compareLookup(item, args[0]);
              if (matchMode === -1 && orderValue < 0 && (best === null || compareLookup(item, lookupList[best]) > 0)) best = index;
              if (matchMode === 1 && orderValue > 0 && (best === null || compareLookup(item, lookupList[best]) < 0)) best = index;
            }
            if (found < 0 && best !== null) found = best;
          }
          return found < 0 ? ERROR('#N/A') : found + 1;
        }
        if (name === 'LOOKUP') {
          if (args.length < 2 || args.length > 3) return ERROR('#VALUE!');
          if (isFormulaError(args[0])) return args[0];
          const searchList = flatten([args[1]]);
          const resultList = args[2] === undefined ? searchList : flatten([args[2]]);
          let found = -1;
          for (let i = 0; i < searchList.length; i += 1) {
            const order = compareLookup(searchList[i], args[0]);
            if (order <= 0) found = i; else break;
          }
          if (found < 0) return ERROR('#N/A');
          return resultList[found] ?? '';
        }
        // ---- Extended text functions ----
        if (name === 'CHAR') {
          if (args.length !== 1) return ERROR('#VALUE!');
          const code = Math.trunc(asNumber(args[0]));
          if (code < 1 || code > 255) return ERROR('#VALUE!');
          return String.fromCharCode(code);
        }
        if (name === 'CODE') {
          if (args.length !== 1) return ERROR('#VALUE!');
          const text = asText(args[0]);
          if (!text) return ERROR('#VALUE!');
          return text.charCodeAt(0);
        }
        if (name === 'UNICHAR') {
          if (args.length !== 1) return ERROR('#VALUE!');
          const code = Math.trunc(asNumber(args[0]));
          if (code < 1 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return ERROR('#VALUE!');
          return String.fromCodePoint(code);
        }
        if (name === 'UNICODE') {
          if (args.length !== 1) return ERROR('#VALUE!');
          const text = asText(args[0]);
          return text ? text.codePointAt(0)! : ERROR('#VALUE!');
        }
        if (name === 'FIXED') {
          if (args.length < 1 || args.length > 3) return ERROR('#VALUE!');
          const decimals = args[1] === undefined ? 2 : Math.trunc(asNumber(args[1]));
          const noCommas = args[2] !== undefined && asBool(args[2]);
          const value = roundHalfAway(asNumber(args[0]), decimals);
          const fractionDigits = Math.max(0, Math.min(10, decimals));
          if (!Number.isFinite(value)) return ERROR('#NUM!');
          return new Intl.NumberFormat('en-US', { minimumFractionDigits: fractionDigits, maximumFractionDigits: fractionDigits, useGrouping: !noCommas }).format(value);
        }
        if (name === 'DOLLAR') {
          if (args.length < 1 || args.length > 2) return ERROR('#VALUE!');
          const decimals = args[1] === undefined ? 2 : Math.max(0, Math.min(10, Math.trunc(asNumber(args[1]))));
          const value = asNumber(args[0]);
          return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(value);
        }
        if (name === 'SPLIT') {
          if (args.length < 2 || args.length > 4) return ERROR('#VALUE!');
          const text = asText(args[0]), delimiter = asText(args[1]);
          const splitByEach = args[2] === undefined ? true : asBool(args[2]);
          const removeEmpty = args[3] === undefined ? true : asBool(args[3]);
          if (!delimiter) return { __array: true, values: [text] } as any;
          const parts = splitByEach
            ? text.split(new RegExp('[' + delimiter.replace(/[\\\]^-]/g, '\\$&').split('').filter((value, index, list) => value !== '' && list.indexOf(value) === index).join('') + ']'))
            : text.split(delimiter);
          const values = (removeEmpty ? parts.filter(value => value !== '') : parts).map(value => value);
          return { __array: true, values } as any;
        }
        if (name === 'REGEXMATCH') {
          if (args.length !== 2) return ERROR('#VALUE!');
          if (isFormulaError(args[0])) return args[0];
          return safeRegex(asText(args[1])).test(asText(args[0]));
        }
        if (name === 'REGEXEXTRACT') {
          if (args.length !== 2) return ERROR('#VALUE!');
          if (isFormulaError(args[0])) return args[0];
          const match = safeRegex(asText(args[1])).exec(asText(args[0]));
          if (!match) return ERROR('#N/A');
          if (match.length <= 1) return match[0];
          return { __array: true, values: match.slice(1).map(value => value ?? '') } as any;
        }
        if (name === 'REGEXREPLACE') {
          if (args.length !== 3) return ERROR('#VALUE!');
          if (isFormulaError(args[0])) return args[0];
          const re = safeRegex(asText(args[1]), 'g');
          return asText(args[0]).replace(re, asText(args[2]));
        }
        // ---- Extended date and time functions ----
        if (name === 'TIME') {
          if (args.length !== 3) return ERROR('#VALUE!');
          const hours = asNumber(args[0]), minutes = asNumber(args[1]), seconds = asNumber(args[2]);
          let total = Math.trunc(hours) * 3600 + Math.trunc(minutes) * 60 + seconds;
          if (!Number.isFinite(total)) return ERROR('#NUM!');
          total = ((total % 86400) + 86400) % 86400;
          return total / 86400;
        }
        if (name === 'TIMEVALUE') {
          if (args.length !== 1) return ERROR('#VALUE!');
          if (isFormulaError(args[0])) return args[0];
          const text = asText(args[0]).trim();
          if (!/(?::|\bAM\b|\bPM\b)/i.test(text)) {
            if (typeof args[0] === 'number') return ((args[0] % 1) + 1) % 1;
            return ERROR('#VALUE!');
          }
          const date = parseSheetDate(args[0]);
          if (!date) return ERROR('#VALUE!');
          return (date.getUTCHours() * 3600 + date.getUTCMinutes() * 60 + date.getUTCSeconds() + date.getUTCMilliseconds() / 1000) / 86400;
        }
        if (name === 'HOUR' || name === 'MINUTE' || name === 'SECOND') {
          if (args.length !== 1) return ERROR('#VALUE!');
          const date = parseSheetDate(args[0]);
          if (!date) return ERROR('#VALUE!');
          if (name === 'HOUR') return date.getUTCHours();
          if (name === 'MINUTE') return date.getUTCMinutes();
          return date.getUTCSeconds();
        }
        if (name === 'EDATE' || name === 'EOMONTH') {
          if (args.length !== 2) return ERROR('#VALUE!');
          const date = parseSheetDate(args[0]);
          if (!date) return ERROR('#VALUE!');
          const months = Math.trunc(asNumber(args[1]));
          const shifted = dateAddMonths(date, months);
          if (name === 'EDATE') return isoDate(shifted);
          return isoDate(new Date(Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth() + 1, 0)));
        }
        if (name === 'NETWORKDAYS') {
          if (args.length < 2 || args.length > 3) return ERROR('#VALUE!');
          const start = parseSheetDate(args[0]), end = parseSheetDate(args[1]);
          if (!start || !end) return ERROR('#VALUE!');
          const holidays = collectHolidays(args, 2);
          const sign = end.getTime() >= start.getTime() ? 1 : -1;
          const from = new Date(Date.UTC((sign > 0 ? start : end).getUTCFullYear(), (sign > 0 ? start : end).getUTCMonth(), (sign > 0 ? start : end).getUTCDate()));
          const to = new Date(Date.UTC((sign > 0 ? end : start).getUTCFullYear(), (sign > 0 ? end : start).getUTCMonth(), (sign > 0 ? end : start).getUTCDate()));
          const span = Math.round((to.getTime() - from.getTime()) / 86400000);
          if (span > 200000) return ERROR('#NUM!');
          let count = 0;
          for (let i = 0; i <= span; i += 1) {
            const day = dateAddDays(from, i);
            if (!weekend(day) && !holidays.has(dateKey(day))) count += 1;
          }
          return sign * count;
        }
        if (name === 'WORKDAY') {
          if (args.length < 2 || args.length > 3) return ERROR('#VALUE!');
          const start = parseSheetDate(args[0]);
          if (!start) return ERROR('#VALUE!');
          const days = Math.trunc(asNumber(args[1]));
          const holidays = collectHolidays(args, 2);
          if (days === 0) return isoDate(start);
          const direction = days > 0 ? 1 : -1;
          let remaining = Math.abs(days), current = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate()));
          let guard = 0;
          while (remaining > 0) {
            current = dateAddDays(current, direction);
            guard += 1;
            if (guard > 200000) return ERROR('#NUM!');
            if (!weekend(current) && !holidays.has(dateKey(current))) remaining -= 1;
          }
          return isoDate(current);
        }
        if (name === 'DAYS360') {
          if (args.length < 2 || args.length > 3) return ERROR('#VALUE!');
          const start = parseSheetDate(args[0]), end = parseSheetDate(args[1]);
          if (!start || !end) return ERROR('#VALUE!');
          const european = args[2] !== undefined && asBool(args[2]);
          let d1 = start.getUTCDate(), m1 = start.getUTCMonth() + 1, y1 = start.getUTCFullYear();
          let d2 = end.getUTCDate(), m2 = end.getUTCMonth() + 1, y2 = end.getUTCFullYear();
          if (european) { d1 = Math.min(d1, 30); d2 = Math.min(d2, 30); }
          else {
            const febStart = m1 === 2 && d1 === new Date(Date.UTC(y1, 2, 0)).getUTCDate();
            const febEnd = m2 === 2 && d2 === new Date(Date.UTC(y2, 2, 0)).getUTCDate();
            if (d1 === 31 || febStart) d1 = 30;
            if (d2 === 31 && d1 === 30) d2 = 30;
            else if (d2 === 31) { m2 += 1; d2 = 1; }
            if (febStart && febEnd) d2 = 30;
          }
          return (y2 - y1) * 360 + (m2 - m1) * 30 + (d2 - d1);
        }
        if (name === 'DATEDIF') {
          if (args.length !== 3) return ERROR('#VALUE!');
          const start = parseSheetDate(args[0]), end = parseSheetDate(args[1]);
          if (!start || !end || end.getTime() < start.getTime()) return ERROR('#NUM!');
          const unit = asText(args[2]).toUpperCase();
          const dayDiff = Math.round((Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate()) - Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate())) / 86400000);
          const fullYears = () => {
            let years = end.getUTCFullYear() - start.getUTCFullYear();
            if (end.getUTCMonth() < start.getUTCMonth() || (end.getUTCMonth() === start.getUTCMonth() && end.getUTCDate() < start.getUTCDate())) years -= 1;
            return years;
          };
          const fullMonths = () => {
            let months = (end.getUTCFullYear() - start.getUTCFullYear()) * 12 + (end.getUTCMonth() - start.getUTCMonth());
            if (end.getUTCDate() < start.getUTCDate()) months -= 1;
            return months;
          };
          if (unit === 'D') return dayDiff;
          if (unit === 'Y') return fullYears();
          if (unit === 'M') return fullMonths();
          if (unit === 'YM') return fullMonths() % 12;
          if (unit === 'MD') {
            if (end.getUTCDate() >= start.getUTCDate()) return end.getUTCDate() - start.getUTCDate();
            const prevMonth = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), 0));
            return prevMonth.getUTCDate() - start.getUTCDate() + end.getUTCDate();
          }
          if (unit === 'YD') {
            const anchorYear = end.getUTCFullYear() - fullYears();
            const lastDay = new Date(Date.UTC(anchorYear, start.getUTCMonth() + 1, 0)).getUTCDate();
            const anchor = new Date(Date.UTC(anchorYear, start.getUTCMonth(), Math.min(start.getUTCDate(), lastDay)));
            return Math.round((Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate()) - Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth(), anchor.getUTCDate())) / 86400000);
          }
          return ERROR('#NUM!');
        }
        if (name === 'YEARFRAC') {
          if (args.length < 2 || args.length > 3) return ERROR('#VALUE!');
          const start = parseSheetDate(args[0]), end = parseSheetDate(args[1]);
          if (!start || !end) return ERROR('#VALUE!');
          const basis = args[2] === undefined ? 0 : Math.trunc(asNumber(args[2]));
          if (basis < 0 || basis > 4) return ERROR('#NUM!');
          const from = start.getTime() <= end.getTime() ? start : end;
          const to = start.getTime() <= end.getTime() ? end : start;
          if (basis === 0 || basis === 4) {
            let d1 = from.getUTCDate(), m1 = from.getUTCMonth() + 1, y1 = from.getUTCFullYear();
            let d2 = to.getUTCDate(), m2 = to.getUTCMonth() + 1, y2 = to.getUTCFullYear();
            if (basis === 4) { d1 = Math.min(d1, 30); d2 = Math.min(d2, 30); }
            else {
              if (d1 === 31) d1 = 30;
              if (d2 === 31 && d1 >= 30) d2 = 30;
            }
            return ((y2 - y1) * 360 + (m2 - m1) * 30 + (d2 - d1)) / 360;
          }
          const dayCount = (to.getTime() - from.getTime()) / 86400000;
          if (basis === 2) return dayCount / 360;
          if (basis === 3) return dayCount / 365;
          const daysInYear = (year: number) => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 366 : 365;
          if (from.getUTCFullYear() === to.getUTCFullYear()) return dayCount / daysInYear(from.getUTCFullYear());
          const years = Math.max(1, to.getUTCFullYear() - from.getUTCFullYear() + 1);
          let total = 0;
          for (let year = from.getUTCFullYear(); year <= to.getUTCFullYear(); year += 1) total += daysInYear(year);
          return dayCount / (total / years);
        }
        if (name === 'ISOWEEKNUM' || (name === 'WEEKNUM' && args[1] !== undefined && Math.trunc(asNumber(args[1])) === 21)) {
          if (name === 'ISOWEEKNUM' && args.length !== 1) return ERROR('#VALUE!');
          if (name === 'WEEKNUM' && (args.length < 1 || args.length > 2)) return ERROR('#VALUE!');
          const date = parseSheetDate(args[0]);
          if (!date) return ERROR('#VALUE!');
          const target = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
          const dayNumber = target.getUTCDay() || 7;
          target.setUTCDate(target.getUTCDate() + 4 - dayNumber);
          const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));
          return Math.ceil((((target.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
        }
        if (name === 'WEEKNUM') {
          if (args.length < 1 || args.length > 2) return ERROR('#VALUE!');
          const date = parseSheetDate(args[0]);
          if (!date) return ERROR('#VALUE!');
          const type = args[1] === undefined ? 1 : Math.trunc(asNumber(args[1]));
          const startMap: Record<number, number> = { 1: 0, 17: 0, 2: 1, 11: 1, 12: 2, 13: 3, 14: 4, 15: 5, 16: 6 };
          if (!(type in startMap)) return ERROR('#NUM!');
          const startDay = startMap[type];
          const jan1 = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
          const dayOfYear = Math.floor((Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) - jan1.getTime()) / 86400000);
          const offset = (jan1.getUTCDay() - startDay + 7) % 7;
          return Math.floor((dayOfYear + offset) / 7) + 1;
        }
        return ERROR('#NAME?');
      } catch (error) {
        return isFormulaError(error as any) ? error as FormulaValue : ERROR('#VALUE!');
      }
    };
    const value = comparison();
    if (peek().type !== 'eof') throw ERROR('#VALUE!');
    if (isRange(value)) throw ERROR('#VALUE!');
    return value;
  };
  const result: EvaluatedWorkbook = {};
  for (const sheet of sheets) {
    const out: Record<string, string | number | boolean | null> = {};
    for (const key of Object.keys(sheet.cells || {})) {
      const value = cellValue(sheet, key);
      out[key.toUpperCase()] = isFormulaError(value) ? value.error : value;
    }
    for (const key of cache.keys()) {
      if (key.startsWith(`${sheet.id}!`)) {
        const value = cache.get(key)!;
        out[key.slice(sheet.id.length + 1)] = isFormulaError(value) ? value.error : value;
      }
    }
    for (const [spillKey, values] of spillValues) {
      if (!spillKey.startsWith(`${sheet.id}!`)) continue;
      const origin = parseCellAddress(spillKey.slice(sheet.id.length + 1));
      if (!origin) continue;
      values.forEach((value, index) => {
        const spillAddress = colName(origin.col + index) + String(origin.row + 1);
        if (index === 0) { out[spillAddress] = isFormulaError(value) ? value.error : value; return; }
        const existing = sheet.cells?.[spillAddress] || sheet.cells?.[spillAddress.toUpperCase()];
        if (existing) return;
        out[spillAddress] = isFormulaError(value) ? value.error : value;
      });
    }
    result[sheet.id] = out;
  }
  return result;
}

export { tokenize as tokenizeFormula };
