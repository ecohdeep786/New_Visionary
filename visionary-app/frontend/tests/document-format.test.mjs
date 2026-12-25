import test from 'node:test';
import assert from 'node:assert/strict';
import {
  activeDocumentTab, blockLabel, blockPlainText, cloneBlock, contentWithActiveBlocks, documentToHtml, documentToMarkdown, documentToPlainText, findDocumentText,
  isDocumentBlank, newBlock, normalizeDocumentContent, parseImportedDocument, runsText, textRuns,
} from '../src/lib/documentFormat.js';

const paragraph = (id, text) => ({ id, type: 'paragraph', runs: [{ text }], align: 'left' });

test('documents normalize into tabs with active blocks and page setup defaults', () => {
  const normalized = normalizeDocumentContent({ title: 'Draft', blocks: [paragraph('b1', 'Hello')] });
  assert.equal(normalized.title, 'Draft');
  assert.equal(normalized.tabs.length, 1);
  assert.equal(normalized.tabs[0].blocks[0].id, 'b1');
  assert.equal(normalized.blocks[0].id, 'b1');
  assert.equal(normalized.pageless, false);
  assert.equal(normalized.orientation, 'portrait');
  assert.equal(normalized.paperSize, 'A4');
  assert.equal(normalized.margins, 'normal');
  assert.deepEqual(normalized.reusableBlocks, []);

  const multi = normalizeDocumentContent({
    tabs: [
      { id: 'tab-1', title: 'One', blocks: [paragraph('b1', 'First')] },
      { id: 'tab-2', title: 'Two', blocks: [paragraph('b2', 'Second')] },
    ],
    activeTabId: 'tab-2', pageless: true, orientation: 'landscape', paperSize: 'Letter', margins: 'wide', header: 'Header', footer: 'Footer',
  });
  assert.equal(multi.activeTabId, 'tab-2');
  assert.equal(activeDocumentTab(multi).title, 'Two');
  assert.equal(multi.blocks[0].id, 'b2');
  assert.equal(multi.pageless, true);
  assert.equal(multi.orientation, 'landscape');
  assert.equal(multi.paperSize, 'Letter');
  assert.equal(multi.margins, 'wide');

  const fallback = normalizeDocumentContent({ tabs: [{ id: 'tab-1', title: 'One', blocks: [] }], activeTabId: 'missing' });
  assert.equal(fallback.activeTabId, 'tab-1');

  const updated = contentWithActiveBlocks(multi, [paragraph('b3', 'Updated')]);
  assert.equal(updated.tabs[1].blocks[0].id, 'b3');
  assert.equal(updated.tabs[0].blocks[0].id, 'b1');
  assert.equal(updated.blocks[0].id, 'b3');
});

test('block helpers build, clone, label and blank-check every document block type', () => {
  for (const type of ['paragraph', 'heading1', 'heading2', 'heading3', 'bullets', 'numbers', 'checklist', 'table', 'image', 'math', 'divider', 'pageBreak', 'code', 'chips', 'bookmark', 'signature']) {
    const block = newBlock(type);
    assert.equal(block.type, type);
    assert.ok(block.id);
  }
  assert.deepEqual(runsText(textRuns('Line one\nLine two')), 'Line one\nLine two');
  assert.equal(blockPlainText({ type: 'code', code: 'const x = 1;' }), 'const x = 1;');
  assert.equal(blockPlainText({ type: 'chips', chips: [{ label: 'Priya' }, { label: 'Due Friday' }] }), 'Priya · Due Friday');
  assert.match(blockPlainText({ type: 'bookmark', title: 'Reference', url: 'https://example.test', description: 'Notes' }), /Reference/);
  assert.match(blockPlainText({ type: 'signature', signer: 'A. Teacher', role: 'Reviewer', date: '2026-12-21', note: 'Reviewed' }), /A\. Teacher/);
  assert.equal(blockPlainText({ type: 'table', rows: [['A', 'B'], ['1', '2']] }), 'A B 1 2');
  assert.equal(blockLabel({ type: 'paragraph', runs: [{ text: 'x'.repeat(120) }] }, 20).length, 20);

  const source = { id: 'block-1', type: 'chips', chips: [{ id: 'chip-1', kind: 'date', label: 'Today' }] };
  const copy = cloneBlock(source);
  assert.notEqual(copy.id, source.id);
  assert.notEqual(copy.chips[0].id, source.chips[0].id);
  assert.equal(copy.chips[0].label, 'Today');
  assert.equal(source.chips[0].label, 'Today');

  assert.equal(isDocumentBlank({ blocks: [] }), true);
  assert.equal(isDocumentBlank({ blocks: [paragraph('b1', '   ')] }), true);
  assert.equal(isDocumentBlank({ blocks: [paragraph('b1', 'Text')] }), false);
  assert.equal(isDocumentBlank({ tabs: [{ id: 't1', title: 'One', blocks: [paragraph('b1', 'Text')] }], activeTabId: 't1' }), false);
});

test('documents export plain text, Markdown and safe standalone HTML across tabs and rich blocks', () => {
  const blocks = [
    { id: 'h1', type: 'heading1', runs: [{ text: 'Physics <script>alert(1)</script>' }], align: 'left' },
    { id: 'p1', type: 'paragraph', runs: [{ text: 'Bold', bold: true }, { text: ' and ' }, { text: 'link', href: 'https://example.test' }], align: 'left' },
    { id: 'l1', type: 'bullets', items: [{ text: 'Alpha', done: false }, { text: 'Beta', done: true }] },
    { id: 'n1', type: 'numbers', items: [{ text: 'First', done: false }] },
    { id: 'c1', type: 'checklist', items: [{ text: 'Done', done: true }, { text: 'Open', done: false }] },
    { id: 't1', type: 'table', rows: [['Quantity', 'Unit'], ['5', 'N']] },
    { id: 'code', type: 'code', language: 'javascript', code: 'const x = 1 < 2;' },
    { id: 'chips', type: 'chips', chips: [{ id: 'c', kind: 'date', label: '21 Dec 2026', detail: 'Date' }] },
    { id: 'bookmark', type: 'bookmark', url: 'https://example.test/guide', title: 'Guide', description: 'Read this' },
    { id: 'sig', type: 'signature', signer: 'A. Teacher', role: 'Reviewer', date: '2026-12-21', note: 'Reviewed' },
    { id: 'math', type: 'math', text: 'E = mc^2' },
    { id: 'div', type: 'divider' },
    { id: 'img', type: 'image', itemId: '00000000-0000-4000-8000-000000000000', caption: 'Diagram' },
  ];
  const content = normalizeDocumentContent({
    title: 'Physics',
    tabs: [
      { id: 't1', title: 'Report', blocks },
      { id: 't2', title: 'Appendix', blocks: [paragraph('p2', 'Extra notes')] },
    ],
    activeTabId: 't1', pageless: true,
  });
  const markdown = documentToMarkdown(content);
  assert.match(markdown, /^# Report/m);
  assert.match(markdown, /^# Appendix/m);
  assert.match(markdown, /# Physics <script>alert\(1\)<\/script>/);
  assert.match(markdown, /- Alpha/);
  assert.match(markdown, /1\. First/);
  assert.match(markdown, /- \[x\] Done/);
  assert.match(markdown, /\| Quantity \| Unit \|/);
  assert.match(markdown, /```javascript\nconst x = 1 < 2;\n```/);
  assert.match(markdown, /\[Guide\]\(https:\/\/example\.test\/guide\)/);
  assert.match(markdown, /Signed: A\. Teacher/);
  assert.match(markdown, /\$\$ E = mc\^2 \$\$/);
  assert.match(markdown, /!\[Diagram\]\(files:/);

  const plain = documentToPlainText(content);
  assert.match(plain, /# Report/);
  assert.match(plain, /Extra notes/);
  assert.match(plain, /const x = 1 < 2;/);

  const html = documentToHtml(content, 'Physics <Doc>');
  assert.match(html, /^<!doctype html>/);
  assert.match(html, /<title>Physics &lt;Doc&gt;<\/title>/);
  assert.match(html, /<h1>Physics &lt;script&gt;alert\(1\)&lt;\/script&gt;<\/h1>/);
  assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/);
  assert.match(html, /<strong>Bold<\/strong>/);
  assert.match(html, /<a href="https:\/\/example\.test">link<\/a>/);
  assert.match(html, /<table>/);
  assert.match(html, /<pre><code>const x = 1 &lt; 2;<\/code><\/pre>/);
  assert.match(html, /<section><h1>Appendix<\/h1>/);
});

test('imported text and Markdown become editable document blocks', () => {
  const raw = [
    '# Forces',
    '',
    'A short **intro** paragraph that wraps',
    'onto a second line.',
    '',
    '- Alpha',
    '- Beta',
    '',
    '1. First',
    '2. Second',
    '',
    '- [x] Done task',
    '- [ ] Open task',
    '',
    '```python',
    'print("hi")',
    '```',
    '',
    '| Name | Value |',
    '| --- | --- |',
    '| Mass | 5 kg |',
    '',
    '---',
    '',
    '## Closing',
  ].join('\n');
  const parsed = parseImportedDocument('My Lesson Notes.md', raw);
  assert.equal(parsed.title, 'My Lesson Notes');
  assert.equal(parsed.tabs.length, 1);
  const blocks = parsed.blocks;
  assert.equal(blocks[0].type, 'heading1');
  assert.equal(runsText(blocks[0].runs), 'Forces');
  const intro = blocks.find(block => block.type === 'paragraph');
  assert.match(runsText(intro.runs), /wraps onto a second line\./);
  assert.equal(blocks.find(block => block.type === 'bullets').items.length, 2);
  assert.equal(blocks.find(block => block.type === 'numbers').items[1].text, 'Second');
  const checklist = blocks.find(block => block.type === 'checklist');
  assert.deepEqual(checklist.items.map(item => item.done), [true, false]);
  const code = blocks.find(block => block.type === 'code');
  assert.equal(code.language, 'python');
  assert.equal(code.code, 'print("hi")');
  const table = blocks.find(block => block.type === 'table');
  assert.deepEqual(table.rows, [['Name', 'Value'], ['Mass', '5 kg']]);
  assert.ok(blocks.some(block => block.type === 'divider'));
  assert.equal(blocks[blocks.length - 1].type, 'heading2');

  const empty = parseImportedDocument('Empty', '');
  assert.equal(empty.blocks.length, 1);
  assert.equal(empty.blocks[0].type, 'paragraph');
  assert.equal(parseImportedDocument('x'.repeat(400) + '.txt', 'Body').title.length, 180);
});

test('document find counts and replaces the same literal text across tabs, blocks and formatting runs', () => {
  const blocks = [
    { ...paragraph('p'), runs: [{ text: 'Start ca', bold: true }, { text: 't. CAT. end', italic: true }] },
    { id: 'l', type: 'checklist', items: [{ text: 'Cat.', done: true }] },
    { id: 't', type: 'table', rows: [['cat.', 'cats']] },
  ];
  const extra = [
    { id: 'c', type: 'code', code: 'cat.' },
    { id: 'm', type: 'math', text: 'Cat.' },
    { id: 'b', type: 'bookmark', title: 'CAT.', url: 'https://cat.com' },
  ];
  const document = { tabs: [{ id: 'a', blocks }, { id: 'b', blocks: extra }], activeTabId: 'b', blocks: extra };
  const found = findDocumentText(document, 'cat.');
  assert.equal(found.count, 7);
  assert.equal(found.matches.size, 6);
  assert.equal(found.content, document);
  const next = findDocumentText(document, 'cat.', '$&');
  assert.equal(next.count, found.count);
  assert.deepEqual(next.content.tabs[0].blocks[0].runs, [{ text: 'Start $&', bold: true }, { text: ' $& end', italic: true }]);
  assert.deepEqual(next.content.tabs[0].blocks[1].items, [{ text: '$&', done: true }]);
  assert.deepEqual(next.content.tabs[0].blocks[2].rows, [['$&','cats']]);
  assert.equal(next.content.blocks[0].code, '$&');
  assert.equal(next.content.blocks[2].url, 'https://cat.com');
  assert.equal(findDocumentText(next.content, 'cat.').count, 0);
  assert.equal(findDocumentText(document, '').count, 0);
  assert.equal(findDocumentText(document, 'cat.').count, 7);
});
