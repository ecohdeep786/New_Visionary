# Sheets shared requests (Google Workspace 80 remaining-depth pass)

Owner: Sheets subagent. Nothing in shared files was edited. The items below are the exact shared backend/copy changes required to finish wiring the depth features that are already implemented in `frontend/src/pages/dashboard/WorkspaceSheets.jsx`, `frontend/src/lib/sheetFormat.js`, `frontend/src/styles/sheets-google-material3.css`, and `backend/upstream/backend/src/workspace-apps/workspace-sheet-formula.ts`.

## 1. Capabilities (shared: `workspace-apps/authority.ts` `nativeDetailValue`)

Add these sheet-only capability flags next to the existing `sheetExport` / `sheetFormulaVersion` flags (keep existing flags unchanged; `sheetFormulaVersion` stays `2` because `apps.test.mjs` asserts that value):

```ts
sheetFormatVersion: doc.app === 'sheets' ? 2 : undefined,
sheetRuleVersion: doc.app === 'sheets' ? 2 : undefined,
sheetValidationVersion: doc.app === 'sheets' ? 2 : undefined,
sheetChartVersion: doc.app === 'sheets' ? 2 : undefined,
```

The frontend gates the new persisted values that the old server contract rejects until these flags are present:

- `sheetFormatVersion >= 2`: extended `cell.numberFormat` values (`scientific`, `date`, `time`, `datetime`, `text`, `custom` + `numberPattern`).
- `sheetRuleVersion >= 2`: conditional rule types (`colorScale`, `dataBar`) and operators `notBetween`, `notContains`, `startsWith`, `endsWith`.
- `sheetValidationVersion >= 2`: validation type `date`, operators `notBetween`, `startsWith`, `endsWith`.
- `sheetChartVersion >= 2`: chart types `column`, `area`, `doughnut`.

Additive cell fields (`borders`, `textRotation`, `note`, `link`) and sheet fields (`hidden`, `filter.op`, `filter.value2`, chart `showLegend`, checkbox `checkedValue` / `uncheckedValue`, conditional text style flags) are already ignored (accepted) by the current contract, so they work immediately; validate them explicitly with section 2.

## 2. Contract validation (shared: `workspace-apps.contract.ts`, `if (app === 'sheets')`)

In the cell loop (after existing checks, around line 417):

```ts
if (valueCell.numberFormat !== undefined && !['general', 'number', 'currency', 'percent', 'scientific', 'date', 'time', 'datetime', 'text', 'custom'].includes(String(valueCell.numberFormat))) throw invalidAppRequest('Check the cell number format.');
if (valueCell.numberFormat === 'custom') {
  if (typeof valueCell.numberPattern !== 'string' || !valueCell.numberPattern.trim() || valueCell.numberPattern.length > 120 || /[\u0000-\u001f]/.test(valueCell.numberPattern)) throw invalidAppRequest('Check the cell number format.');
} else if (valueCell.numberPattern !== undefined) throw invalidAppRequest('Check the cell number format.');
if (valueCell.textRotation !== undefined && !(valueCell.textRotation === 'stack' || (Number.isInteger(valueCell.textRotation) && Math.abs(valueCell.textRotation as number) >= 1 && Math.abs(valueCell.textRotation as number) <= 180))) throw invalidAppRequest('Check the cell rotation.');
if (valueCell.note !== undefined && (typeof valueCell.note !== 'string' || !valueCell.note.trim() || valueCell.note.length > 2000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(valueCell.note))) throw invalidAppRequest('Check the cell note.');
if (valueCell.link !== undefined) safeHttpUrl(valueCell.link, false); // existing helper already allows http/https/mailto and rejects other schemes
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
```

Replace the existing `valueCell.numberFormat` line (`['general', 'number', 'currency', 'percent']`) with the expanded list above.

Sheet-level validation:

```ts
if (sheet.hidden !== undefined && typeof sheet.hidden !== 'boolean') throw invalidAppRequest('Check whether the worksheet is hidden.');
// after the loop over value.sheets:
if (value.sheets.every((sheet: any) => sheet.hidden === true)) throw invalidAppRequest('A workbook needs at least one visible sheet.');
```

Filter (`sheet.filter`, around line 424):

```ts
if (sheet.filter !== undefined) {
  const allowedFilterOperators = ['equal', 'notEqual', 'contains', 'notContains', 'startsWith', 'endsWith', 'greaterThan', 'greaterThanOrEqual', 'lessThan', 'lessThanOrEqual', 'between', 'empty', 'notEmpty'];
  if (!sheet.filter || typeof sheet.filter !== 'object' || Array.isArray(sheet.filter)
    || !Number.isInteger(sheet.filter.col) || sheet.filter.col < 0 || sheet.filter.col > 25
    || typeof sheet.filter.value !== 'string' || sheet.filter.value.length > 300
    || (sheet.filter.op !== undefined && !allowedFilterOperators.includes(String(sheet.filter.op)))
    || (sheet.filter.value2 !== undefined && (typeof sheet.filter.value2 !== 'string' || sheet.filter.value2.length > 300))
    || (sheet.filter.op === 'between' && (typeof sheet.filter.value2 !== 'string' || !sheet.filter.value2.trim()))) throw invalidAppRequest('Check the worksheet filter.');
}
```

Charts (`sheet.charts`, around line 427): change the type whitelist and accept optional `showLegend`:

```ts
if (!['bar', 'column', 'line', 'area', 'pie', 'doughnut'].includes(String(chart.type))) throw invalidAppRequest('Unsupported chart type.');
if (chart.showLegend !== undefined && typeof chart.showLegend !== 'boolean') throw invalidAppRequest('Check the chart title.');
```

Conditional formats (`sheet.conditionalFormats`, around line 448):

```ts
const ruleType = String(rule.type ?? 'singleColor');
if (!['singleColor', 'colorScale', 'dataBar'].includes(ruleType)) throw invalidAppRequest('Check the conditional formatting rule.');
if (ruleType === 'singleColor') {
  if (!['greaterThan', 'lessThan', 'greaterThanOrEqual', 'lessThanOrEqual', 'equal', 'notEqual', 'between', 'notBetween', 'contains', 'notContains', 'startsWith', 'endsWith', 'notEmpty', 'empty'].includes(String(rule.operator))) throw invalidAppRequest('Check the conditional formatting rule.');
} else {
  if (rule.operator !== undefined && !['greaterThan', 'lessThan', 'greaterThanOrEqual', 'lessThanOrEqual', 'equal', 'notEqual', 'between', 'notBetween', 'contains', 'notContains', 'startsWith', 'endsWith', 'notEmpty', 'empty'].includes(String(rule.operator))) throw invalidAppRequest('Check the conditional formatting rule.');
  for (const key of ['minColor', 'midColor', 'maxColor', 'color']) if (rule[key] !== undefined && !hexColor(rule[key])) throw invalidAppRequest('Check the conditional formatting colour.');
}
for (const flag of ['bold', 'italic', 'underline', 'strikethrough']) if (rule[flag] !== undefined && typeof rule[flag] !== 'boolean') throw invalidAppRequest('Check the conditional formatting style.');
// keep existing value/value2 length checks; allow missing value/value2 when ruleType !== 'singleColor'
```

Data validations (`sheet.validations`, around line 488):

```ts
if (!['list', 'number', 'text', 'date', 'checkbox'].includes(String(rule.type))) throw invalidAppRequest('Check the data validation rule.');
if (rule.operator !== undefined && !['greaterThan', 'greaterThanOrEqual', 'lessThan', 'lessThanOrEqual', 'equal', 'notEqual', 'between', 'notBetween', 'contains', 'notContains', 'startsWith', 'endsWith', 'isOneOf', 'checkbox'].includes(String(rule.operator))) throw invalidAppRequest('Check the data validation rule.');
if (rule.type === 'date') {
  if (typeof rule.value !== 'string' || !rule.value.trim() || Number.isNaN(Date.parse(rule.value))) throw invalidAppRequest('Check the data validation rule.');
  if (['between', 'notBetween'].includes(String(rule.operator)) && (typeof rule.value2 !== 'string' || Number.isNaN(Date.parse(rule.value2)))) throw invalidAppRequest('Check the data validation rule.');
}
if (rule.checkedValue !== undefined && (typeof rule.checkedValue !== 'string' || rule.checkedValue.length > 120)) throw invalidAppRequest('Check the data validation rule.');
if (rule.uncheckedValue !== undefined && (typeof rule.uncheckedValue !== 'string' || rule.uncheckedValue.length > 120)) throw invalidAppRequest('Check the data validation rule.');
```

Notes for existing tests: `apps.test.mjs` already rejects `type: 'radar'` charts, `operator: 'weird'` conditional rules, `type: 'weird'` validations, invalid cell fonts/colours — all still rejected. Add positive/negative coverage for the new cell fields, hidden sheets, new rule types/operators, date/checkbox validations, chart types and filter operators.

## 3. CSV export trim + display parity (shared: `workspace-native.service.ts` `exportSheetCsv`)

Current behaviour pads every row to `active.colCount` and always emits row 1 (e.g. the existing `apps.test.mjs` assertion `/^10,apple,low,40,a-apple-c,{3}\r\n/` expects trailing commas). Requested change:

1. Compute the last used row/column from cells + evaluated values (a cell counts as used when it has a non-empty raw/evaluated value or a formula), clamp to `max 200 rows / 26 columns`.
2. If no used cell exists, return `{ filename, csv: '' }`. Otherwise emit rows `0..lastUsedRow`, each trimmed to `0..lastUsedCol` (global trim, matching `trimmedSheetTable`/`csvRowsFromSheet` in `frontend/src/lib/sheetFormat.js`).
3. Format each cell using the same display rules as the grid before CSV escaping:
   - `numberFormat` `number`/`currency`/`percent`/`scientific` with `decimals` (default 2, percent default 0), `date`/`time`/`datetime` (UTC, `en-US` short date/time), `text` (plain string), `custom` (`numberPattern`: `#,##0.00`-style number patterns, `yyyy-mm-dd`/`hh:mm` date/time patterns). When `numberFormat` is absent/general keep the current raw `String(value)` behaviour so existing formula assertions stay unchanged.
4. Keep formula-injection escaping: only string/display values whose source is text and start with `= + - @` get a leading apostrophe; numeric/formatted numeric values (e.g. `-$5.00`) are not prefixed.
5. Update `apps.test.mjs` CSV expectations to the trimmed output (the `Advanced formulas` export becomes a 6-column CSV with no trailing commas/rows).

Controller route `GET items/:itemId/sheets/export.csv` already exists and needs no signature change. No migration or new dependency is required.

## 4. Copy rows (shared: `workspaceAppsCopyData.js`)

Add English/Hindi/Bengali rows for every key in `artifacts/research/google-workspace-80/sheets-copy-keys.txt` (one key per line, 99 keys). Also update the two changed formula-group descriptions already in the catalogue (`Find values in a range or return a cell by row, column or position.` and `Today, the current date and time, calendar dates, weekdays, workdays, month boundaries and day differences.`); both are included in the key file. Note that `workspaceAppsCopy('en')` falls back to the key, so UI tests pass before the rows are added, but Hindi/Bengali need these rows for parity.

## 5. Optional follow-ups (not required for this pass)

- Server-side XLSX/ODS generation: not needed; the frontend now generates valid pure-JS XLSX and ODS files from workbook JSON + evaluated values (`buildXlsxWorkbook` / `buildOdsWorkbook` / `zipStore` in `sheetFormat.js`). No paid deps.
- Formula engine owned file `workspace-sheet-formula.ts` was extended (arrays/spill, XLOOKUP/XMATCH/LOOKUP, SPLIT/REGEX*/FIND/SEARCH wildcards, date/time/workday/month-boundary functions, statistics/maths, SUBTOTAL, ROW/COLUMN/ADDRESS, etc.); backend `npm run build` passes. No shared contract change is needed because formulas stay in `cells.f`.
- Conditional formatting custom formula rules and pivot tables/filter views remain honest unsupported gaps (not faked in UI).
