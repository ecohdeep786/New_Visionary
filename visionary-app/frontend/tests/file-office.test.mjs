import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { createStoredZip, crc32 } from '../src/lib/workspaceFilesZip.js';
import { officeArchive } from '../src/lib/officePreviewArchive.js';
import { officePreviewType, prepareOfficePreview } from '../src/lib/officePreviewClient.js';
import { readOfficePreview } from '../src/lib/officePreview.js';
import { fileTypeFor } from '../src/services/workspaceFilesClient.js';

const bytes = text => new TextEncoder().encode(text);
const zip = parts => createStoredZip(Object.entries(parts).map(([name, value]) => ({ name, bytes: typeof value === 'string' ? bytes(value) : value })));
const ns = 'http://schemas.openxmlformats.org/';
const relationship = ns + 'officeDocument/2006/relationships';
const links = rows => '<Relationships xmlns="' + ns + 'package/2006/relationships">' +
  rows.map(([id, kind, target, mode = 'Internal']) => '<Relationship Id="' + id + '" Type="' + relationship +
    '/' + kind + '" Target="' + target + '" TargetMode="' + mode + '"/>').join('') + '</Relationships>';
function bundle(path, type, body, extra = {}, overrides = {}) {
  const parts = { [path]: type + '.main', ...overrides };
  return {
    '[Content_Types].xml': '<Types xmlns="' + ns + 'package/2006/content-types">' +
      Object.entries(parts).map(([name, kind]) => '<Override PartName="/' + name +
        '" ContentType="application/vnd.openxmlformats-officedocument.' + kind + '+xml"/>').join('') + '</Types>',
    '_rels/.rels': links([['doc', 'officeDocument', path]]), [path]: body, ...extra,
  };
}

const word = inner => bundle('word/document.xml', 'wordprocessingml.document',
  '<w:document xmlns:w="' + ns + 'wordprocessingml/2006/main"><w:body>' + inner + '</w:body></w:document>');

test('DOCX keeps headings, inert text, tables, Unicode and page orientation without exposing tracked deletions or hidden runs', async () => {
  const source = word('<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:rPr><w:b/></w:rPr>' +
    '<w:t>गणित &amp; বিজ্ঞান</w:t></w:r><w:r><w:rPr><w:vanish/></w:rPr><w:t>hidden</w:t></w:r></w:p>' +
    '<w:del><w:p><w:r><w:t>removed</w:t></w:r></w:p></w:del>' +
    '<w:tbl><w:tr><w:tc><w:p><w:hyperlink><w:r><w:t>&lt;img/&gt;</w:t></w:r></w:hyperlink></w:p></w:tc></w:tr></w:tbl>' +
    '<w:sectPr><w:pgSz w:w="1200" w:h="800"/></w:sectPr>');
  source['word/_rels/document.xml.rels'] = links([['link', 'hyperlink', 'https://example.invalid/', 'External']]);
  const doc = await readOfficePreview(zip(source), 'docx');
  const [title, table] = doc.pages[0].blocks;
  assert.equal(doc.ratio, 1.5);
  assert.equal(title.heading, 1);
  assert.equal(title.runs[0].bold, true);
  assert.equal(title.runs[0].text, 'गणित & বিজ্ঞান');
  assert.equal(table.rows[0][0][0].runs[0].text, '<img/>');
  assert.doesNotMatch(JSON.stringify(doc), /hidden|removed|example\.invalid/);
});

test('XLSX uses workbook order, visible coordinates and cached values. It never evaluates formulas', async () => {
  const xmlns = ' xmlns="' + ns + 'spreadsheetml/2006/main" xmlns:r="' + relationship + '"';
  const workbook = '<workbook' + xmlns + '><sheets><sheet name="Grades" r:id="r2"/><sheet name="Secret" state="veryHidden" r:id="r3"/></sheets></workbook>';
  const source = bundle('xl/workbook.xml', 'spreadsheetml.sheet', workbook, {
    'xl/_rels/workbook.xml.rels': links([['r2', 'worksheet', '/xl/worksheets/sheet2.xml'], ['r1', 'sharedStrings', 'sharedStrings.xml'], ['r4', 'styles', 'styles.xml']]),
    'xl/worksheets/sheet2.xml': '<worksheet' + xmlns + '><cols><col min="2" max="2" hidden="1"/></cols><sheetData>' +
      '<row r="2"><c r="A2" t="s"><v>0</v></c><c r="B2"><v>private</v></c><c r="D2" t="inlineStr"><is><t>Score</t></is></c></row>' +
      '<row r="3" hidden="true"><c r="A3"><v>hidden</v></c></row>' +
      '<row r="4"><c r="A4" s="1"><v>1</v></c><c r="D4"><f>SUM(D5:D8)</f><v>93</v></c><c r="AA4"><f>UNSAFE()</f></c></row></sheetData></worksheet>',
    'xl/sharedStrings.xml': '<sst' + xmlns + '><si><r><t>Term </t></r><r><t>1</t></r></si></sst>',
    'xl/styles.xml': '<styleSheet' + xmlns + '><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs></styleSheet>',
  }, {
    'xl/worksheets/sheet2.xml': 'spreadsheetml.worksheet', 'xl/sharedStrings.xml': 'spreadsheetml.sharedStrings',
    'xl/styles.xml': 'spreadsheetml.styles',
  });
  const value = await readOfficePreview(zip(source), 'xlsx');
  const sheet = value.pages[0];
  assert.equal(sheet.name, 'Grades');
  assert.deepEqual(sheet.columns.map(c => c.label), ['A', 'D', 'AA']);
  assert.deepEqual(sheet.rows.map(r => r.number), [2, 4]);
  assert.equal(sheet.rows[0].cells[1].text, 'Term 1');
  assert.equal(sheet.rows[0].cells[4].text, 'Score');
  assert.equal(sheet.rows[1].cells[1].text, '1900-01-01');
  assert.equal(sheet.rows[1].cells[4].text, '93');
  assert.equal(sheet.rows[1].cells[27].uncached, true);
  assert.doesNotMatch(JSON.stringify(value), /Secret|private|hidden|SUM|UNSAFE/);
  source['xl/_rels/workbook.xml.rels'] = links([['r2', 'worksheet', 'https://example.invalid/sheet2.xml', 'External']]);
  await assert.rejects(readOfficePreview(zip(source), 'xlsx'));
});

test('PPTX follows visible presentation order, aspect ratio and embedded raster media without speaker notes', async () => {
  const xmlns = ' xmlns:p="' + ns + 'presentationml/2006/main" xmlns:a="' + ns + 'drawingml/2006/main" xmlns:r="' + relationship + '"';
  const body = '<p:presentation' + xmlns + '><p:sldIdLst><p:sldId r:id="r2"/><p:sldId r:id="r1"/><p:sldId r:id="r3"/></p:sldIdLst><p:sldSz cx="1200" cy="900"/></p:presentation>';
  const slide = (title, hidden = '1') => '<p:sld' + xmlns + ' show="' + hidden + '"><p:cSld><p:spTree>' +
    '<p:sp><p:nvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr>' +
    '<p:txBody><a:p><a:r><a:t>' + title + '</a:t></a:r></a:p></p:txBody></p:sp>' +
    '<p:pic><p:blipFill><a:blip r:embed="logo"/></p:blipFill></p:pic></p:spTree></p:cSld></p:sld>';
  const source = bundle('ppt/presentation.xml', 'presentationml.presentation', body, {
    'ppt/_rels/presentation.xml.rels': links([1, 2, 3].map(n => ['r' + n, 'slide', 'slides/slide' + n + '.xml'])),
    'ppt/slides/slide1.xml': slide('Final'), 'ppt/slides/slide2.xml': slide('Start'), 'ppt/slides/slide3.xml': slide('Hidden', '0'),
    'ppt/slides/_rels/slide2.xml.rels': links([['logo', 'image', '../media/slide.png']]),
    'ppt/notesSlides/notesSlide2.xml': 'Private note',
    'ppt/media/slide.png': Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIW2NgYGD4DwABBAEAHnOcQAAAAABJRU5ErkJggg==', 'base64'),
  }, Object.fromEntries([1, 2, 3].map(n => ['ppt/slides/slide' + n + '.xml', 'presentationml.slide'])));
  const slides = await readOfficePreview(zip(source), 'pptx');
  assert.equal(slides.ratio, 4 / 3);
  assert.deepEqual(slides.pages.map(p => p.blocks[0].runs[0].text), ['Start', 'Final']);
  assert.equal(slides.pages[0].blocks[1].image.blob.type, 'image/png');
  assert.equal(slides.pages[0].blocks[1].image.width, 1);
  assert.doesNotMatch(JSON.stringify(slides), /Private note|Hidden/);
});

test('Office preview rejects mismatched MIME, extensions and revision sizes before constructing a worker', async () => {
  const item = { kind: 'file', name: 'कक्षा.DOCX', mimeType: fileTypeFor('file.docx'), sizeBytes: 32 };
  assert.equal(officePreviewType(item), 'docx');
  for (const invalid of [{ kind: 'folder' }, { name: 'a.docm' }, { name: 'a.xlsx' }, { mimeType: 'application/zip' }, { sizeBytes: 26 * 1024 * 1024 }]) {
    assert.equal(officePreviewType({ ...item, ...invalid }), null);
  }
  const controller = new AbortController();
  await assert.rejects(prepareOfficePreview(item, new Blob(['abc'], { type: item.mimeType }), controller.signal), /revision/);
  controller.abort();
  await assert.rejects(prepareOfficePreview(item, new Blob(['abc']), controller.signal), { name: 'AbortError' });
});

test('Malformed XML, DTDs, macro parts, duplicate names, traversal and disguised Office packages fail closed', async () => {
  const parts = word('<w:p/>');
  await assert.rejects(readOfficePreview(zip(parts), 'xlsx'));
  for (const path of ['../doc.xml', 'word/../file.xml', 'word\\file.xml', 'WORD/document.xml', 'word/vbaProject.bin', 'word/embeddings/a.bin']) {
    await assert.rejects(readOfficePreview(zip({ ...parts, [path]: 'content' }), 'docx'));
  }
  for (const xml of ['<!DOCTYPE foo>', '<!ENTITY bad "test">', '<?xml-stylesheet href="file.xml"?>', '<broken>', '<w:p>'.repeat(81) + '</w:p>'.repeat(81)]) {
    await assert.rejects(readOfficePreview(zip(word(xml)), 'docx'));
  }
  const malicious = zip({ ...parts, '_rels/.rels': links([['doc', 'officeDocument', '../../word/document.xml']]) });
  await assert.rejects(readOfficePreview(malicious, 'docx'));
});

test('DEFLATE validates streamed output against declared sizes and CRC', async () => {
  const raw = bytes('Alphabet '.repeat(200));
  const compressed = deflateRawSync(raw);
  const data = new Uint8Array(await createStoredZip([{ name: 'part.xml', bytes: compressed }]).arrayBuffer());
  const view = new DataView(data.buffer);
  const index = view.getUint32(data.length - 6, true);
  const pack = (length, checksum = crc32(raw)) => {
    for (const [method, crc, size] of [[8, 14, 22], [index + 10, index + 16, index + 24]]) {
      view.setUint16(method, 8, true);
      view.setUint32(crc, checksum, true);
      view.setUint32(size, length, true);
    }
    return new Blob([data]);
  };
  const entry = async blob => (await officeArchive(blob)).read('part.xml');
  assert.deepEqual(await entry(pack(raw.length)), raw);
  await assert.rejects(entry(pack(raw.length - 1)));
  await assert.rejects(entry(pack(raw.length + 1)));
  await assert.rejects(entry(pack(raw.length, 0)));
  await assert.rejects(entry(pack(7 * 1024 * 1024)));
});

test('changing scopes discards the preview worker and late results cannot reopen a stale document', async () => {
  const original = globalThis.Worker;
  const jobs = [];
  globalThis.Worker = class {
    postMessage(message) { jobs.push(this); this.message = message; }
    terminate() { this.stopped = true; }
  };
  try {
    const blob = zip(word('<w:p/>')).slice(0, undefined, fileTypeFor('file.docx'));
    const item = { name: 'file.docx', kind: 'file', sizeBytes: blob.size, mimeType: blob.type };
    const controller = new AbortController();
    const first = prepareOfficePreview(item, blob, controller.signal);
    assert.deepEqual(Object.keys(jobs[0].message).sort(), ['blob', 'format']);
    controller.abort();
    jobs[0].onmessage({ data: { format: 'docx', pages: [{ blocks: [] }] } });
    await assert.rejects(first, { name: 'AbortError' });
    assert.ok(jobs[0].stopped);
    const second = prepareOfficePreview(item, blob, new AbortController().signal);
    jobs[1].onmessage({ data: { format: 'docx', pages: [{ blocks: [] }] } });
    assert.equal((await second).format, 'docx');
    assert.ok(jobs[1].stopped);
  } finally {
    if (original === undefined) delete globalThis.Worker;
    else globalThis.Worker = original;
  }
});

test('Office surfaces share the scoped viewer and send no file content to external viewers', () => {
  const read = file => readFileSync(new URL('../src/' + file, import.meta.url), 'utf8');
  const page = read('pages/dashboard/WorkspaceFiles.jsx');
  assert.equal(page.match(/<FileOffice key=\{preview\.key\}/g)?.length, 2);
  assert.match(page, /prepareOfficePreview\(detail, blob, controller\.signal\)/);
  const viewer = read('components/dashboard/FileOffice.jsx');
  assert.match(viewer, /URL\.revokeObjectURL/);
  assert.match(viewer, /scope="row"/);
  for (const source of [viewer, read('lib/officePreview.js'), read('lib/officePreview.worker.js'), read('lib/officePreviewXml.js')]) {
    assert.doesNotMatch(source, /dangerouslySetInnerHTML|<iframe|fetch\(|eval\(|innerHTML|new Function\(/);
  }
});
