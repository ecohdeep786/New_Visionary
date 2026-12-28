import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { startCurriculumRealm } from './curriculum-realm.mjs';
import { fileSessions } from './file-sessions.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const databaseUrl = process.env.DATA_TEST_DATABASE_URL;
assert.ok(databaseUrl && ['127.0.0.1', 'localhost'].includes(new URL(databaseUrl).hostname) && new URL(databaseUrl).pathname === '/visionary_data_test_kan42', 'Use the disposable PostgreSQL test database.');
process.env.DATA_WORKSPACE_SETTINGS_ENABLED = 'true';
const baseline = process.argv.includes('--baseline');
const evidence = join(root, 'artifacts/research/visionary-file/dates', baseline ? 'before' : 'after');
const workDir = await mkdtemp(join(tmpdir(), 'visionary-workspace-files-qa-'));
await mkdir(evidence, { recursive: true });
const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
const password = 'Files-' + randomBytes(12).toString('hex');
const desktop = { width: 1440, height: 950 };
const report = { commit, environment: 'disposable PostgreSQL, Firebase emulators and local private object store', checks: [], screenshots: [], viewports: [], roles: [] };
const note = message => { report.checks.push(message); console.log(message); };
let realm, browser;

try {
  const offset = Number(process.env.FILES_QA_OFFSET ?? 87);
  assert.ok(Number.isInteger(offset) && offset >= 0 && offset < 1000);
  realm = await startCurriculumRealm({ root, workDir, databaseUrl, note, config: {
    base: 'http://127.0.0.1:' + (4320 + offset), apiPort: 3120 + offset,
    authHost: '127.0.0.1:' + (59320 + offset), firestoreHost: '127.0.0.1:' + (58320 + offset),
    hubPort: 44320 + offset, isolatedFrontendBuild: true, syntheticFiles: true, productionDocumentsCommit: commit,
  } });
  browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--no-proxy-server'] });
  const school = realm.base + '/dashboard/files?view=my';
  const groups = [
    { role: 'Teacher', zone: 'America/New_York', dates: [
      ['2026-03-08', '2026-03-08T05:00:00Z', '2026-03-09T04:00:00Z', 23],
      ['2026-11-01', '2026-11-01T04:00:00Z', '2026-11-02T05:00:00Z', 25],
    ] },
    { role: 'Student', zone: 'Asia/Kolkata', dates: [
      ['2026-08-15', '2026-08-14T18:30:00Z', '2026-08-15T18:30:00Z', 24],
    ] },
  ];
  for (const { role, zone, dates } of groups) {
    const email = randomUUID() + '@example.test';
    await realm.admin.createUser({ email, password, emailVerified: true });
    const { capture, signInRole, signIn, measureViewport } = fileSessions({ evidence, report, password, realm,
      browser: { newContext: options => browser.newContext({ ...options, timezoneId: zone }) } });
    const { context, page, identity } = role === 'Teacher'
      ? await signInRole(desktop, email, 'Mathematics Teacher', 'I am a Teacher')
      : await signIn(desktop, email, 'Algebra Student');
    report.roles.push(role);
    const deviceZone = await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
    assert.ok(role === 'Teacher' ? deviceZone === zone : ['Asia/Kolkata', 'Asia/Calcutta'].includes(deviceZone));
    const uid = identity.personId, wid = identity.workspaceId;
    const dialog = page.getByRole('dialog');
    const from = dialog.getByLabel('From', { exact: true }), to = dialog.getByLabel('To', { exact: true });
    const apply = dialog.getByRole('button', { name: 'Apply', exact: true });
    const chip = page.locator('.files-toolbar').getByRole('button', { name: /Filter by date$/ });
    const openDates = async () => {
      const toggle = page.locator('.files-filter-toggle');
      if (!await chip.isVisible() && await toggle.isVisible()) await toggle.click();
      await chip.click();
      await page.getByRole('menuitem', { name: 'Custom date range', exact: true }).click();
      await dialog.waitFor();
    };
    const names = page.locator('.files-list .files-row-name');
    for (const [date, start, end, hours] of dates) {
      assert.equal((Date.parse(end) - Date.parse(start)) / 3600000, hours);
      const samples = [['Earlier', Date.parse(start)-1], ['Start', Date.parse(start)], ['Last', Date.parse(end)-1], ['Later', Date.parse(end)]];
      for (const [label, instant] of samples) {
        const title = date + ' ' + label;
        await realm.f.db.$executeRaw`WITH sample AS (
          INSERT INTO workspace_items(id, owner_uid, workspace_id, parent_id, kind, name, size_bytes, current_revision, created_by, updated_by, updated_at)
          VALUES (gen_random_uuid(), ${uid}, ${wid}, NULL, 'folder', ${title}, 0, 1, ${uid}, ${uid}, ${new Date(instant)}) RETURNING id, name
        ) INSERT INTO workspace_item_revisions(id,item_id,revision,kind,name,size_bytes,created_by)
          SELECT gen_random_uuid(), id, 1, 'folder', name, 0, ${uid} FROM sample`;
      }
      await page.goto(school);
      await names.first().waitFor();
      await openDates();
      await from.fill(date);
      await to.fill('2026-01-01');
      await apply.click();
      await dialog.getByRole('alert').waitFor();
      if (!baseline) {
        assert.match(await dialog.getByRole('alert').innerText(), /end date/i);
        assert.equal(await to.getAttribute('aria-invalid'), 'true');
        assert.equal(await to.evaluate(el => el === document.activeElement), true);
      }
      await capture(page, date + '-reversed.png');
      await to.fill(date);
      if (!baseline) assert.equal(await dialog.getByRole('alert').count(), 0);
      const request = page.waitForResponse(r => {
        const url = new URL(r.url());
        return r.ok() && url.pathname.endsWith('/files') && url.searchParams.get('from') === date && url.searchParams.get('to') === date;
      });
      await apply.click();
      await dialog.waitFor({ state: 'hidden' });
      const result = await request;
      const echoed = new URL(result.url()).searchParams.get('timeZone');
      if (!baseline) assert.equal(echoed, deviceZone);
      await page.waitForFunction(n => document.querySelectorAll('.files-list .files-row-name').length === n, (await result.json()).items.length);
      const observed = (await names.allTextContents()).sort();
      await capture(page, date + '-day.png');
      const expected = [date + ' Last', date + ' Start'];
      note(role + ' · ' + deviceZone + ' · ' + hours + 'h · ' + date + ' returned ' + observed.join(', '));
      if (!baseline) assert.deepEqual(observed, expected);
      await page.reload();
      await names.first().waitFor();
      assert.deepEqual((await names.allTextContents()).sort(), observed);
      await openDates();
      assert.equal(await from.inputValue(), date);
      assert.equal(await to.inputValue(), date);
      await to.fill('');
      await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
      assert.equal(new URL(page.url()).searchParams.get('to'), date);
      await page.getByRole('button', { name: /Remove filter: Date/ }).click();
      await names.nth(3).waitFor();
    }
    if (!baseline) {
      for (const [label, preset] of [['Today', 'today'], ['Yesterday', 'yesterday'], ['Last 7 days', '7days'],
        ['Last 30 days', '30days'], ['Last 90 days', '90days'], ['This year', 'year']]) {
        const next = page.waitForResponse(r => {
          const url = new URL(r.url());
          return r.ok() && url.pathname.endsWith('/files') && url.searchParams.get('date') === preset &&
            url.searchParams.get('timeZone') === deviceZone && !url.searchParams.has('from') && !url.searchParams.has('to');
        });
        await chip.click();
        await page.getByRole('menuitemradio', { name: label, exact: true }).click();
        await next;
        await page.getByRole('button', { name: /Remove filter: Date/ }).waitFor();
      }
      note(role + ' · all six presets sent ' + deviceZone + ' without stale custom dates.');
      await page.getByRole('button', { name: /Remove filter: Date/ }).click();
      await names.nth(3).waitFor();
    }
    await page.setViewportSize({ width: 320, height: 640 });
    await openDates();
    await from.fill('2026-12-31');
    await to.fill('2026-12-01');
    await apply.click();
    await dialog.getByRole('alert').waitFor();
    const check = await measureViewport(page);
    report.viewports.push({ width: 320, height: 640, ...check });
    await capture(page, role + '-320.png');
    if (!baseline) {
      assert.equal(check.overflow, false);
      assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    }
    await context.close();
  }
  report.passed = baseline ? null : true;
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
