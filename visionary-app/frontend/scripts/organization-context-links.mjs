import assert from 'node:assert/strict';
import { chromium, firefox, webkit } from 'playwright-core';

const origin = process.env.REVIEW_URL || 'http://localhost:4173';
const engine = process.env.REVIEW_BROWSER || 'chromium';
const browsers = { chromium, firefox, webkit };
const browser = await browsers[engine].launch(
  engine === 'chromium' && process.platform === 'win32' ? { channel: 'msedge' } : {},
);
const stories = {
  schools: 'Schools',
  colleges: 'Colleges and universities',
  coaching: 'Coaching',
  workplace: 'Workplace learning',
};
const sizes = [
  [320,667], [360,740], [390,844], [430,932], [768,1024], [844,390],
  [1024,768], [1280,800], [1440,900], [1920,1080], [2560,1440],
];

async function expectStory(page, id) {
  await page.waitForFunction(({ id, title }) => {
    const button = document.getElementById(id);
    if (!button || document.activeElement !== button) return false;
    const rect = button.getBoundingClientRect();
    const group = button.closest('[aria-roledescription="carousel"]');
    const gutter = parseFloat(getComputedStyle(group).paddingLeft);
    const current = group.parentElement.querySelector('[aria-live]');
    return current.textContent.startsWith(title + '.') && rect.top >= 48 &&
      rect.top < innerHeight && Math.abs(rect.left - gutter) <= 2 && rect.right <= innerWidth + 1;
  }, { id, title: stories[id] });
  assert.equal(await page.getByRole('dialog').count(), 0);
}

try {
  for (const [width, height] of sizes) {
    const page = await browser.newPage({
      viewport: { width, height }, hasTouch: width <= 430, reducedMotion: 'reduce',
    });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    try {
      for (const id of Object.keys(stories)) {
        await page.goto(new URL('/organization#' + id, origin).href);
        await expectStory(page, id);
      }
      await page.goBack();
      await expectStory(page, 'coaching');
      await page.goForward();
      await expectStory(page, 'workplace');
      await page.reload();
      await expectStory(page, 'workplace');
      await page.keyboard.press('Enter');
      const dialog = page.getByRole('dialog');
      await dialog.getByText('Visionary for Workplace learning', { exact: true }).waitFor();
      await page.keyboard.press('Escape');
      await expectStory(page, 'workplace');
      if (width === 1440) {
        await page.goto(new URL('/how-it-works', origin).href);
        await page.locator('a[aria-controls="mega-org"]').hover();
        await page.locator('#mega-org a[href="/organization#colleges"]').click();
        await expectStory(page, 'colleges');
        await page.getByRole('button', { name: 'Next Organization contexts' }).click();
        await page.locator('a[aria-controls="mega-org"]').hover();
        await page.locator('#mega-org a[href="/organization#colleges"]').click();
        await expectStory(page, 'colleges');
      }
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      assert.deepEqual(errors, []);
      console.log('PASS', engine, width + '×' + height, 'links, history, focus and keyboard story');
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
}
