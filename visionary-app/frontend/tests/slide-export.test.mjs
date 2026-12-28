import test from 'node:test';
import assert from 'node:assert/strict';
import { SaxesParser } from 'saxes';
import {
  buildSlideOdp, buildSlidePdf, buildSlidePptx, buildSlideSvgSlides, buildSlideTextExport, createStoredZip, renderSlideDeckRaster, slideExportMime,
} from '../src/lib/slideExport.js';
import { SLIDE_TEMPLATES, createTemplateDeck } from '../src/lib/slideFormat.js';

function readZip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const entries = [];
  let offset = 0;
  while (offset + 30 <= bytes.length && view.getUint32(offset, true) === 0x04034b50) {
    const method = view.getUint16(offset + 8, true);
    const compressedSize = view.getUint32(offset + 18, true);
    const uncompressedSize = view.getUint32(offset + 22, true);
    const nameLength = view.getUint16(offset + 26, true);
    const extraLength = view.getUint16(offset + 28, true);
    const name = new TextDecoder().decode(bytes.slice(offset + 30, offset + 30 + nameLength));
    const start = offset + 30 + nameLength + extraLength;
    const data = bytes.slice(start, start + compressedSize);
    entries.push({ name, data, method, compressedSize, uncompressedSize });
    offset = start + compressedSize;
  }
  return entries;
}
function decode(bytes) { return new TextDecoder().decode(bytes); }
function assertXmlWellFormed(label, text) {
  const parser = new SaxesParser();
  const problems = [];
  parser.on('error', error => problems.push(error.message));
  try { parser.write(text).close(); } catch (error) { problems.push(error.message); }
  assert.deepEqual(problems, [], `${label} XML is well formed`);
}
function assertZipXml(label, entries) {
  for (const entry of entries) {
    const text = decode(entry.data);
    if (entry.name.endsWith('.xml') || entry.name.endsWith('.rels')) assertXmlWellFormed(`${label}:${entry.name}`, text);
    if (entry.name.endsWith('.svg')) assertXmlWellFormed(`${label}:${entry.name}`, text);
  }
}

const deck = {
  title: 'QA Deck <2026>',
  slideNumbers: true,
  theme: { id: 'light' },
  slides: [
    {
      id: 's1', background: '#f8fafd', notes: 'Speaker notes & reminders', elements: [
        { id: 't1', type: 'text', x: 80, y: 60, w: 900, h: 120, text: 'Hello & <world>', size: 44, weight: 700, color: '#1d1d1f', list: 'bullet', listStyle: 'square', baseline: 'super', autofit: 'shrink' },
        { id: 'sh1', type: 'shape', shape: 'rect', shapeVariant: 'cloud', x: 100, y: 200, w: 220, h: 160, fill: '#0071e3', borderColor: '#000000', borderWidth: 2 },
        { id: 'l1', type: 'shape', shape: 'line', x: 380, y: 280, w: 260, h: 80, fill: '#e11d48', borderColor: '#e11d48', borderWidth: 4, lineStyle: 'dashed', startArrow: 'circle', endArrow: 'triangle' },
        { id: 'img1', type: 'image', x: 760, y: 60, w: 220, h: 160, src: 'https://example.com/photo.png', alt: 'Sample photo' },
        { id: 'v1', type: 'image', mediaKind: 'video', x: 760, y: 260, w: 280, h: 160, src: 'https://youtu.be/dQw4w9WgXcQ', alt: 'Demo video' },
        { id: 'a1', type: 'image', mediaKind: 'audio', x: 720, y: 450, w: 300, h: 80, src: 'https://cdn.example.com/tone.mp3', alt: 'Tone' },
        { id: 'ch1', type: 'chart', chartType: 'bar', x: 80, y: 420, w: 300, h: 180, labels: 'A,B', values: '3,7', title: 'Split', fill: '#0071e3' },
        {
          id: 'tb1', type: 'table', rows: 3, cols: 3, header: true, x: 430, y: 420, w: 280, h: 160,
          cells: ['Merged', '', 'C', '1', '2', '3', '4', '5', '6'], merges: [{ r: 0, c: 0, rs: 1, cs: 2 }],
          fill: '#ffffff', headerFill: '#1d1d1f', color: '#1d1d1f', borderColor: '#999999', borderWidth: 2,
          cellStyles: { '1:0': { fill: '#ff0000', color: '#ffffff', bold: true } },
        },
      ],
    },
    {
      id: 's2', hidden: true, background: '#ffffff', notes: 'Hidden slide notes', elements: [
        { id: 't2', type: 'text', x: 80, y: 80, w: 500, h: 120, text: 'Hidden slide content', size: 32, weight: 500, color: '#111111' },
      ],
    },
  ],
};

test('stored ZIP writer builds readable entries and raster export requires a browser canvas', async () => {
  const zip = createStoredZip([{ name: 'a.txt', data: 'alpha' }, { name: 'b.bin', data: new Uint8Array([1, 2, 3]) }]);
  const entries = readZip(zip);
  assert.deepEqual(entries.map(entry => entry.name), ['a.txt', 'b.bin']);
  assert.equal(entries.every(entry => entry.method === 0), true);
  assert.equal(decode(entries[0].data), 'alpha');
  assert.deepEqual([...entries[1].data], [1, 2, 3]);
  await assert.rejects(() => renderSlideDeckRaster(deck, 'png'), /browser canvas/i);
  assert.equal(slideExportMime.pptx, 'application/vnd.openxmlformats-officedocument.presentationml.presentation');
  assert.equal(slideExportMime.odp, 'application/vnd.oasis.opendocument.presentation');
});

test('PPTX export is a valid OOXML package with slides, shapes, tables, media, notes, backgrounds and hidden slides', () => {
  const bytes = buildSlidePptx(deck);
  assert.equal(bytes[0], 0x50); assert.equal(bytes[1], 0x4b);
  const entries = readZip(bytes);
  const files = new Map(entries.map(entry => [entry.name, decode(entry.data)]));
  for (const name of [
    '[Content_Types].xml', '_rels/.rels', 'docProps/core.xml', 'docProps/app.xml', 'ppt/presentation.xml', 'ppt/_rels/presentation.xml.rels',
    'ppt/slides/slide1.xml', 'ppt/slides/slide2.xml', 'ppt/slides/_rels/slide1.xml.rels', 'ppt/slides/_rels/slide2.xml.rels',
    'ppt/slideMasters/slideMaster1.xml', 'ppt/slideLayouts/slideLayout1.xml', 'ppt/theme/theme1.xml',
    'ppt/notesMasters/notesMaster1.xml', 'ppt/notesSlides/notesSlide1.xml', 'ppt/notesSlides/_rels/notesSlide1.xml.rels',
    'ppt/notesSlides/notesSlide2.xml',
  ]) assert.ok(files.has(name), `${name} exists`);
  assertZipXml('pptx', entries);
  const presentation = files.get('ppt/presentation.xml');
  assert.match(presentation, /<p:sldIdLst><p:sldId id="256" r:id="rId2"\/><p:sldId id="257" r:id="rId3"\/><\/p:sldIdLst>/);
  assert.match(presentation, /cx="12192000" cy="6858000"/);
  const slide1 = files.get('ppt/slides/slide1.xml');
  assert.match(slide1, /<p:bg><p:bgPr><a:solidFill><a:srgbClr val="F8FAFD"\/>/);
  assert.match(slide1, /Hello &amp; &lt;world&gt;/);
  assert.match(slide1, /prst="cloud"/);
  assert.match(slide1, /<p:cxnSp>/);
  assert.match(slide1, /<a:headEnd type="oval"\/>/);
  assert.match(slide1, /<a:tailEnd type="triangle"\/>/);
  assert.match(slide1, /<a:prstDash val="dash"\/>/);
  assert.match(slide1, /<a:tbl>/);
  assert.match(slide1, /gridSpan="2"/);
  assert.match(slide1, /srgbClr val="FF0000"/);
  assert.match(slide1, /<p:pic>/);
  assert.match(slide1, /baseline="30000"/);
  const slide2 = files.get('ppt/slides/slide2.xml');
  assert.match(slide2, /<p:sld [^>]*show="0"/);
  assert.match(slide2, /Hidden slide content/);
  assert.match(files.get('ppt/notesSlides/notesSlide1.xml'), /Speaker notes &amp; reminders/);
  assert.match(files.get('ppt/notesSlides/notesSlide2.xml'), /Hidden slide notes/);
  assert.match(files.get('ppt/slides/_rels/slide1.xml.rels'), /notesSlide1\.xml/);
  assert.match(files.get('ppt/slides/_rels/slide1.xml.rels'), /\.\.\/media\/image1\.svg/);
  assert.ok([...files.keys()].some(name => name.startsWith('ppt/media/image') && name.endsWith('.svg')));
  assert.match(files.get('[Content_Types].xml'), /notesSlide2\.xml/);
  assert.match(files.get('[Content_Types].xml'), /image\/svg\+xml/);
  assert.doesNotMatch(slide1, /Hidden slide content/);
});

test('PPTX transition tags map transition types to valid PresentationML elements', () => {
  const bytes = buildSlidePptx({ title: 'T', slides: [{ id: 's', transition: { type: 'push', direction: 'up', duration: 500 }, elements: [] }] });
  const files = new Map(readZip(bytes).map(entry => [entry.name, decode(entry.data)]));
  assert.match(files.get('ppt/slides/slide1.xml'), /<p:transition[^>]*><p:push dir="u"\/><\/p:transition>/);
});

test('ODP export is a valid OpenDocument presentation with manifest, pages, notes, tables, pictures and hidden slides', () => {
  const bytes = buildSlideOdp(deck);
  const entries = readZip(bytes);
  assert.equal(entries[0].name, 'mimetype');
  assert.equal(entries[0].method, 0);
  assert.equal(decode(entries[0].data), 'application/vnd.oasis.opendocument.presentation');
  const files = new Map(entries.map(entry => [entry.name, decode(entry.data)]));
  for (const name of ['content.xml', 'styles.xml', 'meta.xml', 'META-INF/manifest.xml']) assert.ok(files.has(name), `${name} exists`);
  assertZipXml('odp', entries);
  const manifest = files.get('META-INF/manifest.xml');
  assert.match(manifest, /manifest:full-path="\/"/);
  assert.match(manifest, /content\.xml/);
  assert.match(manifest, /styles\.xml/);
  assert.match(manifest, /meta\.xml/);
  assert.match(manifest, /Pictures\/slideImage1\.svg/);
  assert.ok(entries.some(entry => entry.name.startsWith('Pictures/') && entry.name.endsWith('.svg')));
  const content = files.get('content.xml');
  assert.match(content, /<draw:page draw:name="Slide 1"/);
  assert.match(content, /<draw:page draw:name="Slide 2"[^>]*presentation:visibility="hidden"/);
  assert.match(content, /draw:fill-color="#f8fafd"/);
  assert.match(content, /Hello &amp; &lt;world&gt;/);
  assert.match(content, /Speaker notes &amp; reminders/);
  assert.match(content, /<presentation:notes>/);
  assert.match(content, /<table:table /);
  assert.match(content, /table:number-columns-spanned="2"/);
  assert.match(content, /<draw:path /);
  assert.match(files.get('meta.xml'), /QA Deck &lt;2026&gt;/);
  assert.match(files.get('styles.xml'), /style:name="PM1"/);
});

test('PDF export produces a byte-accurate real PDF with visible slides, text, shapes and tables', () => {
  const bytes = buildSlidePdf(deck);
  const text = decode(bytes);
  assert.ok(text.startsWith('%PDF-1.4\n'));
  assert.ok(text.trimEnd().endsWith('%%EOF'));
  assert.match(text, /\/Type \/Catalog/);
  assert.match(text, /\/Type \/Pages/);
  assert.equal((text.match(/\/Type \/Page /g) || []).length, 1, 'hidden slide is skipped in PDF');
  assert.doesNotMatch(text, /Hidden slide content/);
  assert.match(text, /Hello & <world>/);
  assert.match(text, /Merged/);
  assert.match(text, /xref\n0 \d+\n/);
  assert.match(text, /startxref\n\d+\n%%EOF/);
  const objects = [...text.matchAll(/^(\d+) 0 obj\n/gm)].map(match => ({ id: Number(match[1]), index: match.index }));
  const xref = text.slice(text.lastIndexOf('\nxref\n') + 6);
  const lines = xref.split('\n');
  const count = Number(lines[0].split(' ')[1]);
  assert.equal(count, objects.length + 1);
  for (const object of objects) {
    const offset = Number(lines[1 + object.id].slice(0, 10));
    assert.equal(text.slice(offset, offset + String(object.id).length + 6), `${object.id} 0 obj`);
  }
  assert.match(text, /stream[\s\S]*re f[\s\S]*endstream/);
});

test('SVG, text and HTML exports include visible content and skip hidden slides honestly', () => {
  const svgs = buildSlideSvgSlides(deck);
  assert.equal(svgs.length, 1);
  assert.equal(svgs[0].name, 'Slide 1.svg');
  const svg = svgs[0].svg;
  assertXmlWellFormed('svg', svg);
  assert.match(svg, /<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="1280" height="720"/);
  assert.match(svg, /fill="#f8fafd"/);
  assert.match(svg, /Hello &amp; &lt;world&gt;/);
  assert.match(svg, /<path d="M 25 75/);
  assert.match(svg, /Merged/);
  assert.match(svg, />Video</);
  assert.match(svg, /<text[^>]*x="1232"[^>]*>1<\/text>/);
  assert.doesNotMatch(svg, /Hidden slide content/);
  const txt = buildSlideTextExport(deck);
  assert.match(txt, /QA Deck <2026>/);
  assert.match(txt, /Slide 1/);
  assert.match(txt, /Hello & <world>/);
  assert.match(txt, /Merged\t\tC/);
  assert.match(txt, /Speaker notes/);
  assert.match(txt, /Video: https:\/\/youtu\.be\/dQw4w9WgXcQ/);
  assert.doesNotMatch(txt, /Hidden slide content/);
});

test('all template decks export cleanly as PPTX, ODP, PDF and SVG', () => {
  assert.ok(SLIDE_TEMPLATES.length >= 6);
  for (const template of SLIDE_TEMPLATES) {
    const templateDeck = createTemplateDeck(template.id, template.label);
    const pptx = buildSlidePptx(templateDeck);
    const odp = buildSlideOdp(templateDeck);
    const pdf = buildSlidePdf(templateDeck);
    const svgs = buildSlideSvgSlides(templateDeck);
    assert.ok(pptx.length > 1000, `${template.id} pptx`);
    assert.ok(odp.length > 1000, `${template.id} odp`);
    assert.ok(pdf.length > 500, `${template.id} pdf`);
    assert.equal(svgs.length, templateDeck.slides.length, `${template.id} svg count`);
    assertZipXml(`${template.id}-pptx`, readZip(pptx));
    assertZipXml(`${template.id}-odp`, readZip(odp));
  }
});
