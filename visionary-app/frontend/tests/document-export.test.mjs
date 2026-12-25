import test from 'node:test';
import assert from 'node:assert/strict';
import {
  collectDocumentOutline, diffDocumentContent, documentStats, documentToHtml, documentToMarkdown, encodeCommentAnchor, extractFootnotes,
  inlineDiffHtml, markdownToBlocks, normalizeDocumentContent, pageGeometry, paginateDocumentBlocks, parseCommentAnchor, rulerIndentPositions, runsText,
  runsToHtml, runsToMarkdown, sliceRuns, styleBlockType,
} from '../src/lib/documentFormat.js';
import { createStoredZip, documentToDocx, documentToEpub, documentToOdt, documentToRtf } from '../src/lib/documentExport.js';

const paragraph = (id, text, extra = {}) => ({ id, type: 'paragraph', runs: [{ text }], align: 'left', ...extra });

test('documents normalize page color, page numbers, watermark, columns, preferences and named versions safely', () => {
  const doc = normalizeDocumentContent({
    blocks: [paragraph('b1', 'Hello')],
    pageColor: '#FFF8E7', columns: 2, language: 'hi', differentFirstPage: true,
    pageNumberConfig: { enabled: true, position: 'header', align: 'right', showOnFirstPage: false, format: 'I' },
    watermark: { enabled: true, text: 'DRAFT', opacity: 9, rotation: -20, color: '#ABCDEF' },
    docPreferences: { smartQuotes: false }, namedVersions: { 3: 'Reviewed draft', bad: 'nope', 4: '' },
    footnotes: [{ id: 'f1', text: 'A note' }, { bad: true }],
  });
  assert.equal(doc.pageColor, '#fff8e7');
  assert.equal(doc.columns, 2);
  assert.equal(doc.differentFirstPage, true);
  assert.deepEqual(doc.pageNumberConfig, { enabled: true, position: 'header', align: 'right', showOnFirstPage: false, format: 'I' });
  assert.equal(doc.watermark.opacity, 0.5);
  assert.equal(doc.watermark.rotation, -20);
  assert.equal(doc.docPreferences.smartQuotes, false);
  assert.equal(doc.docPreferences.autoCapitalize, true);
  assert.deepEqual(doc.namedVersions, { 3: 'Reviewed draft' });
  assert.deepEqual(doc.footnotes, [{ id: 'f1', text: 'A note' }]);
  assert.equal(doc.orientation, 'portrait');
  assert.equal(doc.pageNumberConfig.enabled, true);
  assert.equal(normalizeDocumentContent({ blocks: [], watermark: { enabled: false, text: 'x' } }).watermark.enabled, false);
  assert.equal(normalizeDocumentContent({ blocks: [], columns: 9 }).columns, 1);
});

test('rich marks round-trip into HTML and Markdown', () => {
  const blocks = [{
    id: 'p', type: 'paragraph', align: 'center', runs: [
      { text: 'Bold ', bold: true }, { text: 'strike', strike: true }, { text: 'x', superscript: true },
      { text: 'y', subscript: true }, { text: 'color', color: '#ff0000', backgroundColor: '#ffff00', fontFamily: 'Georgia', fontSize: 20 },
      { text: ' 🔗', href: 'https://example.test' },
    ],
  }];
  const html = runsToHtml(blocks[0].runs);
  assert.match(html, /<strong>Bold <\/strong>/);
  assert.match(html, /<s>strike<\/s>/);
  assert.match(html, /<sup>x<\/sup>/);
  assert.match(html, /<sub>y<\/sub>/);
  assert.match(html, /color:#ff0000/);
  assert.match(html, /background-color:#ffff00/);
  assert.match(html, /font-family:Georgia/);
  assert.match(html, /font-size:20px/);
  assert.match(html, /<a href="https:\/\/example\.test">/);
  const doc = normalizeDocumentContent({ title: 'Rich', blocks });
  const md = documentToMarkdown(doc);
  assert.match(md, /Bold strike.*color.*🔗/s);
  const full = documentToHtml(doc, 'Rich');
  assert.match(full, /<main>/);
  assert.match(full, /text-align:center/);
});

test('paragraph styles map onto supported document blocks without unsupported block types', () => {
  const title = styleBlockType('title', { id: 'x', type: 'heading1', runs: [{ text: 'One' }] });
  assert.equal(title.type, 'paragraph');
  assert.equal(title.paragraphStyle, 'title');
  assert.equal(title.runs[0].text, 'One');
  const h2 = styleBlockType('heading2', title);
  assert.equal(h2.type, 'heading2');
  assert.equal(h2.paragraphStyle, undefined);
  assert.equal(styleBlockType('heading5', { id: 'y', type: 'paragraph' }).paragraphStyle, 'heading5');
  const outline = collectDocumentOutline([title, { id: 'b', type: 'heading2', runs: [{ text: 'Part' }] }, paragraph('p', 'Body')]);
  assert.equal(outline.length, 2);
  assert.equal(outline[0].level, 'title');
  assert.equal(outline[1].label, 'Part');
});

test('word count, page geometry, pagination, footnotes, and diff summaries are deterministic', () => {
  const content = normalizeDocumentContent({
    paperSize: 'A4', orientation: 'portrait', margins: 'normal',
    blocks: [
      paragraph('p1', 'One two three'),
      { id: 'f', type: 'paragraph', runs: [{ text: 'Hello' }, { text: '1', footnoteId: 'fn1', footnoteText: 'Footnote body.', superscript: true }] },
      { id: 'pb', type: 'pageBreak' },
      paragraph('p2', 'Second page words'),
    ],
  });
  const stats = documentStats(content);
  assert.equal(stats.blocks, 4);
  assert.ok(stats.words >= 7);
  assert.ok(stats.pages >= 2);
  assert.equal(stats.charsNoSpaces, stats.chars - (stats.chars - stats.charsNoSpaces));
  const geometry = pageGeometry(content);
  assert.equal(geometry.width, 794);
  assert.equal(geometry.height, 1123);
  assert.equal(geometry.contentWidth, 794 - 192);
  const legal = pageGeometry({ paperSize: 'Legal', orientation: 'portrait', margins: 'normal' });
  assert.equal(legal.height, 1344);
  assert.equal(pageGeometry({ paperSize: 'A3', orientation: 'landscape', margins: 'narrow' }).width, 1587);
  const indents = rulerIndentPositions(geometry, { left: 24, right: 16, first: -12 });
  assert.equal(indents.contentWidth, 602);
  assert.equal(indents.left, 120);
  assert.equal(indents.first, 108);
  assert.equal(indents.right, 682);
  const pages = paginateDocumentBlocks(content.blocks, content);
  assert.equal(pages.length, 2);
  assert.equal(pages[0].length, 2);
  assert.equal(pages[1][0].id, 'p2');
  assert.deepEqual(extractFootnotes(content.blocks), [{ id: 'fn1', text: 'Footnote body.', blockId: 'f' }]);
  const changed = diffDocumentContent(content, normalizeDocumentContent({ ...content, tabs: undefined, blocks: [...content.blocks.slice(0, 2), paragraph('p2', 'Second page words changed')] }));
  assert.equal(changed.changed, 1);
  assert.equal(changed.removed, 1);
  assert.equal(changed.added, 0);
});

test('comment anchors encode text ranges inside the server block_id limit and parse legacy ids', () => {
  const blockId = '6c979b3e-7801-4b9f-bdcb-55079d130a24';
  const encoded = encodeCommentAnchor(blockId, 4, 20, 'electric   fields\nmidpoint');
  assert.ok(encoded.length <= 120);
  assert.ok(encoded.startsWith('a1~'));
  assert.deepEqual(parseCommentAnchor(encoded), { blockId, start: 4, end: 20, quote: 'electric fields midpoint', ranged: true });
  assert.deepEqual(parseCommentAnchor(blockId), { blockId, start: null, end: null, quote: '', ranged: false });
  assert.equal(encodeCommentAnchor(blockId), blockId);
  assert.equal(parseCommentAnchor(null).blockId, null);
});

test('find and replace supports case-sensitive, whole-word and regex modes while preserving default literal behavior', async () => {
  const { findDocumentText } = await import('../src/lib/documentFormat.js');
  const doc = { tabs: [{ id: 't', title: 'T', blocks: [paragraph('p', 'Cat cat catalog CAT')] }], activeTabId: 't' };
  const whole = findDocumentText(doc, 'cat', 'dog', { wholeWord: true });
  assert.equal(whole.count, 3);
  assert.equal(whole.content.blocks[0].runs[0].text, 'dog dog catalog dog');
  const matched = findDocumentText(doc, 'cat', 'dog', { matchCase: true });
  assert.equal(matched.count, 2);
  assert.equal(matched.content.blocks[0].runs[0].text, 'Cat dog dogalog CAT');
  assert.equal(findDocumentText(doc, '^C.t', 'X', { regex: true }).count, 1);
  assert.equal(findDocumentText(doc, '[', 'X', { regex: true }).count, 0);
});

test('normalizes text width, cover image, column options, link detection and inline suggestions', () => {
  const doc = normalizeDocumentContent({
    blocks: [paragraph('b1', 'Hello')],
    textWidth: 'narrow', columnGap: 500, columnLine: true,
    docPreferences: { detectLinks: false },
    coverImage: { enabled: true, src: 'https://example.test/cover.jpg', alt: 'Cover', height: 999 },
    inlineSuggestions: [
      { id: 's1', blockId: 'b1', originalRuns: [{ text: 'Hello' }], proposedRuns: [{ text: 'Hello world' }], authorUid: 'u1', authorEmail: 'a@example.test' },
      { id: 's1', blockId: 'b1', proposedRuns: [{ text: 'duplicate' }] },
      { id: 'bad', blockId: 'b1', proposedRuns: 'nope' },
      { id: 'bad-source', blockId: 'b1', proposedRuns: [{ text: 'x' }], originalRuns: 'nope' },
    ],
  });
  assert.equal(doc.textWidth, 'narrow');
  assert.equal(normalizeDocumentContent({ blocks: [], textWidth: 'huge' }).textWidth, 'wide');
  assert.equal(doc.columnGap, 96);
  assert.equal(doc.columnLine, true);
  assert.equal(doc.docPreferences.detectLinks, false);
  assert.deepEqual(doc.coverImage, { enabled: true, itemId: null, src: 'https://example.test/cover.jpg', alt: 'Cover', height: 420 });
  assert.equal(normalizeDocumentContent({ blocks: [], coverImage: { enabled: true, src: 'javascript:alert(1)' } }).coverImage.enabled, false);
  assert.equal(doc.inlineSuggestions.length, 1);
  assert.equal(doc.inlineSuggestions[0].proposedRuns[0].text, 'Hello world');
  assert.equal(doc.inlineSuggestions[0].authorUid, 'u1');
});

test('sliceRuns and inlineDiffHtml preserve marks and render tracked changes', () => {
  const runs = [{ text: 'Hello ', bold: true }, { text: 'brave ', italic: true }, { text: 'world', href: 'https://example.test' }];
  const sliced = sliceRuns(runs, 6, 15);
  assert.equal(runsText(sliced), 'brave wor');
  assert.equal(sliced[0].italic, true);
  assert.equal(sliced.at(-1).href, 'https://example.test');
  const insertion = inlineDiffHtml([{ text: 'Hello world' }], [{ text: 'Hello brave world' }]);
  assert.match(insertion, /Hello <ins class="doc-suggestion-ins">brave\s*<\/ins>world/);
  const deletion = inlineDiffHtml([{ text: 'Hello brave world' }], [{ text: 'Hello world' }]);
  assert.match(deletion, /<del class="doc-suggestion-del">brave\s*<\/del>world/);
  assert.equal(inlineDiffHtml([{ text: 'Same' }], [{ text: 'Same' }]), 'Same');
});

test('markdownToBlocks parses headings, inline marks, lists, tables, code and breaks', () => {
  const blocks = markdownToBlocks([
    '# Plan', '', 'Hello **bold** and [link](https://example.test).', '', '- one', '- two', '',
    '- [x] done', '1. first', '', '| A | B |', '| --- | --- |', '| 1 | 2 |', '',
    '```js', 'const x = 1;', '```', '---', '',
  ].join('\n'));
  const types = blocks.map(block => block.type);
  assert.deepEqual(types, ['heading1', 'paragraph', 'bullets', 'checklist', 'numbers', 'table', 'code', 'divider']);
  assert.equal(runsText(blocks[0].runs), 'Plan');
  const marks = blocks[1].runs;
  assert.ok(marks.some(run => run.text === 'bold' && run.bold));
  assert.ok(marks.some(run => run.href === 'https://example.test'));
  assert.deepEqual(blocks[2].items.map(item => item.text), ['one', 'two']);
  assert.equal(blocks[3].items[0].done, true);
  assert.deepEqual(blocks[5].rows, [['A', 'B'], ['1', '2']]);
  assert.equal(blocks[5].headerRow, true);
  assert.equal(blocks[6].language, 'js');
  assert.equal(blocks[6].code, 'const x = 1;');
  const md = runsToMarkdown([{ text: 'Guide', href: 'https://example.test' }, { text: ' and ' }, { text: 'note', footnoteId: 'f1' }]);
  assert.match(md, /\[Guide\]\(https:\/\/example\.test\)/);
  assert.match(md, /\[\^f1\]/);
});

test('pagination honors column, section, page-break-before and keep-with-next rules', () => {
  const blocks = [
    paragraph('p1', 'First page'),
    { id: 'c1', type: 'pageBreak', breakType: 'column' },
    paragraph('p2', 'Still first page'),
    { id: 'c2', type: 'pageBreak', breakType: 'section-continuous' },
    paragraph('p3', 'Also first page'),
    { id: 's1', type: 'pageBreak' },
    paragraph('p4', 'Second page'),
    paragraph('p5', 'Third page due to break before', { pageBreakBefore: true }),
  ];
  const pages = paginateDocumentBlocks(blocks, { paperSize: 'A4', orientation: 'portrait', margins: 'normal' });
  assert.equal(pages.length, 3);
  assert.ok(pages[0].some(block => block.id === 'c1'));
  assert.ok(pages[0].some(block => block.id === 'c2'));
  assert.ok(pages[1].some(block => block.id === 'p4'));
  assert.ok(pages[2].some(block => block.id === 'p5'));
  const html = documentToHtml(normalizeDocumentContent({
    blocks: [blocks[1], paragraph('sc', 'Caps', { smallCaps: true, border: true, borderWidth: 3, borderStyle: 'dashed', borderColor: '#ff0000' })],
    coverImage: { enabled: true, src: 'https://example.test/cover.jpg', alt: 'Cover' },
  }), 'Test');
  assert.match(html, /data-break="column"/);
  assert.match(html, /font-variant:small-caps/);
  assert.match(html, /border:3px dashed #ff0000/);
  assert.match(html, /class="cover"/);
});

test('exports produce valid ZIP packages for DOCX, ODT and EPUB and readable RTF', () => {
  const content = normalizeDocumentContent({
    title: 'Physics <Report>', header: 'Class notes', footer: 'Visionary', pageNumberConfig: { enabled: true },
    blocks: [
      paragraph('p1', 'Hello world with **bold** text — Café'),
      { id: 'h', type: 'paragraph', paragraphStyle: 'title', runs: [{ text: 'Physics Report', bold: true }] },
      { id: 't', type: 'table', headerRow: true, rows: [['Name', 'Value'], ['Mass', '5 kg']] },
      { id: 'pb', type: 'pageBreak' },
      { id: 'list', type: 'bullets', items: [{ text: 'Alpha', done: false }, { text: 'Beta', done: true }] },
      { id: 'link', type: 'paragraph', runs: [{ text: 'Guide', href: 'https://example.test' }] },
    ],
  });
  const zip = createStoredZip([{ name: 'a.txt', data: 'hello' }, { name: 'b.bin', data: new Uint8Array([1, 2, 3]) }]);
  assert.equal(zip[0], 0x50); assert.equal(zip[1], 0x4b); assert.equal(zip[2], 0x03); assert.equal(zip[3], 0x04);
  for (const [name, bytes] of [['docx', documentToDocx(content, 'Physics Report')], ['odt', documentToOdt(content, 'Physics Report')], ['epub', documentToEpub(content, 'Physics Report')]]) {
    assert.ok(bytes.length > 500, `${name} package has content`);
    assert.equal(bytes[0], 0x50); assert.equal(bytes[1], 0x4b);
    const text = new TextDecoder().decode(bytes);
    assert.ok(text.includes(name === 'docx' ? '[Content_Types].xml' : 'mimetype'), `${name} has package table of contents`);
  }
  const docxText = new TextDecoder().decode(documentToDocx(content, 'Physics Report'));
  assert.ok(docxText.includes('word/document.xml'));
  assert.ok(docxText.includes('Hello world'));
  assert.ok(docxText.includes('Physics Report'));
  assert.ok(docxText.includes('Mass'));
  assert.ok(docxText.includes('w:type="page"'));
  assert.ok(docxText.includes('word/header1.xml'));
  assert.ok(docxText.includes('https://example.test'));
  const odtText = new TextDecoder().decode(documentToOdt(content, 'Physics Report'));
  assert.ok(odtText.includes('application/vnd.oasis.opendocument.text'));
  assert.ok(odtText.includes('office:text'));
  assert.ok(odtText.includes('Hello world'));
  const epubText = new TextDecoder().decode(documentToEpub(content, 'Physics Report'));
  assert.ok(epubText.includes('application/epub+zip'));
  assert.ok(epubText.includes('chapter.xhtml'));
  const rtf = documentToRtf(content, 'Physics Report');
  assert.ok(rtf.startsWith('{\\rtf1'));
  assert.ok(rtf.includes('Hello world'));
  assert.ok(rtf.includes('\\page'));
  assert.ok(rtf.includes('\\u'));
});
