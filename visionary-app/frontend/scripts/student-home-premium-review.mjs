import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loginViaUi, liveIdentity } from './qa-session.mjs';

const frontendRoot = fileURLToPath(new URL('../', import.meta.url));
const output = path.resolve(frontendRoot, process.env.HOME_EVIDENCE_DIR || 'artifacts/student-home-premium-20261213');
const base = process.env.HOME_REVIEW_URL || 'http://127.0.0.1:5197';
const referencesOnly = process.argv.includes('--references');
const phase = process.argv.find(argument => argument.startsWith('--phase='))?.split('=')[1] || 'before';
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--no-proxy-server'] });

const references = [
  ['apple-education', 'https://www.apple.com/in/education/'],
  ['apple-iphone', 'https://www.apple.com/iphone/'],
  ['apple-hig-layout', 'https://developer.apple.com/design/human-interface-guidelines/layout'],
  ['apple-hig-typography', 'https://developer.apple.com/design/human-interface-guidelines/typography'],
  ['apple-hig-buttons', 'https://developer.apple.com/design/human-interface-guidelines/buttons'],
  ['apple-hig-accessibility', 'https://developer.apple.com/design/human-interface-guidelines/accessibility'],
  ['apple-deep-icons', 'https://developer.apple.com/design/human-interface-guidelines/icons'],
  ['apple-deep-sf-symbols', 'https://developer.apple.com/design/human-interface-guidelines/sf-symbols'],
  ['apple-deep-images', 'https://developer.apple.com/design/human-interface-guidelines/images'],
  ['apple-deep-color', 'https://developer.apple.com/design/human-interface-guidelines/color'],
  ['apple-deep-materials', 'https://developer.apple.com/design/human-interface-guidelines/materials'],
  ['apple-deep-tab-bars', 'https://developer.apple.com/design/human-interface-guidelines/tab-bars'],
  ['apple-deep-sidebars', 'https://developer.apple.com/design/human-interface-guidelines/sidebars'],
  ['apple-schoolwork-student', 'https://support.apple.com/guide/schoolwork-student/welcome/ios'],
  ['google-classroom-home', 'https://support.google.com/edu/classroom/answer/17231999'],
  ['material-lists', 'https://m3.material.io/components/lists/overview'],
  ['material-typography', 'https://m3.material.io/styles/typography/overview'],
  ['material-canonical-layouts', 'https://m3.material.io/foundations/layout/canonical-layouts/overview'],
].filter(([name]) => !process.env.HOME_REFERENCE_FILTER || name.includes(process.env.HOME_REFERENCE_FILTER));

async function settle(page) {
  await page.evaluate(() => document.fonts?.ready).catch(() => {});
  await page.waitForTimeout(1200);
}

async function waitForHomeContent(page, timeout = 20000) {
  await page.waitForFunction(() => {
    const main = document.getElementById('main');
    if (!main || !document.querySelector('.v-home-priority')) return false;
    const copy = main.innerText || '';
    return !/Checking your (classes|curriculum|saved sessions)|Checking where you left off|Checking classwork/.test(copy);
  }, null, { timeout }).catch(() => {});
  await page.waitForTimeout(150);
}

async function classRowsReady(page, attempts = 3) {
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    await page.goto(`${base}/dashboard/home`, { waitUntil: 'domcontentloaded' });
    await page.locator('.v-home-priority').waitFor();
    await settle(page);
    await page.waitForFunction(() => document.querySelector('.v-home-class-row')
      || /couldn.t load your classes/i.test(document.getElementById('main')?.innerText || ''),
    null, { timeout: 25000 }).catch(() => {});
    if (await page.locator('.v-home-class-row').count()) {
      await waitForHomeContent(page, 20000);
      return { ready: true, attempts: attempt };
    }
    await page.waitForTimeout(1200);
  }
  return { ready: false, attempts };
}

async function retryReadAndWait(page, { section, urlPattern, readySelector }) {
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const responseWait = page.waitForResponse(response => urlPattern.test(response.url()), { timeout: 25000 }).catch(() => null);
    await page.locator(section).getByRole('button', { name: 'Try again' }).click();
    const response = await responseWait;
    if (response?.status() === 429 && attempt === 1) {
      /* These APIs enforce a real per-account read budget. Honor its reset
       * window and use the product's own retry action once more. */
      await page.waitForTimeout(61_000);
      continue;
    }
    if (response?.status() === 503 && attempt === 1) {
      /* A transient service failure gets one explicit user-driven retry; it is
       * never hidden or converted into a successful read. */
      await page.waitForTimeout(1000);
      continue;
    }
    await page.locator(readySelector).first().waitFor({ timeout: 25000 });
    return response?.status() ?? null;
  }
  return null;
}

async function openSettings(page) {
  await page.goto(`${base}/dashboard/settings`, { waitUntil: 'domcontentloaded' });
  const select = page.locator('#settings-interface-language');
  await select.waitFor({ state: 'visible', timeout: 25000 });
  await page.waitForFunction(() => {
    const sel = document.querySelector('#settings-interface-language');
    return sel && !sel.disabled;
  }, null, { timeout: 25000 });
  return select;
}

async function changeLocale(page, code) {
  const select = await openSettings(page);
  const current = await select.inputValue();
  if (current === code) return false;
  await select.selectOption(code);
  await page.waitForFunction(expected => {
    const sel = document.querySelector('#settings-interface-language');
    return sel && !sel.disabled && sel.value === expected;
  }, code, { timeout: 30000 });
  await page.waitForTimeout(350);
  await page.reload({ waitUntil: 'domcontentloaded' });
  const persisted = page.locator('#settings-interface-language');
  await persisted.waitFor({ state: 'visible', timeout: 25000 });
  await page.waitForFunction(expected => {
    const sel = document.querySelector('#settings-interface-language');
    return sel && !sel.disabled && sel.value === expected;
  }, code, { timeout: 25000 });
  assert.equal(await persisted.inputValue(), code, `locale ${code} persisted on the account`);
  return true;
}

async function settleLocalizedHome(page) {
  await page.goto(`${base}/dashboard/home`, { waitUntil: 'domcontentloaded' });
  await page.locator('.v-home-priority').waitFor();
  await page.locator('.v-home-priority .v-home-priority-label').waitFor();
  await page.locator('.v-subject-card').first().waitFor({ timeout: 25000 });
  await page.locator('.v-home-classes').waitFor();
  await page.waitForFunction(() => {
    const classes = document.querySelector('.v-home-classes');
    return Boolean(classes && (classes.querySelector('.v-home-class-row') || classes.querySelector('[role="alert"]')));
  }, null, { timeout: 25000 }).catch(() => {});
  await page.locator('.v-home-recent-list .v-home-row').first().waitFor({ timeout: 12000 }).catch(() => {});
  await page.waitForFunction(() => {
    const statuses = [...document.querySelectorAll('.v-home-class-row [role="status"]')].map(element => element.textContent || '');
    return statuses.length === 0;
  }, null, { timeout: 12000 }).catch(() => {});
  await page.waitForTimeout(400);
}

async function motionDurations(page) {
  return page.evaluate(() => {
    const read = selector => {
      const element = document.querySelector(selector);
      return element ? getComputedStyle(element).transitionDuration : null;
    };
    return {
      row: read('.v-home-recent-list .v-home-row'),
      classRow: read('.v-home-class-row'),
      subject: read('.v-subject-card'),
      primary: read('.v-home-priority .primary'),
    };
  });
}

const durationSeconds = value => String(value || '0s').split(',').map(part => Number.parseFloat(part) || 0);

async function captureReferences() {
  const results = [];
  for (const [name, url] of references) {
    for (const width of [390, 1440]) {
      const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });
      const page = await context.newPage();
      const result = { name, requestedUrl: url, width };
      try {
        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
        await settle(page);
        Object.assign(result, await page.evaluate(() => {
          const main = document.querySelector('main') || document.querySelector('[role="main"]');
          const firstHeading = main?.querySelector('h1') || document.querySelector('main h1, [role="main"] h1, h1');
          const style = firstHeading ? getComputedStyle(firstHeading) : null;
          const body = getComputedStyle(document.body);
          const schoolworkLinks = name === 'apple-schoolwork-student' ? [...document.querySelectorAll('a')]
            .filter(link => /due next|done/i.test(link.textContent || ''))
            .map(link => ({ label: link.textContent.trim().replace(/\s+/g, ' '), href: link.href })).slice(0, 12) : undefined;
          return {
            title: document.title,
            url: location.href,
            heading: firstHeading?.textContent?.trim().replace(/\s+/g, ' ').slice(0, 240) || null,
            headingStyle: style ? { fontSize: style.fontSize, lineHeight: style.lineHeight, fontWeight: style.fontWeight, letterSpacing: style.letterSpacing } : null,
            bodyStyle: { background: body.backgroundColor, color: body.color, fontFamily: body.fontFamily },
            guidanceLength: main?.innerText?.length ?? 0,
            guidanceExcerpt: main?.innerText?.replace(/\s+/g, ' ').trim().slice(0, 50000) || null,
            schoolworkLinks,
          };
        }));
        await fs.mkdir(path.join(output, 'reference'), { recursive: true });
        await page.screenshot({ path: path.join(output, 'reference', `${name}-${width}.png`), fullPage: false });
      } catch (error) {
        result.error = String(error).slice(0, 500);
      }
      results.push(result);
      await context.close();
    }
  }
  await fs.mkdir(output, { recursive: true });
  const resultName = process.env.HOME_REFERENCE_FILTER ? `reference-results-${process.env.HOME_REFERENCE_FILTER}.json` : 'reference-results.json';
  await fs.writeFile(path.join(output, resultName), JSON.stringify(results, null, 2));
  console.log(JSON.stringify(results, null, 2));
}

async function captureHome() {
  const directory = path.join(output, phase);
  await fs.mkdir(directory, { recursive: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  const page = await context.newPage();
  const errors = [];
  const samples = [];
  const interactions = [];
  const apiResponses = [];
  const startedAt = Date.now();
  let failure = null;
  page.on('pageerror', error => errors.push(String(error)));
  page.on('response', response => {
    const match = /\/api\/workspaces\/[^/]+\/(classes(?:\/[^/?]+)?|continuity\/next|classroom\/insights)(?:\?|$)/.exec(response.url());
    if (!match) return;
    apiResponses.push({ atMs: Date.now() - startedAt, status: response.status(), resource: match[1] });
    if (apiResponses.length > 500) apiResponses.splice(0, apiResponses.length - 500);
  });
  try {
    await loginViaUi(page, base, { debug: true });
    const originalLocale = await (await openSettings(page)).inputValue();
    if (originalLocale !== 'en') await changeLocale(page, 'en');
    const identity = await liveIdentity(page);
    const listPattern = '**/api/workspaces/*/classes';
    const detailPattern = '**/api/workspaces/*/classes/*';

    for (const colorScheme of ['light', 'dark']) {
      for (const width of [320, 390, 768, 1024, 1440]) {
        await page.emulateMedia({ colorScheme, reducedMotion: 'reduce', forcedColors: 'none' });
        await page.setViewportSize({ width, height: 900 });
        let sample = null;
        let loadAttempts = 0;
        for (loadAttempts = 1; loadAttempts <= 3; loadAttempts += 1) {
          await page.goto(`${base}/dashboard/home`, { waitUntil: 'domcontentloaded' });
          await page.locator('.v-home-priority').waitFor();
          await settle(page);
          await waitForHomeContent(page);
          sample = await page.evaluate(() => {
          const main = document.getElementById('main');
          const hero = document.querySelector('.v-home-priority');
          const title = hero?.querySelector('h2');
          const rect = element => element ? { x: Math.round(element.getBoundingClientRect().x), y: Math.round(element.getBoundingClientRect().y), width: Math.round(element.getBoundingClientRect().width), height: Math.round(element.getBoundingClientRect().height) } : null;
          const probe = document.createElement('span');
          probe.style.color = 'var(--v-muted)';
          main.appendChild(probe);
          const mutedColor = getComputedStyle(probe).color;
          probe.remove();
          const primary = hero?.querySelector('.primary');
          const primaryStyle = primary ? getComputedStyle(primary) : null;
          const eyebrow = hero?.querySelector('.v-home-priority-label');
          const transition = selector => {
            const element = selector === '.v-home-priority .primary' ? primary : document.querySelector(selector);
            return element ? getComputedStyle(element).transitionDuration : null;
          };
          const classes = document.querySelector('.v-home-classes');
          return {
            url: location.href,
            documentOverflow: document.documentElement.scrollWidth > innerWidth,
            mainOverflow: main.scrollWidth > main.clientWidth + 1,
            mainScrollHeight: main.scrollHeight,
            mainClientHeight: main.clientHeight,
            font: getComputedStyle(main).fontFamily,
            searchVisible: Boolean(document.querySelector('.workspace-search-trigger')?.offsetParent),
            topbarGuideVisible: Boolean(document.querySelector('.workspace-presence-anchor')?.offsetParent),
            homeGuideVisible: Boolean(document.querySelector('.v-home-guide')?.offsetParent),
            visibleRegions: [...main.querySelectorAll('section')].filter(element => element.offsetParent !== null).length,
            visibleTextCharacters: main.innerText.replace(/\s+/g, ' ').trim().length,
            hero: rect(hero),
            heroTitle: title ? { text: title.textContent.trim(), ...rect(title), fontSize: getComputedStyle(title).fontSize, lineHeight: getComputedStyle(title).lineHeight } : null,
            eyebrowColor: eyebrow ? getComputedStyle(eyebrow).color : null,
            mutedColor,
            continueAction: primary ? { background: primaryStyle.backgroundColor, color: primaryStyle.color, text: primary.textContent.replace(/\s+/g, ' ').trim() } : null,
            artworkSubject: hero?.querySelector('.v-home-lesson-art')?.getAttribute('data-subject') || null,
            subjectCards: document.querySelectorAll('.v-home-subjects .v-subject-card').length,
            transitions: {
              row: transition('.v-home-row'),
              classRow: transition('.v-home-class-row'),
              subject: transition('.v-subject-card'),
              primary: transition('.v-home-priority .primary'),
            },
            classRows: [...document.querySelectorAll('.v-home-class-row')].map(row => {
              const box = row.getBoundingClientRect();
              const mark = row.querySelector('.v-home-class-mark')?.getBoundingClientRect();
              const arrow = row.querySelector(':scope > svg')?.getBoundingClientRect();
              const nextElement = row.querySelector('.v-home-class-next');
              const nextRect = nextElement?.getBoundingClientRect();
              const next = nextElement?.textContent?.replace(/\s+/g, ' ').trim() || null;
              return {
                name: row.querySelector('.v-home-class-copy strong')?.textContent?.trim() || null,
                subject: row.querySelector('.v-home-class-copy .v-muted')?.textContent?.trim() || null,
                href: row.getAttribute('href'),
                next,
                workState: row.querySelector('.v-home-class-next [role="status"]')?.textContent?.trim() || null,
                inside: Boolean(mark && arrow && mark.left >= box.left && arrow.right <= box.right + 1
                  && Math.abs((arrow.top + arrow.height / 2) - (box.top + box.height / 2)) <= 2),
                nextInside: !nextRect || Boolean(arrow && nextRect.left >= box.left - 1 && nextRect.right <= arrow.left + 1 && nextRect.right <= box.right + 1),
              };
            }),
            classStatus: /Checking your classes|Reconnect to check your classes|couldn.t load your classes/.test(classes?.innerText || '')
              ? classes?.innerText.replace(/\s+/g, ' ').trim() : null,
            recentRows: [...document.querySelectorAll('.v-home-recent-list .v-home-row')].map(row => ({
              display: getComputedStyle(row).display,
              row: rect(row),
              arrow: rect(row.querySelector('.v-home-row-action')),
              text: row.innerText.replace(/\s+/g, ' ').trim(),
            })),
            practiceRows: document.querySelectorAll('.v-home-practice-row').length,
            historyState: document.querySelector('.v-home-student-sections')?.getAttribute('data-history') || null,
          };
          });
          if (sample.classRows.length > 0) break;
          await page.waitForTimeout(1500 + loadAttempts * 750);
        }
        sample.loadAttempts = loadAttempts;
        assert.equal(sample.documentOverflow, false, `${colorScheme}/${width} document does not overflow`);
        assert.equal(sample.mainOverflow, false, `${colorScheme}/${width} main does not overflow`);
        assert.equal(sample.searchVisible, false, `${colorScheme}/${width} duplicate search bar stays removed`);
        assert.equal(sample.topbarGuideVisible, false, `${colorScheme}/${width} duplicate top-bar Guide stays removed`);
        assert.equal(sample.homeGuideVisible, false, `${colorScheme}/${width} standalone Guide promotion stays removed`);
        assert.ok(sample.subjectCards > 0, `${colorScheme}/${width} real curriculum subjects are shown`);
        assert.ok(sample.continueAction, `${colorScheme}/${width} continuation action is present`);
        assert.equal(sample.continueAction.background, colorScheme === 'dark' ? 'rgb(41, 151, 255)' : 'rgb(0, 113, 227)',
          `${colorScheme}/${width} Continue uses the product blue action`);
        assert.equal(sample.eyebrowColor, sample.mutedColor, `${colorScheme}/${width} hero eyebrow stays neutral`);
        for (const [key, value] of Object.entries(sample.transitions)) {
          if (value === null) continue;
          assert.deepEqual(durationSeconds(value), durationSeconds(value).map(() => 0),
            `${colorScheme}/${width} ${key} transition is disabled under reduced motion`);
        }
        for (const row of sample.classRows) {
          assert.ok(row.inside, `${colorScheme}/${width} class row keeps its mark and arrow inside the row`);
          assert.ok(row.href?.startsWith('/dashboard/class/'), `${colorScheme}/${width} class row links to its exact class route`);
          assert.ok(row.nextInside, `${colorScheme}/${width} class row classwork stays clear of the arrow`);
        }
        for (const row of sample.recentRows) {
          assert.equal(row.display, 'grid', `${colorScheme}/${width} recent row uses its stable grid`);
          if (row.arrow) {
            assert.ok(row.arrow.x >= row.row.x && row.arrow.x + row.arrow.width <= row.row.x + row.row.width + 1,
              `${colorScheme}/${width} recent arrow stays inside its row`);
            assert.ok(Math.abs((row.arrow.y + row.arrow.height / 2) - (row.row.y + row.row.height / 2)) <= 2,
              `${colorScheme}/${width} recent arrow stays vertically centered`);
          }
        }
        samples.push({ identity, colorScheme, width, ...sample });
        if (colorScheme === 'light' || [390, 1440].includes(width)) {
          await page.screenshot({ path: path.join(directory, `home-${colorScheme}-${width}.png`), fullPage: true });
          await page.screenshot({ path: path.join(directory, `home-${colorScheme}-${width}-viewport.png`), fullPage: false });
          await page.locator('#main').evaluate(main => { main.scrollTop = main.scrollHeight; });
          await page.screenshot({ path: path.join(directory, `home-${colorScheme}-${width}-scrolled.png`), fullPage: false });
          await page.locator('#main').evaluate(main => { main.scrollTop = 0; });
        }
      }
    }

    await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce', forcedColors: 'none' });
    await page.setViewportSize({ width: 1440, height: 900 });
    const openHome = async () => {
      let lastState = '';
      for (let attempt = 1; attempt <= 6; attempt += 1) {
        await page.goto(`${base}/dashboard/home`, { waitUntil: 'domcontentloaded' });
        await page.locator('.v-home-priority').waitFor();
        await settle(page);
        await page.waitForFunction(() => document.querySelector('.v-home-class-row')
          || /couldn.t load your classes/.test(document.querySelector('.v-home-classes')?.innerText || ''),
        null, { timeout: 25000 }).catch(() => {});
        if (await page.locator('.v-home-class-row').count()) {
          await waitForHomeContent(page, 20000);
          return;
        }
        lastState = (await page.locator('.v-home-classes').innerText().catch(() => '')).replace(/\s+/g, ' ').trim().slice(0, 160);
        await page.waitForTimeout(2000 + attempt * 1500);
      }
      throw new Error(`Real class rows did not load after 6 Home attempts (${lastState})`);
    };
    const checkDestination = async (name, selector) => {
      await openHome();
      const link = page.locator(selector).first();
      assert.ok(await link.count(), `${name} is present in the current real state`);
      const href = await link.getAttribute('href');
      assert.ok(href, `${name} has a real destination`);
      await link.click();
      await page.waitForURL(url => url.pathname + url.search === new URL(href, base).pathname + new URL(href, base).search);
      interactions.push({ name, href, landed: page.url() });
    };

    await openHome();
    const continuityNote = page.locator('.v-home-priority .v-home-continuity-note');
    await continuityNote.waitFor();
    const continuityText = (await continuityNote.innerText()).replace(/\s+/g, ' ').trim();
    assert.ok(continuityText.includes('Your place is saved to your account.'), 'Saved-place value is visible without a vague disclosure');
    assert.equal(await page.locator('.v-home-priority .v-home-reason').count(), 0, 'Student Home does not ask users to open a low-value Why this control');
    const fullSourceTitle = await page.locator('.v-home-priority h2').getAttribute('aria-label');
    if (fullSourceTitle) {
      const disclosure = page.locator('.v-home-priority .v-home-source summary');
      await disclosure.press('Enter');
      const source = page.locator('.v-home-priority .v-home-source-title');
      assert.ok((await source.innerText()).includes(fullSourceTitle), 'The visible disclosure retains the unabridged source');
      await disclosure.press('Space');
      assert.equal(await source.isVisible(), false, 'The source collapses without navigation');
    }
    await page.locator('.v-home-priority').scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(directory, 'home-continuity-note-1440.png') });
    interactions.push({ name: 'direct continuity metadata', text: continuityText, fullSourceTitleRetained: Boolean(fullSourceTitle) });

    await openHome();
    await page.keyboard.press('Control+k');
    await page.getByRole('dialog').waitFor();
    assert.equal(await page.locator('.workspace-search-trigger:visible').count(), 0);
    await page.keyboard.press('Escape');
    await page.getByRole('dialog').waitFor({ state: 'detached' });
    interactions.push({ name: 'keyboard-only search', opened: true, visibleTrigger: false });

    await checkDestination('Continue exact route', '.v-home-priority .primary');
    await checkDestination('Subject exact route', '.v-subject-card');
    const classReady = await classRowsReady(page);
    if (classReady.ready) {
      const link = page.locator('.v-home-class-row').first();
      const href = await link.getAttribute('href');
      assert.ok(href?.startsWith('/dashboard/class/'), 'Class row has its real class destination');
      const className = (await link.locator('.v-home-class-copy strong').innerText()).trim();
      const classNext = await link.locator('.v-home-class-next').count()
        ? (await link.locator('.v-home-class-next').innerText()).replace(/\s+/g, ' ').trim() : null;
      await link.click();
      await page.waitForURL(url => url.pathname + url.search === new URL(href, base).pathname + new URL(href, base).search);
      await page.waitForTimeout(500);
      await page.screenshot({ path: path.join(directory, 'class-route-1440.png') });
      interactions.push({ name: 'Class exact route', href, landed: page.url(), className, next: classNext, attempts: classReady.attempts });
    } else {
      const status = await page.locator('.v-home-classes').innerText().catch(() => '');
      interactions.push({ name: 'Class exact route', state: 'class list did not load', detail: status.replace(/\s+/g, ' ').trim().slice(0, 160) });
    }
    await checkDestination('Recent learning exact route', '.v-home-recent-list .v-home-row');

    await openHome();
    const firstClassRow = page.locator('.v-home-class-row').first();
    if (await firstClassRow.count()) {
      const normalBackground = await firstClassRow.evaluate(element => getComputedStyle(element).backgroundColor);
      await firstClassRow.hover();
      await page.waitForTimeout(260);
      const hover = await firstClassRow.evaluate(element => {
        const style = getComputedStyle(element);
        const separator = getComputedStyle(element, '::before');
        return {
          background: style.backgroundColor,
          separatorWidth: separator.borderTopWidth,
          separatorStyle: separator.borderTopStyle,
          rect: (() => { const box = element.getBoundingClientRect(); return { x: Math.round(box.x), y: Math.round(box.y), width: Math.round(box.width), height: Math.round(box.height) }; })(),
        };
      });
      assert.notEqual(hover.background, normalBackground, 'Class row hover changes surface');
      assert.ok(Number.parseFloat(hover.separatorWidth) > 0 && hover.separatorStyle === 'solid', 'Class row separator is a real border');
      await page.screenshot({ path: path.join(directory, 'home-class-row-hover-1440.png') });
      await page.mouse.move(20, 80);
      await page.waitForTimeout(200);

      await page.locator('.v-home-classes .v-home-section-heading .v-action-link').focus();
      await page.keyboard.press('Tab');
      const focus = await firstClassRow.evaluate(element => {
        const style = getComputedStyle(element);
        return {
          active: document.activeElement === element,
          focusVisible: element.matches(':focus-visible'),
          outlineStyle: style.outlineStyle,
          outlineWidth: style.outlineWidth,
          outlineOffset: style.outlineOffset,
          outlineColor: style.outlineColor,
        };
      });
      assert.equal(focus.active, true, 'Keyboard Tab reaches the first class row');
      assert.equal(focus.focusVisible, true, 'Keyboard focus exposes a focus-visible state');
      assert.notEqual(focus.outlineStyle, 'none', 'Class row focus-visible outline is rendered');
      assert.ok(Number.parseFloat(focus.outlineWidth) >= 2, 'Class row focus-visible outline is at least 2px');
      await page.screenshot({ path: path.join(directory, 'home-class-row-focus-1440.png') });
      await firstClassRow.evaluate(element => element.blur());
      interactions.push({
        name: 'class row hover and keyboard focus',
        normalBackground,
        hoverBackground: hover.background,
        hoverGeometry: hover.rect,
        separator: `${hover.separatorWidth} ${hover.separatorStyle}`,
        focus,
      });
    }

    await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'no-preference', forcedColors: 'none' });
    await openHome();
    const normalMotion = await motionDurations(page);
    assert.ok(durationSeconds(normalMotion.row).some(seconds => seconds > 0), 'Home rows animate surface feedback when motion is allowed');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.waitForTimeout(120);
    const reducedMotion = await motionDurations(page);
    interactions.push({ name: 'motion and reduced motion', normal: normalMotion, reduced: reducedMotion });
    assert.ok(durationSeconds(reducedMotion.row).every(seconds => seconds === 0), 'Reduced motion removes row transitions');
    assert.ok(durationSeconds(reducedMotion.classRow).every(seconds => seconds === 0), 'Reduced motion removes class row transitions');
    assert.ok(durationSeconds(reducedMotion.subject).every(seconds => seconds === 0), 'Reduced motion removes subject transitions');

    await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce', forcedColors: 'none' });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('about:blank');
    const delayedLists = new Set();
    const delayList = async route => {
      const handling = (async () => {
        await new Promise(resolve => setTimeout(resolve, 2500));
        await route.continue();
      })();
      delayedLists.add(handling);
      try {
        await handling;
      } finally {
        delayedLists.delete(handling);
      }
    };
    await page.route(listPattern, delayList);
    await page.goto(`${base}/dashboard/home`, { waitUntil: 'domcontentloaded' });
    await page.locator('.v-home-priority').waitFor();
    await page.locator('.v-home-priority .primary').waitFor();
    await page.locator('.v-home-classes [role="status"]').filter({ hasText: 'Checking your classes' }).waitFor({ timeout: 30000 });
    const loading = await page.evaluate(() => ({
      status: document.querySelector('.v-home-classes [role="status"]')?.textContent?.trim() || null,
      statusRole: document.querySelector('.v-home-classes [role="status"]')?.getAttribute('role') || null,
      heroAction: document.querySelector('.v-home-priority .primary')?.textContent?.replace(/\s+/g, ' ').trim() || null,
      subjects: document.querySelectorAll('.v-home-subjects .v-subject-card').length,
      classRows: document.querySelectorAll('.v-home-class-row').length,
    }));
    assert.equal(loading.classRows, 0, 'Class list loading state has not invented rows');
    assert.ok(/Checking your classes/.test(loading.status || ''), 'Class list loading state is announced');
    assert.equal(loading.statusRole, 'status');
    assert.ok(loading.heroAction, 'Continuation action remains available while classes load');
    await page.screenshot({ path: path.join(directory, 'home-loading-1440.png') });
    await Promise.all([...delayedLists]);
    await page.unroute(listPattern, delayList);
    await openHome();
    interactions.push({ name: 'classes loading state', ...loading, recoveredToRows: await page.locator('.v-home-class-row').count() });

    await page.goto('about:blank');
    const serviceFailure = route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ code: 'classroom_retry', message: 'The classroom is temporarily unavailable.' }) });
    let classListFailures = Number.POSITIVE_INFINITY;
    const failList = route => {
      if (classListFailures > 0) {
        classListFailures -= 1;
        return serviceFailure(route);
      }
      return route.continue();
    };
    await page.route(listPattern, failList);
    await page.goto(`${base}/dashboard/home`, { waitUntil: 'domcontentloaded' });
    await page.locator('.v-home-priority').waitFor();
    await page.getByText("We couldn't load your classes. Please try again.").waitFor({ timeout: 15000 });
    const classListError = await page.evaluate(() => {
      const section = document.querySelector('.v-home-classes');
      return {
        text: section?.innerText.replace(/\s+/g, ' ').trim() || '',
        role: section?.querySelector('[role="alert"]')?.getAttribute('role') || null,
        retryDisabled: section?.querySelector('button')?.disabled ?? null,
        rows: document.querySelectorAll('.v-home-class-row').length,
      };
    });
    assert.equal(classListError.role, 'alert');
    assert.equal(classListError.rows, 0);
    await page.locator('.v-home-classes').scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(directory, 'home-classes-error-1440.png') });
    classListFailures = 0;
    const classRecoveryStatus = await retryReadAndWait(page, {
      section: '.v-home-classes', urlPattern: /\/api\/workspaces\/[^/]+\/classes(?:\?|$)/, readySelector: '.v-home-class-row',
    });
    await waitForHomeContent(page, 20000);
    const recoveredRows = await page.locator('.v-home-class-row').count();
    assert.ok(recoveredRows > 0, 'Retrying the class list recovers the real class rows');
    await page.locator('.v-home-classes').scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(directory, 'home-classes-recovered-1440.png') });
    interactions.push({ name: 'classes list error and retry recovery', error: classListError, recovered: true, recoveredRows, classRecoveryStatus });

    classListFailures = Number.POSITIVE_INFINITY;
    await page.locator('.v-home-classes').getByText('Could not refresh. The latest confirmed content is still shown.').waitFor({ timeout: 40000 });
    const staleClasses = await page.evaluate(() => ({
      rows: document.querySelectorAll('.v-home-class-row').length,
      alert: document.querySelector('.v-home-classes [role="alert"]')?.textContent?.replace(/\s+/g, ' ').trim() || null,
    }));
    assert.equal(staleClasses.rows, recoveredRows, 'A failed background refresh preserves the confirmed class rows');
    assert.ok(staleClasses.alert?.includes('latest confirmed content'), 'The stale class list explains its recovery state');
    await page.locator('.v-home-classes').scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(directory, 'home-classes-stale-1440.png') });
    classListFailures = 0;
    const staleRecoveryStatus = await retryReadAndWait(page, {
      section: '.v-home-classes', urlPattern: /\/api\/workspaces\/[^/]+\/classes(?:\?|$)/, readySelector: '.v-home-class-row',
    });
    await page.locator('.v-home-classes').getByText('Could not refresh. The latest confirmed content is still shown.').waitFor({ state: 'detached' });
    interactions.push({ name: 'classes stale refresh and recovery', ...staleClasses, staleRecoveryStatus });

    const curriculumPattern = '**/api/account/learning/curriculum?*';
    let curriculumFailed = true;
    const failCurriculum = route => curriculumFailed ? serviceFailure(route) : route.continue();
    await page.route(curriculumPattern, failCurriculum);
    await page.locator('.v-home-subjects').getByText('Could not refresh. The latest confirmed content is still shown.').waitFor({ timeout: 40000 });
    const staleSubjects = await page.evaluate(() => ({
      cards: document.querySelectorAll('.v-subject-card').length,
      alert: document.querySelector('.v-home-subjects [role="alert"]')?.textContent?.replace(/\s+/g, ' ').trim() || null,
    }));
    assert.ok(staleSubjects.cards > 0, 'A failed curriculum refresh preserves the confirmed subject cards');
    assert.ok(staleSubjects.alert?.includes('latest confirmed content'), 'The stale subjects explain their recovery state');
    await page.locator('.v-home-subjects').scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(directory, 'home-subjects-stale-1440.png') });
    curriculumFailed = false;
    const subjectRecoveryStatus = await retryReadAndWait(page, {
      section: '.v-home-subjects', urlPattern: /\/api\/account\/learning\/curriculum(?:\?|$)/, readySelector: '.v-subject-card',
    });
    await page.locator('.v-home-subjects').getByText('Could not refresh. The latest confirmed content is still shown.').waitFor({ state: 'detached' });
    interactions.push({ name: 'subjects stale refresh and recovery', ...staleSubjects, subjectRecoveryStatus });

    const failedClassId = (await page.locator('.v-home-class-row').first().getAttribute('href')).split('/').filter(Boolean).at(-1);
    const failDetail = route => {
      if (new URL(route.request().url()).pathname.endsWith(`/classes/${failedClassId}`)) {
        return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ code: 'classroom_retry', message: 'The classroom is temporarily unavailable.' }) });
      }
      return route.continue();
    };
    await page.route(detailPattern, failDetail);
    await openHome();
    await page.getByText("Classwork couldn't be checked. Open the class to try again.").first().waitFor({ timeout: 12000 });
    const detailError = await page.evaluate(() => [...document.querySelectorAll('.v-home-class-row')].map(row => ({
      name: row.querySelector('.v-home-class-copy strong')?.textContent?.trim() || null,
      status: row.querySelector('.v-home-class-next [role="status"]')?.textContent?.trim() || null,
      href: row.getAttribute('href'),
    })));
    assert.ok(detailError.some(row => /Classwork couldn't be checked/.test(row.status || '')), 'A failed classwork read reports its own row state');
    assert.ok(detailError.every(row => row.href?.startsWith('/dashboard/class/')), 'A failed classwork read keeps the class route usable');
    assert.equal(detailError.length, 4, 'All four real class rows stay visible when one classwork read fails');
    await page.locator('.v-home-classes').scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(directory, 'home-classwork-unavailable-1440.png') });
    await page.unroute(detailPattern, failDetail);
    interactions.push({ name: 'classwork detail read failure', rows: detailError });

    await page.route('**/api/workspaces/*/continuity/next', route => route.abort('failed'));
    await openHome();
    await page.getByText('Learning state could not be checked.').waitFor();
    await page.screenshot({ path: path.join(directory, 'home-error-1440.png') });
    await context.setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event('offline')));
    const offlineRetry = page.locator('.v-home-priority').getByRole('button', { name: 'Try again' });
    await offlineRetry.waitFor({ state: 'visible' });
    assert.equal(await offlineRetry.isDisabled(), true, 'Offline retry is disabled instead of starting a futile request');
    await page.getByText('Reconnect to check your saved activity.').waitFor();
    interactions.push({ name: 'offline retry state', disabled: true, guidance: 'Reconnect to check your saved activity.' });
    await page.screenshot({ path: path.join(directory, 'home-offline-1440.png') });
    await page.unroute('**/api/workspaces/*/continuity/next');
    await context.setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await page.waitForFunction(() => {
      const hero = document.querySelector('.v-home-priority');
      if (!hero) return false;
      if (hero.querySelector('.primary')) return true;
      return [...hero.querySelectorAll('button')].some(button =>
        button.textContent.trim() === 'Try again' && !button.disabled && button.getAttribute('aria-busy') !== 'true');
    }, null, { timeout: 20000 });
    if (!(await page.locator('.v-home-priority .primary').count())) {
      await page.locator('.v-home-priority').getByRole('button', { name: 'Try again' }).click();
    }
    await page.locator('.v-home-priority .primary').waitFor();
    interactions.push({ name: 'continuity error, offline and recovery', recovered: true });

    await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce', forcedColors: 'active' });
    await page.setViewportSize({ width: 1440, height: 900 });
    await openHome();
    const forced = await page.evaluate(() => {
      const row = document.querySelector('.v-home-class-row');
      const separator = row ? getComputedStyle(row, '::before') : null;
      const subject = document.querySelector('.v-subject-card');
      const cover = document.querySelector('.v-subject-cover');
      const primary = document.querySelector('.v-home-priority .primary');
      return {
        matches: matchMedia('(forced-colors: active)').matches,
        classRows: document.querySelectorAll('.v-home-class-row').length,
        separator: separator ? { width: separator.borderTopWidth, style: separator.borderTopStyle } : null,
        subjectBorder: subject ? { width: getComputedStyle(subject).borderTopWidth, style: getComputedStyle(subject).borderTopStyle } : null,
        coverBorder: cover ? { width: getComputedStyle(cover).borderTopWidth, style: getComputedStyle(cover).borderTopStyle } : null,
        primary: primary ? { text: primary.textContent.replace(/\s+/g, ' ').trim(), visible: Boolean(primary.offsetParent) } : null,
      };
    });
    assert.equal(forced.matches, true, 'Forced colors media is active');
    assert.ok(forced.classRows > 0, 'Forced colors keeps real class rows');
    assert.ok(Number.parseFloat(forced.separator?.width || '0') > 0 && forced.separator?.style === 'solid', 'Forced colors keeps class row separators');
    assert.ok(Number.parseFloat(forced.subjectBorder?.width || '0') > 0, 'Forced colors outlines subject cards');
    assert.ok(Number.parseFloat(forced.coverBorder?.width || '0') > 0, 'Forced colors outlines subject artwork');
    assert.ok(forced.primary?.visible, 'Forced colors keeps the Continue action visible');
    await page.screenshot({ path: path.join(directory, 'home-forced-colors-1440.png') });
    await page.locator('#main').evaluate(main => { main.scrollTop = main.scrollHeight; });
    await page.screenshot({ path: path.join(directory, 'home-forced-colors-1440-scrolled.png') });
    await page.locator('#main').evaluate(main => { main.scrollTop = 0; });
    interactions.push({ name: 'forced colors mode', ...forced });
    await page.emulateMedia({ forcedColors: 'none' });

    const localeCaptures = [];
    let localeRestoreError = null;
    try {
      for (const code of ['hi', 'bn']) {
        await changeLocale(page, code);
        for (const width of [390, 1440]) {
          await page.setViewportSize({ width, height: 900 });
          await settleLocalizedHome(page);
          const evidence = await page.evaluate(() => {
            const main = document.getElementById('main');
            return {
              heroLabel: document.querySelector('.v-home-priority .v-home-priority-label')?.textContent?.trim() || null,
              heroTitle: document.querySelector('.v-home-priority h2')?.textContent?.trim() || null,
              continueText: document.querySelector('.v-home-priority .primary')?.textContent?.replace(/\s+/g, ' ').trim() || null,
              subjectsTitle: document.querySelector('.v-home-subjects h2')?.textContent?.trim() || null,
              classesTitle: document.querySelector('.v-home-classes h2')?.textContent?.trim() || null,
              classesAction: document.querySelector('.v-home-classes .v-action-link')?.textContent?.replace(/\s+/g, ' ').trim() || null,
              classRows: [...document.querySelectorAll('.v-home-class-row')].map(row => row.innerText.replace(/\s+/g, ' ').trim()),
              recentTitle: document.querySelector('.v-home-recent h2')?.textContent?.trim() || null,
              recentRows: [...document.querySelectorAll('.v-home-recent-list .v-home-row')].map(row => row.innerText.replace(/\s+/g, ' ').trim()),
              mainOverflow: main.scrollWidth > main.clientWidth + 1,
              documentOverflow: document.documentElement.scrollWidth > innerWidth,
            };
          });
          assert.equal(evidence.mainOverflow, false, `${code}/${width} localized Home does not overflow main`);
          assert.equal(evidence.documentOverflow, false, `${code}/${width} localized Home does not overflow the document`);
          const script = code === 'hi' ? /[\u0900-\u097F]/ : /[\u0980-\u09FF]/;
          assert.match(evidence.heroLabel || '', script, `${code}/${width} hero label is localized`);
          assert.match(evidence.subjectsTitle || '', script, `${code}/${width} subjects heading is localized`);
          assert.match(evidence.classesTitle || '', script, `${code}/${width} classes heading is localized`);
          assert.match(evidence.recentTitle || '', script, `${code}/${width} recent heading is localized`);
          await page.screenshot({ path: path.join(directory, `home-${code}-${width}.png`) });
          await page.locator('#main').evaluate(main => { main.scrollTop = main.scrollHeight; });
          await page.screenshot({ path: path.join(directory, `home-${code}-${width}-scrolled.png`) });
          await page.locator('#main').evaluate(main => { main.scrollTop = 0; });
          localeCaptures.push({ code, width, ...evidence });
        }
      }
    } finally {
      await changeLocale(page, originalLocale).catch(error => { localeRestoreError = String(error?.stack || error); });
    }
    assert.equal(localeRestoreError, null, `Account locale restored to ${originalLocale}`);
    await page.setViewportSize({ width: 1440, height: 900 });
    await openHome();
    assert.match(await page.locator('.v-home-subjects h2').innerText(), /Your subjects/, 'Home returns to English after locale verification');
    interactions.push({ name: 'Hindi and Bengali Home rendering', originalLocale, restored: true, captures: localeCaptures });

    await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce', forcedColors: 'none' });
    await page.setViewportSize({ width: 390, height: 900 });
    await openHome();
    await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
    await page.waitForTimeout(300);
    const largeText = await page.evaluate(() => {
      const main = document.getElementById('main');
      const title = document.querySelector('.v-home-priority h2');
      const hero = document.querySelector('.v-home-priority');
      const topbar = document.querySelector('.workspace-topbar');
      const switcher = document.querySelector('.workspace-switcher button') || document.querySelector('.workspace-switcher');
      return {
        documentOverflow: document.documentElement.scrollWidth > innerWidth,
        mainOverflow: main.scrollWidth > main.clientWidth + 1,
        topbarOverflow: topbar.scrollWidth > topbar.clientWidth + 1,
        titleClipped: title.scrollWidth > title.clientWidth + 1,
        heroClipped: hero.scrollWidth > hero.clientWidth + 1,
        titleFontSize: Number.parseFloat(getComputedStyle(title).fontSize),
        switcherTruncated: switcher ? switcher.scrollWidth > switcher.clientWidth + 1 : null,
        switcherLabel: switcher?.innerText?.replace(/\s+/g, ' ').trim() || null,
      };
    });
    await page.screenshot({ path: path.join(directory, 'home-large-text-390.png') });
    await page.locator('#main').evaluate(main => { main.scrollTop = main.scrollHeight; });
    await page.screenshot({ path: path.join(directory, 'home-large-text-390-scrolled.png') });
    await page.locator('#main').evaluate(main => { main.scrollTop = 0; });
    assert.equal(largeText.documentOverflow, false, '200% text does not overflow the document');
    assert.equal(largeText.mainOverflow, false, '200% text does not overflow main');
    assert.equal(largeText.topbarOverflow, false, '200% text does not overflow the top bar');
    assert.equal(largeText.titleClipped, false, '200% text does not clip the hero title');
    assert.equal(largeText.heroClipped, false, '200% text does not clip the hero card');
    assert.ok(largeText.titleFontSize > 32, '200% text still enlarges the hero title beyond its 28px base');
    await page.evaluate(() => { document.documentElement.style.removeProperty('font-size'); });
    interactions.push({ name: '200 percent text at 390', ...largeText });

    interactions.push({
      name: 'empty, first-use and due-work states',
      state: 'not-present-in-current-real-state',
      history: samples[0]?.historyState ?? null,
      practiceDueRows: samples[0]?.practiceRows ?? null,
      classworkNextRows: samples.filter(sample => sample.classRows.some(row => row.next && !row.workState)).length,
      classRows: samples[0]?.classRows?.map(row => ({ name: row.name, subject: row.subject, next: row.next })) ?? [],
    });
    const loadedSamples = samples.filter(sample => sample.classRows.length > 0);
    const loadedByScheme = Object.fromEntries(['light', 'dark'].map(scheme => [scheme, samples.filter(sample => sample.colorScheme === scheme && sample.classRows.length > 0).length]));
    assert.equal(loadedSamples.length, samples.length,
      `Real class rows appear in every width/theme sample (observed ${loadedSamples.length}/${samples.length}, ${JSON.stringify(loadedByScheme)}, attempts ${JSON.stringify(samples.map(sample => `${sample.colorScheme}/${sample.width}:${sample.loadAttempts}`))})`);
    assert.deepEqual(errors, []);
  } catch (error) {
    failure = String(error?.stack || error);
    throw error;
  } finally {
    await fs.writeFile(path.join(directory, 'results.json'), JSON.stringify({ base, phase, errors, failure, samples, interactions, apiResponses }, null, 2));
    console.log(JSON.stringify({ base, phase, errors, failure, sampleCount: samples.length, interactions }, null, 2));
    await context.close();
  }
}

try {
  if (referencesOnly) await captureReferences();
  else await captureHome();
} finally {
  await browser.close();
}
