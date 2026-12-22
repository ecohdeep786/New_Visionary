import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyFunctionSuggestion, cellKey, cellRef, colIndex, colName, csvEscape, csvRowsFromSheet, formatCellValue, formulaErrorHelp, formulaFunctions,
  formulaGroups, formulaSuggestions, parseClipboardTable, parseCsv, parseRange, parseRaw, rangeCellKeys, rangeLabel, rawOf, selectionBox,
  serializeClipboardTable, sortSheetRows,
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
  assert.equal(csvRowsFromSheet(sheet, { A1: 'x', B2: 'y,z' }, 8, 4), 'x,,,\r\n,"y,z",,\r\n');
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
