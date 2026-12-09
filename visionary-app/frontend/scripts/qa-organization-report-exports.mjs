import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { loginViaUi } from './qa-session.mjs';

const origin = process.env.VISIONARY_ORG_EXPORT_QA_ORIGIN ?? 'http://localhost:5220';
const revision = process.env.VISIONARY_ORG_EXPORT_QA_COMMIT;
const fixture = resolve(process.env.VISIONARY_ORG_EXPORT_QA_FIXTURE ?? '');
const evidence = process.argv[2];
assert.match(origin, /^http:\/\/(localhost|127\.0\.0\.1):\d+$/);
assert.match(revision ?? '', /^[a-f0-9]{40}$/);
assert.match(fixture, /Temp[\\/]visionary-live-product-worktree[\\/]report-preview-\d+$/i);
assert.ok(evidence);
const identities = ['ADMIN','OWNER','MEMBER'].map(role => ({
  email: process.env['VISIONARY_ORG_QA_' + role + '_EMAIL'], password: process.env.VISIONARY_ORG_QA_PASSWORD,
}));
for (const identity of identities) assert.ok(identity.email?.endsWith('@example.test') && identity.password);
assert.equal(new Set(identities.map(x => x.email)).size, 3);
const [admin, owner, member] = identities;
const workspace = process.env.VISIONARY_ORG_QA_WORKSPACE;
const other = process.env.VISIONARY_ORG_QA_OTHER;
for (const id of [workspace,other]) assert.match(id ?? '', /^org-demo-[a-z0-9-]+$/);
assert.notEqual(workspace,other);

const root = id => '/api/workspaces/' + id + '/organization';
const analytics = root(workspace) + '/analytics', exports = analytics + '/exports';
const pagePath = '/dashboard/analytics';
const receipt = { revision, environment: 'Disposable PostgreSQL, Firebase and isolated private object endpoint', checks: [], passed: false };
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--no-proxy-server'] });
const errors = [];
function mark(check) { receipt.checks.push(check); console.log(check); }

async function login(identity, width = 1440) {
  const page = await browser.newPage({ viewport: { width, height: 940 }, acceptDownloads: true });
  page.setDefaultTimeout(28000);
  page.on('pageerror', error => errors.push(error.message));
  await loginViaUi(page, origin, identity);
  const profile = await (await page.request.get(origin + '/api/auth/me?passive=1')).json();
  assert.ok(profile.id && profile.identity === 'organization' && profile.email === identity.email &&
    profile.account_features.organization_report_exports);
  return { page, uid: profile.id };
}

async function api(device, path, body, status = 200, attachment = false) {
  const headers = { 'X-Visionary-Account': device.uid };
  if (body) {
    const csrf = await (await device.page.request.get(origin + '/api/auth/csrf')).json();
    assert.ok(csrf.token);
    Object.assign(headers, { Origin: origin, 'X-CSRF-Token': csrf.token });
  }
  const response = await device.page.request.fetch(origin + path, { headers, method: body ? 'POST' : 'GET', ...(body && { data: body }) });
  assert.equal(response.status(), status, path + ' ' + (await response.text()).slice(0,140));
  if (status < 300) assert.match(response.headers()['cache-control'], /no-store/);
  if (attachment) return response;
  return response.json();
}

async function html(device, path = pagePath) {
  const response = await device.page.goto(origin + path, { waitUntil: 'domcontentloaded' });
  assert.equal(response.status(), 200);
  assert.equal(response.headers()['x-visionary-revision'], revision);
  assert.match(response.headers()['cache-control'], /no-store/);
  return (await response.text()).replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
}

async function capture(device) {
  const prior = await api(device, analytics);
  const result = await api(device, analytics + '/position', { version: 1, action: 'capture', commandId: randomUUID(),
    expectedRevision: prior.revision, filters: { period: 7, cohortId: null, source: 'all' } });
  const current = await api(device, analytics);
  assert.equal(current.report.id, result.snapshotId);
  return current.report;
}

try {
  await mkdir(evidence, { recursive: true });
  const first = await login(admin);
  const report = await capture(first);
  const statusPath = exports + '?snapshotId=' + report.id;
  const startPage = await html(first);
  assert.ok(startPage.includes('Saved snapshot') && startPage.includes('Prepare report export'));
  const requested = first.page.waitForResponse(response => response.url() === origin + exports && response.request().method() === 'POST');
  await first.page.getByRole('button', { name: 'Prepare report export', exact: true }).click();
  const received = await requested;
  assert.equal(received.status(),201,await received.text());
  const { job } = await received.json();
  const body = received.request().postDataJSON();
  assert.equal(job.state,'queued');
  assert.equal(job.snapshotId,report.id);
  assert.equal(job.sourceRevision,report.sourceRevision);
  for (const retry of [body,{ ...body, commandId: randomUUID() }]) {
    const existing = await api(first,exports,retry);
    assert.equal(existing.created,false);
    assert.equal(existing.job.id,job.id);
  }
  assert.deepEqual((await api(first,statusPath)).job,job);
  assert.ok(!JSON.stringify(job).includes('generation') && !JSON.stringify(job).includes('https://'));
  const mobile = await login(admin,390);
  const queued = await html(mobile);
  assert.ok(queued.includes('Export queued.'));
  assert.deepEqual((await api(mobile,statusPath)).job,job);
  await mobile.page.screenshot({ path: join(evidence,'queued-report-mobile.png'), fullPage: true });
  mark('The initial HTML on a second sign-in resumed the same queued snapshot. Replays and another request converged on one job.');

  const downloadPath = exports + '/' + job.id + '/download';
  await api(first,downloadPath,undefined,404);
  const different = await login(owner);
  assert.equal((await api(different,statusPath)).job,null);
  await api(different,downloadPath,undefined,404);
  await api(different,root(other) + '/analytics/exports/' + job.id + '/download',undefined,404);
  const ordinary = await login(member);
  await api(ordinary,statusPath,undefined,404);
  await api(ordinary,downloadPath,undefined,404);
  await api(ordinary,exports,{ version: 1, commandId: randomUUID(), snapshotId: report.id },404);

  await writeFile(join(fixture,'run-worker'),'go',{flag:'wx'});
  await first.page.getByText('Report ready to download.',{exact:true}).waitFor({timeout:40000});
  const reloaded = await html(mobile);
  assert.ok(reloaded.includes('Report ready to download.') && reloaded.includes('Download available until'));
  assert.equal((await api(mobile,statusPath)).job.id,job.id);
  assert.ok(await mobile.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await first.page.getByRole('heading',{name:'Report export',exact:true}).scrollIntoViewIfNeeded();
  await first.page.screenshot({ path: join(evidence,'ready-report-desktop.png'), fullPage: true });
  const transfer = mobile.page.waitForEvent('download');
  await mobile.page.getByRole('button',{name:'Download report',exact:true}).click();
  const download = await transfer;
  assert.equal(download.suggestedFilename(),'visionary-organization-report.json');
  const bytes = await readFile(await download.path());
  assert.ok(bytes.length > 0 && bytes.length <= 65536);
  const archive = JSON.parse(bytes);
  assert.equal(archive.workspaceId,workspace);
  assert.equal(archive.snapshotId,report.id);
  assert.equal(archive.sourceRevision,report.sourceRevision);
  assert.equal(archive.periodStart,report.periodStart);
  assert.deepEqual(archive.metrics,report.metrics);
  assert.equal(archive.activity.length,report.period);
  assert.ok(!Object.hasOwn(archive,'uid') && !Object.hasOwn(archive,'artifact'));
  await mobile.page.getByText('Report download started.',{exact:true}).waitFor();
  const history = await api(first,root(workspace) + '/audit?period=7&source=workspace');
  for (const action of ['requested','ready','download_authorized']) {
    const events = history.entries.filter(event => event.operation === 'organization.report_export.'+action && event.reference === job.id);
    assert.equal(events.length,1);
    assert.equal(events[0].target,'organizationReportExport');
  }
  assert.deepEqual(errors,[]);
  mark('The private worker prepared the pinned report, the mobile browser downloaded its exact bytes, and each authorized step was audited once.');
  mark('Queued files, copied job references and ordinary members could not obtain the attachment.');
  receipt.passed = true;
  receipt.jobId = job.id;
  receipt.snapshotId = report.id;
} finally {
  await browser.close();
  await writeFile(join(evidence,'receipt.json'),JSON.stringify(receipt,null,2)+'\n');
}
