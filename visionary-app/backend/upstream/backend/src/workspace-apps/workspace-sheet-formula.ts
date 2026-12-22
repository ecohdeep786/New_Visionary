/**
 * Small deterministic spreadsheet formula engine for Visionary Sheets.
 * Supported syntax: + - * / ^ %, comparisons, strings, parentheses,
 * cell/range references (including Sheet!A1), and the documented functions:
 * SUM, AVERAGE, MIN, MAX, COUNT, COUNTA, IF, AND, OR, NOT, ROUND, ABS, SQRT,
 * POWER, CONCAT, LEN, UPPER, LOWER, IFERROR. Unsupported functions return #NAME?.
 * No eval/new Function, external data calls or macros are accepted.
 */
type Cell = { f?: string; v?: string | number | boolean | null };
type Sheet = { id: string; name: string; cells?: Record<string, Cell> };
type RangeValue = { __range: true; rows: FormulaValue[][]; rowCount: number; colCount: number };
export type FormulaValue = number | string | boolean | null | { error: string };
export type EvaluatedWorkbook = Record<string, Record<string, string | number | boolean | null>>;

const ERROR = (code: string): FormulaValue => ({ error: code });
export const isFormulaError = (value: FormulaValue): value is { error: string } => Boolean(value && typeof value === 'object' && 'error' in value);
const isRange = (value: unknown): value is RangeValue => Boolean(value && typeof value === 'object' && '__range' in (value as any));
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
    if ((match = /^(?:'([^']+)'|([A-Za-z_][A-Za-z0-9_ ]*))!(\$?[A-Za-z]{1,3}\$?[1-9][0-9]{0,4})/.exec(rest))) {
      tokens.push({ type: 'ref', value: match[3], sheet: match[1] || match[2] }); i += match[0].length; continue;
    }
    if ((match = /^(\$?[A-Za-z]{1,3}\$?[1-9][0-9]{0,4})(?![A-Za-z0-9_(])/.exec(rest))) {
      tokens.push({ type: 'ref', value: match[1] }); i += match[0].length; continue;
    }
    if ((match = /^([0-9]+(?:\.[0-9]+)?|\.[0-9]+)/.exec(rest))) { tokens.push({ type: 'num', value: match[1] }); i += match[1].length; continue; }
    if ((match = /^[A-Za-z_][A-Za-z0-9_.]*/.exec(rest))) { tokens.push({ type: 'ident', value: match[0] }); i += match[0].length; continue; }
    if ((match = /^(<=|>=|<>|[+\-*/^%&<>=])/.exec(rest))) { tokens.push({ type: 'op', value: match[1] }); i += match[1].length; continue; }
    if ((match = /^[(),:;]/.exec(rest))) { tokens.push({ type: 'punc', value: match[0] }); i += match[0].length; continue; }
    throw ERROR('#VALUE!');
  }
  tokens.push({ type: 'eof', value: '' });
  return tokens;
}

const asNumber = (value: FormulaValue): number => {
  if (isFormulaError(value)) throw value;
  if (value === null || value === '') return 0;
  if (typeof value === 'number') return value;
  if (typeof value === 'boolean') return value ? 1 : 0;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) throw ERROR('#VALUE!');
  return parsed;
};
const asText = (value: FormulaValue): string => {
  if (isFormulaError(value)) throw value;
  if (value === null) return '';
  return String(value);
};
const asBool = (value: FormulaValue): boolean => {
  if (isFormulaError(value)) throw value;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  return Boolean(value);
};
const flatten = (values: any[]): FormulaValue[] => values.flatMap(value => isRange(value) ? flatten(value.rows.flat()) : Array.isArray(value) ? flatten(value) : [value]);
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

export function evaluateWorkbook(sheetsInput: unknown): EvaluatedWorkbook {
  if (!Array.isArray(sheetsInput) || sheetsInput.length === 0 || sheetsInput.length > 20) throw ERROR('#VALUE!');
  const sheets = sheetsInput as Sheet[];
  const byId = new Map(sheets.map(sheet => [String(sheet.id), sheet]));
  const byName = new Map(sheets.map(sheet => [String(sheet.name || '').toLowerCase(), sheet]));
  byName.set(sheets[0].id.toLowerCase(), sheets[0]);
  const cache = new Map<string, FormulaValue>();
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
      let value: FormulaValue;
      try { value = evaluateExpression(cell.f, sheet); }
      catch (error) { value = isFormulaError(error as any) ? error as FormulaValue : ERROR('#VALUE!'); }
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
    return { __range: true, rows, rowCount: rows.length, colCount: rows[0]?.length || 0 };
  };
  const evaluateExpression = (formula: string, sheet: Sheet): FormulaValue => {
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
        if (name === 'TRUE') return true;
        if (name === 'FALSE') return false;
        if (peek().type === 'punc' && peek().value === '(') {
          next();
          const args: FormulaValue[] = [];
          if (!eat(')')) {
            do {
              const first = peek();
              const second = tokens[pos + 1];
              if (first.type === 'ref' && second?.type === 'punc' && second.value === ':') {
                next(); next(); const end = next(); if (end.type !== 'ref') throw ERROR('#VALUE!');
                args.push(rangeValue(first, end, sheet) as any);
              } else args.push(comparison());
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
          const condition = asBool(args[0]); const picked = condition ? args[1] : (args[2] ?? false);
          if (isRange(picked) || Array.isArray(picked)) return ERROR('#VALUE!');
          return picked;
        }
        if (name === 'IFERROR') {
          const first = args[0];
          if (isFormulaError(first)) return args[1] ?? '';
          return first;
        }
        const flat = flatten(args);
        const numbers = () => flat.filter((value): value is number => typeof value === 'number' && Number.isFinite(value));
        if (name === 'SUM') return numbers().reduce((a, b) => a + b, 0);
        if (name === 'AVERAGE') { const list = numbers(); if (!list.length) return ERROR('#DIV/0!'); return list.reduce((a, b) => a + b, 0) / list.length; }
        if (name === 'MIN') { const list = numbers(); return list.length ? Math.min(...list) : 0; }
        if (name === 'MAX') { const list = numbers(); return list.length ? Math.max(...list) : 0; }
        if (name === 'COUNT') return numbers().length;
        if (name === 'COUNTA') return flat.filter(value => value !== null && value !== '' && !isFormulaError(value)).length;
        if (name === 'COUNTBLANK') return flatten(args).filter(value => value === null || value === '').length;
        if (name === 'AND') return flat.every(value => asBool(value === null ? false : value));
        if (name === 'OR') return flat.some(value => asBool(value === null ? false : value));
        if (name === 'NOT') return !asBool(args[0] ?? false);
        if (name === 'ROUND') { const digits = args[1] === undefined ? 0 : asNumber(args[1]); const factor = Math.pow(10, digits); return Math.round(asNumber(args[0] ?? 0) * factor) / factor; }
        if (name === 'ROUNDUP' || name === 'ROUNDDOWN') { const digits = args[1] === undefined ? 0 : Math.trunc(asNumber(args[1])); const factor = Math.pow(10, digits); const scaled = Number((asNumber(args[0] ?? 0) * factor).toPrecision(12)); return (name === 'ROUNDUP' ? Math.ceil(scaled) : Math.floor(scaled)) / factor; }
        if (name === 'ABS') return Math.abs(asNumber(args[0] ?? 0));
        if (name === 'SQRT') { const n = asNumber(args[0] ?? 0); if (n < 0) return ERROR('#NUM!'); return Math.sqrt(n); }
        if (name === 'POWER') { const result = Math.pow(asNumber(args[0] ?? 0), asNumber(args[1] ?? 0)); if (!Number.isFinite(result)) return ERROR('#NUM!'); return result; }
        if (name === 'MEDIAN') { const list = numbers().sort((a, b) => a - b); if (!list.length) return ERROR('#NUM!'); const mid = Math.floor(list.length / 2); return list.length % 2 ? list[mid] : (list[mid - 1] + list[mid]) / 2; }
        if (name === 'PRODUCT') { const list = numbers(); return list.length ? list.reduce((a, b) => a * b, 1) : 0; }
        if (name === 'SUMIF' || name === 'AVERAGEIF') {
          if (args.length < 2 || args.length > 3 || !isRange(args[0])) return ERROR('#VALUE!');
          const source = args[0], target = isRange(args[2]) ? args[2] : source;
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
          if (args.length !== 2 || !isRange(args[0])) return ERROR('#VALUE!');
          let count = 0;
          for (const row of args[0].rows) for (const value of row) if (matchesCriteria(value, args[1])) count += 1;
          return count;
        }
        if (name === 'VLOOKUP') {
          if (args.length < 3 || args.length > 4 || !isRange(args[1])) return ERROR('#VALUE!');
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
          if (args.length < 2 || args.length > 3 || !isRange(args[0])) return ERROR('#VALUE!');
          const table = args[0], rowIndex = Math.trunc(asNumber(args[1])), columnIndex = args[2] === undefined ? 1 : Math.trunc(asNumber(args[2]));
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
        if (name === 'LEN') return asText(args[0] ?? '').length;
        if (name === 'UPPER') return asText(args[0] ?? '').toUpperCase();
        if (name === 'LOWER') return asText(args[0] ?? '').toLowerCase();
        if (name === 'TRIM') return asText(args[0] ?? '').trim().replace(/\s+/g, ' ');
        if (name === 'LEFT') { const count = args[1] === undefined ? 1 : Math.max(0, Math.trunc(asNumber(args[1]))); return asText(args[0] ?? '').slice(0, count); }
        if (name === 'RIGHT') { const count = args[1] === undefined ? 1 : Math.max(0, Math.trunc(asNumber(args[1]))); const text = asText(args[0] ?? ''); return count ? text.slice(-count) : ''; }
        if (name === 'MID') { const start = Math.max(1, Math.trunc(asNumber(args[1] ?? 1))), count = Math.max(0, Math.trunc(asNumber(args[2] ?? 0))); return asText(args[0] ?? '').slice(start - 1, start - 1 + count); }
        if (name === 'VALUE') { const text = asText(args[0] ?? '').trim(); const number = Number(text); if (text === '' || !Number.isFinite(number)) return ERROR('#VALUE!'); return number; }
        if (name === 'TODAY') { if (args.length) return ERROR('#VALUE!'); return new Date().toISOString().slice(0, 10); }
        if (name === 'NOW') { if (args.length) return ERROR('#VALUE!'); return new Date().toISOString().slice(0, 16).replace('T', ' '); }
        if (name === 'DATE') {
          if (args.length !== 3) return ERROR('#VALUE!');
          const year = Math.trunc(asNumber(args[0])), month = Math.trunc(asNumber(args[1])), day = Math.trunc(asNumber(args[2]));
          if (year < 1900 || year > 9999 || month < 1 || month > 12 || day < 1 || day > 31) return ERROR('#NUM!');
          const date = new Date(Date.UTC(year, month - 1, day));
          if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return ERROR('#NUM!');
          return date.toISOString().slice(0, 10);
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
    result[sheet.id] = out;
  }
  return result;
}

export { tokenize as tokenizeFormula };
