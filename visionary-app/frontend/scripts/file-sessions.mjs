import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { liveIdentity, loginViaUi } from './qa-session.mjs';

export function fileSessions({ evidence, report, password, browser, realm }) {
  async function capture(page, name) {
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: join(evidence, name) });
    report.screenshots.push(name);
  }
  async function workspace(page) {
    for (let attempt = 0; attempt < 48; attempt++) {
      const identity = await liveIdentity(page);
      if (identity?.personId && identity.workspaceId) return identity;
      await delay(250);
    }
    throw Error('A test account workspace did not become available.');
  }
  async function dismissIntro(page) {
    const close = page.getByRole('button', { name: 'Close introduction', exact: true });
    if (await close.waitFor({ timeout: 5000 }).then(() => true, () => false)) {
      await close.click();
      await close.waitFor({ state: 'hidden' });
    }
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
    if (roleLabel.includes('Teacher')) {
      await page.getByLabel('Your teaching context').selectOption('independent');
    } else if (roleLabel.includes('Organization')) {
      await page.getByLabel('Organization name').fill(name + ' Org');
      await page.getByLabel('Organization type').selectOption('training');
    }
    await page.getByRole('button', { name: 'Continue', exact: true }).last().click();
    const finish = page.getByRole('button', { name: 'Start using Visionary' });
    await finish.waitFor();
    await finish.click();
    await page.waitForURL(/\/dashboard\/home/);
    const identity = await workspace(page);
    await dismissIntro(page);
    return identity;
  }
  async function signIn(viewport, email, name) {
    const context = await browser.newContext({ viewport, reducedMotion: 'reduce', permissions: ['clipboard-read', 'clipboard-write'], hasTouch: true });
    const page = await context.newPage();
    page.setDefaultTimeout(30000);
    await loginViaUi(page, realm.base, { email, password });
    return { context, page, identity: await onboardStudent(page, name) };
  }
  async function signInRole(viewport, email, name, roleLabel) {
    const context = await browser.newContext({ viewport, reducedMotion: 'reduce', permissions: ['clipboard-read', 'clipboard-write'], hasTouch: true });
    const page = await context.newPage();
    page.setDefaultTimeout(30000);
    await loginViaUi(page, realm.base, { email, password });
    return { context, page, identity: await onboardRole(page, roleLabel, name) };
  }
  async function uploadFromMenu(page, file) {
    await page.locator('.files-new-button').click();
    const [picker] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.getByRole('menuitem', { name: 'Upload file', exact: true }).click(),
    ]);
    await picker.setFiles(file);
  }
  async function measureViewport(page) {
    return page.evaluate(() => {
      const main = document.querySelector('#main');
      const overflow = document.documentElement.scrollWidth > innerWidth + 1 || Boolean(main && main.scrollWidth > main.clientWidth + 1);
      const undersized = [...document.querySelectorAll('.v-files-page button, .v-files-page select, .v-files-page input:not([type=file]):not([type=checkbox]), .v-files-page a.v-product-action, .v-files-page label.files-check')]
        .filter(el => el.getClientRects().length && !el.closest('[aria-hidden="true"]'))
        .filter(el => { const rect = el.getBoundingClientRect(); return rect.width < 44 || rect.height < 44; })
        .map(el => (el.getAttribute('aria-label') || el.textContent || el.tagName).trim().slice(0, 48));
      return { overflow, undersized };
    });
  }
  return { capture, signIn, signInRole, uploadFromMenu, measureViewport, dismissIntro };
}
