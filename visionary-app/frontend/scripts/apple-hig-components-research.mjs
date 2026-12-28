import { chromium } from 'playwright-core';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const frontendRoot = fileURLToPath(new URL('../', import.meta.url));
const output = path.resolve(frontendRoot, process.env.HIG_EVIDENCE_DIR || 'artifacts/apple-hig-components-20261213');
const indexOnly = process.argv.includes('--index-only');
const singlePage = process.env.HIG_SINGLE_URL ? {
  group: process.env.HIG_SINGLE_GROUP || 'Additional guidance',
  label: process.env.HIG_SINGLE_LABEL || 'Apple guidance',
  url: process.env.HIG_SINGLE_URL,
  order: Number(process.env.HIG_SINGLE_ORDER || 1),
} : null;
const sourceIndex = singlePage?.url || 'https://developer.apple.com/design/human-interface-guidelines/components';
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--no-proxy-server'] });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
const page = await context.newPage();
await fs.mkdir(output, { recursive: true });

async function open(url) {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.locator('main h1').waitFor({ timeout: 30000 });
  await page.evaluate(() => document.fonts?.ready).catch(() => {});
  // Founder-directed capture contract: allow the documentation and its media
  // a full minute to settle before inspecting or capturing any evidence.
  await page.waitForTimeout(60000);
}

async function prepareCapture() {
  await page.evaluate(async () => {
    const pause = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));
    const root = document.scrollingElement;
    const originalPosition = window.scrollY;
    const step = Math.max(window.innerHeight * 0.75, 400);
    for (let y = 0; y < root.scrollHeight; y += step) {
      window.scrollTo({ top: y, behavior: 'instant' });
      await pause(120);
    }
    window.scrollTo({ top: root.scrollHeight, behavior: 'instant' });
    await pause(500);
    await Promise.all([...document.images].map(async image => {
      if (!image.complete) {
        await new Promise(resolve => {
          image.addEventListener('load', resolve, { once: true });
          image.addEventListener('error', resolve, { once: true });
          setTimeout(resolve, 5000);
        });
      }
      await Promise.race([
        image.decode?.().catch(() => {}),
        pause(5000),
      ]);
    }));
    window.scrollTo({ top: originalPosition, behavior: 'instant' });
  });
  await page.waitForTimeout(500);
}

async function readPage() {
  return page.evaluate(() => {
    const main = document.querySelector('main');
    return {
      title: document.title,
      url: location.href,
      heading: main?.querySelector('h1')?.textContent?.trim() || null,
      guidance: main?.innerText?.trim() || '',
      links: [...(main?.querySelectorAll('a') || [])].map(link => ({
        label: link.textContent.trim().replace(/\s+/g, ' '),
        url: link.href,
      })),
    };
  });
}

try {
  if (indexOnly) {
    await open(sourceIndex);
    const index = await readPage();
    const categories = index.links.filter(link => [
      'content', 'layout-and-organization', 'menus-and-actions', 'navigation-and-search',
      'presentation', 'selection-and-input', 'status', 'system-experiences',
    ].some(slug => new URL(link.url).pathname === `/design/human-interface-guidelines/${slug}`));
    const result = { sourceIndex, categories: [] };
    for (const category of categories) {
      await open(category.url);
      const capture = await readPage();
      result.categories.push({ name: category.label, url: category.url, ...capture });
      console.log(`INDEX ${category.label}: ${capture.links.length} links`);
    }
    await fs.writeFile(path.join(output, 'index.json'), JSON.stringify(result, null, 2));
    console.log(`WROTE ${path.join(output, 'index.json')}`);
  } else {
    const pages = singlePage ? [singlePage] : await (async () => {
      const index = JSON.parse(await fs.readFile(path.join(output, 'index.json'), 'utf8'));
      const categoryUrls = new Set(index.categories.map(category => category.url));
      const seen = new Set();
      const catalog = [];
      for (const category of index.categories) {
        for (const link of category.links) {
          const url = new URL(link.url);
          url.hash = '';
          const value = url.href;
          if (!value.startsWith('https://developer.apple.com/design/human-interface-guidelines/')) continue;
          if (categoryUrls.has(value) || value === sourceIndex || seen.has(value)) continue;
          seen.add(value);
          catalog.push({ group: category.name, label: link.label, url: value });
        }
      }
      return catalog;
    })();
    const results = [];
    for (const [indexPosition, item] of pages.entries()) {
      const slug = new URL(item.url).pathname.split('/').filter(Boolean).at(-1);
      const order = singlePage?.order ?? indexPosition + 1;
      const directory = path.join(output, `${String(order).padStart(2, '0')}-${slug}`);
      await fs.mkdir(directory, { recursive: true });
      const result = { order, ...item };
      try {
        console.log(`OPEN ${result.order} ${item.url}`);
        await open(item.url);
        const capture = await readPage();
        console.log(`TEXT ${result.order} ${capture.heading}: ${capture.guidance.length} characters`);
        if (capture.guidance.length < 100) throw new Error(`Incomplete guidance: ${capture.guidance.length} characters`);
        Object.assign(result, capture, { textLength: capture.guidance.length });
        await fs.writeFile(path.join(directory, 'guidance.txt'), capture.guidance);
        for (const width of [1440, 390]) {
          console.log(`PREPARE ${result.order} ${width}px`);
          await page.setViewportSize({ width, height: 900 });
          await prepareCapture();
          console.log(`CAPTURE ${result.order} ${width}px`);
          await page.screenshot({ path: path.join(directory, `reference-${width}.png`), fullPage: true, timeout: 60000 });
          console.log(`CAPTURED ${result.order} ${width}px`);
        }
        console.log(`READ ${result.order}/${singlePage?.order ?? pages.length} ${capture.heading}: ${result.textLength} characters`);
      } catch (error) {
        result.error = String(error?.stack || error);
        console.error(`FAILED ${item.url}: ${result.error}`);
      }
      delete result.guidance;
      delete result.links;
      results.push(result);
      await fs.writeFile(path.join(output, 'capture-results.json'), JSON.stringify({ sourceIndex, total: pages.length, results }, null, 2));
      await fs.writeFile(path.join(directory, 'metadata.json'), JSON.stringify(result, null, 2));
    }
  }
} finally {
  await context.close();
  await browser.close();
}
