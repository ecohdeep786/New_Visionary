// In-memory fixture on the student origin. No server, account or device mic.
// Uses the existing public English recording and local speech model.
import assert from 'node:assert/strict';
import { readFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { chromium } from 'playwright-core';
import { build } from 'esbuild';

const base = 'http://student.localhost:5197';
const recordings = new URL('../lesson-audio.local/en/', import.meta.url);
const { lines } = JSON.parse(await readFile(new URL('index.json', recordings), 'utf8'));
const index = lines.findIndex(line => line.startsWith('With the same resistor, what happens'));
assert.ok(index >= 0);
const sample = fileURLToPath(new URL(index + '.wav', recordings));
const evidence = new URL('../artifacts/student-live/', import.meta.url);
await mkdir(evidence, { recursive: true });
const root = new URL('../', import.meta.url);
const icons = createRequire(import.meta.url).resolve('lucide-react');
const built = await build({
  absWorkingDir: fileURLToPath(root),
  // Resolve the single-file icon build as CommonJS despite the package's
  // type=module declaration. No files are written into node_modules.
  plugins: [{ name: 'fixture-icons', setup(bundle) {
    bundle.onResolve({ filter: /^lucide-react$/ }, () => ({ path: icons + '.cjs' }));
    bundle.onLoad({ filter: /lucide-react\.js\.cjs$/ }, async () => ({ contents: await readFile(icons, 'utf8') }));
  } }],
  entryPoints: ['scripts/student-live-fixture.jsx', 'src/lib/lessonIntelligence.worker.js'],
  external: ['/lesson-ai.local/runtime/*'],
  write: false, bundle: true, format: 'esm', outdir: 'fixtures', jsx: 'automatic',
  define: { 'import.meta.env': '{"DEV":true,"PROD":false}', 'process.env.NODE_ENV': '"production"' },
});
const assets = new Map(built.outputFiles.map(file => [file.path.split(/[\\/]/).at(-1), file.text]));
const browser = await chromium.launch({
  ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'msedge' }),
  headless: true,
  args: ['--no-proxy-server', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
});
const page = await browser.newPage();
const failures = [];
const modelFiles = new Set();
page.on('console', message => {
  if (message.type() === 'error') console.error(message.text().slice(0, 320));
});
page.on('requestfailed', request => console.error(request.url(), request.failure()?.errorText));
page.on('pageerror', error => failures.push(error.message));
page.on('response', response => { if (response.status() >= 400) failures.push(response.url() + ' ' + response.status()); });
page.setDefaultTimeout(65000);
await page.context().route('**/*', async route => {
  const { origin, pathname } = new URL(route.request().url());
  if (origin !== base) return route.abort();
  if (pathname.startsWith('/src/lib/') && assets.has(pathname.slice(9))) {
    return route.fulfill({ body: assets.get(pathname.slice(9)),
      contentType: pathname.endsWith('.css') ? 'text/css' : 'text/javascript' });
  }
  if (pathname === '/src/services/liveVoiceWorklet.js' ||
    /^\/lesson-(?:ai\.local\/(?:runtime|models\/onnx-community\/moonshine-tiny-ONNX)|audio\.local\/en)\/[a-zA-Z0-9._/-]+$/.test(pathname)) {
    const path = fileURLToPath(new URL(pathname.slice(1), root));
    if (pathname.startsWith('/lesson-ai.local/')) modelFiles.add(pathname.split('/').at(-1));
    return route.fulfill({ path });
  }
  return route.abort();
});
await page.route(base + '/student-live-fixture', route => route.fulfill({
  contentType: 'text/html',
  body: `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <style>body{font:16px system-ui;background:#f5f5f7} *{box-sizing:border-box} p{margin:0}</style>
    <main id="main" class="visionary-workspace workspace-shell" data-role="student"></main>
    <link rel="stylesheet" href="/src/lib/student-live-fixture.css">
    <script>window.states = [];</script>
    <script type="module">
      window.heard = [];
      new MutationObserver(() => {
        const next = document.querySelector('.student-live')?.dataset.stateLive;
        if (next && next !== window.states.at(-1)) window.states.push(next);
      }).observe(document.querySelector('#main'), { attributes: true, subtree: true, childList: true });
      await import('/src/lib/student-live-fixture.js');
    </script>`,
}));
const state = async name => {
  await page.locator('.student-live[data-state-live="' + name + '"]').waitFor();
  console.log('Live', name);
};
const click = async name => {
  if (!['Switch section','Explain'].includes(name) && !await page.locator('.sl-panel').isVisible()) {
    await page.locator('.student-live').click();
  }
  await page.getByRole('button', { name, exact: true }).click();
};
async function shot(name) {
  await page.screenshot({ path: fileURLToPath(new URL(name + '.png', evidence)) });
}
try {
  await page.goto(base + '/student-live-fixture', { waitUntil: 'commit' });
  await state('idle');
  // Use one silent Web Audio input and start the public sample only after
  // the worklet is ready. No real device or external server is involved.
  await page.evaluate(async ({ reply, wav, source }) => {
    window.lessonReply = reply;
    const context = new AudioContext();
    const buffer = await context.decodeAudioData(Uint8Array.from(atob(wav), c => c.charCodeAt(0)).buffer);
    // Edge can load a worklet outside Playwright's request interception.
    // Give the browser the exact processor source without any local listener.
    const processor = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
    const prototype = Object.getPrototypeOf(context.audioWorklet);
    const addModule = prototype.addModule;
    prototype.addModule = function (url, options) {
      if (new URL(url, location.href).pathname !== '/src/services/liveVoiceWorklet.js') throw Error('Unexpected processor');
      return addModule.call(this, processor, options);
    };
    window.denied = true;
    navigator.mediaDevices.getUserMedia = async () => {
      if (window.denied) throw new DOMException('Mic denied', 'NotAllowedError');
      await context.resume();
      const destination = context.createMediaStreamDestination();
      window.playQuestion = () => {
        const clip = context.createBufferSource();
        clip.buffer = buffer;
        clip.connect(destination);
        clip.start();
      };
      return destination.stream;
    };
  }, {
    reply: lines[2], wav: (await readFile(sample)).toString('base64'),
    source: await readFile(new URL('src/services/liveVoiceWorklet.js', root), 'utf8'),
  });
  const motion = () => page.locator('.student-live .sl-water').evaluate(node => getComputedStyle(node).animationName);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  assert.equal(await motion(), 'live-current');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  assert.equal(await motion(), 'none');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  // Typed questions must work without a microphone or permission dialog.
  await page.locator('.student-live').click();
  await page.getByRole('textbox').fill('Explain this example');
  await click('Send message');
  await state('muted');
  await page.getByRole('dialog').getByText('Text only', { exact: true }).waitFor();
  await page.locator('.student-live .sl-phase').filter({ hasText: /^Text only$/ }).waitFor();
  await page.getByRole('button', { name: 'Start voice', exact: true }).waitFor();
  assert.equal(await motion(), 'live-current');
  await click('End Live');
  await state('ended');
  await page.evaluate(() => { window.heard.length = 0; });
  await click('Start Live');
  await state('paused');
  await page.getByText(/Allow microphone access/).waitFor();
  await shot('mic-denied');
  await page.evaluate(() => { window.denied = false; });
  await click('Retry microphone');
  await state('listening');
  await click('Dismiss');
  await click('Explain');
  await state('speaking');
  await shot('playback');
  await click('Mute microphone');
  await click('Pause Live');
  await state('paused');
  await click('Resume Live');
  await state('muted');
  await click('Switch section');
  await page.locator('.student-live').click();
  await page.getByRole('textbox').fill('How can I check my prediction?');
  await click('Send message');
  await state('speaking');
  assert.equal(await page.evaluate(() => window.heard.at(-1).area), 'Practice');
  await click('Stop response');
  await state('muted');
  for (const width of [768, 375]) {
    await page.setViewportSize({ width, height: 850 });
    await shot('live-' + width);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  }
  await click('Unmute microphone');
  await state('listening');
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await state('reconnecting');
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await state('listening');
  await page.evaluate(() => window.playQuestion());
  await page.waitForFunction(() => window.heard.length > 1 || document.querySelector('.student-live-notice'), null, { timeout: 65000 });
  const recognized = await page.evaluate(() => window.heard[1]?.text || '');
  if (!recognized) await shot('recognizer-unavailable');
  await click('End Live');
  await state('ended');
  const states = await page.evaluate(() => window.states);
  console.log({ states, transcript: recognized, files: [...modelFiles] });
  for (const name of ['connecting', 'listening', 'hearing', 'processing', 'speaking', 'muted', 'paused', 'reconnecting', 'ended']) {
    assert.ok(states.includes(name), name);
  }
  // The same control must move back across the breakpoint after a narrow
  // layout, including when the empty desktop slot occupies no space.
  await click('Switch section');
  await page.getByRole('heading', { name: 'Home' }).waitFor();
  for (const width of [1280, 390, 1280]) {
    await page.setViewportSize({ width, height: 850 });
    const inHeader = page.locator('.sp-home-header .student-live');
    await inHeader.waitFor({ state: width >= 768 ? 'visible' : 'detached' });
    await page.locator('.student-live').waitFor();
    assert.equal(await page.locator('.student-live').count(), 1);
  }
  assert.deepEqual(failures, []);
  assert.match(recognized, /resistor|current|voltage/i);
} catch (error) {
  console.error(failures, [...modelFiles], await page.evaluate(() => [window.states, document.body.innerText.slice(0, 500)]));
  throw error;
} finally {
  await browser.close();
}
