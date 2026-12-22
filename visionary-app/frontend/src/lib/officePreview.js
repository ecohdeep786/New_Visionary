import { requirePart } from './officePreviewArchive.js';
import { openOfficePackage, child, children } from './officePreviewXml.js';
import { officeWorkbook } from './officePreviewSheet.js';

const off = value => ['0', 'false', 'off', 'none'].includes(value);
const enabled = node => Boolean(node && !off(node.attr['w:val']));
const nested = (node, ...path) => path.reduce(child, node);
const ratio = (width, height, fallback) => {
  const value = Number(width) / Number(height);
  return value >= 0.4 && value <= 3 ? value : fallback;
};

// Only bounded raster images embedded in this package may reach an img tag.
// Never use supplied URLs, vector markup, fonts, media players or scripts.
function raster(bytes) {
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length > 24 && data.getUint32(0) === 0x89504e47 && data.getUint32(4) === 0x0d0a1a0a &&
    data.getUint32(8) === 13 && data.getUint32(12) === 0x49484452) {
    return { type: 'image/png', width: data.getUint32(16), height: data.getUint32(20) };
  }
  if (bytes[0] !== 255 || bytes[1] !== 216) return null;
  let index = 2;
  while (index + 9 < bytes.length && bytes[index] === 255) {
    const marker = bytes[index + 1], length = data.getUint16(index + 2);
    if ([192, 193, 194].includes(marker) && length >= 8) {
      return { type: 'image/jpeg', width: data.getUint16(index + 7), height: data.getUint16(index + 5) };
    }
    if (length < 2 || marker === 218) break;
    index += length + 2;
  }
  return null;
}

async function image(source, links, state) {
  const desc = child(source, 'wp:docPr') || nested(source, 'p:nvPicPr', 'p:cNvPr');
  const picture = nested(source, 'a:graphic', 'a:graphicData', 'pic:pic');
  const fill = picture ? child(picture, 'pic:blipFill') : child(source, 'p:blipFill');
  const target = links.get(child(fill, 'a:blip')?.attr['r:embed']);
  if (target?.kind !== 'image' || !/^(?:word|ppt)\/media\/[^/]+\.(?:png|jpe?g)$/i.test(target.path)) return null;
  if (!state.images.has(target.path)) {
    requirePart(state.images.size < 96);
    const bytes = await state.archive.read(target.path, 4 * 1024 * 1024);
    const size = raster(bytes);
    if (!size || !size.width || !size.height || size.width > 8192 || size.height > 8192) return null;
    const pixels = size.width * size.height;
    state.pixels -= pixels;
    requirePart(pixels <= 10 * 1024 * 1024 && state.pixels >= 0);
    state.images.set(target.path, { ...size, blob: new Blob([bytes], { type: size.type }) });
  }
  return { ...state.images.get(target.path), alt: desc?.attr.descr || '' };
}

async function paragraph(node, links, state, title = false) {
  requirePart(--state.blocks >= 0);
  const word = node.tag === 'w:p';
  const props = child(node, word ? 'w:pPr' : 'a:pPr');
  const style = child(props, 'w:pStyle')?.attr['w:val'] || '';
  const heading = title || /^title$/i.test(style) ? 1 : Number(/^heading[ _-]?([1-6])$/i.exec(style)?.[1] || 0);
  const align = child(props, 'w:jc')?.attr['w:val'] || props?.attr.algn;
  const bullet = Boolean(child(props, 'w:numPr') || child(props, 'a:buChar') || child(props, 'a:buAutoNum'));
  const runs = [];
  async function append(container) {
    for (const item of container.children) {
      if (['w:hyperlink', 'w:ins', 'w:sdt', 'w:sdtContent', 'w:smartTag'].includes(item.tag)) {
        await append(item);
      } else if (item.tag === 'a:br') runs.push({ text: '\n' });
      else if (['w:r', 'a:r', 'a:fld'].includes(item.tag)) {
        const format = child(item, word ? 'w:rPr' : 'a:rPr');
        if (enabled(child(format, 'w:vanish')) || enabled(child(format, 'w:webHidden'))) continue;
        const active = key => word ? enabled(child(format, 'w:' + key)) : Boolean(format?.attr[key] && !off(format.attr[key]));
        for (const part of item.children) {
          if (part.tag === 'w:drawing') {
            const source = child(part, 'wp:inline') || child(part, 'wp:anchor');
            const img = source && await image(source, links, state);
            if (img) runs.push({ image: img });
          } else if (part.tag === 'w:br' || part.tag === 'w:cr') runs.push({ text: '\n' });
          else if (part.tag === 'w:tab') runs.push({ text: '\t' });
          else if (part.tag === 'w:t' || part.tag === 'a:t') {
            runs.push({ text: part.text, bold: active('b'), italic: active('i'), underline: active('u') });
          }
        }
      }
    }
  }
  await append(node);
  return { kind: 'paragraph', heading, bullet, runs,
    align: ['center', 'ctr'].includes(align) ? 'center' : ['right', 'end', 'r'].includes(align) ? 'end' : 'start' };
}

async function table(node, links, state) {
  const word = node.tag === 'w:tbl';
  const rows = [];
  for (const row of children(node, word ? 'w:tr' : 'a:tr')) {
    const cells = [];
    for (const col of children(row, word ? 'w:tc' : 'a:tc')) {
      const paragraphs = [];
      for (const p of children(word ? col : child(col, 'a:txBody'), word ? 'w:p' : 'a:p')) {
        paragraphs.push(await paragraph(p, links, state));
      }
      cells.push(paragraphs);
      requirePart(cells.length <= 128 && --state.cells >= 0);
    }
    rows.push(cells);
  }
  return { kind: 'table', rows };
}

async function documentPage(pkg, state) {
  const body = child(pkg.main, 'w:body');
  requirePart(body);
  const blocks = [];
  async function append(node) {
    for (const block of node.children) {
      if (block.tag === 'w:p') blocks.push(await paragraph(block, pkg.links, state));
      else if (block.tag === 'w:tbl') blocks.push(await table(block, pkg.links, state));
      else if (block.tag === 'w:sdt' || block.tag === 'w:sdtContent') await append(block);
    }
  }
  await append(body);
  const page = nested(body, 'w:sectPr', 'w:pgSz')?.attr;
  return { format: 'docx', ratio: ratio(page?.['w:w'], page?.['w:h'], 0.71), pages: [{ blocks }] };
}

async function slidePage(slide, links, state) {
  const blocks = [];
  async function append(group) {
    for (const shape of group.children) {
      const props = shape.children.find(node => node.tag.startsWith('p:nv'));
      if (['1', 'true'].includes(child(props, 'p:cNvPr')?.attr.hidden)) continue;
      if (shape.tag === 'p:grpSp') await append(shape);
      if (shape.tag === 'p:pic') {
        const img = await image(shape, links, state);
        if (img) blocks.push({ kind: 'image', image: img });
      }
      const data = nested(shape, 'a:graphic', 'a:graphicData', 'a:tbl');
      if (data) blocks.push(await table(data, links, state));
      const title = ['title', 'ctrTitle'].includes(nested(props, 'p:nvPr', 'p:ph')?.attr.type);
      for (const p of children(child(shape, 'p:txBody'), 'a:p')) {
        const block = await paragraph(p, links, state, title);
        if (block.runs.length) blocks.push(block);
      }
    }
  }
  const tree = nested(slide, 'p:cSld', 'p:spTree');
  requirePart(tree);
  await append(tree);
  return { blocks };
}

async function presentation(pkg, state) {
  const slides = children(child(pkg.main, 'p:sldIdLst'), 'p:sldId');
  requirePart(slides.length > 0 && slides.length <= 150);
  const pages = [];
  for (const item of slides) {
    const link = pkg.links.get(item.attr['r:id']);
    const slide = await pkg.part(link, 'slide', 'presentationml.slide', 'p:sld');
    if (off(slide.attr.show)) continue;
    pages.push(await slidePage(slide, await pkg.relations(link.path), state));
  }
  requirePart(pages.length);
  const size = child(pkg.main, 'p:sldSz')?.attr;
  return { format: 'pptx', ratio: ratio(size?.cx, size?.cy, 16 / 9), pages };
}

export async function readOfficePreview(blob, format) {
  const pkg = await openOfficePackage(blob, format);
  if (format === 'xlsx') return officeWorkbook(pkg);
  const state = { archive: pkg.archive, images: new Map(), pixels: 24 * 1024 * 1024, blocks: 6000, cells: 6000 };
  return format === 'docx' ? documentPage(pkg, state) : presentation(pkg, state);
}
