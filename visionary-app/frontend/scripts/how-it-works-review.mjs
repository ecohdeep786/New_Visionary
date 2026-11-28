import assert from 'node:assert/strict';
import { chromium, firefox, webkit } from 'playwright-core';

const origin = process.env.REVIEW_URL || 'http://localhost:4173';
const engine = process.env.REVIEW_BROWSER || 'chromium';
const browsers = { chromium, firefox, webkit };
assert.ok(Object.hasOwn(browsers, engine), 'Select chromium, firefox or webkit');
const options = engine === 'chromium' && process.platform === 'win32' ? { channel: 'msedge' } : {};
const browser = await browsers[engine].launch(options);
const route = new URL('/how-it-works', origin).href;
const audiences = ['student', 'teacher', 'parent', 'professional', 'organization'];
const errors = [];

async function checkLayout(width, height) {
  const page = await browser.newPage({
    viewport: { width, height }, hasTouch: width <= 390, reducedMotion: 'reduce',
  });
  try {
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(route);
    const main = page.getByRole('main');
    await main.getByRole('heading', { level: 1 }).waitFor();
    await page.evaluate(() => document.fonts.ready);
    await main.getByRole('link', { name: 'Follow the example' }).click();
    await page.waitForURL(route + '#learning-loop');
    const group = main.getByRole('group', { name: 'Choose a stage of the floor plan example' });
    await group.getByRole('radio', { name: 'Learn', exact: true }).focus();
    for (const [label, heading] of [
      ['Ask', 'Why divide by 50?'], ['Practise', 'Draw the next wall.'], ['Build', 'Give the desk a place.'],
    ]) {
      await page.keyboard.press('ArrowRight');
      assert.ok(await group.getByRole('radio', { name: label }).isChecked());
      await main.getByRole('heading', { name: heading }).waitFor();
    }
    const diagram = main.getByRole('figure');
    assert.match(await diagram.innerText(), /1.2 m desk/);
    for (const label of await group.locator('label').all()) {
      const box = await label.boundingBox();
      assert.ok(box.width >= 44 && box.height >= 44, 'Stage has a 44px target');
    }
    if (width <= 390) {
      await group.getByText('Learn', { exact: true }).tap();
      assert.ok(await group.getByRole('radio', { name: 'Learn' }).isChecked());
    }
    const directory = main.getByRole('region', { name: 'Where would you start?' });
    const destinations = await directory.getByRole('link').evaluateAll(links => links.map(link => link.pathname));
    assert.deepEqual(destinations, audiences.map(role => '/' + role));
    const account = main.getByRole('link', { name: 'Create an account', exact: true });
    assert.equal(await account.getAttribute('href'), '/register');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    if (width === 390 || width === 1440) {
      for (const slug of audiences) {
        await directory.locator('a[href="/' + slug + '"]').click();
        await page.waitForURL(new URL('/' + slug, route).href);
        await page.getByRole('main').getByRole('heading', { level: 1 }).first().waitFor();
        await page.goBack();
        await directory.waitFor();
      }
      await main.getByRole('link', { name: 'See pricing', exact: true }).click();
      await page.waitForURL(new URL('/pricing', route).href);
      await page.goBack();
      await account.click();
      await page.getByRole('button', { name: 'Continue with Email' }).waitFor();
    }
  } finally {
    await page.close();
  }
}

try {
  // 640 × 400 and 320 × 200 cover the reflow of a 1280 × 800 window at 200% and 400%.
  for (const [width, height] of [[320, 568], [390, 844], [640, 400], [320, 200], [768, 1024],
    [844, 390], [1024, 768], [1100, 820], [1440, 900]]) {
    await checkLayout(width, height);
  }
  assert.deepEqual(errors, []);
  console.log('Passed the floor-plan, audience, registration, pricing and reflow checks in ' + engine + '.');
} finally {
  await browser.close();
}
