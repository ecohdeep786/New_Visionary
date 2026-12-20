import { chromium } from 'playwright-core';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loginViaUi, liveIdentity } from './qa-session.mjs';

/* KAN-210 — authenticated design audit of the production composition.
 *
 * This audit signs in through the real login UI and reads the live account and
 * workspace from server records. It never seeds visionary_workspace_v2 or a
 * fixture: the connected shell intentionally reads none of that. Routes that
 * have no connected service are audited in their explicit unavailable state,
 * which is the honest surface a real user sees. */
const base = process.env.DESIGN_REVIEW_URL || 'http://127.0.0.1:4197';
const productRoot = fileURLToPath(new URL('../../', import.meta.url));
const evidence = path.resolve(productRoot, process.env.DESIGN_EVIDENCE_DIR || 'docs/visionary/baseline/design-quality-2026-10-12');
const referenceBasis = [
 'https://developer.apple.com/design/human-interface-guidelines/layout — hierarchy, alignment and adaptive content columns',
 'https://developer.apple.com/design/human-interface-guidelines/typography — product font and scalable text roles',
 'https://developer.apple.com/design/human-interface-guidelines/color — semantic neutral surfaces and action color',
 'https://developer.apple.com/design/human-interface-guidelines/navigation-and-search — explicit ancestry and predictable destinations',
 'https://developer.apple.com/design/human-interface-guidelines/feedback — timely loading, error and unavailable states',
 'https://developer.apple.com/design/human-interface-guidelines/motion — restrained transitions and reduced-motion preference',
 'https://developer.apple.com/design/human-interface-guidelines/writing — plain labels and useful next actions',
 'https://developer.apple.com/design/human-interface-guidelines/accessibility — keyboard, contrast, 200% text and generous targets',
];
await fs.mkdir(evidence, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--no-proxy-server'] });
const context = await browser.newContext({ viewport: { width: 390, height: 900 }, reducedMotion: 'reduce' });
const page = await context.newPage(), errors = [], samples = [], audits = [];
page.setDefaultTimeout(60000);
page.setDefaultNavigationTimeout(90000);
page.on('pageerror', error => errors.push(String(error)));

/* Rendered accessibility audit (FAP-30): informative-text contrast with alpha
 * blending, and 44px hit-area on enabled controls. Backgrounds composite
 * through the ancestor chain (rgba layers over the first opaque ancestor), so
 * translucent badges/washes are measured over what is actually painted.
 * Inactive controls are exempt from contrast, matching WCAG. */
const renderedAudit = () => {
 const parse = value => {
  const rgb = /^rgba?\(([^)]+)\)$/.exec(value);
  if (rgb) {
   const [r, g, b, a = 1] = rgb[1].split(',').map(Number);
   return { r, g, b, a };
  }
  const srgb = /^color\(srgb ([^/\)]+)(?:\s*\/\s*([\d.]+))?\)$/.exec(value);
  if (!srgb) return null;
  const [r, g, b] = srgb[1].trim().split(/\s+/).map(channel => Number(channel) * 255);
  return { r, g, b, a: Number(srgb[2] ?? 1) };
 };
 const over = (fg, bg) => ({ r: fg.r * fg.a + bg.r * (1 - fg.a), g: fg.g * fg.a + bg.g * (1 - fg.a), b: fg.b * fg.a + bg.b * (1 - fg.a), a: fg.a + bg.a * (1 - fg.a) });
 const lum = c => { const f = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
 const ratioOf = (a, b) => { const l1 = lum(a), l2 = lum(b); const [hi, lo] = l1 > l2 ? [l1, l2] : [l2, l1]; return (hi + 0.05) / (lo + 0.05); };
 const bgChain = el => {
  const layers = []; let node = el;
  while (node && node !== document.documentElement) {
   const c = parse(getComputedStyle(node).backgroundColor);
   if (c && c.a > 0) layers.push(c);
   if (c && c.a >= 1) break;
   node = node.parentElement;
  }
  if (!layers.length || layers[layers.length - 1].a < 1) { const b = parse(getComputedStyle(document.body).backgroundColor); if (b) layers.push(b); }
  let bg = { r: 255, g: 255, b: 255, a: 1 };
  for (let i = layers.length - 1; i >= 0; i--) bg = over(layers[i], bg);
  return bg;
 };
 const texts = [...document.querySelectorAll('#main p,#main li,#main label,#main span,#main a,#main button,#main h1,#main h2,#main h3,#main td,#main th,#main dt,#main dd')]
  .filter(el => el.offsetParent !== null && !el.closest('[aria-hidden="true"],.sr-only') && (el.textContent || '').trim().length > 1 && ![...el.childNodes].some(n => n.nodeType === 1) && !el.closest('button:disabled,[aria-disabled="true"]:not(a),[disabled]'));
 const seen = new Map();
 for (const el of texts) {
  const cs = getComputedStyle(el);
  let fg = parse(cs.color); const bg = bgChain(el);
  if (!fg || !bg) continue;
  if (fg.a < 1) fg = over(fg, bg);
  const fs = parseFloat(cs.fontSize), fw = parseInt(cs.fontWeight, 10) || 400;
  const large = fs >= 24 || (fs >= 18.66 && fw >= 700);
  const key = `${cs.color}|${Math.round(bg.r)},${Math.round(bg.g)},${Math.round(bg.b)}|${fs}|${fw}`;
  if (!seen.has(key)) seen.set(key, { color: cs.color, bg: `rgb(${Math.round(bg.r)},${Math.round(bg.g)},${Math.round(bg.b)})`, fs, fw, large, required: large ? 3 : 4.5, ratio: Math.round(ratioOf(fg, bg) * 100) / 100, sample: (el.textContent || '').trim().slice(0, 40) });
 }
 const controls = [...document.querySelectorAll('#main button:not(:disabled),#main a.v-button,#main a.primary,#main [role="button"]:not([aria-disabled="true"]),#main .v-teaching-links a,#main .v-subject-card,#main .pc-subjects a,#main .v-class-agenda .v-home-row')]
  .filter(el => el.offsetParent !== null)
  .map(el => { const r = el.getBoundingClientRect(); return { text: (el.textContent || '').trim().slice(0, 40), w: Math.round(r.width), h: Math.round(r.height) }; })
  .filter(c => c.w > 0);
 return {
  textSamples: [...seen.values()].sort((a, b) => a.ratio - b.ratio),
  controls: controls.filter(c => Math.min(c.w, c.h) >= 44).length,
  smallControls: controls.filter(c => Math.min(c.w, c.h) < 44),
 };
};

const studentRoutes = [
 ['home', '/dashboard/home', 'Home'],
 ['learn', '/dashboard/learn', 'Learn'],
 ['practice', '/dashboard/practice', 'Practice'],
 ['ask', '/dashboard/ask', 'Ask'],
 ['plans', '/dashboard/subscription', 'Plans & payments'],
 ['privacy', '/dashboard/privacy', 'Privacy & consent'],
 ['settings', '/dashboard/settings', 'Personalization'],
];
const teacherRoutes = [
 ['home', '/dashboard/home', 'Home'],
 ['prepare', '/dashboard/prepare', 'Prepare a lesson'],
 ['library', '/dashboard/library', 'Published curriculum'],
 ['learners', '/dashboard/learners', 'Students'],
 ['insights', '/dashboard/insights', 'Teaching insights'],
 ['growth', '/dashboard/growth', 'Teacher Growth'],
 ['ask', '/dashboard/ask', 'Ask'],
];
const otherRoutes = [
 ['build', '/dashboard/build', 'Build'],
 ['profile', '/dashboard/profile', 'Your profile'],
 ['workspaces', '/dashboard/workspaces', 'Workspaces'],
 ['connections', '/dashboard/connections', 'Connections'],
 ['notifications', '/dashboard/notifications', 'Notifications'],
 ['personalization', '/dashboard/personalization', 'Personalization'],
 ['support', '/dashboard/support', 'Support'],
 ['progress', '/dashboard/progress', 'Progress'],
 ['classes', '/dashboard/classes', ['Classes', 'Your classes']],
];

async function openRoute(route) {
 await page.goto(base + route, { waitUntil: 'networkidle' });
 await page.locator('.workspace-shell').first().waitFor();
 const heading = page.locator('#main h1').first();
 const opening = page.locator('#main [data-workspace-opening]');
 await heading.waitFor();
 await opening.waitFor({ state: 'detached' });
 await heading.waitFor();
 /* The production composition enforces a per-account overview read budget.
  * A long full-document route sweep can reach it; honor the server's reset
  * window and verify the real Retry path rather than bypassing the limit. */
 const limited = page.getByText('Too many requests. Wait a moment, then retry.', { exact: true });
 if (await limited.count()) {
  const retry = page.getByRole('button', { name: 'Retry workspace' });
  await retry.waitFor();
  await page.waitForTimeout(61_000);
  await retry.click();
  await limited.waitFor({ state: 'detached' });
  await page.waitForFunction(() => {
   const title = document.querySelector('#main h1');
   return title && !title.closest('[data-workspace-opening]') && !title.textContent.includes('Workspace unavailable');
  });
 }
 assert.equal(await page.getByRole('heading', { name: 'Something went wrong' }).count(), 0, `${route} rendered an error page`);
}

try {
 await loginViaUi(page, base, { debug: !!process.env.DESIGN_DEBUG });
 const live = await liveIdentity(page);
 assert.ok(live?.personId, 'the live QA identity is readable from server records');
 assert.ok(live?.workspaceId, 'the live QA account has a confirmed personal workspace');
 assert.ok(['teacher', 'student'].includes(live.role), 'use an onboarded Teacher or Student QA account');
 const teacher = live.role === 'teacher';
 const keyRoutes = teacher ? teacherRoutes : studentRoutes;

 for (const [name, route, heading] of keyRoutes) {
  await openRoute(route);
  const h1 = (await page.locator('#main h1').first().innerText()).trim();
  assert.ok(h1.includes(heading), `${name} heading is ${heading}, got ${h1}`);
  /* The workspace endpoint is protected by a per-account rate limit. Keep one
   * document load per surface and let CSS media/viewport changes do the rest. */
  for (const scheme of ['light', 'dark']) for (const width of [320, 390, 768, 1024, 1440]) {
   await page.emulateMedia({ colorScheme: scheme });
   await page.setViewportSize({ width, height: 900 });
   await page.waitForTimeout(120);
   const geometry = await page.evaluate(() => ({
    dark: document.querySelector('.visionary-workspace').dataset.dark === 'true',
    document: document.documentElement.scrollWidth > innerWidth,
    main: document.querySelector('#main').scrollWidth > document.querySelector('#main').clientWidth + 1,
    font: getComputedStyle(document.querySelector('.workspace-shell')).fontFamily,
   }));
   assert.equal(geometry.dark, scheme === 'dark', `${name}/${scheme}: use System appearance on the QA account`);
   assert.equal(geometry.document || geometry.main, false, `${name}/${scheme}/${width} overflow`);
   assert.equal(geometry.font.split(',')[0].replaceAll('"', '').trim(), 'Google Sans Flex', `${name}/${scheme}/${width} product font`);
   const audit = await page.evaluate(renderedAudit);
   const low = audit.textSamples.filter(s => s.ratio < s.required);
   assert.deepEqual(low, [], `${name}/${scheme}/${width} informative text below WCAG contrast: ${JSON.stringify(low)}`);
   assert.deepEqual(audit.smallControls, [], `${name}/${scheme}/${width} enabled sub-44px controls: ${JSON.stringify(audit.smallControls)}`);
   audits.push({ name, scheme, width, worst: audit.textSamples.slice(0, 4), textSamples: audit.textSamples.length, controls44: audit.controls, smallControls: audit.smallControls });
   samples.push({ name, scheme, width, ...geometry, contrastSamples: audit.textSamples.length, contrastWorst: audit.textSamples[0]?.ratio ?? null, controls44: audit.controls });
   if (!teacher && name === 'ask' && scheme === 'light' && width === 390) {
    /* Apple HIG /layout: the lesson context uses the full phone content column. */
    const context = await page.evaluate(() => {
     const content = document.querySelector('.guide-account-thread'), card = document.querySelector('#guide-context-title')?.closest('.v-card');
     if (!content || !card) return null;
     const bounds = card.getBoundingClientRect(), parent = content.getBoundingClientRect();
     return { cardWidth: bounds.width, contentWidth: parent.width, cardRight: bounds.right, viewport: innerWidth };
    });
    assert.ok(context, 'Ask lesson context is rendered');
    assert.ok(context.cardWidth >= context.contentWidth - 1, `Ask/390 lesson context is squeezed: ${JSON.stringify(context)}`);
    assert.ok(context.cardRight <= context.viewport + 1, `Ask/390 lesson context escapes the viewport: ${JSON.stringify(context)}`);
    samples.push({ name: 'ask-lesson-context-layout', scheme: 'light', width: 390, ...context });
   }
   await page.screenshot({ path: `${evidence}/${name}-${scheme}-${width}.png` });
  }
 }

 await page.emulateMedia({ colorScheme: 'light' });
 await page.setViewportSize({ width: 390, height: 900 });
 for (const [name, route, heading] of otherRoutes) {
  await openRoute(route);
  const h1 = (await page.locator('#main h1').first().innerText()).trim();
  const headingMatches = Array.isArray(heading) ? heading.some(value => h1.includes(value)) : h1.includes(heading);
  assert.ok(headingMatches, `${name} heading is ${heading}, got ${h1}`);
  const geometry = await page.evaluate(() => ({
   document: document.documentElement.scrollWidth > innerWidth,
   main: document.querySelector('#main').scrollWidth > document.querySelector('#main').clientWidth + 1,
   font: getComputedStyle(document.querySelector('.workspace-shell')).fontFamily,
  }));
  assert.equal(geometry.document || geometry.main, false, `${name}/390 overflow`);
  assert.equal(geometry.font.split(',')[0].replaceAll('"', '').trim(), 'Google Sans Flex', `${name}/390 product font`);
  const audit = await page.evaluate(renderedAudit);
  const low = audit.textSamples.filter(s => s.ratio < s.required);
  assert.deepEqual(low, [], `${name}/390 informative text below WCAG contrast: ${JSON.stringify(low)}`);
  assert.deepEqual(audit.smallControls, [], `${name}/390 enabled sub-44px controls: ${JSON.stringify(audit.smallControls)}`);
  samples.push({ name, scheme: 'light', width: 390, ...geometry, contrastSamples: audit.textSamples.length, contrastWorst: audit.textSamples[0]?.ratio ?? null, smallControls: audit.smallControls });
  await page.screenshot({ path: `${evidence}/${name}-light-390.png` });
 }

 /* Follow a role-specific next action using the keyboard. */
 await openRoute(teacher ? '/dashboard/home' : '/dashboard/learn');
 const destination = teacher
  ? page.getByRole('link', { name: 'Open lesson drafts', exact: true })
  : page.locator('.pc-subjects a').first();
 await page.keyboard.press('Tab');
 await destination.focus();
 assert.equal(await destination.evaluate(node => node.matches(':focus-visible')), true, 'keyboard focus is visible');
 await destination.press('Enter');
 if (teacher) {
  await page.getByRole('heading', { name: 'Private lesson drafts', exact: true }).waitFor();
 } else {
  await page.locator('.personal-curriculum[data-view="node"]').waitFor();
  assert.equal(await page.locator('#pc-title').evaluate(node => node === document.activeElement), true);
 }
 await page.screenshot({ path: `${evidence}/${teacher ? 'prepare-drafts' : 'learn-subject'}-390.png` });

 /* Phone navigation dialog, Escape and focus recovery. */
 await openRoute('/dashboard/home');
 await page.locator('.workspace-bottom-more').click();
 await page.getByRole('dialog').waitFor();
 await page.getByRole('dialog').getByRole('group', { name: 'Preferences & account' }).waitFor();
 await page.keyboard.press('Escape');
 await page.getByRole('dialog').waitFor({ state: 'detached' });
 assert.equal(await page.locator('.workspace-bottom-more').evaluate(node => node === document.activeElement), true, 'Escape returns focus to More');

 /* Desktop search and account menu. */
 await page.setViewportSize({ width: 1440, height: 900 });
 await openRoute('/dashboard/home');
 await page.locator('.workspace-switcher button[aria-haspopup="listbox"]').click();
 await page.getByRole('listbox').waitFor();
 await page.keyboard.press('Control+k');
 assert.equal(await page.getByRole('dialog').count(), 0, 'search does not stack over the workspace listbox');
 await page.keyboard.press('Escape');
 await page.getByRole('listbox').waitFor({ state: 'detached' });
 await page.keyboard.press('Control+k');
 await page.getByRole('dialog').waitFor();
 const searchTerm = teacher ? 'Prepare' : 'Learn';
 await page.getByRole('searchbox').fill(searchTerm);
 await page.getByRole('dialog').getByRole('button', { name: new RegExp(searchTerm) }).first().waitFor();
 await page.keyboard.press('Escape');
 await page.getByRole('dialog').waitFor({ state: 'detached' });
 await page.getByRole('button', { name: 'Open account menu', exact: true }).click();
 await page.getByRole('menu').waitFor();
 await page.keyboard.press('Control+k');
 assert.equal(await page.getByRole('dialog').count(), 0, 'search does not stack over the account menu');
 await page.keyboard.press('Escape');

 /* Force-mounted closed dialogs must not suppress the global keyboard command. */
 await page.evaluate(() => {
  const closed = document.createElement('div');
  closed.id = 'qa-closed-modal'; closed.setAttribute('role', 'dialog'); closed.setAttribute('aria-modal', 'true');
  closed.setAttribute('data-state', 'closed'); closed.setAttribute('aria-hidden', 'true'); closed.hidden = true;
  document.body.append(closed);
 });
 await page.keyboard.press('Control+k');
 await page.getByRole('dialog').waitFor();
 await page.keyboard.press('Escape');
 await page.getByRole('dialog').waitFor({ state: 'detached' });
 await page.evaluate(() => document.getElementById('qa-closed-modal')?.remove());
 samples.push({ name: 'closed-modal-shortcut-recovery', passed: true });

 /* 200% text at phone width: no overflow and the topbar stays inside. */
 await page.setViewportSize({ width: 390, height: 900 });
 await openRoute('/dashboard/home');
 await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
 await page.waitForFunction(() => document.querySelectorAll('.workspace-bottom-nav > *').length === 3);
 const large = await page.evaluate(() => {
  const bar = document.querySelector('.workspace-topbar'), join = bar.querySelector('.workspace-invite-trigger'), account = bar.querySelector('.workspace-account-trigger');
  const j = join.getBoundingClientRect(), b = bar.getBoundingClientRect(), a = account.getBoundingClientRect();
  const navigation = document.querySelector('.workspace-bottom-nav'), nav = navigation.getBoundingClientRect();
  const navigationItems = [...navigation.children].map(node => {
   const item = node.getBoundingClientRect(), label = node.lastElementChild.getBoundingClientRect();
   return { text: node.textContent.trim(), inside: item.left >= nav.left - 1 && item.right <= nav.right + 1,
    labelInside: label.left >= item.left - 1 && label.right <= item.right + 1, width: item.width, height: item.height };
  });
  return { overflow: document.documentElement.scrollWidth > innerWidth || document.getElementById('main').scrollWidth > document.getElementById('main').clientWidth + 1,
   joinInside: j.top >= b.top && j.bottom <= b.bottom, joinBeforeAccount: j.right <= a.left + 1,
   settingsHidden: !bar.querySelector('.workspace-settings-action')?.offsetParent,
   duplicateGuideHidden: !document.querySelector('.workspace-presence-anchor')?.offsetParent, navigationItems };
 });
 assert.equal(large.overflow, false, '200% text does not overflow');
 assert.equal(large.joinInside, true, '200% text keeps Join inside the topbar');
 assert.equal(large.joinBeforeAccount, true, '200% text keeps Join before the account control');
 assert.equal(large.settingsHidden, true, '200% compact layout keeps Settings in the account menu');
 assert.equal(large.duplicateGuideHidden, true, '200% compact layout keeps the duplicate Guide mark removed');
 assert.equal(large.navigationItems.every(item => item.inside && item.labelInside && Math.min(item.width, item.height) >= 44), true, '200% text keeps navigation targets and labels separate and readable');
 samples.push({ name: 'home-large-text', width: 390, largeText: large });
 await page.screenshot({ path: `${evidence}/home-large-text-390.png` });
 await page.evaluate(() => { document.documentElement.style.removeProperty('font-size'); });

 assert.deepEqual(errors, [], `page errors: ${JSON.stringify(errors)}`);
 await fs.writeFile(`${evidence}/review-results.json`, JSON.stringify({ live: { role: live.role, workspace: live.workspaceName }, referenceBasis, samples, audits, errors }, null, 2));
 console.log(`PASS ${samples.length} ${live.role} samples, ${keyRoutes.length} key surfaces at ten theme/viewport combinations, rendered text contrast, product typography and 44px controls, keyboard navigation, dialogs and 200% text. No page errors.`);
} catch (error) {
 console.error(error);
 await page.screenshot({ path: `${evidence}/failure.png` }).catch(() => {});
 throw error;
} finally {
 await browser.close();
}
