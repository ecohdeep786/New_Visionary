import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const requireBackend = createRequire(new URL('../../../upstream/backend/package.json', import.meta.url));
const { renameNativeContent, validateNativeContent } = requireBackend('./dist/src/workspace-apps/workspace-apps.contract.js');
const source = { id: 's1', kind: 'Website', title: 'Optics', year: '2024', url: 'https://example.org' };
const field = { id: 'v1', name: 'Subject', value: 'Light' };
const fields = { style: 'APA', sources: [source], variables: [field] };
const validate = (docFields, fieldKey = 'c:s1:8') => validateNativeContent('documents', {
  blocks: [{ type: 'paragraph', id: 'b', runs: [{ text: 'Light', fieldKey: 'v:v1' }, { text: 'Reference', fieldKey }] }],
  docFields,
});

test('documents accept typed variables and citations alongside plain content', () => {
  assert.deepEqual(validate(fields).docFields, fields);
  assert.doesNotThrow(() => validate(undefined));
});

test('documents reject invalid source links, field keys, duplicates and oversized records', () => {
  for (const url of ['javascript:alert(1)', 'https://user:pass@example.org', 'file:///test']) {
    assert.throws(() => validate({ ...fields, sources: [{ ...source, url }] }));
  }
  for (const changes of [{ sources: [source,source] }, { variables: [field,field] }, { style: 'invalid' },
    { variables: [{ ...field, value: ' '.repeat(8) }] }, { variables: [{ ...field, value: 'x'.repeat(241) }] },
    { sources: [{ ...source, title: 1 }] }, { sources: [{ ...source, year: '22' }] }]) {
    assert.throws(() => validate({ ...fields, ...changes }));
  }
  for (const key of ['v:', 'z:x', 'c:s1:a:b', 'c:s1:' + 'a'.repeat(25)]) assert.throws(() => validate(fields, key));
});

test('validate native chart and drawing data in the page, tabs and saved blocks', () => {
  const chart = { id: 'c', type: 'chart', chartType: 'line', labels: ['A', 'B'], values: [7, 11], sourceSheetId: 's' };
  const line = { id: 'l', kind: 'line', x1: 20, y1: 12, x2: 35, y2: 56, stroke: '#111', strokeWidth: 2 };
  const drawing = { id: 'd', type: 'drawing', width: 800, height: 450, elements: [line] };
  for (const wrap of [
    blocks => ({ blocks }),
    blocks => ({ blocks: [chart], tabs: [{ id: 'tab1', title: 'First', blocks }] }),
    blocks => ({ blocks: [chart], reusableBlocks: [{ id: 'r', name: 'Example', blocks }] }),
  ]) {
    const check = blocks => validateNativeContent('documents', { docFields: fields, ...wrap(blocks) });
    assert.doesNotThrow(() => check([chart, drawing]));
    for (const invalid of [
      { ...chart, values: [1] }, { ...chart, chartType: 'unknown' }, { ...chart, values: [2, NaN] },
      { ...chart, labels: ['a'.repeat(81), 'b'] }, { ...chart, labels: Array(13).fill('b'), values: Array(13).fill(3) },
      { ...drawing, elements: [line, line] }, { ...drawing, elements: [{ ...line, kind: 'unknown' }] },
      { ...drawing, elements: [{ ...line, x1: 900 }] }, { ...drawing, elements: [{ ...line, kind: 'path', points: Array(401).fill([0, 1]) }] },
    ]) assert.throws(() => check([invalid]));
  }
});

test('an authorized document rename retires the title override without mutating the stored snapshot', () => {
  const source = { title: 'Draft', titleOverride: true, docFields: fields };
  assert.deepEqual(renameNativeContent(source, 'Lesson', 'documents'), { title: 'Lesson', docFields: fields });
  assert.equal(source.titleOverride, true);
  assert.equal(renameNativeContent(source, 'Lesson', 'forms').titleOverride, true);
});
