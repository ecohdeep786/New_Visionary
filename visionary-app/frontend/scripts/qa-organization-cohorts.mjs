import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { loginViaUi } from './qa-session.mjs';

const origin = process.env.VISIONARY_COHORT_QA_ORIGIN ?? 'http://localhost:5220';
const revision = process.env.VISIONARY_COHORT_QA_COMMIT;
const evidence = process.argv[2];
assert.match(origin, /^http:\/\/(localhost|127\.0\.0\.1):\d+$/);
assert.match(revision ?? '', /^[a-f0-9]{40}$/);
assert.ok(evidence, 'Provide a private evidence directory.');
const password = process.env.VISIONARY_ORG_QA_PASSWORD;
const accounts = ['OWNER','ADMIN','MEMBER'].map(role => ({ email: process.env['VISIONARY_ORG_QA_' + role + '_EMAIL'], password }));
for (const account of accounts) assert.ok(account.email?.endsWith('@example.test') && account.password);
assert.equal(new Set(accounts.map(account => account.email)).size, 3);
const [owner, admin, member] = accounts;
const workspace = process.env.VISIONARY_ORG_QA_WORKSPACE;
const unapproved = process.env.VISIONARY_ORG_QA_UNAPPROVED;
const other = process.env.VISIONARY_ORG_QA_OTHER;
for (const id of [workspace, unapproved, other]) assert.match(id ?? '', /^org-demo-[a-z0-9-]+$/);
assert.equal(new Set([workspace, unapproved, other]).size, 3);

const basePath = '/dashboard/cohorts';
const apiPath = id => '/api/workspaces/' + id + '/organization';
const cohortPath = apiPath(workspace) + '/cohorts';
const run = { revision, passed: false, environment: 'Disposable PostgreSQL and Firebase with the product renderer', checks: [] };
const name = 'Evening lab ' + Date.now().toString(36);
const purpose = 'Practice source review and peer feedback.';
const edited = 'Review the official source before the lab.';
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--no-proxy-server'] });
const errors = [];
const mark = line => { run.checks.push(line); console.log(line); };

async function login(account, width = 1440) {
  const page = await browser.newPage({ viewport: { width, height: 920 } });
  page.setDefaultTimeout(20000);
  page.on('pageerror', error => errors.push(error.message));
  await loginViaUi(page, origin, account);
  const me = await (await page.request.get(origin + '/api/auth/me?passive=1')).json();
  assert.ok(me.id && me.identity === 'organization' && me.email === account.email && me.account_features?.organization_cohorts);
  return { page, uid: me.id };
}

async function api(device, endpoint = cohortPath, expected = 200, command) {
  const headers = { 'X-Visionary-Account': device.uid };
  if (command) {
    const csrf = await (await device.page.request.get(origin + '/api/auth/csrf')).json();
    assert.ok(csrf.token);
    Object.assign(headers, { Origin: origin, 'X-CSRF-Token': csrf.token });
  }
  const response = await device.page.request.fetch(origin + endpoint, {
    headers, method: command ? 'POST' : 'GET', ...(command && { data: command }),
  });
  const data = await response.json();
  assert.equal(response.status(), expected, endpoint + ' ' + data.message);
  if (expected === 200) assert.match(response.headers()['cache-control'], /no-store/);
  return data;
}

async function pageHtml(device) {
  const response = await device.page.goto(origin + basePath, { waitUntil: 'domcontentloaded' });
  assert.equal(response.status(), 200);
  assert.match(response.headers()['cache-control'], /no-store/);
  assert.equal(response.headers()['x-visionary-revision'], revision);
  return (await response.text()).replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
}

const command = (action, expectedRevision, fields) => ({ version: 1, commandId: randomUUID(), action, expectedRevision, ...fields });
const button = (device, name) => device.page.getByRole('button', { name, exact: true });

function observed(device, action) {
  return device.page.waitForResponse(response => response.url() === origin + cohortPath &&
    response.request().method() === 'POST' && response.request().postDataJSON()?.action === action);
}

async function act(device, action, click, status = 200) {
  const waiting = observed(device, action);
  await click();
  const response = await waiting;
  const data = await response.json();
  assert.equal(response.status(), status, data.message);
  return { data, command: response.request().postDataJSON() };
}

async function reviewedSave(device, expect = 200) {
  await button(device, 'Review cohort').click();
  await device.page.getByRole('dialog', { name: 'Save this cohort?' }).waitFor();
  return act(device, 'save', () => button(device, 'Save cohort').click(), expect);
}

try {
  await mkdir(evidence, { recursive: true });
  const a = await login(admin);
  const initial = await api(a);
  if (initial.draft.value.name || initial.draft.value.purpose || initial.draft.value.cohortId) {
    await api(a, cohortPath, 200, command('draft', initial.draft.revision, {
      value: { name: '', purpose: '', cohortId: null, baseRevision: null },
    }));
  }
  await pageHtml(a);
  await button(a, 'Create cohort').click();
  await act(a, 'draft', async () => {
    await a.page.getByLabel('Cohort name', { exact: true }).fill(name);
    await a.page.getByLabel('Purpose', { exact: true }).fill(purpose);
  });
  await a.page.getByText('Saved to your account', { exact: true }).first().waitFor();
  const savedDraft = (await api(a)).draft;
  assert.equal(savedDraft.value.name, name);
  await api(a, cohortPath, 409, command('draft', savedDraft.revision - 1, { value: { ...savedDraft.value, purpose: 'Stale draft' } }));

  const b = await login(admin, 390);
  const restored = await pageHtml(b);
  assert.ok(restored.includes(name) && restored.includes(purpose) && restored.includes('Cohort name'), 'Initial mobile HTML restored the cohort draft.');
  assert.equal(await b.page.getByLabel('Cohort name', { exact: true }).inputValue(), name);
  assert.ok(await b.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await b.page.screenshot({ path: join(evidence, 'cohort-draft-mobile.png'), fullPage: true });
  assert.ok(!(await api(a)).items.some(item => item.name === name));
  const created = await reviewedSave(b);
  const id = created.data.cohortId;
  await b.page.getByRole('heading', { name, exact: true }).waitFor();
  assert.equal((await api(a, cohortPath, 200, created.command)).replayed, true);
  await api(a, cohortPath, 409, { ...created.command, expectedRevision: created.command.expectedRevision + 1 });
  assert.ok((await pageHtml(a)).includes(name));
  assert.equal((await api(a)).position.cohortId, id);
  mark('Independent administrator sessions restored the exact draft and selected cohort. Stale writes and changed replay were rejected.');

  await button(a, 'Add a person').click();
  const eligible = a.page.getByLabel('Workspace member', { exact: true });
  await eligible.selectOption({ label: 'Casey Ali · Member' });
  const added = await act(a, 'member', () => button(a, 'Add member').click());
  assert.equal((await api(b, cohortPath, 200, added.command)).replayed, true);
  await a.page.getByRole('button', { name: 'Remove Casey Ali', exact: true }).waitFor();
  assert.ok((await pageHtml(b)).includes('Casey Ali'));
  await b.page.getByRole('button', { name: 'Remove Casey Ali', exact: true }).waitFor();
  await a.page.screenshot({ path: join(evidence, 'cohort-roster-desktop.png'), fullPage: true });

  await button(b, 'Edit cohort').click();
  await act(b, 'draft', () => b.page.getByLabel('Purpose', { exact: true }).fill(edited));
  await b.page.getByText('Saved to your account', { exact: true }).first().waitFor();
  await act(a, 'member', () => a.page.getByRole('button', { name: 'Remove Casey Ali', exact: true }).click());
  const refused = await reviewedSave(b, 409);
  assert.equal(refused.data.code, 'cohort_draft_base_changed');
  await button(b, 'Review against current version').waitFor();
  assert.equal((await api(b)).draft.value.purpose, edited);
  await button(b, 'Review against current version').click();
  await act(b, 'draft', () => button(b, 'Keep my edits').click());
  await b.page.getByText('Saved to your account', { exact: true }).first().waitFor();
  await reviewedSave(b);
  assert.equal((await api(a)).selected.purpose, edited);
  mark('The same roster rendered on both sessions. A stale edit stayed saved and could be reviewed explicitly against the new cohort version.');

  await button(b, 'Archive cohort').click();
  await act(b, 'archive', () => b.page.getByRole('dialog', { name: 'Archive this cohort?' }).getByRole('button', { name: 'Archive cohort' }).click());
  await button(b, 'Restore cohort').waitFor();
  await b.page.getByLabel('Cohort status', { exact: true }).selectOption('archived');
  await b.page.getByLabel('Search cohorts', { exact: true }).fill(name);
  await act(b, 'position', () => button(b, 'Apply filters').click());
  const archived = await api(a);
  assert.equal(archived.position.status, 'archived');
  assert.equal(archived.position.search, name);
  assert.equal(archived.position.cohortId, id);
  assert.ok(archived.selected.archivedAt);
  const reopened = await pageHtml(a);
  assert.ok(reopened.includes('Restore cohort') && reopened.includes(name));
  await button(a, 'Restore cohort').click();
  await act(a, 'archive', () => a.page.getByRole('dialog', { name: 'Restore this cohort?' }).getByRole('button', { name: 'Restore cohort' }).click());
  assert.equal((await api(b)).selected.archivedAt, null);
  mark('Archive and restore preserved the cohort and account-specific filters across sessions.');

  const signedOwner = await login(owner);
  const owned = await api(signedOwner, cohortPath + '?cohortId=' + id);
  assert.equal(owned.selected.id, id);
  const wrongWorkspace = await api(signedOwner, apiPath(other) + '/cohorts');
  assert.equal(wrongWorkspace.selected, null);
  await api(signedOwner, apiPath(other) + '/cohorts?cohortId=' + id, 404);
  const foreign = await api(signedOwner, apiPath(other) + '/people');
  assert.ok(foreign.entries.length);
  await api(signedOwner, cohortPath, 404, command('member', owned.selected.revision, {
    cohortId: id, memberId: foreign.entries[0].id, add: true,
  }));
  await api(signedOwner, apiPath(unapproved) + '/cohorts', 404);
  const ordinary = await login(member);
  await api(ordinary, cohortPath, 404);
  await api(ordinary, cohortPath, 404, command('position', 0, { value: { status: 'all', search: '', cohortId: null, after: null } }));
  const audit = await api(a, apiPath(workspace) + '/audit?period=7&source=all');
  for (const action of ['created','member_added','member_removed','updated','archived','restored']) {
    assert.equal(audit.entries.filter(event => event.reference === id && event.operation === 'organization.cohort.' + action).length, 1);
  }
  assert.ok(audit.entries.some(event => event.reference === id && event.target === 'organizationCohort'));
  assert.ok(!JSON.stringify(audit).includes(edited));
  const pageLabel = 'Cohort page fixture';
  const filter = cohortPath + '?status=active&search=' + encodeURIComponent(pageLabel);
  const list = await api(a, filter);
  if (!list.next) {
    let lastRevision = (await api(a)).draft.revision;
    for (let index = list.items.length + 1; index <= 17; index++) {
      const draft = await api(a, cohortPath, 200, command('draft', lastRevision, {
        value: { name: pageLabel + ' ' + index, purpose: '', cohortId: null, baseRevision: null },
      }));
      lastRevision = (await api(a, cohortPath, 200, command('save', draft.revision, { confirmed: true }))).revision;
    }
  }
  await pageHtml(a);
  await a.page.getByLabel('Cohort status', { exact: true }).selectOption('active');
  await a.page.getByLabel('Search cohorts', { exact: true }).fill(pageLabel);
  await act(a, 'position', () => button(a, 'Apply filters').click());
  await act(a, 'position', () => button(a, 'Older cohorts').click());
  const older = await api(a);
  assert.ok(older.position.after && older.position.search === pageLabel && older.items.length > 0);
  const mobile = await pageHtml(b);
  assert.ok(mobile.includes(older.items[0].name) && mobile.includes('First page'));
  const samePage = await api(b);
  assert.deepEqual(samePage.position, older.position);
  assert.deepEqual(samePage.items.map(row => row.id), older.items.map(row => row.id));
  mark('The saved search and older cohort page rendered with the same rows after a second sign-in.');
  assert.deepEqual(errors, []);
  mark('Organization staff saw redacted audit events exactly once. Members, unapproved workspaces and copied IDs from another workspace were refused.');
  run.passed = true;
} finally {
  await browser.close();
  await writeFile(join(evidence, 'receipt.json'), JSON.stringify(run, null, 2) + '\n');
}
