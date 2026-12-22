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
import { liveIdentity, loginViaUi } from './qa-session.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const databaseUrl = process.env.DATA_TEST_DATABASE_URL;
assert.ok(databaseUrl, 'Use the disposable PostgreSQL test database.');
const evidence = join(root, 'artifacts/research/workspace-apps-20261221');
const workDir = await mkdtemp(join(tmpdir(), 'visionary-workspace-apps-qa-'));
await mkdir(evidence, { recursive: true });
const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
const password = 'Apps-' + randomBytes(12).toString('hex');
const desktop = { width: 1440, height: 950 };
const phone = { width: 390, height: 844 };
const report = { commit, environment: 'disposable PostgreSQL, Firebase emulators and local private object store', checks: [], screenshots: [], viewports: [], detailViewports: [], roles: [], apps: {} };
const itemUrls = {};
const loadingAudit = { apiStatusCounts: {}, apiErrors: [], apiFailures: [], pageErrors: [], consoleErrors: [] };
function observePage(page) {
  page.on('pageerror', error => loadingAudit.pageErrors.push(new URL(page.url()).pathname + ' ' + String(error).slice(0, 240)));
  page.on('response', response => {
    if (!response.url().includes('/api/')) return;
    const status = response.status();
    loadingAudit.apiStatusCounts[status] = (loadingAudit.apiStatusCounts[status] || 0) + 1;
    if (status >= 400) loadingAudit.apiErrors.push({ status, path: new URL(response.url()).pathname });
    if (status >= 500) loadingAudit.apiFailures.push({ status, path: new URL(response.url()).pathname });
  });
  page.on('requestfailed', request => {
    if (!request.url().includes('/api/')) return;
    const error = request.failure()?.errorText || 'failed';
    if (error === 'net::ERR_ABORTED') return;
    loadingAudit.apiFailures.push({ path: new URL(request.url()).pathname, error });
  });
  page.on('console', message => { if (message.type() === 'error') loadingAudit.consoleErrors.push(message.text().slice(0, 240)); });
}
const note = message => { report.checks.push(message); console.log(message); };
let realm, browser;

async function capture(page, name) {
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: join(evidence, name) });
  report.screenshots.push(name);
}
async function workspace(page) {
  for (let attempt = 0; attempt < 64; attempt++) {
    const identity = await liveIdentity(page);
    if (identity?.personId && identity.workspaceId) return identity;
    await delay(250);
  }
  throw Error('A test account workspace did not become available.');
}
async function dismissIntro(page) {
  const close = page.getByRole('button', { name: 'Close introduction', exact: true });
  if (await close.isVisible().catch(() => false)) { await close.click(); await close.waitFor({ state: 'hidden' }); }
}
async function onboardStudent(page, name) {
  const next = page.getByRole('button', { name: 'Continue', exact: true }).last();
  await page.getByRole('button', { name: /I am a Learner/ }).click();
  await next.click();
  await page.getByLabel('What should we call you?').fill(name);
  await page.getByLabel('Your age range').selectOption('adult');
  await next.click();
  await page.getByRole('button', { name: /^School\b/ }).click();
  await page.getByLabel('Preferred learning language').selectOption('English');
  await next.click();
  await page.getByLabel('School board').selectOption('CBSE');
  await page.getByLabel('Class', { exact: true }).selectOption('Class 9');
  await next.click();
  await page.getByRole('button', { name: 'Start using Visionary' }).click();
  await page.waitForURL(/\/dashboard\/home/);
  const identity = await workspace(page);
  await dismissIntro(page);
  return identity;
}
async function onboardRole(page, roleLabel, name) {
  const next = page.getByRole('button', { name: 'Continue', exact: true }).last();
  await page.getByRole('button', { name: roleLabel }).click();
  await next.click();
  await page.getByLabel('What should we call you?').fill(name);
  await page.getByLabel('Your age range').selectOption('adult');
  await next.click();
  if (roleLabel.includes('Teacher')) await page.getByLabel('Your teaching context').selectOption('independent');
  else if (roleLabel.includes('Organization')) {
    await page.getByLabel('Organization name').fill(name + ' Org');
    await page.getByLabel('Organization type').selectOption('training');
  }
  await page.getByRole('button', { name: 'Continue', exact: true }).last().click();
  const finish = page.getByRole('button', { name: 'Start using Visionary' });
  await finish.waitFor(); await finish.click();
  await page.waitForURL(/\/dashboard\/home/);
  const identity = await workspace(page);
  await dismissIntro(page);
  return identity;
}
async function signIn(viewport, email, name) {
  const context = await browser.newContext({ viewport, reducedMotion: 'reduce', permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  observePage(page);
  await loginViaUi(page, realm.base, { email, password });
  return { context, page, identity: await onboardStudent(page, name) };
}
async function signInRole(viewport, email, name, roleLabel) {
  const context = await browser.newContext({ viewport, reducedMotion: 'reduce' });
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  observePage(page);
  await loginViaUi(page, realm.base, { email, password });
  return { context, page, identity: await onboardRole(page, roleLabel, name) };
}
async function waitSaved(page) {
  await page.waitForTimeout(120);
  await page.waitForFunction(() => document.querySelector('.apps-editor-title [role="status"]')?.textContent?.trim() === 'Saved', null, { timeout: 15000 });
}
async function gotoAppsPage(page, url, timeout = 30000) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await page.goto(url);
    try {
      await page.locator('.v-apps-page').waitFor({ timeout: attempt === 0 ? timeout : 45000 });
      return;
    } catch (error) {
      if (attempt === 2) throw error;
      await page.waitForTimeout(60000 - (Date.now() % 60000) + 1500);
    }
  }
}
async function newItem(page, path, name, template = null) {
  await gotoAppsPage(page, realm.base + path);
  await page.locator('.apps-library-header').waitFor();
  await page.locator('.apps-library-actions').getByRole('button', { name: 'New', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.locator('#apps-new-name').fill(name);
  if (template) await dialog.locator('.apps-template-option').filter({ hasText: template }).locator('input').check();
  await dialog.getByRole('button', { name: 'Create', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  await page.waitForURL(/[?&]item=/);
  await page.waitForFunction(expected => {
    const heading = document.querySelector('.apps-editor-head h1');
    const titleInput = document.querySelector('.doc-title-input');
    return Boolean((heading && heading.textContent.includes(expected)) || (titleInput && titleInput.value.includes(expected)));
  }, name);
  await page.locator('.apps-editor-title [role="status"]').filter({ hasText: 'Saved' }).waitFor();
}
async function measureViewport(page) {
  return page.evaluate(() => {
    const main = document.querySelector('#main');
    const overflow = document.documentElement.scrollWidth > innerWidth + 1 || Boolean(main && main.scrollWidth > main.clientWidth + 1);
    const scoped = [...document.querySelectorAll('.v-apps-page button, .v-apps-page select, .v-apps-page input:not([type=file]):not([type=checkbox]):not([type=radio]), .v-apps-page a.v-product-action, .v-apps-page [role="tab"], .v-apps-page .v-product-action')]
      .filter(el => el.getClientRects().length && !el.closest('[aria-hidden="true"]'))
      .filter(el => !el.closest('.sheet-grid td, .slide-thumb, .cal-day, .cal-event-chip, .canvas-node, .doc-block-tools, .messages-bubble-actions, .tasks-subtasks, .project-links,  .project-artifacts preview-pane, .cal-mini'));
    const undersized = scoped.filter(el => { const rect = el.getBoundingClientRect(); return rect.width < 44 || rect.height < 44; })
      .map(el => (el.getAttribute('aria-label') || el.textContent || el.tagName).trim().slice(0, 48));
    return { overflow, undersized };
  });
}

try {
  const offset = Number(process.env.APPS_QA_OFFSET ?? 40);
  assert.ok(Number.isInteger(offset) && offset >= 0 && offset < 900);
  realm = await startCurriculumRealm({ root, workDir, databaseUrl, note, config: {
    base: 'http://127.0.0.1:' + (4320 + offset), apiPort: 3120 + offset,
    authHost: '127.0.0.1:' + (59320 + offset), firestoreHost: '127.0.0.1:' + (58320 + offset),
    hubPort: 44320 + offset, isolatedFrontendBuild: true, syntheticFiles: true, productionDocumentsCommit: commit,
  } });
  const ownerEmail = randomUUID() + '@example.test';
  const friendEmail = randomUUID() + '@example.test';
  for (const address of [ownerEmail, friendEmail]) await realm.admin.createUser({ email: address, password, emailVerified: true });
  browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--no-proxy-server'] });
  const owner = await signIn(desktop, ownerEmail, 'Apps owner');
  const page = owner.page;
  const friend = await signIn(desktop, friendEmail, 'Apps friend');
  const friendPage = friend.page;

  // Launcher: all 12 approved apps are visible, Reading is absent.
  await page.goto(realm.base + '/dashboard/home');
  await page.waitForTimeout(800);
  await page.getByRole('button', { name: 'Open workspace apps' }).click();
  const popup = page.locator('.workspace-app-launcher');
  await popup.waitFor();
  await page.waitForFunction(() => {
    const images = [...document.querySelectorAll('.workspace-app-launcher .workspace-app-icon img')];
    return images.length === 12 && images.every(image => image.complete && image.naturalWidth > 0);
  });
  assert.equal(await popup.locator('.workspace-app-icon img').count(), 12, 'Every app shows its Visionary logo.');
  const launcherDesktop = await popup.evaluate(el => {
    const cs = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    const grid = el.querySelector('.workspace-app-grid');
    const heading = el.querySelector('.workspace-app-launcher-heading strong');
    const tile = el.querySelector('.workspace-app-link');
    const icon = el.querySelector('.workspace-app-icon');
    const label = el.querySelector('.workspace-app-label');
    return {
      width: Math.round(rect.width), height: Math.round(rect.height), radius: cs.borderRadius, background: cs.backgroundColor,
      backdrop: cs.backdropFilter, border: cs.borderTopWidth, shadow: cs.boxShadow, padding: cs.paddingTop,
      columns: getComputedStyle(grid).gridTemplateColumns.split(' ').length, columnGap: getComputedStyle(grid).columnGap, rowGap: getComputedStyle(grid).rowGap,
      headingSize: getComputedStyle(heading).fontSize, headingWeight: getComputedStyle(heading).fontWeight,
      tileWidth: tile.getBoundingClientRect().width, tileHeight: tile.getBoundingClientRect().height,
      iconWidth: Math.round(icon.getBoundingClientRect().width), labelSize: getComputedStyle(label).fontSize,
    };
  });
  assert.equal(launcherDesktop.width, 368, 'The launcher uses the spacious 23rem popover width.');
  assert.equal(launcherDesktop.radius, '24px', 'The launcher uses the product 24px card radius.');
  assert.equal(launcherDesktop.background, 'rgb(255, 255, 255)', 'The launcher shares the semantic product surface.');
  assert.equal(launcherDesktop.backdrop, 'none', 'The launcher uses no one-off glass blur.');
  assert.equal(launcherDesktop.border, '1px', 'The launcher uses the product hairline border.');
  assert.match(launcherDesktop.shadow, /rgba\(0, 0, 0, 0\.26\) 0px 24px 64px -16px/, 'The launcher shares the Files-dialog sheet elevation.');
  assert.equal(launcherDesktop.padding, '16px', 'The launcher keeps generous, even 16px panel padding.');
  assert.equal(launcherDesktop.columns, 3, 'The desktop popover uses a balanced three-column grid.');
  assert.equal(launcherDesktop.columnGap, '4px', 'The grid keeps a restrained column gap.');
  assert.equal(launcherDesktop.rowGap, '6px', 'The grid keeps even row spacing.');
  assert.equal(launcherDesktop.headingSize, '20px', 'The launcher title uses the product section-title role.');
  assert.equal(launcherDesktop.headingWeight, '600', 'The launcher title is semibold.');
  assert.equal(launcherDesktop.iconWidth, 52, 'Every launcher logo renders at 52px.');
  assert.equal(launcherDesktop.labelSize, '15px', 'Launcher labels use the 15px app-caption role.');
  assert.ok(launcherDesktop.tileWidth >= 44 && launcherDesktop.tileHeight >= 96, 'Every desktop tile meets the 44px target with generous height.');
  assert.match(await popup.locator('.workspace-app-launcher-heading').innerText(), /Connect[\s\S]*App guide/);
  for (const label of ['File', 'Documents', 'Sheets', 'Slides', 'Notes', 'Calendar', 'Tasks', 'Forms', 'Canvas', 'Messages', 'Meetings', 'Projects']) {
    assert.equal(await popup.getByRole('menuitem', { name: label, exact: true }).isVisible(), true, `${label} is in the launcher`);
  }
  assert.equal(await popup.getByRole('menuitem', { name: 'Reading', exact: true }).count(), 0, 'Reading stays hidden');
  await capture(page, '01-launcher-all-apps.png');
  await popup.getByRole('menuitem', { name: 'App guide' }).press('Enter');
  await popup.getByRole('menuitem', { name: 'App grid' }).waitFor();
  assert.equal(await popup.locator('.workspace-app-purpose:visible').count(), 12);
  assert.ok(await popup.getByRole('menuitem', { name: /File Store, find and share your work/ }).isVisible());
  await capture(page, '01a-connect-guide.png');
  await popup.getByRole('menuitem', { name: 'App grid' }).press('Enter');
  await popup.getByRole('menuitem', { name: 'File', exact: true }).focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowDown');
  assert.equal(await page.locator('.workspace-app-grid :focus').getAttribute('aria-label'), 'Notes');
  assert.ok(await popup.getByRole('menuitem', { name: 'Recent files', exact: true }).isVisible());
  await page.keyboard.press('Escape');
  // Compact launcher: still three balanced columns, fits 390px, keeps 44px+ targets and 48px logos.
  await page.setViewportSize(phone);
  await page.goto(realm.base + '/dashboard/home');
  await page.waitForTimeout(800);
  await page.getByRole('button', { name: 'Open workspace apps' }).click();
  await popup.waitFor();
  const launcherCompact = await popup.evaluate(el => {
    const rect = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    const grid = el.querySelector('.workspace-app-grid');
    const tiles = [...el.querySelectorAll('.workspace-app-link')].map(tile => tile.getBoundingClientRect());
    const icon = el.querySelector('.workspace-app-icon');
    const label = el.querySelector('.workspace-app-label');
    return {
      left: rect.left, right: rect.right, width: rect.width, padding: cs.paddingTop, radius: cs.borderRadius,
      columns: getComputedStyle(grid).gridTemplateColumns.split(' ').length,
      minTileWidth: Math.min(...tiles.map(t => t.width)), minTileHeight: Math.min(...tiles.map(t => t.height)),
      iconWidth: Math.round(icon.getBoundingClientRect().width), labelSize: getComputedStyle(label).fontSize,
    };
  });
  assert.equal(launcherCompact.columns, 3, 'The compact popover keeps three balanced columns.');
  assert.ok(launcherCompact.left >= 0 && launcherCompact.right <= phone.width, 'The compact popover stays inside the 390px viewport.');
  assert.ok(launcherCompact.width <= 352, 'The compact popover uses the 22rem compact width.');
  assert.equal(launcherCompact.padding, '14px', 'The compact popover keeps balanced 14px padding.');
  assert.equal(launcherCompact.radius, '22px', 'The compact popover keeps concentric 22px corners.');
  assert.equal(launcherCompact.iconWidth, 48, 'Compact launcher logos render at 48px.');
  assert.equal(launcherCompact.labelSize, '13px', 'Compact launcher labels use the 13px secondary role.');
  assert.ok(launcherCompact.minTileWidth >= 44 && launcherCompact.minTileHeight >= 44, 'Every compact tile remains a 44px+ target.');
  await capture(page, '01b-launcher-mobile.png');
  await page.keyboard.press('Escape');
  await page.setViewportSize(desktop);
  // Launcher appearance: dark tokens and forced-colors fallbacks match the product contract.
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto(realm.base + '/dashboard/home');
  await page.waitForTimeout(800);
  await page.getByRole('button', { name: 'Open workspace apps' }).click();
  await popup.waitFor();
  const launcherDark = await popup.evaluate(el => {
    const cs = getComputedStyle(el);
    const label = el.querySelector('.workspace-app-label');
    const logo = el.querySelector('.workspace-app-logo');
    return { bg: cs.backgroundColor, border: cs.borderTopColor, radius: cs.borderRadius, label: getComputedStyle(label).color, iconShadow: getComputedStyle(logo).boxShadow };
  });
  assert.equal(launcherDark.bg, 'rgb(28, 28, 30)', 'Dark launcher uses the product dark surface token.');
  assert.equal(launcherDark.border, 'rgb(58, 58, 60)', 'Dark launcher uses the product dark hairline token.');
  assert.equal(launcherDark.radius, '24px', 'Dark launcher keeps the 24px card radius.');
  assert.equal(launcherDark.label, 'rgb(245, 245, 247)', 'Dark launcher labels use the product dark text token.');
  assert.match(launcherDark.iconShadow, /0px 0px 0px 1px/, 'Dark launcher logos keep only the hairline ring.');
  await capture(page, '01c-launcher-dark.png');
  await page.keyboard.press('Escape');
  await page.emulateMedia({ colorScheme: 'light', forcedColors: 'active' });
  await page.waitForTimeout(300);
  await page.getByRole('button', { name: 'Open workspace apps' }).click();
  await popup.waitFor();
  const launcherForced = await popup.evaluate(el => {
    const probe = document.createElement('span');
    probe.style.color = 'CanvasText';
    probe.style.backgroundColor = 'Canvas';
    el.appendChild(probe);
    const probeStyle = getComputedStyle(probe);
    const cs = getComputedStyle(el);
    const iconStyle = getComputedStyle(el.querySelector('.workspace-app-icon'));
    const result = {
      border: cs.borderTopColor, canvasText: probeStyle.color, background: cs.backgroundColor, canvas: probeStyle.backgroundColor,
      shadow: cs.boxShadow, iconOutlineStyle: iconStyle.outlineStyle, iconOutlineColor: iconStyle.outlineColor,
    };
    probe.remove();
    return result;
  });
  assert.equal(launcherForced.border, launcherForced.canvasText, 'Forced colors gives the launcher a CanvasText border.');
  assert.equal(launcherForced.background, launcherForced.canvas, 'Forced colors uses the Canvas surface.');
  assert.equal(launcherForced.shadow, 'none', 'Forced colors removes the launcher shadow.');
  assert.equal(launcherForced.iconOutlineStyle, 'solid', 'Forced colors outlines the app icons.');
  assert.equal(launcherForced.iconOutlineColor, launcherForced.canvasText, 'Forced colors icon outlines use CanvasText.');
  await capture(page, '01d-launcher-forced-colors.png');
  await page.keyboard.press('Escape');
  await page.emulateMedia({ colorScheme: 'light', forcedColors: 'none' });
  await page.waitForTimeout(200);
  note('The launcher exposes all 12 approved Workspace apps in a balanced three-column HIG popover (368px desktop / 352px compact, 24px/22px radii, 52px/48px logos, 16px/14px padding, shared sheet surface), hides Reading and omits removed Research and Sites.');

  // Documents: tabs, page setup, building blocks, comments, suggestions, present, export, persistence and native sharing.
  await newItem(page, '/dashboard/documents', 'Physics report');
  itemUrls.documents = page.url();
  let dialog = page.getByRole('dialog');
  assert.equal(await page.locator('.doc-title-input').inputValue(), 'Physics report');
  await page.locator('.doc-quick-start').waitFor();
  await page.locator('.doc-tabs-rail').waitFor();
  await page.locator('.doc-title-input').fill('Physics report revised');
  await page.locator('.doc-title-input').press('Enter');
  await waitSaved(page);
  assert.equal(await page.locator('.doc-title-input').inputValue(), 'Physics report revised');
  await page.locator('.doc-title-input').fill('Physics report');
  await page.locator('.doc-title-input').press('Enter');
  await waitSaved(page);
  assert.equal(await page.locator('.doc-title-input').inputValue(), 'Physics report');
  await page.locator('.apps-editor-head').getByRole('button', { name: 'Star', exact: true }).click();
  await page.locator('.apps-editor-head').getByRole('button', { name: 'Starred', exact: true }).waitFor();

  async function checkEditorToolbar(toolbar) {
    const state = await toolbar.evaluate(el => {
      const controls = Array.from(el.querySelectorAll('button')).filter(button => button.getClientRects().length);
      return {
        name: el.getAttribute('aria-label'),
        controls: controls.length,
        grouped: controls.every(button => button.closest('[role="group"][aria-label]')),
        stops: controls.filter(button => !button.disabled && button.tabIndex === 0).length,
        overflow: el.scrollWidth - el.clientWidth,
      };
    });
    assert.ok(state.controls > 0 && state.controls <= 7, state.name + ' fits within seven visible controls');
    assert.ok(state.grouped, state.name + ' has named control groups');
    assert.equal(state.stops, 1, state.name + ' has one keyboard tab stop');
    assert.ok(state.overflow <= 1, state.name + ' fits without scrolling');
  }
  const toolbar = page.getByRole('toolbar', { name: 'Document tools' });
  const toolsPanel = page.locator('.editor-tools-popover');
  const openTools = async (bar, name) => {
    await bar.getByRole('button', { name, exact: true }).click();
    await toolsPanel.waitFor();
    const counts = await toolsPanel.locator(':scope > [role="group"]').evaluateAll(groups =>
      groups.map(group => group.querySelectorAll('button,input,select').length));
    assert.ok(counts.length && counts.every(count => count > 0 && count <= 7), name + ' groups have up to seven controls each');
  };
  const closeTools = async () => {
    await toolsPanel.getByRole('button', { name: 'Close', exact: true }).click();
    await toolsPanel.waitFor({ state: 'hidden' });
  };
  const toolAction = async (bar, group, name) => {
    await openTools(bar, group);
    await toolsPanel.getByRole('button', { name, exact: true }).click();
    await toolsPanel.waitFor({ state: 'hidden' });
  };
  const insertBlock = async name => {
    await toolbar.getByRole('button', { name: 'Insert', exact: true }).click();
    await page.locator('.doc-insert-dialog').getByRole('button', { name, exact: true }).click();
    await page.locator('.doc-insert-dialog').waitFor({ state: 'hidden' });
  };
  const documentCommand = async name => {
    await toolbar.getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('menuitem', { name, exact: true }).click();
  };
  await checkEditorToolbar(toolbar);
  const firstRich = page.locator('.doc-rich').first();
  // Hold the first real acknowledgement until a newer edit exists. A user
  // switching apps at this point must get both the destination and the edit.
  const expectedParagraph = 'Electric fields describe force at a distance.';
  const firstSave = Promise.withResolvers();
  const releaseSave = Promise.withResolvers();
  let writes = 0;
  const interceptSave = async route => {
    if (route.request().method() !== 'PUT' || ++writes !== 1) return route.continue();
    const response = await route.fetch();
    firstSave.resolve(response.status());
    await releaseSave.promise;
    await route.fulfill({ response });
  };
  await page.route('**/items/**', interceptSave);
  try {
    await firstRich.fill('Electric fields');
    assert.equal(await Promise.race([firstSave.promise, delay(12000).then(() => 0)]), 200);
    await firstRich.fill(expectedParagraph);
    await page.locator('.workspace-apps-trigger').press('Enter');
    await popup.getByRole('menuitem', { name: 'File', exact: true }).press('Enter');
    releaseSave.resolve();
    await page.waitForURL(/\/dashboard\/files$/);
    assert.equal(writes, 2, 'The newer edit also reached the server before leaving.');
  } finally {
    releaseSave.resolve();
    await page.unroute('**/items/**', interceptSave);
  }
  await page.goto(itemUrls.documents);
  await firstRich.waitFor();
  assert.equal((await firstRich.innerText()).trim(), expectedParagraph);
  note('A second edit during a pending save survived a direct Connect switch to Files and a fresh read.');
  await insertBlock('Add heading');
  await page.locator('.doc-rich').filter({ hasText: /^$/ }).last().fill('Key idea');
  await insertBlock('Add formula');
  await insertBlock('Add table');
  await page.getByLabel('Cell 1, 1').fill('Quantity');
  await waitSaved(page);

  // Insert building block: code block.
  await toolbar.getByRole('button', { name: 'Insert', exact: true }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('heading', { name: 'Insert', exact: true }).waitFor();
  await capture(page, '02c-documents-insert-dialog.png');
  await dialog.locator('.doc-insert-option').filter({ hasText: 'Code block' }).click();
  await dialog.waitFor({ state: 'hidden' });
  await page.locator('.doc-code-block textarea').fill('const field = 42;');
  await page.locator('.doc-code-block select').selectOption('python');
  await waitSaved(page);

  // Insert building block: web bookmark.
  await toolbar.getByRole('button', { name: 'Insert', exact: true }).click();
  dialog = page.getByRole('dialog');
  await dialog.locator('.doc-insert-option').filter({ hasText: 'Web bookmark' }).click();
  await dialog.waitFor({ state: 'hidden' });
  const bookmarkBlock = page.locator('.doc-bookmark-block');
  await bookmarkBlock.locator('input').nth(0).fill('Field reference');
  await bookmarkBlock.locator('input').nth(1).fill('https://example.test/fields');
  await bookmarkBlock.locator('input').nth(2).fill('A short physics reference.');
  await waitSaved(page);

  // Insert building block: typed sign-off and save it as a reusable block.
  await toolbar.getByRole('button', { name: 'Insert', exact: true }).click();
  dialog = page.getByRole('dialog');
  await dialog.locator('.doc-insert-option').filter({ hasText: 'Sign-off' }).click();
  await dialog.waitFor({ state: 'hidden' });
  const signatureBlock = page.locator('.doc-signature-block').last();
  await signatureBlock.locator('input').nth(0).fill('A. Teacher');
  await signatureBlock.locator('input').nth(1).fill('Reviewer');
  await signatureBlock.locator('input').nth(3).fill('Reviewed for class');
  assert.match(await signatureBlock.innerText(), /Typed sign-off only/);
  await waitSaved(page);
  await page.locator('.doc-block').filter({ has: page.locator('.doc-signature-block') }).last().locator('.doc-block-more').click();
  await page.getByRole('menuitem', { name: 'Save as reusable block', exact: true }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByLabel('Saved block name').fill('Review sign-off');
  await dialog.getByRole('button', { name: 'Save block', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  await waitSaved(page);
  await toolbar.getByRole('button', { name: 'Insert', exact: true }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByText('Saved blocks', { exact: true }).waitFor();
  await dialog.locator('.doc-saved-row button').filter({ hasText: 'Review sign-off' }).click();
  await dialog.waitFor({ state: 'hidden' });
  assert.equal(await page.locator('.doc-signature-block').count(), 2);
  await waitSaved(page);

  // Insert smart chip.
  await toolbar.getByRole('button', { name: 'Insert', exact: true }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Status', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  const chip = page.locator('.doc-chip').last();
  await chip.locator('input').nth(0).fill('Ready for review');
  await waitSaved(page);

  // Image uploaded to Files, embedded in the document with caption/alt text.
  await insertBlock('Add image');
  dialog = page.getByRole('dialog');
  await dialog.waitFor();
  await dialog.locator('.files-dialog-actions').getByRole('button', { name: 'Close', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  const imageBlock = page.locator('.doc-image-block').last();
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), imageBlock.getByRole('button', { name: 'Upload image', exact: true }).click()]);
  await chooser.setFiles({ name: 'diagram.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2n0sAAAAASUVORK5CYII=', 'base64') });
  await imageBlock.locator('img.doc-image').waitFor();
  await imageBlock.getByLabel('Image caption').fill('Circuit diagram');
  await waitSaved(page);
  assert.equal(await imageBlock.locator('img.doc-image').getAttribute('alt'), 'Circuit diagram');

  // Document tabs and outline.
  const rail = page.locator('.doc-tabs-rail');
  await rail.getByRole('button', { name: 'Add tab', exact: true }).click();
  assert.equal(await page.locator('.doc-tab-row').count(), 2);
  await page.locator('.doc-tab-title').nth(1).fill('Lab notes');
  await page.locator('.doc-rich').first().fill('Second tab content');
  await insertBlock('Add heading');
  await page.locator('.doc-rich').filter({ hasText: /^$/ }).last().fill('Methods heading');
  await waitSaved(page);
  await rail.locator('.doc-outline button').filter({ hasText: 'Methods heading' }).waitFor();
  await page.locator('.doc-tab-select').nth(0).click();
  assert.match(await page.locator('.doc-paper').innerText(), /Electric fields describe force at a distance\./);
  await page.locator('.doc-tab-select').nth(1).click();
  assert.match(await page.locator('.doc-paper').innerText(), /Second tab content/);
  await page.locator('.doc-tab-row').nth(1).locator('.doc-tab-more').click();
  await page.getByRole('menuitem', { name: 'Duplicate tab', exact: true }).click();
  assert.equal(await page.locator('.doc-tab-row').count(), 3);
  await waitSaved(page);
  await page.locator('.doc-tab-row').nth(2).locator('.doc-tab-more').click();
  await page.getByRole('menuitem', { name: 'Delete tab', exact: true }).click();
  assert.equal(await page.locator('.doc-tab-row').count(), 2);
  await waitSaved(page);
  await page.locator('.doc-tab-select').nth(0).click();
  await waitSaved(page);

  // Page setup: pageless with wide margins, reload, then pages with landscape Letter.
  await documentCommand('Page setup');
  dialog = page.getByRole('dialog');
  await dialog.getByRole('heading', { name: 'Page setup', exact: true }).waitFor();
  await dialog.getByRole('tab', { name: 'Pageless', exact: true }).click();
  await dialog.getByLabel('Margins').selectOption('wide');
  await dialog.getByRole('button', { name: 'Apply', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  assert.equal(await page.locator('.doc-paper').getAttribute('data-pageless'), 'true');
  assert.equal(await page.locator('.doc-paper').getAttribute('data-margins'), 'wide');
  await waitSaved(page);
  await documentCommand('Page setup');
  dialog = page.getByRole('dialog');
  await dialog.getByRole('tab', { name: 'Pages', exact: true }).click();
  await dialog.getByRole('radio', { name: 'Landscape', exact: true }).check();
  await dialog.getByLabel('Paper size').selectOption('Letter');
  await dialog.getByLabel('Margins').selectOption('normal');
  await dialog.getByRole('button', { name: 'Apply', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  assert.equal(await page.locator('.doc-paper').getAttribute('data-pageless'), null);
  assert.equal(await page.locator('.doc-paper').getAttribute('data-orientation'), 'landscape');
  assert.equal(await page.locator('.doc-paper').getAttribute('data-paper-size'), 'Letter');
  await waitSaved(page);

  // Comments, threaded reply, filters and history.
  await page.locator('.apps-editor-head').getByRole('button', { name: 'Comments', exact: true }).click();
  const comments = page.locator('.apps-comments');
  await comments.locator('#apps-comment-body').fill('Check the units in the table.');
  await comments.getByRole('button', { name: 'Post', exact: true }).click();
  await comments.getByText('Check the units in the table.', { exact: true }).waitFor();
  await comments.getByRole('button', { name: 'Reply', exact: true }).first().click();
  const replyForm = comments.locator('.apps-comment-reply-form');
  await replyForm.locator('textarea').fill('Units should be newtons.');
  await replyForm.getByRole('button', { name: 'Reply', exact: true }).click();
  await comments.getByText('Units should be newtons.', { exact: true }).waitFor();
  await comments.locator('.apps-comment-filters').getByRole('button', { name: 'Resolved', exact: true }).click();
  await comments.getByText('No comments match this filter.', { exact: true }).waitFor();
  await comments.locator('.apps-comment-filters').getByRole('button', { name: 'Open', exact: true }).click();
  await comments.getByRole('button', { name: 'Resolve', exact: true }).click();
  await comments.locator('.apps-comment-filters').getByRole('button', { name: 'All', exact: true }).click();
  await comments.locator('.apps-resolved').waitFor();
  await capture(page, '02d-documents-comments.png');
  await comments.getByRole('button', { name: 'Close', exact: true }).click();
  await comments.waitFor({ state: 'hidden' });
  await page.locator('.apps-editor-head').getByRole('button', { name: 'Version history' }).click();
  const history = page.locator('.apps-history');
  await history.locator('.apps-history-list li').first().waitFor();
  assert.ok(await history.locator('.apps-history-list li').count() >= 2, 'native revisions were recorded');
  await history.getByRole('button', { name: 'Close', exact: true }).click();
  await history.waitFor({ state: 'hidden' });

  // Suggesting mode: attach a suggestion to a block, then accept it in editing mode.
  await page.locator('.doc-mode-button').click();
  await page.getByRole('menuitemradio', { name: 'Suggesting', exact: true }).click();
  await page.locator('.doc-mode-button').filter({ hasText: 'Suggesting' }).waitFor();
  await page.locator('.doc-mode-banner').waitFor();
  await comments.waitFor();
  await page.locator('.doc-block').filter({ has: page.locator('.doc-rich', { hasText: 'Electric fields describe force at a distance.' }) }).click();
  const suggestionText = 'Electric fields describe force at a distance in a vacuum.';
  await comments.locator('#apps-comment-body').fill(suggestionText);
  assert.equal(await comments.getByLabel('Comment type').inputValue(), 'suggestion');
  await comments.getByRole('button', { name: 'Post', exact: true }).click();
  const suggestionItem = comments.locator('li[data-kind="suggestion"]').filter({ hasText: suggestionText });
  await suggestionItem.waitFor();
  await suggestionItem.locator('.apps-comment-context').waitFor();
  await page.locator('.doc-mode-button').click();
  await page.getByRole('menuitemradio', { name: 'Editing', exact: true }).click();
  await page.locator('.doc-mode-button').filter({ hasText: 'Editing' }).waitFor();
  await suggestionItem.getByRole('button', { name: 'Accept', exact: true }).click();
  await page.locator('.doc-rich').filter({ hasText: suggestionText }).waitFor();
  await waitSaved(page);
  await capture(page, '02e-documents-suggestion.png');
  await comments.getByRole('button', { name: 'Close', exact: true }).click();
  await comments.waitFor({ state: 'hidden' });

  // Find and replace.
  await documentCommand('Find and replace');
  const findBar = page.locator('.doc-find');
  await findBar.getByLabel('Find in document').fill('Key idea');
  await findBar.getByLabel('Replace with').fill('Core idea');
  await findBar.getByRole('button', { name: 'Replace all', exact: true }).click();
  await page.locator('.doc-rich').filter({ hasText: /^Core idea$/ }).waitFor();
  await findBar.getByRole('button', { name: 'Clear search' }).click();
  assert.equal(await findBar.getByLabel('Find in document').evaluate(el => !el.value && el === document.activeElement), true);
  await waitSaved(page);
  await findBar.getByRole('button', { name: 'Close', exact: true }).click();

  // Present mode.
  await page.locator('.apps-editor-head').getByRole('button', { name: 'Present', exact: true }).click();
  const presentOverlay = page.locator('.doc-present');
  await presentOverlay.waitFor();
  assert.match(await presentOverlay.innerText(), /Electric fields describe force at a distance in a vacuum\./);
  await capture(page, '02f-documents-present.png');
  await presentOverlay.getByRole('button', { name: /Next/ }).click();
  await page.waitForFunction(() => document.querySelector('.doc-present-card')?.textContent?.includes('Core idea'));
  await page.keyboard.press('Escape');
  await presentOverlay.waitFor({ state: 'hidden' });

  // Export menu and Markdown download.
  await toolbar.getByRole('button', { name: 'More', exact: true }).click();
  const exportMenu = page.locator('.files-action-menu').filter({ hasText: 'Markdown' });
  for (const label of ['Plain text', 'Markdown', 'HTML', 'Print or save PDF']) await exportMenu.getByRole('menuitem', { name: label, exact: true }).waitFor();
  const [download] = await Promise.all([page.waitForEvent('download'), exportMenu.getByRole('menuitem', { name: 'Markdown', exact: true }).click()]);
  assert.match(download.suggestedFilename(), /Physics report\.md$/);

  // Reload verifies server persistence of tabs, blocks, page setup and accepted suggestion.
  await page.reload();
  await page.locator('.doc-paper').waitFor();
  const paperText = await page.locator('.doc-paper').innerText();
  assert.match(paperText, /Electric fields describe force at a distance in a vacuum\./);
  assert.match(paperText, /Core idea/);
  assert.equal(await page.locator('.doc-tab-row').count(), 2);
  assert.equal(await page.locator('.doc-tab-title').nth(1).inputValue(), 'Lab notes');
  assert.equal(await page.locator('.doc-paper').getAttribute('data-orientation'), 'landscape');
  assert.equal(await page.locator('.doc-paper').getAttribute('data-paper-size'), 'Letter');
  assert.equal(await page.locator('.doc-paper').getAttribute('data-pageless'), null);
  assert.equal(await page.locator('.doc-code-block textarea').inputValue(), 'const field = 42;');
  assert.equal(await page.locator('.doc-code-block select').inputValue(), 'python');
  assert.equal(await page.locator('.doc-bookmark-block input').first().inputValue(), 'Field reference');
  assert.equal(await page.locator('.doc-signature-block').count(), 2);
  await page.locator('.doc-chip input').first().waitFor();
  assert.equal(await page.locator('.doc-chip input').first().inputValue(), 'Ready for review');
  await page.locator('.doc-image-block img.doc-image').waitFor();
  assert.equal(await page.locator('.doc-image-block img.doc-image').getAttribute('alt'), 'Circuit diagram');
  await page.locator('.doc-tabs-rail .doc-outline').getByRole('button', { name: 'Core idea', exact: true }).waitFor();
  await capture(page, '02-documents-editor.png');

  await page.locator('.apps-editor-head').getByRole('button', { name: 'Share', exact: true }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Create link' }).click();
  const shareLink = dialog.getByLabel('Share link');
  await shareLink.waitFor();
  const nativeLink = await shareLink.inputValue();
  assert.match(nativeLink, /\/dashboard\/files\?link=/);
  await dialog.locator('.files-dialog-actions').getByRole('button', { name: 'Close', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  report.apps.documents = { persisted: true, renamed: true, starred: true, tabs: 2, outline: true, pageSetup: true, buildingBlocks: true, smartChips: true, reusableBlocks: true, codeBlock: true, bookmark: true, typedSignOff: true, imageAltText: true, comments: true, commentReplies: true, suggestions: true, findReplace: true, revisions: true, presentMode: true, exportMenu: true, linkCreated: true };

  // A second signed-in Visionary account redeems the native document link and opens the owning app read-only.
  await friendPage.goto(nativeLink);
  await friendPage.waitForURL(/\/dashboard\/documents\?item=/, { timeout: 20000 });
  await friendPage.locator('.doc-paper').waitFor();
  assert.match(await friendPage.locator('.doc-paper').innerText(), /Electric fields describe force at a distance in a vacuum\./);
  assert.match(await friendPage.locator('.doc-paper').innerText(), /Core idea/);
  await friendPage.locator('.doc-mode-button').filter({ hasText: 'Viewing' }).waitFor();
  assert.equal(await friendPage.getByRole('toolbar', { name: 'Document tools' }).getByRole('button', { name: 'Insert', exact: true }).isDisabled(), true);
  const viewerHeader = friendPage.locator('.apps-editor-head');
  assert.equal(await viewerHeader.getByRole('status').innerText(), 'Viewing');
  assert.equal(await viewerHeader.getByRole('button', { name: 'Share', exact: true }).count(), 0);
  await viewerHeader.getByRole('button', { name: 'Version history', exact: true }).click();
  await friendPage.locator('.apps-history-list li').first().waitFor();
  assert.equal(await friendPage.locator('.apps-history').getByRole('button', { name: 'Restore', exact: true }).count(), 0);
  await friendPage.locator('.apps-history').getByRole('button', { name: 'Close', exact: true }).click();
  await capture(friendPage, '02b-documents-shared-link-viewer.png');
  note('A Documents link created through native sharing opened for a second signed-in account in read-only Viewing mode with the latest saved document.');
  report.apps.documents.linkSharedWithFriend = true;

  // Notes: autosave, caret stability, reminder, attachments, linked notes, export, pin, reload and convert to document.
  await page.goto(realm.base + '/dashboard/notes');
  await page.locator('.notes-pane-head').getByRole('button', { name: 'New', exact: true }).click();
  await page.waitForURL(/[?&]item=/);
  itemUrls.notes = page.url();
  const originalNoteId = new URL(itemUrls.notes).searchParams.get('item');
  const noteTitle = page.getByLabel('Note title');
  await noteTitle.fill('Chromatography summary');
  await noteTitle.press('Tab');
  await page.locator('.note-body-editor').fill('Solvent moves up the paper and separates pigments.');
  await page.locator('.note-body-editor').press('Control+End');
  await page.keyboard.type(' Evidence retained.');
  await page.locator('.note-body-editor').filter({ hasText: /pigments\. Evidence retained\./ }).waitFor();
  await page.getByRole('button', { name: 'Add item', exact: true }).click();
  await page.getByLabel('Checklist item').fill('Label the baseline');
  await page.getByLabel('Mark item done').check();
  await checkEditorToolbar(page.locator('.note-format-bar'));
  const noteDetails = page.locator('.note-details summary');
  assert.equal(await page.locator('.note-title-input').count(), 1);
  assert.equal(await page.getByLabel('Notebook').isVisible(), false);
  await noteDetails.click();
  await page.getByLabel('Notebook').fill('Biology');
  await page.getByLabel('Reminder').fill('2026-12-22T09:30');
  await page.getByLabel('Tags').pressSequentially('biology, practical');
  await noteDetails.click();
  await page.locator('.note-format-bar').getByRole('button', { name: 'Attach file', exact: true }).click();
  dialog = page.getByRole('dialog');
  await dialog.locator('.apps-picker-list button').filter({ hasText: 'diagram.png' }).waitFor();
  await dialog.locator('.apps-picker-list button').filter({ hasText: 'diagram.png' }).click();
  await dialog.waitFor({ state: 'hidden' });
  await page.locator('.note-attachment').filter({ hasText: 'diagram.png' }).waitFor();
  await waitSaved(page);
  await page.locator('.apps-editor-head').getByRole('button', { name: /Pin/ }).click();
  await page.locator('.apps-editor-head').getByRole('button', { name: 'Pinned' }).waitFor();
  await waitSaved(page);

  // Export Markdown.
  await page.locator('.note-format-bar').getByRole('button', { name: 'Export note', exact: true }).click();
  const noteExportMenu = page.locator('.files-action-menu').filter({ hasText: 'Markdown' });
  await noteExportMenu.getByRole('menuitem', { name: 'Plain text', exact: true }).waitFor();
  const [noteDownload] = await Promise.all([page.waitForEvent('download'), noteExportMenu.getByRole('menuitem', { name: 'Markdown', exact: true }).click()]);
  assert.match(noteDownload.suggestedFilename(), /Chromatography summary\.md$/);

  // Create a second note, link it from the first, then reload the first note.
  await page.locator('.notes-pane-head').getByRole('button', { name: 'New', exact: true }).click();
  await page.waitForFunction(id => { const value = new URL(location.href).searchParams.get('item'); return Boolean(value) && value !== id; }, originalNoteId);
  await page.getByLabel('Note title').fill('Field observations');
  await page.getByLabel('Note title').press('Tab');
  await page.locator('.note-body-editor').fill('Observation log for chromatography.');
  await waitSaved(page);
  await page.locator('.notes-list-item').filter({ hasText: 'Chromatography summary' }).click();
  await page.waitForURL(url => url.searchParams.get('item') === originalNoteId);
  await page.locator('.note-linked-form select option').filter({ hasText: 'Field observations' }).waitFor({ state: 'attached' });
  await page.locator('.note-linked-form select').selectOption({ label: 'Field observations' });
  await page.locator('.note-linked-form').getByRole('button', { name: 'Add link', exact: true }).click();
  await page.locator('.note-linked-list li').filter({ hasText: 'Field observations' }).waitFor();
  await waitSaved(page);

  await page.reload();
  await page.getByLabel('Note title').waitFor();
  assert.equal(await page.getByLabel('Note title').inputValue(), 'Chromatography summary');
  assert.match(await page.locator('.note-body-editor').innerText(), /Solvent moves up the paper/);
  assert.match(await page.locator('.note-body-editor').innerText(), /Evidence retained\./);
  assert.equal(await page.getByLabel('Checklist item').inputValue(), 'Label the baseline');
  assert.equal(await page.locator('.apps-editor-head .note-title-input').inputValue(), 'Chromatography summary');
  await noteDetails.click();
  assert.equal(await page.getByLabel('Notebook').inputValue(), 'Biology');
  assert.equal(await page.getByLabel('Reminder').inputValue(), '2026-12-22T09:30');
  assert.equal(await page.getByLabel('Tags').inputValue(), 'biology, practical');
  await noteDetails.click();
  await page.locator('.note-attachment').filter({ hasText: 'diagram.png' }).waitFor();
  await page.locator('.note-linked-list li').filter({ hasText: 'Field observations' }).waitFor();
  assert.match(await page.locator('.note-stats').innerText(), /1 of 1 done/);
  assert.match(await page.locator('.note-stats').innerText(), /\d+ words/);
  await page.locator('.notes-list-item').filter({ hasText: 'Chromatography summary' }).waitFor();
  await page.locator('.notes-filters').getByRole('button', { name: 'Pinned', exact: true }).click();
  await page.locator('.notes-list-item').filter({ hasText: 'Chromatography summary' }).waitFor();
  await page.locator('.notes-filters').getByRole('button', { name: 'All notes', exact: true }).click();
  await capture(page, '03-notes-editor.png');

  // A linked note opens the second note and returns to the first.
  await page.locator('.note-linked-open').filter({ hasText: 'Field observations' }).click();
  await page.waitForFunction(() => document.querySelector('.note-title-input')?.value === 'Field observations');
  await page.locator('.notes-list-item').filter({ hasText: 'Chromatography summary' }).click();
  await page.waitForFunction(() => document.querySelector('.note-title-input')?.value === 'Chromatography summary');
  await page.locator('.apps-editor-head').getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Convert to document' }).click();
  await page.waitForURL(/\/dashboard\/documents\?/);
  await page.locator('.doc-paper').waitFor();
  assert.match(await page.locator('.doc-paper').innerText(), /Chromatography summary/);
  assert.match(await page.locator('.doc-paper').innerText(), /Solvent moves up the paper/);
  report.apps.notes = { persisted: true, checklist: true, pinned: true, reminder: true, attachments: true, linkedNotes: true, exportMarkdown: true, caretStable: true, converted: true };
  note('Notes persisted title, body, checklist, notebook/tags/reminder, attachment, linked notes and pin through reload, exported Markdown and converted into a real Document.');
  // Sheets: formulas, formats, clipboard, filters, charts, worksheets, persistence and CSV export.
  await newItem(page, '/dashboard/sheets', 'Budget 2026', 'Budget');
  itemUrls.sheets = page.url();
  const sheetToolbar = page.locator('.sheet-toolbar');
  const sheetGrid = page.locator('.sheet-grid');
  await checkEditorToolbar(sheetToolbar);
  const activeGridCell = () => sheetGrid.locator(':focus').getAttribute('aria-label');
  await sheetGrid.locator('td button[tabindex="0"]').focus();
  await page.keyboard.press('ArrowRight');
  assert.match(await activeGridCell(), /B1$/);
  await page.keyboard.press('ArrowDown');
  assert.match(await activeGridCell(), /B2$/);
  await page.keyboard.press('Enter');
  assert.equal(await sheetGrid.locator('input:focus').count(), 1);
  await page.keyboard.press('Escape');
  assert.match(await activeGridCell(), /B2$/);
  await page.keyboard.press('Tab');
  assert.equal(await sheetGrid.locator(':focus').count(), 0);
  await sheetGrid.waitFor();
  await page.waitForFunction(() => /2000/.test(document.querySelector('.sheet-grid')?.textContent || '') && /1000/.test(document.querySelector('.sheet-grid')?.textContent || '') && /60%/.test(document.querySelector('.sheet-grid')?.textContent || ''), null, { timeout: 15000 });
  await page.locator('.sheet-grid td button').filter({ hasText: /^1200$/ }).first().click();
  await page.getByLabel('Formula or value for B2').fill('1500');
  await page.waitForFunction(() => /2300/.test(document.querySelector('.sheet-grid')?.textContent || '') && /1150/.test(document.querySelector('.sheet-grid')?.textContent || '') && /65%/.test(document.querySelector('.sheet-grid')?.textContent || ''), null, { timeout: 15000 });

  // Number format and fill color persist in the workbook.
  await page.locator('.sheet-grid td button').filter({ hasText: /^2300$/ }).click();
  await openTools(sheetToolbar, 'Formatting');
  await toolsPanel.getByLabel('Number format').selectOption('currency');
  await closeTools();
  await page.locator('.sheet-grid td button').filter({ hasText: /^\$2,300\.00$/ }).waitFor();
  await page.locator('.sheet-grid td button').filter({ hasText: /^Total$/ }).first().click();
  await openTools(sheetToolbar, 'Formatting');
  await toolsPanel.getByLabel('Fill color').selectOption({ label: 'Orange' });
  await closeTools();
  await page.locator('.sheet-grid td[data-fill="#ffedd5"]').waitFor();
  await waitSaved(page);

  // Multi-cell range selection, copy, paste, undo and redo.
  await page.locator('.sheet-grid td button').filter({ hasText: /^1500$/ }).first().click();
  await page.locator('.sheet-grid td button').filter({ hasText: /^800$/ }).click({ modifiers: ['Shift'] });
  await page.locator('.sheet-cell-name').filter({ hasText: 'B2:B3' }).waitFor();
  await toolAction(sheetToolbar, 'More', 'Copy cells');
  assert.equal((await page.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, '\n'), '1500\n800');
  const targetD2 = page.locator('.sheet-grid tbody tr').nth(1).locator('td').nth(3).locator('button');
  await targetD2.click();
  await toolAction(sheetToolbar, 'More', 'Paste cells');
  await page.waitForFunction(() => {
    const row2 = document.querySelectorAll('.sheet-grid tbody tr')[1];
    const row3 = document.querySelectorAll('.sheet-grid tbody tr')[2];
    return row2?.querySelectorAll('td')[3]?.textContent?.trim() === '1500' && row3?.querySelectorAll('td')[3]?.textContent?.trim() === '800';
  });
  await waitSaved(page);
  await sheetToolbar.getByRole('button', { name: 'Undo', exact: true }).click();
  await page.waitForFunction(() => {
    const row2 = document.querySelectorAll('.sheet-grid tbody tr')[1];
    return row2?.querySelectorAll('td')[3]?.textContent?.trim() === '';
  });
  await sheetToolbar.getByRole('button', { name: 'Redo', exact: true }).click();
  await page.waitForFunction(() => {
    const row2 = document.querySelectorAll('.sheet-grid tbody tr')[1];
    return row2?.querySelectorAll('td')[3]?.textContent?.trim() === '1500';
  });
  await sheetToolbar.getByRole('button', { name: 'Undo', exact: true }).click();
  await page.waitForFunction(() => {
    const row2 = document.querySelectorAll('.sheet-grid tbody tr')[1];
    return row2?.querySelectorAll('td')[3]?.textContent?.trim() === '';
  });
  await waitSaved(page);

  // Filter rows by the selected cell, then clear the filter.
  await page.locator('.sheet-grid td button').filter({ hasText: /^Books$/ }).click();
  await sheetToolbar.getByRole('button', { name: 'Data, Sort and filter', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Filter rows by this cell', exact: true }).click();
  await page.locator('.sheet-filter-bar').filter({ hasText: 'Filter: A = Books' }).waitFor();
  assert.equal(await page.locator('.sheet-grid td button').filter({ hasText: /^Transport$/ }).count(), 0, 'filtered rows are hidden');
  await page.locator('.sheet-filter-bar').getByRole('button', { name: 'Clear filter', exact: true }).click();
  await page.locator('.sheet-filter-bar').waitFor({ state: 'hidden' });
  await page.locator('.sheet-grid td button').filter({ hasText: /^Transport$/ }).waitFor();
  await waitSaved(page);

  // Formula hints, plain-language error help and the Functions dialog.
  const cellC10 = page.locator('.sheet-grid tbody tr').nth(9).locator('td').nth(2).locator('button');
  await cellC10.click();
  await page.getByLabel('Formula or value for C10').fill('=1/0');
  await page.locator('.sheet-error-help').filter({ hasText: 'A number is being divided by zero. Check the divisor.' }).waitFor();
  await page.getByLabel('Formula or value for C10').fill('');
  await page.locator('.sheet-error-help').waitFor({ state: 'hidden' });
  const cellC11 = page.locator('.sheet-grid tbody tr').nth(10).locator('td').nth(2).locator('button');
  await cellC11.click();
  await page.getByLabel('Formula or value for C11').fill('=COU');
  await page.locator('.sheet-formula-hints').getByRole('option', { name: 'COUNTIF', exact: true }).click();
  assert.equal(await page.getByLabel('Formula or value for C11').inputValue(), '=COUNTIF(');
  await page.getByLabel('Formula or value for C11').fill('');
  await sheetToolbar.getByRole('button', { name: 'Functions', exact: true }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('heading', { name: 'Functions', exact: true }).waitFor();
  await dialog.getByText('Math and statistics', { exact: true }).waitFor();
  await dialog.getByText('VLOOKUP', { exact: true }).waitFor();
  await dialog.locator('.files-dialog-actions').getByRole('button', { name: 'Close', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });

  // Worksheets: add, rename, cross-sheet formula, duplicate, delete, color and reorder.
  await page.locator('.sheet-tabs').getByRole('button', { name: 'Add worksheet', exact: true }).click();
  assert.equal(await page.locator('.sheet-tabs [role="tab"]').count(), 2);
  await page.locator('#sheet-name').fill('Summary');
  await page.getByLabel('Formula or value for A1').fill('=SUM(Budget!B2:B3)');
  await page.waitForFunction(() => /2300/.test(document.querySelector('.sheet-grid')?.textContent || ''), null, { timeout: 15000 });
  await page.locator('.sheet-tabs').getByRole('button', { name: 'Duplicate worksheet', exact: true }).click();
  assert.equal(await page.locator('.sheet-tabs [role="tab"]').count(), 3);
  assert.equal(await page.locator('#sheet-name').inputValue(), 'Summary copy');
  await page.locator('.sheet-tabs').getByRole('button', { name: 'Delete worksheet', exact: true }).click();
  assert.equal(await page.locator('.sheet-tabs [role="tab"]').count(), 2);
  await page.locator('.sheet-tabs').getByRole('button', { name: 'Worksheet color', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Blue', exact: true }).click();
  await page.locator('.sheet-tab-dot').first().waitFor();
  await page.locator('.sheet-tabs').getByRole('button', { name: 'Move worksheet left', exact: true }).click();
  await page.locator('.sheet-tabs [role="tab"]').filter({ hasText: 'Budget' }).click();
  await page.waitForFunction(() => /\$2,300\.00/.test(document.querySelector('.sheet-grid')?.textContent || ''), null, { timeout: 15000 });
  await waitSaved(page);

  // Charts: bar from template plus a new pie chart.
  await sheetToolbar.getByRole('button', { name: 'Charts', exact: true }).click();
  await page.locator('.sheet-chart-svg[aria-label="Chart: Spending"]').waitFor();
  await page.locator('.sheet-chart-form').getByLabel('Chart title').fill('Share');
  await page.locator('.sheet-chart-form').getByLabel('Data range').fill('A2:B3');
  await page.locator('.sheet-chart-form').getByLabel('Chart type').selectOption('pie');
  await page.locator('.sheet-chart-form').getByRole('button', { name: 'Add chart', exact: true }).click();
  await page.locator('.sheet-chart-svg[aria-label="Chart: Share"]').waitFor();
  assert.ok(await page.locator('.sheet-chart-card').filter({ hasText: 'Share' }).locator('svg path').count() > 0, 'pie chart renders slices');
  await waitSaved(page);
  await page.locator('.sheet-charts-panel').getByRole('button', { name: 'Close', exact: true }).click();
  await page.locator('.sheet-charts-panel').waitFor({ state: 'hidden' });

  // Reload verifies persisted values, formats, worksheets, tab color and charts.
  await page.reload();
  await page.locator('.sheet-grid').waitFor();
  await page.waitForFunction(() => /\$2,300\.00/.test(document.querySelector('.sheet-grid')?.textContent || '') && /1150/.test(document.querySelector('.sheet-grid')?.textContent || '') && /65%/.test(document.querySelector('.sheet-grid')?.textContent || ''), null, { timeout: 15000 });
  assert.equal(await page.locator('.sheet-tabs [role="tab"]').count(), 2);
  assert.equal(await page.locator('#sheet-name').inputValue(), 'Budget');
  await page.locator('.sheet-grid td[data-fill="#ffedd5"]').waitFor();
  await page.locator('.sheet-tab-dot').first().waitFor();
  await sheetToolbar.getByRole('button', { name: 'Charts', exact: true }).click();
  await page.locator('.sheet-chart-svg[aria-label="Chart: Spending"]').waitFor();
  await page.locator('.sheet-chart-svg[aria-label="Chart: Share"]').waitFor();
  await capture(page, '04-sheets-formulas-chart.png');
  await page.locator('.sheet-tabs [role="tab"]').filter({ hasText: 'Summary' }).click();
  await page.waitForFunction(() => /2300/.test(document.querySelector('.sheet-grid')?.textContent || ''), null, { timeout: 15000 });
  await page.locator('.sheet-tabs [role="tab"]').filter({ hasText: 'Budget' }).click();
  await waitSaved(page);
  const [csvDownload] = await Promise.all([
    page.waitForEvent('download'),
    toolAction(sheetToolbar, 'More', 'CSV'),
  ]);
  assert.match(csvDownload.suggestedFilename(), /Budget 2026\.csv/i);
  report.apps.sheets = { persisted: true, formulas: true, extendedFunctions: true, currencyFormat: true, fillColor: true, clipboard: true, undoRedo: true, filter: true, formulaHelp: true, worksheets: true, crossSheetFormula: true, chart: true, pieChart: true, csvExport: true };
  note('Sheets recalculated extended formulas, formats, clipboard/undo, filters, worksheets, charts and CSV export, and retained them through reload.');
  // Slides: template, hidden slide, richer elements, backgrounds, presenter notes and reload persistence.
  await newItem(page, '/dashboard/slides', 'Photosynthesis lesson', 'Lesson deck');
  itemUrls.slides = page.url();
  await page.locator('.slide-stage').waitFor();
  const slideToolbar = page.locator('.slide-toolbar');
  await checkEditorToolbar(slideToolbar);
  const initialSlides = await page.locator('.slide-thumb').count();
  assert.ok(initialSlides >= 3, 'lesson deck template has slides');
  await page.getByRole('button', { name: 'Add slide', exact: true }).click();
  await page.locator('.slide-thumb').nth(initialSlides).waitFor();
  await page.locator('#slide-speaker-notes').fill('Ask students to label the chloroplast.');
  await waitSaved(page);

  // Chart element with pie type and duplicate.
  await toolAction(slideToolbar, 'Insert', 'Chart');
  await page.locator('.slide-inspector').getByLabel('Chart type').selectOption('pie');
  await page.locator('.slide-el[data-type="chart"] svg path').first().waitFor();

  // Text styling, shape options and element duplication.
  await toolAction(slideToolbar, 'Insert', 'Text');
  await page.locator('.slide-inspector').locator('textarea').fill('Photosynthesis');
  await page.locator('.slide-inspector').getByLabel('Italic', { exact: true }).check();
  await page.locator('.slide-inspector').getByLabel('Underline', { exact: true }).check();
  await toolAction(slideToolbar, 'Insert', 'Shape');
  await page.locator('.slide-inspector').getByRole('combobox', { name: 'Shape', exact: true }).selectOption('star');
  assert.match(await page.locator('.slide-el[data-type="shape"]').evaluate(el => getComputedStyle(el.firstElementChild).clipPath), /polygon/);
  const elementsBeforeDuplicate = await page.locator('.slide-el').count();
  await page.locator('.slide-inspector').getByRole('button', { name: 'Duplicate', exact: true }).click();
  await page.waitForFunction(count => document.querySelectorAll('.slide-el').length === count + 1, elementsBeforeDuplicate);

  // Image upload and alt text.
  await toolAction(slideToolbar, 'Insert', 'Image');
  const [slideChooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('.slide-inspector').getByRole('button', { name: 'Upload image', exact: true }).click()]);
  await slideChooser.setFiles({ name: 'chloroplast.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2n0sAAAAASUVORK5CYII=', 'base64') });
  await page.locator('.slide-el[data-type="image"] img').waitFor();
  await page.locator('.slide-inspector').getByLabel('Alt text').fill('Chloroplast diagram');
  await page.waitForFunction(() => document.querySelector('.slide-el[data-type="image"] img')?.getAttribute('alt') === 'Chloroplast diagram');
  await waitSaved(page);

  // Hide the active slide so it is skipped by the presentation.
  await toolAction(slideToolbar, 'More', 'Hide slide');
  await page.locator('.slide-thumbs li[data-hidden]').waitFor();
  assert.equal(await page.locator('.slide-thumbs li[data-hidden]').count(), 1);

  // Theme, background preset, apply-to-all and undo/redo.
  await page.locator('.slide-thumb').first().click();
  await openTools(slideToolbar, 'More');
  await toolsPanel.getByLabel('Theme').selectOption('editorial');
  await closeTools();
  await page.waitForFunction(() => (getComputedStyle(document.querySelector('.slide-stage')).fontFamily || '').includes('Georgia'));
  await page.locator('.slide-stage').click({ position: { x: 4, y: 4 } });
  await page.locator('.slide-inspector').getByRole('button', { name: 'Blue', exact: true }).click();
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.slide-stage')).backgroundColor === 'rgb(232, 243, 255)');
  await page.locator('.slide-inspector').getByRole('button', { name: 'Apply background to all slides', exact: true }).click();
  await page.waitForFunction(() => [...document.querySelectorAll('.slide-thumb-canvas')].every(el => getComputedStyle(el).backgroundColor === 'rgb(232, 243, 255)'));
  await page.locator('.slide-toolbar').getByRole('button', { name: 'Undo', exact: true }).click();
  await page.waitForFunction(() => [...document.querySelectorAll('.slide-thumb-canvas')].some(el => getComputedStyle(el).backgroundColor !== 'rgb(232, 243, 255)'));
  await page.locator('.slide-toolbar').getByRole('button', { name: 'Undo', exact: true }).click();
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.slide-stage')).backgroundColor === 'rgb(247, 243, 236)');
  await page.locator('.slide-toolbar').getByRole('button', { name: 'Redo', exact: true }).click();
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.slide-stage')).backgroundColor === 'rgb(232, 243, 255)');
  await page.locator('.slide-toolbar').getByRole('button', { name: 'Undo', exact: true }).click();
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.slide-stage')).backgroundColor === 'rgb(247, 243, 236)');
  await waitSaved(page);

  // Present mode skips hidden slides and can show speaker notes.
  await page.locator('.slide-thumb').first().click();
  await page.getByRole('button', { name: 'Present', exact: true }).click();
  const present = page.locator('.slide-present');
  await present.waitFor();
  await present.getByRole('button', { name: 'Next slide' }).click();
  await page.waitForFunction(() => document.querySelector('.slide-present-controls span')?.textContent?.trim() === '2 / 3');
  await present.getByRole('button', { name: 'Speaker notes', exact: true }).click();
  await present.locator('.slide-present-notes').filter({ hasText: 'No speaker notes for this slide.' }).waitFor();
  await capture(page, '05b-slides-presenter.png');
  await present.getByRole('button', { name: 'Exit presentation' }).click();
  await present.waitFor({ state: 'hidden' });
  await waitSaved(page);

  // Reload verifies persisted hidden slide, notes, chart, image alt text, theme and elements.
  await page.reload();
  await page.locator('.slide-thumb').nth(initialSlides).waitFor();
  assert.equal(await page.locator('.slide-thumbs li[data-hidden]').count(), 1);
  await page.locator('.slide-thumb').nth(1).click();
  assert.equal(await page.locator('#slide-speaker-notes').inputValue(), 'Ask students to label the chloroplast.');
  await page.locator('.slide-el[data-type="image"] img[alt="Chloroplast diagram"]').waitFor();
  await page.locator('.slide-el[data-type="chart"] svg path').first().waitFor();
  assert.ok(await page.locator('.slide-el').count() >= 5, 'added chart, image, text and shape elements persisted');
  await openTools(slideToolbar, 'More');
  assert.equal(await toolsPanel.getByLabel('Theme').inputValue(), 'editorial');
  await closeTools();
  await capture(page, '05-slides-editor.png');
  report.apps.slides = { template: true, addedSlide: true, hiddenSlide: true, slideBackgrounds: true, applyBackgroundAll: true, undoRedo: true, theme: true, chartTypes: true, textStyle: true, shape: true, duplicateElement: true, imageAltText: true, presenting: true, presenterNotes: true, persisted: true };
  note('Slides created a lesson deck, added a hidden slide with notes, chart types, styled text, shapes, uploaded image alt text, theme/background and undo/redo, presented skipping hidden slides with notes, and restored everything after reload.');
  // Forms: theme, welcome/confirmation, rating and picture choice, duplicate, publish, scored fill, summary bars and CSV.
  await newItem(page, '/dashboard/forms', 'Physics quiz', 'Quiz');
  itemUrls.forms = page.url();
  await page.locator('.forms-build').waitFor();
  assert.equal(await page.locator('.forms-question').count(), 3);
  await page.locator('.forms-question').first().locator('.forms-question-description').fill('Choose the particle with a negative charge.');
  await page.getByRole('button', { name: 'Purple', exact: true }).click();
  assert.equal(await page.getByRole('button', { name: 'Purple', exact: true }).getAttribute('aria-pressed'), 'true');
  await page.getByRole('button', { name: 'Plain', exact: true }).click();
  assert.equal(await page.locator('.v-forms-page').getAttribute('data-form-style'), 'plain');
  await page.getByRole('button', { name: 'Cards', exact: true }).click();
  assert.equal(await page.locator('.v-forms-page').getAttribute('data-form-style'), 'card');
  const formsSettings = page.locator('.forms-settings');
  await formsSettings.getByLabel('Welcome title').fill('Welcome to the physics check');
  await formsSettings.getByLabel('Welcome description').fill('Three quick questions before we begin.');
  await formsSettings.getByLabel('Confirmation title').fill('Thanks for trying');
  await formsSettings.getByLabel('Confirmation message').fill('Your answers were recorded.');
  await page.locator('.forms-settings').getByLabel('Show score after submission').check();

  // Rating scale question, duplicate then delete the copy.
  await page.locator('.forms-add-question').getByRole('button', { name: 'Rating scale', exact: true }).click();
  assert.equal(await page.locator('.forms-question').count(), 4);
  let ratingCard = page.locator('.forms-question').nth(3);
  await ratingCard.locator('.forms-question-title').fill('How clear was the lesson?');
  await ratingCard.getByLabel('Low label').fill('Unclear');
  await ratingCard.getByLabel('High label').fill('Very clear');
  await ratingCard.getByLabel('Required').check();
  await ratingCard.getByRole('button', { name: 'Duplicate question', exact: true }).click();
  assert.equal(await page.locator('.forms-question').count(), 5);
  await page.locator('.forms-question').nth(4).getByRole('button', { name: 'Delete question', exact: true }).click();
  assert.equal(await page.locator('.forms-question').count(), 4);

  // Picture choice question with Files upload and picker verification.
  await page.locator('.forms-add-question').getByRole('button', { name: 'Picture choice', exact: true }).click();
  assert.equal(await page.locator('.forms-question').count(), 5);
  const pictureCard = page.locator('.forms-question').nth(4);
  await pictureCard.locator('.forms-question-title').fill('Which circuit is series?');
  await pictureCard.getByLabel('Option 1').fill('Series');
  await pictureCard.getByLabel('Option 2').fill('Parallel');
  const [pictureChooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    pictureCard.locator('.forms-picture-option').first().getByRole('button', { name: 'Upload picture', exact: true }).click(),
  ]);
  await pictureChooser.setFiles({ name: 'series-circuit.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2n0sAAAAASUVORK5CYII=', 'base64') });
  await pictureCard.locator('.forms-picture-option').first().locator('.forms-picture-thumb img').waitFor();
  await waitSaved(page);
  await pictureCard.locator('.forms-picture-option').first().getByRole('button', { name: 'Change picture', exact: true }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('heading', { name: 'Choose a picture from Files' }).waitFor();
  await dialog.locator('.apps-picker-list button').filter({ hasText: 'series-circuit.png' }).first().click();
  await dialog.waitFor({ state: 'hidden' });
  await waitSaved(page);

  await page.locator('.apps-editor-head').getByRole('button', { name: 'Publish form' }).click();
  await page.locator('.forms-status').filter({ hasText: 'Published' }).waitFor();
  await page.getByRole('tab', { name: 'Preview' }).click();
  await page.locator('.forms-welcome').waitFor();
  assert.match(await page.locator('.forms-welcome').innerText(), /Welcome to the physics check/);
  await page.locator('.forms-welcome').getByRole('button', { name: 'Start', exact: true }).click();
  await page.locator('.forms-fill-question').first().waitFor();
  assert.match(await page.locator('.forms-fill-question').first().innerText(), /Choose the particle with a negative charge\./);
  await page.locator('.forms-fill-question').first().getByRole('radio', { name: 'Electron' }).check();
  await page.locator('.forms-fill-question').nth(1).locator('input[type="number"]').fill('42');
  await page.locator('.forms-fill-question').nth(2).locator('textarea').fill('Electrons carry negative charge.');
  const ratingQuestion = page.locator('.forms-fill-question[data-type="rating"]');
  assert.match(await ratingQuestion.innerText(), /Unclear/);
  assert.match(await ratingQuestion.innerText(), /Very clear/);
  await ratingQuestion.locator('input[type="radio"][value="4"]').check();
  const pictureQuestion = page.locator('.forms-fill-question[data-type="picture_choice"]');
  await pictureQuestion.locator('.forms-picture-card-media img').first().waitFor();
  await pictureQuestion.locator('input[type="radio"][value="Series"]').check();
  await page.getByRole('button', { name: 'Submit response' }).click();
  await page.getByRole('heading', { name: 'Thanks for trying' }).waitFor();
  assert.match(await page.locator('.forms-thanks').innerText(), /Your answers were recorded\./);
  assert.match(await page.locator('.forms-thanks').innerText(), /Score: 2/);
  await page.getByRole('tab', { name: 'Responses' }).click();
  await page.locator('.forms-response-table tbody tr').first().waitFor();
  assert.match(await page.locator('.forms-response-table').innerText(), new RegExp(ownerEmail.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  const ratingSummary = page.locator('.forms-summary-card[data-type="rating"]');
  await ratingSummary.locator('.forms-summary-bars li').filter({ hasText: '4' }).waitFor();
  assert.match(await ratingSummary.innerText(), /Average: 4\.0/);
  const pictureSummary = page.locator('.forms-summary-card[data-type="picture_choice"]');
  assert.match(await pictureSummary.innerText(), /Series/);
  await capture(page, '06-forms-responses.png');
  const [formDownload] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export CSV' }).click(),
  ]);
  assert.match(formDownload.suggestedFilename(), /Physics quiz\.csv/i);

  // Reload and confirm theme, welcome/confirmation settings, question types and picture survived.
  await page.reload();
  await page.locator('.forms-build').waitFor();
  assert.equal(await page.locator('.forms-question').count(), 5);
  assert.equal(await page.locator('.forms-settings').getByLabel('Welcome title').inputValue(), 'Welcome to the physics check');
  assert.equal(await page.locator('.forms-settings').getByLabel('Confirmation title').inputValue(), 'Thanks for trying');
  assert.equal(await page.getByRole('button', { name: 'Purple', exact: true }).getAttribute('aria-pressed'), 'true');
  await page.locator('.forms-question').nth(4).locator('.forms-picture-thumb img').waitFor();
  report.apps.forms = { published: true, scored: 2, responses: true, csvExport: true, rating: true, pictureChoice: true, welcome: true, confirmation: true, theme: '#af52de', duplicate: true, persisted: true };
  note('Forms applied a purple theme, welcome and confirmation screens, added a duplicated/deleted rating scale and an uploaded picture-choice question, published, scored a 2/2 response with visible summary bars and exported CSV, and persisted everything after reload.');

  // Canvas: template, inline edit, note grid, vote, connector label/style, fit and reload.
  await newItem(page, '/dashboard/canvas', 'Ecosystem map', 'Mind map');
  itemUrls.canvas = page.url();
  await page.locator('.canvas-viewport').waitFor();
  await checkEditorToolbar(page.locator('.canvas-toolbar'));
  const initialConnections = await page.locator('.canvas-connections li').count();
  assert.ok(initialConnections >= 3);

  // Inline double-click editing on the Main idea sticky.
  await page.locator('.canvas-node').filter({ hasText: /^Main idea$/ }).dblclick();
  const nodeEditor = page.locator('.canvas-node-editor');
  await nodeEditor.waitFor();
  await nodeEditor.fill('Core idea');
  await nodeEditor.press('Control+Enter');
  await page.locator('.canvas-node').filter({ hasText: /^Core idea$/ }).waitFor();

  // Bulk sticky-note matrix dialog.
  const stickiesBefore = await page.locator('.canvas-node[data-type="sticky"]').count();
  await toolAction(page.locator('.canvas-toolbar'), 'Insert', 'Note grid');
  dialog = page.getByRole('dialog');
  await dialog.locator('#canvas-grid-rows').fill('2');
  await dialog.locator('#canvas-grid-cols').fill('3');
  await dialog.locator('#canvas-grid-text').fill('Idea');
  await dialog.getByRole('button', { name: 'Add notes', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  await page.waitForFunction(count => document.querySelectorAll('.canvas-node[data-type="sticky"]').length >= count + 6, stickiesBefore);
  assert.ok(await page.locator('.canvas-node[data-type="sticky"]').filter({ hasText: /^Idea$/ }).count() >= 6);

  // Fit view and zoom readout changes.
  await page.locator('.canvas-toolbar').getByRole('button', { name: 'Fit', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('.canvas-zoom-readout')?.textContent !== '100%');
  const fittedZoom = (await page.locator('.canvas-zoom-readout').innerText()).trim();
  assert.match(fittedZoom, /^\d+%$/);
  await waitSaved(page);

  // Select Core idea, vote on it, then connect Core idea to Question and label/dash the connector.
  const coreNode = page.locator('.canvas-node').filter({ hasText: 'Core idea' });
  await coreNode.click();
  const inspector = page.locator('.canvas-inspector');
  const voteBtn = inspector.locator('.canvas-vote-btn');
  await voteBtn.waitFor();
  assert.equal(await voteBtn.getAttribute('aria-pressed'), 'false');
  await voteBtn.click();
  await page.waitForFunction(() => document.querySelector('.canvas-vote-btn')?.getAttribute('aria-pressed') === 'true');
  await coreNode.locator('.canvas-node-votes').waitFor();
  assert.match(await coreNode.locator('.canvas-node-votes').innerText(), /1/);

  await page.locator('.canvas-toolbar').getByRole('button', { name: 'Connect', exact: true }).click();
  await coreNode.click();
  await page.locator('.canvas-node').filter({ hasText: /^Question$/ }).click();
  await page.waitForFunction(count => document.querySelectorAll('.canvas-connections li').length > count, initialConnections);
  const connectorRow = page.locator('.canvas-connections li').filter({ hasText: /Core idea/ }).filter({ hasText: /Question/ });
  await connectorRow.locator('input').fill('Evidence');
  await connectorRow.getByRole('button', { name: 'Solid', exact: true }).click();
  await connectorRow.getByRole('button', { name: 'Dashed', exact: true }).waitFor();
  assert.equal(await connectorRow.getByRole('button', { name: 'Dashed', exact: true }).getAttribute('aria-pressed'), 'true');
  await page.locator('.canvas-edge-label').filter({ hasText: 'Evidence' }).waitFor();
  assert.ok(await page.locator('.canvas-edges line[data-style="dashed"]').count() >= 1);
  await waitSaved(page);

  await page.reload();
  const reloadedCore = page.locator('.canvas-node').filter({ hasText: 'Core idea' });
  await reloadedCore.waitFor();
  assert.ok(await page.locator('.canvas-node[data-type="sticky"]').filter({ hasText: /^Idea$/ }).count() >= 6);
  const reloadedVoted = reloadedCore.locator('.canvas-node-votes');
  await reloadedVoted.waitFor();
  assert.match(await reloadedVoted.innerText(), /1/);
  const reloadedConnector = page.locator('.canvas-connections li').filter({ hasText: /Core idea/ }).filter({ hasText: /Question/ });
  assert.equal(await reloadedConnector.locator('input').inputValue(), 'Evidence');
  assert.equal(await page.locator('.canvas-edge-label').filter({ hasText: 'Evidence' }).count(), 1);
  assert.ok(await page.locator('.canvas-edges line[data-style="dashed"]').count() >= 1);
  assert.equal((await page.locator('.canvas-zoom-readout').innerText()).trim(), fittedZoom);
  await capture(page, '07-canvas-board.png');
  report.apps.canvas = { template: true, inlineEdit: true, noteGrid: true, vote: true, connector: true, connectorLabel: true, connectorStyle: true, fit: true, persisted: true };
  note('Canvas created a mind map, edited a sticky inline, added a 2x3 note grid, voted on a node, connected and labelled/dashed a connector, fit the view and retained everything after reload.');

  // Calendar: color, duplicate, drag-to-move, world clocks, recurrence, views, ICS, persistence and delete.
  await page.goto(realm.base + '/dashboard/calendar');
  await page.getByRole('heading', { name: 'Calendar', exact: true }).waitFor();
  const monthTable = page.locator('table.cal-month');
  const dayCursor = monthTable.locator('.cal-day-number[tabindex="0"]');
  await dayCursor.waitFor();
  assert.equal(await monthTable.getByRole('columnheader').count(), 7);
  assert.equal(await monthTable.getByRole('cell').count(), 42);
  assert.ok(await monthTable.locator('.cal-day-number').evaluateAll(days => days.every(day => day.offsetWidth >= 44 && day.offsetHeight >= 44)));
  const initialDay = await dayCursor.getAttribute('aria-label');
  const initialDate = await dayCursor.evaluate(button => button.closest('td').dataset.date);
  const forward = initialDate.endsWith('-01');
  await dayCursor.press(forward ? 'ArrowRight' : 'ArrowLeft');
  await monthTable.locator('.cal-day-number[tabindex="0"]:focus:not([aria-current])').waitFor();
  assert.notEqual(await dayCursor.getAttribute('aria-label'), initialDay);
  await dayCursor.press(forward ? 'ArrowLeft' : 'ArrowRight');
  await monthTable.locator('.cal-day-number[aria-current="date"]:focus').waitFor();
  assert.equal(await dayCursor.getAttribute('aria-label'), initialDay);
  await page.getByRole('button', { name: 'New event' }).first().click();
  dialog = page.getByRole('dialog');
  await dialog.getByLabel('Title').fill('Chapter 5 revision');
  await dialog.getByRole('button', { name: 'Purple', exact: true }).click();
  await dialog.getByLabel('Starts').fill('10:00');
  await dialog.getByLabel('Ends').fill('11:00');
  await dialog.getByLabel('Repeat').selectOption('weekly');
  await dialog.getByLabel('Repeat count').fill('2');
  await dialog.getByLabel('Reminder').selectOption('15');
  await dialog.getByLabel('Location').fill('Room 4');
  await dialog.getByLabel('Description').fill('Revise electric fields and field lines.');
  await dialog.getByRole('button', { name: 'Create event' }).click();
  await dialog.waitFor({ state: 'hidden' });
  await page.getByText('Event created', { exact: true }).waitFor();
  const chapterChip = page.locator('.cal-event-chip').filter({ hasText: 'Chapter 5 revision' }).first();
  await chapterChip.waitFor();
  assert.equal(await chapterChip.getAttribute('data-color'), '#8b5cf6');
  itemUrls.calendar = page.url();

  // Duplicate then delete the copy.
  await chapterChip.click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Duplicate', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  await page.getByText('Event duplicated', { exact: true }).waitFor();
  const duplicateChip = page.locator('.cal-event-chip').filter({ hasText: 'Chapter 5 revision copy' }).first();
  await duplicateChip.waitFor();
  await duplicateChip.click();
  dialog = page.getByRole('dialog');
  await dialog.getByLabel('Apply to').selectOption('series');
  await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  await page.getByText('Event deleted', { exact: true }).waitFor();

  // Create a non-recurring event today and drag it to the next day.
  await page.getByRole('button', { name: 'Today', exact: true }).click();
  await page.getByRole('button', { name: 'New event' }).first().click();
  dialog = page.getByRole('dialog');
  await dialog.getByLabel('Title').fill('Lab prep');
  await dialog.getByRole('button', { name: 'Blue', exact: true }).click();
  await dialog.getByLabel('Reminder').selectOption('30');
  await dialog.getByRole('button', { name: 'Create event', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  await page.getByText('Event created', { exact: true }).waitFor();
  const labChip = page.locator('.cal-day[data-today] .cal-event-chip').filter({ hasText: 'Lab prep' });
  await labChip.waitFor();
  const nextDayCell = page.locator('.cal-day[data-today]').locator('xpath=following::td[contains(@class,"cal-day")][1]');
  const nextDate = await nextDayCell.getAttribute('data-date');
  await labChip.dragTo(nextDayCell);
  await page.waitForFunction(date => [...document.querySelectorAll(`.cal-day[data-date="${date}"] .cal-event-chip`)].some(el => el.textContent.includes('Lab prep')), nextDate);
  await page.getByText(/Event moved to/).waitFor();

  // World clocks add and views.
  await page.locator('#cal-world-zone').selectOption('Europe/London');
  await page.locator('.cal-world-add').getByRole('button', { name: 'Add', exact: true }).click();
  const londonClock = page.locator('.cal-world-clock').filter({ hasText: 'Europe/London' });
  await londonClock.waitFor();
  await page.getByRole('button', { name: 'Week', exact: true }).click();
  await page.getByRole('button', { name: 'Agenda', exact: true }).click();
  await page.getByRole('button', { name: 'Month', exact: true }).click();
  await page.locator('.cal-event-chip').filter({ hasText: 'Chapter 5 revision' }).first().waitFor();
  await capture(page, '08-calendar-month.png');
  const [icsDownload] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export ICS' }).click(),
  ]);
  assert.equal(icsDownload.suggestedFilename(), 'visionary-calendar.ics');
  await page.reload();
  await page.getByRole('heading', { name: 'Calendar', exact: true }).waitFor();
  await page.locator('.cal-event-chip').filter({ hasText: 'Chapter 5 revision' }).first().waitFor();
  assert.equal(await page.locator('.cal-event-chip').filter({ hasText: 'Chapter 5 revision' }).first().getAttribute('data-color'), '#8b5cf6');
  await page.locator(`.cal-day[data-date="${nextDate}"] .cal-event-chip`).filter({ hasText: 'Lab prep' }).waitFor();
  await page.locator('.cal-world-clock').filter({ hasText: 'Europe/London' }).waitFor();
  await page.locator(`.cal-day[data-date="${nextDate}"] .cal-event-chip`).filter({ hasText: 'Lab prep' }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  await page.locator('.cal-event-chip').filter({ hasText: 'Chapter 5 revision' }).first().click();
  dialog = page.getByRole('dialog');
  await dialog.getByLabel('Apply to').selectOption('series');
  await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  await page.getByText('Event deleted', { exact: true }).waitFor();
  await londonClock.getByRole('button', { name: /Remove Europe\/London/ }).click();
  await page.locator('.cal-world-clock').filter({ hasText: 'Europe/London' }).waitFor({ state: 'hidden' });
  report.apps.calendar = { recurrence: true, color: true, duplicate: true, moved: true, worldClocks: true, ics: true, persisted: true, deleted: true };
  note('Calendar saved a colored weekly event with reminder, duplicated/deleted it, dragged another event to the next day, added a persistent world clock, switched views, exported ICS, reloaded and deleted events.');
  // Tasks: quick add, stars/labels, board drag priority, list, subtask, recurrence, completion and reload.
  await page.goto(realm.base + '/dashboard/tasks');
  await page.getByRole('heading', { name: 'Tasks', exact: true }).waitFor();
  await page.getByRole('button', { name: 'New list', exact: true }).click();
  dialog = page.getByRole('dialog');
  await dialog.locator('#tasks-list-name').fill('Physics plan');
  await dialog.getByRole('button', { name: 'Create', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  await page.locator('.tasks-list-nav').getByRole('button', { name: /Physics plan/ }).waitFor();
  itemUrls.tasks = page.url();

  // Quick add parses due date, priority and labels; star and board drag update and persist priority.
  await page.locator('#tasks-quick-input').fill('Mark lab safety tomorrow !high #safety #lab');
  await page.locator('.tasks-quick-add').getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByText('Task created', { exact: true }).waitFor();
  let quickRow = page.locator('.tasks-list > li').filter({ hasText: 'Mark lab safety' });
  await quickRow.waitFor();
  assert.match(await quickRow.innerText(), /#safety/);
  assert.match(await quickRow.innerText(), /#lab/);
  assert.match(await quickRow.innerText(), /High/);
  await quickRow.locator('.tasks-star').click();
  await quickRow.locator('.tasks-star[aria-pressed="true"]').waitFor();
  await page.getByRole('button', { name: 'Starred', exact: true }).click();
  await page.locator('.tasks-row-main').filter({ hasText: 'Mark lab safety' }).waitFor();
  await page.getByRole('button', { name: 'All', exact: true }).click();
  await page.getByRole('button', { name: 'Board', exact: true }).click();
  await page.locator('.tasks-board').waitFor();
  const highCard = page.locator('.tasks-board-col[data-priority="1"] .tasks-board-card').filter({ hasText: 'Mark lab safety' });
  await highCard.waitFor();
  await highCard.dragTo(page.locator('.tasks-board-col[data-priority="2"]'));
  await page.locator('.tasks-board-col[data-priority="2"] .tasks-board-card').filter({ hasText: 'Mark lab safety' }).waitFor();
  await page.getByText('Priority updated', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'List', exact: true }).click();
  await page.locator('.tasks-list').waitFor();
  quickRow = page.locator('.tasks-list > li').filter({ hasText: 'Mark lab safety' });
  assert.match(await quickRow.innerText(), /Medium/);
  assert.equal(await quickRow.locator('.tasks-star').getAttribute('aria-pressed'), 'true');

  await page.getByRole('button', { name: 'New task', exact: true }).first().click();
  dialog = page.getByRole('dialog');
  await dialog.locator('#task-title').fill('Revise chapter 5');
  await dialog.locator('#task-notes').fill('Review the formula sheet and solve numericals.');
  await dialog.locator('#task-labels').fill('physics, revision');
  await dialog.getByLabel('Priority').selectOption('1');
  await dialog.getByLabel('Repeat').selectOption('weekly');
  await dialog.getByRole('button', { name: 'Create task' }).click();
  await dialog.waitFor({ state: 'hidden' });
  await page.getByText('Task created', { exact: true }).waitFor();
  await page.locator('.tasks-row-main').filter({ hasText: 'Revise chapter 5' }).click();
  const taskDetails = page.locator('.tasks-inspector');
  await taskDetails.waitFor();
  assert.match(await taskDetails.locator('.tasks-detail-list').innerText(), /#physics/);
  await taskDetails.getByRole('button', { name: 'Add subtask' }).click();
  dialog = page.getByRole('dialog');
  await dialog.locator('#task-title').fill('Solve three numericals');
  await dialog.getByRole('button', { name: 'Create task' }).click();
  await dialog.waitFor({ state: 'hidden' });
  await taskDetails.locator('.tasks-detail-subtasks li').filter({ hasText: 'Solve three numericals' }).waitFor();
  await page.locator('.tasks-list > li').filter({ hasText: 'Revise chapter 5' }).locator('.tasks-check').first().click();
  await page.getByText('Task completed. Next repeat created.', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Completed', exact: true }).click();
  await page.locator('.tasks-row-main').filter({ hasText: 'Revise chapter 5' }).waitFor();
  await capture(page, '09-tasks-completed.png');
  await page.reload();
  await page.getByRole('heading', { name: 'Tasks', exact: true }).waitFor();
  await capture(page, '09b-tasks-reloaded.png');
  await page.getByRole('button', { name: 'All', exact: true }).click();
  await page.locator('.tasks-row-main').filter({ hasText: 'Mark lab safety' }).waitFor();
  await page.locator('.tasks-row-main').filter({ hasText: 'Revise chapter 5' }).first().waitFor();
  const reloadedQuickRow = page.locator('.tasks-list > li').filter({ hasText: 'Mark lab safety' });
  assert.match(await reloadedQuickRow.innerText(), /#safety/);
  assert.match(await reloadedQuickRow.innerText(), /Medium/);
  assert.equal(await reloadedQuickRow.locator('.tasks-star').getAttribute('aria-pressed'), 'true');
  assert.equal(await page.getByRole('button', { name: 'Search workspace', exact: true }).count(), 0, 'The top bar stays free of a visible search bar.');
  assert.ok(await page.getByRole('button', { name: /Open workspace apps$/ }).count() > 0, 'The launcher remains available in the top bar.');
  report.apps.tasks = { list: true, quickAdd: true, star: true, labels: true, board: true, priorityDrag: true, subtask: true, recurrence: true, persisted: true };
  note('Tasks created a second list, quick-added a labelled starred task, dragged it across board priorities, added a high-priority weekly task and subtask, created the next repeat and persisted after reload.');
  // Messages: private space, editable name/description, star, formatting, send, react, edit, search, native attachment, thread and persistence.
  await page.goto(realm.base + '/dashboard/messages');
  await page.getByRole('heading', { name: 'Messages', exact: true }).waitFor();
  await page.getByRole('button', { name: 'New conversation' }).click();
  dialog = page.getByRole('dialog');
  await dialog.locator('#messages-kind').selectOption('group');
  await dialog.locator('#messages-title').fill('Focus notes');
  await dialog.getByRole('button', { name: 'Create', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  await page.waitForURL(/[?&]c=/);
  itemUrls.messages = page.url();
  const threadActions = page.locator('.messages-thread-actions');
  await threadActions.waitFor();
  const conversationMenu = threadActions.getByRole('button', { name: 'Conversation actions' });
  const selectMessageAction = async (trigger, name) => {
    await trigger.click();
    await page.getByRole('menuitem', { name, exact: true }).click();
  };
  await page.locator('.messages-thread-head').getByText('1 member', { exact: true }).waitFor();

  // Edit group name and description.
  await selectMessageAction(conversationMenu, 'Edit conversation');
  dialog = page.getByRole('dialog');
  await dialog.locator('#messages-edit-title').fill('Revision focus');
  await dialog.locator('#messages-edit-description').fill('Key formulas and units for the electricity unit.');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  await page.getByText('Conversation updated', { exact: true }).waitFor();
  await page.locator('.messages-thread-head h2').filter({ hasText: 'Revision focus' }).waitFor();
  assert.match(await page.locator('.messages-thread-description').innerText(), /Key formulas and units/);

  // Star the conversation from the header and confirm the list star.
  await selectMessageAction(conversationMenu, 'Star conversation');
  await page.locator('.messages-thread-head [aria-label="Starred"]').waitFor();
  await page.locator('.messages-conversation-row').filter({ hasText: 'Revision focus' }).locator('.messages-conversation-star[aria-pressed="true"]').waitFor();

  // Compose with the Bold formatting control and send.
  const composer = page.locator('.messages-composer textarea');
  await composer.fill('Remember to revise electric fields.');
  await composer.evaluate(el => el.setSelectionRange(0, 8));
  await page.locator('.messages-format-bar').getByRole('button', { name: 'Bold', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('.messages-composer textarea')?.value.startsWith('**Remember**'));
  assert.equal(await composer.inputValue(), '**Remember** to revise electric fields.');
  await page.locator('.messages-composer').getByRole('button', { name: 'Send' }).click();
  await page.locator('.messages-body').filter({ hasText: 'Remember to revise electric fields.' }).waitFor();
  await page.locator('.messages-body strong').filter({ hasText: /^Remember$/ }).waitFor();

  // React and edit.
  const firstBubbleMenu = page.locator('.messages-bubble-row').first().getByRole('button', { name: 'Message actions' });
  await selectMessageAction(firstBubbleMenu, 'React');
  await page.locator('.messages-emoji-picker button').first().click();
  await page.locator('.messages-reactions button').first().waitFor();
  await selectMessageAction(firstBubbleMenu, 'Edit message');
  const editBox = page.locator('.messages-edit textarea');
  await editBox.fill('Remember to revise electric fields and units.');
  await page.locator('.messages-edit').getByRole('button', { name: 'Save' }).click();
  await page.locator('.messages-body').filter({ hasText: 'Remember to revise electric fields and units.' }).waitFor();

  // Search.
  await page.getByLabel('Search messages').fill('units');
  await page.getByLabel('Search messages').press('Enter');
  await page.locator('.messages-search-results li').first().waitFor();
  await capture(page, '10-messages-thread.png');
  await page.locator('.messages-search-results li button').first().click();
  await page.locator('.messages-body').filter({ hasText: 'Remember to revise electric fields and units.' }).waitFor();

  // Attach and open a native Document.
  await page.getByRole('button', { name: 'Attach a file', exact: true }).click();
  dialog = page.getByRole('dialog');
  await dialog.locator('.apps-picker-list button').filter({ hasText: 'Physics report' }).waitFor();
  await dialog.locator('.apps-picker-list button').filter({ hasText: 'Physics report' }).click();
  await dialog.waitFor({ state: 'hidden' });
  await page.locator('.messages-composer-reply').filter({ hasText: 'Physics report' }).waitFor();
  await page.locator('.messages-composer textarea').fill('Report attached.');
  await page.locator('.messages-composer').getByRole('button', { name: 'Send' }).click();
  const nativeAttachment = page.locator('.messages-attachment').filter({ hasText: 'Physics report' });
  await nativeAttachment.waitFor();
  await nativeAttachment.click();
  await page.waitForURL(/\/dashboard\/documents\?item=/);
  await page.locator('.doc-paper').waitFor();
  await page.goto(itemUrls.messages);
  await page.locator('.messages-thread-pane').waitFor();
  await page.locator('.messages-body').filter({ hasText: 'Report attached.' }).waitFor();

  // Thread dialog with inline code markup.
  const rootRow = page.locator('.messages-bubble-row').filter({ hasText: 'Remember to revise electric fields and units.' });
  await selectMessageAction(rootRow.getByRole('button', { name: 'Message actions' }), 'Reply in thread');
  const threadPanel = page.locator('.messages-thread-panel');
  await threadPanel.waitFor();
  await threadPanel.locator('.messages-thread-composer textarea').fill('Thread follow-up with `units`.');
  const threadDialog = page.getByRole('dialog', { name: 'Thread' });
  const closeThread = threadDialog.getByRole('button', { name: 'Close', exact: true });
  const replyStarted = Promise.withResolvers();
  const releaseReply = Promise.withResolvers();
  const holdReply = async route => {
    if (route.request().method() === 'POST') {
      replyStarted.resolve(true);
      await releaseReply.promise;
    }
    await route.continue();
  };
  const replyEndpoint = '**/messages/conversations/*/messages';
  await page.route(replyEndpoint, holdReply);
  try {
    await threadPanel.locator('.messages-thread-composer').getByRole('button', { name: 'Reply', exact: true }).click();
    assert.ok(await Promise.race([replyStarted.promise, delay(12000).then(() => false)]), 'Reply reached the network.');
    await page.locator('.messages-thread-dialog[aria-busy="true"]').waitFor();
    assert.ok(await closeThread.isDisabled(), 'Close indicates when a reply is still being sent.');
  } finally {
    releaseReply.resolve();
  }
  await threadPanel.locator('.messages-thread-reply').filter({ hasText: 'Thread follow-up with' }).waitFor();
  await threadPanel.locator('.messages-thread-reply code').filter({ hasText: /^units$/ }).waitFor();
  await page.locator('.messages-bubble-row').filter({ hasText: 'Thread follow-up with' }).locator('.messages-reply-preview').waitFor();
  // Let the intercepted POST complete before removing the handler.
  await page.unroute(replyEndpoint, holdReply);
  await capture(page, '10b-messages-thread-panel.png');
  await closeThread.click();
  await threadPanel.waitFor({ state: 'hidden' });

  // Reload and confirm name, description, star and thread reply persisted.
  await page.reload();
  await page.locator('.messages-thread-pane').waitFor();
  await page.locator('.messages-thread-head h2').filter({ hasText: 'Revision focus' }).waitFor();
  assert.match(await page.locator('.messages-thread-description').innerText(), /Key formulas and units/);
  await page.locator('.messages-thread-head [aria-label="Starred"]').waitFor();
  await conversationMenu.click();
  await page.getByRole('menuitem', { name: 'Unstar conversation', exact: true }).waitFor();
  await page.keyboard.press('Escape');
  await page.locator('.messages-conversation-row').filter({ hasText: 'Revision focus' }).locator('.messages-conversation-star[aria-pressed="true"]').waitFor();
  await page.locator('.messages-body').filter({ hasText: 'Thread follow-up with' }).waitFor();
  await page.locator('.messages-body code').filter({ hasText: /^units$/ }).waitFor();
  await selectMessageAction(conversationMenu, 'Leave conversation');
  await page.getByRole('dialog', { name: 'Leave this conversation?' }).getByRole('button', { name: 'Leave', exact: true }).click();
  await page.getByText('You left the conversation.', { exact: true }).waitFor();
  report.apps.messages = { privateSpace: true, editDetails: true, star: true, formatting: true, send: true, reaction: true, edit: true, search: true, nativeAttachment: true, thread: true, persisted: true, leave: true };
  note('Messages created a private space, renamed and described it, starred it, sent a bold message via the format toolbar, reacted, edited, searched, attached and opened a native Document, replied in a thread with code markup, confirmed edits/star/thread persisted after reload and left the conversation.');

  // Meetings: honest blocked media, device check, room chat, raised hand, start/leave/end and archived chat persistence.
  await page.goto(realm.base + '/dashboard/meetings');
  await page.getByRole('heading', { name: 'Meetings', exact: true }).waitFor();
  await page.getByRole('button', { name: 'New meeting' }).first().click();
  dialog = page.getByRole('dialog');
  const inviteAccess = dialog.locator('#meeting-invite-access');
  await inviteAccess.waitFor();
  assert.match(await inviteAccess.innerText(), /Audio and video are unavailable/);
  assert.match(await inviteAccess.innerText(), /Guests from other workspaces have read-only chat/);
  assert.equal(await dialog.locator('#meeting-invitees').getAttribute('aria-describedby'), 'meeting-invite-access');
  await dialog.locator('#meeting-title').fill('Physics clinic');
  await dialog.getByLabel('Use a waiting room').check();
  await dialog.getByRole('button', { name: 'Create meeting' }).click();
  await dialog.waitFor({ state: 'hidden' });
  await page.getByText('Meeting created', { exact: true }).waitFor();
  await page.locator('.meetings-room-head h2').filter({ hasText: 'Physics clinic' }).waitFor();
  assert.equal(await page.locator('.meetings-room-head > div > span').innerText(), 'Not started');
  itemUrls.meetings = page.url();
  await page.getByText('Audio and video are unavailable', { exact: true }).waitFor();
  const startRoom = page.getByRole('button', { name: 'Start meeting', exact: true });
  await startRoom.waitFor();
  assert.equal(await page.locator('.meeting-live').count(), 0);
  await page.locator('.meeting-devices summary').press('Enter');
  await page.getByRole('button', { name: 'Test camera and microphone' }).click();
  await page.locator('.meeting-gate-card [role="alert"], .meeting-gate-card [role="status"]').filter({ hasText: /camera|microphone|Camera|Microphone/ }).first().waitFor();
  await startRoom.press('Enter');
  await page.locator('.meetings-room-head').filter({ hasText: /Active/ }).waitFor();
  assert.equal(await page.locator('.meeting-devices').count(), 0);
  await page.getByText(/1 person in the room/).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Microphone (media provider unavailable)' }).isDisabled(), true);
  assert.equal(await page.getByRole('button', { name: 'Camera (media provider unavailable)' }).isDisabled(), true);

  // Room chat over the polling detail endpoint.
  const meetingChat = page.locator('.meeting-live-body .meeting-chat');
  await meetingChat.locator('.meeting-chat-composer textarea').fill('Can everyone see the worksheet?');
  await meetingChat.locator('.meeting-chat-composer').getByRole('button', { name: 'Send message', exact: true }).click();
  await meetingChat.locator('.meeting-chat-item').filter({ hasText: 'Can everyone see the worksheet?' }).waitFor();
  assert.equal(await meetingChat.locator('.meeting-chat-item').first().getAttribute('data-mine'), 'true');

  // Raise hand toggles and shows on the participant tile and head summary.
  const liveControls = page.locator('.meeting-live-head');
  await liveControls.getByRole('button', { name: 'Raise hand', exact: true }).click();
  await liveControls.getByRole('button', { name: 'Lower hand', exact: true }).waitFor();
  assert.equal(await liveControls.getByRole('button', { name: 'Lower hand', exact: true }).getAttribute('aria-pressed'), 'true');
  await page.locator('.meeting-tile[data-raised] .meeting-hand-badge').filter({ hasText: 'Hand raised' }).waitFor();
  assert.match(await page.locator('.meeting-live-head [role="status"]').innerText(), /1 raised hand/);
  await capture(page, '11-meetings-room.png');
  await liveControls.getByRole('button', { name: 'Lower hand', exact: true }).click();
  await liveControls.getByRole('button', { name: 'Raise hand', exact: true }).waitFor();
  await page.locator('.meeting-control.danger').click();
  await page.getByRole('button', { name: 'Join meeting', exact: true }).click();
  await page.getByText(/1 person in the room/).waitFor();
  await liveControls.getByRole('button', { name: 'Raise hand', exact: true }).click();
  await liveControls.getByRole('button', { name: 'Lower hand', exact: true }).waitFor();
  await liveControls.getByRole('button', { name: 'Lower hand', exact: true }).click();
  await liveControls.getByRole('button', { name: 'Raise hand', exact: true }).waitFor();
  await page.getByRole('button', { name: 'End for everyone' }).click();
  await page.getByText('Meeting ended', { exact: true }).waitFor();
  await page.getByRole('heading', { name: 'This meeting has ended' }).waitFor();
  assert.equal(await page.locator('.meeting-gate, .meeting-live, .meeting-media-block').count(), 0);
  const archivedChat = page.locator('.meeting-chat-archived');
  await archivedChat.locator('.meeting-chat-item').filter({ hasText: 'Can everyone see the worksheet?' }).waitFor();
  assert.equal(await archivedChat.locator('.meeting-chat-composer').count(), 0);
  await page.reload();
  await page.locator('.meeting-card').filter({ hasText: 'Physics clinic' }).click();
  await page.getByRole('heading', { name: 'This meeting has ended' }).waitFor();
  await page.locator('.meeting-chat-archived .meeting-chat-item').filter({ hasText: 'Can everyone see the worksheet?' }).waitFor();
  report.apps.meetings = { mediaBlocked: true, deviceCheck: 'honest', chat: true, handRaise: true, started: true, ended: true, archivedChat: true };
  note('Meetings ran a real device check with honest result, kept media controls disabled, sent and archived room chat, raised and lowered a hand, restarted and ended the meeting, and retained the read-only chat transcript after reload.');

  // Projects: milestones, roadmap, health updates, artifact picker, links, notes, reload.
  const projectDoc = page.url();
  await newItem(page, '/dashboard/projects', 'Solar water project', 'Learning project');
  itemUrls.projects = page.url();
  await page.locator('.projects-main').waitFor();
  await page.getByLabel('Project title').fill('Solar water heater inquiry');
  await page.getByLabel('Summary').fill('Investigate how solar energy heats water for a school.');
  await page.getByLabel('New milestone').fill('Build a prototype');
  await page.getByLabel('Milestone due date').fill('2026-12-30');
  await page.locator('.project-inline-form').first().getByRole('button', { name: 'Add', exact: true }).click();
  await page.waitForFunction(() => [...document.querySelectorAll('.project-milestones input')].some(input => input.value === 'Build a prototype'));
  await page.locator('.project-milestones li').first().locator('.tasks-check').click();
  await page.getByLabel('Link label').fill('Solar reference');
  await page.getByLabel('Link URL').fill('https://example.com/solar');
  await page.locator('.project-inline-form').last().getByRole('button', { name: 'Add', exact: true }).click();
  await page.locator('.project-links a').filter({ hasText: 'Solar reference' }).waitFor();
  await page.getByLabel('Working notes').fill('Compare insulation options and record temperatures.');

  // Health updates feed newest first.
  const updateForm = page.locator('.project-update-form');
  await updateForm.getByLabel('Health').selectOption('at-risk');
  await updateForm.getByLabel('Share an update').fill('Prototype materials arrived; insulation test is delayed.');
  await updateForm.getByRole('button', { name: 'Post update', exact: true }).click();
  await page.locator('.project-update-item').filter({ hasText: 'Prototype materials arrived' }).waitFor();
  await updateForm.getByLabel('Health').selectOption('on-track');
  await updateForm.getByLabel('Share an update').fill('Insulation test scheduled for Friday.');
  await updateForm.getByRole('button', { name: 'Post update', exact: true }).click();
  await page.waitForFunction(() => document.querySelectorAll('.project-update-item').length >= 2);
  assert.match(await page.locator('.project-update-item').first().innerText(), /Insulation test scheduled for Friday/);
  assert.equal(await page.locator('.project-update-item').first().getAttribute('data-health'), 'on-track');
  assert.match(await page.locator('.projects-progress .project-health-chip').innerText(), /On track/);

  await page.getByRole('button', { name: 'Attach from Files' }).click();
  dialog = page.getByRole('dialog');
  await dialog.locator('.apps-picker-list button').filter({ hasText: 'Physics report' }).click();
  await dialog.waitFor({ state: 'hidden' });
  await page.locator('.project-artifacts li').filter({ hasText: 'Physics report' }).waitFor();
  await waitSaved(page);

  await page.reload();
  await page.locator('.projects-main').waitFor();
  assert.equal(await page.getByLabel('Project title').inputValue(), 'Solar water heater inquiry');
  assert.ok(await page.locator('.project-milestones input').evaluateAll(inputs => inputs.some(input => input.value === 'Build a prototype')));
  await page.locator('.project-artifacts li').filter({ hasText: 'Physics report' }).waitFor();
  assert.match(await page.locator('.project-links').innerText(), /Solar reference/);
  assert.equal(await page.locator('.projects-progress').getByRole('progressbar').getAttribute('aria-valuenow'), '25');
  assert.equal(await page.locator('.project-update-item').count(), 2);
  assert.match(await page.locator('.project-update-item').first().innerText(), /Insulation test scheduled for Friday/);
  assert.match(await page.locator('.projects-progress .project-health-chip').innerText(), /On track/);

  // Roadmap projection orders dated milestones first.
  await page.locator('.projects-view-toggle').getByRole('button', { name: 'Roadmap', exact: true }).click();
  const roadmap = page.locator('.project-roadmap');
  await roadmap.waitFor();
  assert.ok(await roadmap.locator('li').count() >= 4);
  assert.match(await roadmap.locator('li').first().innerText(), /Build a prototype/);
  assert.match(await roadmap.locator('li').first().innerText(), /2026-12-30/);
  await page.evaluate(() => window.scrollTo(0, 0));
  await capture(page, '13-projects-editor.png');
  report.apps.projects = { milestones: true, roadmap: true, updates: true, health: true, artifact: true, link: true, persisted: true };
  note('Projects tracked milestones and progress, posted health-tagged updates with newest-first feed and header health chip, projected a dated milestone roadmap, attached a native Document, saved links and notes, and persisted everything after reload.');
  void projectDoc;

  // Files integration: native resource appears in Files and opens its owning app.
  await page.goto(realm.base + '/dashboard/files');
  await page.locator('.files-page, .v-files-page').first().waitFor();
  await page.locator('.files-row-name').filter({ hasText: 'Physics report' }).waitFor();
  await page.locator('.files-new-button').click();
  const newMenu = page.locator('.files-action-menu').filter({ hasText: 'New canvas' });
  await newMenu.waitFor();
  for (const label of ['New canvas', 'New project']) await newMenu.getByRole('menuitem', { name: label, exact: true }).waitFor();
  assert.equal(await newMenu.getByRole('menuitem', { name: /New research notebook|New site/ }).count(), 0, 'Removed Research and Sites are absent from the New menu.');
  await page.keyboard.press('Escape');
  const nativeRow = page.locator('.files-row').filter({ has: page.locator('.files-row-name', { hasText: /^Physics report$/ }) });
  await capture(page, '15-files-native-resource.png');
  await nativeRow.locator('.files-row-main').click();
  await page.waitForURL(/\/dashboard\/documents\?item=/);
  await page.locator('.doc-paper').waitFor();
  await page.goto(realm.base + '/dashboard/files');
  await page.locator('.files-row-name').filter({ hasText: 'Physics report' }).waitFor();
  await page.locator('.files-row').filter({ has: page.locator('.files-row-name', { hasText: /^Physics report$/ }) }).getByRole('button', { name: /More actions/ }).click();
  await page.locator('.files-action-menu').getByRole('menuitem', { name: 'Details', exact: true }).click();
  const fileInspector = page.locator('.files-inspector');
  await fileInspector.getByRole('button', { name: 'Open', exact: true }).waitFor();
  await fileInspector.getByRole('button', { name: 'Open', exact: true }).click();
  await page.waitForURL(/\/dashboard\/documents\?item=/);
  await page.locator('.doc-paper').waitFor();
  report.apps.filesIntegration = { listed: true, openedOwningApp: true, createMenuAllApps: true };
  note('Files listed native Workspace resources, exposed all create-capable Workspace apps in New, hid file-only actions and routed Open to Documents.');

  await page.goto(realm.base + '/dashboard/files');
  await page.locator('.files-row-name').filter({ hasText: 'Physics report' }).waitFor();
  await page.goto(realm.base + '/dashboard/home');
  await page.getByRole('heading', { name: 'Home', exact: true }).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Search workspace', exact: true }).count(), 0, 'The top bar contains no visible Workspace search bar.');
  assert.ok(await page.getByRole('button', { name: /Open workspace apps$/ }).count() > 0, 'The quiet launcher remains in the top bar.');
  report.apps.topbar = { searchBarAbsent: true, launcherPresent: true };
  note('The top bar contains no visible Workspace search bar; the quiet launcher and account controls remain.');

  // Every app keeps responsive geometry at the full contract width range.
  const routes = ['documents', 'notes', 'sheets', 'slides', 'calendar', 'tasks', 'forms', 'canvas', 'messages', 'meetings', 'projects'];
  const widths = [{ width: 320, height: 740 }, phone, { width: 768, height: 900 }, { width: 1024, height: 900 }, desktop, { width: 1920, height: 1080 }];
  for (const route of routes) {
    await page.setViewportSize(desktop);
    await gotoAppsPage(page, realm.base + '/dashboard/' + route);
    for (const viewport of widths) {
      await page.setViewportSize(viewport);
      await page.waitForTimeout(120);
      const check = await measureViewport(page);
      report.viewports.push({ route, width: viewport.width, height: viewport.height, ...check });
      assert.equal(check.overflow, false, `${route} has no horizontal overflow at ${viewport.width}px.`);
      assert.deepEqual(check.undersized, [], `${route} keeps 44px controls at ${viewport.width}px.`);
    }
  }
  note('All 11 new app routes passed 320–1920 width checks with no horizontal overflow and 44px primary controls.');

  // Open the actual created resources at compact, tablet, desktop and wide widths.
  const detailWidths = [{ width: 320, height: 740 }, phone, { width: 768, height: 900 }, desktop, { width: 1920, height: 1080 }];
  for (const route of Object.keys(itemUrls).filter(name => !['calendar', 'messages'].includes(name))) {
    await page.setViewportSize(desktop);
    await gotoAppsPage(page, itemUrls[route], 45000);
    await page.locator('.apps-editor-head, .apps-library-header').first().waitFor();
    await page.waitForTimeout(250);
    for (const viewport of detailWidths) {
      await page.setViewportSize(viewport);
      await page.waitForTimeout(180);
      const check = await measureViewport(page);
      report.detailViewports.push({ route, width: viewport.width, height: viewport.height, ...check });
      assert.equal(check.overflow, false, `${route} editor has no horizontal overflow at ${viewport.width}px.`);
      assert.deepEqual(check.undersized, [], `${route} editor keeps 44px controls at ${viewport.width}px.`);
    }
  }
  await page.setViewportSize(desktop);
  note('Created Documents, Notes, Sheets, Slides, Forms, Canvas, Tasks, Meetings and Projects resources passed 320–1920 editor width and target checks.');

  await page.setViewportSize(phone);
  await page.goto(realm.base + '/dashboard/sheets');
  await page.locator('.apps-library-header').waitFor();
  await page.waitForTimeout(300);
  await capture(page, '16-sheets-mobile.png');
  await page.setViewportSize(desktop);
  await page.emulateMedia({ colorScheme: 'dark' });
  await gotoAppsPage(page, realm.base + '/dashboard/documents');
  await page.locator('.apps-library-header').waitFor();
  await page.waitForTimeout(300);
  await capture(page, '17-documents-dark.png');
  await page.emulateMedia({ colorScheme: 'light', forcedColors: 'active' });
  await page.waitForTimeout(200);
  await capture(page, '18-documents-forced-colors.png');
  await page.emulateMedia({ colorScheme: 'light', forcedColors: 'none' });

  // Role smoke: teacher, parent, professional and organization can open the launcher and new apps.
  const roleCases = [
    { label: 'I am a Teacher', name: 'Teacher Apps', slug: 'teacher' },
    { label: 'I am a Parent', name: 'Parent Apps', slug: 'parent' },
    { label: 'I am a Professional', name: 'Professional Apps', slug: 'professional' },
    { label: 'We are an Organization', name: 'Organization Apps', slug: 'organization' },
  ];
  for (const [index, role] of roleCases.entries()) {
    const email = randomUUID() + '@example.test';
    await realm.admin.createUser({ email, password, emailVerified: true });
    const session = await signInRole(desktop, email, role.name, role.label);
    await session.page.getByRole('button', { name: 'Open workspace apps' }).click();
    assert.equal(await session.page.locator('.workspace-app-grid a').count(), 12);
    assert.equal(await session.page.locator('.workspace-app-launcher a').filter({ hasText: /Research|Sites/ }).count(), 0);
    await session.page.keyboard.press('Escape');
    for (const route of ['documents', 'calendar', 'projects']) {
      await session.page.goto(realm.base + '/dashboard/' + route);
      await session.page.locator('.v-apps-page').waitFor();
      const check = await measureViewport(session.page);
      assert.equal(check.overflow, false, `${role.name} ${route} has no overflow.`);
      assert.deepEqual(check.undersized, [], `${role.name} ${route} keeps 44px controls.`);
    }
    await capture(session.page, String(19 + index).padStart(2, '0') + '-role-' + role.slug + '.png');
    report.roles.push({ role: role.name, workspaceId: session.identity.workspaceId, launcherApps: 12, checked: ['documents', 'calendar', 'projects'] });
    await session.context.close();
  }
  note('Teacher, Parent, Professional and Organization accounts saw all 12 apps and opened new apps without layout or target regressions.');

  assert.deepEqual(loadingAudit.pageErrors, [], 'No uncaught page errors in any browser session.');
  assert.deepEqual(loadingAudit.apiFailures, [], 'No failed API requests while loading and using the 12 apps.');
  report.loadingAudit = {
    apiStatusCounts: loadingAudit.apiStatusCounts,
    apiErrors: loadingAudit.apiErrors,
    apiFailures: loadingAudit.apiFailures,
    pageErrors: loadingAudit.pageErrors,
    consoleErrors: loadingAudit.consoleErrors,
    appsLoadedWithPersistedData: Object.keys(report.apps).length,
    note: 'All 12 apps were exercised through the real API against PostgreSQL, Firebase emulators and the private test object store; API responses, request failures and browser errors were observed continuously. Expected 4xx responses are retained for transparency; 5xx and non-abort transport failures fail the audit.',
  };
  report.passed = true;
  await writeFile(join(evidence, 'report.json'), JSON.stringify(report, null, 2));
  console.log('WORKSPACE_APPS_QA_PASS', JSON.stringify({ evidence, checks: report.checks.length, screenshots: report.screenshots.length, roles: report.roles.length, viewports: report.viewports.length, detailViewports: report.detailViewports.length, apiStatusCounts: loadingAudit.apiStatusCounts, apiFailures: loadingAudit.apiFailures.length, pageErrors: loadingAudit.pageErrors.length }));
} catch (error) {
  report.failed = String(error?.stack || error);
  report.loadingAudit = loadingAudit;
  await writeFile(join(evidence, 'report.json'), JSON.stringify(report, null, 2)).catch(() => undefined);
  throw error;
} finally {
  await browser?.close();
  await realm?.close();
  if (workDir) await rm(workDir, { recursive: true, force: true }).catch(() => undefined);
}
