import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { chromium } from 'playwright-core';
import react from '@vitejs/plugin-react';
import { createServer } from 'vite';
import { loginViaUi, liveIdentity, QA_PASSWORD } from './qa-session.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const evidence = path.resolve(root, process.env.ILLUSTRATION_EVIDENCE_DIR || 'artifacts/illustration-system-20261218/refined');
const base = process.env.ILLUSTRATION_BASE_URL || 'http://student.localhost:5197';
const accountEmail = process.env.QA_EMAIL;
if (!accountEmail) throw Error('Set QA_EMAIL to the signed-in review account; built-in demo accounts are retired.');
const expectedArt = process.env.ILLUSTRATION_EXPECT_ART || null;
await fs.mkdir(evidence, { recursive: true });
if (!process.env.CHROME_PATH) process.env.CHROME_PATH = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

const lessonScenes = [
  ['arithmetic', 'violet', 'Arithmetic · factor tree'],
  ['mathematics', 'violet', 'Mathematics · geometry'],
  ['quadratic', 'violet', 'Mathematics · quadratic curve'],
  ['electric-field', 'teal', 'Physics · electric field'],
  ['science', 'teal', 'Science · molecule'],
  ['social-science', 'ochre', 'Social science · map'],
  ['learning', 'neutral', 'Learning · connected journey'],
];
const spotScenes = ['learn', 'ask', 'practice', 'build', 'research', 'document', 'compass', 'handshake', 'teamwork'];
const results = {
  at: new Date().toISOString(),
  base,
  evidence,
  level: 'L2 real product plus isolated test-only component sheet; no fixture product records',
  references: [
    'https://developer.apple.com/design/human-interface-guidelines/images',
    'https://developer.apple.com/design/human-interface-guidelines/icons',
    'https://developer.apple.com/design/human-interface-guidelines/color',
    'https://developer.apple.com/design/human-interface-guidelines/accessibility',
    'https://developer.apple.com/design/human-interface-guidelines/motion',
    'artifacts/student-home-premium-20261213/reference/apple-education-1440.png',
    'artifacts/student-home-premium-20261213/reference/apple-education-390.png',
    'artifacts/student-home-premium-20261213/reference/apple-iphone-1440.png',
  ],
  referencePrinciples: {
    images: 'Vector artwork, logical foreground/middle/background layers, simple subtle depth, and a safe zone around essential foreground content.',
    icons: 'One recognizable simplified concept, consistent optical size/stroke/perspective, essential text only, and decorative or labeled treatment as context requires.',
    color: 'Consistent subject meaning, light/dark/increased-contrast variants, and never color alone for essential information.',
    accessibility: 'Perceivable and adaptable content, 200% text, keyboard operation, non-color cues, and reduced automatic motion.',
    motion: 'Motion must be purposeful and optional; this static artwork has no autonomous or decorative animation.',
    savedApplePages: 'One dominant visual story, calm neutral surrounds, selective accent color, and meaningful responsive crops; no Apple asset or composition copied.',
  },
  visualDelta: [
    {
      principle: 'One dominant metaphor',
      reference: 'Apple HIG Icons — one instantly understandable, highly simplified concept.',
      before: 'Spot scenes mixed multiple bubbles, target/magnifier metaphors, detailed hardware, and small figures.',
      after: 'Each scene carries one subject or journey story; Teamwork shares one document and Practice uses one checked target.',
      verification: 'Review all seven lesson scenes and nine journey scenes in light, dark, compact, and wide aspect ratios.',
    },
    {
      principle: 'Clear silhouette and optical scale',
      reference: 'Apple HIG Icons — consistent size, stroke, perspective, and optical rather than merely geometric centering.',
      before: 'Small props, heavy outlines, and inconsistent perspective made the older spot family visually unrelated to lesson artwork.',
      after: 'Enlarged original silhouettes use related stroke weights, flat frontal perspective, and shared optical margins.',
      verification: 'Inspect the component sheet at 390 and 1440; source contracts retain every scene viewBox.',
    },
    {
      principle: 'Neutral canvas with selective subject color',
      reference: 'Apple HIG Color — apply accent color judiciously and preserve meaning without color.',
      before: 'Decorative action-blue and glossy multicolor props competed with the product action hierarchy.',
      after: 'Neutral paper/canvas surrounds restrained violet, teal, and ochre content accents; product action blue is unchanged.',
      verification: 'Measure lesson and spot tokens in every appearance; compact SubjectCover icons remain separate.',
    },
    {
      principle: 'Consistent light and restrained depth',
      reference: 'Apple HIG Images — simple, subtle logical foreground, middle, and background layers.',
      before: 'Mixed glossy gradients, hard ground ellipses, and inconsistent paper depth dominated the older family.',
      after: 'Shared upper-left highlights and lower paper edges provide quiet depth; contrast, forced-color, and print modes remove ground shadows.',
      verification: 'Compare light/dark scene sheets and assert contrast/print/forced-color shadow computed styles.',
    },
    {
      principle: 'Meaningful crop and responsive behavior',
      reference: 'Apple HIG Images and Layout — preserve essential foreground safe zones and adapt to available space.',
      before: 'Wide Teamwork artwork was reviewed in a square crop; narrow product layouts needed explicit empty-pane checks.',
      after: 'Teamwork uses its native 16:9 review frame; lesson essential bounds remain inside visible crops and compact cards leave no empty pane.',
      verification: 'Assert lesson essential bounding boxes and product overflow at 320, 390, 768, 1024, and 1440.',
    },
    {
      principle: 'Purposeful artwork only',
      reference: 'Apple HIG Accessibility and Images — perceivable adaptable content with decorative or labeled treatment as context requires.',
      before: 'Fixed spot colors and artwork on unavailable or filtered states weakened the explanation.',
      after: 'Spots have related appearance tokens; unavailable and filtered states have no promotional art; decorative/title contracts remain intact.',
      verification: 'Run source contracts and forced-color/reduced-motion checks; inspect genuine first-use and confirmed-empty integrations.',
    },
    {
      principle: 'Static, optional motion',
      reference: 'Apple HIG Motion — motion must be purposeful and optional, never autonomous decoration.',
      before: 'The illustration scenes themselves were static but lacked one shared reduced-motion contract.',
      after: 'Lesson and spot families explicitly remove animation and transitions under reduced motion; no parallax or looping scene animation exists.',
      verification: 'Computed animation is none and transition duration is 0s in every scene review variant.',
    },
  ],
  limitations: [
    'Microsoft Edge emulation verifies forced colors, contrast, reduced motion, and print media; physical print output was not exercised.',
    'Real-device VoiceOver, TalkBack, and other assistive-technology passes were not exercised; decorative and titled SVG contracts are verified in the DOM.',
    'This is an original Visionary system evaluated against Apple principles, not copied Apple artwork or a claim of pixel parity.',
  ],
  sceneSamples: [],
  productSamples: [],
  defects: [],
};

const vite = await createServer({
  root,
  configFile: false,
  logLevel: 'error',
  plugins: [react()],
  resolve: { alias: { '@': path.join(root, 'src') } },
  server: { middlewareMode: true },
});
const [{ default: LearningArtwork }, { default: SpotIllustration }] = await Promise.all([
  vite.ssrLoadModule('/src/components/illustrations/LearningArtwork.jsx'),
  vite.ssrLoadModule('/src/components/landing/SpotIllustration/index.jsx'),
]);
const artworkCss = await fs.readFile(path.join(root, 'src/components/illustrations/learning-artwork.css'), 'utf8');
const spotCss = await fs.readFile(path.join(root, 'src/components/landing/SpotIllustration/spot-illustration.css'), 'utf8');
const fontCss = `
@font-face{font-family:'Google Sans Flex';src:url('/fonts/GoogleSansFlex-Regular.woff2') format('woff2');font-weight:400;font-display:swap}
@font-face{font-family:'Google Sans Flex';src:url('/fonts/GoogleSansFlex-Medium.woff2') format('woff2');font-weight:500;font-display:swap}
@font-face{font-family:'Google Sans Flex';src:url('/fonts/GoogleSansFlex-Semibold.woff2') format('woff2');font-weight:600;font-display:swap}
`;
const reviewCss = `
:root{--v-surface:#fff;--v-text:#1d1d1f;font-family:'Google Sans Flex','Google Sans',sans-serif;color:#1d1d1f;background:#f5f5f7}
*{box-sizing:border-box}body{margin:0;padding:40px}body[data-dark=true]{background:#000}main{max-width:1440px;margin:auto}h1{margin-top:0;font-size:32px;letter-spacing:-.03em}h2{margin:40px 0 16px;font-size:22px}p{color:#68686d}.scene-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,280px),1fr));gap:20px}.scene-card{overflow:hidden;border:1px solid #d9d9de;border-radius:28px;background:var(--v-surface)}.scene-card .v-learning-artwork{position:relative;height:320px;overflow:hidden}.scene-caption{padding:16px 20px;font-size:15px;font-weight:500}.spot-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(128px,1fr));gap:16px}.spot-card{display:grid;justify-items:center;gap:12px;padding:20px 12px;border-radius:24px;background:#fff;color:#1d1d1f}.spot-card svg{width:112px;height:112px}.spot-card[data-review-spot=teamwork]{grid-column:span 2}.spot-card[data-review-spot=teamwork] svg{width:min(100%,320px);height:auto;aspect-ratio:16/9}.spot-card span{font-size:14px}.visionary-workspace[data-dark=true]{--v-surface:#1c1c1e;--v-text:#f5f5f7;background:#000;color:#f5f5f7}.visionary-workspace[data-dark=true] .scene-card{border-color:#38383a}.visionary-workspace[data-dark=true] .scene-caption{color:#f5f5f7}.visionary-workspace[data-dark=true] .spot-card{background:#000;color:#f5f5f7;border:1px solid #38383a}.visionary-workspace[data-dark=true] p{color:#aeaeb2}
@media(max-width:600px){body{padding:20px}h1{font-size:28px}.scene-grid{grid-template-columns:1fr}.scene-card .v-learning-artwork{height:280px}.spot-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
`;

function sheet(dark) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Visionary illustration review</title><style>${fontCss}${artworkCss}${spotCss}${reviewCss}</style></head><body data-dark="${dark}"><main class="visionary-workspace" data-dark="${dark}"><h1>Visionary illustration review</h1><p>Original subject and journey metaphors. Test-only scene sheet; no product records.</p><h2>Lesson artwork</h2><section class="scene-grid" aria-label="Lesson artwork">${lessonScenes.map(([kind, color, label]) => `<article class="scene-card" data-review-scene="${kind}"><div class="v-learning-artwork" data-color="${color}" aria-hidden="true">${renderToStaticMarkup(React.createElement(LearningArtwork, { kind }))}</div><div class="scene-caption">${label}</div></article>`).join('')}</section><h2>Journey spot artwork</h2><section class="spot-grid" aria-label="Journey spot artwork">${spotScenes.map(subject => `<div class="spot-card" data-review-spot="${subject}">${renderToStaticMarkup(React.createElement(SpotIllustration, { subject }))}<span>${subject}</span></div>`).join('')}</section></main></body></html>`;
}

const server = http.createServer(async (request, response) => {
  const url = new URL(request.url, 'http://127.0.0.1');
  if (url.pathname === '/') {
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    response.end(sheet(url.searchParams.get('dark') === 'true'));
    return;
  }
  if (/^\/fonts\/[A-Za-z0-9._-]+\.woff2$/.test(url.pathname)) {
    try {
      const bytes = await fs.readFile(path.join(root, 'public', url.pathname));
      response.writeHead(200, { 'Content-Type': 'font/woff2' });
      response.end(bytes);
    } catch {
      response.writeHead(404).end();
    }
    return;
  }
  response.writeHead(404).end();
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const sceneOrigin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--no-proxy-server'] });
let originalTheme = null;

async function captureScenes({ name, width, dark = false, forcedColors = 'none', contrast = 'no-preference', media = 'screen' }) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: dark ? 'dark' : 'light', reducedMotion: 'reduce', forcedColors });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.emulateMedia({ media, colorScheme: dark ? 'dark' : 'light', reducedMotion: 'reduce', forcedColors, contrast });
  await page.goto(`${sceneOrigin}${dark ? '?dark=true' : ''}`, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => document.fonts.ready);
  try {
    await page.locator('[data-review-scene="learning"] svg').waitFor();
  } catch (error) {
    const body = await page.locator('body').innerText().catch(() => 'unavailable');
    throw new Error(`${name}: scene sheet did not render; page errors: ${errors.join('; ') || 'none'}; body: ${body.slice(0, 240)}`, { cause: error });
  }
  const checks = await page.evaluate(() => ({
    overflow: document.documentElement.scrollWidth > innerWidth,
    font: getComputedStyle(document.querySelector('.visionary-workspace')).fontFamily,
    scenes: [...document.querySelectorAll('[data-review-scene]')].map(card => {
      const svg = card.querySelector('svg');
      const essential = svg.querySelector('[data-crop-essential]') ?? svg.querySelector('.v-art-essential');
      const svgBox = svg.getBoundingClientRect();
      const essentialBox = essential.getBoundingClientRect();
      const artBox = card.querySelector('.v-learning-artwork').getBoundingClientRect();
      return {
        kind: card.dataset.reviewScene,
        art: svg.dataset.art,
        decorative: card.querySelector('.v-learning-artwork').getAttribute('aria-hidden') === 'true',
        focusable: svg.getAttribute('focusable'),
        width: Math.round(artBox.width),
        height: Math.round(svgBox.height),
        animation: getComputedStyle(svg).animationName,
        transition: getComputedStyle(svg).transitionDuration,
        accent: getComputedStyle(card.querySelector('.v-learning-artwork')).getPropertyValue('--art-accent').trim(),
        shadow: getComputedStyle(card.querySelector('.v-learning-artwork')).getPropertyValue('--art-shadow-color').trim(),
        cropSafe: essentialBox.left >= svgBox.left - 1 && essentialBox.top >= svgBox.top - 1
          && essentialBox.right <= svgBox.right + 1 && essentialBox.bottom <= svgBox.bottom + 1,
        crop: {
          svg: { left: svgBox.left, top: svgBox.top, right: svgBox.right, bottom: svgBox.bottom },
          essential: { left: essentialBox.left, top: essentialBox.top, right: essentialBox.right, bottom: essentialBox.bottom },
        },
        edgeCount: svg.querySelectorAll('.v-art-edge').length,
        strokeCount: svg.querySelectorAll('[stroke]').length,
      };
    }),
    spots: [...document.querySelectorAll('[data-review-spot]')].map(card => {
      const svg = card.querySelector('svg');
      const style = getComputedStyle(svg);
      return {
        subject: card.dataset.reviewSpot,
        svg: svg !== null,
        title: svg.querySelector('title')?.textContent || null,
        decorative: svg.getAttribute('aria-hidden') === 'true',
        focusable: svg.getAttribute('focusable'),
        canvas: style.getPropertyValue('--spot-canvas').trim(),
        accent: style.getPropertyValue('--spot-violet').trim(),
        animation: style.animationName,
        transition: style.transitionDuration,
        groundShadow: svg.querySelector('.v-spot-ground-shadow')
          ? getComputedStyle(svg.querySelector('.v-spot-ground-shadow')).display : null,
      };
    }),
  }));
  if (checks.overflow) results.defects.push(`${name}: horizontal overflow`);
  if (errors.length) results.defects.push(`${name}: ${errors.join('; ')}`);
  for (const scene of checks.scenes) {
    if (scene.kind !== scene.art || !scene.decorative || scene.focusable !== 'false' || scene.animation !== 'none' || scene.transition !== '0s') {
      results.defects.push(`${name}/${scene.kind}: scene or motion contract mismatch`);
    }
    if (!scene.cropSafe) results.defects.push(`${name}/${scene.kind}: essential metaphor leaves the visible crop`);
    if (forcedColors === 'active' && scene.accent !== 'CanvasText') results.defects.push(`${name}/${scene.kind}: subject token bypasses forced colors`);
    if (forcedColors === 'active' && scene.edgeCount === 0 && scene.strokeCount === 0) results.defects.push(`${name}/${scene.kind}: essential geometry has no non-color outline`);
    if ((contrast === 'more' || media === 'print') && scene.shadow !== 'transparent') results.defects.push(`${name}/${scene.kind}: excessive contrast/print shadow`);
  }
  for (const spot of checks.spots) {
    if (!spot.svg || !spot.decorative || spot.focusable !== 'false' || spot.animation !== 'none' || spot.transition !== '0s') {
      results.defects.push(`${name}/${spot.subject}: spot accessibility or motion contract mismatch`);
    }
    if (forcedColors === 'active' && (spot.accent !== 'CanvasText' || spot.canvas !== 'Canvas')) {
      results.defects.push(`${name}/${spot.subject}: spot token bypasses forced colors`);
    }
    if ((contrast === 'more' || media === 'print' || forcedColors === 'active') && spot.groundShadow !== 'none') {
      results.defects.push(`${name}/${spot.subject}: ground shadow survives contrast/print treatment`);
    }
  }
  await page.screenshot({ path: path.join(evidence, `scenes-${name}.png`), fullPage: true });
  results.sceneSamples.push({ name, width, dark, forcedColors, contrast, media, errors, ...checks });
  await context.close();
}

async function setTheme(page, theme) {
  await page.goto(`${base}/dashboard/settings`, { waitUntil: 'domcontentloaded' });
  const select = page.locator('#settings-theme');
  await select.waitFor({ timeout: 45000 });
  const current = await select.inputValue();
  if (originalTheme === null) originalTheme = current;
  if (current !== theme) {
    const confirmed = page.waitForResponse(response => response.url().includes('/api/account/preferences')
      && response.request().method() === 'PATCH' && response.ok(), { timeout: 45000 });
    await select.selectOption(theme);
    await confirmed;
  }
  await page.waitForFunction(expected => document.querySelector('.visionary-workspace')?.dataset.appearance === expected, theme);
}

async function createProductSession(dark) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  const page = await context.newPage();
  await page.emulateMedia({ colorScheme: dark ? 'dark' : 'light', reducedMotion: 'reduce', forcedColors: 'none' });
  await loginViaUi(page, base, { email: accountEmail, password: process.env.QA_PASSWORD || QA_PASSWORD });
  await setTheme(page, dark ? 'dark' : 'light');
  return { context, page };
}

async function captureProduct({ name, width, dark = false, largeText = false, forcedColors = 'none', media = 'screen', keyboard = false, session }) {
  const context = session?.context ?? await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });
  const page = session?.page ?? await context.newPage();
  await page.setViewportSize({ width, height: 900 });
  await page.emulateMedia({ colorScheme: dark ? 'dark' : 'light', reducedMotion: 'reduce', forcedColors: 'none' });
  const errors = [];
  const onError = error => errors.push(error.message);
  page.on('pageerror', onError);
  if (!session) {
    await loginViaUi(page, base, { email: accountEmail, password: process.env.QA_PASSWORD || QA_PASSWORD });
    await setTheme(page, dark ? 'dark' : 'light');
  }
  await page.emulateMedia({ media, colorScheme: dark ? 'dark' : 'light', reducedMotion: 'reduce', forcedColors });
  await page.goto(`${base}/dashboard/home`, { waitUntil: 'domcontentloaded' });
  await page.locator('.v-home-priority').waitFor({ timeout: 45000 });
  await page.locator('.v-home-lesson-art svg').waitFor({ state: 'attached', timeout: 45000 });
  const identity = await liveIdentity(page);
  if (identity?.email !== accountEmail) results.defects.push(`${name}: expected ${accountEmail}, received ${identity?.email || 'unknown identity'}`);
  await page.waitForFunction(() => !/Checking where you left off|Checking your curriculum/.test(document.getElementById('main')?.innerText || ''), null, { timeout: 25000 });
  await page.evaluate(() => document.fonts?.ready);
  if (largeText) await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
  await page.waitForTimeout(350);
  const check = await page.evaluate(() => {
    const workspace = document.querySelector('.visionary-workspace');
    const hero = document.querySelector('.v-home-priority');
    const art = document.querySelector('.v-home-lesson-art');
    const svg = art?.querySelector('svg');
    const essential = svg?.querySelector('.v-art-essential');
    const style = art ? getComputedStyle(art) : null;
    const bounds = hero?.getBoundingClientRect();
    const svgBounds = svg?.getBoundingClientRect();
    const essentialBounds = essential?.getBoundingClientRect();
    const action = hero?.querySelector('.v-home-actions a, .v-home-actions button');
    const actionBounds = action?.getBoundingClientRect();
    const cropSafe = style?.display !== 'none' && svgBounds && essentialBounds
      ? essentialBounds.left >= svgBounds.left - 1 && essentialBounds.top >= svgBounds.top - 1
        && essentialBounds.right <= svgBounds.right + 1 && essentialBounds.bottom <= svgBounds.bottom + 1
      : null;
    return {
      title: hero?.querySelector('h2')?.textContent.trim() || '',
      art: svg?.dataset.art || null,
      subject: art?.dataset.subject || null,
      decorative: art?.getAttribute('aria-hidden') === 'true',
      artworkDisplay: style?.display || null,
      artworkWidth: art ? Math.round(art.getBoundingClientRect().width) : 0,
      artworkHeight: art ? Math.round(art.getBoundingClientRect().height) : 0,
      heroHeight: bounds ? Math.round(bounds.height) : 0,
      dark: workspace?.dataset.dark === 'true',
      appearance: workspace?.dataset.appearance || null,
      font: workspace ? getComputedStyle(workspace).fontFamily : '',
      overflow: document.documentElement.scrollWidth > innerWidth,
      mainOverflow: document.querySelector('main')?.scrollWidth > document.querySelector('main')?.clientWidth,
      animation: svg ? getComputedStyle(svg).animationName : null,
      transition: svg ? getComputedStyle(svg).transitionDuration : null,
      accent: style?.getPropertyValue('--art-accent').trim() || null,
      shadow: style?.getPropertyValue('--art-shadow-color').trim() || null,
      cropSafe,
      actionContained: bounds && actionBounds ? actionBounds.left >= bounds.left && actionBounds.right <= bounds.right + 1
        && actionBounds.top >= bounds.top && actionBounds.bottom <= bounds.bottom + 1 : null,
      subjectIcons: [...document.querySelectorAll('.v-home-subjects .v-subject-cover')].map(cover => ({
        subject: cover.dataset.subject,
        originalIcon: Boolean(cover.querySelector('svg.lucide')),
        lessonArtworkAbsent: !cover.querySelector('.v-learning-art'),
      })),
    };
  });
  if (check.overflow || check.mainOverflow) results.defects.push(`${name}: product overflow`);
  if (!check.art || !check.decorative) results.defects.push(`${name}: lesson artwork or decorative treatment missing`);
  if (expectedArt && check.art !== expectedArt) results.defects.push(`${name}: expected ${expectedArt} continuation, received ${check.art || 'unknown artwork'}`);
  if (check.dark !== dark || check.appearance !== (dark ? 'dark' : 'light')) results.defects.push(`${name}: saved appearance did not produce the requested theme`);
  if (check.artworkDisplay !== 'none' && check.artworkHeight < 280) results.defects.push(`${name}: visible artwork is undersized`);
  if (check.cropSafe === false) results.defects.push(`${name}: essential metaphor leaves the visible crop`);
  if (check.actionContained === false) results.defects.push(`${name}: primary action leaves the continuation card`);
  if (check.animation !== 'none' || check.transition !== '0s') results.defects.push(`${name}: artwork is not static under reduced motion`);
  if (!check.subjectIcons.every(icon => icon.originalIcon && icon.lessonArtworkAbsent)) results.defects.push(`${name}: compact SubjectCover icons changed`);
  if (forcedColors === 'active' && check.accent !== 'CanvasText') results.defects.push(`${name}: product token bypasses forced colors`);
  if (media === 'print' && check.shadow !== 'transparent') results.defects.push(`${name}: print retains a decorative shadow`);
  if (errors.length) results.defects.push(`${name}: ${errors.join('; ')}`);
  await page.screenshot({ path: path.join(evidence, `home-${name}.png`), fullPage: false });
  await page.locator('.v-home-priority').screenshot({ path: path.join(evidence, `continuation-${name}.png`) });
  if (keyboard) {
    const primary = page.locator('.v-home-priority .v-home-actions a');
    let focused = false;
    for (let index = 0; index < 40 && !focused; index += 1) {
      await page.keyboard.press('Tab');
      focused = await primary.evaluate(element => element === document.activeElement);
    }
    const focusVisible = focused && await primary.evaluate(element => element.matches(':focus-visible'));
    if (!focusVisible) results.defects.push(`${name}: keyboard did not reach a visible primary action`);
    await page.screenshot({ path: path.join(evidence, `keyboard-${name}.png`), fullPage: false });
    const href = await primary.getAttribute('href');
    await Promise.all([
      page.waitForURL(url => url.pathname === new URL(href, base).pathname, { timeout: 45000 }),
      primary.press('Enter'),
    ]);
    await page.locator('#main').waitFor({ timeout: 45000 });
    await page.screenshot({ path: path.join(evidence, `journey-${name}.png`), fullPage: false });
    check.keyboard = { focusVisible, href, destination: page.url() };
  }
  results.productSamples.push({
    name,
    width,
    dark,
    largeText,
    forcedColors,
    media,
    identity: identity ? { email: identity.email, role: identity.role, workspaceName: identity.workspaceName } : null,
    appearanceDriver: 'server-saved account theme selected through the real Settings UI',
    errors,
    ...check,
  });
  page.off('pageerror', onError);
  if (!session) await context.close();
}

const productPattern = process.env.ILLUSTRATION_PRODUCT_FILTER ? new RegExp(process.env.ILLUSTRATION_PRODUCT_FILTER) : null;
const productPlans = [
  ...[320, 390, 768, 1024, 1440].map(width => ({ name: `light-${width}`, width, dark: false, keyboard: width === 1440 })),
  { name: 'large-text-light-390', width: 390, dark: false, largeText: true },
  { name: 'forced-colors-light-1440', width: 1440, dark: false, forcedColors: 'active' },
  { name: 'print-light-1440', width: 1440, dark: false, media: 'print' },
  ...[320, 390, 768, 1024, 1440].map(width => ({ name: `dark-${width}`, width, dark: true })),
  { name: 'large-text-dark-390', width: 390, dark: true, largeText: true },
];

try {
  if (process.env.ILLUSTRATION_SKIP_SCENES !== 'true') {
    await captureScenes({ name: 'light-1440', width: 1440 });
    await captureScenes({ name: 'dark-1440', width: 1440, dark: true });
    await captureScenes({ name: 'light-390', width: 390 });
    await captureScenes({ name: 'dark-390', width: 390, dark: true });
    await captureScenes({ name: 'increased-contrast-light-1440', width: 1440, contrast: 'more' });
    await captureScenes({ name: 'forced-colors-1440', width: 1440, forcedColors: 'active' });
    await captureScenes({ name: 'print-light-1440', width: 1440, media: 'print' });
  }
  for (const dark of [false, true]) {
    const plans = productPlans.filter(plan => plan.dark === dark && (!productPattern || productPattern.test(plan.name)));
    if (!plans.length) continue;
    const session = await createProductSession(dark);
    for (const plan of plans) await captureProduct({ ...plan, session });
    await session.context.close();
  }
} catch (error) {
  results.defects.push(`review: ${error.stack || error}`);
} finally {
  if (originalTheme) {
    try {
      const context = await browser.newContext({ viewport: { width: 1024, height: 768 } });
      const page = await context.newPage();
      await loginViaUi(page, base, { email: accountEmail, password: process.env.QA_PASSWORD || QA_PASSWORD });
      await setTheme(page, originalTheme);
      results.appearanceRestoration = { restored: true, theme: originalTheme };
      await context.close();
    } catch (error) {
      results.appearanceRestoration = { restored: false, theme: originalTheme, error: String(error) };
      results.defects.push(`appearance restore: ${error}`);
    }
  }
  await browser.close();
  await new Promise(resolve => server.close(resolve));
  await vite.close();
}

await fs.writeFile(path.join(evidence, 'results.json'), JSON.stringify(results, null, 2) + '\n');
console.log(`Illustration review: ${results.sceneSamples.length} scene samples, ${results.productSamples.length} product samples, ${results.defects.length} defects.`);
for (const defect of results.defects) console.log(` - ${defect}`);
if (results.defects.length) process.exit(1);
