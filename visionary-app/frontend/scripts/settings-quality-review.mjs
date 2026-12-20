import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loginViaUi, liveIdentity } from './qa-session.mjs';

/* Reference basis: Apple HIG Settings, Layout, Typography and Accessibility.
 * L2 uses the real UI, registered backend and disposable realm. The one forced
 * devices-read failure is separately labeled L1 simulation in the receipt. */
const base = process.env.SETTINGS_REVIEW_URL || 'http://127.0.0.1:5176';
const productRoot = fileURLToPath(new URL('../../', import.meta.url));
const evidence = path.resolve(productRoot, process.env.SETTINGS_EVIDENCE_DIR || 'artifacts/settings-apple-20261204');
await fs.mkdir(evidence, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--no-proxy-server'] });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
const page = await context.newPage();
page.setDefaultTimeout(45000);
page.setDefaultNavigationTimeout(60000);
const receipt = { base, level: 'L2 with one explicitly labeled L1 failure simulation', checks: [], viewports: [], errors: [], failedRequests: [] };
page.on('pageerror', error => receipt.errors.push(String(error)));
page.on('requestfailed', request => {
  const reason = request.failure()?.errorText || '';
  if (!/abort|cancel|NS_BINDING_ABORTED/i.test(reason)) receipt.failedRequests.push({ path: new URL(request.url()).pathname, reason });
});
const record = (name, detail = true) => receipt.checks.push({ name, detail });

const renderedTextAudit = () => {
  const parse = color => {
    const match = color.match(/rgba?\(([^)]+)\)/);
    if (!match) return null;
    const parts = match[1].split(',').map(value => parseFloat(value));
    return { r: parts[0], g: parts[1], b: parts[2], a: parts.length > 3 ? parts[3] : 1 };
  };
  const over = (foreground, background) => ({
    r: foreground.r * foreground.a + background.r * (1 - foreground.a),
    g: foreground.g * foreground.a + background.g * (1 - foreground.a),
    b: foreground.b * foreground.a + background.b * (1 - foreground.a),
    a: foreground.a + background.a * (1 - foreground.a),
  });
  const luminance = color => {
    const channel = value => { value /= 255; return value <= 0.04045 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4); };
    return 0.2126 * channel(color.r) + 0.7152 * channel(color.g) + 0.0722 * channel(color.b);
  };
  const ratioOf = (first, second) => {
    const one = luminance(first), two = luminance(second);
    const high = Math.max(one, two), low = Math.min(one, two);
    return (high + 0.05) / (low + 0.05);
  };
  const backgroundFor = element => {
    const layers = [];
    let node = element;
    while (node && node !== document.documentElement) {
      const color = parse(getComputedStyle(node).backgroundColor);
      if (color && color.a > 0) layers.push(color);
      if (color && color.a >= 1) break;
      node = node.parentElement;
    }
    if (!layers.length || layers.at(-1).a < 1) {
      const body = parse(getComputedStyle(document.body).backgroundColor);
      if (body) layers.push(body);
    }
    let background = { r: 255, g: 255, b: 255, a: 1 };
    for (let index = layers.length - 1; index >= 0; index--) background = over(layers[index], background);
    return background;
  };
  const seen = new Map();
  const texts = [...document.querySelectorAll('#main p,#main li,#main label,#main span,#main a,#main button,#main h1,#main h2,#main h3,#main dt,#main dd')]
    .filter(element => element.offsetParent !== null && !element.closest('[aria-hidden="true"],.sr-only,button:disabled,[aria-disabled="true"]:not(a),[disabled]') && (element.textContent || '').trim().length > 1 && ![...element.childNodes].some(node => node.nodeType === 1));
  for (const element of texts) {
    const style = getComputedStyle(element);
    let foreground = parse(style.color);
    const background = backgroundFor(element);
    if (!foreground || !background) continue;
    if (foreground.a < 1) foreground = over(foreground, background);
    const size = parseFloat(style.fontSize), weight = parseInt(style.fontWeight, 10) || 400;
    const large = size >= 24 || (size >= 18.66 && weight >= 700);
    const key = `${style.color}|${Math.round(background.r)},${Math.round(background.g)},${Math.round(background.b)}|${size}|${weight}`;
    if (!seen.has(key)) seen.set(key, {
      color: style.color,
      background: `rgb(${Math.round(background.r)},${Math.round(background.g)},${Math.round(background.b)})`,
      size,
      weight,
      required: large ? 3 : 4.5,
      ratio: Math.round(ratioOf(foreground, background) * 100) / 100,
      sample: (element.textContent || '').trim().slice(0, 60),
    });
  }
  return [...seen.values()].sort((a, b) => a.ratio - b.ratio);
};

async function openSettings() {
  await page.goto(base + '/dashboard/settings', { waitUntil: 'domcontentloaded' });
  await page.locator('.settings-page').waitFor();
  await page.locator('.settings-session-row').first().waitFor();
}

async function chooseAccent(name) {
  const option = page.locator('.settings-accent-option').filter({ has: page.locator(`input[value="${name.toLowerCase()}"]`) });
  assert.equal(await option.count(), 1, `${name} accent option is unique`);
  if (await option.getAttribute('data-selected') === 'true') return;
  const saved = page.waitForResponse(r => r.url().endsWith('/api/account/preferences') && r.request().method()==='PATCH' && r.request().postDataJSON().payload?.accent===name.toLowerCase());
  await option.click();
  assert.ok((await saved).ok(), 'accent change accepted');
  // Workspace drafts can finish at the same time. Only the account-level
  // announcement belongs to the accent PATCH verified above.
  const accountStatus = page.locator('.settings-groups > [role="status"]');
  await accountStatus.filter({ hasText: /^Saved to your account$/ }).waitFor();
  assert.equal(await accountStatus.count(), 1, 'one account preference save status');
  assert.equal(await page.locator('#settings-appearance input:checked').inputValue(),name.toLowerCase());
}

async function savedAccent() {
  return page.evaluate(async () => {
    const response = await fetch('/api/auth/me?passive=1', { credentials: 'include', headers: { Accept: 'application/json' } });
    if (response.status !== 200) throw new Error('Account readback failed with status ' + response.status);
    const value = await response.json();
    const read = await fetch('/api/account/preferences', { credentials:'include',headers:{Accept:'application/json','X-Visionary-Account':value.id} });
    if (!read.ok) throw new Error('Preferences readback failed with status ' + read.status);
    return (await read.json()).settings.accent ?? value.preferences?.theme_color ?? 'blue';
  });
}

async function resetScroll() {
  await page.evaluate(() => {
    window.scrollTo(0, 0);
    document.querySelector('#main')?.scrollTo(0, 0);
    document.querySelector('.workspace-surface')?.scrollTo(0, 0);
  });
}

async function inspectViewport(width, scheme) {
  await page.emulateMedia({ colorScheme: scheme });
  await page.setViewportSize({ width, height: 900 });
  await resetScroll();
  const geometry = await page.evaluate(() => {
    const visible = element => element.offsetParent !== null && !element.closest('.sr-only,[aria-hidden="true"]') && !element.disabled;
    const controls = [...document.querySelectorAll('#main a,#main button,#main summary,#main label.settings-accent-option')]
      .filter(visible).map(element => {
        const rect = element.getBoundingClientRect();
        return { label: (element.textContent || '').trim().slice(0, 60), width: rect.width, height: rect.height };
      });
    return {
      documentOverflow: document.documentElement.scrollWidth > innerWidth,
      mainOverflow: document.querySelector('#main').scrollWidth > document.querySelector('#main').clientWidth + 1,
      smallControls: controls.filter(control => control.width < 43.5 || control.height < 43.5),
    };
  });
  assert.equal(geometry.documentOverflow || geometry.mainOverflow, false, `Settings ${scheme}/${width} has no horizontal overflow`);
  assert.deepEqual(geometry.smallControls, [], `Settings ${scheme}/${width} keeps full-size targets`);
  const textSamples = await page.evaluate(renderedTextAudit);
  const lowContrast = textSamples.filter(sample => sample.ratio < sample.required);
  assert.deepEqual(lowContrast, [], `Settings ${scheme}/${width} keeps informative text at WCAG AA contrast`);
  await page.screenshot({ path: path.join(evidence, `settings-${scheme}-${width}.png`) });
  await page.locator('.settings-security').screenshot({ path: path.join(evidence, `settings-security-${scheme}-${width}.png`) });
  receipt.viewports.push({ width, scheme, ...geometry, contrastWorst: textSamples[0]?.ratio ?? null, contrastSamples: textSamples.length });
}

let failure;
try {
  await loginViaUi(page, base, { debug: !!process.env.SETTINGS_DEBUG });
  const identity = await liveIdentity(page);
  assert.ok(identity?.personId && identity?.workspaceId, 'the real account and personal workspace are confirmed');
  receipt.identity = { role: identity.role, workspaceConfirmed: true };
  await openSettings();
  assert.equal(await page.locator('#main h1').count(), 1, 'Settings has one page heading');
  assert.equal(await page.locator('#main h1').innerText(), 'Settings');
  await page.getByRole('heading', { name: 'Language & Region', exact: true }).waitFor();
  await page.getByRole('heading', { name: 'Appearance', exact: true }).waitFor();
  await page.getByRole('heading', { name: 'Account security', exact: true }).waitFor();
  record('Unified Settings hierarchy and visible security');

  for (const [label, id] of [['Language & Region', 'settings-language'], ['Appearance', 'settings-appearance'], ['Account security', 'settings-security']]) {
    await page.getByRole('link', { name: label, exact: true }).click();
    await page.waitForFunction(expected => document.activeElement?.id === expected, id);
    await page.locator('.settings-index[aria-busy="false"]').waitFor();
  }
  record('Direct section links move scroll and keyboard focus');

  const refreshed = page.waitForResponse(response => response.url().includes('/api/account/devices') && response.status() === 200);
  await page.getByRole('button', { name: 'Refresh sessions', exact: true }).click();
  await refreshed;
  assert.ok(await page.locator('.settings-session-row').count() >= 1, 'the real session list refreshes');
  record('Server-backed browser-session refresh');

  if (await savedAccent() === 'green') await chooseAccent('Blue');
  await chooseAccent('Green');
  assert.equal(await savedAccent(), 'green', 'the server confirms the green accent');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('.settings-accent-option[data-selected="true"]').filter({ has: page.locator('input[value="green"]') }).waitFor();
  record('Accent save survives a reload through server readback');
  await chooseAccent('Blue');
  assert.equal(await savedAccent(), 'blue', 'the test account returns to its original accent');
  record('Original accent restored and confirmed');

  await page.route('**/api/account/devices*', route => route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'L1 simulated devices outage' }) }));
  await page.getByRole('button', { name: 'Refresh sessions', exact: true }).click();
  await page.getByRole('alert').filter({ hasText: 'Could not check your account sessions. Try refreshing.' }).waitFor();
  await page.unroute('**/api/account/devices*');
  record('L1 simulated session-read failure shows a truthful recovery state', 'simulation');
  const recovered = page.waitForResponse(response => response.url().includes('/api/account/devices') && response.status() === 200);
  await page.getByRole('button', { name: 'Refresh sessions', exact: true }).click();
  await recovered;
  record('Real session-read recovery after the simulated failure');

  await openSettings();
  for (const scheme of ['light', 'dark']) for (const width of [320, 390, 768, 1024, 1440]) await inspectViewport(width, scheme);
  await page.emulateMedia({ colorScheme: 'light' });
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
    const overflow = await page.evaluate(() => ({
      document: document.documentElement.scrollWidth > innerWidth,
      main: document.querySelector('#main').scrollWidth > document.querySelector('#main').clientWidth + 1,
    }));
    assert.equal(overflow.document || overflow.main, false, `Settings remains usable at 200% text on ${width}`);
    await page.screenshot({ path: path.join(evidence, `settings-text-200-${width}.png`) });
    receipt.viewports.push({ width, textScale: 200, ...overflow });
    await page.evaluate(() => { document.documentElement.style.fontSize = ''; });
  }
  record('Light/dark, 320–1440px and 200% text geometry');

  await page.goto(base + '/dashboard/personalization', { waitUntil: 'domcontentloaded' });
  await page.locator('#main h1').filter({ hasText: 'Personalization' }).waitFor();
  assert.equal(new URL(page.url()).pathname, '/dashboard/personalization', 'the Personalization link keeps its route');
  assert.equal(await page.locator('.settings-page').count(), 1, 'one connected preferences surface');
  await page.locator('#settings-interface-language').waitFor();
  await page.locator('#settings-appearance input:checked').waitFor({state:'attached'});
  assert.equal(await savedAccent(), 'blue', 'Personalization reflects the same server preferences');
  record('Standalone personalization route remains intact');

  await openSettings();
  const trigger = page.getByRole('button', { name: 'Sign out on all devices', exact: true });
  await trigger.click();
  const confirmation = page.getByRole('group', { name: 'Sign out on all devices', exact: true });
  await confirmation.waitFor();
  assert.equal(await confirmation.getByRole('button', { name: 'Confirm sign-out', exact: true }).evaluate(button => button === document.activeElement), true, 'confirmation receives focus');
  await confirmation.getByRole('button', { name: 'Cancel', exact: true }).click();
  assert.equal(await trigger.evaluate(button => button === document.activeElement), true, 'cancel restores trigger focus');
  record('Sign-out confirmation and cancel focus recovery');

  await trigger.click();
  await confirmation.getByRole('button', { name: 'Confirm sign-out', exact: true }).click();
  await page.waitForURL(url => url.pathname === '/login');
  const unauthorized = await page.evaluate(async () => (await fetch('/api/auth/me?passive=1', { credentials: 'include' })).status);
  assert.equal(unauthorized, 401, 'all-device sign-out clears the server session');
  record('Real all-device sign-out returns to login and clears the server session');
  await loginViaUi(page, base);
  record('The disposable account can sign in again after global revocation');

  assert.deepEqual(receipt.errors, [], 'no browser page errors');
  assert.deepEqual(receipt.failedRequests, [], 'no unexpected failed browser requests');
} catch (error) {
  failure = error;
  receipt.failure = String(error?.stack || error);
} finally {
  await fs.writeFile(path.join(evidence, 'receipt.json'), JSON.stringify(receipt, null, 2) + '\n');
  await browser.close();
}
if (failure) throw failure;
console.log(`PASS Settings acceptance: ${receipt.checks.length} checks, ${receipt.viewports.length} viewport/text-scale states; evidence ${evidence}`);
