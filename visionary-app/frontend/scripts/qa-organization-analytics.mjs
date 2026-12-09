import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { loginViaUi } from './qa-session.mjs';

const origin = process.env.VISIONARY_ANALYTICS_QA_ORIGIN ?? 'http://localhost:5220';
const revision = process.env.VISIONARY_ANALYTICS_QA_COMMIT;
const evidence = process.argv[2];
assert.match(origin, /^http:\/\/(localhost|127\.0\.0\.1):\d+$/);
assert.match(revision ?? '', /^[a-f0-9]{40}$/);
assert.ok(evidence, 'Provide a private evidence directory.');
const password = process.env.VISIONARY_ORG_QA_PASSWORD;
const accounts = ['OWNER','ADMIN','MEMBER'].map(role => ({ email: process.env['VISIONARY_ORG_QA_' + role + '_EMAIL'], password }));
for (const identity of accounts) assert.ok(identity.email?.endsWith('@example.test') && identity.password);
assert.equal(new Set(accounts.map(account => account.email)).size, 3);
const [owner, administrator, member] = accounts;
const workspace = process.env.VISIONARY_ORG_QA_WORKSPACE, other = process.env.VISIONARY_ORG_QA_OTHER;
const unapproved = process.env.VISIONARY_ORG_QA_UNAPPROVED;
for (const id of [workspace, other, unapproved]) assert.match(id ?? '', /^org-demo-[a-z0-9-]+$/);
assert.equal(new Set([workspace, other, unapproved]).size, 3);

const org = id => '/api/workspaces/' + id + '/organization';
const endpoint = org(workspace) + '/analytics';
const insights = org(workspace) + '/insights';
const cohorts = org(workspace) + '/cohorts';
const curriculum = org(workspace) + '/curriculum';
const route = '/dashboard/analytics';
const cohortName = 'Analytics lab ' + Date.now().toString(36);
const make = (action, expectedRevision, data) => ({ version: 1, action, expectedRevision, commandId: randomUUID(), ...data });
const receipt = { revision, environment: 'Disposable PostgreSQL and Firebase with the product renderer', passed: false, checks: [] };
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--no-proxy-server'] });
const errors = [];
const button = (device, name) => device.page.getByRole('button', { name, exact: true });
const mark = text => { receipt.checks.push(text); console.log(text); };

async function login(account, width = 1440) {
  const page = await browser.newPage({ viewport: { width, height: 920 } });
  page.setDefaultTimeout(22000);
  page.on('pageerror', error => errors.push(error.message));
  await loginViaUi(page, origin, account);
  const me = await (await page.request.get(origin + '/api/auth/me?passive=1')).json();
  assert.ok(me.id && me.identity === 'organization' && me.email === account.email && me.account_features?.organization_analytics);
  return { page, uid: me.id };
}

async function api(device, path = endpoint, expected = 200, body) {
  const headers = { 'X-Visionary-Account': device.uid };
  if (body) {
    const csrf = await (await device.page.request.get(origin + '/api/auth/csrf')).json();
    assert.ok(csrf.token);
    Object.assign(headers, { Origin: origin, 'X-CSRF-Token': csrf.token });
  }
  const response = await device.page.request.fetch(origin + path, { headers, method: body ? 'POST' : 'GET', ...(body && { data: body }) });
  const result = await response.json();
  assert.equal(response.status(), expected, path + ' ' + result.message);
  if (expected === 200) assert.match(response.headers()['cache-control'], /no-store/);
  return result;
}

async function html(device, path = route) {
  const response = await device.page.goto(origin + path, { waitUntil: 'domcontentloaded' });
  assert.equal(response.status(), 200);
  assert.match(response.headers()['cache-control'], /no-store/);
  assert.equal(response.headers()['x-visionary-revision'], revision);
  return (await response.text()).replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
}

async function action(device, kind, click, status = 200) {
  const wait = device.page.waitForResponse(response => response.url() === origin + endpoint + '/position' &&
    response.request().method() === 'POST' && response.request().postDataJSON()?.action === kind);
  await click();
  const response = await wait;
  const result = await response.json();
  assert.equal(response.status(), status, result.message);
  return { value: result, body: response.request().postDataJSON() };
}

async function chooseCohort(device, id) {
  const select = device.page.getByLabel('Cohort', { exact: true });
  for (let page = 0; page < 10; page++) {
    await select.waitFor();
    const exists = await select.evaluate((element, value) => Array.from(element.options).some(option => option.value === value), id);
    if (exists) {
      await select.selectOption(id);
      return;
    }
    const more = device.page.getByRole('link', { name: 'More cohorts', exact: true });
    assert.ok(await more.isVisible(), 'Expected the fixture cohort in the paged directory.');
    await Promise.all([
      device.page.waitForResponse(response => response.url().startsWith(origin + endpoint + '?') && response.request().method() === 'GET'),
      more.click(),
    ]);
  }
  assert.fail('Cohort directory never returned the fixture.');
}

try {
  await mkdir(evidence, { recursive: true });
  const a = await login(administrator);
  const cohortDraft = (await api(a, cohorts)).draft;
  const saved = await api(a, cohorts, 200, make('draft', cohortDraft.revision, {
    value: { name: cohortName, purpose: 'Disposable analytics fixture', cohortId: null, baseRevision: null },
  }));
  const made = await api(a, cohorts, 200, make('save', saved.revision, { confirmed: true }));
  const id = made.cohortId;
  const roster = await api(a, org(workspace) + '/people');
  const learner = roster.entries.find(row => row.role === 'MEMBER');
  assert.ok(learner);
  const added = await api(a, cohorts, 200, make('member', 1, { cohortId: id, memberId: learner.id, add: true }));
  const catalogue = await api(a, curriculum + '?cohortId=' + id);
  const release = catalogue.catalogue.releases[0];
  assert.ok(release);
  const selectedRelease = await api(a, curriculum + '?release=' + encodeURIComponent(release.id));
  const topic = selectedRelease.catalogue.topics[0];
  assert.ok(topic);
  const selectedSource = await api(a, curriculum + '?release=' + encodeURIComponent(release.id) + '&topic=' + encodeURIComponent(topic.id));
  const draft = await api(a, curriculum, 200, make('draft', selectedSource.draft.revision, {
    value: { cohortId: id, cohortRevision: added.revision, reference: selectedSource.catalogue.material.reference },
  }));
  const assignment = await api(a, curriculum, 200, make('assign', draft.revision, { confirmed: true }));

  await html(a);
  await chooseCohort(a, id);
  await a.page.getByLabel('Period', { exact: true }).selectOption('30');
  await a.page.getByLabel('Activity source', { exact: true }).selectOption('curriculum');
  const first = await action(a, 'capture', () => button(a, 'Capture snapshot').click());
  await a.page.getByRole('heading', { name: 'Saved snapshot', exact: true }).waitFor();
  await a.page.getByText('Snapshot captured and saved', { exact: true }).waitFor();
  const originReport = await api(a);
  assert.equal(originReport.report.id, first.value.snapshotId);
  assert.equal(originReport.report.cohortId, id);
  assert.deepEqual(originReport.filters, { period: 30, cohortId: id, source: 'curriculum' });
  assert.deepEqual(originReport.report.metrics, {
    activeCohorts: 1, activeAssignments: 1, cohortMembers: null, cohortChanges: 0, assigned: 1, withdrawn: 0,
  });
  const endDay = new Date(originReport.report.capturedAt.slice(0, 10) + 'T00:00:00Z').getTime();
  assert.equal(Date.parse(originReport.report.periodStart), endDay - 29 * 86400000);
  assert.equal((await api(a, endpoint + '/position', 200, first.body)).replayed, true);
  await api(a, endpoint + '/position', 409, { ...first.body, filters: { ...first.body.filters, period: 7 } });
  await a.page.screenshot({ path: join(evidence, 'analytics-snapshot-desktop.png'), fullPage: true });
  mark('The snapshot captured the correct cohort, date interval and curriculum counts. A small member count was suppressed and replay preserved the snapshot ID.');

  await action(a, 'position', () => button(a, 'Activity by day').click());
  const newest = await api(a);
  assert.equal(newest.report.activity.items[0].day, originReport.report.capturedAt.slice(0, 10));
  assert.equal(newest.report.activity.items[0].assigned, 1);
  await action(a, 'position', () => button(a, 'Older days').click());
  const older = await api(a);
  assert.ok(older.position.activityAfter && older.report.activity.hasNewer);
  const b = await login(administrator, 390);
  const restored = await html(b);
  assert.ok(restored.includes('Daily activity table') && restored.includes(cohortName));
  assert.equal(await b.page.getByLabel('Activity source', { exact: true }).inputValue(), 'curriculum');
  assert.ok(await b.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  const pinned = await api(b);
  assert.deepEqual(pinned.position, older.position);
  assert.deepEqual(pinned.report, older.report);
  await b.page.screenshot({ path: join(evidence, 'analytics-activity-mobile.png'), fullPage: true });
  mark('A separate sign-in reopened the same source, cohort and older activity page in server-rendered HTML.');

  await api(a, curriculum, 200, make('withdraw', 1, { assignmentId: assignment.assignmentId, confirmed: true }));
  assert.deepEqual((await api(b)).report, pinned.report);
  const second = await action(b, 'capture', () => button(b, 'Capture snapshot').click());
  const fresh = await api(a);
  assert.equal(fresh.report.id, second.value.snapshotId);
  assert.notEqual(fresh.report.sourceRevision, pinned.report.sourceRevision);
  assert.deepEqual(fresh.filters, pinned.filters);
  assert.equal(fresh.report.metrics.activeAssignments, 0);
  assert.equal(fresh.report.metrics.assigned, 1);
  assert.equal(fresh.report.metrics.withdrawn, 1);
  const old = await api(a, endpoint + '?snapshotId=' + pinned.report.id);
  assert.equal(old.report.sourceRevision, pinned.report.sourceRevision);
  assert.deepEqual(old.report.metrics, pinned.report.metrics);

  const history = await html(a);
  assert.ok(history.includes('Snapshot history'));
  const oldRow = a.page.getByRole('listitem').filter({ hasText: cohortName }).filter({
    has: a.page.getByRole('button', { name: 'View snapshot', exact: true }),
  }).first();
  await action(a, 'position', () => oldRow.getByRole('button', { name: 'View snapshot', exact: true }).click());
  assert.equal((await api(b)).report.id, pinned.report.id);
  const insightDoc = await html(b, '/dashboard/insights');
  assert.ok(insightDoc.includes('Organization insights') && insightDoc.includes('Busiest day'));
  const derived = await api(b, insights);
  assert.equal(derived.insights.sourceRevision, pinned.report.sourceRevision);
  assert.equal(derived.insights.busiest.assigned, 1);
  assert.equal(derived.insights.busiest.withdrawn, 0);
  await api(a, endpoint + '/position', 409, make('position', 0, { position: pinned.position }));
  mark('New activity produced a new snapshot while the earlier counts and revision stayed unchanged. Insights used the selected historical snapshot.');

  const signedOwner = await login(owner);
  assert.equal((await api(signedOwner, endpoint + '?snapshotId=' + pinned.report.id)).report.id, pinned.report.id);
  await api(signedOwner, org(other) + '/analytics?snapshotId=' + pinned.report.id, 404);
  await api(signedOwner, org(unapproved) + '/analytics', 404);
  const foreignView = await api(signedOwner, org(other) + '/analytics');
  await api(signedOwner, org(other) + '/analytics/position', 404, make('capture', foreignView.revision, {
    filters: { period: 30, source: 'all', cohortId: id },
  }));
  const ordinary = await login(member);
  await api(ordinary, endpoint, 404);
  await api(ordinary, insights, 404);
  await api(ordinary, endpoint + '/position', 404, make('capture', 0, { filters: { period: 7, source: 'all', cohortId: null } }));
  const audit = await api(a, org(workspace) + '/audit?period=7&source=workspace');
  for (const snapshot of [first.value.snapshotId, second.value.snapshotId]) {
    assert.equal(audit.entries.filter(row => row.operation === 'organization.analytics.captured' &&
      row.target === 'organizationAnalytics' && row.reference === snapshot).length, 1);
  }
  assert.ok(!JSON.stringify(audit).includes(pinned.report.sourceRevision));
  assert.deepEqual(errors, []);
  mark('Audit recorded each capture once. Ordinary members, unapproved workspaces and copied cross-workspace IDs were denied.');
  receipt.passed = true;
} finally {
  await browser.close();
  await writeFile(join(evidence, 'receipt.json'), JSON.stringify(receipt, null, 2) + '\n');
}
