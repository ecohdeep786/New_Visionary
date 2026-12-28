import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import postgres from '../../backend/tests/contracts/data-01/postgres-fixture.cjs';
import { loginViaUi } from './qa-session.mjs';

const origin = process.env.VISIONARY_ORG_QA_ORIGIN ?? 'http://localhost:5220';
assert.match(origin, /^http:\/\/(localhost|127\.0\.0\.1):\d+$/);
const evidence = process.argv[2];
assert.ok(evidence, 'Provide a private evidence directory.');
const password = process.env.VISIONARY_ORG_QA_PASSWORD;
const owner = { email: process.env.VISIONARY_ORG_QA_OWNER_EMAIL, password };
const admin = { email: process.env.VISIONARY_ORG_QA_ADMIN_EMAIL, password };
const member = { email: process.env.VISIONARY_ORG_QA_MEMBER_EMAIL, password };
const workspaceId = process.env.VISIONARY_ORG_QA_WORKSPACE;
const unapproved = process.env.VISIONARY_ORG_QA_UNAPPROVED;
const revocable = process.env.VISIONARY_ORG_QA_REVOCABLE;
for (const account of [owner, admin, member]) assert.ok(account.email?.endsWith('@example.test') && account.password);
assert.equal(new Set([owner.email, admin.email, member.email]).size, 3);
for (const id of [workspaceId, unapproved, revocable]) assert.match(id, /^org-demo-[a-z0-9-]+$/);
const database = postgres.testUrl();
assert.equal(database.pathname, '/visionary_data_test_kan42');
assert.match(database.searchParams.get('schema'), /^data02_[a-f0-9]{32}$/);
assert.equal(database.username, 'data02m_' + database.searchParams.get('schema').slice(7));
const db = postgres.client(database);
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--no-proxy-server'] });
const sha = process.env.VISIONARY_ORG_QA_COMMIT;
const record = { revision: sha ?? null, passed: false, environment: 'Disposable PostgreSQL and Firebase with the product renderer', checks: [] };
const errors = [];
const path = (workspace, resource) => '/api/workspaces/' + workspace + '/organization/' + resource;
const mark = message => { record.checks.push(message); console.log(message); };

async function signIn(account, width = 1440) {
  const page = await browser.newPage({ viewport: { width, height: 920 } });
  page.on('pageerror', error => errors.push(error.message));
  await loginViaUi(page, origin, account);
  const me = await (await page.request.get(origin + '/api/auth/me?passive=1')).json();
  assert.ok(me?.id && me.identity === 'organization' && me.email === account.email && me.account_features.organization);
  return { page, uid: me.id };
}

async function api(device, endpoint, method = 'GET', payload, status = 200, uid = device.uid) {
  const headers = { 'X-Visionary-Account': uid };
  if (method === 'POST') {
    const csrf = await (await device.page.request.get(origin + '/api/auth/csrf')).json();
    Object.assign(headers, { 'X-CSRF-Token': csrf.token, Origin: origin });
  }
  const response = await device.page.request.fetch(origin + endpoint, { headers, method, ...(payload && { data: payload }) });
  assert.equal(response.status(), status, endpoint.split('?')[0] + ' ' + JSON.stringify((await response.json()).message ?? ''));
  if (status < 300) assert.match(response.headers()['cache-control'], /no-store/);
  return response.json();
}

async function document(device, route) {
  const response = await device.page.goto(origin + route, { waitUntil: 'domcontentloaded' });
  assert.equal(response.status(), 200);
  assert.match(response.headers()['cache-control'], /no-store/);
  if (sha) assert.equal(response.headers()['x-visionary-revision'], sha);
  return (await response.text()).replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
}

async function change(device, action) {
  const waiting = device.page.waitForResponse(response =>
    response.url() === origin + path(workspaceId, 'audit/position') && response.request().method() === 'POST');
  await action();
  assert.equal((await waiting).status(), 200);
  await device.page.getByText('Saved to your account', { exact: true }).waitFor({ timeout: 15000 });
}

try {
  await mkdir(evidence, { recursive: true });
  const [identity] = await db.$queryRaw`SELECT current_user AS role, current_schema() AS schema`;
  assert.deepEqual(identity, { role: database.username, schema: database.searchParams.get('schema') });
  const a = await signIn(owner);
  const roster = await document(a, '/dashboard/people');
  assert.match(roster, /Northstar Learning Studio/);
  assert.match(roster, /Workspace members/);
  assert.match(roster, /Morgan Lane/);
  assert.match(roster, /Riley Park/);
  assert.match(roster, /Casey Ali/);
  const admins = await document(a, '/dashboard/people?role=ADMIN');
  assert.match(admins, /Riley Park/);
  assert.doesNotMatch(admins, /Casey Ali/);
  await a.page.getByRole('heading', { name: 'Workspace members' }).waitFor();
  await a.page.screenshot({ path: join(evidence, 'organization-people.png') });
  mark('People server-rendered the three current memberships and filtered the administrator.');

  const initial = await api(a, path(workspaceId, 'audit'));
  assert.ok(initial.entries.length > 0, 'Audit source contains recorded events.');
  assert.ok(/Audit history/.test(await document(a, '/dashboard/audit')), 'Initial Audit HTML contains the authenticated history.');
  const page = a.page;
  await page.getByLabel('Period', { exact: true }).selectOption('7');
  await page.getByLabel('Action source', { exact: true }).selectOption('membership');
  await change(a, () => page.getByRole('button', { name: 'Apply filters' }).click());
  await change(a, () => page.getByRole('button', { name: 'Older events' }).click());
  await page.getByRole('button', { name: 'Newer events' }).waitFor();
  await change(a, () => page.getByRole('button', { name: 'View details' }).first().click());
  await page.getByRole('heading', { name: /Invitation (issued|accepted)/ }).waitFor();
  const saved = await api(a, path(workspaceId, 'audit'));
  assert.equal(saved.position.period, 7);
  assert.equal(saved.position.source, 'membership');
  assert.ok(saved.position.cursor && saved.position.eventId && saved.entries.length > 0 && saved.entries.length < 20);
  const command = { version: 1, commandId: randomUUID(), expectedRevision: saved.revision, position: saved.position };
  assert.equal((await api(a, path(workspaceId, 'audit/position'), 'POST', command)).replayed, false);
  assert.equal((await api(a, path(workspaceId, 'audit/position'), 'POST', command)).replayed, true);
  await api(a, path(workspaceId, 'audit/position'), 'POST', { ...command, position: { ...saved.position, eventId: null } }, 409);
  mark('Filters, the older page, and an opened event saved together. Replay preserved the revision and conflicting reuse was refused.');

  await db.$executeRaw`INSERT INTO audit_events(id,uid,"workspaceId",operation,"actorType","resourceType",outcome,"createdAt")
    VALUES (${workspaceId+'-fresh-'+randomUUID()},${a.uid},${workspaceId},'invitation.issued','user','invitation','SUCCESS',CURRENT_TIMESTAMP)`;
  const b = await signIn(owner, 390);
  const mobile = await document(b, '/dashboard/audit');
  assert.match(mobile, /Newer events/);
  assert.match(mobile, /Close details/);
  assert.match(mobile, /Event details/);
  const restored = await api(b, path(workspaceId, 'audit'));
  assert.deepEqual(restored.position, saved.position);
  assert.equal(restored.asOf, saved.asOf);
  assert.deepEqual(restored.entries.map(row => row.id), saved.entries.map(row => row.id));
  await b.page.getByRole('button', { name: 'Close details' }).waitFor();
  assert.ok(await b.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await b.page.screenshot({ path: join(evidence, 'organization-audit-mobile.png'), fullPage: true });
  await a.page.screenshot({ path: join(evidence, 'organization-audit-desktop.png'), fullPage: true });
  mark('A second sign-in restored the saved page and opened event in SSR HTML after a new event was recorded.');

  const administrator = await signIn(admin);
  await api(administrator, path(workspaceId, 'audit'));
  const copied = new URLSearchParams({ period: '7', source: 'membership', cursor: saved.position.cursor });
  await api(administrator, path(workspaceId, 'audit?' + copied), 'GET', undefined, 409);
  const ordinary = await signIn(member);
  await api(ordinary, path(workspaceId, 'people'), 'GET', undefined, 404);
  await api(ordinary, path(workspaceId, 'audit'), 'GET', undefined, 404);
  await api(ordinary, path(workspaceId, 'audit'), 'GET', undefined, 409, a.uid);
  await api(a, path(unapproved, 'audit'), 'GET', undefined, 404);
  const scoped = await api(a, path(revocable, 'audit'));
  assert.ok(scoped.entries.some(row => row.actorKind === 'reviewer' && row.actorName === null));
  const withdrawn = await db.$executeRaw`UPDATE institution_approvals
    SET "revokedAt"=timezone('UTC',CURRENT_TIMESTAMP), "revokedByUid"='disposable-reviewer'
    WHERE id=${revocable+'-approval'} AND "workspaceId"=${revocable} AND "administratorUid"=${a.uid} AND "revokedAt" IS NULL`;
  assert.equal(withdrawn, 1);
  await api(a, path(revocable, 'audit'), 'GET', undefined, 404);
  assert.deepEqual(errors, []);
  mark('Wrong roles, another administrator using a copied cursor, and unapproved or withdrawn institutions were refused.');
  record.passed = true;
} finally {
  await Promise.all([browser.close(), db.$disconnect()]);
  await writeFile(join(evidence, 'receipt.json'), JSON.stringify(record, null, 2) + '\n');
}
