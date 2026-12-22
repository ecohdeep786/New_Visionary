// Synthetic Teacher only. Run with DATA_TEST_DATABASE_URL set to the fenced
// disposable database. Every mutation goes to Nest unless explicitly aborted.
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
  new URL(databaseUrl).pathname === '/visionary_data_test_kan42', 'Use the disposable loopback test database.');
const offset = Number(process.env.FILES_QA_OFFSET ?? 88);
assert.ok(Number.isSafeInteger(offset) && offset > 0 && offset < 1000);
const base = 'http://127.0.0.1:' + (4320 + offset);
const home = base + '/dashboard/files';
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
const commit = git('rev-parse', 'HEAD');
const evidence = join(root, 'artifacts/research/visionary-file/batch', commit.slice(0, 9) + '-' + Date.now());
await mkdir(evidence, { recursive: true });
const workDir = await mkdtemp(join(tmpdir(), 'visionary-file-batch-'));
const report = {
  commit, script: git('hash-object', 'frontend/scripts/qa-file-batch.mjs'),
  dirtyProduct: !!git('status', '--porcelain', '--', 'frontend/src', 'backend/upstream/backend/src'),
  environment: 'Isolated PostgreSQL, Firebase emulators, private local objects, synthetic Teacher on Edge',
  simulated: 'Before means Playwright aborted the POST before transmission. After means route.fetch committed at Nest, then Playwright aborted delivery of that success response to the page.',
  rounds: [], checks: [], accessibility: [], focus: [], screenshots: [], issues: [], passed: false,
};
const note = message => { report.checks.push(message); console.log(message); };
const expect = (condition, message) => {
  if (!condition) { report.issues.push(message); console.error(message); }
};
const desktop = { width: 1440, height: 950 }, narrow = { width: 320, height: 720 };
const labels = {
  A: 'A - Warmup.txt', B: 'B - Practice.txt',
  C: 'C - Detailed solutions for revision before the end of term assessment.txt',
  D: 'D - Reflection.txt', E: 'E - Leave untouched.txt',
};
const selected = ['A', 'B', 'C', 'D'];
const button = (root, name) => root.getByRole('button', { name, exact: true });
const region = (root, name) => root.getByRole('region', { name, exact: true });
const dialog = (root, name) => root.getByRole('dialog', { name, exact: true });
const wait = (locator, state = 'visible') => locator.waitFor({ state, timeout: 12000 });
let realm, browser, sessions, page, identity, active;
const records = new Map();

async function list(view) {
  const response = await page.request.get(base + '/api/workspaces/' + identity.workspaceId + '/files?view=' + view,
    { headers: { 'X-Visionary-Account': identity.personId, Accept: 'application/json' } });
  assert.equal(response.status(), 200);
  return (await response.json()).items;
}

async function state() {
  const [mine, trash] = await Promise.all([list('my'), list('trash')]);
  const result = {};
  for (const [key, item] of records) {
    const here = mine.filter(entry => entry.id === item.id);
    const removed = trash.filter(entry => entry.id === item.id);
    assert.ok(here.length + removed.length <= 1);
    result[key] = here.length ? (here[0].starred ? 'starred' : 'plain') : removed.length ? 'trash' : 'absent';
  }
  assert.equal(result.E, 'plain');
  return result;
}

async function audit(locator, label) {
  await wait(locator);
  await locator.scrollIntoViewIfNeeded();
  const scan = await locator.evaluate(async scope => {
    const result = await window.axe.run(scope, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
    });
    const clipped = Array.from(scope.querySelectorAll('button')).filter(el => {
      const rect = el.getBoundingClientRect();
      return rect.width && (rect.left < -1 || rect.right > innerWidth + 1 || rect.width < 44 || rect.height < 44);
    });
    return {
      width: innerWidth, horizontalOverflow: document.documentElement.scrollWidth > innerWidth + 1 || scope.scrollWidth > scope.clientWidth + 1,
      smallOrClipped: clipped.map(el => el.getAttribute('aria-label') || el.textContent.trim()),
      passedRules: result.passes.length, manual: result.incomplete.map(rule => rule.id),
      violations: result.violations.map(rule => ({ id: rule.id, impact: rule.impact, count: rule.nodes.length,
        first: rule.nodes.slice(0, 2).map(node => ({ target: node.target, detail: node.failureSummary })) })),
    };
  });
  report.accessibility.push({ label, ...scan });
  await sessions.capture(page, label + '.png');
  expect(!scan.horizontalOverflow && !scan.smallOrClipped.length, label + ' has clipped content or an undersized command.');
  expect(!scan.violations.length, label + ' has an axe violation.');
}

async function seed() {
  await page.addInitScript({ path: join(root, 'frontend/node_modules/axe-core/axe.min.js') });
  await page.goto(home + '?view=my');
  await wait(page.locator('.files-empty'));
  await sessions.uploadFromMenu(page, Object.values(labels).map(name => ({
    name, mimeType: 'text/plain', buffer: Buffer.from('Synthetic class exercise for ' + name),
  })));
  const panel = page.locator('.files-upload-panel');
  await wait(panel.getByText('Uploaded', { exact: true }).nth(4));
  await button(panel, 'Done').click();
  const rows = await list('my');
  assert.equal(rows.length, 5);
  for (const [key, name] of Object.entries(labels)) {
    const item = rows.find(row => row.name === name);
    assert.ok(item?.id && item.kind === 'file');
    records.set(key, item);
  }
  await button(page, 'Star ' + labels.A).click();
  await wait(button(page, 'Remove star ' + labels.A));
  assert.deepEqual(await state(), { A: 'starred', B: 'plain', C: 'plain', D: 'plain', E: 'plain' });
  note('Uploaded five generated files and starred only A. E remains outside every selection.');
}

const bodies = new Map();
function round(label, action, wanted, losses = {}) {
  active = { label, action, wanted, losses, requests: [] };
  report.rounds.push(active);
  return active;
}

async function intercept(route) {
  const request = route.request();
  const url = new URL(request.url());
  const [id, action] = url.pathname.split('/').slice(-2);
  const key = selected.find(entry => records.get(entry).id === id);
  if (!key || request.method() !== 'POST' || url.origin !== base || action !== active?.action ||
    !url.pathname.startsWith('/api/workspaces/' + identity.workspaceId + '/files/items/')) {
    expect(false, 'Refused an unexpected batch mutation.');
    return route.abort('failed');
  }
  const body = request.postDataJSON();
  const loss = active.losses[key];
  const entry = { key, commandId: body.commandId, starred: body.starred, loss };
  active.requests.push(entry);
  bodies.set(entry, body);
  if (loss === 'before') return route.abort('failed');
  try {
    const response = await route.fetch({ maxRedirects: 0, maxRetries: 0 });
    entry.status = response.status();
    if (key === active.stale) entry.code = (await response.json()).code;
    else if (!response.ok()) expect(false, active.label + ' ' + key + ' received HTTP ' + entry.status);
    if (loss === 'after') return await route.abort('failed');
    return await route.fulfill({ response });
  } catch (error) {
    expect(false, 'Real server mutation failed for ' + key + ' (' + error.name + ').');
    return route.abort('failed').catch(() => {});
  }
}

function checkRequests(attempt, original) {
  const keys = attempt.requests.map(entry => entry.key).sort();
  const expected = original ? Object.keys(original.losses).sort() : selected;
  assert.deepEqual(keys, expected, attempt.label + ' changed the request set or duplicated an item.');
  for (const entry of attempt.requests) {
    assert.match(entry.commandId, /^[0-9a-f-]{36}$/i);
    if (entry.key === attempt.stale) {
      assert.equal(entry.status, 409);
      assert.equal(entry.code, 'item_changed');
    } else if (entry.loss === 'before') assert.equal(entry.status, undefined);
    else assert.ok(entry.status >= 200 && entry.status < 300, 'The real mutation must have succeeded.');
    assert.equal(entry.starred, attempt.wanted);
    if (attempt.action !== 'star') {
      assert.ok(Number.isFinite(Date.parse(bodies.get(entry).expectedUpdatedAt)), 'Destructive and restore actions require a version.');
    }
    if (original) {
      const previous = original.requests.find(item => item.key === entry.key);
      assert.deepEqual(bodies.get(entry), bodies.get(previous), 'Retry changed the command, ID or original intent.');
    }
  }
  assert.equal(new Set(attempt.requests.map(row => row.commandId)).size, attempt.requests.length);
}

const selectedBar = () => region(page, 'Selected items');
const summary = () => region(page, 'Batch results');
const review = () => button(summary(), 'Review results');
const details = () => dialog(page, 'Batch results');
const confirmation = () => dialog(page, 'Delete selected items?');
const retry = () => button(details(), 'Retry failed items');
const checkbox = key => page.getByRole('checkbox', { name: 'Select ' + labels[key], exact: true });

async function select() {
  for (const key of selected) await checkbox(key).check();
  await wait(selectedBar().getByText('4 selected', { exact: true }));
}

async function escapeTo(modal, opener, label) {
  await page.keyboard.press('Escape');
  await wait(modal, 'hidden');
  await wait(opener);
  const focus = await opener.evaluate(async element => {
    for (let i = 0; i < 30 && document.activeElement !== element; i++) {
      await new Promise(resolve => requestAnimationFrame(resolve));
    }
    const active = document.activeElement;
    const css = getComputedStyle(active);
    return { element: active.tagName, className: active.className, returned: active === element,
      visible: active.matches(':focus-visible') && (parseFloat(css.outlineWidth) > 0 || css.boxShadow !== 'none') };
  });
  report.focus.push({ label, ...focus });
  expect(focus.returned && focus.visible, label + ' lost keyboard focus on Escape.');
}

async function verifyRows(failed, captureIds, stale) {
  const modal = details();
  const rows = modal.locator('.file-batch-item');
  await wait(rows.nth(3));
  assert.equal(await rows.count(), 4);
  const ids = modal.getByRole('checkbox', { name: 'Show item IDs' });
  await wait(ids);
  if (await ids.isChecked()) await ids.uncheck();
  assert.equal(await rows.locator('code:visible').count(), 0, 'IDs should be hidden without opt-in.');
  await ids.check();
  if (captureIds) {
    await page.keyboard.press('Shift+Tab');
    const list = modal.locator('.file-batch-list');
    const focused = await list.evaluate(el => {
      const style = getComputedStyle(el);
      return el.matches(':focus-visible') && (parseFloat(style.outlineWidth) > 0 || style.boxShadow !== 'none');
    });
    expect(focused, 'The scrollable result list has no visible keyboard focus.');
    await audit(modal, captureIds);
    await page.keyboard.press('PageDown');
    const scrolled = await page.waitForFunction(() => document.querySelector('.file-batch-list')?.scrollTop > 0, null,
      { timeout: 1500 }).then(() => true, () => false);
    expect(scrolled, 'PageDown failed to scroll the narrow result list.');
    await page.keyboard.press('Home');
    if (focused && scrolled) note('Shift+Tab focused the narrow list with IDs exposed. PageDown scrolled it.');
  }
  for (const key of selected) {
    const row = rows.filter({ has: page.getByText(labels[key], { exact: true }) });
    assert.equal(await row.count(), 1, 'Each file should appear exactly once in the result list.');
    assert.equal(await row.getAttribute('data-status'), failed.includes(key) ? 'failed' : 'complete');
    assert.equal(await row.locator('bdi').first().textContent(), labels[key]);
    assert.equal((await row.locator('code').innerText()).trim(), records.get(key).id);
    const status = stale === key ? 'Item changed. Review it again.' : failed.includes(key) ? 'Could not confirm. Retry to check.' : 'Complete';
    assert.equal((await row.locator('span').innerText()).trim(), status);
  }
  assert.ok(!(await modal.innerText()).includes(labels.E));
  await ids.uncheck();
}

async function fixtureMutation(key, action, data = {}) {
  assert.ok(selected.includes(key) && ['rename', 'restore'].includes(action));
  const account = { 'X-Visionary-Account': identity.personId, Origin: base, Accept: 'application/json' };
  const csrf = await page.request.get(base + '/api/auth/csrf', { headers: account });
  const path = '/api/workspaces/' + identity.workspaceId + '/files/items/' + records.get(key).id + '/' + action;
  const result = await page.request.post(base + path, {
    headers: { ...account, 'X-CSRF-Token': (await csrf.json()).token }, maxRedirects: 0,
    data: { version: 1, commandId: randomUUID(), ...data },
  });
  assert.ok(result.ok(), 'Unexpected synthetic fixture HTTP ' + result.status());
}

async function conflict() {
  await select();
  // Change A on the real server after selection, leaving the browser's row stale.
  const name = 'A - Revised after selection.txt';
  await fixtureMutation('A', 'rename', { name });
  const original = round('conflict', 'trash', undefined, { B: 'before' });
  original.stale = 'A';
  await button(selectedBar(), 'Move to trash').press('Enter');
  await wait(review());
  checkRequests(original);
  original.server = await state();
  assert.deepEqual(original.server, { A: 'plain', B: 'plain', C: 'trash', D: 'trash', E: 'plain' });
  await review().press('Enter');
  await verifyRows(['A', 'B'], null, 'A');
  await audit(details(), '05-version-conflict');
  const next = round('conflict-retry', 'trash');
  await retry().press('Enter');
  await wait(details().getByText(/3 of 4 complete/i));
  await wait(retry(), 'hidden');
  await verifyRows(['A'], null, 'A');
  checkRequests(next, original);
  next.server = await state();
  assert.deepEqual(next.server, { A: 'plain', B: 'trash', C: 'trash', D: 'trash', E: 'plain' });
  await button(details(), 'Done').press('Enter');
  await wait(details(), 'hidden');
  await page.reload();
  await wait(page.getByRole('checkbox', { name: 'Select ' + name, exact: true }));
  note('A genuine concurrent rename caused HTTP 409 item_changed for A. Only the interrupted B was retried. A stayed in My files after reload.');
  for (const key of ['B', 'C', 'D']) await fixtureMutation(key, 'restore');
  await fixtureMutation('A', 'rename', { name: labels.A });
  await page.reload();
  for (const key of selected) await wait(checkbox(key));
}

async function runBatch(label, command, action, target, losses, width) {
  await page.setViewportSize(width);
  await select();
  const trigger = button(selectedBar(), command);
  if (label === 'mixed-star') await audit(selectedBar(), '01-desktop-selection');
  if (label === 'trash') await audit(selectedBar(), '06-narrow-selection');
  const wanted = action === 'star' ? target === 'starred' : undefined;
  const original = round(label, action, wanted, losses);
  const before = await state();
  await trigger.press('Enter');
  if (action === 'delete') {
    await wait(confirmation());
    await escapeTo(confirmation(), trigger, 'Delete confirmation');
    assert.equal(original.requests.length, 0);
    await trigger.press('Enter');
    await wait(confirmation());
    await audit(confirmation(), '10-narrow-first-confirmation');
    assert.equal(original.requests.length, 0);
    await button(confirmation(), 'Delete forever').press('Enter');
  }
  const failures = Object.keys(losses);
  const complete = selected.length - failures.length;
  const count = new RegExp(complete + ' of ' + selected.length + ' complete', 'i');
  const generic = page.locator('.files-notice').filter({ hasText: 'Some items could not be updated.' });
  await wait(review().or(generic).first());
  if (!await generic.isVisible()) await wait(summary().filter({ hasText: count }));
  checkRequests(original);
  const intermediate = await state();
  original.server = intermediate;
  for (const key of selected) {
    assert.equal(intermediate[key], losses[key] === 'before' ? before[key] : target, 'Unexpected server state for ' + key);
  }
  if (await generic.first().isVisible() && !await summary().isVisible()) {
    await sessions.capture(page, 'baseline-generic.png');
    report.baseline = { genericNotice: true, retryVisible: await button(page, 'Retry failed items').isVisible() };
    throw Error('The existing batch error did not identify affected files or offer failure-only retry.');
  }
  if (failures.length) {
    await wait(review());
    await audit(summary(), label + '-summary');
    await review().press('Enter');
    await wait(details());
    await verifyRows(failures, label === 'trash' ? '07-narrow-show-ids' : null);
    await audit(details(), label + '-rows');
    await escapeTo(details(), review(), label + ' review');
    await review().press('Enter');
    await wait(details());
    const next = round(label + '-retry', action, wanted);
    await retry().press('Enter');
    if (action === 'delete') {
      const confirmAgain = button(page.getByRole('dialog'), 'Delete forever');
      await wait(confirmAgain);
      assert.equal(next.requests.length, 0, 'Retry must not permanently delete anything before explicit confirmation.');
      const names = (await confirmation().locator('.file-batch-item bdi').allTextContents()).sort();
      assert.deepEqual(names, failures.map(key => labels[key]).sort(), 'Confirmation must mention only failed items.');
      await audit(page.getByRole('dialog'), '11-narrow-retry-confirmation');
      await button(confirmation(), 'Cancel').press('Enter');
      await wait(retry());
      assert.equal(next.requests.length, 0, 'Cancelling a retry must not send a mutation.');
      await retry().press('Enter');
      await wait(confirmAgain);
      assert.equal(next.requests.length, 0);
      await confirmAgain.press('Enter');
    }
    await wait(details().locator('.file-batch-item[data-status="complete"]').nth(3));
    await wait(details().getByText(/4 of 4 complete/i));
    await verifyRows([]);
    await wait(retry(), 'hidden');
    checkRequests(next, original);
    const completeState = await state();
    next.server = completeState;
    for (const key of selected) assert.equal(completeState[key], target);
    if (action === 'delete' || label === 'mixed-star') await audit(details(), label + '-recovered');
    await button(details(), 'Done').press('Enter');
    await wait(details(), 'hidden');
    note(label + ' retried only ' + failures.join(', ') + ' with unchanged command bodies. All four results matched their original IDs.');
  }
  await page.reload();
  await wait(page.locator('.files-header-settings'));
  const durable = await state();
  for (const key of selected) assert.equal(durable[key], target);
  if (target === 'absent') {
    for (const key of selected) {
      const response = await page.request.get(base + '/api/workspaces/' + identity.workspaceId + '/files/items/' + records.get(key).id,
        { headers: { 'X-Visionary-Account': identity.personId, Accept: 'application/json' } });
      assert.equal(response.status(), 404);
    }
  }
  await page.goto(home + (target === 'trash' ? '?view=trash' : '?view=my'));
  if (target === 'absent') await wait(checkbox('E'));
  else for (const key of selected) await wait(checkbox(key));
  assert.equal(await page.locator('.files-row').count(), target === 'absent' ? 1 : target === 'trash' ? 4 : 5);
  note(label + ' persisted through reload. Unselected E stayed in My files without a star.');
}

try {
  process.env.DATA_WORKSPACE_SETTINGS_ENABLED = 'true';
  realm = await startCurriculumRealm({ root, workDir, databaseUrl, note, config: {
    base, apiPort: 3120 + offset, hubPort: 44320 + offset, isolatedFrontendBuild: true, syntheticFiles: true,
    authHost: '127.0.0.1:' + (59320 + offset), firestoreHost: '127.0.0.1:' + (58320 + offset),
    productionDocumentsCommit: commit,
  } });
  browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--no-proxy-server'] });
  report.edge = browser.version();
  const email = 'batch-teacher@example.test', password = 'Batch-' + randomBytes(18).toString('hex');
  await realm.admin.createUser({ email, password, emailVerified: true });
  sessions = fileSessions({ evidence, report, password, browser, realm });
  ({ page, identity } = await sessions.signInRole(desktop, email, 'Class Teacher', 'I am a Teacher'));
  await seed();
  await page.route(/\/api\/workspaces\/[^/]+\/files\/items\/[^/]+\/(?:star|trash|restore|delete)$/, intercept);
  await runBatch('mixed-star', 'Star', 'star', 'starred', { C: 'after' }, desktop);
  await runBatch('remove-star', 'Remove star', 'star', 'plain', { B: 'before', D: 'after' }, desktop);
  await conflict();
  await runBatch('trash', 'Move to trash', 'trash', 'trash', { B: 'before', C: 'after' }, narrow);
  await runBatch('restore', 'Restore', 'restore', 'plain', { B: 'before', C: 'after' }, desktop);
  await runBatch('trash-again', 'Move to trash', 'trash', 'trash', {}, narrow);
  await runBatch('delete', 'Delete forever', 'delete', 'absent', { B: 'before', C: 'after' }, narrow);
  await sessions.capture(page, '12-only-unselected-remains.png');
  assert.deepEqual(report.issues, []);
  report.passed = true;
} catch (error) {
  report.failure = error.message.split('\n').slice(0, 3).join(' ').replace(/https?:\/\/\S+/g, '[URL]');
  if (page) await sessions.capture(page, 'failure.png').catch(() => {});
  throw error;
} finally {
  await writeFile(join(evidence, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  console.log('Evidence', evidence);
  await browser?.close();
  await realm?.close();
  await rm(workDir, { recursive: true, force: true });
}
