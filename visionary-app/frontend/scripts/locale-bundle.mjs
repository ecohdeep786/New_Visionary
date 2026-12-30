import { deflateRawSync } from 'node:zlib';

// Pack only authored Hindi/Bengali strings and multilingual tables. Keep the
// table in the original lazy module so navigation never needs a second fetch.
// No code is generated from translations. The decoder reads a JSON string list.
export function packLocaleData(source,tree) {
  if (source.includes('__visionaryLabels')) return null;
  const labels = new Map(), edits = [];
  function walk(node,parent) {
    if (!node?.type) return;
    const table = node.type==='TaggedTemplateExpression' && source.slice(node.tag.start,node.tag.end)==='String.raw' &&
      node.quasi.expressions.length===0;
    if (node.type==='TaggedTemplateExpression' && !table) return;
    const value = table ? node.quasi.quasis[0].value.raw : node.type==='Literal' ? node.value : null;
    if (typeof value==='string' && value.length>=10 && /[\u0900-\u09ff]/.test(value) &&
        parent?.key!==node && parent?.source!==node && !parent?.directive) {
      if (!labels.has(value)) labels.set(value,labels.size);
      edits.push({start:node.start,end:node.end,index:labels.get(value)});
      return;
    }
    for (const child of Object.values(node)) {
      if (Array.isArray(child)) { for (const item of child) if (item?.type) walk(item,node); }
      else if (child?.type) walk(child,node);
    }
  }
  walk(tree,null);
  if (!labels.size) return null;
  const packed = deflateRawSync(JSON.stringify([...labels.keys()]),{level:9}).toString('base64');
  const data = 'import {inflateSync as __visionaryInflate} from "fflate";\n'+
    'const __visionaryLabels=JSON.parse(new TextDecoder().decode(__visionaryInflate(Uint8Array.from(atob("'+packed+'"),s=>s.charCodeAt(0)))));\n';
  const parts=[data];
  let at=0;
  for (const edit of edits.sort((a,b)=>a.start-b.start)) {
    parts.push(source.slice(at,edit.start),'__visionaryLabels['+edit.index+']');
    at=edit.end;
  }
  const code=parts.join('')+source.slice(at);
  return Buffer.byteLength(source)-Buffer.byteLength(code)>3000 ? {code,map:null} : null;
}

export function localizedBundles() {
  return {
    name:'visionary-localized-data',
    apply:'build',
    transform(source,id) {
      if (!/\/src\/lib\/\w+\.js$/.test(id.replaceAll('\\','/')) ||
          !/[\u0900-\u09ff]/.test(source) || Buffer.byteLength(source)<9000) return null;
      return packLocaleData(source,this.parse(source));
    },
  };
}
