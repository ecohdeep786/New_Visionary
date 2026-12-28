// Isolated playback check. Bundle the real component in memory, intercept all
// requests and generate the media locally, without a server, account or device.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { build } from 'vite';

const root = fileURLToPath(new URL('../', import.meta.url));
const entry = [
  "import { createElement } from 'react';",
  "import { createRoot } from 'react-dom/client';",
  "import FileMedia from '@/components/dashboard/FileMedia.jsx';",
  "import { workspaceFilesCopy } from '@/lib/workspaceFilesCopy.js';",
  "import '@/styles/workspace-files.css';",
  "const root = createRoot(document.getElementById('stage'));",
  'window.show = (kind, scope, locale = "en", compact = false) => root.render(scope ? createElement(FileMedia, {',
  '  key: scope, kind: kind === "broken" ? "audio" : kind, file: window.samples[kind], locale, compact, name: "Physics lab", t: workspaceFilesCopy(locale)',
  '}) : null);',
].join('\n');
const bundle = await build({
  root, configFile: false, logLevel: 'error', esbuild: { jsx: 'automatic' },
  resolve: { alias: { '@': resolve(root, 'src') } },
  plugins: [{ name: 'file-media-check', resolveId(id) { if (id === 'media-test') return '\0media-test'; },
    load(id) { if (id === '\0media-test') return entry; } }],
  build: { write: false, cssCodeSplit: false, rollupOptions: { input: 'media-test' } },
});
const script = bundle.output.find(item => item.type === 'chunk').code;
const style = bundle.output.find(item => item.fileName.endsWith('.css')).source;
const html = '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
  '<style>*{box-sizing:border-box}body{font-family:system-ui;margin:0}button,input{font:inherit;border:none} ' + style + '</style>' +
  '<main class="files-viewer"><header class="files-viewer-bar"></header><div class="files-viewer-body">' +
  '<div class="files-viewer-stage" id="stage"></div><aside class="files-viewer-comments"></aside></div></main>' +
  '<script type="module" src="/fixture.js"></script>';
const base = 'http://127.0.0.1/';
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--mute-audio', '--no-proxy-server'] });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 820 }, serviceWorkers: 'block' });
  page.setDefaultTimeout(8000);
  const requests = [], failures = [];
  page.on('pageerror', error => failures.push(error.message));
  await page.route('**/*', route => {
    const url = route.request().url();
    if (url === base) return route.fulfill({ contentType: 'text/html; charset=utf-8', body: html });
    if (url === base + 'fixture.js') return route.fulfill({ contentType: 'text/javascript; charset=utf-8', body: script });
    requests.push(url);
    return route.abort();
  });
  await page.goto(base);
  await page.evaluate(async () => {
    const urls = new Set();
    const create = URL.createObjectURL.bind(URL), revoke = URL.revokeObjectURL.bind(URL);
    URL.createObjectURL = blob => { const url = create(blob); urls.add(url); return url; };
    URL.revokeObjectURL = url => { urls.delete(url); revoke(url); };
    window.urls = urls;
    const wave = new Uint8Array(44 + 3 * 16000), data = new DataView(wave.buffer);
    const chars = (index, value) => wave.set(new TextEncoder().encode(value), index);
    chars(0, 'RIFF');
    data.setUint32(4, wave.length - 8, true);
    chars(8, 'WAVEfmt ');
    data.setUint32(16, 16, true);
    data.setUint16(20, 1, true);
    data.setUint16(22, 1, true);
    data.setUint32(24, 8000, true);
    data.setUint32(28, 16000, true);
    data.setUint16(32, 2, true);
    data.setUint16(34, 16, true);
    chars(36, 'data');
    data.setUint32(40, wave.length - 44, true);
    const canvas = document.createElement('canvas');
    canvas.width = 400;
    canvas.height = 225;
    const ctx = canvas.getContext('2d');
    const stream = canvas.captureStream(15), chunks = [];
    const recorder = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8' });
    recorder.ondataavailable = event => chunks.push(event.data);
    const stopped = new Promise(resolve => { recorder.onstop = resolve; });
    recorder.start();
    for (let i = 0; i < 26; i++) {
      ctx.fillStyle = '#1a3653';
      ctx.fillRect(0, 0, 400, 225);
      ctx.fillStyle = '#4acee0';
      ctx.fillRect(22 + i * 14, 190 - i * 6, 9, 10 + i * 6);
      await new Promise(resolve => setTimeout(resolve, 80));
    }
    recorder.stop();
    await stopped;
    stream.getTracks().forEach(track => track.stop());
    window.samples = {
      audio: new Blob([wave], { type: 'audio/wav' }),
      video: new Blob(chunks, { type: 'video/webm' }),
      broken: new Blob(['damaged'], { type: 'audio/wav' }),
    };
  });
  const button = name => page.getByRole('button', { name, exact: true });
  const source = 'WEBVTT\n\n00:00.000 --> 00:00.750\nFirst observation\n\n00:00.750 --> 00:01.900\nObserve the graph\n';
  const choose = async (text = source) => {
    const [picker] = await Promise.all([page.waitForEvent('filechooser'), button('Add captions').click()]);
    await picker.setFiles({ name: 'private.vtt', mimeType: 'text/vtt', buffer: Buffer.from(text) });
  };
  const dimensions = async () => {
    const valid = await page.locator('.file-media').evaluate(node => {
      const controls = [...node.querySelectorAll('button,input:not([hidden])')];
      return node.scrollWidth <= node.clientWidth + 1 && node.getBoundingClientRect().right <= innerWidth + 1 &&
        controls.every(element => {
          const bounds = element.getBoundingClientRect();
          return bounds.width >= 44 && bounds.height >= 44;
        });
    });
    assert.ok(valid, 'Media controls need room to fit and remain touch-sized.');
  };
  for (const kind of ['audio', 'video']) {
    await page.evaluate(type => window.show(type, 'learner/file/' + type), kind);
    const media = page.locator(kind);
    await media.waitFor();
    await media.evaluate(async node => { node.muted = true; await node.play(); });
    await page.waitForFunction(type => document.querySelector(type)?.currentTime > 0.05, kind);
    await media.evaluate(node => { node.pause(); node.currentTime = 0.1; });
    await choose('not a WebVTT file');
    await page.getByRole('alert').waitFor();
    await choose();
    await button('Transcript').click();
    if (kind === 'video') {
      await page.waitForFunction(() => document.querySelector('video').textTracks[0]?.activeCues?.[0]?.text === 'First observation');
    } else await page.locator('.file-media-cues').getByText('First observation').waitFor();
    await button('Captions').click();
    assert.equal(await button('Captions').getAttribute('aria-pressed'), 'false');
    await button('Captions').click();
    await page.getByRole('searchbox').fill('graph');
    await page.getByRole('button', { name: /Observe the graph/ }).click();
    assert.ok(Math.abs(await media.evaluate(node => node.currentTime) - 0.75) < 0.05);
    if (kind === 'video') {
      await page.waitForFunction(() => {
        const active = document.querySelector('video').textTracks[0].activeCues;
        return active.length === 1 && active[0].text === 'Observe the graph';
      });
    } else await page.locator('.file-media-cues').getByText('Observe the graph').waitFor();
    for (const [width, height] of [[1280, 820], [390, 844], [320, 680], [760, 360]]) {
      await page.setViewportSize({ width, height });
      await dimensions();
    }
    await button('Remove captions').click();
    assert.equal(await page.locator('.file-transcript').count(), 0);
    await choose();
    await button('Transcript').waitFor();
    await media.evaluate(async node => { window.previous = node; await node.play(); });
    await page.evaluate(type => window.show(type, 'learner/new-permission/' + type), kind);
    await button('Add captions').waitFor();
    assert.ok(await page.evaluate(() => window.previous.paused && !window.previous.hasAttribute('src') &&
      !window.previous.textTracks[0]?.cues?.length && window.urls.size === 1 && !document.body.innerText.includes('First observation')));
    await page.evaluate(() => {
      const original = File.prototype.arrayBuffer;
      File.prototype.arrayBuffer = function () {
        File.prototype.arrayBuffer = original;
        return new Promise(resolve => { window.finishRead = () => resolve(original.call(this)); });
      };
    });
    await choose();
    await page.waitForFunction(() => Boolean(window.finishRead));
    await page.evaluate(type => window.show(type, null), kind);
    await page.locator('.file-media').waitFor({ state: 'hidden' });
    await page.evaluate(() => { window.finishRead(); delete window.finishRead; });
    assert.equal(await page.evaluate(() => window.urls.size), 0);
    console.log(kind + ' playback, caption selection, seek, controls, permission change and disposal passed.');
  }
  await page.evaluate(() => window.show('broken', 'broken'));
  await page.getByRole('alert').waitFor();
  await button('Try again').click();
  await page.getByRole('alert').waitFor();
  await page.evaluate(() => window.show('audio', 'new-account'));
  await button('Add captions').waitFor();
  assert.equal(await page.locator('.file-transcript').count(), 0);
  assert.deepEqual(requests, []);
  assert.deepEqual(failures, []);
  console.log('Decode error, retry and account isolation passed. No external requests.');
} finally {
  await browser.close();
}
