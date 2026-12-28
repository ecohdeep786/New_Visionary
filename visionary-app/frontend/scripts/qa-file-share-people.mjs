// Run with Node from visionary-app after building backend/upstream/backend.
// Use only the disposable local DATA_TEST_DATABASE_URL and a free FILES_QA_OFFSET.
// --before records legacy single-recipient behavior on 0347d075a.
// All users, addresses and uploads are disposable emulator fixtures.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { startCurriculumRealm } from './curriculum-realm.mjs';
import { fileSessions } from './file-sessions.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const databaseUrl = process.env.DATA_TEST_DATABASE_URL;
assert.ok(databaseUrl && new URL(databaseUrl).hostname === '127.0.0.1' &&
  new URL(databaseUrl).pathname === '/visionary_data_test_kan42', 'Expected a disposable local database.');
const offset = Number(process.env.FILES_QA_OFFSET ?? 89);
assert.ok(Number.isInteger(offset) && offset > 0 && offset < 1000);
const base = 'http://127.0.0.1:' + (4320 + offset);
const home = base + '/dashboard/files';
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
assert.equal(git('status', '--porcelain', '--', 'frontend/src', 'backend/upstream/backend/src'), '');
const commit = git('rev-parse', 'HEAD');
const before = process.argv.includes('--before');
if (before) assert.equal(commit, '0347d075ae98105fd26c8ded828b36a69125ddcd');
const workDir = await mkdtemp(join(tmpdir(), 'visionary-file-share-people-'));
const evidence = join(root, 'artifacts/research/visionary-file/share-people', before ? 'before' : 'after', commit.slice(0, 9) + '-' + Date.now());
await mkdir(evidence, { recursive: true });
const report = {
  commit, started: new Date(), environment: 'Local PostgreSQL and storage, Firebase emulators, Edge with touch',
  before, roles: [], screenshots: [], viewports: [], checks: [], browserErrors: [],
  findings: [], accessibility: [], focus: [], attempts: [], contrast: [],
};
const note = message => { report.checks.push(message); console.log(message); };
const wide = { width: 1440, height: 900 };
const phone = { width: 390, height: 844 };
const narrow = { width: 320, height: 640 };
const emails = ['science.teacher', 'asha.student', 'ravi.student', 'other.student'].map(name => name + '@example.test');
const button = (target, name) => target.getByRole('button', { name, exact: true });
const row = (page, name) => page.locator('.files-row').filter({ has: page.getByText(name, { exact: true }) });
const itemPath = item => '/items/' + item.id;
const pair = emails.slice(1, 3).join(', ');
const missing = 'unknown.learner@example.test';
const unverified = 'unverified.learner@example.test';
const issues = message => { report.findings.push(message); console.log('Finding', message); };
const flush = () => writeFile(join(evidence, 'report.json'), JSON.stringify(report, null, 2));

async function files({ page, identity }, path, data, status = data ? 201 : 200) {
  const endpoint = base + '/api/workspaces/' + identity.workspaceId + '/files' + path;
  const headers = { Accept: 'application/json', 'X-Visionary-Account': identity.personId };
  if (data) {
    const csrf = await page.request.get(base + '/api/auth/csrf');
    headers['X-CSRF-Token'] = (await csrf.json()).token;
    headers.Origin = base;
  }
  const response = data
    ? await page.request.post(endpoint, { headers, data: { version: 1, commandId: randomUUID(), ...data } })
    : await page.request.get(endpoint, { headers });
  assert.equal(response.status(), status, 'Unexpected status on ' + path.replace(/[0-9a-f-]{36}/gi, 'id'));
  if (status >= 400) return;
  return response.headers()['content-type']?.includes('application/json') ? response.json() : response.text();
}


let realm, browser, sessions, ownerPage;

async function signedInSetup(owner, name, bytes) {
  const { page } = owner;
  await page.locator('.files-new-button:enabled').waitFor();
  await sessions.uploadFromMenu(page, { name, mimeType: 'text/plain', buffer: Buffer.from(bytes) });
  const upload = page.locator('.files-upload-panel');
  const success = upload.getByText('Uploaded', { exact: true });
  const retry = button(upload, 'Try again');
  await success.or(retry).first().waitFor();
  if (await retry.isVisible()) {
    issues('Fixture upload needed retry. Inspect upload responses.');
    await sessions.capture(page, 'fixture-upload-failed.png');
    await retry.click();
  }
  await success.waitFor();
  await button(upload, 'Done').click();
  await upload.waitFor({ state: 'hidden' });
  await row(page, name).waitFor();
  const item = (await files(owner, '?view=my')).items.find(entry => entry.name === name);
  assert.ok(item, 'Teacher upload missing');
  return item;
}

async function openShare(page, item) {
  await page.goto(home + '?view=my');
  await row(page, item.name).getByRole('button', { name: /More actions/ }).click();
  await page.getByRole('menuitem', { name: 'Share', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Share', exact: true });
  await dialog.locator('#files-share-email:enabled').waitFor();
  return dialog;
}

async function exitDialog(page, dialog) {
  await page.locator('.files-dialog:not([aria-busy="true"])').waitFor();
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
}

async function paste(page, field, text) {
  await page.bringToFront();
  await field.focus();
  await field.press('Control+a');
  await page.evaluate(value => navigator.clipboard.writeText(value), text);
  await field.press('Control+v');
  assert.equal((await field.inputValue()).replace(/\s/g, ''), text.replace(/\s/g, ''));
}

async function focusState(page, label) {
  // Allow the dialog's focus trap to settle after a disabled submit button remounts.
  await page.waitForFunction(() => document.querySelector('.files-dialog')?.contains(document.activeElement),
    undefined, { timeout: 800 }).catch(() => false);
  const state = await page.evaluate(() => {
    const el = document.activeElement;
    return { inside: Boolean(el?.closest('.files-dialog')), tag: el?.tagName,
      name: el === document.body ? 'body' : el?.id || el?.getAttribute('aria-label')
      || el?.textContent?.trim().slice(0, 50) || el?.nodeName };
  });
  report.focus.push({ label, ...state });
  if (!state.inside) issues('Focus left the active dialog at ' + label);
  return state;
}

// Check unresolved text contrast against computed colors. Use the browser's
// own sRGB parser and alpha compositing. Skip disabled and visually hidden text.
async function measureContrast(dialog, label) {
  const rows = await dialog.evaluate(scope => {
    const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    const luminance = rgb => [0.2126, 0.7152, 0.0722].reduce((sum, weight, i) => {
      const c = rgb[i] / 255;
      return sum + weight * (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    }, 0);
    function paint(color) {
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 1, 1);
      return Array.from(ctx.getImageData(0, 0, 1, 1).data.slice(0, 3));
    }
    const results = [];
    for (const element of scope.querySelectorAll('*')) {
      if (element.closest('svg, .sr-only, [aria-hidden=true], :disabled, [aria-disabled=true]')) continue;
      if (!element.getClientRects().length || element.getBoundingClientRect().width < 2) continue;
      const placeholder = element.matches('input[placeholder]') && !element.value;
      const text = placeholder ? element.placeholder : element.matches('input') ? element.value
        : element.matches('select') ? element.selectedOptions[0]?.text || '' : [...element.childNodes]
        .filter(node => node.nodeType === Node.TEXT_NODE).map(node => node.textContent.trim()).join(' ');
      if (!text.trim()) continue;
      const style = getComputedStyle(element, placeholder ? '::placeholder' : null);
      if (style.visibility !== 'visible') continue;
      const layers = [];
      let manual = false;
      for (let node = element; node; node = node.parentElement) {
        const s = getComputedStyle(node);
        if (s.backgroundImage !== 'none' || Number(s.opacity) !== 1) manual = true;
        layers.unshift(s.backgroundColor);
        if (node === scope) break;
      }
      paint('#ffffff');
      const background = layers.map(paint).at(-1);
      const foreground = paint(style.color);
      const [a, b] = [luminance(foreground), luminance(background)].sort((x, y) => x - y);
      const ratio = (b + 0.05) / (a + 0.05);
      const size = parseFloat(style.fontSize);
      const minimum = size >= 24 || (size >= 18.667 && Number(style.fontWeight) >= 700) ? 3 : 4.5;
      const control = element.closest('button, input, label, select');
      results.push({ label: text.trim().slice(0, 60), ratio: Number(ratio.toFixed(3)), minimum,
        manual, foreground, background, control: Boolean(control), passes: ratio >= minimum });
    }
    return results;
  });
  report.contrast.push({ label, rows });
  const failed = rows.filter(entry => !entry.manual && !entry.passes);
  if (failed.length) issues('Check text contrast at ' + label + ' for ' + failed.map(row => row.label).join(', '));
}

async function capture(page, dialog, label, scan = false) {
  await page.evaluate(() => document.fonts.ready);
  const metrics = await dialog.evaluate(el => {
    const box = el.getBoundingClientRect();
    const controls = [...el.querySelectorAll('button, select, input, summary')].filter(node =>
      node.getClientRects().length && !node.closest('[aria-hidden=true]') && getComputedStyle(node).visibility !== 'hidden');
    const bad = controls.filter(node => {
      const rect = node.getBoundingClientRect();
      return rect.left < -1 || rect.right > innerWidth + 1 || rect.width < 24 || rect.height < 24;
    }).map(node => node.id || node.getAttribute('aria-label') || node.innerText.slice(0, 38));
    return { width: innerWidth, height: innerHeight, top: box.top, bottom: box.bottom,
      overflow: Math.max(el.scrollWidth - el.clientWidth, document.documentElement.scrollWidth - innerWidth), bad };
  });
  report.viewports.push({ label, ...metrics });
  if (metrics.overflow > 1 || metrics.bad.length || metrics.top < -1 || metrics.bottom > metrics.height + 1) {
    issues('Inspect modal size and targets at ' + label);
  }
  await focusState(page, label);
  await measureContrast(dialog, label);
  await sessions.capture(page, label + '.png');
  if (scan) {
    const result = await dialog.evaluate(async el => {
      const scan = await window.axe.run(el, {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
      });
      return { passes: scan.passes.length, manual: scan.incomplete.map(issue => issue.id),
        violations: scan.violations.map(issue => ({ id: issue.id, severity: issue.impact,
          examples: issue.nodes.slice(0, 3).map(node => ({ target: node.target, detail: node.failureSummary })) })) };
    });
    report.accessibility.push({ label, ...result });
    if (result.violations.length) issues('Review accessibility findings at ' + label);
  }
  await flush();
}


try {
  console.log('Evidence', evidence);
  process.env.DATA_WORKSPACE_SETTINGS_ENABLED = 'true';
  realm = await startCurriculumRealm({ root, workDir, databaseUrl, note, config: {
    base, apiPort: 3120 + offset, hubPort: 44320 + offset,
    authHost: '127.0.0.1:' + (59320 + offset), firestoreHost: '127.0.0.1:' + (58320 + offset),
    isolatedFrontendBuild: true, syntheticFiles: true, productionDocumentsCommit: commit,
  } });
  browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--no-proxy-server'] });
  report.browser = browser.version();
  const password = 'Share-' + randomBytes(16).toString('hex');
  sessions = fileSessions({ browser, realm, evidence, report, password });
  for (const email of emails) await realm.admin.createUser({ email, password, emailVerified: true });
  await realm.admin.createUser({ email: unverified, password, emailVerified: false });
  const [owner, learner, peer] = await Promise.all([
    sessions.signInRole(wide, emails[0], 'Meera Rao', 'I am a Teacher'),
    sessions.signIn(phone, emails[1], 'Asha Sen'),
    sessions.signIn(wide, emails[2], 'Ravi Shah'),
  ]);
  const other = await sessions.signIn(wide, emails[3], 'Arun Das');
  for (const { page, identity } of [owner, learner, peer, other]) {
    page.setDefaultTimeout(18000);
    page.on('pageerror', error => report.browserErrors.push(error.message.slice(0, 150)));
    report.roles.push(identity.role);
  }
  assert.deepEqual(report.roles, ['teacher', 'student', 'student', 'student']);
  ownerPage = owner.page;
  const page = owner.page, mobile = learner.page;

  await page.addInitScript({ path: join(root, 'frontend/node_modules/axe-core/axe.min.js') });
  report.uploadResponses = [];
  page.on('response', res => {
    const path = new URL(res.url()).pathname;
    if (path.includes('/files/uploads')) report.uploadResponses.push({
      method: res.request().method(), stage: path.split('/uploads')[1].replace(/[0-9a-f-]{36}/gi, 'id'), status: res.status(),
    });
  });
  await page.goto(home + '?view=my');
  await page.bringToFront();
  await page.getByText('No files yet', { exact: true }).first().waitFor();
  const bytes = 'Explain which temperature changed the most.';
  const main = await signedInSetup(owner, 'Weather observations.txt', bytes);
  const second = await signedInSetup(owner, 'Group feedback.txt', 'Always keep a copy of the notes.');
  const grants = async item => (await files(owner, itemPath(item) + '/shares')).shares;
  const denied = async (actor, item) => files(actor, itemPath(item) + '/content', null, 404);
  const assertPrivate = async item => {
    assert.equal((await grants(item)).length, 0);
    for (const actor of [learner, peer, other]) await denied(actor, item);
  };
  const posts = [];
  page.on('request', request => {
    if (request.method() !== 'POST' || !new URL(request.url()).pathname.endsWith('/shares')) return;
    const data = request.postDataJSON();
    posts.push(data);
    report.attempts.push({ role: data.capability, recipients: data.emails?.length ?? 1 });
  });
  await assertPrivate(main);
  let dialog = await openShare(page, main);
  const field = page.locator('#files-share-email');
  const form = page.locator('.files-share-form');
  const role = form.getByLabel('Access', { exact: true });
  const one = button(form, 'Share');
  await focusState(page, 'initial');
  await role.selectOption('commenter');
  await paste(page, field, pair);
  for (const [viewport, suffix] of [[wide, 'wide'], [phone, 'phone'], [narrow, '320']]) {
    await page.setViewportSize(viewport);
    await field.scrollIntoViewIfNeeded();
    await capture(page, dialog, '01-pair-' + suffix, true);
  }
  await page.setViewportSize(wide);
  const review = button(form, 'Review access');
  const plan = form.getByRole('list', { name: 'People to add', exact: true });
  const alert = form.getByRole('alert');
  const approve = button(form, 'Share with 2 people');
  const back = button(form, 'Back');
  const waitReady = async () => page.locator('.files-dialog:not([aria-busy="true"])').waitFor();
  const verifyFocus = async (locator, label) => {
    await locator.waitFor();
    await page.waitForFunction(el => el === document.activeElement, await locator.elementHandle(),
      { timeout: 800 }).catch(() => false);
    if (!await locator.evaluate(el => el === document.activeElement)) issues('Unexpected focus at ' + label);
  };
  const enterReview = async (addresses, roleText) => {
    const sent = posts.length;
    await review.press('Enter');
    await plan.waitFor();
    const heading = form.getByRole('heading', { name: 'Review access', exact: true });
    await verifyFocus(heading, 'review heading');
    await form.getByText(/No email will be sent/i).waitFor();
    const lines = plan.getByRole('listitem');
    assert.equal(await lines.count(), addresses.length);
    assert.deepEqual(await lines.locator('bdi').allTextContents(), addresses);
    for (const entry of await lines.all()) assert.ok((await entry.innerText()).includes(roleText));
    assert.equal(posts.length, sent);
  };
  const submitGroup = async (item, status, code = null) => {
    const [response] = await Promise.all([
      page.waitForResponse(result => result.request().method() === 'POST' &&
        new URL(result.url()).pathname.endsWith(itemPath(item) + '/shares')),
      approve.click(),
    ]);
    assert.equal(response.status(), status, 'Unexpected share response');
    if (code) {
      const payload = JSON.stringify(await response.json());
      assert.ok(payload.includes(code), 'Missing generic ' + code + ' error');
      if (status === 404) {
        for (const address of [...emails, missing, unverified]) assert.ok(!payload.includes(address));
      }
      await alert.waitFor();
    }
    await waitReady();
    return response;
  };
  if (before) {
    report.nativeInput = await field.evaluate(el => ({
      type: el.type, multiple: el.multiple, valid: el.validity.valid, message: el.validationMessage,
    }));
    assert.equal(report.nativeInput.multiple, false);
    assert.equal(report.nativeInput.valid, false);
    await one.click();
    assert.equal(posts.length, 0);
    await assertPrivate(main);
    note('The legacy email input rejected two addresses before sending a request. Both intended students remained blocked.');
  } else {

    await enterReview(emails.slice(1, 3), 'Can comment');
    await capture(page, dialog, '02-review-wide', true);
    await page.keyboard.press('Tab');
    await verifyFocus(plan, 'first Tab into recipient list');
    await page.keyboard.press('Tab');
    await verifyFocus(back, 'next Tab to Back');
    await page.keyboard.press('Enter');
    await verifyFocus(field, 'Back to email field');
    assert.equal(await field.inputValue(), pair);
    assert.equal(await role.inputValue(), 'commenter');
    assert.equal(posts.length, 0);
    await enterReview(emails.slice(1, 3), 'Can comment');
    for (const [viewport, suffix] of [[phone, 'phone'], [narrow, '320']]) {
      await page.setViewportSize(viewport);
      await capture(page, dialog, '02-review-' + suffix, true);
      assert.ok(await approve.isEnabled());
    }
    await exitDialog(page, dialog);
    await assertPrivate(main);
    assert.equal(posts.length, 0);
    note('Keyboard review listed exactly two named commenters. Back preserved input and role. Escape did not grant access.');

    await page.setViewportSize(phone);
    dialog = await openShare(page, main);
    assert.equal(await field.inputValue(), '');
    const twenty = Array.from({ length: 20 }, (_, i) => 'synthetic.' + i + '@example.test');
    const invalid = [
      ['malformed', emails[1] + ', unfinished@', /complete email addresses/i],
      ['duplicate', emails[1] + ', ' + emails[1].toUpperCase(), /repeated email addresses/i],
      ['limit', [...twenty, emails[1]].join(', '), /up to 20/i],
    ];
    for (const [label, value, expected] of invalid) {
      await paste(page, field, value);
      await review.click();
      await alert.filter({ hasText: expected }).waitFor();
      await verifyFocus(field, label + ' correction');
      assert.equal(await field.getAttribute('aria-invalid'), 'true');
      assert.equal(posts.length, 0);
      await capture(page, dialog, '03-' + label, label === 'malformed');
    }
    await paste(page, field, twenty.join(', '));
    await enterReview(twenty, 'Can view');
    await button(form, 'Share with 20 people').waitFor();
    await plan.getByRole('listitem').last().scrollIntoViewIfNeeded();
    await capture(page, dialog, '03-twenty', true);
    await back.click();
    assert.equal(posts.length, 0);
    await assertPrivate(main);
    note('Malformed and case-duplicate entries and a 21st address were blocked before submission. A 20-person draft could be reviewed and cancelled.');

    for (const addresses of [[emails[1]], [emails[1], 'bad@'], [emails[1], emails[1]], [...twenty, emails[1]]]) {
      await files(owner, itemPath(main) + '/shares', { emails: addresses, capability: 'viewer' }, 400);
    }
    await assertPrivate(main);
    note('The server independently rejected lists of 1, 21, malformed and duplicate addresses without granting access.');

    const privacy = [];
    for (const [suffix, unavailable] of [['absent', missing], ['unverified', unverified]]) {
      await paste(page, field, [emails[1], unavailable].join(', '));
      await enterReview([emails[1], unavailable], 'Can view');
      await submitGroup(main, 404, 'recipient_unavailable');
      const text = await alert.innerText();
      assert.match(text, /unavailable/i);
      assert.ok(!text.includes('@'));
      privacy.push(text);
      await capture(page, dialog, '06-' + suffix, true);
      await assertPrivate(main);
      await back.click();
    }
    assert.equal(privacy[0], privacy[1]);
    note('The same general correction appeared for missing and unverified accounts. Neither batch granted the eligible student partial access.');

    await paste(page, field, pair);
    await role.selectOption('commenter');
    await enterReview(emails.slice(1, 3), 'Can comment');
    const endpoint = '**/files' + itemPath(main) + '/shares';
    let originalStatus;
    const dropAcknowledgement = async route => {
      if (route.request().method() !== 'POST' || originalStatus) return route.continue();
      const delivered = await route.fetch();
      originalStatus = delivered.status();
      if (delivered.ok()) return route.abort('failed');
      return route.fulfill({ response: delivered });
    };
    const preceding = posts.length;
    await page.route(endpoint, dropAcknowledgement);
    try {
      await approve.tap();
      await alert.waitFor();
      assert.equal(originalStatus, 201);
      await waitReady();
      await capture(page, dialog, '07-lost-response', true);
    } finally { await page.unroute(endpoint, dropAcknowledgement); }
    const original = await grants(main);
    assert.equal(original.length, 2);
    const ids = list => list.map(entry => entry.id).sort();
    await submitGroup(main, 201);
    await dialog.getByText('Sharing confirmed for 2 people.', { exact: true }).waitFor();
    assert.equal(posts.length, preceding + 2);
    const [first, replay] = posts.slice(preceding);
    assert.ok(first.commandId);
    assert.deepEqual(first, replay);
    assert.deepEqual(first.emails, emails.slice(1, 3));
    assert.equal(first.capability, 'commenter');
    const saved = await grants(main);
    assert.deepEqual(ids(saved), ids(original));
    assert.deepEqual(saved.map(entry => entry.recipientEmail).sort(), emails.slice(1, 3).sort());
    assert.ok(saved.every(entry => entry.capability === 'commenter' && !entry.inherited && !entry.viaLink));
    report.replay = { originalStatus, retryStatus: 201, samePayload: true, originalGrants: 2, duplicateGrants: 0 };
    await capture(page, dialog, '08-confirmed-phone', true);
    await page.setViewportSize(wide);
    await capture(page, dialog, '08-confirmed-wide', true);
    note('The service committed two grants before the reply was lost. Retrying sent the identical command and returned exactly the original grant IDs.');

  }
  await exitDialog(page, dialog);
  await page.setViewportSize(wide);
  dialog = await openShare(page, second);
  await field.fill(unverified);
  await one.click();
  const singleError = form.getByRole('alert');
  await singleError.waitFor();
  assert.ok(!(await singleError.innerText()).includes(unverified));
  await capture(page, dialog, '04-single-error', true);
  await assertPrivate(second);
  await field.fill(emails[1]);
  await role.selectOption('editor');
  await one.click();
  await dialog.getByText('Direct access', { exact: true }).waitFor();
  await page.locator('.files-dialog:not([aria-busy="true"])').waitFor();
  assert.equal((await files(learner, itemPath(second))).item.capability, 'editor');
  await denied(peer, second);
  await denied(other, second);
  await capture(page, dialog, '05-single-editor', true);
  note('A single unverified account received no access. Correcting it and choosing editor granted only that learner access.');
  await exitDialog(page, dialog);

  if (!before) {
    const existing = await grants(second);
    assert.equal(existing.length, 1);
    await page.setViewportSize(phone);
    dialog = await openShare(page, second);
    await paste(page, field, [emails[2], emails[1]].join(', '));
    await enterReview([emails[2], emails[1]], 'Can view');
    await submitGroup(second, 409, 'direct_share_exists');
    assert.match(await alert.innerText(), /already has direct access/i);
    await capture(page, dialog, '09-direct-conflict', true);
    const final = await grants(second);
    assert.equal(final.length, 1);
    assert.equal(final[0].id, existing[0].id);
    assert.equal(final[0].capability, 'editor');
    assert.equal((await files(learner, itemPath(second))).item.capability, 'editor');
    await denied(peer, second);
    await denied(other, second);
    await exitDialog(page, dialog);
    note('An existing editor blocked the entire viewer batch. The editor stayed an editor and the first listed new person got no access.');

    for (const [actor, suffix] of [[learner, 'phone'], [peer, 'wide']]) {
      const student = actor.page;
      await student.goto(home + '?view=shared');
      await row(student, main.name).locator('.files-row-main').click();
      const pane = student.locator('.files-inspector');
      await pane.locator('.files-preview-text').waitFor();
      assert.equal(await pane.locator('.files-preview-text').textContent(), bytes);
      assert.equal((await files(actor, itemPath(main))).item.capability, 'commenter');
      await files(actor, itemPath(main) + '/rename', { name: 'Blocked.txt' }, 404);
      await button(pane, 'Preview').click();
      await student.locator('.files-viewer-comment-form textarea').waitFor();
      await sessions.capture(student, '10-commenter-' + suffix + '.png');
    }
    const feedback = mobile.locator('.files-viewer-comment-form');
    await feedback.locator('textarea').fill('Should we compare day and night shifts?');
    await button(feedback, 'Comment').tap();
    await peer.page.locator('.files-viewer-comment').getByText('Should we compare day and night shifts?', { exact: true }).waitFor();
    assert.equal((await files(owner, itemPath(main) + '/comments')).comments.length, 1);
    await other.page.goto(home + '?item=' + main.id);
    await button(other.page.locator('.files-inspector'), 'Request access').waitFor();
    assert.ok(!(await other.page.locator('body').innerText()).includes(main.name));
    await denied(other, main);
    await sessions.capture(other.page, '11-unrelated-denied.png');
    note('Both separate student sessions found the shared original and exchanged visible feedback. Neither could rename it. The unrelated student could not read the file or its private name.');
  }

  assert.deepEqual(report.browserErrors, []);
  if (!before) assert.deepEqual(report.findings, []);
  report.passed = true;
} catch (error) {
  report.passed = false;
  report.error = error.message.slice(0, 800);
  if (ownerPage) await sessions.capture(ownerPage, 'interrupted-owner.png').catch(() => {});
  throw error;
} finally {
  report.finished = new Date();
  await writeFile(join(evidence, 'report.json'), JSON.stringify(report, null, 2));
  try { await browser?.close(); } finally {
    try { await realm?.close(); } finally {
      await rm(workDir, { recursive: true, force: true, maxRetries: 8, retryDelay: 300 });
    }
  }
}
