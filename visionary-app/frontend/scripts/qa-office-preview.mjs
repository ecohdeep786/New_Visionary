// File journey helper. Build original, inert OOXML fixtures in memory and
// upload them through the same chooser a learner or teacher uses.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createStoredZip } from '../src/lib/workspaceFilesZip.js';
import { fileTypeFor } from '../src/services/workspaceFilesClient.js';

const ns = 'http://schemas.openxmlformats.org/';
const rel = ns + 'officeDocument/2006/relationships';
const xml = body => '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' + body;
const links = rows => xml('<Relationships xmlns="' + ns + 'package/2006/relationships">' +
  rows.map(([kind, target], i) => '<Relationship Id="rId' + (i + 1) + '" Type="' + rel + '/' + kind + '" Target="' + target + '"/>').join('') +
  '</Relationships>');

async function fixture(name, main, parts, relationships) {
  const entries = {
    '[Content_Types].xml': xml('<Types xmlns="' + ns + 'package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      Object.entries(parts).map(([path, [type]]) => '<Override PartName="/' + path +
        '" ContentType="application/vnd.openxmlformats-officedocument.' + type + '+xml"/>').join('') + '</Types>'),
    '_rels/.rels': links([['officeDocument', main]]),
  };
  for (const [path, [, body]] of Object.entries(parts)) entries[path] = xml(body);
  for (const [path, rows] of Object.entries(relationships)) entries[path] = links(rows);
  const zip = createStoredZip(Object.entries(entries).map(([path, text]) => ({ name: path, bytes: Buffer.from(text) })));
  return { name, mimeType: fileTypeFor(name), buffer: Buffer.from(await zip.arrayBuffer()) };
}

function documentFixture() {
  const word = ' xmlns:w="' + ns + 'wordprocessingml/2006/main"';
  const paragraph = (text, style = '') => '<w:p>' + (style ? '<w:pPr><w:pStyle w:val="' + style + '"/></w:pPr>' : '') +
    '<w:r><w:t>' + text + '</w:t></w:r></w:p>';
  return fixture('Refraction study guide.docx', 'word/document.xml', {
    'word/document.xml': ['wordprocessingml.document.main', '<w:document' + word + '><w:body>' +
      paragraph('How light bends', 'Heading1') + paragraph('Place a pencil in a clear glass of water. Look at it from the side.') +
      paragraph('What do you notice?', 'Heading2') +
      paragraph('The pencil seems to bend at the surface. Light changes direction as it passes from water into air.') +
      paragraph('Try it again', 'Heading2') + paragraph('Move your eyes closer to the water level. Draw what changes.') +
      '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr></w:body></w:document>'],
    'word/styles.xml': ['wordprocessingml.styles', '<w:styles' + word + '>' + [1, 2].map(n =>
      '<w:style w:type="paragraph" w:styleId="Heading' + n + '"><w:name w:val="Heading ' + n + '"/><w:rPr><w:b/></w:rPr></w:style>').join('') +
      '</w:styles>'],
  }, { 'word/_rels/document.xml.rels': [['styles', 'styles.xml']] });
}

function workbookFixture() {
  const book = ' xmlns="' + ns + 'spreadsheetml/2006/main"';
  const sheet = rows => '<worksheet' + book + '><sheetData>' + rows.map((row, y) =>
    '<row r="' + (y + 1) + '">' + row.map((value, x) => '<c r="' + String.fromCharCode(65 + x) + (y + 1) +
      (typeof value === 'number' ? '"><v>' + value + '</v>' : '" t="inlineStr"><is><t>' + value + '</t></is>') + '</c>').join('') +
    '</row>').join('') + '</sheetData></worksheet>';
  return fixture('Refraction measurements.xlsx', 'xl/workbook.xml', {
    'xl/workbook.xml': ['spreadsheetml.sheet.main', '<workbook' + book + ' xmlns:r="' + rel + '"><sheets>' +
      '<sheet name="Angles" sheetId="1" r:id="rId1"/><sheet name="Equipment" sheetId="2" r:id="rId2"/></sheets></workbook>'],
    'xl/worksheets/sheet1.xml': ['spreadsheetml.worksheet', sheet([
      ['Trial', 'Incident angle (°)', 'Refracted angle (°)'], [1, 10, 7.5], [2, 20, 14.9], [3, 30, 22.1], [4, 40, 28.9], [5, 50, 35.2],
    ])],
    'xl/worksheets/sheet2.xml': ['spreadsheetml.worksheet', sheet([['Equipment', 'Count'], ['Glass of water', 1], ['Pencil', 1]])],
  }, { 'xl/_rels/workbook.xml.rels': [['worksheet', 'worksheets/sheet1.xml'], ['worksheet', 'worksheets/sheet2.xml']] });
}

function presentationFixture() {
  const drawing = ' xmlns:a="' + ns + 'drawingml/2006/main"';
  const namespace = ' xmlns:p="' + ns + 'presentationml/2006/main" xmlns:r="' + rel + '"' + drawing;
  const group = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>';
  const shape = (text, id, type) => '<p:sp><p:nvSpPr><p:cNvPr id="' + id + '" name="' + type +
    '"/><p:cNvSpPr/><p:nvPr><p:ph type="' + type + '"/></p:nvPr></p:nvSpPr>' +
    '<p:spPr><a:xfrm><a:off x="600000" y="' + (id === 2 ? 600000 : 2100000) +
    '"/><a:ext cx="10500000" cy="1300000"/></a:xfrm></p:spPr>' +
    '<p:txBody><a:bodyPr/><a:p><a:r><a:t>' + text + '</a:t></a:r></a:p></p:txBody></p:sp>';
  const slide = (title, text) => '<p:sld' + namespace + '><p:cSld><p:spTree>' + group +
    shape(title, 2, 'title') + shape(text, 3, 'body') + '</p:spTree></p:cSld></p:sld>';
  const empty = '<p:cSld><p:spTree>' + group + '</p:spTree></p:cSld>';
  const solid = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
  const colors = { dk1: '131920', lt1: 'FFFFFF', dk2: '293941', lt2: 'E9EFF1', accent1: '0066CC', accent2: '00725D',
    accent3: 'B44612', accent4: 'BB3354', accent5: '4B48BC', accent6: '3389A6', hlink: '005FCC', folHlink: '614394' };
  const theme = '<a:theme' + drawing + ' name="Visionary"><a:themeElements><a:clrScheme name="Paper">' +
    Object.entries(colors).map(([key, value]) => '<a:' + key + '><a:srgbClr val="' + value + '"/></a:' + key + '>').join('') +
    '</a:clrScheme><a:fontScheme name="Sans">' + ['majorFont', 'minorFont'].map(key =>
      '<a:' + key + '><a:latin typeface="Arial"/><a:ea typeface=""/><a:cs typeface=""/></a:' + key + '>').join('') +
    '</a:fontScheme><a:fmtScheme name="Simple"><a:fillStyleLst>' + solid.repeat(3) + '</a:fillStyleLst><a:lnStyleLst>' +
    ('<a:ln>' + solid + '</a:ln>').repeat(3) + '</a:lnStyleLst><a:effectStyleLst>' +
    '<a:effectStyle><a:effectLst/></a:effectStyle>'.repeat(3) + '</a:effectStyleLst><a:bgFillStyleLst>' +
    solid.repeat(3) + '</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>';
  return fixture('Light through water.pptx', 'ppt/presentation.xml', {
    'ppt/presentation.xml': ['presentationml.presentation.main', '<p:presentation' + namespace +
      '><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId3"/></p:sldMasterIdLst>' +
      '<p:sldIdLst><p:sldId id="256" r:id="rId1"/><p:sldId id="257" r:id="rId2"/></p:sldIdLst>' +
      '<p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>'],
    'ppt/slides/slide1.xml': ['presentationml.slide', slide('Light through water', 'Why does a pencil look bent in a glass of water?')],
    'ppt/slides/slide2.xml': ['presentationml.slide', slide('A change of direction', 'Light travels at different speeds in water and air.')],
    'ppt/slideMasters/slideMaster1.xml': ['presentationml.slideMaster', '<p:sldMaster' + namespace + '>' + empty +
      '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" ' +
      'accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>' +
      '<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>'],
    'ppt/slideLayouts/slideLayout1.xml': ['presentationml.slideLayout', '<p:sldLayout' + namespace + ' type="blank">' + empty + '</p:sldLayout>'],
    'ppt/theme/theme1.xml': ['theme', theme],
  }, {
    'ppt/_rels/presentation.xml.rels': [['slide', 'slides/slide1.xml'], ['slide', 'slides/slide2.xml'], ['slideMaster', 'slideMasters/slideMaster1.xml']],
    'ppt/slides/_rels/slide1.xml.rels': [['slideLayout', '../slideLayouts/slideLayout1.xml']],
    'ppt/slides/_rels/slide2.xml.rels': [['slideLayout', '../slideLayouts/slideLayout1.xml']],
    'ppt/slideLayouts/_rels/slideLayout1.xml.rels': [['slideMaster', '../slideMasters/slideMaster1.xml']],
    'ppt/slideMasters/_rels/slideMaster1.xml.rels': [['slideLayout', '../slideLayouts/slideLayout1.xml'], ['theme', '../theme/theme1.xml']],
  });
}

export const officePreviewFixtures = () => Promise.all([documentFixture(), workbookFixture(), presentationFixture()]);

export async function verifyOfficePreview({ page, uploadFromMenu, capture, note }) {
  const local = new URL(page.url());
  const db = new URL(process.env.DATA_TEST_DATABASE_URL);
  assert.ok(['127.0.0.1', 'localhost'].includes(local.hostname) && ['127.0.0.1', 'localhost'].includes(db.hostname) &&
    db.pathname === '/visionary_data_test_kan42', 'Office QA requires the disposable local File realm.');
  const button = (within, name) => within.getByRole('button', { name, exact: true });
  const location = new URL('/dashboard/files?view=my&sort=name', local).href;
  const files = await officePreviewFixtures();
  await page.goto(location);
  await page.locator('.files-new-button').waitFor();
  const role = await page.locator('.visionary-workspace[data-role]').first().getAttribute('data-role');
  assert.ok(['teacher', 'student'].includes(role));
  for (const file of files) {
    await uploadFromMenu(page, file);
    const panel = page.locator('.files-upload-panel');
    await panel.getByText('Uploaded', { exact: true }).first().waitFor();
    await button(panel, 'Done').click();
    await panel.waitFor({ state: 'hidden' });
  }
  await page.goto(location);
  const inspector = page.locator('.files-inspector');
  const viewer = page.locator('.files-viewer');
  const expected = { docx: 'How light bends', xlsx: 'Incident angle (°)', pptx: 'Light through water' };
  for (const file of files) {
    const format = file.name.split('.').pop();
    await page.locator('.files-row-name').filter({ hasText: file.name }).click();
    const selector = '.file-office[data-format="' + format + '"]';
    await inspector.locator(selector).getByText(expected[format], { exact: true }).first().waitFor();
    await button(inspector, 'Preview').click();
    await viewer.locator('.files-viewer-title').getByText(file.name, { exact: true }).waitFor();
    const surface = viewer.locator(selector);
    await surface.getByText(expected[format], { exact: true }).first().waitFor();
    assert.equal(await surface.locator('input,textarea,[contenteditable="true"],iframe,object,embed').count(), 0);
    await capture(page, role + '-office-' + format + '.png');
    const viewport = surface.locator('.office-viewport');
    const font = () => viewport.evaluate(element => parseFloat(getComputedStyle(element).fontSize));
    const initial = await font();
    await button(viewer, 'Zoom in').click();
    assert.ok(await font() > initial);
    await button(viewer, 'Reset zoom').click();
    assert.equal(await font(), initial);
    if (format === 'xlsx') {
      await surface.getByRole('cell', { name: '22.1', exact: true }).waitFor();
      await surface.getByRole('combobox').selectOption({ label: 'Equipment' });
      await surface.getByRole('cell', { name: 'Glass of water', exact: true }).waitFor();
    }
    if (format === 'pptx') {
      await button(surface, 'Next page').click();
      await surface.getByRole('heading', { name: 'A change of direction' }).waitFor();
      assert.ok(await button(surface, 'Next page').isDisabled());
      await viewport.press('PageUp');
      await surface.getByRole('heading', { name: expected.pptx }).waitFor();
    }
    const [download] = await Promise.all([page.waitForEvent('download'), button(viewer, 'Download').click()]);
    assert.equal(download.suggestedFilename(), file.name);
    assert.deepEqual(await readFile(await download.path()), file.buffer);
    await button(viewer, 'Close preview').click();
    await button(inspector, 'Close').click();
    await inspector.waitFor({ state: 'hidden' });
    note(role + ' uploaded, reopened, previewed, zoomed and downloaded matching ' + format.toUpperCase() + ' bytes.');
  }
}
