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
const cspMeta = '<meta http-equiv="Content-Security-Policy" content="' + escapeHtml(csp) + '">';
const appMarker = '<!--visionary-build-app-v1:';
const actionName = /^[a-z][a-z0-9_-]{0,47}$/;
const inputName = /^[A-Za-z][A-Za-z0-9_-]{0,47}$/;
const appTags = new Set(['form', 'button', 'label', 'input', 'textarea', 'select', 'option', 'output']);
const appControls = new Set(['button', 'input', 'textarea', 'select']);
const stateLimit = 4096;

function staticPreview(html, files, appState) {
  const interactive = appState !== undefined;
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
    const tag = node.tagName;
    if (node.namespaceURI !== 'http://www.w3.org/1999/xhtml' || (!allowedTags.has(tag) && (!interactive || !appTags.has(tag)))) return '';
    const attributes = node.attrs.filter(attr => ['class', 'id', 'title', 'lang', 'dir'].includes(attr.name));
    if (interactive && appTags.has(tag)) {
      const supplied = Object.fromEntries(node.attrs.map(({ name, value }) => [name, value]));
      const add = (name, value = '') => attributes.push({ name, value });
      if (tag === 'form' || tag === 'button') {
        if (actionName.test(supplied['data-action'] ?? '')) add('data-action', supplied['data-action']);
        if (tag === 'form' && !actionName.test(supplied['data-action'] ?? '')) return '';
        if (tag === 'button') add('type', supplied.type === 'submit' && !supplied['data-action'] ? 'submit' : 'button');
      }
      if (appControls.has(tag)) {
        add('disabled');
        if (!Object.hasOwn(supplied, 'disabled')) add('data-build-control');
        if (tag !== 'button' && inputName.test(supplied.name ?? '')) add('name', supplied.name);
      }
      if (tag === 'label' && inputName.test(supplied.for ?? '')) add('for', supplied.for);
      if (tag === 'input') {
        add('type', ['text', 'number', 'checkbox', 'radio'].includes(supplied.type) ? supplied.type : 'text');
        if (Object.hasOwn(supplied, 'checked')) add('checked');
      }
      if (tag === 'input' || tag === 'textarea') {
        add('autocomplete', 'off');
        add('maxlength', '256');
        if (typeof supplied.placeholder === 'string') add('placeholder', supplied.placeholder.slice(0, 256));
      }
      if (['input', 'option'].includes(tag) && typeof supplied.value === 'string') add('value', supplied.value.slice(0, 256));
      if (tag === 'option' && Object.hasOwn(supplied, 'selected')) add('selected');
    }
    const opening = '<' + tag + attributes.map(attr => ' ' + attr.name + '="' + escapeHtml(attr.value) + '"').join('') + '>';
    if (voidTags.has(tag) || tag === 'input') return opening;
    return opening + node.childNodes.map(child => markup(child, depth + 1)).join('') + '</' + node.tagName + '>';
  }
  // Rebuild HTML from allowed elements. User CSS cannot end the generated style element.
  const headStart = '<!doctype html>' + (interactive ? appMarker + Buffer.from(appState, 'utf8').toString('base64url') + '-->' : '');
  const preview = headStart + '<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    cspMeta +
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

function appModule(files, step) {
  let manifest;
  try { manifest = JSON.parse(files.get('visionary.app.json')); }
  catch { return null; }
  if (!manifest || manifest.version !== 1 || Object.keys(manifest).length !== 2 ||
      typeof manifest.entry !== 'string' || !manifest.entry.endsWith('.js') || !files.has(manifest.entry)) return null;
  const state = step ? 'await onAction(JSON.parse(' + JSON.stringify(step.state) + '), JSON.parse(' +
    JSON.stringify(JSON.stringify(step.action)) + '))' : 'await initialState()';
  return "import { initialState, onAction, render } from " + JSON.stringify('./' + manifest.entry) +
    '; const state = JSON.stringify(' + state + '); const html = await render(JSON.parse(state)); renderPreview(html, state);';
}

async function executeModule(files, source, log, render, interactive) {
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
      if (args.length !== (interactive ? 2 : 1) || args.some(arg => vm.typeof(arg) !== 'string')) throw new TypeError('Invalid preview result.');
      render(vm.getString(args[0]), interactive ? vm.getString(args[1]) : undefined);
    });
    try { vm.setProp(vm.global, 'renderPreview', renderPreview); }
    finally { renderPreview.dispose(); }
    const evaluation = vm.evalCode(source, interactive ? '__visionary_app__.js' : 'index.js', { type: 'module' });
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

function validState(value) {
  if (typeof value !== 'string' || utf8(value) > stateLimit) return false;
  try {
    const state = JSON.parse(value);
    return Boolean(state) && typeof state === 'object' && !Array.isArray(state);
  } catch { return false; }
}

function validStep(value) {
  const action = value?.action;
  const fields = action?.fields;
  return validState(value?.state) && typeof action?.name === 'string' && actionName.test(action.name) && fields &&
    typeof fields === 'object' && !Array.isArray(fields) &&
    Object.keys(fields).length <= 12 && Object.entries(fields).every(([name, text]) =>
      inputName.test(name) && typeof text === 'string' && utf8(text) <= 256 && !text.includes('\0'));
}

async function runSource(sources, step) {
  const files = new Map(sources.map(({ path, text }) => [path, text]));
  const events = [];
  const log = boundedLog(events);
  let generated;
  let appState;
  let exceedsLimit = false;
  const interactive = files.has('visionary.app.json');
  if (step !== undefined && (!interactive || !validStep(step))) return { code: 'source_unavailable', events, preview: null };
  const source = interactive ? appModule(files, step) : files.get('index.js');
  if (interactive && !source) return { code: 'program_error', events, preview: null };
  if (source !== undefined) {
    const result = await executeModule(files, source, log, (html, state) => {
      if (utf8(html) > previewLimit || (interactive && !validState(state))) exceedsLimit = true;
      else { generated = html; appState = state; }
    }, interactive);
    if (result !== 'ok') return { code: result, events, preview: null };
    if (exceedsLimit) return { code: 'preview_limit', events, preview: null };
  }
  if (interactive && appState === undefined) return { code: 'program_error', events, preview: null };
  const html = generated ?? files.get('index.html');
  if (html === undefined) return { code: files.has('index.js') ? 'ok' : 'source_unavailable', events, preview: null };
  const preview = staticPreview(html, files, appState);
  if (!preview) return { code: 'preview_limit', events, preview: null };
  log('stdout', interactive ? 'Prepared the interactive app.' : generated === undefined
    ? 'Prepared a static preview from index.html.' : 'Prepared a static preview from index.js.');
  return { code: 'ok', events, preview };
}

if (require.main === module) {
  (async () => {
    const chunks = [];
    let size = 0;
    for await (const chunk of process.stdin) {
      size += chunk.length;
      if (size > 1350000) throw Error('Sandbox input is too large.');
      chunks.push(chunk);
    }
    const input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    process.stdout.write(JSON.stringify(await (Array.isArray(input) ? runSource(input) : runSource(input.sources, input.step))));
  })().catch(() => { process.exitCode = 1; });
}

module.exports = { runSource };
