import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { liveIdentity, loginViaUi } from './qa-session.mjs';

const origin = process.env.VISIONARY_PRIVACY_QA_ORIGIN ?? 'http://127.0.0.1:5209';
assert.match(origin, /^http:\/\/(?:localhost|127\.0\.0\.1):\d+$/);
const evidence = process.argv[2];
assert.ok(evidence, 'Provide a private test evidence directory.');
const learner = { email: process.env.VISIONARY_CLASSROOM_QA_LEARNER_EMAIL, password: process.env.VISIONARY_CLASSROOM_QA_LEARNER_PASSWORD };
const outsider = { email: process.env.VISIONARY_CLASSROOM_QA_TEACHER_EMAIL, password: process.env.VISIONARY_CLASSROOM_QA_TEACHER_PASSWORD };
for (const account of [learner, outsider]) assert.ok(account.email?.endsWith('@example.test') && account.password, 'Use disposable identities.');
assert.notEqual(learner.email, outsider.email);

const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--no-proxy-server'] });
const endpoint = '/api/account/privacy';
const revision = process.env.VISIONARY_PRIVACY_QA_COMMIT;
const report = { revision: revision ?? null, environment: 'Disposable PostgreSQL, Firebase and generation-pinned test object storage',
  passed: false, checks: [] };
const pass = message => { report.checks.push(message); console.log(message); };

async function signIn(account, mobile = false) {
  const page = await browser.newPage({ acceptDownloads: true,
    viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 920 } });
  await loginViaUi(page, origin, account);
  const profile = await liveIdentity(page);
  assert.ok(profile?.personId && profile.email === account.email && profile.workspaceId);
  return { page, profile };
}

async function api(device, resource, method = 'GET', body, status = 200, accountId = device.profile.personId) {
  const headers = { 'X-Visionary-Account': accountId };
  if (method === 'POST') {
    const csrf = await (await device.page.request.get(origin + '/api/auth/csrf')).json();
    Object.assign(headers, { Origin: origin, 'X-CSRF-Token': csrf.token });
  }
  const response = await device.page.request.fetch(origin + resource, { method, headers, ...(body && { data: body }) });
  assert.equal(response.status(), status, resource);
  if (status < 300) assert.match(response.headers()['cache-control'], /no-store/);
  return response;
}

async function privacyPage({ page }) {
  const response = await page.goto(origin + '/dashboard/privacy', { waitUntil: 'domcontentloaded' });
  assert.equal(response.status(), 200);
  assert.match(response.headers()['cache-control'], /no-store/);
  if (revision) assert.equal(response.headers()['x-visionary-revision'], revision);
  const initial = (await response.text()).replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
  assert.match(initial, /Export your saved work/);
  assert.match(initial, /Account deletion/);
  return initial;
}

try {
  await mkdir(evidence, { recursive: true });
  const first = await signIn(learner);
  const { page } = first;
  const status = await (await api(first, endpoint + '/requests?version=2')).json();
  let job = status.exportJob?.archiveVersion === 2 ? status.exportJob : null;
  let initialLesson = null;
  if (!job || ['failed', 'expired'].includes(job.state)) {
    const lesson = await api(first, '/api/account/learning/examples', 'POST',
      { version: 1, commandId: randomUUID(), workspaceId: first.profile.workspaceId, example: 'fractions' }, 201);
    initialLesson = (await lesson.json()).sessionId;
    assert.ok(initialLesson);
  }
  await privacyPage(first);
  const requestExport = page.getByRole('button', { name: status.exportJob && !job ? 'Request saved work export' : 'Request export', exact: true });
  if (!job || ['failed', 'expired'].includes(job.state)) {
    const response = page.waitForResponse(r => r.url() === origin + endpoint + '/exports' && r.request().method() === 'POST');
    await requestExport.click();
    const result = await response;
    assert.equal(result.status(), 201);
    ({ job } = await result.json());
    const replay = await api(first, endpoint + '/exports', 'POST', result.request().postDataJSON(), 200);
    assert.equal((await replay.json()).job.id, job.id);
    pass('The export command created one durable request and replayed the same job.');
  }
  assert.ok(job?.id);
  await page.getByRole('button', { name: 'Download saved work' }).waitFor({ timeout: 40000 });

  const second = await signIn(learner, true);
  const secondHtml = await privacyPage(second);
  assert.match(secondHtml, /Your export is ready\./);
  assert.match(secondHtml, /Download saved work/);
  const stored = await (await api(second, endpoint + '/exports/' + job.id)).json();
  assert.equal(stored.job.id, job.id);
  assert.equal(stored.job.state, 'ready');
  const [download] = await Promise.all([
    second.page.waitForEvent('download'), second.page.getByRole('button', { name: 'Download saved work' }).click(),
  ]);
  assert.equal(download.suggestedFilename(), 'visionary-saved-work.json');
  const archive = JSON.parse(await readFile(await download.path(), 'utf-8'));
  assert.equal(archive.exportId, job.id);
  assert.equal(archive.uid, second.profile.personId);
  assert.equal(archive.workspaceId, second.profile.workspaceId);
  assert.equal(archive.version, 2);
  assert.ok(Array.isArray(archive.savedLessons));
  assert.ok(Array.isArray(archive.savedBuild.versions) && Array.isArray(archive.savedAsk.conversations));
  if (initialLesson) assert.ok(archive.savedLessons.some(row => row.session?.sessionId === initialLesson));
  assert.ok(archive.savedLessons.every(row => row.session?.uid === archive.uid &&
    row.session?.workspaceId === archive.workspaceId && !Object.hasOwn(row, 'checkAnswer')));
  pass('The second sign-in received the ready export in the initial HTML and downloaded its saved work.');

  const third = await signIn(outsider);
  await api(third, endpoint + '/exports/' + job.id, 'GET', null, 404);
  await api(third, endpoint + '/exports/' + job.id + '/download', 'GET', null, 404);
  await api(third, endpoint + '/exports/' + job.id, 'GET', null, 409, first.profile.personId);
  const anonymous = await browser.newPage();
  const denied = await anonymous.request.get(origin + endpoint + '/exports/' + job.id + '/download');
  assert.equal(denied.status(), 401);
  pass('A different account and an anonymous browser were refused the export.');

  await api(second, endpoint + '/deletions', 'POST', { version: 1, commandId: randomUUID(), confirmation: 'WRONG' }, 400);
  if (!status.deletionJob) {
    await second.page.getByRole('button', { name: 'Request account deletion' }).click();
    const confirm = second.page.getByRole('dialog', { name: 'Confirm deletion request' });
    assert.ok(await confirm.getByRole('button', { name: 'Submit request' }).isDisabled());
    await confirm.getByLabel('Type DELETE to confirm').fill('DELETE');
    await confirm.getByRole('button', { name: 'Submit request' }).click();
    await second.page.getByText('Awaiting review', { exact: true }).waitFor();
  }
  const restored = await privacyPage(first);
  assert.match(restored, /Awaiting review/);
  assert.ok((await liveIdentity(first.page))?.personId === first.profile.personId);
  pass('Deletion intake required confirmation, remained awaiting review, and restored on the other sign-in.');
  const mobileFits = await second.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  assert.ok(mobileFits, 'Privacy screen overflows the 390-pixel viewport.');
  await second.page.screenshot({ path: join(evidence, 'privacy-mobile.png'), fullPage: true });
  await first.page.screenshot({ path: join(evidence, 'privacy-desktop.png'), fullPage: true });
  pass('Mobile and desktop Privacy views fit their viewports.');
  report.passed = true;
} finally {
  await browser.close();
  await writeFile(join(evidence, 'receipt.json'), JSON.stringify(report, null, 2) + '\n');
}
