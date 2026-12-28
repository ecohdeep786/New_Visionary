import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const button = (target, name) => target.getByRole('button', { name, exact: true });

function twoPageExercise() {
  const page = content => '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 480 320] /Resources << /Font << /F1 7 0 R >> >> /Contents ' + content + ' 0 R >>';
  const exercise = (title, width) => {
    const commands = [
      '0.08 0.15 0.29 rg BT /F1 18 Tf 40 268 Td (' + title + ') Tj ET',
      '0.14 0.42 0.8 rg 40 180 400 34 re f',
      '0.07 0.58 0.39 rg 40 108 ' + width + ' 34 re f',
      '0.08 0.15 0.29 rg BT /F1 13 Tf 40 52 Td (What fraction of the blue bar is green?) Tj ET',
    ].join('\n') + '\n';
    return '<< /Length ' + commands.length + ' >>\nstream\n' + commands + 'endstream';
  };
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>',
    page(5), page(6), exercise('01    Comparing lengths', 300), exercise('02    Comparing lengths', 200),
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  let file = '%PDF-1.4\n';
  let xref = 'xref\n0 8\n0000000000 65535 f \n';
  objects.forEach((object, i) => {
    xref += String(file.length).padStart(10, '0') + ' 00000 n \n';
    file += (i + 1) + ' 0 obj\n' + object + '\nendobj\n';
  });
  return Buffer.from(file + xref + 'trailer\n<< /Size 8 /Root 1 0 R >>\nstartxref\n' + file.length + '\n%%EOF\n');
}

async function diagram(page) {
  const bytes = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 640; canvas.height = 400;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#f7faff'; ctx.fillRect(0, 0, 640, 400);
    ctx.fillStyle = '#182b48'; ctx.font = '600 26px system-ui'; ctx.fillText('Coordinate grids', 42, 50);
    ctx.strokeStyle = '#d6e3f4';
    for (let x = 64; x < 600; x += 32) { ctx.beginPath(); ctx.moveTo(x, 80); ctx.lineTo(x, 352); ctx.stroke(); }
    for (let y = 80; y < 360; y += 20) { ctx.beginPath(); ctx.moveTo(64, y); ctx.lineTo(576, y); ctx.stroke(); }
    ctx.strokeStyle = '#0068c7'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(96, 320); ctx.lineTo(352, 180); ctx.lineTo(544, 120); ctx.stroke();
    ctx.fillStyle = '#057848'; ctx.beginPath(); ctx.arc(352, 180, 7, 0, 2 * Math.PI); ctx.fill();
    return canvas.toDataURL().split(',')[1];
  });
  return Buffer.from(bytes, 'base64');
}

async function verifyPoint(page, kind, capture) {
  const pdf = kind === 'pdf';
  const viewer = page.locator('.files-viewer');
  const stage = viewer.locator('.files-viewer-stage');
  const pin = button(viewer, 'Pin a comment');
  const target = stage.locator('.file-point-target');
  const marker = stage.locator('.file-point-marker');
  const text = pdf ? 'Explain why this bar is half as long.' : 'What changes at the green point?';
  const thread = viewer.locator('.files-viewer-comment').filter({ hasText: text });
  if (pdf) {
    await button(stage, 'Next page').click();
    await stage.getByText('Page 2 of 2', { exact: true }).waitFor();
  }
  await pin.click();
  if (pdf) {
    const bounds = await target.boundingBox();
    assert.ok(bounds?.width && bounds.height);
    await target.click({ position: { x: bounds.width * 0.4, y: bounds.height * 0.6 } });
  } else {
    await target.press('ArrowRight');
    await target.press('ArrowUp');
    await target.press('Enter');
  }
  const field = viewer.locator('textarea');
  await field.fill(text);
  const [receipt] = await Promise.all([
    page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname.endsWith('/comments')),
    button(viewer, 'Comment').click(),
  ]);
  assert.ok(receipt.ok());
  const { anchor } = (await receipt.json()).comment;
  assert.equal(anchor.revision, 1);
  assert.equal(anchor.page, pdf ? 2 : null);
  assert.ok(Math.abs(anchor.x - (pdf ? 0.4 : 0.55)) < 0.01);
  assert.ok(Math.abs(anchor.y - (pdf ? 0.6 : 0.45)) < 0.01);
  await thread.waitFor();
  await marker.waitFor();
  if (pdf) {
    await button(stage, 'Previous page').click();
    await marker.waitFor({ state: 'detached' });
  } else {
    await button(viewer, 'Zoom in').click();
  }
  await thread.locator('.file-point-jump').click();
  await stage.locator('.file-point-marker[aria-pressed="true"]').waitFor();
  const point = await marker.boundingBox();
  const paper = await stage.locator('.file-point-paper').boundingBox();
  assert.ok(Math.abs((point.x + point.width / 2 - paper.x) / paper.width - anchor.x) < 0.01);
  assert.ok(Math.abs((point.y + point.height / 2 - paper.y) / paper.height - anchor.y) < 0.01);
  await marker.click();
  assert.equal(await thread.getAttribute('data-highlight'), 'true');
  await capture(page, 'teacher-location-' + kind + '.png');
  await button(viewer, 'Close preview').click();
  await viewer.waitFor({ state: 'hidden' });
}

export async function verifyFileAnchors({ page, uploadFromMenu, capture, note }) {
  const origin = new URL(page.url());
  assert.ok(['127.0.0.1', 'localhost', 'teacher.localhost'].includes(origin.hostname));
  const home = origin.origin + '/dashboard/files?view=my';
  const suffix = randomUUID().slice(0, 8);
  for (const kind of ['image', 'pdf']) {
    await page.goto(home);
    await page.locator('.files-new-button:enabled').waitFor();
    const name = kind === 'pdf' ? 'Comparing lengths ' + suffix + '.pdf' : 'Coordinate grids ' + suffix + '.png';
    await uploadFromMenu(page, { name, mimeType: kind === 'pdf' ? 'application/pdf' : 'image/png',
      buffer: kind === 'pdf' ? twoPageExercise() : await diagram(page) });
    const upload = page.locator('.files-upload-panel');
    await upload.getByText('Uploaded', { exact: true }).first().waitFor();
    await button(upload, 'Done').click();
    const row = page.locator('.files-row').filter({ has: page.getByText(name, { exact: true }) });
    await row.locator('.files-row-main').click();
    const viewer = page.locator('.files-viewer');
    if (!await viewer.isVisible()) await button(page.locator('.files-inspector'), 'Preview').click();
    await verifyPoint(page, kind, capture);
  }
  note('Teacher pinned feedback by keyboard on a graph and by pointer on page two of a PDF. Marker positions matched the saved coordinates after zoom and page navigation.');
}
