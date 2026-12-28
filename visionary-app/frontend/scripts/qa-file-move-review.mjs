// Run with Node from visionary-app after building backend/upstream/backend.
// Use only the disposable local DATA_TEST_DATABASE_URL and a free FILES_QA_OFFSET.
// --before records the 3da00feee comparison without committing a move.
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
import { loginViaUi } from './qa-session.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const databaseUrl = process.env.DATA_TEST_DATABASE_URL;
assert.ok(databaseUrl && new URL(databaseUrl).hostname === '127.0.0.1' &&
  new URL(databaseUrl).pathname === '/visionary_data_test_kan42', 'Expected a disposable local database.');
const offset = Number(process.env.FILES_QA_OFFSET ?? 263);
assert.ok(Number.isInteger(offset) && offset > 0 && offset < 1000);
const base = 'http://127.0.0.1:' + (4320 + offset);
const home = base + '/dashboard/files';
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
assert.equal(git('status', '--porcelain', '--', 'frontend/src', 'backend/upstream/backend/src'), '');
const commit = git('rev-parse', 'HEAD');
const before = process.argv.includes('--before');
if (before) assert.equal(commit, '3da00feee955a355e2205d08ac6bbea79d1b477b');
const workDir = await mkdtemp(join(tmpdir(), 'visionary-file-move-review-'));
const evidence = join(root, 'artifacts/research/visionary-file/move-review', before ? 'before' : 'after', commit.slice(0, 9) + '-' + Date.now());
await mkdir(evidence, { recursive: true });
const report = {
  commit, started: new Date(), environment: 'Local PostgreSQL and storage, Firebase emulators, Edge with touch',
  before, roles: [], screenshots: [], viewports: [], checks: [], browserErrors: [], reviews: [], decisions: [],
  layoutIssues: [],
};
const note = message => { report.checks.push(message); console.log(message); };
const wide = { width: 1440, height: 900 };
const phone = { width: 390, height: 844 };
const emails = ['science.teacher', 'asha.student', 'ravi.student'].map(name => name + '@example.test');
const button = (target, name) => target.getByRole('button', { name, exact: true });
const row = (page, name) => page.locator('.files-row').filter({ has: page.getByText(name, { exact: true }) });
const itemPath = item => '/items/' + item.id;
const narrow = { width: 320, height: 640 };
const name = 'Balance both sides.txt';
const bytes = 'Solve 2x + 8 = 22. Explain each step.';
const taskTitle = 'Linear Equations';

async function api({ page, identity }, path, data, status) {
  const endpoint = base + '/api/workspaces/' + identity.workspaceId + path;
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

const files = (actor, path, data, status = data ? 201 : 200) => api(actor, '/files' + path, data, status);
const room = (actor, path, data, status = 200) => api(actor, path, data, status);

async function attachWorksheet(owner, learner, peer) {
  const { page } = owner;
  const group = (await room(owner, '/classes', { name: 'Class 9 Mathematics', subject: 'Mathematics' })).id;
  const path = '/classes/' + group;
  const { classroom } = await room(owner, path);
  await room(learner, '/classes/join', { code: classroom.joinCode });
  const pending = await room(owner, path + '/join-requests');
  assert.equal(pending.items.length, 1);
  assert.equal((await room(owner, path + '/join-requests', { enrollmentIds: [pending.items[0].enrollmentId] })).approved, 1);
  const task = (await room(owner, path + '/assignments', {
    title: taskTitle, instructions: 'Show your working.', maxPoints: 10,
  })).id;
  const lessonUrl = base + '/dashboard/class/' + group + '?tab=assignments&assignment=' + task;
  await room(peer, '/assignments/' + task, undefined, 404);
  await page.goto(lessonUrl);
  await button(page, 'From File').click();
  const picker = page.locator('dialog.v-material-sheet[open]');
  await picker.getByText(name, { exact: true }).click();
  await picker.getByText('Students with access · 1 of 1').waitFor();
  await picker.getByLabel('Label for students').fill('Equation worksheet');
  await button(picker, 'Attach original').click();
  await picker.waitFor({ state: 'hidden' });
  await page.getByText('Saved to your account', { exact: true }).waitFor();
  await button(page, 'Publish version').click();
  const publish = page.getByRole('dialog', { name: 'Publish assignment version?' });
  await publish.getByText('Students with access · 1 of 1').waitFor();
  await button(publish, 'Publish').click();
  await page.getByText('Published version 1', { exact: true }).first().waitFor();
  return lessonUrl;
}

async function openLesson(page, lessonUrl, id) {
  await page.goto(lessonUrl);
  await page.getByRole('link', { name: /Equation worksheet.*Open original/ }).tap();
  await page.locator('.files-preview-text').waitFor();
  assert.equal(new URL(page.url()).searchParams.get('item'), id);
  assert.equal(await page.locator('.files-preview-text').textContent(), bytes);
}

async function openMove(page, parent, target, keyboard = false, entryName = name) {
  await page.goto(home + '?view=my' + (parent ? '&folder=' + parent.id : ''));
  const more = row(page, entryName).getByRole('button', { name: /More actions/ });
  const move = page.getByRole('menuitem', { name: 'Move', exact: true });
  if (keyboard) {
    await more.press('Enter');
    await move.press('Enter');
  } else {
    await more.click();
    await move.click();
  }
  const dialog = page.getByRole('dialog', { name: 'Move to', exact: true });
  const choice = target ? dialog.getByRole('option').filter({ hasText: target.name })
    : dialog.getByRole('option', { name: /^My files\b/ });
  if (keyboard) await choice.press('Enter');
  else await choice.tap();
  assert.equal(await choice.getAttribute('aria-selected'), 'true');
  return dialog;
}

async function documentDialog(page, dialog, label) {
  const metrics = await dialog.evaluate(el => {
    const box = el.getBoundingClientRect();
    const controls = [...el.querySelectorAll('button:not([disabled]),input:not([disabled]),a[href]')];
    const clipped = controls.filter(node => {
      const rect = node.getBoundingClientRect();
      return rect.width > 0 && (rect.left < -1 || rect.right > innerWidth + 1);
    }).map(node => (node.getAttribute('aria-label') || node.innerText || node.type).slice(0, 50));
    return {
      width: innerWidth, height: innerHeight, overflow: document.documentElement.scrollWidth - innerWidth,
      dialogOverflow: el.scrollWidth - el.clientWidth, top: box.top, bottom: box.bottom, clipped,
    };
  });
  report.viewports.push({ label, ...metrics });
  const submit = button(dialog, 'Move here');
  report.reviews.push({
    label, text: (await dialog.innerText()).slice(0, 1800),
    submitEnabled: await submit.isEnabled(), checks: await dialog.getByRole('checkbox').count(),
  });
  await sessions.capture(page, label + '.png');
  if (!before) {
    if (metrics.overflow > 1 || metrics.dialogOverflow > 1) report.layoutIssues.push(label + ' horizontal overflow');
    if (metrics.top < -1 || metrics.bottom > metrics.height + 1) report.layoutIssues.push(label + ' dialog outside viewport');
    if (metrics.clipped.length) report.layoutIssues.push(label + ' clipped controls ' + metrics.clipped.join(', '));
  }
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
      const text = placeholder ? element.placeholder : [...element.childNodes]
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
      const control = element.closest('button, input, label');
      results.push({ label: text.trim().slice(0, 60), ratio: Number(ratio.toFixed(3)), minimum,
        manual, foreground, background, control: Boolean(control), passes: ratio >= minimum });
    }
    return results;
  });
  report.contrast.push({ label, rows });
  const issues = rows.filter(entry => !entry.manual && !entry.passes);
  if (issues.length) console.log('Check computed contrast', label, JSON.stringify(issues));
}

let realm, browser, sessions, ownerPage;

try {
  console.log('Evidence', evidence);
  process.env.DATA_WORKSPACE_SETTINGS_ENABLED = 'true';
  process.env.DATA_CLASSROOM_ENABLED = 'true';
  realm = await startCurriculumRealm({ root, workDir, databaseUrl, note, config: {
    base, apiPort: 3120 + offset, hubPort: 44320 + offset,
    authHost: '127.0.0.1:' + (59320 + offset), firestoreHost: '127.0.0.1:' + (58320 + offset),
    isolatedFrontendBuild: true, syntheticFiles: true, productionDocumentsCommit: commit,
  } });
  browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--no-proxy-server'] });
  report.browser = browser.version();
  const password = 'Moves-' + randomBytes(16).toString('hex');
  sessions = fileSessions({ browser, realm, evidence, report, password });
  for (const email of emails) await realm.admin.createUser({ email, password, emailVerified: true });
  const [owner, learner, peer] = await Promise.all([
    sessions.signInRole(wide, emails[0], 'Meera Rao', 'I am a Teacher'),
    sessions.signIn(phone, emails[1], 'Asha Sen'),
    sessions.signIn(wide, emails[2], 'Ravi Shah'),
  ]);
  for (const { page, identity } of [owner, learner, peer]) {
    page.setDefaultTimeout(18000);
    page.on('pageerror', error => report.browserErrors.push(error.message.slice(0, 150)));
    report.roles.push(identity.role);
  }
  assert.deepEqual(report.roles, ['teacher', 'student', 'student']);
  ownerPage = owner.page;
  const page = owner.page, mobile = learner.page;
  const folder = async title => (await files(owner, '/folders', { name: title, parentId: null })).item;
  const source = await folder('Field journals');
  const destination = await folder('Study circle');
  const grant = (item, index, capability) => files(owner, itemPath(item) + '/shares', { email: emails[index], capability });
  await page.goto(home + '?view=my&folder=' + source.id);
  await page.locator('.files-new-button:enabled').waitFor();
  await sessions.uploadFromMenu(page, { name, mimeType: 'text/plain', buffer: Buffer.from(bytes) });
  const upload = page.locator('.files-upload-panel');
  await upload.getByText('Uploaded', { exact: true }).waitFor();
  await button(upload, 'Done').click();
  const file = (await files(owner, itemPath(source) + '/children')).items.find(item => item.name === name);
  assert.ok(file, 'Worksheet missing');
  const path = itemPath(file);
  await grant(source, 1, 'viewer');
  await grant(source, 2, 'viewer');
  await grant(file, 2, 'viewer');
  const link = await files(owner, itemPath(destination) + '/links', { capability: 'commenter', expiresInHours: 24 });
  const token = new URL(link.url, base).searchParams.get('link');
  assert.equal((await files(peer, '/links/redeem', { token })).item.id, destination.id);
  const check = async (parent, a, b) => {
    const current = await files(owner, path);
    assert.equal(current.item.parentId, parent?.id ?? null);
    assert.equal(await files(owner, path + '/content'), bytes);
    for (const [actor, role] of [[learner, a], [peer, b]]) {
      if (!role) {
        await files(actor, path, null, 404);
        await files(actor, path + '/content', null, 404);
      } else {
        assert.equal((await files(actor, path)).item.capability, role);
        assert.equal(await files(actor, path + '/content'), bytes);
      }
    }
    report.decisions.push({ parent: parent?.name || 'My files', enrolled: a, other: b });
  };
  await check(source, 'viewer', 'viewer');
  await files(learner, itemPath(destination), null, 404);
  assert.equal((await files(peer, itemPath(destination))).item.capability, 'commenter');
  const lessonUrl = await attachWorksheet(owner, learner, peer);
  await openLesson(mobile, lessonUrl, file.id);
  await sessions.capture(mobile, '00-assignment-original.png');
  note('Teacher published the original in Class 9 Mathematics. Enrolled student reads via Field journals. Peer has a direct viewer grant and redeemed a commenter link to Study circle.');

  if (before) {
    for (const [size, suffix] of [[wide, 'wide'], [narrow, '320'], [phone, 'phone']]) {
      await page.setViewportSize(size);
      for (const [target, label] of [[null, '01-to-root'], [destination, '02-to-shared']]) {
        const dialog = await openMove(page, source, target, size === wide);
        await documentDialog(page, dialog, label + '-' + suffix);
        await page.keyboard.press('Escape');
        await dialog.waitFor({ state: 'hidden' });
      }
    }
    await check(source, 'viewer', 'viewer');
    note('Comparison only. Reviewed root and shared destination without moving the original.');
  } else {

    const reportFile = join(evidence, 'report.json');
    const flush = async () => writeFile(reportFile, JSON.stringify(report, null, 2));
    const matchMove = response => response.request().method() === 'POST' &&
      new URL(response.url()).pathname.endsWith('/files' + path + '/move');
    const toReview = target => path + '/move-review' + (target ? '?parentId=' + target.id : '');
    const expected = {
      root: [[1, 'viewer', null], [2, 'viewer', 'viewer']],
      shared: [[1, 'viewer', null], [2, 'viewer', 'commenter']],
      undo: [[1, null, 'viewer'], [2, 'viewer', 'viewer']],
      newGroup: [[2, 'viewer', 'commenter']],
      return: [[1, null, 'viewer'], [2, 'commenter', 'viewer']],
    };
    const roleName = { viewer: 'Can view', commenter: 'Can comment', editor: 'Can edit' };
    const change = (prior, next) => !prior ? 'Gains access' : !next ? 'Loses access' :
      prior === next ? 'Keeps access' : 'Changes role';
    const checkboxName = scenario => scenario === 'undo' ? 'Allow this access' : 'Confirm access changes';
    const submit = dialog => button(dialog, 'Move here');
    const impact = dialog => dialog.getByRole('region', { name: 'Access after moving', exact: true });
    const confirm = (dialog, scenario) => dialog.getByRole('checkbox', { name: checkboxName(scenario), exact: true });
    const endDialog = async dialog => dialog.waitFor({ state: 'hidden' });
    const reviewDialog = page.getByRole('dialog', { name: 'Move to', exact: true });
    report.moveStatuses = [];
    report.accessibility = [];
    report.contrast = [];
    report.checksByRole = [];
    page.on('response', response => { if (matchMove(response)) report.moveStatuses.push(response.status()); });
    await page.addInitScript({ path: join(root, 'frontend/node_modules/axe-core/axe.min.js') });
    const audit = async label => {
      const issues = await page.evaluate(async () => {
        const scope = document.querySelector('.files-dialog');
        const scan = await window.axe.run(scope, {
          runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
        });
        return { passed: scan.passes.length, manual: scan.incomplete.map(v => ({
          id: v.id, examples: v.nodes.slice(0, 3).map(n => ({ target: n.target, detail: n.failureSummary })),
        })), violations: scan.violations.map(v => ({
          id: v.id, severity: v.impact, count: v.nodes.length,
          examples: v.nodes.slice(0, 2).map(n => ({ target: n.target, detail: n.failureSummary })),
        })) };
      });
      report.accessibility.push({ label, ...issues });
      if (issues.violations.length) console.log('Accessibility review needed in', label, JSON.stringify(issues.violations));
    };
    const verifyPeople = async (dialog, target, scenario, label) => {
      const panel = impact(dialog);
      await panel.waitFor();
      await dialog.locator('.file-move-classwork').filter({ hasText: /Used in 1 assignment/i }).waitFor();
      const response = await files(owner, toReview(target));
      assert.equal(response.itemId, file.id);
      assert.equal(response.parentId, target?.id ?? null);
      assert.equal(response.itemCount, 1);
      assert.equal(response.classworkCount, 1);
      assert.ok(response.expectedUpdatedAt);
      assert.ok(Object.hasOwn(response, 'sourceAudience') && Object.hasOwn(response, 'audience'));
      const entries = expected[scenario];
      assert.equal(response.people.length, entries.length);
      for (const [index, prior, next] of entries) {
        const person = response.people.find(entry => entry.recipientEmail === emails[index]);
        assert.ok(person, 'Missing affected person ' + index);
        assert.deepEqual([person.before, person.after], [prior, next]);
        assert.equal(person.includesRoot, true);
        assert.equal(person.itemCount, 1);
        const line = panel.locator('.file-move-person').filter({ hasText: emails[index] });
        await line.waitFor();
        assert.ok((await line.innerText()).includes(change(prior, next)), 'Incorrect access status for person ' + index);
        for (const role of [prior, next]) if (role) {
          assert.ok((await line.innerText()).includes(roleName[role]), 'Missing role ' + roleName[role] + ' for person ' + index);
        }
      }
      assert.equal(await panel.locator('.file-move-person').count(), entries.length);
      assert.equal(response.links.gained, target?.id === destination.id ? 1 : 0);
      assert.equal(response.links.lost, scenario === 'return' ? 1 : 0);
      if (response.links.gained || response.links.lost) assert.match(await panel.innerText(), /link/i);
      assert.equal(await confirm(dialog, scenario).isChecked(), false);
      assert.equal(await submit(dialog).isEnabled(), false);
      report.checksByRole.push({
        label, classworkCount: response.classworkCount, links: response.links,
        people: response.people.map(({ before, after, direct, viaLink }) => ({ before, after, direct, viaLink })),
      });
      await documentDialog(page, dialog, label);
      await confirm(dialog, scenario).scrollIntoViewIfNeeded();
      await sessions.capture(page, label + '-confirm.png');
      await flush();
    };
    const keyboardTo = async locator => {
      for (let i = 0; i < 32; i++) {
        if (await locator.evaluate(el => el === document.activeElement)) return i;
        await page.keyboard.press('Tab');
        assert.ok(await reviewDialog.evaluate(el => el.contains(document.activeElement)), 'Focus escaped move dialog');
      }
      throw new Error('Tab did not reach ' + locator);
    };
    const accept = async (dialog, scenario, keyboard = false) => {
      const box = confirm(dialog, scenario);
      if (keyboard) {
        const count = await keyboardTo(box);
        await page.keyboard.press('Space');
        await keyboardTo(submit(dialog));
        report.keyboardTabs = count;
      } else await box.check();
      assert.equal(await box.isChecked(), true);
      assert.equal(await submit(dialog).isEnabled(), true);
    };
    const cancel = async (dialog, escape = false) => {
      if (escape) await page.keyboard.press('Escape');
      else await button(dialog, 'Cancel').click();
      await endDialog(dialog);
    };
    const commitMove = async (dialog, scenario, keyboard = false) => {
      await accept(dialog, scenario, keyboard);
      const result = page.waitForResponse(matchMove);
      if (keyboard) await page.keyboard.press('Enter');
      else await submit(dialog).click();
      assert.ok((await result).ok(), 'The explicitly reviewed move was rejected');
      await endDialog(dialog);
      await page.getByText('Item moved', { exact: true }).first().waitFor();
    };
    const deniedReview = async actor => {
      const url = base + '/api/workspaces/' + actor.identity.workspaceId + '/files' + toReview(null);
      const result = await actor.page.request.get(url, {
        headers: { Accept: 'application/json', 'X-Visionary-Account': actor.identity.personId },
      });
      assert.ok([403, 404].includes(result.status()), 'Non-manager could read move-impact details');
      const detail = await result.text();
      assert.ok(!emails.some(email => detail.includes(email)), 'Viewer received other identities');
      return result.status();
    };
    report.unauthorized = await Promise.all([deniedReview(learner), deniedReview(peer)]);
    note('Neither the inherited nor the direct viewer could obtain the owner impact review.');

    for (const [size, suffix] of [[wide, 'wide'], [narrow, '320'], [phone, 'phone']]) {
      await page.setViewportSize(size);
      for (const [target, scenario, label] of [[null, 'root', '01-to-root'], [destination, 'shared', '02-to-shared']]) {
        const dialog = await openMove(page, source, target, size === wide);
        await verifyPeople(dialog, target, scenario, label + '-' + suffix);
        if (scenario === 'root') await audit(label + '-' + suffix);
        await accept(dialog, scenario, size === wide);
        if (size !== wide) await measureContrast(dialog, label + '-' + suffix);
        await cancel(dialog, size === wide);
        await check(source, 'viewer', 'viewer');
      }
    }
    assert.deepEqual(report.moveStatuses, []);
    note('Compared both destinations on desktop, 320px portrait and phone. Tab, Space, Escape and Cancel never committed accepted choices.');


    // Intercept only the timing of a real browser request. Both grant updates and moves hit the service.
    const race = async (side, target, scenario, update) => {
      await page.setViewportSize(wide);
      const dialog = await openMove(page, source, target, true);
      await verifyPeople(dialog, target, scenario, '03-' + side + '-pending');
      await accept(dialog, scenario);
      const endpoint = '**/files' + path + '/move';
      let updated = false, interruption;
      const pause = async route => {
        try { await update(); updated = true; }
        catch (error) { interruption = error; }
        finally { await route.continue(); }
      };
      await page.route(endpoint, pause);
      try {
        const [response] = await Promise.all([page.waitForResponse(matchMove), submit(dialog).click()]);
        if (interruption) throw interruption;
        assert.equal(updated, true, 'No intervening grant change');
        assert.equal(response.status(), 409, 'Stale ' + side + ' grant was not rejected');
      } finally { await page.unroute(endpoint, pause); }
      await dialog.getByText(/Folder access changed/i).first().waitFor();
      await dialog.locator('.file-move-person').first().waitFor();
      await page.locator('.files-dialog:not([aria-busy="true"])').waitFor();
      assert.equal(await submit(dialog).isEnabled(), false);
      const current = dialog.getByRole('checkbox');
      await current.waitFor();
      assert.equal(await current.isChecked(), false);
      await current.scrollIntoViewIfNeeded();
      await documentDialog(page, dialog, '04-' + side + '-blocked');
      await cancel(dialog);
      note('Server rejected stale ' + side + ' access. The dialog requested a fresh decision and cleared acceptance.');
    };
    // Independent sign-in avoids changing the submitting browser's CSRF cookie mid-request.
    const separateTeacher = await browser.newContext({ viewport: wide, reducedMotion: 'reduce' });
    const editor = await separateTeacher.newPage();
    await loginViaUi(editor, base, { email: emails[0], password });
    await editor.locator('.workspace-apps-trigger').waitFor();
    const concurrent = (item, capability) => files({ page: editor, identity: owner.identity },
      itemPath(item) + '/shares', { email: emails[1], capability });
    await race('source', null, 'root', () => concurrent(source, 'editor'));
    await check(source, 'editor', 'viewer');
    await grant(source, 1, 'viewer');
    await race('destination', destination, 'shared', () => concurrent(destination, 'viewer'));
    await check(source, 'viewer', 'viewer');
    const changed = (await files(owner, itemPath(destination) + '/shares')).shares
      .find(share => share.recipientEmail === emails[1] && !share.inherited);
    assert.ok(changed);
    await files(owner, itemPath(destination) + '/shares/' + changed.id + '/revoke', {});
    await files(learner, itemPath(destination), null, 404);

    // Moving an original to root removes inherited access even though the destination is private.
    let dialog = await openMove(page, source, null, true);
    await verifyPeople(dialog, null, 'root', '05-root-commit');
    await commitMove(dialog, 'root', true);
    await button(page, 'Undo').click();
    dialog = reviewDialog;
    await dialog.waitFor();
    assert.equal(await dialog.getByRole('option').filter({ hasText: source.name }).getAttribute('aria-selected'), 'true');
    await verifyPeople(dialog, source, 'undo', '06-undo-review');
    await cancel(dialog, true);
    await check(null, null, 'viewer');
    await button(mobile.locator('.files-inspector'), 'Request access').waitFor();
    assert.equal(await mobile.locator('.files-preview-text').count(), 0);
    assert.ok(!(await mobile.locator('body').innerText()).includes(bytes));
    await sessions.capture(mobile, '07-original-unavailable.png');
    note('Moving to My files removed inherited access from the enrolled student. The peer kept direct view access. Undo opened the previous destination for explicit review, and cancelling it preserved the move.');

    await page.setViewportSize(narrow);
    dialog = await openMove(page, null, destination);
    await verifyPeople(dialog, destination, 'newGroup', '08-link-upgrade');
    await commitMove(dialog, 'newGroup');
    await check(destination, null, 'commenter');
    await peer.page.goto(home + '?item=' + file.id);
    await button(peer.page.locator('.files-inspector'), 'Preview').click();
    await peer.page.locator('.files-viewer-comment-form textarea').waitFor();
    await sessions.capture(peer.page, '09-link-commenter.png');
    note('The peer gained comment rights through the redeemed destination folder link. The separate class member still had no access.');

    await page.setViewportSize(phone);
    dialog = await openMove(page, destination, source);
    await verifyPeople(dialog, source, 'return', '10-return-to-class');
    await commitMove(dialog, 'return');
    await check(source, 'viewer', 'viewer');
    await peer.page.locator('.files-viewer-comment-form textarea').waitFor({ state: 'hidden' });
    await files(peer, path + '/comments', { body: 'No longer authorized to comment.' }, 404);
    await sessions.capture(peer.page, '11-link-downgrade.png');

    await openLesson(mobile, lessonUrl, file.id);
    await sessions.capture(mobile, '12-class-access-restored.png');
    await mobile.locator('.workspace-apps-trigger').tap();
    await mobile.getByRole('menuitem', { name: 'Back to Classes', exact: true }).tap();
    await mobile.waitForURL(lessonUrl);
    await mobile.getByRole('link', { name: /Equation worksheet.*Open original/ }).waitFor();
    await page.setViewportSize(wide);
    await page.goto(home + '?item=' + file.id);
    const reverse = page.locator('.file-assignments a').first();
    await reverse.waitFor();
    assert.equal(new URL(await reverse.getAttribute('href'), base).href, lessonUrl);
    await reverse.scrollIntoViewIfNeeded();
    await sessions.capture(page, '13-original-class-reference.png');
    await reverse.click();
    await page.waitForURL(lessonUrl);
    note('After return, the direct viewer could no longer comment. The enrolled student and teacher reopened the same original and returned to the exact assignment.');
    assert.equal(report.moveStatuses.filter(status => status === 409).length, 2);
    assert.equal(report.moveStatuses.filter(status => status >= 200 && status < 300).length, 3);

    // Reuse a second authenticated teacher window so the effects arrive between Move and Undo.
    // These old parent folders and children live only in this throwaway database.
    const operator = { page: editor, identity: owner.identity };
    const tray = await folder('Personal tray');
    report.undo = [];
    const beginUndo = async subject => {
      const old = await folder('Start ' + subject);
      const item = (await files(owner, '/folders', { name: 'Journal ' + subject, parentId: old.id })).item;
      const location = itemPath(item);
      const picker = await openMove(page, old, tray, true, item.name);
      await picker.getByText('Only you have access.', { exact: true }).waitFor();
      await submit(picker).click();
      await endDialog(picker);
      await button(page, 'Undo').waitFor();
      assert.equal((await files(owner, location)).item.parentId, tray.id);
      assert.equal((await files(owner, itemPath(old) + '/children')).items.length, 0);
      const events = { subject, reviews: [], posts: [] };
      report.undo.push(events);
      const watch = response => {
        const url = new URL(response.url());
        if (url.pathname.endsWith(location + '/move-review')) events.reviews.push(response.status());
        if (url.pathname.endsWith(location + '/move')) events.posts.push(response.status());
      };
      page.on('response', watch);
      return { old, item, location, events };
    };
    const verifyUndoDenied = async (entry, message, screenshot) => {
      await button(page, 'Undo').click();
      const notice = page.locator('.files-notice[role=alert]');
      await notice.filter({ hasText: message }).waitFor();
      await sessions.capture(page, screenshot + '.png');
      assert.equal(await reviewDialog.count(), 0);
      assert.deepEqual(entry.events.posts, []);
      const authoritative = (await files(owner, entry.location)).item;
      entry.events.parent = authoritative.parentId === tray.id ? 'tray' : 'other';
      assert.equal(authoritative.parentId, tray.id);
      await page.goto(home + '?view=my&folder=' + tray.id);
      await row(page, entry.item.name).waitFor();
      await flush();
    };
    await page.setViewportSize(wide);
    for (const subject of ['trashed', 'deleted']) {
      const entry = await beginUndo(subject);
      const previous = itemPath(entry.old);
      const current = (await files(operator, previous)).item;
      const result = await files(operator, previous + '/trash', { withUndo: true, expectedUpdatedAt: current.updatedAt });
      assert.equal(result.trashed, true);
      if (subject === 'deleted') {
        const inTrash = (await files(operator, previous)).item;
        assert.ok(inTrash.trashedAt);
        assert.equal(inTrash.id, entry.old.id);
        await files(operator, previous + '/delete', { expectedUpdatedAt: inTrash.updatedAt });
        await files(operator, previous, null, 404);
      }
      await verifyUndoDenied(entry, /no longer available/i, '14-parent-' + subject);
      assert.deepEqual(entry.events.reviews, [404]);
      note('Undo against a ' + subject + ' former parent submitted no move. The child remained in Personal tray after reopening.');
    }
    const stale = await beginUndo('revised');
    const current = (await files(operator, stale.location)).item;
    const revised = await files(operator, stale.location + '/rename', {
      name: 'Updated by the teacher', expectedUpdatedAt: current.updatedAt,
    });
    stale.item.name = revised.item.name;
    await verifyUndoDenied(stale, /item changed/i, '15-item-changed');
    assert.deepEqual(stale.events.reviews, [200]);
    note('When a concurrent rename invalidated Undo, the reviewed item stayed put with its latest name.');

    const scoped = await beginUndo('shared');
    await concurrent(scoped.old, 'viewer');
    await button(page, 'Undo').click();
    await reviewDialog.waitFor();
    const candidate = impact(reviewDialog).locator('.file-move-person').filter({ hasText: emails[1] });
    await candidate.getByText('Can view', { exact: true }).waitFor();
    assert.ok((await candidate.innerText()).includes('Gains access'));
    const approval = confirm(reviewDialog, 'undo');
    assert.equal(await approval.isChecked(), false);
    assert.equal(await submit(reviewDialog).isEnabled(), false);
    assert.deepEqual(scoped.events.posts, []);
    await documentDialog(page, reviewDialog, '16-undo-new-sharing');
    await files(learner, scoped.location, null, 404);
    await approval.check();
    await concurrent(scoped.old, 'editor');
    await submit(reviewDialog).click();
    await reviewDialog.getByText(/Folder access changed/i).first().waitFor();
    await candidate.getByText('Can edit', { exact: true }).waitFor();
    assert.deepEqual(scoped.events.posts, [409]);
    assert.equal(await approval.isChecked(), false);
    assert.equal(await submit(reviewDialog).isEnabled(), false);
    await files(learner, scoped.location, null, 404);
    assert.equal((await files(owner, scoped.location)).item.parentId, tray.id);
    await documentDialog(page, reviewDialog, '17-undo-new-role');
    await approval.check();
    await submit(reviewDialog).click();
    await endDialog(reviewDialog);
    await page.getByText('Item moved', { exact: true }).first().waitFor();
    assert.deepEqual(scoped.events.posts, [409, 201]);
    assert.equal((await files(owner, scoped.location)).item.parentId, scoped.old.id);
    assert.equal((await files(learner, scoped.location)).item.capability, 'editor');
    await files(peer, scoped.location, null, 404);
    scoped.events.parent = 'reviewed original';
    await page.goto(home + '?view=my&folder=' + scoped.old.id);
    await row(page, scoped.item.name).waitFor();
    await sessions.capture(page, '18-approved-return.png');
    note('Undo detected new sharing. A second viewer-to-editor change was rejected until the teacher explicitly approved the revised role. No other learner was admitted.');
    await separateTeacher.close();
    await flush();
    assert.deepEqual(report.layoutIssues, []);
    assert.ok(report.accessibility.every(result => !result.violations.length), 'Review axe failures in the report');
  }
  assert.deepEqual(report.browserErrors, []);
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
