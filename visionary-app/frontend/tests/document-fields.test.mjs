import assert from 'node:assert/strict';
import test from 'node:test';
import { documentFields, inTextCitation, updateDocumentFields, withReferences, validSource } from '../src/lib/documentFields.js';
import { normalizeDocumentContent, runsToHtml } from '../src/lib/documentFormat.js';
import { documentWriter } from '../src/lib/documentCompatibility.js';

const source = { id: 's1', kind: 'Book', author: 'Sample', given: 'Alex', year: '2024', title: 'Optics' };
const data = { style: 'APA', variables: [{ id: 'x', name: 'Subject', value: 'Light' }], sources: [source] };
const paragraph = { id: 'p', type: 'paragraph', runs: [
  { text: 'Optics' }, { text: 'Optics', fieldKey: 'v:x', bold: true }, { text: '(Sample 8)', fieldKey: 'c:s1:8' },
] };
const doc = () => normalizeDocumentContent({ tabs: ['a', 'b'].map(id => ({ id, blocks: [paragraph] })), docFields: data });

test('field updates affect bound occurrences across tabs and preserve authored words and formatting', () => {
  const before = doc();
  const updated = updateDocumentFields(before, data);
  assert.equal(before.blocks[0].runs[1].text, 'Optics');
  assert.equal(updated.blocks, updated.tabs[0].blocks);
  for (const tab of updated.tabs) {
    assert.deepEqual(tab.blocks[0].runs, [{ text: 'Optics' }, { text: 'Light', fieldKey: 'v:x', bold: true },
      { text: '(Sample, 2024, p. 8)', fieldKey: 'c:s1:8' }]);
  }
  const detached = updateDocumentFields(updated, documentFields(null));
  assert.deepEqual(detached.blocks[0].runs[1], { text: 'Light', bold: true });
  assert.equal(detached.blocks[0].runs[2].fieldKey, undefined);
  assert.equal(inTextCitation(source, 'Chicago', '8'), '(Sample 2024, 8)');
});

test('reference regeneration is scoped to the current tab and keeps handwritten edits', () => {
  const first = withReferences(doc(), 'References', 'en');
  assert.equal(first.tabs[1].blocks.length, 1);
  assert.equal(first.blocks.length, 3);
  const next = withReferences(first, 'References', 'en');
  assert.equal(next.blocks.length, 3);
  next.blocks[2].runs[0].text = 'My own words';
  const updated = withReferences(next, 'References', 'en');
  assert.deepEqual(updated.blocks.slice(1).map(b => b.runs[0].text), ['References', 'Sample, A. (2024). Optics.', 'My own words']);
});

test('ignore invalid and duplicate definitions, reject unsafe links, escape field content', () => {
  for (const url of ['javascript:alert(1)', 'https://a:b@example.com', 'file:///x']) assert.equal(validSource({ ...source, url }), false);
  assert.deepEqual(documentFields({ docFields: { ...data, sources: [null, source, source, { ...source, id: 's2', title: 2 }] } }), data);
  const html = runsToHtml([{ text: '<script>', fieldKey: 'c:s1:8"><img>' }]);
  assert.doesNotMatch(html, /<(img|script)/);
  assert.match(html, /contenteditable="false"/);
});

const chart = { id: 'chart1', type: 'chart', title: 'Scores', labels: ['A','B'], values: [1,2], sourceSheetId: 'sheet1', sourceRange: 'A1:B2' };
test('older services keep editable table values, drawing data and live links without mutating a document', async () => {
  let attempts = 0;
  const writer = documentWriter({ save: async (id, payload, revision) => {
    assert.equal(revision, 7);
    if (++attempts === 1) throw Object.assign(new Error('Unsupported document block.'), { status: 400 });
    return payload;
  } });
  const original = { tabs: [{ id: 'a', blocks: [chart, { type: 'drawing', id: 'd1' }] }] };
  const encoded = await writer.save('d', original, 7);
  assert.equal(original.tabs[0].blocks[0].type, 'chart');
  const [table] = encoded.tabs[0].blocks;
  assert.deepEqual(table.rows, [['A','1'],['B','2']]);
  table.rows[1][1] = '3';
  const loaded = normalizeDocumentContent(encoded);
  assert.deepEqual(loaded.blocks[0].values, [1,3]);
  assert.equal(loaded.blocks[0].sourceSheetId, 'sheet1');
  assert.equal(loaded.blocks[1].type, 'drawing');
  table.rows[1][1] = 'notes';
  assert.equal(normalizeDocumentContent(encoded).blocks[0].type, 'table');
  await writer.save('d', original, 7);
  assert.equal(attempts, 3);
});

test('no retry for conflicts, access errors, unrelated validation or ambiguous writes', async () => {
  for (const status of [403,409,500,400]) {
    let attempts = 0;
    const reason = Object.assign(new Error(status === 400 ? 'Invalid data.' : 'Unsupported document block.'), { status });
    const writer = documentWriter({ save: async () => { attempts++; throw reason; } });
    await assert.rejects(writer.save('d', { blocks: [chart] }, 1), reason);
    assert.equal(attempts, 1);
  }
});
