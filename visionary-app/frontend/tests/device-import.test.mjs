import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  confirmedCopy, csvCopy, DeviceImportError, importIssue, readDeviceCsv,
  readDeviceImport, sheetReplacement, sourceLimit,
} from '../src/lib/deviceImport.js';
import { deviceImportCopy } from '../src/lib/deviceImportCopy.js';
import { csvRowsFromSheet, parseRaw, rawOf } from '../src/lib/sheetFormat.js';

const file = (name, bytes) => Object.assign(new Blob([bytes]), { name });
const issue = code => error => error instanceof DeviceImportError && error.message === code;
const documentFile = (text, name = 'source.txt') => readDeviceImport('documents', file(name, text));

test('plain text imports retain literal markup, spacing, blank lines and all scripts without source metadata', async () => {
  const copy = await documentFile('\ufeff# Literal\r\n  Hello  \r\n\r\nनमस्ते বাংলা <b>text</b>', 'private-source-name.TXT');
  assert.deepEqual(copy.blocks.map(block => block.runs[0].text), ['# Literal', '  Hello  ', '', 'नमस्ते বাংলা <b>text</b>']);
  assert.ok(copy.blocks.every(block => block.type === 'paragraph'));
  assert.equal(copy.title, '');
  assert.doesNotMatch(JSON.stringify(copy), /private-source-name/);
});

test('Markdown allows structured text, never active links, embeds or executable markup', async () => {
  const copy = await documentFile('# Heading\n\n- First\n- Second\n\n![alt](https://example.test/no)\n\n<script>literal</script>', 'local.markdown');
  assert.deepEqual(copy.blocks.map(block => block.type), ['heading1', 'bullets', 'paragraph', 'paragraph']);
  assert.deepEqual(copy.blocks[3].runs, [{ text: '<script>literal</script>' }]);
  assert.doesNotMatch(JSON.stringify(copy), /"(?:src|href|itemId)":/);
  await assert.rejects(documentFile('\x60\x60\x60js\nunclosed', 'f.md'), issue('markdown'));
  await assert.rejects(documentFile('| Title |\n| --- lost text |', 'f.md'), issue('markdown'));
  await assert.rejects(documentFile('x'.repeat(8001)), issue('documentLimit'));
});

test('device reads check type, size before reading, UTF-8, controls, empty content and truncated byte counts', async () => {
  await assert.rejects(documentFile('value', 'invalid.csv'), issue('documentType'));
  await assert.rejects(documentFile('value', 'test\u202e.txt'), issue('documentType'));
  await assert.rejects(readDeviceCsv(file('a.txt', 'x,y')), issue('sheetType'));
  const large = { name: 'big.txt', size: sourceLimit + 1, arrayBuffer() { assert.fail('must not read'); } };
  await assert.rejects(readDeviceImport('documents', large), issue('sourceLimit'));
  await assert.rejects(readDeviceImport('documents', { ...large, size: 3, arrayBuffer: () => new ArrayBuffer(1) }), issue('unreadable'));
  await assert.rejects(documentFile(Uint8Array.from([0xc3, 0x28])), issue('encoding'));
  await assert.rejects(documentFile('A\0B'), issue('encoding'));
  await assert.rejects(documentFile('  \n \t'), issue('empty'));
  await assert.rejects(readDeviceCsv(file('empty.csv', ',,\n,,')), issue('empty'));
});

test('CSV accepts quoted delimiters, escaped quotes, newlines, CR and BOM while retaining literal values', async () => {
  const copy = await readDeviceImport('sheets', file('private-source.CSV',
    '\ufeffName,Amount,Code,Expression\r"Jane, ""JJ""",12.5,009,=A1\r"First\nLast",1.00,9007199254740993,+A2'));
  const sheet = copy.sheets[0];
  const cells = sheet.cells;
  assert.deepEqual(cells.A2, { v: 'Jane, "JJ"' });
  assert.deepEqual(cells.A3, { v: 'First\nLast' });
  assert.deepEqual(cells.B2, { v: 12.5 });
  assert.deepEqual(cells.B3, { v: '1.00' });
  assert.deepEqual(cells.C2, { v: '009' });
  assert.deepEqual(cells.C3, { v: '9007199254740993' });
  assert.deepEqual(cells.D2, { v: '=A1' });
  assert.ok(Object.values(cells).every(cell => !('f' in cell)));
  for (const cell of [cells.C2, cells.C3, cells.D2, cells.B3, { v: "'value" }]) {
    assert.deepEqual(parseRaw(rawOf(cell)), cell);
  }
  assert.match(csvRowsFromSheet(sheet, {}), /'=A1/);
  assert.match(csvRowsFromSheet(sheet, {}), /'\+A2/);
  assert.doesNotMatch(JSON.stringify(copy), /private-source/);
});

test('strict CSV declines malformed quoting and any data the grid would truncate', () => {
  for (const source of ['"unclosed', 'ab"cd",ef', '"text"more,y', 'one,two\nthree', 'a,b\nx,y,z']) {
    assert.throws(() => csvCopy(source), issue('csv'));
  }
  for (const source of ['row\n'.repeat(201), 'a,'.repeat(26), 'x'.repeat(1001)]) {
    assert.throws(() => csvCopy(source), issue('csvLimit'));
  }
  assert.equal(csvCopy('row\n'.repeat(200)).rows, 200);
  assert.equal(csvCopy('a,'.repeat(25)).columns, 26);
  assert.equal(csvCopy('x'.repeat(1000)).cells.A1.v.length, 1000);
});

test('native command size is checked after conversion, including UTF-8 edges, title and other sheets', async () => {
  await assert.rejects(documentFile('x\n'.repeat(250)), issue('convertedLimit'));
  assert.equal(importIssue('   ', {}), 'titleError');
  assert.equal(importIssue('x'.repeat(181), {}), 'titleError');
  assert.equal(importIssue('abc', { note: 'a'.repeat(10000) }), '');
  assert.equal(importIssue('abc', { note: 'अ'.repeat(10000) }), 'convertedLimit');
  const sheet = { id: '1', cells: { A1: { v: 'current' } } };
  const workbook = { sheets: [sheet, { id: '2', cells: { A1: { v: 'अ'.repeat(8000) } } }] };
  const csv = csvCopy('x'.repeat(900));
  assert.throws(() => sheetReplacement(workbook, '1', csv, 1), issue('convertedLimit'));
  assert.throws(() => sheetReplacement(workbook, '3', csv, 1), issue('changed'));
  const update = sheetReplacement({ sheets: [sheet] }, '1', csv, 1);
  assert.deepEqual(update.cells, csv.cells);
  assert.equal(sheet.cells.A1.v, 'current');
});

test('success requires server acknowledgement in this workspace for this app and the complete editable copy', async () => {
  const workspaceId = randomUUID();
  const content = { ...await documentFile('New contents'), title: 'Review' };
  const item = { id: randomUUID(), app: 'documents', kind: 'document', workspaceId, revision: 1, name: content.title, shared: false };
  const saved = { app: 'documents', item, revision: 1, capabilities: { edit: true }, content: Object.fromEntries(Object.entries(content).reverse()) };
  const confirmed = result => confirmedCopy(result, 'documents', workspaceId, content);
  assert.equal(confirmed(saved), true);
  for (const patch of [{ workspaceId: randomUUID() }, { id: 'other' }, { kind: 'sheet' }, { name: 'Other' }, { shared: true }, { revision: 3 }]) {
    assert.equal(confirmed({ ...saved, item: { ...item, ...patch } }), false);
  }
  for (const result of [null, {}, { ...saved, capabilities: {} }, { ...saved, app: 'sheets' }, { ...saved, content: { ...content, blocks: [] } }]) {
    assert.equal(confirmed(result), false);
  }
});

test('device copy is complete for English, Hindi and Bengali locales', () => {
  const en = deviceImportCopy('en');
  for (const locale of ['hi-IN', 'bn-BD']) {
    const copy = deviceImportCopy(locale);
    for (const [key, message] of Object.entries(en)) {
      assert.ok(copy[key]?.length);
      assert.notEqual(copy[key], message);
    }
  }
  assert.deepEqual(deviceImportCopy('fr'), en);
});
