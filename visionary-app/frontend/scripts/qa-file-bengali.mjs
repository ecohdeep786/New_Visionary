import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { startCurriculumRealm } from './curriculum-realm.mjs';
import { fileSessions } from './file-sessions.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const databaseUrl = process.env.DATA_TEST_DATABASE_URL;
assert.ok(databaseUrl && ['127.0.0.1', 'localhost'].includes(new URL(databaseUrl).hostname) && new URL(databaseUrl).pathname === '/visionary_data_test_kan42', 'Use the disposable PostgreSQL test database.');
process.env.DATA_WORKSPACE_SETTINGS_ENABLED = 'true';
const evidence = join(root, 'artifacts/research/visionary-file/bengali');
const workDir = await mkdtemp(join(tmpdir(), 'visionary-workspace-files-qa-'));
await mkdir(evidence, { recursive: true });
const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
const password = 'Files-' + randomBytes(12).toString('hex');
const desktop = { width: 1440, height: 950 };
const phone = { width: 390, height: 844 };
const report = { commit, environment: 'disposable PostgreSQL, Firebase emulators and local private object store', checks: [], screenshots: [], viewports: [], roles: [] };
const note = message => { report.checks.push(message); console.log(message); };
let realm, browser;

try {
  const offset = Number(process.env.FILES_QA_OFFSET ?? 94);
  assert.ok(Number.isInteger(offset) && offset >= 0 && offset < 1000);
  realm = await startCurriculumRealm({ root, workDir, databaseUrl, note, config: {
    base: 'http://127.0.0.1:' + (4320 + offset), apiPort: 3120 + offset,
    authHost: '127.0.0.1:' + (59320 + offset), firestoreHost: '127.0.0.1:' + (58320 + offset),
    hubPort: 44320 + offset, isolatedFrontendBuild: true, syntheticFiles: true, productionDocumentsCommit: commit,
  } });
  const email = randomUUID() + '@example.test';
  await realm.admin.createUser({ email, password, emailVerified: true });
  browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--no-proxy-server'] });
  const { capture, signInRole, measureViewport } = fileSessions({ evidence, report, password, browser, realm });
  const { page } = await signInRole(desktop, email, 'Science Teacher', 'I am a Teacher');
  report.roles = ['teacher'];
  await page.addInitScript({ path: fileURLToPath(new URL('../node_modules/axe-core/axe.min.js', import.meta.url)) });
  const button = (target, name) => target.getByRole('button', { name, exact: true });
  const panel = page.locator('.files-upload-panel');
  const row = name => page.locator('.files-row').filter({ has: page.getByText(name, { exact: true }) });
  const inspector = page.locator('.files-inspector');
  const audit = async (view, selector) => {
    const result = await page.evaluate(async target => {
      const { violations, incomplete, passes } = await window.axe.run(target, { runOnly: {
        type: 'tag', values: ['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa'],
      } });
      return { passes: passes.length, incomplete: incomplete.map(item => item.id), violations: violations.map(item => ({
        id: item.id, impact: item.impact, count: item.nodes.length, first: item.nodes.slice(0, 4).map(node => ({ target: node.target, failureSummary: node.failureSummary })),
      })) };
    }, selector);
    report.accessibility ??= {};
    report.accessibility[view] = result;
    note('Accessibility audit ' + view + ' recorded ' + result.violations.length + ' rule violations.');
  };
  await page.goto(realm.base + '/dashboard/files?view=my');
  await page.locator('.files-empty').waitFor();
  const dialog = page.getByRole('dialog');
  await page.locator('.files-header-settings').click();
  await dialog.locator('input[name="files-language"][value="bn"]').click();
  await page.waitForFunction(() => document.querySelector('.visionary-workspace')?.getAttribute('lang') === 'bn');
  await page.waitForFunction(() => !document.querySelector('input[name="files-language"][value="bn"]')?.disabled);
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'hidden'});
  await page.reload();
  await page.setViewportSize(phone);
  const choose = async text => {
    await button(page, 'নতুন').tap();
    await page.getByRole('menuitem', { name: text, exact: true }).tap();
  };
  const folder = 'নবম শ্রেণি';
  await choose('নতুন ফোল্ডার');
  await dialog.getByLabel('ফোল্ডারের নাম').fill(folder);
  await button(dialog, 'বাতিল করুন').tap();
  await dialog.waitFor({state:'hidden'});
  await page.reload();
  await page.locator('.files-empty').waitFor();
  assert.equal(await row(folder).count(), 0);
  await choose('নতুন ফোল্ডার');
  await dialog.getByLabel('ফোল্ডারের নাম').fill(folder);
  await button(dialog, 'তৈরি করুন').tap();
  await row(folder).locator('.files-row-main').tap();
  await page.getByRole('heading', {name:folder,exact:true}).waitFor();
  const original = 'সমীকরণ.txt', name = 'সরল সমীকরণ.txt';
  const bytes = Buffer.from('নবম শ্রেণি • 2x + 7 = 15\nসমাধান করো।\nअपना उत्तर जाँचें।');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'),choose('ফাইল আপলোড করুন')]);
  await chooser.setFiles({name:original, buffer:bytes, mimeType:'text/plain'});
  await panel.getByText('আপলোড হয়েছে', {exact:true}).first().waitFor();
  await button(panel, 'সম্পন্ন').tap();
  await row(original).locator('.files-row-main').tap();
  await button(inspector,'নাম পরিবর্তন করুন').tap();
  await dialog.getByLabel('নাম', {exact:true}).fill(name);
  await button(dialog,'সংরক্ষণ করুন').tap();
  await inspector.getByText(name,{exact:true}).first().waitFor();
  await button(inspector,'তারকা দিন').tap();
  await button(inspector,'তারকা সরান').waitFor();
  await page.reload();
  await button(inspector,'তারকা সরান').waitFor();
  await capture(page,'01-details.png');
  await audit('Bengali file details','.files-inspector');
  await button(inspector,'প্রিভিউ').tap();
  const viewer=page.locator('.files-viewer');
  assert.equal(await viewer.locator('.files-viewer-text').textContent(),bytes.toString());
  await capture(page,'02-preview.png');
  await button(viewer,'প্রিভিউ বন্ধ করুন').tap();
  const [download] = await Promise.all([page.waitForEvent('download'),button(inspector,'ডাউনলোড করুন').tap()]);
  assert.deepEqual(await readFile(await download.path()), bytes);
  await button(inspector,'বন্ধ করুন').tap();
  note('Bengali survived reload, cancel left no folder and touch create, upload, rename, star, preview and download preserved the bilingual text.');
  const search=page.getByRole('searchbox',{ name:'ফাইল ও ফোল্ডার খুঁজুন'});
  await search.fill('সমাধান');
  await search.press('Enter');
  await page.waitForURL(url=>url.searchParams.get('q')==='সমাধান');
  await row(name).waitFor();
  await capture(page,'03-content.png');
  const location=page.url();
  let delayed=0;
  await page.route('**/api/workspaces/*/files?*', async route => {
    if (route.request().method()==='GET') { delayed++; await delay(650); }
    await route.continue();
  });
  const started=Date.now();
  await page.goto(location);
  await row(name).waitFor();
  report.delayedReadMs=Date.now()-started;
  assert.ok(delayed>0);
  report.delayedRequests=delayed;
  for(const width of [320,375,390,430,568,768,820,1024,1280,1366,1440,1728,1920]) {
    const viewport={width,height:width===568?320:width<768?844:950};
    await page.setViewportSize(viewport);
    await delay(150);
    const check=await measureViewport(page);
    report.viewports.push({...viewport,...check});
    if ([320,568,1440].includes(width)) await capture(page,'bn-'+width+'.png');
  }
  await audit('Bengali search results','.v-files-page');
  assert.deepEqual(report.viewports.filter(v=>v.overflow||v.undersized.length),[]);
  assert.ok(Object.values(report.accessibility).every(scan=>!scan.violations.length));
  note('Bengali content search returned the renamed worksheet after an injected 650 ms read delay. All thirteen sizes passed measured layout checks.');
  report.passed = true;
} catch (error) {
  for (const [i, context] of (browser?.contexts() ?? []).entries()) {
    const target = context.pages()[0];
    if (target && new URL(target.url()).pathname.startsWith('/dashboard')) {
      await target.screenshot({ path: join(evidence, 'debug-' + i + '.png') }).catch(() => undefined);
    }
  }
  throw error;
} finally {
  await writeFile(join(evidence, 'journey.json'), JSON.stringify(report, null, 2));
  await browser?.close();
  await realm?.close();
  if (realm) await rm(workDir, { recursive: true, force: true }).catch(() => undefined);
}
