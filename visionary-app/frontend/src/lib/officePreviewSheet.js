import { requirePart } from './officePreviewArchive.js';
import { child, children } from './officePreviewXml.js';

const truthy = value => ['1', 'true'].includes(value);
function richText(node) {
  return (node?.children || []).map(part => part.tag === 'x:t' ? part.text
    : part.tag === 'x:r' ? child(part, 'x:t')?.text : '').join('');
}

function columnNumber(name) {
  return [...name].reduce((n, letter) => n * 26 + letter.charCodeAt(0) - 64, 0);
}

export function columnName(number) {
  let name = '';
  for (let n = number; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + (n - 1) % 26) + name;
  return name;
}

function valueOf(cell, strings, formats, epoch1904) {
  const raw = child(cell, 'x:v')?.text;
  if (cell.attr.t === 'inlineStr') return { text: richText(child(cell, 'x:is')) };
  // Never evaluate a formula. Only its saved result is safe to show.
  if (raw === undefined || raw === '') return child(cell, 'x:f') ? { text: '—', uncached: true } : null;
  if (cell.attr.t === 's') {
    requirePart(/^\d+$/.test(raw) && Number(raw) < strings.length);
    return { text: strings[Number(raw)] };
  }
  if (cell.attr.t === 'b') return { text: truthy(raw) ? 'TRUE' : 'FALSE' };
  if (cell.attr.t && cell.attr.t !== 'n') return { text: raw };
  const value = Number(raw);
  const format = formats[Number(cell.attr.s || 0)];
  if (value >= 0 && value < 2957004 && format >= 14 && format <= 22) {
    // Excel's 1900 calendar includes a fictitious leap day at serial 60.
    const day = Math.floor(value);
    const date = new Date(Date.UTC(epoch1904 ? 1904 : 1899, epoch1904 ? 0 : 11, epoch1904 ? 1 : 31) +
      Math.round((value - (!epoch1904 && day >= 60 ? 1 : 0)) * 86400000)).toISOString();
    const calendar = !epoch1904 && day === 60 ? '1900-02-29' : date.slice(0, 10);
    const clock = date.slice(11, 19);
    return { text: format <= 17 ? calendar : format === 22 ? calendar + ' ' + clock : clock, numeric: true };
  }
  if (Number.isFinite(value) && [9, 10].includes(format)) return { text: (100 * value).toFixed(format === 9 ? 0 : 2) + '%', numeric: true };
  return { text: raw, numeric: true };
}

async function worksheet(pkg, sheet, strings, formats, epoch1904, budget) {
  const link = pkg.links.get(sheet.attr['r:id']);
  const doc = await pkg.part(link, 'worksheet', 'spreadsheetml.worksheet', 'x:worksheet');
  const hidden = new Uint8Array(16385);
  for (const col of children(child(doc, 'x:cols'), 'x:col')) {
    const first = Number(col.attr.min), last = Number(col.attr.max);
    requirePart(Number.isInteger(first) && Number.isInteger(last) && first >= 1 && last >= first && last <= 16384);
    if (truthy(col.attr.hidden)) hidden.fill(1, first, last + 1);
  }
  const rows = [], columns = new Set();
  let number = 0;
  for (const row of children(child(doc, 'x:sheetData'), 'x:row')) {
    const current = row.attr.r ? Number(row.attr.r) : number + 1;
    requirePart(Number.isInteger(current) && current > number && current <= 1048576);
    number = current;
    if (truthy(row.attr.hidden)) continue;
    let column = 0;
    const cells = Object.create(null);
    for (const cell of children(row, 'x:c')) {
      const ref = cell.attr.r?.match(/^([A-Z]{1,3})(\d{1,7})$/);
      requirePart(!cell.attr.r || (ref && Number(ref[2]) === current));
      const next = ref ? columnNumber(ref[1]) : column + 1;
      requirePart(next > column && next <= 16384);
      column = next;
      if (hidden[column]) continue;
      const value = valueOf(cell, strings, formats, epoch1904);
      if (!value) continue;
      budget.characters -= value.text.length;
      requirePart(--budget.cells >= 0 && budget.characters >= 0);
      columns.add(column);
      requirePart(columns.size <= 256);
      cells[column] = value;
    }
    if (Object.keys(cells).length) rows.push({ number, cells });
  }
  return { name: sheet.attr.name, rows, columns: [...columns].sort((a, b) => a - b).map(index => ({ index, label: columnName(index) })) };
}

export async function officeWorkbook(pkg) {
  const link = kind => [...pkg.links.values()].find(item => item.kind === kind);
  const shared = link('sharedStrings');
  const strings = shared ? children(await pkg.part(shared, 'sharedStrings', 'spreadsheetml.sharedStrings', 'x:sst'), 'x:si').map(richText) : [];
  const styles = link('styles');
  const styleDoc = styles && await pkg.part(styles, 'styles', 'spreadsheetml.styles', 'x:styleSheet');
  const formats = children(child(styleDoc, 'x:cellXfs'), 'x:xf').map(style => Number(style.attr.numFmtId));
  const epoch1904 = truthy(child(pkg.main, 'x:workbookPr')?.attr.date1904);
  const sheets = children(child(pkg.main, 'x:sheets'), 'x:sheet').filter(sheet => !sheet.attr.state || sheet.attr.state === 'visible');
  requirePart(sheets.length > 0 && sheets.length <= 64);
  const budget = { cells: 32000, characters: 2 * 1024 * 1024 };
  const pages = [];
  for (const sheet of sheets) {
    requirePart(sheet.attr.name && sheet.attr.name.length <= 128);
    pages.push(await worksheet(pkg, sheet, strings, formats, epoch1904, budget));
  }
  return { format: 'xlsx', pages };
}
