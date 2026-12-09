'use strict';

const { posix } = require('node:path');
const { performance } = require('node:perf_hooks');
const { parse } = require('parse5');
const { getQuickJS } = require('quickjs-emscripten');

const allowedTags = new Set(('a abbr article aside b blockquote br caption code col colgroup dd details div dl dt em figcaption ' +
  'figure footer h1 h2 h3 h4 h5 h6 header hr i kbd li main mark nav ol p pre s samp section small span ' +
  'strong sub summary sup table tbody td th thead tfoot tr u ul var').split(' '));
const voidTags = new Set(['br', 'col', 'hr']);
const escaped = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
const escapeHtml = text => text.replace(/[&<>"]/g, letter => escaped[letter]);
const utf8 = text => Buffer.byteLength(text, 'utf8');
const previewLimit = 32768;
const csp = "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'";

function staticPreview(html, files) {
  const document = parse(html);
  const root = document.childNodes.find(node => node.tagName === 'html');
  const head = root?.childNodes.find(node => node.tagName === 'head');
  const body = root?.childNodes.find(node => node.tagName === 'body');
  const styles = [];
  const linkedFiles = new Set();
  for (const node of head?.childNodes ?? []) {
    const attrs = Object.fromEntries((node.attrs ?? []).map(attr => [attr.name, attr.value]));
    if (node.tagName === 'style') styles.push(node.childNodes.map(child => child.value ?? '').join(''));
    if (node.tagName === 'link' && attrs.rel === 'stylesheet' && attrs.href) {
      const path = attrs.href.replace(/^\.\//, '');
      if (path.endsWith('.css') && files.has(path) && !linkedFiles.has(path)) {
        styles.push(files.get(path));
        linkedFiles.add(path);
      }
    }
  }
  function markup(node, depth) {
    if (depth > 48) return '';
    if (node.nodeName === '#text') return escapeHtml(node.value);
    if (node.namespaceURI !== 'http://www.w3.org/1999/xhtml' || !allowedTags.has(node.tagName)) return '';
    const attributes = node.attrs.filter(attr => ['class', 'id', 'title', 'lang', 'dir'].includes(attr.name))
      .map(attr => ' ' + attr.name + '="' + escapeHtml(attr.value) + '"').join('');
    const opening = '<' + node.tagName + attributes + '>';
    if (voidTags.has(node.tagName)) return opening;
    return opening + node.childNodes.map(child => markup(child, depth + 1)).join('') + '</' + node.tagName + '>';
  }
  // Rebuild HTML from allowed elements. User CSS cannot end the generated style element.
  const preview = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<meta http-equiv="Content-Security-Policy" content="' + escapeHtml(csp) + '">' +
    '<style>' + styles.join('\n').replaceAll('<', '\\3c ') + '</style></head><body>' +
    (body?.childNodes ?? []).map(node => markup(node, 0)).join('') + '</body></html>';
  return utf8(preview) > previewLimit ? null : preview;
}

function boundedLog(events) {
  let used = 0;
  let truncated = false;
  return (kind, text) => {
    // Round-trip through UTF-8 before sending to PostgreSQL and remove NUL/control characters.
    const line = Buffer.from(text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/gu, ''), 'utf8')
      .subarray(0, 1500).toString('utf8');
    if (events.length >= 30 || used + utf8(line) > 8192) {
      if (!truncated) events.push({ kind: 'stderr', message: 'Console output limit reached.' });
      truncated = true;
      return;
    }
    if (truncated) return;
    used += utf8(line);
    events.push({ kind, message: line });
  };
}

async function executeModule(files, log, render) {
  const QuickJS = await getQuickJS();
  const runtime = QuickJS.newRuntime();
  const deadline = performance.now() + 1400;
  let interrupted = false;
  runtime.setMemoryLimit(12 * 1024 * 1024);
  runtime.setMaxStackSize(320 * 1024);
  runtime.setInterruptHandler(() => {
    interrupted ||= performance.now() >= deadline;
    return interrupted;
  });
  runtime.setModuleLoader(name => {
    if (!name.endsWith('.js') || !files.has(name)) throw Error('Module unavailable.');
    return files.get(name);
  }, (base, specifier) => {
    if (!/^\.{1,2}\//.test(specifier) || specifier.includes('\\')) throw Error('Only relative project modules can be imported.');
    const name = posix.normalize(posix.join(posix.dirname(base), specifier));
    if (!name.endsWith('.js') || !files.has(name)) throw Error('Module unavailable.');
    return name;
  });
  const vm = runtime.newContext();
  const code = () => interrupted ? 'time_limit' : 'program_error';
  try {
    const consoleObject = vm.newObject();
    try {
      for (const [name, kind] of [['log', 'stdout'], ['info', 'stdout'], ['warn', 'stderr'], ['error', 'stderr']]) {
        const handle = vm.newFunction(name, (...args) => {
          log(kind, args.slice(0, 6).map(arg => {
            const type = vm.typeof(arg);
            if (type === 'string') return vm.getString(arg).slice(0, 1024);
            if (type === 'number') return String(vm.getNumber(arg));
            if (type === 'boolean') return vm.eq(arg, vm.true) ? 'true' : 'false';
            if (vm.eq(arg, vm.null)) return 'null';
            return type === 'undefined' ? type : '[' + type + ']';
          }).join(' '));
        });
        try { vm.setProp(consoleObject, name, handle); }
        finally { handle.dispose(); }
      }
      vm.setProp(vm.global, 'console', consoleObject);
    } finally {
      consoleObject.dispose();
    }
    const renderPreview = vm.newFunction('renderPreview', (...args) => {
      if (args.length !== 1 || vm.typeof(args[0]) !== 'string') throw new TypeError('Provide an HTML string.');
      render(vm.getString(args[0]));
    });
    try { vm.setProp(vm.global, 'renderPreview', renderPreview); }
    finally { renderPreview.dispose(); }
    const evaluation = vm.evalCode(files.get('index.js'), 'index.js', { type: 'module' });
    if (evaluation.error) {
      evaluation.error.dispose();
      return code();
    }
    try {
      // Yield only to guest microtasks. There are no timers, network or filesystem bindings.
      let jobs = 0;
      while (runtime.hasPendingJob() && jobs < 256 && performance.now() < deadline) {
        const batch = runtime.executePendingJobs(16);
        if (batch.error) {
          batch.error.dispose();
          return code();
        }
        jobs += batch.value;
      }
      if (interrupted || performance.now() >= deadline || runtime.hasPendingJob()) return 'time_limit';
      const state = vm.getPromiseState(evaluation.value);
      if (state.type === 'rejected') {
        state.error.dispose();
        return code();
      }
      if (state.type === 'pending') return 'program_error';
      if (!state.notAPromise) state.value.dispose();
      return 'ok';
    } finally {
      evaluation.value.dispose();
    }
  } finally {
    vm.dispose();
    runtime.dispose();
  }
}

async function runSource(sources) {
  const files = new Map(sources.map(({ path, text }) => [path, text]));
  const events = [];
  const log = boundedLog(events);
  let generated;
  let exceedsLimit = false;
  if (files.has('index.js')) {
    const result = await executeModule(files, log, html => {
      if (utf8(html) > previewLimit) exceedsLimit = true;
      else generated = html;
    });
    if (result !== 'ok') return { code: result, events, preview: null };
    if (exceedsLimit) return { code: 'preview_limit', events, preview: null };
  }
  const html = generated ?? files.get('index.html');
  if (html === undefined) return { code: files.has('index.js') ? 'ok' : 'source_unavailable', events, preview: null };
  const preview = staticPreview(html, files);
  if (!preview) return { code: 'preview_limit', events, preview: null };
  log('stdout', generated === undefined ? 'Prepared a static preview from index.html.' : 'Prepared a static preview from index.js.');
  return { code: 'ok', events, preview };
}

if (require.main === module) {
  (async () => {
    const chunks = [];
    let size = 0;
    for await (const chunk of process.stdin) {
      size += chunk.length;
      if (size > 1048576) throw Error('Sandbox input is too large.');
      chunks.push(chunk);
    }
    const sources = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    process.stdout.write(JSON.stringify(await runSource(sources)));
  })().catch(() => { process.exitCode = 1; });
}

module.exports = { runSource };
