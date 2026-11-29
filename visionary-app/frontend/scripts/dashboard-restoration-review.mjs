import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { getJourney } from '../src/services/journeys.ts';

// Point this at the built Vite preview. All account and workspace responses
// are disposable fixtures. This review makes no requests to hosted services.
const origin = new URL(process.env.DASHBOARD_REVIEW_ORIGIN || 'http://127.0.0.1:4173').origin;
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL || (process.platform === 'win32' ? 'msedge' : 'chromium'),
  headless: true,
});
const roles = {
  student: ['Choose something to understand', 'Explore learning', 'learn'],
  teacher: ['Prepare your next lesson', 'Open lesson preparation', 'prepare'],
  parent: ['Connect before viewing progress', 'Review family connections', 'child'],
  professional: ['Give your next skill a clear purpose', 'Explore career goals', 'career'],
  organization: ['Bring your people together', 'Open organization setup', 'cohorts'],
};

async function review(role, width) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });
  try {
    const holder = { id: 'fixture_' + role, email: role + '@example.test', full_name: 'Review Account',
      identity: role, age_band: 'adult', onboarding_complete: true, getting_started_complete: false,
      auth_source: 'firebase', preferred_language: 'English' };
    const workspace = { id: 'workspace_' + role, name: role, role: 'OWNER', isPersonal: true };
    let introductions = 0;
    const deniedStorage = [];
    await context.exposeFunction('reportWorkspaceStorage', name => deniedStorage.push(name));
    await context.addInitScript(() => {
      for (const method of ['getItem','setItem','removeItem','clear','key']) {
        Storage.prototype[method] = function() {
          window.reportWorkspaceStorage(method);
          throw new Error('Unexpected browser storage access');
        };
      }
    });
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (!url.pathname.startsWith('/api/')) return route.continue();
      if (url.pathname === '/api/auth/onboarding/introduction' && route.request().method() === 'POST') {
        introductions++;
        holder.getting_started_complete = true;
        return route.fulfill({ json: holder });
      }
      const responses = {
        '/api/auth/me': holder,
        '/api/auth/csrf': { token: 'fixture-csrf' },
        '/api/overview/workspaces': { items: [workspace], hasMore: false, nextCursor: null },
        '/api/account/learning/sessions': {version: 1, uid: holder.id, items: [], nextCursor: null},
      };
      const payload = responses[url.pathname];
      return route.fulfill({ status: payload ? 200 : 503, json: payload || { message: 'Unavailable' } });
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    async function open(route, heading) {
      await page.goto(origin + '/dashboard/' + route);
      await page.getByRole('heading', { name: heading, exact: true }).first().waitFor();
      assert.equal(await page.getByRole('heading', { name: 'Something went wrong' }).count(), 0);
    }
    const [priority, firstStep, destination] = roles[role];
    await page.goto(origin + '/dashboard/home');
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Continue' }).click();
    assert.equal(await dialog.getByRole('link', { name: firstStep }).getAttribute('href'), '/dashboard/' + destination);
    await dialog.getByRole('link', { name: firstStep }).click();
    await page.waitForURL('**/dashboard/' + destination);
    assert.equal(introductions, 1);
    await page.goBack();
    await page.getByRole('heading', { name: priority, exact: true }).waitFor();
    assert.equal(await page.getByRole('dialog').count(), 0);
    await page.getByRole('button', { name: 'Show getting started' }).click();
    await dialog.getByRole('button', { name: 'Continue' }).click();
    await dialog.getByRole('button', { name: 'Continue' }).click();
    await dialog.getByText('Your account setup is saved online.').waitFor();
    await dialog.getByRole('button', { name: 'Start exploring' }).click();
    if (role === 'student') {
      for (const [language, locale, title, action, back, subject] of [
        ['English', 'en', 'Make sense of fractions', 'Open example lesson', 'Back to learning outline', 'Mathematics'],
        ['Hindi', 'hi', 'भिन्न को समझें', 'उदाहरण पाठ खोलें', 'अध्ययन रूपरेखा पर लौटें', 'गणित'],
        ['Bengali', 'bn', 'ভগ্নাংশ বুঝুন', 'নমুনা পাঠটি খুলুন', 'শেখার রূপরেখায় ফিরুন', 'গণিত'],
      ]) {
        holder.preferred_language = language;
        await page.goto(origin + '/dashboard/learn');
        const learn = page.locator('.v-learn-page[lang="' + locale + '"]');
        const start = learn.getByRole('button', {name: action, exact: true});
        await start.waitFor();
        assert.equal(await learn.locator('input:disabled,button:disabled').count(), 0);
        assert.equal(await start.evaluate(el => el.classList.contains('primary')), true);
        await learn.getByText(subject, {exact: false}).first().waitFor();
        await start.focus();
        await start.press('Enter');
        await page.waitForFunction(expected => document.activeElement?.tagName === 'H2'
          && document.activeElement.textContent === expected, title);
        assert.equal(await learn.getByRole('heading', {name: title, exact: true}).count(), 1);
        const lesson = getJourney('fractions', locale);
        assert.equal(await learn.getByText(lesson.exploration, {exact: true}).count(), 1);
        assert.equal(await learn.getByText(lesson.explanation, {exact: true}).count(), 1);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
        const close = learn.getByRole('button', {name: back, exact: true});
        await close.press('Enter');
        await page.waitForFunction(expected => document.activeElement?.textContent === expected, action);
        await start.click();
        await page.reload();
        await start.waitFor();
        assert.equal(await close.count(), 0);
      }
      holder.preferred_language = 'English';
      await open('practice', 'Your next practice');
      await open('build', 'Build something of your own');
      await page.getByRole('button', {name:'View project editor'}).click();
      assert.equal(await page.getByLabel('Your working document').isDisabled(), true);
      await open('explore?legacy=1', 'Small change. Another dimension.');
      await page.getByRole('slider', {name:/Side length/}).focus();
      await page.keyboard.press('ArrowRight');
      await page.getByText('4 × 4 × 4 = 64').waitFor();
      await page.getByRole('button', {name:'Reset view'}).click();
      await page.getByText('3 × 3 × 3 = 27').waitFor();
    }
    assert.deepEqual(errors, []);
    assert.deepEqual(deniedStorage, []);
    console.log(role, width, 'passed');
  } finally { await context.close(); }
}
try {
  for (const width of [1440,390]) {
    for (const role of Object.keys(roles)) await review(role, width);
  }
} finally { await browser.close(); }
