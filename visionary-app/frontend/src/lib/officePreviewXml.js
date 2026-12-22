import { SaxesParser } from 'saxes';
import { officeArchive, requirePart } from './officePreviewArchive.js';

const office = 'http://schemas.openxmlformats.org/';
const strict = 'http://purl.oclc.org/ooxml/';
const kinds = new Map([
  [office + 'package/2006/content-types', 'types'],
  [office + 'package/2006/relationships', 'rels'],
]);
for (const [key, path] of Object.entries({
  w: 'wordprocessingml/main', x: 'spreadsheetml/main', p: 'presentationml/main',
  a: 'drawingml/main', r: 'officeDocument/relationships', wp: 'drawingml/wordprocessingDrawing', pic: 'drawingml/picture',
})) {
  kinds.set(office + path.replace('/', '/2006/'), key);
  kinds.set(strict + path, key);
}
const mime = 'application/vnd.openxmlformats-officedocument.';
const formats = {
  docx: ['word/document.xml', 'wordprocessingml.document', 'w:document'],
  xlsx: ['xl/workbook.xml', 'spreadsheetml.sheet', 'x:workbook'],
  pptx: ['ppt/presentation.xml', 'presentationml.presentation', 'p:presentation'],
};

// Read inert data only. No DOM, entity expansion, links, XML stylesheets,
// browser document contexts or attributes copied to React elements.
function xml(bytes, root, budget) {
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  requirePart(!/<!\s*(?:DOCTYPE|ENTITY)\b/i.test(text));
  const parser = new SaxesParser({ xmlns: true });
  const stack = [];
  let result, count = 0, attributes = 0;
  parser.on('xmldecl', decl => requirePart(!decl.encoding || /^utf-?8$/i.test(decl.encoding)));
  parser.on('doctype', () => requirePart(false));
  parser.on('processinginstruction', () => requirePart(false));
  parser.on('opentagstart', () => { attributes = 0; });
  parser.on('attribute', attr => requirePart(++attributes <= 128 && attr.value.length <= 8192 && --budget.attributes >= 0));
  parser.on('opentag', tag => {
    requirePart(stack.length < 80 && ++count <= 80000 && --budget.elements >= 0);
    const ns = kinds.get(tag.uri);
    const parent = stack.at(-1);
    if (!ns || parent === null) { stack.push(null); return; }
    const attr = Object.create(null);
    for (const field of Object.values(tag.attributes)) {
      const key = kinds.get(field.uri);
      if (key) attr[key + ':' + field.local] = field.value;
      else if (!field.uri) attr[field.local] = field.value;
    }
    const item = { tag: ns + ':' + tag.local, attr, children: [], text: '' };
    if (parent) parent.children.push(item);
    else result = item;
    stack.push(item);
  });
  const characters = value => {
    const node = stack.at(-1);
    if (node && ['w:t', 'a:t', 'x:t', 'x:v'].includes(node.tag)) {
      node.text += value;
      requirePart(node.text.length <= 131072);
    }
  };
  parser.on('text', characters);
  parser.on('cdata', characters);
  parser.on('closetag', () => { stack.pop(); });
  parser.write(text).close();
  requirePart(result?.tag === root);
  return result;
}

export const child = (node, tag) => node?.children.find(x => x.tag === tag);
export const children = (node, tag) => node?.children.filter(x => x.tag === tag) || [];

function relativeTarget(source, target) {
  requirePart(target && !/[\\:%?#\u0000-\u001f]/.test(target) && target.length <= 512);
  const segments = target.startsWith('/') ? [] : source.split('/').slice(0, -1);
  for (const part of target.replace(/^\//, '').split('/')) {
    if (part === '..') requirePart(segments.pop());
    else if (part !== '.') {
      requirePart(part);
      segments.push(part);
    }
  }
  return segments.join('/');
}

export async function openOfficePackage(blob, format) {
  requirePart(Object.hasOwn(formats, format));
  const [path, contentType, root] = formats[format];
  const archive = await officeArchive(blob);
  const budget = { elements: 180000, attributes: 360000 };
  const read = async (name, tag, limit) => xml(await archive.read(name, limit), tag, budget);
  const manifest = await read('[Content_Types].xml', 'types:Types', 512 * 1024);
  const types = new Map();
  for (const part of manifest.children) {
    const type = part.attr.ContentType;
    requirePart(type && !/vbaProject|macroEnabled|activeX|oleObject/i.test(type));
    if (part.tag !== 'types:Override') continue;
    const name = part.attr.PartName;
    requirePart(name?.startsWith('/') && !types.has(name.slice(1)));
    types.set(name.slice(1), type);
  }
  requirePart(types.get(path) === mime + contentType + '.main+xml');
  async function relations(source) {
    const last = source.lastIndexOf('/') + 1;
    const name = source.slice(0, last) + '_rels/' + source.slice(last) + '.rels';
    const result = new Map();
    if (!archive.has(name)) return result;
    const links = await read(name, 'rels:Relationships', 512 * 1024);
    for (const { attr } of children(links, 'rels:Relationship')) {
      if (attr.TargetMode && attr.TargetMode !== 'Internal') continue;
      const index = attr.Type?.lastIndexOf('/');
      if (!index || kinds.get(attr.Type.slice(0, index)) !== 'r') continue;
      const kind = attr.Type.slice(index + 1);
      if (!['officeDocument', 'worksheet', 'sharedStrings', 'styles', 'slide', 'image'].includes(kind)) continue;
      requirePart(attr.Id && !result.has(attr.Id));
      result.set(attr.Id, { kind, path: relativeTarget(source, attr.Target) });
    }
    return result;
  }
  const entry = [...(await relations('')).values()].filter(item => item.kind === 'officeDocument');
  requirePart(entry.length === 1 && entry[0].path === path);
  const main = await read(path, root);
  const links = await relations(path);
  return {
    main, links, relations, archive,
    async part(link, kind, expectedType, tag) {
      requirePart(link?.kind === kind && types.get(link.path) === mime + expectedType + '+xml');
      return read(link.path, tag);
    },
  };
}
