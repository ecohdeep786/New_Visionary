import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loginViaUi, liveIdentity } from './qa-session.mjs';

const frontendRoot = fileURLToPath(new URL('../', import.meta.url));
const output = path.resolve(frontendRoot, process.env.ARTWORK_EVIDENCE_DIR || 'artifacts/learning-artwork-20261218');
const base = process.env.ARTWORK_REVIEW_URL || 'http://student.localhost:5197';
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--no-proxy-server'] });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
const page = await context.newPage();
const errors = [];
const results = [];
page.on('pageerror', error => errors.push(String(error)));

async function openHome() {
  await page.goto(`${base}/dashboard/home`, { waitUntil: 'domcontentloaded' });
  await page.locator('.v-home-priority').waitFor();
  await page.locator('.v-subject-card').first().waitFor({ timeout: 25000 });
  await page.waitForFunction(() => !/Checking where you left off|Checking your curriculum/.test(document.getElementById('main')?.innerText || ''),
    null, { timeout: 25000 });
  await page.evaluate(() => document.fonts?.ready);
  await page.waitForTimeout(350);
}

try {
  await fs.mkdir(output, { recursive: true });
  await loginViaUi(page, base, { debug: true });
  const identity = await liveIdentity(page);

  for (const colorScheme of ['light', 'dark']) {
    for (const width of [1440, 768, 390, 320]) {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce', forcedColors: 'none' });
      await page.setViewportSize({ width, height: 900 });
      await openHome();
      const sample = await page.evaluate(() => {
        const hero = document.querySelector('.v-home-priority');
        const artwork = hero?.querySelector('.v-learning-artwork');
        const svg = artwork?.querySelector('.v-learning-art');
        const main = document.getElementById('main');
        const subjects = [...document.querySelectorAll('.v-home-subjects .v-subject-cover')].map(cover => ({
          subject: cover.getAttribute('data-subject'),
          color: cover.getAttribute('data-color'),
          originalIcon: Boolean(cover.querySelector('svg.lucide')),
          newArtworkAbsent: !cover.querySelector('.v-learning-art'),
          hidden: cover.getAttribute('aria-hidden'),
        }));
        const rect = element => {
          if (!element) return null;
          const box = element.getBoundingClientRect();
          return { x: Math.round(box.x), y: Math.round(box.y), width: Math.round(box.width), height: Math.round(box.height) };
        };
        return {
          title: hero?.querySelector('h2')?.textContent?.trim() || null,
          lesson: artwork?.getAttribute('data-lesson') || null,
          subject: artwork?.getAttribute('data-subject') || null,
          artworkHidden: artwork?.getAttribute('aria-hidden') || null,
          artworkVisible: Boolean(artwork?.offsetParent),
          artworkRect: rect(artwork),
          heroRect: rect(hero),
          artworkKind: svg?.getAttribute('data-art') || null,
          numbers: svg ? [...svg.querySelectorAll('.v-art-number-root text, .v-art-number-node text')].map(text => text.textContent) : [],
          animationName: artwork ? getComputedStyle(artwork).animationName : null,
          transitionDuration: artwork ? getComputedStyle(artwork).transitionDuration : null,
          productFont: main ? getComputedStyle(main).fontFamily : null,
          artworkFont: artwork ? getComputedStyle(artwork).fontFamily : null,
          documentOverflow: document.documentElement.scrollWidth > innerWidth,
          subjects,
        };
      });
      assert.equal(sample.title, 'Fundamental Theorem of Arithmetic');
      assert.equal(sample.lesson, 'arithmetic');
      assert.equal(sample.subject, 'mathematics');
      assert.equal(sample.artworkHidden, 'true');
      assert.equal(sample.documentOverflow, false, `${colorScheme}/${width} has no horizontal overflow`);
      assert.equal(sample.productFont, sample.artworkFont, `${colorScheme}/${width} preserves the product font`);
      assert.deepEqual(sample.subjects.map(subject => subject.subject), ['mathematics', 'science', 'social-science']);
      assert.ok(sample.subjects.every(subject => subject.originalIcon && subject.newArtworkAbsent && subject.hidden === 'true'),
        `${colorScheme}/${width} retains the original subject icons`);
      if (width >= 768) {
        assert.equal(sample.artworkVisible, true, `${colorScheme}/${width} lesson artwork is visible`);
        assert.equal(sample.artworkKind, 'arithmetic');
        assert.deepEqual(sample.numbers, ['12', '2', '6', '2', '3']);
        assert.ok(sample.artworkRect.width > 180 && sample.artworkRect.height >= 320);
        assert.ok(sample.artworkRect.x >= sample.heroRect.x && sample.artworkRect.x + sample.artworkRect.width <= sample.heroRect.x + sample.heroRect.width + 1);
        await page.locator('.v-home-priority').screenshot({ path: path.join(output, `lesson-${colorScheme}-${width}.png`) });
      }
      await page.screenshot({ path: path.join(output, `home-${colorScheme}-${width}.png`), fullPage: false });
      results.push({ identity, colorScheme, width, ...sample });
    }
  }

  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce', forcedColors: 'active' });
  await page.setViewportSize({ width: 1440, height: 900 });
  await openHome();
  const forcedColors = await page.evaluate(() => {
    const artwork = document.querySelector('.v-learning-artwork');
    const prime = artwork?.querySelector('.v-art-accent');
    const number = artwork?.querySelector('.v-art-number-node text');
    return {
      border: artwork ? getComputedStyle(artwork).borderTopStyle : null,
      primeFill: prime ? getComputedStyle(prime).fill : null,
      numberFill: number ? getComputedStyle(number).fill : null,
      constructionHidden: artwork ? getComputedStyle(artwork.querySelector('.v-art-construction')).display === 'none' : false,
    };
  });
  assert.equal(forcedColors.border, 'solid');
  assert.equal(forcedColors.constructionHidden, true);
  await page.locator('.v-home-priority').screenshot({ path: path.join(output, 'lesson-forced-colors-1440.png') });
  assert.deepEqual(errors, [], 'No browser runtime errors during the artwork review');
  await fs.writeFile(path.join(output, 'results.json'), JSON.stringify({ identity, samples: results, forcedColors, errors }, null, 2));
  console.log(JSON.stringify({ output, identity, samples: results.length, forcedColors, errors }, null, 2));
} finally {
  await browser.close();
}
