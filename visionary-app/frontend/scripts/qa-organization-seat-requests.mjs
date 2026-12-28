import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { loginViaUi } from './qa-session.mjs';

const origin = process.env.VISIONARY_SEATS_QA_ORIGIN ?? 'http://localhost:5220';
const revision = process.env.VISIONARY_SEATS_QA_COMMIT;
const evidence = process.argv[2];
assert.match(origin, /^http:\/\/(localhost|127\.0\.0\.1):\d+$/);
assert.match(revision ?? '', /^[a-f0-9]{40}$/);
assert.ok(evidence, 'Provide a private evidence directory.');

const password = process.env.VISIONARY_ORG_QA_PASSWORD;
const identities = ['OWNER', 'ADMIN', 'MEMBER'].map(role => ({
  email: process.env['VISIONARY_ORG_QA_' + role + '_EMAIL'], password,
}));
for (const identity of identities) assert.ok(identity.email?.endsWith('@example.test') && identity.password);
assert.equal(new Set(identities.map(identity => identity.email)).size, 3);
const [owner, admin, member] = identities;
const workspace = process.env.VISIONARY_ORG_QA_WORKSPACE;
const unapproved = process.env.VISIONARY_ORG_QA_UNAPPROVED;
for (const id of [workspace, unapproved]) assert.match(id ?? '', /^org-demo-[a-z0-9-]+$/);
assert.notEqual(workspace, unapproved);

const route = '/dashboard/subscription?section=seats';
const organizationApi = id => '/api/workspaces/' + id + '/organization';
const seatsApi = organizationApi(workspace) + '/billing/seat-requests';
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--no-proxy-server'] });
const receipt = { revision, passed: false, environment: 'Disposable PostgreSQL and Firebase with the product renderer', checks: [] };
const errors = [];
const mark = message => { receipt.checks.push(message); console.log(message); };

async function login(identity, width = 1440) {
  const page = await browser.newPage({ viewport: { width, height: 920 } });
  page.setDefaultTimeout(18000);
  page.on('pageerror', error => errors.push(error.message));
  await loginViaUi(page, origin, identity);
  const me = await (await page.request.get(origin + '/api/auth/me?passive=1')).json();
  assert.ok(me.id && me.identity === 'organization' && me.email === identity.email && me.account_features?.organization_seat_requests);
  return { page, uid: me.id };
}

async function request(device, endpoint, command) {
  const headers = { 'X-Visionary-Account': device.uid };
  if (!command) return device.page.request.get(origin + endpoint, { headers });
  const csrf = await (await device.page.request.get(origin + '/api/auth/csrf')).json();
  assert.ok(csrf.token);
  return device.page.request.post(origin + endpoint, {
    headers: { ...headers, Origin: origin, 'X-CSRF-Token': csrf.token }, data: command,
  });
}

async function read(device, endpoint = seatsApi, status = 200, command) {
  const response = await request(device, endpoint, command);
  const body = await response.json();
  assert.equal(response.status(), status, endpoint + ' returned ' + body.message);
  if (status < 300) assert.match(response.headers()['cache-control'], /no-store/);
  return body;
}

async function document(device) {
  const response = await device.page.goto(origin + route, { waitUntil: 'domcontentloaded' });
  assert.equal(response.status(), 200);
  assert.match(response.headers()['cache-control'], /no-store/);
  assert.equal(response.headers()['x-visionary-revision'], revision);
  return (await response.text()).replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
}

function actionResponse(device, action) {
  return device.page.waitForResponse(response => response.url() === origin + seatsApi &&
    response.request().method() === 'POST' && response.request().postDataJSON()?.action === action);
}

async function edit(device, seats, purpose) {
  const save = actionResponse(device, 'draft');
  await device.page.getByLabel('Requested seats', { exact: true }).fill(seats);
  await device.page.getByLabel('Purpose', { exact: true }).fill(purpose);
  assert.equal((await save).status(), 200);
  await device.page.getByText('Saved to your account', { exact: true }).waitFor();
  const current = await read(device);
  assert.deepEqual(current.draft.value, { seats, purpose });
  return current;
}

const command = (action, details) => ({ version: 1, commandId: randomUUID(), action, ...details });
const purpose = 'Reserve seats for the evening lab cohort.';

try {
  await mkdir(evidence, { recursive: true });
  const a = await login(owner);
  const existing = await read(a);
  if (existing.pending) await read(a, seatsApi, 200, command('withdraw', { requestId: existing.pending.id, confirmed: true }));
  const billing = await read(a, '/api/billing/account');
  const ssr = await document(a);
  assert.ok(ssr.includes('Organization seats and billing') && ssr.includes('Request seats'));
  const saved = await edit(a, '24', purpose);
  const stale = command('draft', { expectedRevision: saved.draft.revision - 1, value: { seats: '25', purpose } });
  const conflict = await read(a, seatsApi, 409, stale);
  assert.equal(conflict.code, 'seat_draft_changed');

  const b = await login(owner, 390);
  const restored = await document(b);
  assert.ok(restored.includes('value="24"') && restored.includes(purpose), 'A second sign-in received the saved draft in server HTML.');
  assert.equal(await b.page.getByLabel('Requested seats', { exact: true }).inputValue(), '24');
  assert.equal(await b.page.getByLabel('Purpose', { exact: true }).inputValue(), purpose);
  assert.ok(await b.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'The form fits the narrow viewport.');
  await b.page.screenshot({ path: join(evidence, 'seat-draft-mobile.png'), fullPage: true });
  mark('A second signed-in session restored both draft fields in server-rendered HTML. Stale edits returned a revision conflict.');

  await b.page.getByRole('button', { name: 'Review request', exact: true }).click();
  await b.page.getByRole('dialog', { name: 'Submit for billing review?' }).waitFor();
  assert.equal((await read(b)).pending, null);
  const creation = actionResponse(b, 'submit');
  await b.page.getByRole('button', { name: 'Submit request', exact: true }).click();
  const response = await creation;
  assert.equal(response.status(), 201, JSON.stringify(await response.json()));
  const first = await response.json();
  const submitted = response.request().postDataJSON();
  await b.page.getByRole('heading', { name: 'Pending review' }).waitFor();

  const replay = await read(b, seatsApi, 200, submitted);
  assert.equal(replay.replayed, true);
  assert.equal(replay.requestId, first.requestId);
  await read(b, seatsApi, 409, { ...submitted, expectedRevision: submitted.expectedRevision + 1 });
  await read(b, seatsApi, 400, { ...submitted, commandId: randomUUID(), confirmed: false });
  const open = await read(a);
  assert.deepEqual(open.draft.value, { seats: '', purpose: '' });
  assert.equal(open.pending.id, first.requestId);
  assert.ok((await document(a)).includes('24 requested seats'));
  await a.page.getByRole('heading', { name: 'Pending review' }).waitFor();
  await a.page.screenshot({ path: join(evidence, 'seat-pending-desktop.png'), fullPage: true });
  mark('Review required explicit confirmation. A retry returned the same request and another session saw the pending state and cleared draft.');

  await a.page.getByRole('button', { name: 'Withdraw request', exact: true }).click();
  const withdrawal = actionResponse(a, 'withdraw');
  await a.page.getByRole('button', { name: 'Confirm withdrawal', exact: true }).click();
  assert.equal((await withdrawal).status(), 200);
  await a.page.getByText('Seat request withdrawn.', { exact: true }).waitFor();
  const closed = await read(b);
  assert.equal(closed.pending, null);
  assert.ok(closed.history.some(row => row.id === first.requestId && row.status === 'withdrawn'));
  const historic = await document(b);
  assert.ok(historic.includes('24 requested seats') && historic.includes('Withdrawn'));
  mark('Withdrawal persisted in the other session and restored in request history.');

  const next = await edit(a, '28', 'Reserve seats for the next instructor-led cohort.');
  const outcomes = await Promise.all([a, b].map(device =>
    request(device, seatsApi, command('submit', { expectedRevision: next.draft.revision, confirmed: true }))));
  assert.deepEqual(outcomes.map(result => result.status()).sort(), [201, 409]);
  assert.equal((await read(b)).pending.seats, 28);
  const billingAfter = await read(a, '/api/billing/account');
  for (const field of ['plan', 'entitlement', 'subscription', 'pending', 'invoices']) {
    assert.deepEqual(billingAfter[field], billing[field]);
  }
  mark('Concurrent submissions committed one request. Plan, entitlement, subscription and invoices were unchanged.');

  const invalidAttempt = command('draft', { expectedRevision: 0, value: { seats: '24', purpose } });
  const administrator = await login(admin);
  const regular = await login(member);
  for (const device of [administrator, regular]) {
    await read(device, seatsApi, 404);
    await read(device, seatsApi, 404, invalidAttempt);
  }
  await read(a, organizationApi(unapproved) + '/billing/seat-requests', 404);
  const audit = await read(administrator, organizationApi(workspace) + '/audit?period=7&source=billing');
  const submittedActions = audit.entries.filter(row => row.operation === 'organization.seats.submitted');
  assert.ok(submittedActions.length >= 2);
  assert.ok(audit.entries.some(row => row.operation === 'organization.seats.withdrawn'));
  assert.ok(audit.entries.every(row => row.source === 'billing'));
  const metadata = JSON.stringify(audit);
  assert.ok(!metadata.includes(purpose) && !metadata.includes('"seats":') && !metadata.includes('"purpose":'));
  assert.deepEqual(errors, []);
  mark('Unauthorized billing reads and writes were refused. The administrator received audit metadata without draft fields or request purposes.');
  receipt.passed = true;
} finally {
  await browser.close();
  await writeFile(join(evidence, 'receipt.json'), JSON.stringify(receipt, null, 2) + '\n');
}
