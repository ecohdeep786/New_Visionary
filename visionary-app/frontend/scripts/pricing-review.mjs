import assert from 'node:assert/strict';
import { chromium, firefox, webkit } from 'playwright-core';

const engine = process.env.REVIEW_BROWSER || 'chromium';
const origin = process.env.REVIEW_URL || 'http://localhost:4173';
const type = { chromium, firefox, webkit }[engine];
assert.ok(type, 'Select chromium, firefox or webkit');
const browser = await type.launch(engine === 'chromium' && process.platform === 'win32' ? { channel: 'msedge' } : {});
const route = new URL('/pricing', origin).href;
const pageErrors = [];

async function checkText(page, width, scale) {
  await page.evaluate(async size => {
    document.documentElement.style.fontSize = size;
    await document.fonts.ready;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  }, scale);
  const overflow = await page.locator('main').evaluate(main => {
    const walker = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
    const failures = [];
    while (walker.nextNode()) {
      const node = walker.currentNode, el = node.parentElement;
      if (!node.textContent.trim() || getComputedStyle(el).visibility !== 'visible' || el.closest('.sr-only')) continue;
      if (el.closest('details:not([open])') && !el.closest('summary')) continue;
      let left = 0, right = document.documentElement.clientWidth;
      for (let parent = el; parent && parent !== main; parent = parent.parentElement) {
        if (!['hidden','clip','scroll','auto'].includes(getComputedStyle(parent).overflowX)) continue;
        const rect = parent.getBoundingClientRect();
        left = Math.max(left, rect.left); right = Math.min(right, rect.right);
      }
      const range = document.createRange();
      range.selectNodeContents(node);
      if ([...range.getClientRects()].some(r => r.width > 0 && (r.left < left - 1 || r.right > right + 1))) failures.push(node.textContent.trim());
    }
    return failures;
  });
  assert.deepEqual(overflow, [], width + 'px at ' + scale);
}

async function checkLayout(width, height) {
  const page = await browser.newPage({ viewport: {width, height}, reducedMotion: 'reduce', hasTouch: width <= 430 });
  try {
    page.on('pageerror', err => pageErrors.push(err.message));
    await page.goto(route);
    const main = page.getByRole('main');
    const heading = main.getByRole('heading', {level: 1});
    assert.equal(await heading.innerText(), 'Start with a free account.');
    assert.ok(await heading.evaluate(h => parseFloat(getComputedStyle(h).fontSize) >= 40), 'Heading hierarchy at ' + width);
    assert.equal(await main.getByRole('link', {name:'Create a free account'}).getAttribute('href'), '/register');
    await main.getByRole('link', {name:'Compare plans'}).click();
    await page.waitForURL(route + '#plan-previews');
    const monthly = main.getByRole('radio', {name:'Monthly'});
    const annual = main.getByRole('radio', {name:'Annual'});
    assert.equal(await monthly.isChecked(), true);
    assert.deepEqual(await main.locator('.pricing-amount strong').allTextContents(), ['₹299','₹499']);
    await monthly.focus();
    await page.keyboard.press('ArrowRight');
    assert.equal(await annual.isChecked(), true);
    assert.deepEqual(await main.locator('.pricing-amount strong').allTextContents(), ['₹2,990','₹4,990']);
    assert.deepEqual(await main.locator('.pricing-amount span').allTextContents(), ['per year','per year']);
    const faqs = main.locator('.landing-faq button');
    for (const faq of await faqs.all()) {
      await faq.click();
      assert.equal(await faq.getAttribute('aria-expanded'), 'true');
      const id = await faq.getAttribute('aria-controls');
      const answer = page.locator('[id="' + id + '"] p');
      await answer.waitFor({ state: 'visible' });
      assert.ok((await answer.innerText()).length > 20);
    }
    await main.locator('summary').first().focus();
    await page.keyboard.press('Enter');
    const first = main.getByRole('article', {name:'Personal'});
    const account = first.getByRole('link', {name:'Review Personal in your account'});
    const retry = first.getByRole('button', {name:'Check again'});
    await account.or(retry).waitFor({timeout:15000});
    if (await retry.isVisible()) {
      assert.match(await first.getByRole('status').innerText(), /billing is currently unavailable/);
      const request = page.waitForResponse(res => res.url().endsWith('/api/billing/catalog'));
      await retry.click();
      await request;
      await account.or(retry).waitFor({timeout:15000});
    } else {
      assert.equal(await account.getAttribute('href'), '/dashboard/subscription?plan=personal&billing=annual');
    }
    await checkText(page, width, '100%');
    await checkText(page, width, '200%');
    if ([390,1440].includes(width)) {
      await page.evaluate(() => document.documentElement.style.removeProperty('font-size'));
      const paths = await main.getByRole('navigation', {name:'Visionary by audience'}).getByRole('link').evaluateAll(links => links.map(link => link.pathname));
      assert.deepEqual(paths, ['/student','/teacher','/parent','/professional','/organization']);
      for (const path of paths) {
        await main.locator('a[href="' + path + '"]').click();
        await page.waitForURL(new URL(path, origin).href);
        await page.getByRole('heading',{level:1}).first().waitFor();
        await page.goBack();
      }
      await main.getByRole('link', {name:'Discuss your organization'}).click();
      await page.waitForURL('**/contact#organization-enquiries');
      const target = page.locator('#organization-enquiries');
      await target.waitFor();
      assert.match(await target.innerText(), /organization/i);
    }
    console.log('PASS', engine, width + '×' + height, 'default and 200%');
  } finally { await page.close(); }
}

// A controlled catalog response exercises the available branch without contacting a payment provider.
async function checkConfiguredHandoff() {
  const page = await browser.newPage();
  try {
    await page.route('**/api/billing/catalog', route => route.fulfill({ json: {
      mode: 'test', currency: 'INR', version: 'browser-contract',
      plans: [{ id: 'personal', monthly: 29900, annual: 299000 }, { id: 'family', monthly: 49900, annual: 499000 }],
    } }));
    await page.goto(route);
    await page.getByRole('radio', {name:'Monthly'}).focus();
    await page.keyboard.press('ArrowRight');
    const family = page.getByRole('article', {name:'Family'});
    await family.locator('summary').click();
    const link = family.getByRole('link', {name:'Review Family in your account'});
    const billing = '/dashboard/subscription?plan=family&billing=annual';
    assert.equal(await link.getAttribute('href'), billing);
    await link.click();
    await page.waitForURL('**/login?**');
    assert.equal(new URL(page.url()).searchParams.get('returnTo'), billing);
    await page.getByText(/review Family with annual billing/i).waitFor();
    console.log('PASS', engine, 'controlled catalog: Family annual selection reaches sign-in');
  } finally { await page.close(); }
}

try {
  for (const [w,h] of [[320,667],[360,740],[390,844],[430,932],[768,1024],[844,390],[1024,768],[1280,800],[1440,900],[1920,1080],[2560,1440]]) {
    await checkLayout(w,h);
  }
  await checkConfiguredHandoff();
  assert.deepEqual(pageErrors, []);
} finally { await browser.close(); }
