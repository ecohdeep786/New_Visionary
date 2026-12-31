import { parse, serialize } from 'parse5';
import { parse as javascript } from 'acorn';
import { previewCache } from '../services/continuityCache.ts';
import { validProjectFiles } from './agentFiles.js';

const policy = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; form-action 'none'; base-uri 'none'";
const boot = '<!doctype html><meta http-equiv="Content-Security-Policy" content="'+policy+'"><script>'+
  'addEventListener("message",function start(e){if(e.source!==parent||!e.ports[0])return;removeEventListener("message",start);'+
  'document.open();window.previewChannel=e.ports[0];document.write(e.data);document.close()})</script>';
const json = value => JSON.stringify(value).replaceAll('<','\\u003c');
const localPath = value => value?.replace(/^\.\//,'');
const denied = new Set(['object','embed','iframe','frame','frameset','base','portal','foreignObject','template','noscript','applet']);
const unsafe = () => { throw Error('Use local files and addEventListener. External content, navigation and inline event handlers are disabled.'); };

// Guard runaway loops in addition to the frame sandbox. Only script text is
// parsed here. No user JS runs in the parent application or in a server VM.
function instrument(source,path) {
  let tree;
  try { tree = javascript(source,{ ecmaVersion:'latest',sourceType:'script',locations:true }); }
  catch (error) { throw Error(path+' line '+(error.loc?.line || 1)+': '+error.message); }
  const edits = [];
  const scan = [tree];
  while (scan.length) {
    const node = scan.pop();
    if (node.type === 'ImportExpression' || node.type==='Identifier' &&
        ['location','openWindow','sendBeacon','RTCPeerConnection','WebTransport','Worker','SharedWorker'].includes(node.name)) unsafe();
    if (['ForStatement','WhileStatement','ForOfStatement','DoWhileStatement','ForInStatement'].includes(node.type)) {
      edits.push([node.body.start,'{__visionaryTick();'],[node.body.end,'}']);
    }
    for (const v of Object.values(node)) {
      if (Array.isArray(v)) { for (const child of v) if (child?.type) scan.push(child); }
      else if (v?.type) scan.push(v);
    }
  }
  for (const [at,insert] of edits.sort((a,b)=>b[0]-a[0])) source = source.slice(0,at)+insert+source.slice(at);
  return source.replace(/<\/script/gi,'<\\/script');
}

function sourceFor(files) {
  if (!validProjectFiles(files) || !files['index.html']?.trim()) throw Error('Add index.html to run this project.');
  const doc = parse(files['index.html']);
  const text = (node,value) => { node.childNodes = [{nodeName:'#text',value,parentNode:node}]; };
  const nodes = [doc];
  while (nodes.length) {
    const el = nodes.pop();
    const tag = el.tagName;
    if (denied.has(tag)) unsafe();
    if (tag==='head') el.attrs=[];
    const attrs = Object.fromEntries((el.attrs || []).map(a=>[a.name,a.value]));
    if (tag==='meta' && attrs['http-equiv']) unsafe();
    for (const [key,value] of Object.entries(attrs)) {
      if (/^on|^srcset$|^action$|^formaction$|^ping$|^target$|^autofocus$|^download$/i.test(key) ||
        key==='src' && tag!=='script' && !/^data:image\/(png|gif|webp|jpeg);base64,/i.test(value) ||
        key==='href' && tag!=='link' && !value.startsWith('#')) unsafe();
    }
    if (tag==='link' || tag==='script') {
      const script = tag==='script';
      const path = localPath(script ? attrs.src : attrs.href);
      if (!script && (!path || attrs.rel!=='stylesheet')) unsafe();
      if (path != null && (!path.endsWith(script?'.js':'.css') || !Object.hasOwn(files,path)))
        throw Error('Missing local dependency '+path.slice(0,100)+'.');
      if (script && attrs.type && !['text/javascript','application/javascript'].includes(attrs.type)) unsafe();
      const content = path ? files[path] : el.childNodes.map(child=>child.value).join('');
      if (script) {
        const code = instrument(content,path || 'index.html');
        text(el,path && 'defer' in attrs ? 'document.addEventListener("DOMContentLoaded",()=>{\n'+code+'\n});' : code);
      } else {
        el.nodeName = el.tagName = 'style';
        text(el,content.replace(/<\/style/gi,'<\\/style'));
      }
      el.attrs = [];
    }
    nodes.push(...(el.childNodes || []));
  }
  return serialize(doc);
}

// Serialized into an opaque origin. The port is captured before project scripts
// run. Storage is a bounded, project-specific copy, never the host's Storage.
function runtime(checks, initial, testing) {
  const port = window.previewChannel;
  delete window.previewChannel;
  const report = port.postMessage.bind(port);
  let failed = false, ticks = 0;
  function fail(message) {
    if (failed) return;
    failed = true;
    report({ok:false,detail:String(message || 'Script error').slice(0,380)});
  }
  Object.defineProperty(window,'__visionaryTick',{value:()=>{
    if (++ticks>500000) { fail('A loop took too long.'); throw Error('Loop limit'); }
  }});
  setInterval(()=>{ticks=0;},100);
  window.addEventListener('error',e=>fail(e.message || 'A resource failed to load.'),true);
  window.addEventListener('unhandledrejection',()=>fail('A project promise failed.'));
  window.addEventListener('securitypolicyviolation',()=>fail('A blocked resource was requested.'));
  window.addEventListener('submit',e=>e.preventDefault(),true);
  const values = new Map(Object.entries(initial));
  const store = {
    get length(){return values.size;}, key:i=>[...values.keys()][i] ?? null,
    getItem:key=>values.get(String(key)) ?? null,
    setItem(key,value) {
      const next = new Map(values).set(String(key),String(value));
      if (JSON.stringify(Object.fromEntries(next)).length>24000) throw Error('Project storage is full.');
      values.set(String(key),String(value)); publish();
    },
    removeItem(key){values.delete(String(key));publish();}, clear(){values.clear();publish();},
  };
  function publish() { if (!testing) report({store:Object.fromEntries(values)}); }
  Object.defineProperty(window,'localStorage',{value:store});
  const pause = ms=>new Promise(resolve=>setTimeout(resolve,ms));
  function get(selector) {
    const node = document.querySelector(selector);
    if (!node?.getClientRects().length || getComputedStyle(node).visibility==='hidden') throw Error('Missing visible element '+selector);
    return node;
  }
  window.addEventListener('load',async()=>{
    if (!testing) return;
    try {
      await pause(160);
      if (!document.body?.innerText.trim() && ![...document.querySelectorAll('canvas,svg,img,input,textarea')].some(n=>n.getClientRects().length))
        throw Error('The preview is empty.');
      const checkWidth = () => {
        if (document.documentElement.scrollWidth > window.innerWidth + 2)
          throw Error('The page scrolls horizontally at '+window.innerWidth+'px. Fit the layout to this width.');
      };
      checkWidth();
      for (const step of checks) {
        if (step.fill) {
          const input = get(step.fill);
          input.value = step.value;
          input.dispatchEvent(new Event('input',{bubbles:true}));
          input.dispatchEvent(new Event('change',{bubbles:true}));
        }
        if (step.click) get(step.click).click();
        await pause(110);
        checkWidth();
        const node = step.selector ? get(step.selector) : document.body;
        if (!step.expect) continue;
        // innerText omits live form values. Inspect only controls inside the
        // asserted element, never hidden fields, passwords or stale defaults.
        const fields = 'input[type=number],input[type=text],input:not([type]),textarea';
        const matches = field => field.getClientRects().length && getComputedStyle(field).visibility==='visible' &&
          String(field.value).includes(step.expect);
        const found = node.matches(fields) ? matches(node) : node.innerText?.includes(step.expect) ||
          [...node.querySelectorAll(fields)].some(matches);
        if (!found) throw Error('Expected visible text “'+step.expect+'” in '+(step.selector || 'the page')+
          ' after '+(step.click || step.fill || 'render')+'.');
      }
      if (!failed) report({ok:true,detail:checks.length ? 'Preview opened and '+checks.length+' checks passed.' : 'Preview rendered without a startup error.'});
    } catch (error) { fail(error.message); }
  });
}

function previewValues(value) {
  return value && typeof value==='object' && !Array.isArray(value) &&
    Object.values(value).every(entry=>typeof entry==='string');
}

function restorePreview(raw) {
  if (!raw || raw.length>24000) return {};
  try {
    const value=JSON.parse(raw);
    return previewValues(value) ? value : {};
  } catch { return {}; }
}

export function attachPreview(frame,files,{checks=[],testing=false,storageKey,onResult}) {
  const html = sourceFor(files);
  const channel = new MessageChannel();
  const cache = !testing && storageKey ? previewCache(storageKey) : null;
  const stored = restorePreview(cache?.read());
  const start = '<script>('+runtime.toString()+')('+json(checks)+','+json(stored)+','+testing+');</script>';
  const documentText = html.replace('<head>',()=>'<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'+start);
  channel.port1.onmessage = ({data})=>{
    if (data?.store && cache) {
      if (!previewValues(data.store) || !cache.save(JSON.stringify(data.store))) onResult({ok:false,detail:'Couldn’t save project data on this device.'});
    } else if (typeof data?.ok==='boolean') onResult({ok:data.ok,detail:String(data.detail).slice(0,380)});
  };
  // The bootstrap and the replacement document each emit one load event.
  let loads = 0;
  function load() {
    loads++;
    if (loads===2) return;
    if (loads>2) { onResult({ok:false,detail:'The preview tried to leave the project.'}); return; }
    frame.contentWindow.postMessage(documentText,'*',[channel.port2]);
  }
  frame.setAttribute('sandbox','allow-scripts');
  frame.referrerPolicy = 'no-referrer';
  frame.setAttribute('allow',"camera 'none'; microphone 'none'; geolocation 'none'; clipboard-read 'none'; clipboard-write 'none'");
  frame.addEventListener('load',load);
  if (import.meta.env?.PROD) frame.src='/api/workspaces/preview/guide/sandbox';
  else frame.srcdoc=boot;
  return ()=>{
    frame.removeEventListener('load',load);
    channel.port1.close();
    channel.port2.close();
  };
}

export async function verifyPreview(files,signal,checks=[]) {
  const desktop = await verifySize(files,signal,checks,960,640);
  if (!desktop.ok) return desktop;
  const phone = await verifySize(files,signal,checks,390,844);
  if (!phone.ok) return phone;
  return {ok:true,detail:checks.length
    ? 'Passed '+checks.length+' preview checks at both desktop and phone widths.'
    : 'Preview opened at desktop and phone widths without startup errors or horizontal overflow.'};
}

function verifySize(files,signal,checks,width,height) {
  signal.throwIfAborted();
  return new Promise((resolve,reject)=>{
    const frame = document.createElement('iframe');
    frame.title = 'Checking project';
    frame.tabIndex = -1;
    frame.setAttribute('aria-hidden','true');
    frame.style.cssText='position:fixed;left:-1200px;top:0;width:'+width+'px;height:'+height+'px;border:0;pointer-events:none';
    let dispose;
    const close = ()=>{
      clearTimeout(timer);
      signal.removeEventListener('abort',abort);
      dispose?.();
      frame.remove();
    };
    const finish = result => { close(); resolve(result); };
    const abort = ()=>{ close(); reject(signal.reason); };
    const timer = setTimeout(()=>finish({ok:false,detail:'The preview did not start in time.'}),9000);
    signal.addEventListener('abort',abort,{once:true});
    try {
      dispose = attachPreview(frame,files,{testing:true,checks,onResult:finish});
      document.body.append(frame);
    } catch (error) { finish({ok:false,detail:error.message}); }
  });
}
