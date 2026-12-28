import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { loginViaUi } from './qa-session.mjs';

const origin = process.env.VISIONARY_ORG_NOTICES_QA_ORIGIN ?? 'http://localhost:5220';
const revision = process.env.VISIONARY_ORG_NOTICES_QA_COMMIT;
const evidence = process.argv[2];
assert.match(origin, /^http:\/\/(localhost|127\.0\.0\.1):\d+$/);
assert.match(revision ?? '', /^[a-f0-9]{40}$/);
assert.ok(evidence);
const identities = ['OWNER','ADMIN','MEMBER'].map(role => ({
  email: process.env['VISIONARY_ORG_QA_' + role + '_EMAIL'], password: process.env.VISIONARY_ORG_QA_PASSWORD,
}));
for (const identity of identities) assert.ok(identity.email?.endsWith('@example.test') && identity.password);
assert.equal(new Set(identities.map(identity => identity.email)).size, 3);
const [owner, admin, member] = identities;
const workspace = process.env.VISIONARY_ORG_QA_WORKSPACE;
const other = process.env.VISIONARY_ORG_QA_OTHER;
const unapproved = process.env.VISIONARY_ORG_QA_UNAPPROVED;
for (const id of [workspace,other,unapproved]) assert.match(id ?? '', /^org-demo-[a-z0-9-]+$/);
assert.equal(new Set([workspace,other,unapproved]).size, 3);

const prefix = id => '/api/workspaces/' + id + '/organization';
const root = prefix(workspace), inbox = root + '/notifications', cohorts = root + '/cohorts', curriculum = root + '/curriculum';
const pagePath = '/dashboard/notifications';
const make = (action, fields = {}) => ({ version: 1, commandId: randomUUID(), action, ...fields });
const receipt = { revision, environment: 'Disposable PostgreSQL and Firebase with the product renderer', passed: false, checks: [] };
const errors = [];
const browser = await chromium.launch({ headless: true, channel: 'msedge', args: ['--no-proxy-server'] });
const record = message => { receipt.checks.push(message); console.log(message); };

async function login(identity, width = 1440) {
  const page = await browser.newPage({ viewport: { width, height: 940 } });
  page.setDefaultTimeout(22000);
  page.on('pageerror', err => errors.push(err.message));
  await loginViaUi(page, origin, identity);
  const me = await (await page.request.get(origin + '/api/auth/me?passive=1')).json();
  assert.ok(me.id && me.email === identity.email && me.identity === 'organization' && me.account_features.organization_notifications);
  return { page, uid: me.id };
}

async function request(device, path = inbox, body, expected = 200) {
  const headers = { 'X-Visionary-Account': device.uid };
  if (body) {
    const csrf = await (await device.page.request.get(origin + '/api/auth/csrf')).json();
    assert.ok(csrf.token);
    Object.assign(headers, { Origin: origin, 'X-CSRF-Token': csrf.token });
  }
  const response = await device.page.request.fetch(origin + path, { headers, method: body ? 'POST' : 'GET', ...(body && { data: body }) });
  const value = await response.json();
  assert.equal(response.status(), expected, path + ' ' + value.message);
  if (expected === 200) assert.match(response.headers()['cache-control'], /no-store/);
  return value;
}

async function html(device, path = pagePath) {
  const response = await device.page.goto(origin + path, { waitUntil: 'domcontentloaded' });
  assert.equal(response.status(), 200);
  assert.equal(response.headers()['x-visionary-revision'], revision);
  assert.match(response.headers()['cache-control'], /no-store/);
  return (await response.text()).replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
}

async function action({ page }, kind, run, validate = () => true) {
  const waiting = page.waitForResponse(response => {
    const req = response.request();
    if (response.url() !== origin + inbox || req.method() !== 'POST') return false;
    const input = req.postDataJSON();
    return input?.action === kind && validate(input);
  });
  await run();
  const response = await waiting;
  assert.equal(response.status(), 200, await response.text());
  return response.request().postDataJSON();
}
const button = (device, name) => device.page.getByRole('button', { name, exact: true });
const notice = (device, text, subject) => device.page.getByRole('listitem').filter({ hasText: subject }).filter({
  has: device.page.getByRole('heading', { name: text, exact: true }),
});

async function createCohort(device, name) {
  const current = await request(device, cohorts);
  const draft = await request(device, cohorts, make('draft', {
    expectedRevision: current.draft.revision, value: { name, purpose: 'Disposable browser notification fixture', cohortId: null, baseRevision: null },
  }));
  return request(device, cohorts, make('save', { expectedRevision: draft.revision, confirmed: true }));
}

async function assignTopic(device, cohortId) {
  const release = (await request(device, curriculum)).catalogue.releases[0];
  assert.ok(release);
  const path = curriculum + '?release=' + encodeURIComponent(release.id);
  const topic = (await request(device, path)).catalogue.topics[0];
  assert.ok(topic);
  const selected = await request(device, path + '&topic=' + encodeURIComponent(topic.id));
  const draft = await request(device, curriculum, make('draft', { expectedRevision: selected.draft.revision,
    value: { cohortId, cohortRevision: 1, reference: selected.catalogue.material.reference } }));
  return request(device, curriculum, make('assign', { expectedRevision: draft.revision, confirmed: true }));
}

try {
  await mkdir(evidence, { recursive: true });
  const a = await login(admin);
  const o = await login(owner);
  const restoreName = 'Notification rehearsal ' + Date.now().toString(36);
  const rotation = await createCohort(o, restoreName);
  let cohortRevision = 1;
  for (let i = 0; i < 24; i++) {
    const changed = await request(o, cohorts, make('archive', { cohortId: rotation.cohortId, archived: i % 2 === 0,
      expectedRevision: cohortRevision, confirmed: true }));
    cohortRevision = changed.revision;
  }
  const original = await createCohort(o, 'December learning ' + Date.now().toString(36));
  const assignment = await assignTopic(o, original.cohortId);
  const all = await request(a, inbox + '?filter=all');
  const published = all.items.find(row => row.targetId === assignment.assignmentId);
  const cohort = all.items.find(row => row.targetId === original.cohortId);
  assert.ok(published?.subject && cohort?.subject && all.next && !published.readAt && !cohort.readAt);
  const markup = await html(a, pagePath + '?filter=all');
  assert.ok(markup.includes('Organization updates') && markup.includes(cohort.subject) && markup.includes('Curriculum assigned'));
  const bell = a.page.locator('header').getByRole('link', { name: /^Notifications · \d+ unread$/ });
  await bell.waitFor();
  assert.equal(await bell.getAttribute('aria-label'), 'Notifications · ' + all.unread + ' unread');
  const open = await action(a, 'open', () => notice(a, 'Curriculum assigned', published.subject)
    .getByRole('button', { name: 'View notification', exact: true }).first().click());
  assert.equal(open.position.selectedId, published.id);
  const details = a.page.getByRole('region', { name: 'Curriculum assigned', exact: true });
  await details.getByText('Notification details', { exact: true }).waitFor();
  const target = await details.getByRole('link', { name: 'Open curriculum assignment', exact: true }).getAttribute('href');
  assert.equal(target, '/dashboard/curriculum?status=all&assignmentId=' + assignment.assignmentId);
  assert.ok((await request(a)).selected.readAt);
  assert.equal((await request(o, inbox + '?selectedId=' + published.id)).selected.readAt, null);
  assert.ok((await request(a, inbox, open)).replayed);
  const linked = await html(a, target);
  assert.ok(linked.includes(published.subject) && linked.includes('Close details'));
  await html(a, pagePath + '?filter=all');
  await action(a, 'read', () => notice(a, 'Cohort created', cohort.subject)
    .getByRole('button', { name: 'Mark as read', exact: true }).click());
  assert.ok((await request(a, inbox + '?selectedId=' + cohort.id)).selected.readAt);
  record('A separate owner’s real curriculum action reached the administrator inbox and bell in the initial HTML. Opening it marked the administrator’s copy and linked the exact assignment.');

  await html(a, pagePath + '?filter=all');
  await action(a, 'position', () => button(a, 'Unread').click(), body => body.position.filter === 'unread');
  await action(a, 'position', () => button(a, 'Older notifications').click(), body => Boolean(body.position.after));
  const oldPage = await request(a);
  assert.ok(oldPage.page.after && oldPage.items.length);
  const selected = oldPage.items[0];
  await action(a, 'open', () => button(a, 'View notification').first().click());
  const saved = await request(a);
  assert.equal(saved.page.selectedId, selected.id);
  assert.equal(saved.page.filter, 'unread');
  assert.equal(saved.page.after, oldPage.page.after);
  assert.ok(saved.selected.readAt);
  const b = await login(admin, 390);
  const mobile = await html(b);
  assert.ok(mobile.includes('Notification details') && mobile.includes('Latest notifications'));
  assert.deepEqual((await request(b)).page, saved.page);
  assert.equal((await request(b)).selected.readAt, saved.selected.readAt);
  assert.ok(await b.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await b.page.screenshot({ path: join(evidence, 'organization-notifications-mobile.png'), fullPage: true });
  record('An independent mobile sign-in restored the unread filter, older page, open notification and read timestamp.');

  await html(a, pagePath + '?filter=all');
  const list = a.page.getByRole('region', { name: 'Notification list' });
  await action(a, 'position', () => list.evaluate(node => { node.scrollTop = 340; }), body => body.position.scrollTop >= 300);
  await html(b);
  const restoredList = b.page.getByRole('region', { name: 'Notification list' });
  await b.page.waitForFunction(() => document.querySelector('[aria-label="Notification list"]')?.scrollTop >= 300);
  assert.ok(await restoredList.evaluate(node => node.scrollTop >= 300));
  await a.page.screenshot({ path: join(evidence, 'organization-notifications-desktop.png'), fullPage: true });
  record('The inbox scroll position reopened on a separate browser session.');

  const through = (await request(a, inbox + '/summary')).through;
  const newest = await createCohort(o, 'New after inbox review ' + Date.now().toString(36));
  const bulk = make('read-all', { through });
  await request(a, inbox, bulk);
  const fresh = await request(b, inbox + '?filter=unread');
  assert.deepEqual(fresh.items.map(item => item.targetId), [newest.cohortId]);
  assert.equal(fresh.unread, 1);
  assert.equal((await request(a, inbox, bulk)).replayed, true);
  await request(a, inbox, { ...bulk, through: fresh.through }, 409);
  await html(b, pagePath + '?filter=unread');
  await action(b, 'read-all', () => button(b, 'Mark all as read').click());
  assert.equal((await request(a, inbox + '/summary')).unread, 0);
  await b.page.getByText('You have no unread notifications.', { exact: true }).waitFor();
  await request(o, prefix(other) + '/notifications?selectedId=' + published.id, undefined, 404);
  await request(o, prefix(other) + '/notifications?after=' + published.id, undefined, 409);
  await request(o, prefix(unapproved) + '/notifications', undefined, 404);
  const ordinary = await login(member);
  await request(ordinary, inbox, undefined, 404);
  await request(ordinary, inbox, make('read', { eventId: published.id }), 404);
  await request(a, inbox, make('position', { expectedRevision: 0, position: saved.page }), 409);
  assert.deepEqual(errors, []);
  record('Bulk read kept an update created after the reviewed boundary unread. Replays, stale commands and copied cross-workspace references were verified.');
  receipt.passed = true;
} finally {
  await browser.close();
  await writeFile(join(evidence, 'receipt.json'), JSON.stringify(receipt, null, 2) + '\n');
}
