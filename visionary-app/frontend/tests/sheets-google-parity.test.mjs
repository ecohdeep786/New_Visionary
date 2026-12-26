import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  adjustCellDecimals, applyFill, cellKey, cellWithRaw, cleanCell, compileFindMatcher, dataValidationRuleForCell, DATA_VALIDATION_OPERATORS, DATA_VALIDATION_TYPES, deleteSheetColumn,
  deleteSheetRow, expandNamedRangesInFormula, expandNamedRangesInSheets, filterValuesForColumn, findCellMatches, findWorkbookMatches, FIND_MAX_PATTERN_LENGTH,
  flattenMenuEntries, formulaFunctions, formulaGroups, frozenOffsets, insertSheetColumn, insertSheetRow, isValidNamedRangeName, mergeGridMap, mergePlan, mergedAnchorFor, namedRangeForSelection,
  normalizeChartInput, normalizeMerges, normalizeRangeString, numberFormats, parseValidationOptions, renameNamedRangeInFormula, renameNamedRangeInSheets,
  renameSheetInFormula, renameSheetReferences, replaceInRaw, replaceWorkbookMatches, resolveNameBoxTarget, rowHeightOf, searchMenuEntries, SHEET_COLOR_ROWS,
  SHEET_COL_HEADER_HEIGHT, SHEET_DEFAULT_COL_WIDTH, SHEET_DEFAULT_ROW_HEIGHT, SHEET_FONT_SIZES, SHEET_FONTS, SHEET_QUICK_FUNCTIONS, SHEET_ROW_HEADER_WIDTH,
  SHEET_ZOOM_LEVELS, shiftFormulaReferences, summarizeSelection, transformFormulaReferences, transformRangeString, tsvRowsFromSheet, unmergePlan, updateNamedRange, validationIssue,
  validationIssueForCell,
} from '../src/lib/sheetFormat.js';
import { workspaceAppsCopy } from '../src/lib/workspaceAppsCopy.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = path => readFileSync(join(root, path), 'utf8');

test('Sheets exposes reference font, colour, number format and density constants with safe cell cleaning', () => {
  assert.ok(SHEET_FONTS.some(([value, label]) => value === '' && label === 'Default (Arial)'));
  assert.ok(SHEET_FONTS.some(([value]) => value === 'Arial'));
  assert.ok(SHEET_FONTS.some(([value, label]) => value === 'Roboto' && label === 'Roboto'));
  assert.ok(SHEET_FONT_SIZES.includes(10) && SHEET_FONT_SIZES.includes(72));
  assert.deepEqual(numberFormats.map(format => [format.value, format.label]), [
    ['general', 'Automatic'], ['number', 'Number'], ['percent', 'Percent'], ['currency', 'Currency'],
  ]);
  assert.deepEqual(SHEET_QUICK_FUNCTIONS, ['SUM', 'AVERAGE', 'COUNT', 'MAX', 'MIN']);
  assert.ok(formulaFunctions.includes('TEXT'));
  assert.ok(formulaGroups.find(group => group.label === 'Text').functions.includes('TEXT'));
  assert.ok(SHEET_ZOOM_LEVELS.includes(100) && SHEET_ZOOM_LEVELS.includes(200));
  assert.equal(SHEET_ROW_HEADER_WIDTH, 46);
  assert.equal(SHEET_COL_HEADER_HEIGHT, 24);
  assert.equal(SHEET_DEFAULT_ROW_HEIGHT, 21);
  assert.equal(SHEET_DEFAULT_COL_WIDTH, 100);
  assert.equal(SHEET_COLOR_ROWS.length, 8);
  assert.ok(SHEET_COLOR_ROWS.every(row => row.length === 10));
  assert.ok(DATA_VALIDATION_TYPES.some(type => type.value === 'list'));
  assert.ok(DATA_VALIDATION_TYPES.some(type => type.value === 'checkbox'));
  assert.ok(DATA_VALIDATION_OPERATORS.some(operator => operator.value === 'notContains'));

  const styled = cleanCell({
    v: 'Quarter', bold: true, italic: false, underline: true, strikethrough: true, align: 'center', verticalAlign: 'top',
    textWrap: 'wrap', fill: '#DCEEFB', color: '#1f1f1f', fontFamily: 'Roboto', fontSize: '14', numberFormat: 'currency', decimals: 2,
  });
  assert.deepEqual(styled, {
    v: 'Quarter', bold: true, underline: true, strikethrough: true, align: 'center', verticalAlign: 'top',
    textWrap: 'wrap', fill: '#DCEEFB', color: '#1f1f1f', fontFamily: 'Roboto', fontSize: 14, numberFormat: 'currency', decimals: 2,
  });
  const rejected = cleanCell({ v: 1, fill: 'red', color: 'javascript:alert(1)', fontFamily: 'Bad;font', fontSize: 500, align: 'justify', textWrap: 'scroll', decimals: 9 });
  assert.deepEqual(rejected, { v: 1 });
  const defaults = cleanCell({ v: 2, align: 'left', verticalAlign: 'middle', textWrap: 'overflow', numberFormat: 'general' });
  assert.deepEqual(defaults, { v: 2 });

  assert.deepEqual(adjustCellDecimals({}, 1), { numberFormat: 'number', decimals: 1 });
  assert.deepEqual(adjustCellDecimals({ numberFormat: 'currency', decimals: 2 }, -1), { numberFormat: 'currency', decimals: 1 });
  assert.deepEqual(adjustCellDecimals({ numberFormat: 'percent' }, 1), { numberFormat: 'percent', decimals: 1 });
  assert.deepEqual(adjustCellDecimals({ numberFormat: 'number', decimals: 4 }, 1), { numberFormat: 'number', decimals: 4 });

  assert.deepEqual(cellWithRaw({ bold: true, fill: '#dbeafe', fontFamily: 'Roboto' }, '25%'), {
    bold: true, fill: '#dbeafe', fontFamily: 'Roboto', v: 0.25, numberFormat: 'percent',
  });
  assert.deepEqual(cellWithRaw({ bold: true, f: '=1+1' }, ''), { bold: true });
});

test('named ranges validate, resolve and expand safely inside formulas', () => {
  assert.equal(isValidNamedRangeName('QuarterSales'), true);
  assert.equal(isValidNamedRangeName('_tax_2026'), true);
  assert.equal(isValidNamedRangeName('A1'), false);
  assert.equal(isValidNamedRangeName('SUM'), false);
  assert.equal(isValidNamedRangeName('1sales'), false);
  assert.equal(isValidNamedRangeName('sales range'), false);
  assert.equal(isValidNamedRangeName('sales-range'), false);
  assert.equal(normalizeRangeString('b3:a1'), 'A1:B3');
  assert.equal(normalizeRangeString('C4'), 'C4');
  assert.equal(normalizeRangeString('bad'), '');
  const namedRanges = [
    { id: 'n1', name: 'Sales', sheetId: 's1', range: 'B2:B5' },
    { id: 'n2', name: 'Tax', sheetId: 's2', range: 'C1:C3' },
  ];
  assert.equal(namedRangeForSelection(namedRanges, 's1', 'B2', 'B5').id, 'n1');
  assert.equal(namedRangeForSelection(namedRanges, 's1', 'B2', 'B4'), null);
  const sheets = [{ id: 's1', name: 'Summary' }, { id: 's2', name: 'Tax Sheet' }];
  assert.equal(expandNamedRangesInFormula('=SUM(sales)+Tax', namedRanges, 's1', sheets), "=SUM(B2:B5)+'Tax Sheet'!C1:C3");
  assert.equal(expandNamedRangesInFormula('=SUM(Sales)', namedRanges, 's1', sheets), '=SUM(B2:B5)');
  assert.equal(expandNamedRangesInFormula('="Sales"&Sales', namedRanges, 's1', sheets), '="Sales"&B2:B5');
  const expanded = expandNamedRangesInSheets([{ id: 's1', name: 'Summary', cells: { A1: { f: '=SUM(Sales)' }, A2: { v: 'plain' } } }], namedRanges);
  assert.equal(expanded[0].cells.A1.f, '=SUM(B2:B5)');
  assert.equal(expanded[0].cells.A2.v, 'plain');
});

test('data validation rules parse lists and report list, number, text and checkbox issues', () => {
  assert.deepEqual(parseValidationOptions('"A,B", C\nD, C'), ['A,B', 'C', 'D']);
  assert.deepEqual(parseValidationOptions(''), []);
  const sheet = {
    validations: [
      { id: 'v1', range: 'B1:B5', type: 'list', options: 'Low, Medium, High', allowBlank: false },
      { id: 'v2', range: 'C1:C5', type: 'number', operator: 'between', value: '10', value2: '20', message: 'Keep within 10 to 20.' },
      { id: 'v3', range: 'D1:D5', type: 'text', operator: 'contains', value: 'ok' },
      { id: 'v4', range: 'E1:E5', type: 'checkbox' },
    ],
  };
  assert.equal(dataValidationRuleForCell(sheet, 'B3').id, 'v1');
  assert.equal(dataValidationRuleForCell(sheet, 'Z1'), null);
  assert.equal(validationIssue(sheet.validations[0], 'High', 'High'), '');
  assert.match(validationIssue(sheet.validations[0], 'Urgent', 'Urgent'), /Choose a value from the list/);
  assert.match(validationIssue(sheet.validations[0], '', ''), /Choose a value from the list/);
  assert.equal(validationIssue(sheet.validations[1], '15', 15), '');
  assert.equal(validationIssue(sheet.validations[1], '25', 25), 'Keep within 10 to 20.');
  assert.equal(validationIssue(sheet.validations[1], 'abc', 'abc'), 'Keep within 10 to 20.');
  assert.match(validationIssue({ type: 'number', operator: 'greaterThan', value: '10' }, 'abc', 'abc'), /Enter a number/);
  assert.equal(validationIssue(sheet.validations[2], 'All OK', 'All OK'), '');
  assert.match(validationIssue(sheet.validations[2], 'No', 'No'), /required words/);
  assert.equal(validationIssue(sheet.validations[3], true, true), '');
  assert.equal(validationIssue(sheet.validations[3], '', ''), '');
  assert.equal(validationIssueForCell(sheet, 'B2', 'Low', 'Low'), null);
  assert.equal(validationIssueForCell(sheet, 'B2', 'Urgent', 'Urgent').ruleId, 'v1');
});

test('merged cells map spans and the merge menu supports all, horizontal and vertical modes', () => {
  const sheet = { rowCount: 10, colCount: 8, merges: ['A1:B2', 'D1:E2'] };
  assert.deepEqual(normalizeMerges(['A1:B2', 'B2:C3', 'G9:AA99', 'C3']), ['A1:B2']);
  const map = mergeGridMap(sheet);
  assert.deepEqual(map.anchors.A1, { range: 'A1:B2', rowSpan: 2, colSpan: 2, box: { c1: 0, c2: 1, r1: 0, r2: 1 } });
  assert.equal(map.covered.get('B2'), 'A1');
  assert.equal(map.covered.get('A2'), 'A1');
  assert.equal(mergedAnchorFor(sheet, 'B2'), 'A1');
  assert.equal(mergedAnchorFor(sheet, 'C4'), 'C4');
  const error = mergePlan(sheet, 'A1', 'A1');
  assert.match(error.error, /Select two or more cells/);
  const overlap = mergePlan(sheet, 'B2', 'C3');
  assert.match(overlap.error, /cannot overlap partially/);
  const already = mergePlan(sheet, 'A1', 'B2');
  assert.equal(already.already, true);
  const ok = mergePlan(sheet, 'F4', 'G6');
  assert.deepEqual(ok.merges, ['A1:B2', 'D1:E2', 'F4:G6']);
  // Horizontal merge merges across each selected row; vertical merge merges down each selected column.
  const horizontal = mergePlan(sheet, 'A4', 'B5', 'rows');
  assert.deepEqual(horizontal.merges, ['A1:B2', 'D1:E2', 'A4:B4', 'A5:B5']);
  assert.deepEqual(horizontal.mergedRanges, ['A4:B4', 'A5:B5']);
  const vertical = mergePlan(sheet, 'F4', 'H5', 'columns');
  assert.deepEqual(vertical.merges, ['A1:B2', 'D1:E2', 'F4:F5', 'G4:G5', 'H4:H5']);
  assert.match(mergePlan(sheet, 'A4', 'B4', 'columns').error, /Select two or more rows to merge/);
  assert.match(mergePlan(sheet, 'A4', 'A5', 'rows').error, /Select two or more columns to merge/);
  assert.match(mergePlan(sheet, 'A2', 'B3', 'rows').error, /cannot overlap partially/);
  const removed = unmergePlan(sheet, 'B2');
  assert.deepEqual(removed.merges, ['D1:E2']);
  assert.match(unmergePlan(sheet, 'C4').error, /Select a merged cell to unmerge/);
});

test('frozen pane offsets use compact row and column geometry', () => {
  const sheet = { rowCount: 10, colCount: 8, rowHeights: { '2': 40 }, columnWidths: { A: 120, B: 120 } };
  const frozen = frozenOffsets(sheet, 2, 2, 10, 8);
  assert.equal(frozen.frozenRows, 2);
  assert.equal(frozen.frozenCols, 2);
  assert.deepEqual(frozen.rowOffsets, [SHEET_COL_HEADER_HEIGHT, SHEET_COL_HEADER_HEIGHT + SHEET_DEFAULT_ROW_HEIGHT]);
  assert.deepEqual(frozen.colOffsets, [SHEET_ROW_HEADER_WIDTH, SHEET_ROW_HEADER_WIDTH + 120]);
  const defaults = frozenOffsets({ rowCount: 10, colCount: 8 }, 2, 2, 10, 8);
  assert.deepEqual(defaults.rowOffsets, [24, 45]);
  assert.deepEqual(defaults.colOffsets, [46, 146]);
  assert.equal(frozenOffsets(sheet, 500, 500, 10, 8).frozenRows, 10);
  // Legacy pure helpers keep their documented fallback sizes for unmodified data.
  assert.equal(rowHeightOf({}, 0), 36);
  assert.equal(SHEET_COL_HEADER_HEIGHT, 24);
  const summary = summarizeSelection(sheet, 'A1', 'B3', { A1: 10, B1: 20, A2: 'text', B2: 30, A3: '', B3: -5 });
  assert.equal(summary.count, 5);
  assert.equal(summary.numericCount, 4);
  assert.equal(summary.sum, 55);
  assert.equal(summary.average, 13.75);
  assert.equal(summary.min, -5);
  assert.equal(summary.max, 30);
});

test('find, replace and TSV export operate on evaluated sheet data', () => {
  const sheet = {
    rowCount: 6, colCount: 4,
    cells: { A1: { v: 'Anita' }, B1: { v: '=1+1' }, A2: { v: 'anita@example.com' }, B2: { v: 'tab\there' } },
  };
  const values = { B1: 2 };
  const matches = findCellMatches(sheet, values, 'ANITA');
  assert.deepEqual(matches.map(match => match.key), ['A1', 'A2']);
  assert.equal(findCellMatches(sheet, values, '2').some(match => match.key === 'B1'), true);
  assert.equal(replaceInRaw('Anita and anita', 'anita', 'Meera'), 'Meera and Meera');
  assert.equal(replaceInRaw('Anita', 'Anita', 'Meera', true), 'Meera');
  const tsv = tsvRowsFromSheet(sheet, values, 6, 4);
  assert.match(tsv, /^Anita\t2\r\n/);
  assert.match(tsv, /"tab\there"/);
});

test('row and column inserts/deletes shift cells, rules, merges, sizes and formula references', () => {
  assert.equal(transformFormulaReferences('=SUM(A1:A5)+B2', 'row', 1, 'insert'), '=SUM(A1:A6)+B3');
  assert.equal(transformFormulaReferences('=SUM(A1:A5)+B2', 'row', 1, 'delete'), '=SUM(A1:A4)+#REF!');
  assert.equal(transformFormulaReferences('=SUM($B$2:C3)+Q1!D4', 'col', 1, 'insert'), '=SUM($C$2:D3)+Q1!E4');
  assert.equal(transformFormulaReferences('=SUM($B$2:C3)+Q1!D4', 'col', 1, 'delete'), '=SUM($B$2:B3)+Q1!C4');
  assert.equal(transformFormulaReferences('=SUM(B2:B2)', 'col', 1, 'delete'), '=SUM(#REF!)');
  assert.equal(transformRangeString('B2', 'row', 1, 'insert'), 'B3');
  assert.equal(transformRangeString('B2', 'row', 1, 'delete'), '');
  assert.equal(transformFormulaReferences('="A1 stays"&A1', 'row', 0, 'insert'), '="A1 stays"&A2');
  assert.equal(transformRangeString('A2:B4', 'row', 1, 'delete'), 'A2:B3');
  assert.equal(transformRangeString('A2:B4', 'row', 1, 'insert'), 'A3:B5');
  assert.equal(transformRangeString('A2', 'row', 1, 'delete'), '');
  const sheet = {
    rowCount: 8, colCount: 6, frozenRows: 1,
    cells: {
      A1: { v: 'Name', bold: true }, B1: { v: 'Score' },
      A2: { v: 'Rohan' }, B2: { v: 74 },
      A3: { v: 'Anita' }, B3: { f: '=SUM(B2:B2)' },
    },
    rowHeights: { '2': 44, '3': 52 },
    columnWidths: { A: 160, B: 90 },
    merges: ['A4:B5'],
    conditionalFormats: [{ id: 'c1', range: 'B2:B3', operator: 'greaterThan', value: '70' }],
    validations: [{ id: 'v1', range: 'B2:B3', type: 'number', operator: 'greaterThan', value: '0' }],
    charts: [{ id: 'ch1', type: 'bar', range: 'A2:B3' }],
    filter: { col: 0, value: 'Rohan' },
  };
  const inserted = insertSheetRow(sheet, 2);
  assert.equal(inserted.rowCount, 9);
  assert.equal(inserted.cells.A2.v, 'Rohan');
  assert.equal(inserted.cells.A3, undefined);
  assert.equal(inserted.cells.A4.v, 'Anita');
  assert.equal(inserted.cells.B4.f, '=SUM(B2:B2)');
  assert.equal(inserted.rowHeights['2'], 44);
  assert.equal(inserted.rowHeights['4'], 52);
  assert.deepEqual(inserted.merges, ['A5:B6']);
  assert.equal(inserted.conditionalFormats[0].range, 'B2:B4');
  assert.equal(inserted.validations[0].range, 'B2:B4');
  assert.equal(inserted.charts[0].range, 'A2:B4');
  const appended = insertSheetRow(sheet, 8);
  assert.equal(appended.rowCount, 9);
  assert.equal(appended.cells.A3.v, 'Anita');
  const deleted = deleteSheetRow(sheet, 1);
  assert.equal(deleted.cells.A2.v, 'Anita');
  assert.equal(deleted.cells.B2.f, '=SUM(#REF!)');
  assert.equal(deleted.rowHeights['2'], 52);
  assert.deepEqual(deleted.merges, ['A3:B4']);

  const colInserted = insertSheetColumn(sheet, 0);
  assert.equal(colInserted.colCount, 7);
  assert.equal(colInserted.cells.A1, undefined);
  assert.equal(colInserted.cells.B1.v, 'Name');
  assert.equal(colInserted.columnWidths.B, 160);
  assert.equal(colInserted.filter.col, 1);
  assert.deepEqual(colInserted.merges, ['B4:C5']);
  assert.equal(colInserted.charts[0].range, 'B2:C3');
  const colDeleted = deleteSheetColumn(sheet, 0);
  assert.equal(colDeleted.cells.A1.v, 'Score');
  assert.equal(colDeleted.cells.A2.v, 74);
  assert.equal(colDeleted.cells.A3.f, '=SUM(A2:A2)');
  assert.equal(colDeleted.columnWidths.A, 90);
  assert.equal(colDeleted.filter, undefined);
  assert.equal(colDeleted.charts[0].range, 'A2:A3');
  const colAppended = insertSheetColumn(sheet, 6);
  assert.equal(colAppended.colCount, 7);
  assert.equal(colAppended.cells.A1.v, 'Name');
});

test('tool finder flattens nested menus and searches by label and path', () => {
  const menus = [{
    id: 'file', label: 'File', items: [
      { label: 'New', onSelect() {} },
      { type: 'separator' },
      { label: 'Download', items: [{ label: 'CSV (current sheet)', onSelect() {} }, { label: 'TSV (current sheet)', onSelect() {} }] },
      { label: 'Rename', disabled: true, onSelect() {} },
    ],
  }];
  const entries = flattenMenuEntries(menus);
  assert.deepEqual(entries.map(entry => [entry.label, entry.path, entry.disabled]), [
    ['New', 'File', false],
    ['CSV (current sheet)', 'File › Download', false],
    ['TSV (current sheet)', 'File › Download', false],
    ['Rename', 'File', true],
  ]);
  assert.deepEqual(searchMenuEntries(entries, 'download csv').map(entry => entry.label), ['CSV (current sheet)']);
  assert.deepEqual(searchMenuEntries(entries, 'file new').map(entry => entry.label), ['New']);
  assert.deepEqual(searchMenuEntries(entries, 'FILE rename').map(entry => entry.label), ['Rename']);
  assert.deepEqual(searchMenuEntries(entries, ''), []);
  assert.deepEqual(searchMenuEntries(entries, 'missing'), []);
  assert.equal(searchMenuEntries(entries, 'sheet', 1).length, 1);
});

test('name box jumps accept named ranges, cell ranges and sheet-qualified ranges inside the grid bounds', () => {
  const sheet = { rowCount: 20, colCount: 8 };
  const namedRanges = [{ id: 'n1', name: 'Sales', sheetId: 's1', range: 'B2:B5' }];
  assert.deepEqual(resolveNameBoxTarget('sales', sheet, namedRanges), { type: 'named', name: 'Sales', sheetId: 's1', range: 'B2:B5' });
  assert.deepEqual(resolveNameBoxTarget('b3', sheet, namedRanges), { type: 'range', range: 'B3', sheetName: null });
  assert.deepEqual(resolveNameBoxTarget('b5:a1', sheet, namedRanges), { type: 'range', range: 'A1:B5', sheetName: null });
  assert.deepEqual(resolveNameBoxTarget('$C$3', sheet, namedRanges), { type: 'range', range: 'C3', sheetName: null });
  assert.deepEqual(resolveNameBoxTarget("'Q1 Data'!B2", sheet, namedRanges), { type: 'range', range: 'B2', sheetName: 'Q1 Data' });
  assert.equal(resolveNameBoxTarget('Z99', sheet, namedRanges), null);
  assert.equal(resolveNameBoxTarget('not a range', sheet, namedRanges), null);
  assert.equal(resolveNameBoxTarget('', sheet, namedRanges), null);
});

test('fill handle shifts relative references and repeats the source pattern', () => {
  assert.equal(shiftFormulaReferences('=SUM(A1:A3)+B2', 1, 0), '=SUM(A2:A4)+B3');
  assert.equal(shiftFormulaReferences('=A1+$B$2+C$3+$D4', 2, 1), '=B3+$B$2+D$3+$D6');
  assert.equal(shiftFormulaReferences('=LOG10(A1)+"A1"&A1', 1, 0), '=LOG10(A2)+"A1"&A2');
  assert.equal(shiftFormulaReferences("=Sheet1!A1+'Q1 Data'!B2", 1, 0), "=Sheet1!A2+'Q1 Data'!B3");
  assert.equal(shiftFormulaReferences('=A1', -1, 0), '=#REF!');
  assert.equal(shiftFormulaReferences('no formula A1', 1, 0), 'no formula A1');
  assert.equal(shiftFormulaReferences('=A1', 0, 0), '=A1');

  const numeric = applyFill({ rowCount: 10, colCount: 4, cells: { A1: { v: 10, bold: true }, A2: { v: 20 } } }, 'A1', 'A2', 'A5');
  assert.equal(numeric.cells.A3.v, 30);
  assert.equal(numeric.cells.A4.v, 40);
  assert.equal(numeric.cells.A5.v, 50);
  assert.equal(numeric.cells.A3.bold, true);
  const upward = applyFill({ rowCount: 10, colCount: 4, cells: { A2: { v: 10 }, A3: { v: 20 } } }, 'A2', 'A3', 'A1');
  assert.equal(upward.cells.A1.v, 0);
  const acrossSeries = applyFill({ rowCount: 10, colCount: 4, cells: { A1: { v: 2 }, B1: { v: 4 } } }, 'A1', 'B1', 'D1');
  assert.equal(acrossSeries.cells.C1.v, 6);
  assert.equal(acrossSeries.cells.D1.v, 8);
  const copied = applyFill({ rowCount: 10, colCount: 4, cells: { A1: { v: 5 } } }, 'A1', 'A1', 'A3');
  assert.equal(copied.cells.A2.v, 5);
  assert.equal(copied.cells.A3.v, 5);
  const sheet = { rowCount: 8, colCount: 4, cells: { A1: { v: 10, bold: true }, A2: { f: '=A1*2' } } };
  const down = applyFill(sheet, 'A1', 'A2', 'A5');
  assert.equal(down.filled, 3);
  assert.deepEqual(down.cells.A3, { v: 10, bold: true });
  assert.deepEqual(down.cells.A4, { f: '=A3*2' });
  assert.deepEqual(down.cells.A5, { v: 10, bold: true });
  assert.deepEqual(sheet.cells.A3, undefined);
  const across = applyFill({ rowCount: 4, colCount: 4, cells: { B2: { v: 'x', italic: true } } }, 'B2', 'B2', 'D2');
  assert.deepEqual(across.cells.C2, { v: 'x', italic: true });
  assert.deepEqual(across.cells.D2, { v: 'x', italic: true });
  assert.match(applyFill(sheet, 'A1', 'A2', 'A2').error, /Drag the fill handle over more cells/);
  assert.match(applyFill(sheet, 'A1', 'A1', 'A99').error, /outside this sheet/);
});

test('filter menu lists distinct displayed values below the header row', () => {
  const sheet = {
    rowCount: 6, colCount: 3, frozenRows: 1,
    cells: { A1: { v: 'Name' }, A2: { v: 'Anita' }, A3: { v: 0.5, numberFormat: 'percent', decimals: 0 }, A4: { v: 'Anita' }, A5: { v: 10 } },
  };
  assert.deepEqual(filterValuesForColumn(sheet, {}, 0, 1, 'en'), ['Anita', '50%', '10']);
  assert.deepEqual(filterValuesForColumn(sheet, { A2: 'Meera', A4: 'Meera' }, 0, 1, 'en'), ['Meera', '50%', '10']);
  assert.deepEqual(filterValuesForColumn({ ...sheet, frozenRows: 2 }, {}, 0, 2, 'en'), ['50%', 'Anita', '10']);
  assert.deepEqual(filterValuesForColumn(sheet, {}, 1, 1, 'en'), []);
});

test('formula engine matches Sheets outcomes for lazy errors, aggregates, rounding and TEXT', async () => {
  const engine = await import(new URL('../../backend/upstream/backend/src/workspace-apps/workspace-sheet-formula.ts', import.meta.url).href);
  const cells = {
    A1: { v: 10 }, A2: { v: 20 }, A3: { v: 30 }, A4: { v: 'abc' },
    B1: { f: '=IFERROR(1/0,"err")' },
    B2: { f: '=IF(1=1,"ok",1/0)' },
    B3: { f: '=IF(FALSE,1/0,"safe")' },
    B4: { f: '=ISERROR(1/0)' },
    B5: { f: '=ISNUMBER(1/0)' },
    B6: { f: '=1/0' },
    B7: { f: '=SUM(B6)' },
    B8: { f: '=COUNTA(B6)' },
    B9: { f: '=COUNT(B6)' },
    B10: { f: '=AVERAGE(B6:B6)' },
    B11: { f: '=IFERROR(SUM(B6),"caught")' },
    B12: { f: '=TEXT(5,"0.00")' },
    B13: { f: '=TEXT(1234.5,"#,##0.00")' },
    B14: { f: '=TEXT(0.256,"0.0%")' },
    B15: { f: '=TEXT(5,"000")' },
    B16: { f: '=TEXT(DATE(2026,12,23),"yyyy-mm-dd")' },
    B17: { f: '=ROUND(-2.5,0)' },
    B18: { f: '=ROUND(1.005,2)' },
    B19: { f: '=ROUND(2.675,2)' },
    B20: { f: '=ROUNDUP(-2.1,0)' },
    B21: { f: '=ROUNDDOWN(-2.9,0)' },
    B22: { f: '=COUNTIF(A4,"abc")' },
    B23: { f: '=SUM(TRUE,1)' },
    B24: { f: '=SUM(A2:A4)' },
    B25: { f: '=COUNTA(A2:A4)' },
    B26: { f: '=NA()' },
    B27: { f: '=ISERROR(B26)' },
    B28: { f: '=IFNA(1/0,"x")' },
    B29: { f: '=TEXT(0.5,"0%")' },
    B30: { f: '=IFERROR(IFERROR(NA(),1/0),"nested")' },
    B31: { f: '=CONCAT("a",1,TRUE)' },
    B32: { f: '=ROUNDUP(12.341,2)' },
    B33: { f: '=ROUNDDOWN(12.349,2)' },
    B34: { f: '=MIN(B6:B6)' },
    B35: { f: '=SUMIF(A1:A3,">=20",A1:A3)' },
  };
  const values = engine.evaluateWorkbook([{ id: 's1', name: 'Sheet1', rowCount: 60, colCount: 12, cells }]).s1;
  assert.equal(values.A1, 10);
  assert.equal(values.B1, 'err');
  assert.equal(values.B2, 'ok');
  assert.equal(values.B3, 'safe');
  assert.equal(values.B4, true);
  assert.equal(values.B5, false);
  assert.equal(values.B6, '#DIV/0!');
  assert.equal(values.B7, '#DIV/0!');
  assert.equal(values.B8, 1);
  assert.equal(values.B9, 0);
  assert.equal(values.B10, '#DIV/0!');
  assert.equal(values.B11, 'caught');
  assert.equal(values.B12, '5.00');
  assert.equal(values.B13, '1,234.50');
  assert.equal(values.B14, '25.6%');
  assert.equal(values.B15, '005');
  assert.equal(values.B16, '2026-12-23');
  assert.equal(values.B17, -3);
  assert.equal(values.B18, 1.01);
  assert.equal(values.B19, 2.68);
  assert.equal(values.B20, -3);
  assert.equal(values.B21, -2);
  assert.equal(values.B22, 1);
  assert.equal(values.B23, 2);
  assert.equal(values.B24, 50);
  assert.equal(values.B25, 3);
  assert.equal(values.B26, '#N/A');
  assert.equal(values.B27, true);
  assert.equal(values.B28, '#DIV/0!');
  assert.equal(values.B29, '50%');
  assert.equal(values.B30, 'nested');
  assert.equal(values.B31, 'a1TRUE');
  assert.equal(values.B32, 12.35);
  assert.equal(values.B33, 12.34);
  assert.equal(values.B34, '#DIV/0!');
  assert.equal(values.B35, 50);
});

test('Sheets editor exposes the flattened editor chrome, menus, toolbar order, grid tools and panels', () => {
  const sheets = read('src/pages/dashboard/WorkspaceSheets.jsx');
  const css = read('src/styles/sheets-google-material3.css');
  const format = read('src/lib/sheetFormat.js');
  for (const token of [
    // Menubar, nested submenus and tool finder.
    'SheetMenuBar', 'role="menubar"', 'sheet-menubar', 'sheet-submenu-panel', 'SheetToolFinder', 'flattenMenuEntries', 'searchMenuEntries', 'sheet-tool-finder-trigger',
    'Tool finder (formerly Search the menus)',
    // Top bar.
    'SheetSaveIcon', 'sheet-title-button', 'sheet-save-state', 'openHistoryPanel',
    // Toolbar exact controls.
    'sheet-google-toolbar', 'Paint format', 'Zoom', 'Format as currency', 'Format as per cent', 'Decrease decimal places', 'Increase decimal places',
    'More formats', 'sheet-more-formats-trigger', 'Strikethrough', 'Text colour', 'Fill colour', 'sheet-split-tool', 'Merge type', 'Merge vertically',
    'Merge horizontally', 'Unmerge', 'Horizontal align', 'Vertical align', 'Text wrapping', 'Insert comment', 'Insert chart', 'Create a filter',
    'sheet-functions-trigger', 'More functions', 'sheet-toolbar-collapse', 'Collapse the menus', 'Expand the menus',
    // Formula bar and in-cell/header chrome.
    'resolveNameBoxTarget', 'Name box', 'Show named ranges', 'sheet-cell-dropdown', 'sheet-filter-funnel', 'sheet-filter-menu', 'Filter by values',
    'sheet-formula-hints', 'sheet-error-help', 'sheet-filter-bar',
    // Grid tools.
    'sheet-fill-handle', 'beginCellPointer', 'extendPointerSelection', 'selectAllCells', 'beginFill', 'applyFill', 'sheet-select-all', 'sheet-quick-summary',
    'sheet-chart-objects', 'data-fill-preview', 'data-validation', 'rowSpan', 'colSpan', 'frozenOffsets',
    // Tabs and sheet menus.
    'sheet-tabs-bar', 'sheet-tab-add', 'All Sheets', 'sheet-all-sheets', 'sheet-tab-caret', 'sheet-tab-rename', 'openTabContextMenu', 'startSheetRename',
    'sheetMenuItems', 'Hide sheet', 'Unhide sheet', 'sheet-tab-scroll',
    // Context menus.
    'View more cell actions', 'rowMenuItems', 'colMenuItems', 'openHeaderMenu', 'Paste values only', 'Define named range',
    // Side panels and overlays.
    'sheet-chart-panel', 'sheet-functions-panel', 'sheet-named-panel', 'sheet-conditional-panel', 'sheet-validation-panel', 'sheet-shortcuts-backdrop',
    'sheet-shortcuts-dialog', 'sheet-panel-add', 'Add a range', 'Add another rule', 'Apply to range', 'Function list', 'Edit chart', 'Conditional format rules',
    'sheet-rename-dialog', 'Remove conditional formatting rule', 'Remove data validation rule',
    // Shared workspace contract tokens still used by the app (kept for workspace-apps.test.mjs).
    'sheet-functions-dialog', 'onGridKeyDown', 'copySelection', 'pasteSelection', 'formatSelection', 'sortActiveColumn', 'setFilterFromSelected',
    'duplicateSheet', 'summarizeSelection', 'insertSheetRow', 'deleteSheetColumn', 'mergePlan', 'unmergePlan', 'validationIssueForCell', 'applyCheckboxValidation',
    "client.appCreate('sheets'", 'window.print', 'sheet-tool-select', 'sheet-color-trigger', '<DeviceImport app="sheets"', 'filesClient.content(file.id)',
  ]) {
    assert.ok(sheets.includes(token), `WorkspaceSheets exposes ${token}`);
  }
  for (const token of [
    'sheet-tool-finder-trigger', 'sheet-submenu-panel', 'sheet-fill-handle', 'sheet-select-all', 'sheet-tabs-bar', 'sheet-tab-item', 'sheet-tab-caret',
    'sheet-quick-summary', 'sheet-chart-object', 'sheet-shortcuts-backdrop', 'sheet-context-submenu', 'sheet-cell-dropdown', 'sheet-filter-funnel',
    'sheet-filter-menu', 'sheet-save-state', 'sheet-title-button', 'sheet-cloud-glyph', 'sheet-tool-divider', 'sheet-panel-add', 'sheet-cell-name',
    '@media print',
  ]) {
    assert.ok(css.includes(token), `sheets stylesheet defines ${token}`);
  }
  // Non-reference chrome is gone.
  for (const removed of ['sheet-status-bar', 'sheet-tab-edit', 'sheet-validation-bar', 'EditorPanelToggle', 'EditorToolPanel', 'EditorToolAction', 'EditorPanelClose', 'Commenting on', 'sheet-selected-hint']) {
    if (removed === 'EditorToolPanel') { assert.equal(sheets.includes('<EditorToolPanel'), false, 'WorkspaceSheets no longer renders EditorToolPanel'); continue; }
    assert.equal(sheets.includes(removed), false, `WorkspaceSheets no longer contains ${removed}`);
  }
  for (const removed of ['sheet-status-bar', 'sheet-tab-edit', 'sheet-validation-bar']) {
    assert.equal(css.includes(removed), false, `stylesheet no longer styles ${removed}`);
  }
  assert.doesNotMatch(css, /Google (Sheets|LLC)|sheets\.google\.com/i);
  assert.doesNotMatch(sheets, /Google (Sheets|LLC)|sheets\.google\.com/i);
  assert.match(css, /--sheets-primary: #1a73e8/);
  assert.match(css, /--sheets-primary-strong: #0b57d0/);
  assert.match(css, /--sheets-surface-container: #f0f4f9/);
  assert.match(css, /--sheets-primary-container: #d3e3fd/);
  assert.match(css, /\.sheet-google-toolbar\.editor-tools\s*\{[^}]*background: var\(--sheets-surface-container\)/);
  assert.match(css, /\.sheet-google-toolbar\.editor-tools\s*\{[^}]*border-radius: 28px/);
  assert.match(css, /\.sheet-google-toolbar\.editor-tools\s*\{[^}]*height: 41px/);
  assert.match(css, /\.sheet-tabs-shim\s*\{/);
  assert.match(css, /--sheets-tab-active: #dde3ea/);
  assert.doesNotMatch(css, /\.v-sheet-page \.sheet-google-toolbar\.editor-tools\s*\{[^}]*border-radius: 22px/);
  // Live reference measurements: full-bleed viewport, 322px 32px-row menus, 37px tab bar,
  // circular fill handle, 24px header strip and 21px row pitch.
  assert.match(css, /#main:has\(> \.workspace-surface > \.v-sheet-page\)\s*\{[^}]*scrollbar-gutter: auto/);
  assert.match(css, /\.v-sheet-page \.sheet-menu-panel\s*\{[^}]*width: 322px/);
  assert.match(css, /\.v-sheet-page \.sheet-menu-item,[\s\S]*?min-height: 32px;[\s\S]*?padding: 6px 15px 6px 12px;/);
  assert.match(css, /\.sheet-fill-handle\s*\{[^}]*border-radius: 50%/);
  assert.match(css, /\.sheet-tabs-bar\s*\{[^}]*height: 37px/);
  assert.match(css, /--sheet-heading-height: 24px/);
  assert.match(css, /height: var\(--sheet-row-h, 21px\) !important/);
  assert.ok(sheets.includes('className="sheet-tabs-shim"'), 'WorkspaceSheets renders the 16px scrollbar shim above tabs');
  assert.ok(sheets.includes("'--sheet-row-h': `${rowHeight}px`"), 'WorkspaceSheets exposes computed row height to the grid cell CSS');
  assert.ok(sheets.includes("'--cell-font-size': cell?.fontSize ? `${cell.fontSize}pt` : '10pt'"), 'WorkspaceSheets uses the 10pt Arial reference default cell font');
  for (const token of ['export function expandNamedRangesInFormula', 'export function mergeGridMap', 'export function validationIssue', 'export function summarizeSelection', 'export function insertSheetColumn', 'export function deleteSheetRow', 'export function flattenMenuEntries', 'export function resolveNameBoxTarget', 'export function applyFill', 'export function shiftFormulaReferences', 'export function filterValuesForColumn']) {
    assert.ok(format.includes(token), `sheetFormat implements ${token}`);
  }

  // Menu bar labels and order: Gemini, Extensions and Tools are cloud-only or empty, so they are omitted rather than faked.
  const menuOrder = [...sheets.matchAll(/\n      id: '(file|edit|view|insert|format|data|tools|help|gemini|extensions)', label: '([^']+)'/g)].map(match => match[2]);
  assert.deepEqual(menuOrder, ['File', 'Edit', 'View', 'Insert', 'Format', 'Data', 'Help']);
  assert.doesNotMatch(sheets, /id: 'gemini'|id: 'extensions'|id: 'tools'/);
  const menuSource = sheets.slice(sheets.indexOf('  const menus = ['), sheets.indexOf('  const menuEntries = flattenMenuEntries'));
  for (const removedMenuLabel of ["label: 'Back to list'", "label: 'New spreadsheet'", "label: 'Rename…'", "label: 'See version history'", "label: 'Import CSV'", "label: 'Export CSV'", "label: 'Download TSV'", "label: 'Print / PDF'", "label: 'Freeze first row'", "label: 'Add worksheet'", "label: 'Checkbox'", "label: 'Reset column and row sizes'", "label: 'Tools'"]) {
    assert.equal(menuSource.includes(removedMenuLabel), false, `menu source dropped ${removedMenuLabel}`);
  }
  for (const googleMenuLabel of ["label: 'New'", "label: 'Open'", "label: 'Import'", "label: 'Make a copy'", "label: 'Download'", "label: 'CSV (current sheet)'", "label: 'TSV (current sheet)'", "label: 'Rename'", "label: 'Version history'", "label: 'Print'", "label: 'Paste values only'", "label: 'Find and replace'", "label: 'Freeze'", "label: 'No rows'", "label: '1 row'", "label: 'Up to row {row}'", "label: 'No columns'", "label: '1 column'", "label: 'Up to column {column}'", "label: 'Hidden sheets'", "label: 'Rows'", "label: 'Columns'", "label: 'Sheet'", "label: 'Chart'", "label: 'Function'", "label: 'Tick box'", "label: 'Drop-down'", "label: 'Comment'", "label: 'Number'", "label: 'Font size'", "label: 'Font'", "label: 'Merge cells'", "label: 'Unmerge'", "label: 'Horizontal align'", "label: 'Vertical align'", "label: 'Text wrapping'", "label: 'Conditional formatting'", "label: 'Clear formatting'", "label: 'Sort sheet'", "label: 'Create a filter'", "label: 'Clear filter'", "label: 'Named ranges'", "label: 'Data validation'", "label: 'Function list'", "label: 'Keyboard shortcuts'", "shortcut: 'Mod+H'", "shortcut: 'Mod+/'"]) {
    assert.ok(menuSource.includes(googleMenuLabel), `menu source contains ${googleMenuLabel}`);
  }
  // Misplaced items from the old menus are gone from their wrong homes.
  const viewMenu = menuSource.slice(menuSource.indexOf("id: 'view'"), menuSource.indexOf("id: 'insert'"));
  assert.equal(viewMenu.includes("label: 'Charts'"), false);
  assert.equal(viewMenu.includes("label: 'Named ranges'"), false);
  const insertMenu = menuSource.slice(menuSource.indexOf("id: 'insert'"), menuSource.indexOf("id: 'format'"));
  assert.equal(insertMenu.includes("label: 'Named ranges'"), false);
  assert.equal(insertMenu.includes("label: 'Data validation'"), false);
  assert.equal(insertMenu.includes("label: 'Charts'"), false);
  assert.equal(insertMenu.includes("label: 'Add worksheet'"), false);
  const formatMenu = menuSource.slice(menuSource.indexOf("id: 'format'"), menuSource.indexOf("id: 'data'"));
  assert.ok(formatMenu.indexOf("label: 'Decrease decimal places'") < formatMenu.indexOf("label: 'Increase decimal places'"));

  // Toolbar order matches the reference toolbar and drops non-reference controls.
  const toolbar = sheets.slice(sheets.indexOf('<EditorToolbar'), sheets.indexOf('</EditorToolbar>'));
  const toolbarOrder = [
    "t('Menus')", 'onUndo=', "t('Print')", "t('Paint format')", "t('Zoom')", "t('Format as currency')", "t('Format as per cent')",
    "t('Decrease decimal places')", "t('Increase decimal places')", "t('More formats')", 'sheet-font-select', 'sheet-font-size-stepper',
    "t('Bold')", "t('Italic')", "t('Strikethrough')", "t('Text colour')", "t('Fill colour')", "t('Merge type')", "t('Merge cells')",
    "t('Horizontal align')", "t('Vertical align')", "t('Text wrapping')", "t('Insert comment')", "t('Insert chart')", "t('Create a filter')",
    "t('Functions')", 'sheet-toolbar-collapse',
  ];
  let previousIndex = -1;
  for (const token of toolbarOrder) {
    const index = toolbar.indexOf(token);
    assert.ok(index > previousIndex, `toolbar places ${token} after the previous control`);
    previousIndex = index;
  }
  for (const removedControl of ['Underline', 'Find and replace', "label={t('Charts')}", 'editor-panel-trigger', 'sheet-selected-hint', "aria-label={t('Data')}", 'sheet-tool-label']) {
    assert.equal(toolbar.includes(removedControl), false, `toolbar removed ${removedControl}`);
  }
});

test('Sheets top bar uses the shared header within its supported props: title, cloud state, history then comments then share', () => {
  const sheets = read('src/pages/dashboard/WorkspaceSheets.jsx');
  const header = sheets.slice(sheets.indexOf('<EditorHeader'), sheets.indexOf('</EditorHeader>'));
  assert.equal(header.includes('sheet-app-logo'), false, 'shared shell owns the product brand');
  assert.ok(header.includes('statusAction={<span className="sheet-save-state"'));
  assert.ok(header.includes('sheet-title-button'));
  assert.ok(header.includes('SheetSaveIcon'));
  assert.equal(header.includes('onHistory='), false, 'history action is rendered in the children slot to match the reference order');
  assert.equal(header.includes('onComments='), false, 'comments action is rendered in the children slot to match the reference order');
  const historyIndex = header.indexOf("title={t('Version history')}");
  const commentsIndex = header.indexOf("title={t('Comments')}");
  assert.ok(historyIndex > 0 && commentsIndex > historyIndex, 'History precedes Comments before the Share pill');
  assert.equal(header.includes("Share2"), false);
  // Cloud state labels reuse the existing EditorHeader status vocabulary and replace the permanent Saved text.
  assert.equal(sheets.includes("statusAction ||"), false);
  assert.equal(sheets.includes('<span className="sheet-title-input"'), false);
  assert.ok(sheets.includes("saveStatusLabel = saveState === 'error' ? 'Saving failed'"));
});

test('Sheets bottom bar orders + Add sheet, All Sheets and pill tabs and hides sheet actions in the tab menu', () => {
  const sheets = read('src/pages/dashboard/WorkspaceSheets.jsx');
  const tabsBar = sheets.slice(sheets.indexOf('<div className="sheet-tabs-bar">'), sheets.indexOf('{panel === \'chart\''));
  const addIndex = tabsBar.indexOf('sheet-tab-add');
  const allIndex = tabsBar.indexOf('sheet-all-sheets');
  const listIndex = tabsBar.indexOf('className="sheet-tablist"');
  assert.ok(addIndex > 0 && allIndex > addIndex && listIndex > allIndex, 'Add sheet comes first, then All Sheets, then tabs');
  assert.ok(tabsBar.indexOf("aria-label={t('Add sheet')}") > 0);
  assert.ok(tabsBar.indexOf("aria-label={t('All Sheets')}") > 0);
  assert.equal(tabsBar.includes('sheet-tab-edit'), false);
  assert.equal(tabsBar.includes('sheet-status-bar'), false);
  assert.ok(sheets.includes('sheet-quick-summary'));
  for (const label of ["'Rename'", "'Duplicate'", "'Delete'", "'Move left'", "'Move right'", "'Hide sheet'", "'Unhide sheet'"]) {
    assert.ok(sheets.includes(label), `tab menu exposes ${label}`);
  }
  assert.ok(sheets.includes('onContextMenu={event => openTabContextMenu(event, sheet)}'));
  assert.ok(sheets.includes('onContextMenu={event => openHeaderMenu(event, \'row\', r)}'));
  assert.ok(sheets.includes('onContextMenu={event => openHeaderMenu(event, \'col\', c)}'));
});

test('Sheets find bar, panels and shortcuts overlay keep honest functionality and Google labels', () => {
  const sheets = read('src/pages/dashboard/WorkspaceSheets.jsx');
  for (const token of [
    'compileFindMatcher', 'findWorkbookMatches', 'replaceWorkbookMatches', "t('Match case')", "t('Match entire cell')", "t('Regular expression')",
    "t('Current sheet')", "t('All sheets')", 'sheet-find-options', 'sheet-find-error', 'aria-invalid={findError',
    'renameSheetReferences', 'sheetNameDraft', "t('A worksheet with this name already exists.')", "t('Worksheet renamed.')",
    'updateNamedRange', 'renameNamedRangeInSheets', 'startNamedRangeEdit', 'saveNamedRangeEdit', 'sheet-named-edit', "t('Use selection')", "t('Edit named range')",
    'normalizeChartInput', 'startChartEdit', 'saveChartEdit', "t('Edit chart')", "t('Chart updated.')", "'Chart not found.'",
    'replaceWorkbookMatches(contentRef.current.sheets', 'applyWorkbookChange', 'sheet-chart-edit-form', 'sheet-rule-form', 'sheet-validation-form',
  ]) {
    assert.ok(sheets.includes(token), `WorkspaceSheets wires ${token}`);
  }
  // Functions, conditional formatting, data validation and chart editing are side panels, not modal dialogs.
  for (const removedDialog of ['<Dialog open={functionsOpen}', '<Dialog open={conditionalOpen}', '<Dialog open={validationOpen}', '<Dialog open={Boolean(chartEdit)}', '<Dialog open={shortcutsOpen}']) {
    assert.equal(sheets.includes(removedDialog), false, `modal dialog removed: ${removedDialog}`);
  }
  for (const shortcut of ["['Paste values only', 'Mod+Shift+V']", "['Find and replace', 'Mod+H']", "['Tool finder (formerly Search the menus)', 'Alt+/']", "['Print', 'Mod+P']", "['Insert/edit comment', 'Mod+Alt+M']", "['Insert/edit note', 'Shift+F2']", "['Move to next sheet', 'Alt+ArrowDown']", "['Display list of sheets', 'Alt+Shift+K']", "['Format as currency', 'Mod+Shift+4']", "['File menu', 'Alt+F']", 'sheet-shortcuts-scroll', 'sheet-shortcuts-search', "t('Search shortcuts')"]) {
    assert.ok(sheets.includes(shortcut), `shortcuts overlay exposes ${shortcut}`);
  }
  const contract = read('../backend/upstream/backend/src/workspace-apps/workspace-apps.contract.ts');
  assert.match(contract, /Unsupported chart type/);
  assert.match(contract, /Named range names must be unique/);
  assert.doesNotMatch(sheets, /Google (Sheets|LLC)|sheets\.google\.com/i);
});

test('new Sheets reference copy keys are present in source and routed through t()', () => {
  const sheets = read('src/pages/dashboard/WorkspaceSheets.jsx');
  const format = read('src/lib/sheetFormat.js');
  const en = workspaceAppsCopy('en');
  const source = `${sheets}\n${format}`;
  const NEW_COPY_KEYS = [
    // Top bar, menus and tool finder.
    'Menus', 'Search the menus', 'Menu results', 'Tool finder (formerly Search the menus)', 'New', 'Open', 'Download', 'CSV (current sheet)', 'TSV (current sheet)',
    'Freeze', 'No rows', '1 row', 'Up to row {row}', 'No columns', '1 column', 'Up to column {column}', 'Hidden sheets', 'Unhide {sheet}', 'Rows', 'Columns', 'Sheet',
    'Chart', 'Function', 'Tick box', 'Drop-down', 'Number', 'Font size', 'Font', 'Merge vertically', 'Merge horizontally', 'Unmerge', 'Conditional formatting',
    'Sort sheet', 'Sort sheet by column {column}, A to Z', 'Sort sheet by column {column}, Z to A', 'Create a filter', 'Function list',
    // Toolbar.
    'Paint format', 'Zoom', 'Format as currency', 'Format as per cent', 'More formats', 'Text colour', 'Fill colour', 'Merge type', 'Horizontal align',
    'Vertical align', 'Text wrapping', 'Insert comment', 'Insert chart', 'More functions', 'Collapse the menus', 'Expand the menus',
    // Grid, formula bar, filters, tabs and sheet menu.
    'Name box', 'Show named ranges', 'Enter a valid cell range or named range.', 'Filter', 'Filter column {column}', 'Filter by values', 'No values to filter.',
    'A workbook needs at least one sheet.', 'A workbook needs at least one visible sheet.', 'Sheet hidden.', 'Sheet unhidden.', 'Add sheet', 'All Sheets', 'Hidden',
    'Sheet options', 'Hide sheet', 'Unhide sheet', 'Move left', 'Move right', 'Rename sheet', 'Scroll sheet tabs left', 'Scroll sheet tabs right',
    // Context menus.
    'Cell actions', 'Row actions', 'Column actions', 'Clear row', 'Clear column', 'View more cell actions', 'Define named range',
    // Panels, overlays and dialogs.
    'Edit chart: {title}', 'Apply', 'Add a range', 'Done', 'Conditional format rules', 'Apply to range', 'Format rules', 'Add another rule', 'Add rule',
    'Search shortcuts', 'No shortcuts found.', 'Rename', 'OK',
    // Shortcut overlay groups and labels.
    'Common actions', 'Format cells', 'Navigate spreadsheet', 'Add or change rows and columns', 'Use formulas', 'Edit notes and comments', 'Open a menu', 'Grid',
    'Show common keyboard shortcuts', 'Insert new sheet', 'Rename sheet', 'Center align', 'Left align', 'Right align', 'Format as percentage', 'Clear formatting',
    'Move to beginning of sheet', 'Move to next sheet', 'Move to previous sheet', 'Display list of sheets', 'Scroll to active cell', 'Insert rows above', 'Insert rows below',
    'Insert columns to the left', 'Insert columns to the right', 'Delete rows', 'Delete columns', 'Show all formulas', 'Show/hide formula help',
    'Absolute/relative references', 'Toggle formula range selection', 'Insert/edit note', 'Insert/edit comment', 'Insert link', 'File menu', 'Edit menu', 'View menu',
    'Insert menu', 'Format menu', 'Data menu', 'Help menu', 'Paste values only',
  ];
  for (const key of NEW_COPY_KEYS) {
    assert.equal(en(key), key, `${key} resolves in English`);
    assert.ok(source.includes(key), `${key} is present in Sheets source`);
  }
  for (const key of [
    'Menus', 'Print', 'Paint format', 'Zoom', 'Format as currency', 'Format as per cent', 'More formats', 'Text colour', 'Fill colour', 'Horizontal align',
    'Vertical align', 'Text wrapping', 'Insert comment', 'Insert chart', 'Create a filter', 'Name box', 'Show named ranges', 'Add sheet', 'All Sheets',
  ]) {
    assert.ok(sheets.includes(`t('${key}')`), `${key} is translated through t()`);
  }
  assert.match(sheets, /t\(findError\)/);
  assert.match(sheets, /t\(result\.error\)/);
  assert.match(sheets, /t\(chartEdit\.error\)/);
  for (const raw of ['Match case', 'Match entire cell', 'Regular expression', 'Edit named range', 'Edit chart']) {
    assert.doesNotMatch(sheets, new RegExp(`aria-label="${raw}"`), `${raw} is not a raw aria-label`);
  }
});

test('formula engine covers lookup, text, regex, date, statistics and spill functions', async () => {
  const engine = await import(new URL('../../backend/upstream/backend/src/workspace-apps/workspace-sheet-formula.ts', import.meta.url).href);
  const cells = {
    A1: { f: '=XLOOKUP("b",{"a","b","c"},{1,2,3},"none")' },
    A2: { f: '=XLOOKUP(25,{10,20,30},{"a","b","c"},"none",-1)' },
    A3: { f: '=XLOOKUP(25,{10,20,30},{"a","b","c"},"none",1)' },
    A4: { f: '=XMATCH("b",{"a","b","c"})' },
    A5: { f: '=LOOKUP(25,{10,20,30},{"a","b","c"})' },
    A6: { f: '=INDEX(SPLIT("a,b,c",","),1,2)' },
    A7: { f: '=TEXTJOIN("|",TRUE,"a","", "b")' },
    A8: { f: '=FIND("na","banana",4)' },
    A9: { f: '=FIND("NA","banana")' },
    A10: { f: '=SEARCH("b?n","banana")' },
    A11: { f: '=SEARCH("~*","a*b")' },
    A12: { f: '=SUBSTITUTE("banana","a","o",2)' },
    A13: { f: '=REPLACE("abcdef",2,3,"X")' },
    A14: { f: '=REGEXMATCH("abc123","\\d+")' },
    A15: { f: '=REGEXREPLACE("a1b2","\\d","X")' },
    A16: { f: '=CHAR(65)' },
    A17: { f: '=CODE("A")' },
    A18: { f: '=UNICODE("A")' },
    A19: { f: '=FIXED(1234.567,2,FALSE)' },
    A20: { f: '=DOLLAR(1234.5)' },
    A21: { f: '=VALUE("$1,234.50")' },
    A22: { f: '=VALUE("25%")' },
    B1: { f: '=EDATE(DATE(2026,1,31),1)' },
    B2: { f: '=EOMONTH(DATE(2026,1,15),1)' },
    B3: { f: '=NETWORKDAYS(DATE(2026,12,21),DATE(2026,12,27))' },
    B4: { f: '=NETWORKDAYS(DATE(2026,12,21),DATE(2026,12,27),DATE(2026,12,25))' },
    B5: { f: '=NETWORKDAYS(DATE(2026,12,27),DATE(2026,12,21))' },
    B6: { f: '=WORKDAY(DATE(2026,12,24),2)' },
    B7: { f: '=WORKDAY(DATE(2026,12,24),2,DATE(2026,12,25))' },
    B8: { f: '=TIME(12,30,0)' },
    B9: { f: '=HOUR(TIME(12,30,0))' },
    B10: { f: '=MINUTE(TIME(12,30,0))' },
    B11: { f: '=SECOND(TIME(12,30,45))' },
    B12: { f: '=TIMEVALUE("2:30 PM")' },
    B13: { f: '=WEEKDAY(DATE(2026,12,23),1)' },
    B14: { f: '=WEEKDAY(DATE(2026,12,23),2)' },
    B15: { f: '=WEEKNUM(DATE(2026,1,1))' },
    B16: { f: '=ISOWEEKNUM(DATE(2026,12,23))' },
    B17: { f: '=DAYS360(DATE(2026,1,1),DATE(2026,12,31))' },
    B18: { f: '=DAYS360(DATE(2026,1,1),DATE(2026,12,31),TRUE)' },
    B19: { f: '=DATEDIF(DATE(2020,1,15),DATE(2026,3,20),"Y")' },
    B20: { f: '=DATEDIF(DATE(2020,1,15),DATE(2026,3,20),"M")' },
    B21: { f: '=DATEDIF(DATE(2020,1,15),DATE(2026,3,20),"YM")' },
    B22: { f: '=DATEDIF(DATE(2020,1,15),DATE(2026,3,20),"MD")' },
    B23: { f: '=YEARFRAC(DATE(2026,1,1),DATE(2026,7,1),0)' },
    B24: { f: '=DATE(2026,13,1)' },
    B25: { f: '=TEXT(TIME(13,5,0),"hh:mm")' },
    B26: { f: '=SPLIT("a-b-c","-",FALSE,TRUE)' },
    C1: { f: '=LARGE({10,20,30},2)' },
    C2: { f: '=SMALL({10,20,30},2)' },
    C3: { f: '=RANK(20,{10,20,30})' },
    C4: { f: '=RANK(10,{10,20,30},1)' },
    C5: { f: '=PERCENTILE({1,2,3,4},0.5)' },
    C6: { f: '=QUARTILE({1,2,3,4},1)' },
    C7: { f: '=MODE(1,2,2,3)' },
    C8: { f: '=MODE(1,2,3)' },
    C9: { f: '=GEOMEAN(4,9)' },
    C10: { f: '=HARMEAN(1,2,2)' },
    C11: { f: '=MROUND(10,3)' },
    C12: { f: '=QUOTIENT(7,2)' },
    C13: { f: '=GCD(12,18)' },
    C14: { f: '=LCM(4,6)' },
    C15: { f: '=FACT(5)' },
    C16: { f: '=COMBIN(5,2)' },
    C17: { f: '=PI()' },
    C18: { f: '=SIN(0)' },
    C19: { f: '=COS(0)' },
    C20: { f: '=ATAN2(1,1)' },
    C21: { f: '=RADIANS(180)' },
    C22: { f: '=SUBTOTAL(9,{1,2,3})' },
    C23: { f: '=SUBTOTAL(1,{1,2,3})' },
    C24: { f: '=COUNTUNIQUE(1,2,2,3)' },
    D1: { f: '=XOR(TRUE,FALSE)' },
    D2: { f: '=XOR(TRUE,TRUE)' },
    D3: { f: '=ISERR(NA())' },
    D4: { f: '=ISNA(NA())' },
    D5: { f: '=ISODD(3)' },
    D6: { f: '=ISEVEN(4)' },
    D7: { f: '=ISODD("x")' },
    D8: { f: '=TYPE("x")' },
    D9: { f: '=TYPE(TRUE)' },
    D10: { f: '=TYPE(NA())' },
    D11: { f: '=TRUE()' },
    D12: { f: '=FALSE()' },
    D13: { f: '=ROW()' },
    D14: { f: '=COLUMN()' },
    D15: { f: '=ROWS({1;2;3})' },
    D16: { f: '=COLUMNS({1,2,3})' },
    D17: { f: '=ADDRESS(1,2)' },
    D18: { f: '=ADDRESS(1,2,1,FALSE)' },
    D19: { f: '=ADDRESS(2,3,1,TRUE,"My Sheet")' },
    D20: { f: '=REGEXMATCH("a","(")' },
    D21: { f: '=REGEXMATCH("a","(a)\\\\1")' },
    D22: { f: '=INDEX({1,2;3,4},2,2)' },
  };
  // SPILL values occupy neighbouring empty cells.
  const spillSheet = { id: 'spill', name: 'Spill', rowCount: 5, colCount: 5, cells: { B1: { f: '=SPLIT("red,green,blue",",")' } } };
  const values = engine.evaluateWorkbook([{ id: 's1', name: 'Sheet1', rowCount: 60, colCount: 8, cells }, spillSheet]);
  const v = values.s1;
  assert.equal(v.A1, 2);
  assert.equal(v.A2, 'b');
  assert.equal(v.A3, 'c');
  assert.equal(v.A4, 2);
  assert.equal(v.A5, 'b');
  assert.equal(v.A6, 'b');
  assert.equal(v.A7, 'a|b');
  assert.equal(v.A8, 5);
  assert.equal(v.A9, '#VALUE!');
  assert.equal(v.A10, 1);
  assert.equal(v.A11, 2);
  assert.equal(v.A12, 'banona');
  assert.equal(v.A13, 'aXef');
  assert.equal(v.A14, true);
  assert.equal(v.A15, 'aXbX');
  assert.equal(v.A16, 'A');
  assert.equal(v.A17, 65);
  assert.equal(v.A18, 65);
  assert.equal(v.A19, '1,234.57');
  assert.equal(v.A20, '$1,234.50');
  assert.equal(v.A21, 1234.5);
  assert.equal(v.A22, 0.25);
  assert.equal(v.B1, '2026-02-28');
  assert.equal(v.B2, '2026-02-28');
  assert.equal(v.B3, 5);
  assert.equal(v.B4, 4);
  assert.equal(v.B5, -5);
  assert.equal(v.B6, '2026-12-28');
  assert.equal(v.B7, '2026-12-29');
  assert.equal(v.B8, 0.5208333333333334);
  assert.equal(v.B9, 12);
  assert.equal(v.B10, 30);
  assert.equal(v.B11, 45);
  assert.equal(v.B12, 0.6041666666666666);
  assert.equal(v.B13, 4);
  assert.equal(v.B14, 3);
  assert.equal(v.B15, 1);
  assert.equal(v.B16, 52);
  assert.equal(v.B17, 360);
  assert.equal(v.B18, 359);
  assert.equal(v.B19, 6);
  assert.equal(v.B20, 74);
  assert.equal(v.B21, 2);
  assert.equal(v.B22, 5);
  assert.equal(v.B23, 0.5);
  assert.equal(v.B24, '2027-01-01');
  assert.equal(v.B25, '13:05');
  assert.equal(v.B26, 'a');
  assert.equal(v.C1, 20);
  assert.equal(v.C2, 20);
  assert.equal(v.C3, 2);
  assert.equal(v.C4, 1);
  assert.equal(v.C5, 2.5);
  assert.equal(v.C6, 1.75);
  assert.equal(v.C7, 2);
  assert.equal(v.C8, '#N/A');
  assert.equal(v.C9, 6);
  assert.equal(v.C10, 1.5);
  assert.equal(v.C11, 9);
  assert.equal(v.C12, 3);
  assert.equal(v.C13, 6);
  assert.equal(v.C14, 12);
  assert.equal(v.C15, 120);
  assert.equal(v.C16, 10);
  assert.equal(v.C17, Math.PI);
  assert.equal(v.C18, 0);
  assert.equal(v.C19, 1);
  assert.equal(v.C20, Math.PI / 4);
  assert.equal(v.C21, Math.PI);
  assert.equal(v.C22, 6);
  assert.equal(v.C23, 2);
  assert.equal(v.C24, 3);
  assert.equal(v.D1, true);
  assert.equal(v.D2, false);
  assert.equal(v.D3, false);
  assert.equal(v.D4, true);
  assert.equal(v.D5, true);
  assert.equal(v.D6, true);
  assert.equal(v.D7, '#VALUE!');
  assert.equal(v.D8, 2);
  assert.equal(v.D9, 4);
  assert.equal(v.D10, 16);
  assert.equal(v.D11, true);
  assert.equal(v.D12, false);
  assert.equal(v.D13, 13);
  assert.equal(v.D14, 4);
  assert.equal(v.D15, 3);
  assert.equal(v.D16, 3);
  assert.equal(v.D17, '$B$1');
  assert.equal(v.D18, 'R1C2');
  assert.equal(v.D19, "'My Sheet'!$C$2");
  assert.equal(v.D20, '#VALUE!');
  assert.equal(v.D21, '#VALUE!');
  assert.equal(v.D22, 4);
  assert.equal(values.spill.B1, 'red');
  assert.equal(values.spill.C1, 'green');
  assert.equal(values.spill.D1, 'blue');
});

test('Sheets depth UI wires borders, rotation, notes, links, formats, exports, print preview, hidden sheets and native lifecycle', () => {
  const sheets = read('src/pages/dashboard/WorkspaceSheets.jsx');
  const format = read('src/lib/sheetFormat.js');
  const css = read('src/styles/sheets-google-material3.css');
  for (const token of [
    'applyBorderPreset', 'SHEET_BORDER_PRESETS', 'SHEET_TEXT_ROTATIONS', 'SHEET_NUMBER_FORMAT_VALUES', 'sheetNumberFormats', 'cellWithNote', 'cellWithLink', 'safeSheetLink',
    'openNoteEditor', 'saveNote', 'removeNote', 'openLinkEditor', 'saveLink', 'removeLink', 'sheet-cell-note', 'sheet-cell-link', 'sheet-border-menu',
    'Grid2x2', 'RotateCw', 'Link2', 'StickyNote', 't(\'Borders\')', 't(\'Text rotation\')', 't(\'Insert link\')', 't(\'Edit note\')',
    'Microsoft Excel (.xlsx)', 'OpenDocument (.ods)', 'exportWorkbook', 'buildXlsxWorkbook', 'buildOdsWorkbook', 'downloadTsv',
    'openPrintPreview', 'printCurrentSheet', 'sheet-print-preview-frame', 'buildSheetPrintHtml', 'Show gridlines', 'Selection only', 'Landscape',
    'Sort range', 'openSortRangeDialog', 'applySortRange', 'sortSheetRange', 'Header row', 'Sort by column',
    'Filter by condition', 'applyFilterCondition', 'visibleRowIndicesForSheet', 'sheet-filter-condition',
    'COLOR_SCALE_PRESETS', 'CONDITIONAL_RULE_TYPES', 'Colour scale', 'Data bar', 'Bar colour', 'Minimum colour', 'Midpoint colour', 'Maximum colour',
    'Checked value', 'Unchecked value', 'checkboxCellState', 'checkboxCellNextValue',
    'Custom number format', 'customFormatOpen', 'saveCustomFormat', 'numberPattern',
    'client.renameItem', 'client.trashItem', 'Move to bin', 'trashWorkbook',
    'showLegend', 'Show legend', 'activeChartTypes', 'chartAllowedTypes', 'sheetChartVersion', 'sheetRuleVersion', 'sheetValidationVersion', 'sheetFormatVersion',
    'data-bar', '--cell-bar-width', 'data-note', 'data-link', 'data-rotation', 'ruleStyle?.bold',
  ]) {
    assert.ok(sheets.includes(token) || format.includes(token), `Sheets depth exposes ${token}`);
  }
  for (const token of ['sheet-border-colors', 'sheet-print-preview-frame', 'sheet-cell-note', 'sheet-cell-link', 'data-bar', 'sheet-filter-condition']) {
    assert.ok(css.includes(token), `Sheets stylesheet defines ${token}`);
  }
});

test('Sheets imports XLSX/ODS from Files and the computer with honest errors and parent-folder preservation', () => {
  const sheets = read('src/pages/dashboard/WorkspaceSheets.jsx');
  const format = read('src/lib/sheetFormat.js');
  for (const token of [
    'export function parseXlsxWorkbook', 'export function parseOdsWorkbook', 'export function parseWorkbookFile', 'export class SheetImportError',
    'export function sheetImportFormat', 'export function isImportableSheetFile', 'export function workbookFromTableRows',
    'inflateRawData', 'readZipEntries', 'parseXmlDocument', 'sharedStrings', 'mergeCell', 'inlineStr', 'office:value-type', 'table:formula',
    'Excel 97-2003',
  ]) {
    assert.ok(format.includes(token), `sheetFormat exposes ${token}`);
  }
  for (const token of [
    'SheetComputerImport', 'sheetImportErrorMessage', 'parseWorkbookFile', 'SheetImportError', 'sheetImportFormat', 'isImportableSheetFile',
    '.xlsx,.ods,.csv,.tsv,.txt', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.oasis.opendocument.spreadsheet',
    'appCreate(\'sheets\', title, content, signal, file.parentId || null)', 'client.appCreate(\'sheets\', title, next, undefined, query.data?.item?.parentId || null)',
    'filter={isImportableSheetFile}', 'sheet-import-devices', 'sheet-device-legacy', 'CSV text copy (up to 20 KB)', 'parseClipboardTable(text)', 'parseCsv(text, { strict: true })',
    '<DeviceImport app="sheets"', 'filesClient.content(file.id)', 'importLocalFile',
  ]) {
    assert.ok(sheets.includes(token), `WorkspaceSheets wires ${token}`);
  }
  assert.match(sheets, /<FilesPickerDialog importText open=\{importOpen\}[\s\S]*?filter=\{isImportableSheetFile\}/);
  assert.equal((sheets.match(/<FilesPickerDialog importText/g) || []).length, 1, 'the shared import picker remains explicit text/copy gated');
  assert.ok(!sheets.includes('importCsv}'), 'the old CSV-only hidden input handler is replaced');
});

test('Sheets File menu Move, Add shortcut and Make a copy use the Files client and preserve the parent folder', () => {
  const sheets = read('src/pages/dashboard/WorkspaceSheets.jsx');
  for (const token of [
    'SheetDestinationDialog', "label: 'Move'", "label: 'Add shortcut'", "t('Move to')", "t('Add shortcut to')",
    "t('Move here')", "t('Add shortcut here')", 'filesClient.folders(', 'filesClient.reviewMove(item.id, folderId || null)',
    'filesClient.move(item.id, folderId || null, undefined, current.expectedUpdatedAt, current.audience, current.sourceAudience, crypto.randomUUID())',
    'filesClient.shortcut(item.id, folderId || null)', 'moveConsent(current)', 'sheet-folder-picker', 'sheet-folder-pick',
    'Confirm access changes', "t('Sharing permissions will change')",
  ]) {
    assert.ok(sheets.includes(token), `WorkspaceSheets Move/shortcut wiring exposes ${token}`);
  }
  assert.match(sheets, /client\.appCreate\('sheets', name, copyWorkbookContent\(contentRef\.current\), undefined, parentId\)/);
  assert.match(sheets, /const parentId = query\.data\?\.item\?\.parentId \|\| null;/);
  assert.ok(!sheets.includes('client.reviewMove('), 'Sheets never calls the missing reviewMove on the apps client');
});

test('Form-linked Sheets render a metadata-gated backlink and keep link metadata on edits', () => {
  const sheets = read('src/pages/dashboard/WorkspaceSheets.jsx');
  const format = read('src/lib/sheetFormat.js');
  const css = read('src/styles/sheets-google-material3.css');
  for (const token of [
    'export function linkedFormForSheet', 'export function copyWorkbookContent', 'linkedFormId', 'linkedFormTitle',
  ]) {
    assert.ok(format.includes(token), `sheetFormat handles ${token}`);
  }
  for (const token of [
    'linkedFormForSheet(content)', 'sheet-linked-form', "t('Linked to form')", "label: 'Open form'", "t('Open form')",
    "window.open('/dashboard/forms?item=' + encodeURIComponent(linked.id) + '&tab=responses', '_blank', 'noopener,noreferrer')", "title={linkedForm.title ? t('Open form: {title}', { title: linkedForm.title }) : t('Open form')}",
    '...(linkedForm ? [{ label: \'Open form\', icon: Link2, onSelect: openLinkedForm }] : [])', 'copyWorkbookContent(contentRef.current)',
    'const next = { ...sheet, ...patch };', 'updateContent(next)',
  ]) {
    assert.ok(sheets.includes(token), `WorkspaceSheets renders/keeps linked form metadata via ${token}`);
  }
  assert.ok(css.includes('.v-sheet-page .sheet-linked-form'), 'linked form chip is styled');
  // Both header and File menu are gated by a valid UUID metadata helper; no unconditional link is rendered.
  assert.match(sheets, /\{linkedForm && <button type="button" className="sheet-linked-form"/);
  assert.ok(!sheets.includes('href="/dashboard/forms'), 'backlink uses guarded navigation rather than a dead anchor');
});

test('Sheets Insert Image, link search and Share in Chat are wired without shared component edits', () => {
  const sheets = read('src/pages/dashboard/WorkspaceSheets.jsx');
  const css = read('src/styles/sheets-google-material3.css');
  for (const token of [
    'SheetFileImage', "label: 'Image'", "'Image from Files'", "'Upload from computer'", 'imagePickerOpen', 'imageInput',
    'pickSheetImage', 'uploadSheetImage', 'removeSheetImage', 'normalizeSheetImages', 'sheet.images', 'activeSheet.images',
    "filter={file => String(file.mimeType || '').startsWith('image/')}", 'filesClient.content(itemId)', 'filesClient.upload(file, { parentId: query.data?.item?.parentId || null })',
    'sheet-image-objects', 'sheet-image-object', 'sheet-image-frame', 'sheet-image-remove', 'SheetFileImage itemId={image.itemId}',
    'SheetLinkSearch', "client.appList('documents', { q: term }", "client.appList('sheets', { q: term }", "client.appList('slides', { q: term }",
    "filesClient.list({ q: term, type: 'all' }", "client.tasks({ view: 'all', q: term }", 'client.calendarEvents({ start, end }',
    "t('Search Files, Docs, Calendar and Tasks')", 'sheet-link-results',
    'SheetChatDialog', "label: 'Share in Chat'", 'client.conversations(controller.signal)', 'client.sendMessage(row.id, { body:', 'sheet-chat-list',
  ]) {
    assert.ok(sheets.includes(token), `WorkspaceSheets exposes ${token}`);
  }
  for (const token of ['sheet-image-objects', 'sheet-image-object', 'sheet-image-remove', 'sheet-link-results', 'sheet-chat-list', '.v-sheet-page .sheet-linked-form']) {
    assert.ok(css.includes(token), `Sheets stylesheet defines ${token}`);
  }
});
