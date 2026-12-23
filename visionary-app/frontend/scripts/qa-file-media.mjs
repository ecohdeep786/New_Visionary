// Local-only browser coverage. Generate inert fixtures in memory. No copied
// documents, remote media, camera, microphone or hosted identities are used.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import sharp from 'sharp';
import { createStoredZip } from '../src/lib/workspaceFilesZip.js';
import { startCurriculumRealm } from './curriculum-realm.mjs';
import { fileSessions } from './file-sessions.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const databaseUrl = process.env.DATA_TEST_DATABASE_URL;
assert.ok(databaseUrl && ['127.0.0.1', 'localhost'].includes(new URL(databaseUrl).hostname) &&
  new URL(databaseUrl).pathname === '/visionary_data_test_kan42', 'Set a disposable loopback database.');
const offset = Number(process.env.FILES_MEDIA_OFFSET ?? 159);
assert.ok(Number.isSafeInteger(offset) && offset >= 0 && offset < 1000);
const evidence = join(root, 'artifacts/research/visionary-file/media');
await mkdir(evidence, { recursive: true });
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
const report = {
  commit: git('rev-parse', 'HEAD'), dirty: !!git('status', '--porcelain', '--', 'frontend', 'backend/upstream/backend/src'),
  environment: 'Local PostgreSQL, Firebase emulators, private local storage and headless Edge',
  checks: [], failures: [], limitations: [], blocked: [], downloads: [], screenshots: [], passed: false,
};
const note = message => { report.checks.push(message); console.log(message); };
const button = (area, name) => area.getByRole('button', { name, exact: true });
const wait = (locator, state = 'visible') => locator.waitFor({ state, timeout: 12000 });
const workDir = await mkdtemp(join(tmpdir(), 'visionary-file-media-'));
let realm, browser, activePage;

function monitor(page) {
  page.on('console', event => {
    if (!event.text().includes('blob:') || !/security policy/i.test(event.text())) return;
    const directive = event.text().match(/\b(img|media|frame|object|default)-src\b/)?.[0] ?? 'unknown';
    if (!report.blocked.includes(directive)) report.blocked.push(directive);
    console.log('Browser blocked a local preview under ' + directive);
  });
}

async function check(label, test) {
  try { await test(); note(label); }
  catch (error) {
    const reason = error.message.split('\n')[0].replace(/\bhttps?:\/\/\S+/g, '[URL]');
    report.failures.push({ label, reason });
    console.error('Failed ' + label + ' (' + reason + ')');
  }
}

function makePdf() {
  // A two-page PDF with text, an inert green marker and no forms or actions.
  const marks = '0.071 0.573 0.325 rg 30 160 340 45 re f\n' +
    '1 1 1 rg BT /F1 19 Tf 46 176 Td (Coordinate geometry) Tj ET\n' +
    '0.1 0.15 0.23 rg BT /F1 15 Tf 30 120 Td (Plot the points A and B.) Tj ET\n';
  const exercise = marks.replace('Coordinate geometry', 'Exercise two').replace('Plot the points A and B.', 'Find the midpoint.');
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R 6 0 R] /Count 2 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 240] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length ' + marks.length + ' >>\nstream\n' + marks + 'endstream',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 240] /Resources << /Font << /F1 4 0 R >> >> /Contents 7 0 R >>',
    '<< /Length ' + exercise.length + ' >>\nstream\n' + exercise + 'endstream'];
  let pdf = '%PDF-1.4\n', table = 'xref\n0 8\n0000000000 65535 f \n';
  objects.forEach((object, i) => {
    table += String(pdf.length).padStart(10, '0') + ' 00000 n \n';
    pdf += (i + 1) + ' 0 obj\n' + object + '\nendobj\n';
  });
  return Buffer.from(pdf + table + 'trailer\n<< /Size 8 /Root 1 0 R >>\nstartxref\n' + pdf.length + '\n%%EOF\n');
}

function makeWave() {
  const bytes = Buffer.alloc(44 + 16000 * 2);
  bytes.write('RIFF'); bytes.writeUInt32LE(bytes.length - 8, 4); bytes.write('WAVEfmt ', 8);
  bytes.writeUInt32LE(16, 16); bytes.writeUInt16LE(1, 20); bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(8000, 24); bytes.writeUInt32LE(16000, 28);
  bytes.writeUInt16LE(2, 32); bytes.writeUInt16LE(16, 34);
  bytes.write('data', 36); bytes.writeUInt32LE(bytes.length - 44, 40);
  for (let i = 0; i < 16000; i++) bytes.writeInt16LE(Math.round(500 * Math.sin(2 * Math.PI * 440 * i / 8000)), 44 + i * 2);
  return bytes;
}

async function fixtures() {
  const blank = await browser.newPage();
  const { png, video } = await blank.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 480; canvas.height = 300;
    const ctx = canvas.getContext('2d');
    const draw = x => {
      ctx.fillStyle = '#f2f7ff'; ctx.fillRect(0, 0, 480, 300);
      ctx.strokeStyle = '#cbd8ea'; ctx.lineWidth = 1;
      for (let y = 50; y <= 250; y += 40) { ctx.beginPath(); ctx.moveTo(40, y); ctx.lineTo(440, y); ctx.stroke(); }
      for (let i = 40; i <= 440; i += 40) { ctx.beginPath(); ctx.moveTo(i, 50); ctx.lineTo(i, 250); ctx.stroke(); }
      ctx.strokeStyle = '#1162c5'; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(40, 250); ctx.lineTo(440, 50); ctx.stroke();
      ctx.fillStyle = '#0b345f'; ctx.font = 'bold 18px sans-serif'; ctx.fillText('Distance over time', 40, 32);
      ctx.fillStyle = '#e96924'; ctx.beginPath(); ctx.arc(40 + 400 * x, 250 - 200 * x, 12, 0, 2 * Math.PI); ctx.fill();
    };
    draw(0.6);
    const png = canvas.toDataURL().split(',')[1];
    const type = ['video/webm;codecs=vp8', 'video/webm'].find(t => globalThis.MediaRecorder?.isTypeSupported(t));
    if (!type || !canvas.captureStream) return { png, video: null };
    const stream = canvas.captureStream(15), pieces = [];
    const recorder = new MediaRecorder(stream, { mimeType: type });
    recorder.ondataavailable = event => pieces.push(event.data);
    const done = new Promise((resolve, reject) => { recorder.onstop = resolve; recorder.onerror = reject; });
    recorder.start();
    for (let i = 0; i <= 24; i++) { draw(i / 24); await new Promise(resolve => setTimeout(resolve, 80)); }
    recorder.stop();
    await done;
    stream.getTracks().forEach(track => track.stop());
    return { png, video: Array.from(new Uint8Array(await new Blob(pieces).arrayBuffer())) };
  });
  await blank.close();
  const bytes = Buffer.from('Distance over time\n\nFind the gradient of the line.\nअपना उत्तर समझाएँ।\n');
  const archive = createStoredZip([{ name: 'Question.txt', bytes }]);
  if (!video?.length) report.limitations.push('This browser cannot create a local WebM fixture.');
  return [
    { name: '01 Question.txt', mimeType: 'text/plain', buffer: bytes, kind: 'text' },
    { name: '02 Graph.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64'), kind: 'image' },
    { name: '03 Lesson.pdf', mimeType: 'application/pdf', buffer: makePdf(), kind: 'pdf' },
    { name: '04 Tone.wav', mimeType: 'audio/wav', buffer: makeWave(), kind: 'audio' },
    ...(video?.length ? [{ name: '05 Motion.webm', mimeType: 'video/webm', buffer: Buffer.from(video), kind: 'video' }] : []),
    { name: '06 Exercises.zip', mimeType: 'application/zip', buffer: Buffer.from(await archive.arrayBuffer()), kind: 'archive' },
  ];
}

async function download(page, area, file, actor) {
  const [transfer] = await Promise.all([page.waitForEvent('download', { timeout: 12000 }), button(area, 'Download').click()]);
  const bytes = await readFile(await transfer.path());
  assert.equal(transfer.suggestedFilename(), file.name);
  assert.ok(bytes.equals(file.buffer), 'Downloaded bytes changed.');
  report.downloads.push({ actor, name: file.name, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') });
  await transfer.delete();
}

async function rendered(viewer, file) {
  const stage = viewer.locator('.files-viewer-stage');
  if (file.kind === 'text') {
    assert.equal(await stage.locator('pre').textContent(), file.buffer.toString());
  } else if (file.kind === 'image') {
    const img = stage.locator('img');
    await wait(img);
    const dimensions = await img.evaluate(async element => {
      try { await element.decode(); } catch { return null; }
      return [element.naturalWidth, element.naturalHeight];
    });
    assert.deepEqual(dimensions, [480, 300], 'PNG did not decode.');
  } else if (file.kind === 'pdf') {
    // An iframe or a PDF toolbar alone is not proof of page rendering.
    const pdf = stage.locator('iframe, canvas');
    await wait(pdf.first());
    for (let attempt = 0; attempt < 12; attempt++) {
      const pixels = await sharp(await stage.screenshot()).removeAlpha().raw().toBuffer();
      let marker = 0;
      for (let p = 0; p < pixels.length; p += 3) {
        if (Math.abs(pixels[p] - 18) < 12 && Math.abs(pixels[p + 1] - 146) < 12 && Math.abs(pixels[p + 2] - 83) < 12) marker++;
      }
      if (marker > 250) return;
      await delay(350);
    }
    assert.fail('The PDF marker did not appear in the rendered page.');
  } else if (file.kind === 'audio' || file.kind === 'video') {
    const media = stage.locator(file.kind);
    await wait(media);
    const state = await media.evaluate(async node => {
      node.muted = true;
      try {
        await Promise.race([node.play(), new Promise((_, reject) => setTimeout(() => reject(Error('timeout')), 8000))]);
        await new Promise(resolve => setTimeout(resolve, 420));
        node.pause();
      } catch { return { error: node.error?.code ?? 'no playback' }; }
      return { controls: node.controls, elapsed: node.currentTime, width: node.videoWidth, height: node.videoHeight };
    });
    assert.ok(state.controls && state.elapsed > 0.05, 'Playback failed ' + JSON.stringify(state));
    if (file.kind === 'video') assert.deepEqual([state.width,state.height], [480,300]);
  } else {
    await wait(stage.getByText('Preview unavailable', { exact: true }));
    await wait(stage.getByText('Download to view this file.', { exact: true }));
  }
}

async function zoom(viewer, kind) {
  const level = viewer.locator('.files-viewer-zoom');
  const surface = viewer.locator('.files-viewer-stage').locator('pre,img,iframe,canvas').first();
  const size = () => surface.evaluate(node => node.tagName === 'PRE' ?
    parseFloat(getComputedStyle(node).fontSize) : node.getBoundingClientRect().width);
  const original = await size();
  assert.equal(await level.textContent(), '100%');
  await button(viewer, 'Zoom in').click();
  assert.equal(await level.textContent(), '125%');
  assert.ok(await size() > original, kind + ' did not grow.');
  await button(viewer, 'Reset zoom').click();
  assert.equal(await size(), original);
  await button(viewer, 'Zoom out').click();
  assert.equal(await level.textContent(), '75%');
  assert.ok(await size() < original, kind + ' did not shrink.');
  await button(viewer, 'Reset zoom').click();
}

async function launch(page) {
  monitor(page);
  await page.locator('.workspace-apps-trigger').click();
  await page.getByRole('menuitem', { name: 'File', exact: true }).click();
  await page.locator('.files-empty').waitFor();
}

// The worktree server and the compiled product document have separate
// header paths. Exercise both from the same authenticated loopback context.
async function compiledPreviews(session, teacher, files) {
  const page = await teacher.page.context().newPage();
  activePage = page;
  monitor(page);
  const response = await page.goto('http://127.0.0.1:' + realm.apiPort + '/dashboard/files?view=my&sort=name');
  assert.equal(response.status(), 200);
  assert.equal(response.headers()['x-visionary-revision'], report.commit);
  const policy = response.headers()['content-security-policy'];
  assert.ok(policy, 'Compiled document lacks its content security policy.');
  report.documentSources = policy.split('; ').filter(s => /^(img|media|default|frame)-src /.test(s));
  const rows = page.locator('.files-row-name');
  await rows.nth(files.length - 1).waitFor();
  assert.deepEqual(await rows.allTextContents(), files.map(file => file.name));
  note('The authenticated compiled product document served the same File list with its own enforced response headers.');
  const inspector = page.locator('.files-inspector');
  const viewer = page.locator('.files-viewer');
  for (const file of files.filter(row => ['image', 'audio', 'video', 'pdf'].includes(row.kind))) {
    await rows.filter({ hasText: file.name }).click();
    await wait(inspector.getByText(file.name, { exact: true }).first());
    await button(inspector, 'Preview').click();
    await wait(viewer.locator('.files-viewer-title').getByText(file.name, { exact: true }));
    await check('Compiled document ' + file.kind + ' rendered', () => rendered(viewer, file));
    await session.capture(page, 'compiled-' + file.kind + '.png');
    await button(viewer, 'Close preview').click();
    await button(inspector, 'Close').click();
    await wait(inspector, 'hidden');
  }
  await page.close();
}

async function exercise(session, teacher, student, recipient, files) {
  const page = teacher.page;
  activePage = page;
  await launch(page);
  await launch(student.page);
  for (const { name, mimeType, buffer } of files) {
    await session.uploadFromMenu(page, { name, mimeType, buffer });
    const panel = page.locator('.files-upload-panel');
    await panel.getByText('Uploaded', { exact: true }).first().waitFor();
    await button(panel, 'Done').click();
  }
  await page.goto(realm.base + '/dashboard/files?view=my&sort=name');
  const rows = page.locator('.files-row-name');
  await rows.nth(files.length - 1).waitFor();
  assert.deepEqual(await rows.allTextContents(), files.map(file => file.name));
  note('A Teacher uploaded the generated fixtures from Connect. They persisted after a new File navigation.');
  const inspector = page.locator('.files-inspector');
  const viewer = page.locator('.files-viewer');
  const title = file => viewer.locator('.files-viewer-title').getByText(file.name, { exact: true });
  await rows.first().click();
  await wait(inspector.locator('.files-preview-text'));
  await button(inspector, 'Preview').click();
  await wait(title(files[0]));
  assert.ok(await button(viewer, 'Previous file').isDisabled());
  await button(viewer, 'Next file').click();
  await wait(title(files[1]));
  await button(viewer, 'Previous file').click();
  await wait(title(files[0]));
  await page.keyboard.press('ArrowRight');
  await wait(title(files[1]));
  await page.keyboard.press('ArrowLeft');
  await wait(title(files[0]));
  note('Next, Previous and both keyboard arrows followed the file order.');
  for (const [i, file] of files.entries()) {
    if (i) await button(viewer, 'Next file').click();
    await wait(title(file));
    await check(file.kind + ' preview rendered', () => rendered(viewer, file));
    if (file.kind === 'pdf') await check('PDF next and previous rendered the correct text and guarded both boundaries', async () => {
      const next = button(viewer, 'Next page'), previous = button(viewer, 'Previous page');
      assert.ok(await previous.isDisabled());
      await next.click();
      await viewer.locator('.file-pdf-page .sr-only').filter({ hasText: /Find the midpoint/ }).waitFor({ state: 'attached' });
      assert.ok(await next.isDisabled());
      await previous.click();
      await viewer.locator('.file-pdf-page .sr-only').filter({ hasText: /Coordinate geometry/ }).waitFor({ state: 'attached' });
    });
    await session.capture(page, 'teacher-' + file.kind + '.png');
    if (['text', 'image', 'pdf'].includes(file.kind)) {
      await check(file.kind + ' zoom in, reset and zoom out changed the content', () => zoom(viewer, file.kind));
    } else if (['audio', 'video'].includes(file.kind)) {
      await check(file.kind + ' has playback controls instead of zoom', async () => {
        assert.equal(await button(viewer, 'Zoom in').count(), 0);
        assert.equal(await viewer.locator(file.kind + '[controls]').count(), 1);
      });
    }
    await check(file.kind + ' Teacher download matched its name and bytes', () => download(page, viewer, file, 'teacher'));
  }
  assert.ok(await button(viewer, 'Next file').isDisabled());
  await page.keyboard.press('Escape');
  await wait(viewer, 'hidden');
  await wait(inspector.getByText('Download to view this file.', { exact: true }));
  assert.ok(await button(inspector, 'Preview').isDisabled());
  await session.capture(page, 'teacher-fallback.png');
  note('ZIP had an explicit unsupported preview, a working download and a disabled inspector preview.');
  await button(inspector, 'Close').click();
  await page.locator('.files-header-settings').click();
  const settings = page.getByRole('dialog');
  await settings.getByLabel('Open PDFs in full preview').check();
  await button(settings, 'Done').click();
  await page.reload();
  const pdf = files.find(file => file.kind === 'pdf');
  await rows.filter({ hasText: pdf.name }).click();
  await wait(title(pdf));
  await check('Preferred PDF opening mode survived reload and opened the full viewer', () => rendered(viewer, pdf));
  await button(viewer, 'Close preview').click();
  await button(inspector, 'Close').click();
  const image = files.find(file => file.kind === 'image');
  await rows.filter({ hasText: image.name }).first().click();
  await wait(inspector.locator('img.files-preview-image'));
  await button(inspector, 'Preview').click();
  await wait(title(image));
  await page.keyboard.press('Escape');
  await wait(viewer,'hidden');
  await check('Escape restored keyboard focus to Preview', async () => {
    assert.ok(await button(inspector, 'Preview').evaluate(node => node === document.activeElement));
  });
  await button(inspector, 'Share').click();
  const dialog = page.getByRole('dialog');
  await dialog.locator('#files-share-email').fill(recipient);
  await button(dialog.locator('.files-share-form'), 'Share').click();
  await dialog.getByText(recipient, { exact: true }).waitFor();
  await button(dialog, 'Close').last().click();
  const learner = student.page;
  activePage = learner;
  await learner.goto(realm.base + '/dashboard/files?view=shared');
  await learner.getByText(image.name, { exact:true }).first().tap();
  const details = learner.locator('.files-inspector');
  await wait(details.locator('img.files-preview-image'));
  assert.equal(await button(details, 'Rename').count(), 0);
  await button(details, 'Preview').tap();
  const preview = learner.locator('.files-viewer');
  await check('Student decoded the shared PNG on a 390 px touch screen', () => rendered(preview, image));
  await session.capture(learner, 'student-image.png');
  await check('Student PNG download matched the original', () => download(learner, preview, image, 'student'));
  await button(preview, 'Close preview').tap();
  await wait(preview, 'hidden');
}

try {
  process.env.DATA_WORKSPACE_SETTINGS_ENABLED = 'true';
  process.env.DATA_CLASSROOM_ENABLED = 'true';
  realm = await startCurriculumRealm({ root, workDir, databaseUrl, note, config: {
    base: 'http://127.0.0.1:' + (4320 + offset), apiPort: 3120 + offset, hubPort: 44320 + offset,
    authHost: '127.0.0.1:' + (59320 + offset), firestoreHost: '127.0.0.1:' + (58320 + offset),
    isolatedFrontendBuild: true, syntheticFiles: true, productionDocumentsCommit: report.commit,
  } });
  browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--no-proxy-server'] });
  report.edge = browser.version();
  const files = await fixtures();
  const password = 'Media-' + randomBytes(18).toString('hex');
  const addresses = [randomUUID() + '@example.test', randomUUID() + '@example.test'];
  for (const email of addresses) await realm.admin.createUser({ email, password, emailVerified: true });
  const session = fileSessions({ evidence, report, password, browser, realm });
  const teacher = await session.signInRole({ width: 1440, height: 950 }, addresses[0], 'Media Teacher', 'I am a Teacher');
  const student = await session.signIn({ width: 390, height: 844 }, addresses[1], 'Media Learner');
  await exercise(session, teacher, student, addresses[1], files);
  await compiledPreviews(session, teacher, files);
  report.passed = !report.failures.length && !report.limitations.length && !report.blocked.length;
  assert.ok(report.passed, 'See media/report.json for failures, skipped checks and blocked preview resources.');
} catch (error) {
  if (!report.failures.length && activePage) {
    await activePage.screenshot({ path: join(evidence, 'stopped.png') }).catch(() => {});
  }
  throw error;
} finally {
  await writeFile(join(evidence, 'report.json'), JSON.stringify(report,null,2) + '\n');
  await browser?.close();
  await realm?.close();
  await rm(workDir, { recursive: true, force: true });
}
