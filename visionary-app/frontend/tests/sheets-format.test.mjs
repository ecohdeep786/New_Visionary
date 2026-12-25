import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import {
  applyBorderPreset, applyFunctionSuggestion, buildOdsWorkbook, buildSheetPrintHtml, buildXlsxWorkbook, cellKey, cellRef, cellWithLink, cellWithNote, checkboxCellNextValue, checkboxCellState, cleanCell, colIndex, colName, columnWidthOf, conditionalFormatMatches, conditionalStyleFor, CONDITIONAL_OPERATORS, copyWorkbookContent,
  crc32, csvEscape, csvRowsFromSheet, formatCellValue, formatNumberPattern, formulaErrorHelp, formulaFunctions, formulaGroups, formulaSuggestions, isImportableSheetFile, linkedFormForSheet, normalizeSheetImages, parseClipboardTable, parseCsv,
  parseOdsWorkbook, parseRange, parseRaw, parseWorkbookFile, parseXlsxWorkbook, rangeCellKeys, rangeLabel, rawOf, rowHeightOf, safeSheetLink, selectionBox, serializeClipboardTable, sheetImportFormat, sheetNumberFormats, SheetImportError, SHEET_BORDER_PRESETS, SHEET_STYLE_KEYS, SHEET_TEXT_ROTATIONS, sortSheetRange, sortSheetRows, tsvRowsFromSheet,
  validationIssue, visibleRowIndicesForSheet, workbookFromTableRows, zipStore,
} from '../src/lib/sheetFormat.js';

test('sheet coordinates, ranges and selection boxes stay bounded', () => {
  assert.equal(colName(0), 'A');
  assert.equal(colName(25), 'Z');
  assert.equal(colName(26), 'AA');
  assert.equal(colIndex('AA'), 26);
  assert.equal(cellKey(0, 0), 'A1');
  assert.equal(cellKey(9, 27), 'AB10');
  assert.deepEqual(cellRef('B2'), { col: 1, row: 1, key: 'B2' });
  assert.deepEqual(cellRef('$AA$10'), { col: 26, row: 9, key: 'AA10' });
  assert.equal(cellRef('invalid'), null);
  assert.equal(cellRef('A0'), null);
  assert.deepEqual(parseRange('b3:a1'), { c1: 0, c2: 1, r1: 0, r2: 2 });
  assert.deepEqual(selectionBox('B2', 'A1'), { c1: 0, c2: 1, r1: 0, r2: 1 });
  assert.equal(rangeLabel('B2', 'B2'), 'B2');
  assert.equal(rangeLabel('B2', 'D4'), 'B2:D4');
  assert.deepEqual(rangeCellKeys('B2', 'C3', 60, 12), ['B2', 'C2', 'B3', 'C3']);
  assert.deepEqual(rangeCellKeys('Z1', 'AA2', 1, 26), ['Z1']);
});

test('sheet cell parsing understands formulas, numbers, percents and escaped text', () => {
  assert.equal(parseRaw(''), null);
  assert.deepEqual(parseRaw('=SUM(A1:A3)'), { f: '=SUM(A1:A3)' });
  assert.deepEqual(parseRaw(' 42 '), { v: 42 });
  assert.deepEqual(parseRaw('25%'), { v: 0.25, numberFormat: 'percent' });
  assert.deepEqual(parseRaw("'=not a formula"), { v: '=not a formula' });
  assert.deepEqual(parseRaw('Field notes'), { v: 'Field notes' });
  assert.equal(rawOf({ f: '=1+1', v: 2 }), '=1+1');
  assert.equal(rawOf({ v: 12 }), '12');
  assert.equal(rawOf(null), '');
});

test('number formats render general, number, currency and percent values', () => {
  assert.equal(formatCellValue(2300, {}, 'en'), '2300');
  assert.equal(formatCellValue(2300.5, { numberFormat: 'number', decimals: 2 }, 'en-US'), '2,300.50');
  assert.equal(formatCellValue(1234.5, { numberFormat: 'currency', decimals: 2 }, 'en-US'), '$1,234.50');
  assert.equal(formatCellValue(0.65, { numberFormat: 'percent', decimals: 0 }, 'en-US'), '65%');
  assert.equal(formatCellValue('#DIV/0!', {}, 'en'), '#DIV/0!');
  assert.equal(formatCellValue(null, {}, 'en'), '');
  assert.equal(formatCellValue(0.30000000000000004, {}, 'en'), '0.3');
});

test('formula help, suggestions and function catalogue cover the extended engine', () => {
  for (const name of ['SUMIF', 'COUNTIF', 'AVERAGEIF', 'VLOOKUP', 'INDEX', 'MATCH', 'MEDIAN', 'PRODUCT', 'ROUNDUP', 'ROUNDDOWN', 'TRIM', 'LEFT', 'RIGHT', 'MID', 'VALUE', 'TODAY', 'NOW', 'DATE', 'COUNTBLANK']) {
    assert.ok(formulaFunctions.includes(name), `${name} is documented`);
  }
  assert.equal(formulaGroups.length, 5);
  assert.match(formulaErrorHelp('#DIV/0!'), /divided by zero/);
  assert.match(formulaErrorHelp('#CIRCULAR!'), /refers back to itself/);
  assert.equal(formulaErrorHelp('#N/A'), 'The lookup value was not found in the range.');
  assert.equal(formulaErrorHelp('not an error'), '');
  assert.deepEqual(formulaSuggestions('plain text'), []);
  assert.ok(formulaSuggestions('=COU').includes('COUNTIF'));
  assert.ok(formulaSuggestions('=VLO').includes('VLOOKUP'));
  assert.equal(applyFunctionSuggestion('=COU', 'COUNTIF'), '=COUNTIF(');
});

test('CSV and clipboard tables parse, escape, serialize and export evaluated values', () => {
  assert.deepEqual(parseCsv('Name,Score\n"Anita, A.",91\n"quoted ""cell""",7'), [['Name', 'Score'], ['Anita, A.', '91'], ['quoted "cell"', '7']]);
  assert.equal(csvEscape('a,b'), '"a,b"');
  assert.equal(csvEscape('say "hi"'), '"say ""hi"""');
  assert.deepEqual(parseClipboardTable('A\tB\n1\t2\n'), [['A', 'B'], ['1', '2']]);
  assert.deepEqual(parseClipboardTable('"A,1",B\n2,C'), [['A,1', 'B'], ['2', 'C']]);
  assert.equal(serializeClipboardTable([['A', 'B'], ['1', '2']]), 'A\tB\n1\t2');
  const sheet = { rowCount: 8, colCount: 4, cells: { A1: { v: 'x' }, B2: { v: 'y,z' } } };
  assert.equal(csvRowsFromSheet(sheet, { A1: 'x', B2: 'y,z' }, 8, 4), 'x,\r\n,"y,z"\r\n');
  const formatted = { rowCount: 4, colCount: 4, cells: { A1: { v: 1234.5, numberFormat: 'currency', decimals: 2 }, B1: { v: 1234.5, numberFormat: 'number', decimals: 2, bold: true }, A2: { f: '=SUM(1,2)' } } };
  assert.equal(csvRowsFromSheet(formatted, { A2: 3 }, 4, 4, 'en-US'), '"$1,234.50","1,234.50"\r\n3,\r\n');
  assert.equal(tsvRowsFromSheet(formatted, { A2: 3 }, 4, 4, 'en-US'), '$1,234.50\t1,234.50\r\n3\t\r\n');
});

test('conditional formatting rules, column widths and row heights resolve deterministically', () => {
  assert.ok(CONDITIONAL_OPERATORS.length >= 8);
  assert.equal(conditionalFormatMatches({ operator: 'greaterThan', value: '10' }, 12), true);
  assert.equal(conditionalFormatMatches({ operator: 'greaterThan', value: '10' }, 8), false);
  assert.equal(conditionalFormatMatches({ operator: 'between', value: '5', value2: '10' }, 7), true);
  assert.equal(conditionalFormatMatches({ operator: 'contains', value: 'field' }, 'Field notes'), true);
  assert.equal(conditionalFormatMatches({ operator: 'empty' }, ''), true);
  assert.equal(conditionalFormatMatches({ operator: 'notEmpty' }, ''), false);
  const sheet = {
    columnWidths: { A: 180, C: 240 }, rowHeights: { '2': 64, '5': 120 },
    conditionalFormats: [
      { id: 'r1', range: 'A1:B3', operator: 'greaterThan', value: '10', fill: '#fee2e2', color: '#b3261e' },
      { id: 'r2', range: 'C1:C2', operator: 'contains', value: 'ok', fill: '#dcfce7' },
    ],
  };
  assert.equal(columnWidthOf(sheet, 0), 180);
  assert.equal(columnWidthOf(sheet, 1), 112);
  assert.equal(rowHeightOf(sheet, 1), 64);
  assert.equal(rowHeightOf(sheet, 0), 36);
  assert.deepEqual(conditionalStyleFor(sheet, 'A2', 12), { fill: '#fee2e2', color: '#b3261e', ruleId: 'r1' });
  assert.equal(conditionalStyleFor(sheet, 'A2', 4), null);
  assert.equal(conditionalStyleFor(sheet, 'C2', 'OK result').ruleId, 'r2');
  assert.equal(conditionalStyleFor(sheet, 'D1', 'OK result'), null);
});

test('column sorting keeps header rows, moves whole rows and supports descending order', () => {
  const sheet = {
    rowCount: 8, colCount: 4, frozenRows: 1,
    cells: {
      A1: { v: 'Name', bold: true }, B1: { v: 'Score', bold: true },
      A2: { v: 'Rohan' }, B2: { v: 74 },
      A3: { v: 'Anita' }, B3: { v: 91 },
      A4: { v: 'Meera' }, B4: { v: 82 },
    },
  };
  const asc = sortSheetRows(sheet, 1, 'asc', 'en', {});
  assert.equal(asc.A1.v, 'Name');
  assert.equal(asc.A2.v, 'Rohan');
  assert.equal(asc.A3.v, 'Meera');
  assert.equal(asc.A4.v, 'Anita');
  assert.equal(asc.B3.v, 82);
  const desc = sortSheetRows(sheet, 1, 'desc', 'en', {});
  assert.equal(desc.A2.v, 'Anita');
  assert.equal(desc.A4.v, 'Rohan');
  assert.equal(desc.B2.v, 91);
});

function unzipStored(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder();
  const out = {};
  let offset = 0;
  while (offset + 4 <= bytes.length && view.getUint32(offset, true) === 0x04034b50) {
    const size = view.getUint32(offset + 18, true);
    const nameLen = view.getUint16(offset + 26, true);
    const extraLen = view.getUint16(offset + 28, true);
    const name = decoder.decode(bytes.slice(offset + 30, offset + 30 + nameLen));
    const data = bytes.slice(offset + 30 + nameLen + extraLen, offset + 30 + nameLen + extraLen + size);
    out[name] = decoder.decode(data);
    offset += 30 + nameLen + extraLen + size;
  }
  return out;
}

test('extended number formats render date, time, date time, scientific, plain text and custom patterns', () => {
  assert.ok(sheetNumberFormats.some(format => format.value === 'date' && format.label === 'Date'));
  assert.ok(sheetNumberFormats.some(format => format.value === 'custom' && format.label === 'Custom number format'));
  assert.equal(formatCellValue('2026-12-23', { numberFormat: 'date' }, 'en-US'), '12/23/2026');
  assert.match(formatCellValue(0.5, { numberFormat: 'time' }, 'en-US'), /^12:00:00\sPM$/);
  assert.match(formatCellValue('2026-12-23 14:30:00', { numberFormat: 'datetime' }, 'en-US'), /^12\/23\/2026, 2:30:00\sPM$/);
  assert.equal(formatCellValue(12345.678, { numberFormat: 'scientific', decimals: 2 }, 'en-US'), '1.23E+04');
  assert.equal(formatCellValue(1234.5, { numberFormat: 'text' }, 'en-US'), '1234.5');
  assert.equal(formatCellValue(1234.5, { numberFormat: 'custom', numberPattern: '"$"#,##0.00' }, 'en-US'), '$1,234.50');
  assert.equal(formatCellValue(0.256, { numberFormat: 'custom', numberPattern: '0.0%' }, 'en-US'), '25.6%');
  assert.equal(formatCellValue('2026-12-23', { numberFormat: 'custom', numberPattern: 'yyyy-mm-dd' }, 'en-US'), '2026-12-23');
  assert.equal(formatCellValue('2026-12-23 13:05', { numberFormat: 'custom', numberPattern: 'hh:mm' }, 'en-US'), '13:05');
  assert.equal(formatCellValue(1.5, { numberFormat: 'custom', numberPattern: '0.00E+00' }, 'en-US'), '1.50E+00');
  assert.equal(formatNumberPattern(-1234.5, '#,##0.00;(#,##0.00)'), '(1,234.50)');
  const cleaned = cleanCell({ v: 20261223, numberFormat: 'date' });
  assert.deepEqual(cleaned, { v: 20261223, numberFormat: 'date' });
  const custom = cleanCell({ v: 1, numberFormat: 'custom', numberPattern: '0.000' });
  assert.deepEqual(custom, { v: 1, numberFormat: 'custom', numberPattern: '0.000' });
  assert.deepEqual(cleanCell({ v: 1, numberFormat: 'custom', numberPattern: '' }), { v: 1 });
  assert.deepEqual(cleanCell({ v: 1, numberFormat: 'unknown' }), { v: 1 });
});

test('borders, notes, links and text rotation validate, clean and apply to selections', () => {
  for (const name of ['borders', 'textRotation', 'numberPattern']) assert.ok(SHEET_STYLE_KEYS.includes(name));
  assert.ok(SHEET_BORDER_PRESETS.some(preset => preset.value === 'outer'));
  assert.ok(SHEET_TEXT_ROTATIONS.some(entry => entry.value === 'stack'));
  assert.equal(safeSheetLink('https://example.test/a?b=1'), 'https://example.test/a?b=1');
  assert.equal(safeSheetLink('mailto:teacher@example.test'), 'mailto:teacher@example.test');
  assert.equal(safeSheetLink('javascript:alert(1)'), '');
  assert.equal(safeSheetLink('data:text/html,hi'), '');
  assert.equal(safeSheetLink('/relative'), '');
  const cleaned = cleanCell({
    v: 'Hi', note: 'Remember this', link: 'https://example.test/doc', textRotation: -45,
    borders: {
      top: { style: 'solid', width: 2, color: '#FF0000' },
      bottom: { style: 'weird', width: 1, color: '#000000' },
      left: { style: 'dashed', width: 9, color: '#000000' },
      right: { style: 'dotted', width: 1, color: '#000000' },
    },
  });
  assert.equal(cleaned.note, 'Remember this');
  assert.equal(cleaned.link, 'https://example.test/doc');
  assert.equal(cleaned.textRotation, -45);
  assert.deepEqual(cleaned.borders, {
    top: { style: 'solid', width: 2, color: '#ff0000' },
    right: { style: 'dotted', width: 1, color: '#000000' },
  });
  assert.deepEqual(cleanCell({ v: 'x', textRotation: 0, link: 'javascript:x', note: '   ', borders: { top: { style: 'solid', width: 1, color: 'red' } } }), { v: 'x' });
  assert.deepEqual(cleanCell({ v: 'x', textRotation: 'stack' }), { v: 'x', textRotation: 'stack' });
  assert.equal(cellWithNote({ v: 'x', bold: true }, 'A note').note, 'A note');
  assert.equal(cellWithNote({ v: 'x', note: 'A' }, '').note, undefined);
  assert.equal(cellWithLink({ v: 'x' }, 'mailto:a@b.test').link, 'mailto:a@b.test');
  assert.equal(cellWithLink({ v: 'x', link: 'mailto:a@b.test' }, undefined).link, undefined);

  const sheet = { cells: { A1: { v: 'A' }, B2: { v: 'B', bold: true }, C1: { v: 'outside' } } };
  const outer = applyBorderPreset(sheet, 'A1', 'B2', 'outer', { style: 'solid', width: 2, color: '#0000FF' });
  assert.equal(outer.error, undefined);
  assert.deepEqual(Object.keys(outer.cells.A1.borders).sort(), ['left', 'top']);
  assert.deepEqual(Object.keys(outer.cells.B2.borders).sort(), ['bottom', 'right']);
  assert.equal(outer.cells.B2.bold, true);
  assert.equal(outer.cells.C1.borders, undefined);
  const inner = applyBorderPreset(sheet, 'A1', 'B2', 'inner');
  assert.deepEqual(Object.keys(inner.cells.A1.borders).sort(), ['bottom', 'right']);
  assert.equal(inner.cells.B2.borders, undefined);
  const all = applyBorderPreset(sheet, 'A1', 'A1', 'all', { style: 'solid', width: 1, color: '#000000' });
  assert.deepEqual(Object.keys(all.cells.A1.borders).sort(), ['bottom', 'left', 'right', 'top']);
  const none = applyBorderPreset(outer, 'A1', 'B2', 'none');
  assert.equal(none.cells.A1.borders, undefined);
  assert.equal(none.cells.B2.bold, true);
  assert.match(applyBorderPreset(sheet, 'A1', 'B2', 'diagonal').error, /Choose a border style/);
});

test('conditional formatting supports text operators, text styles, colour scales and data bars', () => {
  assert.equal(conditionalFormatMatches({ operator: 'notBetween', value: '5', value2: '10' }, 12), true);
  assert.equal(conditionalFormatMatches({ operator: 'notBetween', value: '5', value2: '10' }, 7), false);
  assert.equal(conditionalFormatMatches({ operator: 'notContains', value: 'bad' }, 'good result'), true);
  assert.equal(conditionalFormatMatches({ operator: 'startsWith', value: 'pre' }, 'Prefix'), true);
  assert.equal(conditionalFormatMatches({ operator: 'endsWith', value: '.com' }, 'a@b.com'), true);
  const sheet = {
    rowCount: 5, colCount: 4,
    cells: { A1: { v: 10 }, A2: { v: 20 }, A3: { v: 30 } },
    conditionalFormats: [
      { id: 'scale', type: 'colorScale', range: 'A1:A3', minColor: '#ff0000', midColor: '#ffff00', maxColor: '#00ff00' },
      { id: 'bar', type: 'dataBar', range: 'B1:B4', color: '#1a73e8' },
      { id: 'text', range: 'C1:C2', operator: 'startsWith', value: 'Hi', fill: '#dcfce7', bold: true, italic: true, underline: true, strikethrough: true },
    ],
  };
  const low = conditionalStyleFor(sheet, 'A1', 10, { A1: 10, A2: 20, A3: 30 });
  assert.equal(low.type, 'colorScale');
  assert.equal(low.fill, '#ff0000');
  const mid = conditionalStyleFor(sheet, 'A2', 20, { A1: 10, A2: 20, A3: 30 });
  assert.equal(mid.fill, '#ffff00');
  const high = conditionalStyleFor(sheet, 'A3', 30, { A1: 10, A2: 20, A3: 30 });
  assert.equal(high.fill, '#00ff00');
  const bar = conditionalStyleFor(sheet, 'B2', 25, { B1: 0, B2: 25, B3: 50, B4: 100 });
  assert.equal(bar.type, 'dataBar');
  assert.equal(bar.dataBar.ratio, 0.25);
  assert.deepEqual(conditionalStyleFor(sheet, 'C1', 'Hi there'), { fill: '#dcfce7', color: null, ruleId: 'text', bold: true, italic: true, underline: true, strikethrough: true });
  assert.equal(conditionalStyleFor(sheet, 'C2', 'Bye'), null);
  assert.ok(CONDITIONAL_OPERATORS.some(entry => entry.value === 'notBetween'));
});

test('data validation supports dates, text prefixes, number outside ranges and custom checkboxes', () => {
  assert.equal(validationIssue({ type: 'number', operator: 'notBetween', value: '5', value2: '10' }, '12', 12), '');
  assert.match(validationIssue({ type: 'number', operator: 'notBetween', value: '5', value2: '10' }, '7', 7), /outside the allowed range/);
  assert.equal(validationIssue({ type: 'text', operator: 'startsWith', value: 'Dr' }, 'Dr Rao', 'Dr Rao'), '');
  assert.equal(validationIssue({ type: 'text', operator: 'endsWith', value: 'ing' }, 'Running', 'Running'), '');
  assert.match(validationIssue({ type: 'date', operator: 'greaterThan', value: '2026-01-01' }, '2025-12-31', '2025-12-31'), /date after/);
  assert.equal(validationIssue({ type: 'date', operator: 'between', value: '2026-01-01', value2: '2026-12-31' }, '2026-06-01', '2026-06-01'), '');
  assert.match(validationIssue({ type: 'date', operator: 'between', value: '2026-01-01', value2: '2026-12-31' }, 'soon', 'soon'), /valid date/);
  const rule = { type: 'checkbox', checkedValue: 'Yes', uncheckedValue: 'No' };
  assert.equal(validationIssue(rule, 'Yes', 'Yes'), '');
  assert.equal(validationIssue(rule, 'No', 'No'), '');
  assert.match(validationIssue(rule, 'Maybe', 'Maybe'), /checkbox/);
  assert.equal(checkboxCellState(rule, { v: 'Yes' }), true);
  assert.equal(checkboxCellState(rule, { v: 'No' }), false);
  assert.equal(checkboxCellNextValue(rule, { v: 'Yes' }), 'No');
  assert.equal(checkboxCellNextValue(rule, { v: 'No' }), 'Yes');
  assert.equal(checkboxCellState({ type: 'checkbox' }, { v: true }), true);
  assert.equal(checkboxCellNextValue({ type: 'checkbox' }, { v: true }), false);
});

test('filter conditions, range sorting and print HTML are deterministic', () => {
  const sheet = {
    rowCount: 6, colCount: 4, frozenRows: 1, filter: { col: 1, op: 'greaterThan', value: '10' },
    cells: { A1: { v: 'Name' }, B1: { v: 'Score' }, A2: { v: 'Anita' }, B2: { v: 20 }, A3: { v: 'Rohan' }, B3: { v: 5 }, A4: { v: 'Meera' }, B4: { v: 15 } },
  };
  assert.deepEqual(visibleRowIndicesForSheet(sheet, {}), [0, 1, 3]);
  assert.deepEqual(visibleRowIndicesForSheet({ ...sheet, filter: { col: 0, op: 'contains', value: 'me' } }, {}), [0, 3]);
  assert.deepEqual(visibleRowIndicesForSheet({ ...sheet, filter: { col: 0, op: 'empty' } }, {}), [0, 4, 5]);
  assert.deepEqual(visibleRowIndicesForSheet({ ...sheet, filter: { col: 0, value: 'Meera' } }, {}), [0, 3]);
  const rangeSheet = {
    rowCount: 6, colCount: 4,
    cells: { A1: { v: 'Name' }, B1: { v: 'Score' }, C1: { v: 'Outside' }, A2: { v: 'Rohan' }, B2: { v: 74 }, A3: { v: 'Anita' }, B3: { v: 91 }, A4: { v: 'Meera' }, B4: { v: 82 }, C2: { v: 'keep' } },
  };
  const asc = sortSheetRange(rangeSheet, 'A1', 'B4', { hasHeaderRow: true, column: 1, direction: 'asc' });
  assert.equal(asc.error, undefined);
  assert.equal(asc.cells.A2.v, 'Rohan');
  assert.equal(asc.cells.A3.v, 'Meera');
  assert.equal(asc.cells.A4.v, 'Anita');
  assert.equal(asc.cells.C2.v, 'keep');
  const desc = sortSheetRange(rangeSheet, 'A1', 'B4', { hasHeaderRow: true, column: 1, direction: 'desc' });
  assert.equal(desc.cells.A2.v, 'Anita');
  const headerless = sortSheetRange(rangeSheet, 'A2', 'B4', { hasHeaderRow: false, column: 0, direction: 'asc' });
  assert.equal(headerless.cells.A2.v, 'Anita');
  assert.match(sortSheetRange(rangeSheet, 'A1', 'A1', { hasHeaderRow: true }).error, /two rows/);
  const html = buildSheetPrintHtml({
    title: 'Q1 <Report>', sheet: {
      rowCount: 3, colCount: 3,
      cells: { A1: { v: 'Safe <tag>', bold: true, fill: '#dbeafe', borders: { top: { style: 'solid', width: 2, color: '#ff0000' } } }, B1: { v: 'Site', link: 'https://example.test' } },
    }, options: { landscape: true, gridlines: false },
  });
  assert.match(html, /@page \{ size: landscape;/);
  assert.match(html, /Q1 &lt;Report&gt;/);
  assert.match(html, /Safe &lt;tag&gt;/);
  assert.match(html, /border-top:2px solid #ff0000/);
  assert.match(html, /href="https:\/\/example.test"/);
  assert.match(html, /border:0/);
});

test('XLSX and ODS exports are valid stored ZIP containers with styles, links, notes, formulas and dates', () => {
  assert.equal(crc32(new TextEncoder().encode('hello')), 0x3610a686);
  const workbook = {
    title: 'Export test',
    activeSheetId: 's1',
    sheets: [
      {
        id: 's1', name: 'Data & Notes', rowCount: 4, colCount: 4, frozenRows: 1, frozenCols: 1,
        merges: ['A3:B3'], columnWidths: { A: 140 }, rowHeights: { '1': 30 },
        validations: [{ id: 'v1', range: 'B2:B4', type: 'list', options: ['Low', 'High'], allowBlank: true }],
        cells: {
          A1: { v: 'Item', bold: true, fill: '#dbeafe' },
          B1: { v: 'Value' },
          A2: { v: 'Link', link: 'https://example.test/x?a=1&b=2', note: 'Check this <link>' },
          B2: { f: '=SUM(1,2)' },
          A3: { v: '2026-12-23', numberFormat: 'date' },
          C3: { v: '12:30', numberFormat: 'time', textRotation: -45, borders: { bottom: { style: 'dashed', width: 2, color: '#00aa00' } } },
        },
      },
      { id: 's2', name: 'Hidden', hidden: true, rowCount: 2, colCount: 2, cells: { A1: { v: 'secret' } } },
    ],
  };
  const xlsxBytes = buildXlsxWorkbook(workbook, { s1: { B2: 3 } });
  const xlsx = unzipStored(xlsxBytes);
  for (const name of ['[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/worksheets/sheet1.xml', 'xl/worksheets/sheet2.xml', 'xl/comments1.xml', 'xl/drawings/vmlDrawing1.vml']) {
    assert.ok(name in xlsx, `xlsx includes ${name}`);
  }
  assert.match(xlsx['xl/workbook.xml'], /name="Data &amp; Notes"/);
  assert.match(xlsx['xl/workbook.xml'], /name="Hidden" sheetId="2" state="hidden"/);
  assert.match(xlsx['xl/styles.xml'], /<b\/>/);
  assert.match(xlsx['xl/styles.xml'], /patternType="solid"/);
  assert.match(xlsx['xl/styles.xml'], /style="(?:dashed|mediumDashed)"/);
  assert.match(xlsx['xl/styles.xml'], /numFmtId="164"/);
  assert.match(xlsx['xl/worksheets/sheet1.xml'], /<f>SUM\(1,2\)<\/f><v>3<\/v>/);
  assert.match(xlsx['xl/worksheets/sheet1.xml'], /<mergeCell ref="A3:B3"\/>/);
  assert.match(xlsx['xl/worksheets/sheet1.xml'], /<hyperlink ref="A2" r:id="rId1"\/>/);
  assert.match(xlsx['xl/worksheets/sheet1.xml'], /<dataValidation type="list"[^>]*sqref="B2:B4"/);
  assert.match(xlsx['xl/worksheets/sheet1.xml'], /legacyDrawing/);
  assert.match(xlsx['xl/comments1.xml'], /Check this &lt;link&gt;/);
  assert.match(xlsx['xl/comments1.xml'], /ref="A2"/);
  assert.match(xlsx['xl/worksheets/sheet1.xml'], /<pane xSplit="1" ySplit="1"/);
  assert.match(xlsx['xl/worksheets/sheet1.xml'], /<v>46379<\/v>/);
  const odsBytes = buildOdsWorkbook(workbook, { s1: { B2: 3 } });
  const ods = unzipStored(odsBytes);
  assert.equal(Object.keys(ods)[0], 'mimetype');
  assert.equal(ods.mimetype, 'application/vnd.oasis.opendocument.spreadsheet');
  for (const name of ['content.xml', 'styles.xml', 'meta.xml', 'settings.xml', 'META-INF/manifest.xml']) assert.ok(name in ods, `ods includes ${name}`);
  assert.match(ods['META-INF/manifest.xml'], /application\/vnd\.oasis\.opendocument\.spreadsheet/);
  assert.match(ods['content.xml'], /table:name="Data &amp; Notes"/);
  assert.match(ods['content.xml'], /table:name="Hidden"[^>]*table:display="false"/);
  assert.match(ods['content.xml'], /table:formula="of:=SUM\(1;2\)"/);
  assert.match(ods['content.xml'], /office:annotation/);
  assert.match(ods['content.xml'], /Check this &lt;link&gt;/);
  assert.match(ods['content.xml'], /xlink:href="https:\/\/example\.test\/x\?a=1&amp;b=2"/);
  assert.match(ods['content.xml'], /office:value-type="date" office:date-value="2026-12-23"/);
  assert.match(ods['content.xml'], /office:value-type="time" office:time-value="PT12H30M0S"/);
  assert.match(ods['content.xml'], /table:number-columns-spanned="2"/);
  assert.match(ods['content.xml'], /fo:font-weight="bold"/);
  assert.match(ods['content.xml'], /style:rotation-angle="-45"/);
});

test('XLSX and ODS exports parse back into matching workbooks (sheet names, formulas, styles, merges, dates and tabs)', () => {
  const workbook = {
    title: 'Round trip', activeSheetId: 's1',
    sheets: [
      {
        id: 's1', name: 'Data & Notes', rowCount: 4, colCount: 4, frozenRows: 1, frozenCols: 1,
        merges: ['A3:B3'], columnWidths: { A: 140 }, rowHeights: { '1': 30 },
        cells: {
          A1: { v: 'Item', bold: true, fill: '#dbeafe' },
          B1: { v: 'Value' },
          A2: { v: 'Link', link: 'https://example.test/x?a=1&b=2', note: 'Check this <link>' },
          B2: { f: '=SUM(1,2)' },
          A3: { v: '2026-12-23', numberFormat: 'date' },
          C3: { v: '12:30', numberFormat: 'time', textRotation: -45, borders: { bottom: { style: 'dashed', width: 2, color: '#00aa00' } } },
        },
      },
      { id: 's2', name: 'Hidden', hidden: true, rowCount: 2, colCount: 2, cells: { A1: { v: 'secret' } } },
    ],
  };
  const xlsxBytes = buildXlsxWorkbook(workbook, { s1: { B2: 3 } });
  const parsedXlsx = parseXlsxWorkbook(xlsxBytes);
  assert.deepEqual(parsedXlsx.warnings, []);
  const xlsx = parsedXlsx.workbook;
  assert.equal(xlsx.sheets.length, 2);
  assert.equal(xlsx.sheets[0].name, 'Data & Notes');
  assert.equal(xlsx.sheets[0].hidden, undefined);
  assert.equal(xlsx.sheets[1].name, 'Hidden');
  assert.equal(xlsx.sheets[1].hidden, true);
  assert.equal(xlsx.sheets[0].frozenRows, 1);
  assert.equal(xlsx.sheets[0].frozenCols, 1);
  assert.deepEqual(xlsx.sheets[0].merges, ['A3:B3']);
  assert.equal(xlsx.sheets[0].columnWidths.A, 140);
  assert.equal(xlsx.sheets[0].rowHeights['1'], 30);
  assert.equal(xlsx.sheets[0].cells.A1.v, 'Item');
  assert.equal(xlsx.sheets[0].cells.A1.bold, true);
  assert.equal(xlsx.sheets[0].cells.A1.fill, '#dbeafe');
  assert.equal(xlsx.sheets[0].cells.B2.f, '=SUM(1,2)');
  assert.equal(xlsx.sheets[0].cells.B2.v, 3);
  assert.equal(xlsx.sheets[0].cells.A3.v, '2026-12-23');
  assert.equal(xlsx.sheets[0].cells.A3.numberFormat, 'date');
  assert.equal(xlsx.sheets[0].cells.C3.v, '12:30:00');
  assert.equal(xlsx.sheets[0].cells.C3.numberFormat, 'time');
  assert.deepEqual(xlsx.sheets[0].cells.C3.borders.bottom, { style: 'dashed', width: 2, color: '#00aa00' });
  assert.equal(xlsx.sheets[0].cells.A2.link, 'https://example.test/x?a=1&b=2');
  assert.equal(xlsx.sheets[1].cells.A1.v, 'secret');

  const odsBytes = buildOdsWorkbook(workbook, { s1: { B2: 3 } });
  const parsedOds = parseOdsWorkbook(odsBytes);
  assert.deepEqual(parsedOds.warnings, []);
  const ods = parsedOds.workbook;
  assert.equal(ods.sheets.length, 2);
  assert.equal(ods.sheets[0].name, 'Data & Notes');
  assert.equal(ods.sheets[1].hidden, true);
  assert.deepEqual(ods.sheets[0].merges, ['A3:B3']);
  assert.equal(ods.sheets[0].columnWidths.A, 140);
  assert.equal(ods.sheets[0].rowHeights['1'], 30);
  assert.equal(ods.sheets[0].cells.A1.v, 'Item');
  assert.equal(ods.sheets[0].cells.A1.bold, true);
  assert.equal(ods.sheets[0].cells.A1.fill, '#dbeafe');
  assert.equal(ods.sheets[0].cells.B2.f, '=SUM(1,2)');
  assert.equal(ods.sheets[0].cells.B2.v, 3);
  assert.equal(ods.sheets[0].cells.A3.v, '2026-12-23');
  assert.equal(ods.sheets[0].cells.A3.numberFormat, 'date');
  assert.equal(ods.sheets[0].cells.C3.v, '12:30:00');
  assert.equal(ods.sheets[0].cells.C3.numberFormat, 'time');
  assert.equal(ods.sheets[0].cells.C3.textRotation, -45);
  assert.deepEqual(ods.sheets[0].cells.C3.borders.bottom, { style: 'dashed', width: 2, color: '#00aa00' });
  assert.equal(ods.sheets[0].cells.A2.link, 'https://example.test/x?a=1&b=2');
  assert.equal(ods.sheets[0].cells.A2.note, 'Check this <link>');
  assert.equal(ods.sheets[1].cells.A1.v, 'secret');
});

test('XLSX import reads shared/inline strings, booleans, formulas, active tab and multiple worksheets', () => {
  const archive = zipStore([
    { name: 'xl/workbook.xml', data: '<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView activeTab="1"/></bookViews><sheets><sheet name="Shared &amp; Data" sheetId="1" r:id="rId1"/><sheet name="Numbers" sheetId="2" r:id="rId2"/></sheets></workbook>' },
    { name: 'xl/_rels/workbook.xml.rels', data: '<Relationships><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="/xl/worksheets/sheet2.xml"/></Relationships>' },
    { name: 'xl/sharedStrings.xml', data: '<sst><si><t>Plain</t></si><si><r><t>Rich </t></r><r><t>text</t></r><rPh><t>phonetic</t></rPh></si></sst>' },
    { name: 'xl/worksheets/sheet1.xml', data: '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="inlineStr"><is><t>Inline</t></is></c><c r="D1" t="b"><v>1</v></c><c r="A2"><f>1+2</f><v>3</v></c></row></sheetData><mergeCells count="1"><mergeCell ref="A3:B4"/></mergeCells></worksheet>' },
    { name: 'xl/worksheets/sheet2.xml', data: '<worksheet><sheetData><row r="2"><c r="B2"><v>42</v></c></row></sheetData></worksheet>' },
  ]);
  const parsed = parseXlsxWorkbook(archive);
  assert.deepEqual(parsed.warnings, []);
  const { workbook } = parsed;
  assert.equal(workbook.activeSheetId, 'sheet-2');
  assert.equal(workbook.sheets[0].name, 'Shared & Data');
  assert.equal(workbook.sheets[0].cells.A1.v, 'Plain');
  assert.equal(workbook.sheets[0].cells.B1.v, 'Rich text');
  assert.equal(workbook.sheets[0].cells.C1.v, 'Inline');
  assert.equal(workbook.sheets[0].cells.D1.v, true);
  assert.equal(workbook.sheets[0].cells.A2.f, '=1+2');
  assert.equal(workbook.sheets[0].cells.A2.v, 3);
  assert.deepEqual(workbook.sheets[0].merges, ['A3:B4']);
  assert.equal(workbook.sheets[1].cells.B2.v, 42);
});

test('XLSX/ODS import decodes DEFLATE archives and fails honestly on unsupported or corrupt files', () => {
  const workbook = { title: '', activeSheetId: 's1', sheets: [{ id: 's1', name: 'Sheet 1', rowCount: 4, colCount: 4, cells: { A1: { v: 'Compressed text' }, B1: { f: '=LEN(A1)' } } }] };
  const stored = unzipStored(buildXlsxWorkbook(workbook, { s1: { B1: 15 } }));
  const encoder = new TextEncoder();
  const files = Object.entries(stored).map(([name, text]) => {
    const raw = encoder.encode(text);
    const data = new Uint8Array(deflateRawSync(raw));
    return { name: encoder.encode(name), raw, data, crc: crc32(raw) };
  });
  const localSize = files.reduce((sum, file) => sum + 30 + file.name.length + file.data.length, 0);
  const centralSize = files.reduce((sum, file) => sum + 46 + file.name.length, 0);
  const zip = new Uint8Array(localSize + centralSize + 22);
  const view = new DataView(zip.buffer);
  let offset = 0;
  const u16 = value => { view.setUint16(offset, value, true); offset += 2; };
  const u32 = value => { view.setUint32(offset, value >>> 0, true); offset += 4; };
  const offsets = [];
  for (const file of files) {
    offsets.push(offset);
    u32(0x04034b50); u16(20); u16(0x0800); u16(8); u16(0); u16(0); u32(file.crc); u32(file.data.length); u32(file.raw.length); u16(file.name.length); u16(0);
    zip.set(file.name, offset); offset += file.name.length;
    zip.set(file.data, offset); offset += file.data.length;
  }
  const centralStart = offset;
  files.forEach((file, index) => {
    u32(0x02014b50); u16(20); u16(20); u16(0x0800); u16(8); u16(0); u16(0); u32(file.crc); u32(file.data.length); u32(file.raw.length);
    u16(file.name.length); u16(0); u16(0); u16(0); u16(0); u32(0); u32(offsets[index]);
    zip.set(file.name, offset); offset += file.name.length;
  });
  u32(0x06054b50); u16(0); u16(0); u16(files.length); u16(files.length); u32(offset - centralStart); u32(centralStart); u16(0);
  const parsed = parseXlsxWorkbook(zip);
  assert.equal(parsed.workbook.sheets[0].cells.A1.v, 'Compressed text');
  assert.equal(parsed.workbook.sheets[0].cells.B1.f, '=LEN(A1)');

  assert.equal(sheetImportFormat('book.xlsx'), 'xlsx');
  assert.equal(sheetImportFormat('book.ods', 'application/octet-stream'), 'ods');
  assert.equal(sheetImportFormat('book.xls'), 'xls');
  assert.equal(sheetImportFormat('notes.csv'), 'text');
  assert.equal(isImportableSheetFile({ name: 'book.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), true);
  assert.equal(isImportableSheetFile({ name: 'book.ods' }), true);
  assert.equal(isImportableSheetFile({ name: 'book.xls' }), false);
  assert.equal(parseWorkbookFile(buildXlsxWorkbook(workbook), 'desk.xlsx').format, 'xlsx');
  assert.equal(parseWorkbookFile(buildOdsWorkbook(workbook), 'desk.ods').format, 'ods');
  assert.throws(() => parseWorkbookFile(buildXlsxWorkbook(workbook), 'legacy.xls'), error => error instanceof SheetImportError && error.code === 'unsupported');
  assert.throws(() => parseXlsxWorkbook(new Uint8Array([1, 2, 3, 4])), error => error instanceof SheetImportError && error.code === 'corrupt');
  assert.throws(() => parseXlsxWorkbook(buildXlsxWorkbook(workbook).slice(0, 80)), error => error instanceof SheetImportError && error.code === 'corrupt');
  assert.throws(() => parseOdsWorkbook(buildXlsxWorkbook(workbook)), error => error instanceof SheetImportError && error.code === 'unsupported');
  const badCrc = buildXlsxWorkbook(workbook);
  const nameLen = new DataView(badCrc.buffer, badCrc.byteOffset, badCrc.byteLength).getUint16(26, true);
  badCrc[30 + nameLen + 5] ^= 0xff;
  assert.throws(() => parseXlsxWorkbook(badCrc), error => error instanceof SheetImportError && error.code === 'corrupt');
});

test('Sheet metadata helpers keep form links, copies and images safe', () => {
  const formId = '2f1c4e8a-1b2c-4d5e-8f90-123456789abc';
  assert.deepEqual(linkedFormForSheet({ linkedFormId: formId, linkedFormTitle: '  Survey  ' }), { id: formId, title: 'Survey' });
  assert.deepEqual(linkedFormForSheet({ linkedFormId: formId }), { id: formId, title: '' });
  assert.equal(linkedFormForSheet({}), null);
  assert.equal(linkedFormForSheet({ linkedFormId: 'javascript:alert(1)' }), null);
  assert.equal(linkedFormForSheet(null), null);

  const source = {
    linkedFormId: formId, linkedFormTitle: 'Survey', activeSheetId: 's1',
    sheets: [{ id: 's1', name: 'Responses', cells: { A1: { v: 'row' } }, charts: [{ id: 'c1', type: 'bar', range: 'A1:A2' }], images: [{ id: 'i1', itemId: formId, name: 'Logo', width: 240, height: 160 }] }],
  };
  const copy = copyWorkbookContent(source);
  assert.equal(copy.linkedFormId, undefined);
  assert.equal(copy.linkedFormTitle, undefined);
  assert.equal(source.linkedFormId, formId);
  assert.deepEqual(copy.sheets, source.sheets);

  const images = normalizeSheetImages([
    { id: 'i1', itemId: formId, name: '  Chart <img>  ', mimeType: 'IMAGE/PNG', anchor: 'b2', width: 5000, height: 10 },
    { id: 'bad', itemId: 'not-a-uuid', name: 'Bad' },
    { id: 'no-anchor', itemId: formId, name: 'Second', anchor: 'nope' },
    ...Array.from({ length: 25 }, (_, index) => ({ id: 'extra-' + index, itemId: formId, name: 'Extra ' + index })),
  ]);
  assert.equal(images.length, 20);
  assert.deepEqual(images[0], { id: 'i1', itemId: formId, name: 'Chart <img>', width: 800, height: 40, mimeType: 'image/png', anchor: 'B2' });
  assert.equal(images[1].anchor, undefined);
  assert.equal(images[1].mimeType, undefined);
  assert.equal(normalizeSheetImages('not-an-array').length, 0);

  const fromRows = workbookFromTableRows([['Name', 'Score'], ['Anita', '91'], ['Rohan', '74']], { title: 'Marks' });
  assert.equal(fromRows.title, 'Marks');
  assert.deepEqual(fromRows.sheets[0].cells.A2, { v: 'Anita' });
  assert.deepEqual(fromRows.sheets[0].cells.B2, { v: 91 });
  assert.equal(fromRows.sheets[0].frozenRows, 1);
  assert.throws(() => workbookFromTableRows([['']]), error => error instanceof SheetImportError && error.code === 'empty');
  assert.throws(() => workbookFromTableRows([Array.from({ length: 27 }, () => 'x')]), error => error instanceof SheetImportError && error.code === 'limit');
});
