// Run after building the backend with DATA_TEST_DATABASE_URL pointing to the
// disposable loopback database. Only synthetic sessions and local storage.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { startCurriculumRealm } from './curriculum-realm.mjs';
import { fileSessions } from './file-sessions.mjs';
import { loginViaUi } from './qa-session.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const databaseUrl = process.env.DATA_TEST_DATABASE_URL;
assert.ok(databaseUrl && new URL(databaseUrl).hostname === '127.0.0.1' &&
  new URL(databaseUrl).pathname === '/visionary_data_test_kan42', 'Use the disposable loopback database.');
const offset = Number(process.env.FILES_PREFERENCES_OFFSET ?? 162);
assert.ok(Number.isSafeInteger(offset) && offset > 0 && offset < 1000);
const base = 'http://127.0.0.1:' + (4320 + offset);
const home = base + '/dashboard/files';
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
const commit = git('rev-parse', 'HEAD');
const evidence = join(root, 'artifacts/research/visionary-file/preferences', commit.slice(0, 9) + '-' + Date.now());
await mkdir(evidence, { recursive: true });
const report = { commit, dirty: !!git('status', '--porcelain', '--', 'frontend', 'backend/upstream/backend/src'),
  environment: 'Isolated PostgreSQL, Firebase emulators, private local storage, desktop and touch-emulated Edge',
  checks: [], screenshots: [], failures: [], limits: ['Touch gestures use emulated input. Physical devices and screen readers were not tested.'] };
const workDir = await mkdtemp(join(tmpdir(), 'visionary-file-preferences-'));
const note = message => { report.checks.push(message); console.log(message); };
const button = (area, name) => area.getByRole('button', { name, exact: true });
const row = (page, name) => page.locator('.files-row').filter({ has: page.getByText(name, { exact: true }) });
const menu = page => page.locator('.files-action-menu[role="menu"]');
const wait = (element, state = 'visible') => element.waitFor({ state, timeout: 10000 });
const picture = 'Orbit diagram.png';
const wide = { width: 1440, height: 930 };
let realm, browser, session, desktop;

async function verify(id, page, test) {
  try { await test(); }
  catch (error) {
    const reason = error.message.split('\n').slice(0, 3).join(' ').replace(/https?:\/\/\S+/g, '[URL]');
    console.error(id, reason);
    report.failures.push({ id, reason });
    await session.capture(page() || desktop, id + '-failure.png').catch(() => {});
  }
}

async function launch(page) {
  await page.locator('.workspace-apps-trigger').press('Enter');
  await page.getByRole('menuitem', { name: 'File', exact: true }).press('Enter');
  await page.waitForURL(home);
  await wait(page.locator('.files-header-settings'));
}

async function settings(page, apply) {
  await page.locator('.files-header-settings').press('Enter');
  const dialog = page.getByRole('dialog').filter({ has: page.locator('.files-settings') });
  await wait(dialog);
  await apply(dialog);
  await button(dialog, 'Done').press('Enter');
  await wait(dialog, 'hidden');
}

async function reopened(url, heading) {
  const context = desktop.context();
  await desktop.close();
  desktop = await context.newPage();
  desktop.setDefaultTimeout(15000);
  await desktop.goto(url);
  await wait(desktop.getByRole('heading', { name: heading, exact: true }).first());
  await wait(desktop.locator('.files-header-settings'));
  assert.equal(desktop.url(), url);
}

async function startPage() {
  const choose = name => settings(desktop, async dialog => {
    const group = dialog.getByRole('radiogroup', { name: 'Start page' });
    const option = group.getByRole('radio', { name, exact: true });
    await option.check();
    assert.ok(await option.isChecked());
  });
  await launch(desktop);
  await choose('My files');
  await reopened(home, 'My files');
  await session.capture(desktop, '01-my-files-unqualified.png');
  await reopened(home + '?view=trash', 'Trash');
  await reopened(home + '?view=home', 'Visionary File');
  await reopened(home, 'My files');
  await choose('Home');
  await reopened(home, 'Visionary File');
  await reopened(home + '?view=my', 'My files');
  await reopened(home, 'Visionary File');
  await choose('My files');
  await reopened(home, 'My files');
  note('DR-009 Both device start choices survived closing the tab and a fresh bare File URL. Explicit Home, My files and Trash views took priority.');
}

async function uploadPicture(page) {
  const image = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 320; canvas.height = 200;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#eef6ff'; ctx.fillRect(0, 0, 320, 200);
    ctx.strokeStyle = '#1669b2'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.ellipse(160, 100, 115, 62, -0.25, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#f08826'; ctx.beginPath(); ctx.arc(121, 108, 24, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#1461a9'; ctx.beginPath(); ctx.arc(271, 72, 12, 0, Math.PI * 2); ctx.fill();
    return canvas.toDataURL().split(',')[1];
  });
  await session.uploadFromMenu(page, { name: picture, mimeType: 'image/png', buffer: Buffer.from(image, 'base64') });
  const panel = page.locator('.files-upload-panel');
  await wait(panel.getByText('Uploaded', { exact: true }));
  await button(panel, 'Done').click();
  await wait(row(page, picture));
}

async function target(locator, keyboard = false) {
  await wait(locator);
  const result = await locator.evaluate(element => {
    const box = element.getBoundingClientRect(), css = getComputedStyle(element);
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    return { size: box.width >= 44 && box.height >= 44, hit: element.contains(hit) && Number(css.opacity) > 0,
      focus: element === document.activeElement && element.matches(':focus-visible') &&
        (parseFloat(css.outlineWidth) > 0 || css.boxShadow !== 'none') };
  });
  assert.ok(result.size && result.hit, 'The action must be visible and at least 44 px.');
  if (keyboard) assert.ok(result.focus, 'Keyboard focus must be visible.');
}

async function actions(page) {
  const item = row(page, picture), main = item.locator('.files-row-main');
  const star = button(item, 'Star ' + picture);
  const more = button(item, 'More actions — ' + picture);
  assert.ok(await page.evaluate(() => matchMedia('(hover:hover)').matches));
  await main.hover();
  assert.ok(await main.evaluate(element => element.matches(':hover')));
  await target(star); await target(more);
  await session.capture(page, '02-mouse-actions.png');
  await page.mouse.move(1, 1);
  for (const forcedColors of ['none', 'active']) {
    await page.emulateMedia({ forcedColors });
    await item.getByRole('checkbox').focus();
    await page.keyboard.press('Tab');
    await target(main, true);
    await page.keyboard.press('Tab');
    await target(star, true);
    await page.keyboard.press('Tab');
    await target(more, true);
    await session.capture(page, '03-focus-' + forcedColors + '.png');
    await page.keyboard.press('Enter');
    for (const name of ['Preview', 'Download', 'Star', 'Share', 'Details']) {
      await wait(menu(page).getByRole('menuitem', { name, exact: true }));
    }
    await page.keyboard.press('Escape');
    await wait(menu(page), 'hidden');
    assert.ok(await more.evaluate(node => node === document.activeElement));
  }
  await page.emulateMedia({ forcedColors: 'none' });
  await star.press('Space');
  await button(item, 'Remove star ' + picture).press('Space');
  await wait(star);
  note('DR-029 Hover, keyboard focus and forced colors exposed named row actions. The Star command toggled in both directions. Escape returned to More actions.');
}

async function cards() {
  const toggle = enabled => settings(desktop, async dialog => {
    const option = dialog.getByRole('checkbox', { name: 'Show file previews in grid view.' });
    await option.setChecked(enabled);
    assert.equal(await option.isChecked(), enabled);
  });
  const check = async (enabled, mode) => {
    const item = row(desktop, picture);
    await wait(item);
    await target(button(item, 'More actions — ' + picture));
    const img = item.locator('.files-card-cover img');
    if (enabled && mode === 'grid') {
      await wait(img);
      assert.deepEqual(await img.evaluate(async image => {
        await image.decode();
        return [image.naturalWidth, image.naturalHeight];
      }), [320, 200]);
    } else {
      if (mode === 'grid') await wait(item.locator('.files-card-cover-plain'));
      assert.equal(await img.count(), 0);
    }
    if (mode === 'list') await target(button(item, 'Star ' + picture));
  };
  await desktop.goto(home + '?view=my');
  await check(true, 'list');
  await button(desktop, 'Grid view').click();
  await check(true, 'grid');
  const grid = desktop.url();
  for (const enabled of [false, true]) {
    await toggle(enabled);
    await check(enabled, 'grid');
    await reopened(grid, 'My files');
    await check(enabled, 'grid');
    await session.capture(desktop, '04-preview-' + (enabled ? 'on' : 'off') + '.png');
    await button(desktop, 'List view').click();
    await check(enabled, 'list');
    await button(desktop, 'Grid view').click();
    await check(enabled, 'grid');
  }
  note('DR-165 Toggling preview cards off showed a plain icon and on decoded the original 320 by 200 PNG. Each choice survived reopening. List actions remained usable.');
}

async function support(page) {
  await page.goto(home + '?view=my&display=grid');
  await row(page, picture).locator('.files-row-main').press('Enter');
  await wait(page.locator('.files-inspector img.files-preview-image'));
  const source = page.url(), item = new URL(source).searchParams.get('item');
  assert.ok(item);
  const outbound = [];
  const track = request => {
    if (!['GET','HEAD'].includes(request.method()) && /support|feedback/i.test(request.url())) outbound.push(request.method());
  };
  page.on('request', track);
  await page.locator('.files-header-settings').press('Enter');
  const dialog = page.getByRole('dialog');
  await wait(dialog.locator('.files-settings'));
  await button(dialog, 'Help & feedback').press('Enter');
  await page.waitForURL(base + '/dashboard/support');
  await wait(page.locator('.v-support-page'));
  assert.equal(page.url(), base + '/dashboard/support');
  const visible = (await page.locator('body').innerText()) + (await page.title());
  assert.ok(!visible.includes(item) && !visible.includes(picture));
  await session.capture(page, '05-support.png');
  await page.keyboard.press('Alt+ArrowLeft');
  const keyboard = await page.waitForURL(source, { timeout: 2500 }).then(() => true, () => false);
  if (!keyboard) {
    report.limits.push('Headless Edge did not process Alt+Left. Used browser history Back after keyboard activation.');
    await page.goBack();
  }
  await page.waitForURL(source);
  await wait(page.locator('.files-inspector img.files-preview-image'));
  assert.equal(await button(page, 'Grid view').getAttribute('aria-pressed'), 'true');
  assert.deepEqual(outbound, []);
  page.off('request', track);
  await session.capture(page, '06-support-return.png');
  note('DR-173 Keyboard opened support without the file name or ID. ' +
    (keyboard ? 'Alt+Left' : 'Browser Back') + ' restored the same grid and preview. No support or feedback mutation was sent.');
}

async function folders({ page, identity }) {
  const token = (await (await page.request.get(base + '/api/auth/csrf')).json()).token;
  for (let i = 1; i <= 16; i++) {
    const response = await page.request.post(base + '/api/workspaces/' + identity.workspaceId + '/files/folders', {
      headers: { Origin: base, 'X-Visionary-Account': identity.personId, 'X-CSRF-Token': token, Accept: 'application/json' },
      data: { version: 1, commandId: randomUUID(), name: 'Lesson ' + String(i).padStart(2,'0'), parentId: null },
    });
    assert.equal(response.status(), 201);
  }
}

async function touch(student) {
  const page = student.page;
  assert.ok(await page.evaluate(() => matchMedia('(hover:none) and (pointer:coarse)').matches));
  await folders(student);
  await launch(page);
  const directory = home + '?view=my';
  await page.goto(directory);
  const item = row(page, 'Lesson 05');
  const main = item.locator('.files-row-main');
  const more = button(item, 'More actions — Lesson 05');
  const popup = menu(page);
  await wait(main);
  await main.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await target(more);
  await more.tap();
  await wait(popup);
  const actions = () => popup.getByRole('menuitem').allTextContents();
  const labels = await actions();
  for (const name of ['Open', 'Rename', 'Star', 'Folder color', 'Share', 'Details']) {
    await wait(popup.getByRole('menuitem', { name, exact: true }));
  }
  await session.capture(page, '07-phone-actions.png');
  await page.keyboard.press('Escape');
  await wait(popup, 'hidden');
  const cdp = await page.context().newCDPSession(page);
  const finger = (type, point) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: point ? [point] : [] });
  const center = async () => {
    const box = await main.boundingBox();
    assert.ok(box);
    return { x: Math.round(box.x + box.width * 0.45), y: Math.round(box.y + box.height / 2) };
  };
  const before = await center();
  await finger('touchStart', before);
  await delay(90);
  for (let i = 1; i <= 7; i++) {
    await finger('touchMove', { x: before.x, y: before.y - 21 * i });
    await delay(25);
  }
  await delay(620);
  assert.equal(await popup.count(), 0);
  await finger('touchEnd');
  await delay(180);
  const distance = before.y - (await center()).y;
  assert.ok(distance > 35, 'Touch move must scroll the actual File list.');
  assert.equal(await popup.count(), 0);
  assert.equal(page.url(), directory);
  note('DR-034 Touch scrolling moved the folder row ' + distance + ' px and cancelled the hold. No menu or navigation followed release.');
  await main.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  const where = await center();
  const trace = await page.evaluateHandle(() => {
    const controller = new AbortController();
    const events = [];
    let started;
    const listener = event => {
      started ??= event.timeStamp;
      const surface = ['files-row-main', 'files-action-menu', 'files-row-actions'].find(name => event.target.closest('.' + name));
      events.push([Math.round(event.timeStamp - started), event.type, surface || event.target.tagName]);
    };
    for (const type of ['pointerdown', 'contextmenu', 'pointerup', 'touchend', 'mousedown', 'focusin', 'mouseup', 'click']) {
      document.addEventListener(type, listener, { capture: true, signal: controller.signal });
    }
    return { controller, events };
  });
  await finger('touchStart', where);
  const started = Date.now();
  await delay(220);
  assert.equal(await popup.count(), 0, 'A short stationary touch opened the context menu early.');
  await page.waitForFunction(() => document.querySelector('.files-action-menu[role="menu"]')?.checkVisibility(), null, { timeout: 2500 });
  const elapsed = Date.now() - started;
  await delay(180);
  const bounds = await popup.boundingBox();
  await session.capture(page, '08-phone-before-release.png');
  await finger('touchEnd');
  await delay(240);
  report.touch = { where, bounds, elapsed, events: await trace.evaluate(({ controller, events }) => {
    controller.abort();
    return events;
  }) };
  await trace.dispose();
  assert.equal(page.url(), directory, 'Release opened a folder unintentionally.');
  assert.ok(await popup.isVisible(), 'The folder menu disappeared on touch release.');
  assert.deepEqual(await actions(), labels);
  await session.capture(page, '08-phone-held.png');
  const scrollMenu = async () => {
    const box = await popup.boundingBox();
    const x = Math.round(box.x + box.width / 2);
    const bottom = Math.round(Math.min(page.viewportSize().height, box.y + box.height) - 34);
    const travel = Math.floor((bottom - box.y - 40) / 12);
    assert.ok(travel > 0);
    await finger('touchStart', { x, y: bottom });
    for (let i = 1; i <= 12; i++) {
      await finger('touchMove', { x, y: bottom - travel * i });
      await delay(22);
    }
    await delay(120);
    await finger('touchEnd');
    await delay(250);
  };
  await scrollMenu();
  const last = popup.getByRole('menuitem', { name: 'Move to trash', exact: true });
  assert.ok(await last.evaluate(element => element === [...element.closest('[role="menu"]').querySelectorAll('[role="menuitem"]')].at(-1)));
  report.touch.lastAction = await last.boundingBox();
  await session.capture(page, '09-phone-last-command.png');
  assert.ok(report.touch.lastAction.y + report.touch.lastAction.height <= page.viewportSize().height,
    'The last command stayed out of reach after scrolling through the folder menu.');
  await target(last);
  await last.tap();
  const confirm = page.getByRole('dialog', { name:'Move to trash', exact:true });
  await wait(confirm.getByText('Lesson 05', { exact:true }));
  await session.capture(page, '10-phone-confirmation.png');
  await button(confirm, 'Cancel').tap();
  await wait(confirm, 'hidden');
  assert.equal(page.url(), directory);
  await more.tap();
  await wait(popup);
  await scrollMenu();
  const details = popup.getByRole('menuitem', { name: 'Details', exact: true });
  await target(details);
  await details.tap({ timeout: 5000 });
  await wait(page.locator('.files-inspector-title').getByText('Lesson 05', { exact:true }));
  await session.capture(page, '11-phone-details.png');
  assert.equal(new URL(page.url()).searchParams.get('folder'), null);
  await button(page.locator('.files-inspector-head'), 'Close').tap();
  await wait(page.locator('.files-inspector'), 'hidden');
  await main.tap();
  await wait(page.getByRole('heading', { name: 'Lesson 05', exact:true }));
  assert.ok(new URL(page.url()).searchParams.get('folder'));
  await cdp.detach();
  note('DR-034 An emulated touch hold opened the menu after about ' + elapsed +
    ' ms. Release kept the menu open. Swiping reached Move to trash and Cancel preserved the folder. ' +
    'More actions showed the same commands, Details worked and a later tap opened the folder.');
}

try {
  process.env.DATA_WORKSPACE_SETTINGS_ENABLED = 'true';
  process.env.DATA_CLASSROOM_ENABLED = 'true';
  realm = await startCurriculumRealm({ root, workDir, databaseUrl, note, config: {
    base, apiPort: 3120 + offset, hubPort: 44320 + offset, isolatedFrontendBuild: true, syntheticFiles: true,
    authHost: '127.0.0.1:' + (59320 + offset), firestoreHost: '127.0.0.1:' + (58320 + offset),
    productionDocumentsCommit: commit,
  } });
  browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--no-proxy-server'] });
  report.edge = browser.version();
  const password = 'Prefs-' + randomBytes(18).toString('hex');
  const emails = ['teacher@example.test', 'learner@example.test'];
  for (const email of emails) await realm.admin.createUser({ email, password, emailVerified: true });
  session = fileSessions({ evidence, report, password, browser, realm });
  const [teacher, student] = await Promise.all([
    session.signInRole(wide, emails[0], 'Class Teacher', 'I am a Teacher'),
    session.signIn({ width:390, height:844 }, emails[1], 'Class Learner'),
  ]);
  await teacher.context.close();
  const context = await browser.newContext({ viewport:wide, hasTouch:false, reducedMotion:'reduce' });
  desktop = await context.newPage();
  await loginViaUi(desktop, base, { email:emails[0], password });
  await wait(desktop.getByRole('heading', { name:'Home', exact:true }));
  await wait(desktop.locator('aside a[href="/dashboard/prepare"]:visible').first());
  assert.equal(await desktop.getByRole('navigation', { name:'Teaching tools' }).count(), 0);
  await verify('DR-009', () => desktop, startPage);
  await desktop.goto(home + '?view=my');
  await uploadPicture(desktop);
  await verify('DR-029', () => desktop, () => actions(desktop));
  await desktop.emulateMedia({ forcedColors:'none' });
  await verify('DR-165', () => desktop, cards);
  await verify('DR-173', () => desktop, () => support(desktop));
  await verify('DR-034', () => student.page, () => touch(student));
  assert.equal(report.failures.length, 0, 'Review the File preferences report.');
  report.passed = true;
} finally {
  report.passed ??= false;
  await writeFile(join(evidence,'report.json'), JSON.stringify(report,null,2) + '\n');
  console.log('Evidence', evidence);
  await browser?.close();
  await realm?.close();
  await rm(workDir, { recursive:true, force:true });
}
