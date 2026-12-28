import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { loginViaUi } from './qa-session.mjs';

const origin = process.env.VISIONARY_CURRICULUM_QA_ORIGIN ?? 'http://localhost:5220';
const revision = process.env.VISIONARY_CURRICULUM_QA_COMMIT;
const evidence = process.argv[2];
assert.match(origin, /^http:\/\/(localhost|127\.0\.0\.1):\d+$/);
assert.match(revision ?? '', /^[a-f0-9]{40}$/);
assert.ok(evidence, 'Provide a private evidence directory.');

const password = process.env.VISIONARY_ORG_QA_PASSWORD;
const accounts = ['OWNER','ADMIN','MEMBER'].map(role => ({ email: process.env['VISIONARY_ORG_QA_' + role + '_EMAIL'], password }));
for (const account of accounts) assert.ok(account.email?.endsWith('@example.test') && account.password);
const [owner, administrator, member] = accounts;
assert.equal(new Set(accounts.map(account => account.email)).size, 3);
const workspace = process.env.VISIONARY_ORG_QA_WORKSPACE, other = process.env.VISIONARY_ORG_QA_OTHER;
const unapproved = process.env.VISIONARY_ORG_QA_UNAPPROVED;
for (const id of [workspace, other, unapproved]) assert.match(id ?? '', /^org-demo-[a-z0-9-]+$/);
assert.equal(new Set([workspace, other, unapproved]).size, 3);

const route = '/dashboard/curriculum';
const orgApi = id => '/api/workspaces/' + id + '/organization';
const curriculum = orgApi(workspace) + '/curriculum';
const cohortApi = orgApi(workspace) + '/cohorts';
const cohortName = 'Curriculum lab ' + Date.now().toString(36);
const empty = { cohortId: null, cohortRevision: null, reference: null };
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--no-proxy-server'] });
const receipt = { revision, passed: false, environment: 'Disposable PostgreSQL and Firebase with the product renderer', checks: [] };
const errors = [];
const mark = message => { receipt.checks.push(message); console.log(message); };
const button = (device, name) => device.page.getByRole('button', { name, exact: true });
const command = (action, expectedRevision, fields) => ({ version: 1, commandId: randomUUID(), action, expectedRevision, ...fields });

async function login(account, width = 1440) {
  const page = await browser.newPage({ viewport: { width, height: 920 } });
  page.setDefaultTimeout(20000);
  page.on('pageerror', error => errors.push(error.message));
  await loginViaUi(page, origin, account);
  const me = await (await page.request.get(origin + '/api/auth/me?passive=1')).json();
  assert.ok(me.id && me.identity === 'organization' && me.email === account.email && me.account_features?.organization_curriculum);
  return { page, uid: me.id };
}

async function api(device, endpoint = curriculum, status = 200, body) {
  const headers = { 'X-Visionary-Account': device.uid };
  if (body) {
    const csrf = await (await device.page.request.get(origin + '/api/auth/csrf')).json();
    assert.ok(csrf.token);
    Object.assign(headers, { Origin: origin, 'X-CSRF-Token': csrf.token });
  }
  const response = await device.page.request.fetch(origin + endpoint, {
    headers, method: body ? 'POST' : 'GET', ...(body && { data: body }),
  });
  const result = await response.json();
  assert.equal(response.status(), status, endpoint + ' returned ' + result.message);
  if (status === 200) assert.match(response.headers()['cache-control'], /no-store/);
  return result;
}

async function document(device, query = '') {
  const response = await device.page.goto(origin + route + query, { waitUntil: 'domcontentloaded' });
  assert.equal(response.status(), 200);
  assert.match(response.headers()['cache-control'], /no-store/);
  assert.equal(response.headers()['x-visionary-revision'], revision);
  return (await response.text()).replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
}

async function act(device, action, click) {
  const waiting = device.page.waitForResponse(response => response.url() === origin + curriculum &&
    response.request().method() === 'POST' && response.request().postDataJSON()?.action === action);
  await click();
  const response = await waiting;
  const data = await response.json();
  assert.equal(response.status(), 200, data.message);
  return { data, command: response.request().postDataJSON() };
}

async function newCohort(device, path, name) {
  const current = await api(device, path);
  const draft = await api(device, path, 200, command('draft', current.draft.revision, {
    value: { name, purpose: 'Review the published topics for this cohort.', cohortId: null, baseRevision: null },
  }));
  return (await api(device, path, 200, command('save', draft.revision, { confirmed: true }))).cohortId;
}

try {
  await mkdir(evidence, { recursive: true });
  const a = await login(administrator);
  const cohortId = await newCohort(a, cohortApi, cohortName);
  const base = await api(a, curriculum + '?cohortId=' + cohortId);
  if (base.draft.value.cohortId || base.draft.value.reference) {
    await api(a, curriculum, 200, command('draft', base.draft.revision, { value: empty }));
  }
  assert.ok(base.catalogue.releases.length, 'The disposable catalogue must include published topics.');
  const release = base.catalogue.releases[0];
  const releaseLabel = [release.board, release.grade, release.exam, release.state].filter(Boolean).join(' · ') || release.academicYear;
  assert.ok((await document(a, '?cohortId=' + cohortId)).includes('Published curriculum'));
  await act(a, 'position', () => button(a, releaseLabel).first().click());
  const available = await api(a);
  assert.ok(available.catalogue.topics.length, 'The published release must include an active topic.');
  const topic = available.catalogue.topics[0];
  await act(a, 'position', async () => {
    await a.page.getByLabel('Find a topic', { exact: true }).fill(topic.title.slice(0, 65));
    await button(a, 'Search topics').click();
  });
  await act(a, 'position', () => button(a, topic.title).first().click());
  await act(a, 'draft', () => button(a, 'Select this topic').click());
  await a.page.getByText('Saved to your account', { exact: true }).first().waitFor();
  const first = await api(a);
  assert.equal(first.draft.value.cohortId, cohortId);
  assert.equal(first.draft.value.reference.topicId, topic.id);
  assert.equal(first.draftSource.reference.digest, first.draft.value.reference.digest);
  const bad = { ...first.draft.value.reference, digest: '0'.repeat(64) };
  const mismatch = await api(a, curriculum, 409, command('draft', first.draft.revision, { value: { ...first.draft.value, reference: bad } }));
  assert.equal(mismatch.code, 'curriculum_source_changed');

  const b = await login(administrator, 390);
  const resumed = await document(b);
  assert.ok(resumed.includes('Assign to a cohort') && resumed.includes(cohortName) &&
    resumed.includes(first.draftSource.source.officialUrl), 'SSR restored both the cohort and verified topic.');
  assert.equal(await b.page.getByLabel('Cohort', { exact: true }).inputValue(), cohortId);
  assert.ok(await b.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await b.page.screenshot({ path: join(evidence, 'curriculum-draft-mobile.png'), fullPage: true });
  mark('The same cohort, published topic and official source reopened in initial HTML on a second sign-in. A changed source digest was refused.');

  const roster = await api(a, orgApi(workspace) + '/people');
  const learner = roster.entries.find(person => person.role === 'MEMBER');
  assert.ok(learner);
  const selectedCohort = (await api(a, cohortApi + '?cohortId=' + cohortId)).selected;
  await api(a, cohortApi, 200, command('member', selectedCohort.revision, { cohortId, memberId: learner.id, add: true }));
  const stale = await api(b, curriculum, 409, command('assign', first.draft.revision, { confirmed: true }));
  assert.equal(stale.code, 'curriculum_cohort_changed');
  await document(b);
  await act(b, 'draft', () => button(b, 'Use current cohort revision').click());
  await button(b, 'Review assignment').click();
  await b.page.getByRole('dialog', { name: 'Assign this published topic?' }).waitFor();
  assert.equal((await api(a)).page.items.length, 0);
  const assigned = await act(b, 'assign', () => button(b, 'Confirm assignment').click());
  const id = assigned.data.assignmentId;
  const replay = await api(a, curriculum, 200, assigned.command);
  assert.equal(replay.replayed, true);
  assert.equal(replay.assignmentId, id);
  await api(a, curriculum, 409, { ...assigned.command, expectedRevision: assigned.command.expectedRevision + 1 });
  const persisted = await api(a);
  assert.equal(persisted.selected.id, id);
  assert.equal(persisted.selected.cohortId, cohortId);
  assert.deepEqual(persisted.selected.reference, first.draft.value.reference);
  assert.equal(persisted.selected.cohortRevision, selectedCohort.revision + 1);
  assert.deepEqual(persisted.draft.value, empty);
  const ssr = await document(a);
  assert.ok(ssr.includes('Withdraw assignment') && ssr.includes(first.draftSource.source.officialUrl));
  await a.page.getByRole('button', { name: 'Withdraw assignment', exact: true }).waitFor();
  await a.page.screenshot({ path: join(evidence, 'curriculum-assigned-desktop.png'), fullPage: true });
  mark('Cohort changes required renewed review. Confirmation pinned the exact topic digest and cohort revision. Replay returned one assignment.');

  const duplicateDraft = await api(a, curriculum, 200, command('draft', persisted.draft.revision, {
    value: { cohortId, cohortRevision: persisted.selected.cohortRevision, reference: persisted.selected.reference },
  }));
  assert.equal((await api(a, curriculum, 409, command('assign', duplicateDraft.revision, { confirmed: true }))).code,
    'curriculum_already_assigned');
  await api(a, curriculum, 200, command('draft', duplicateDraft.revision, { value: empty }));

  await button(a, 'Withdraw assignment').click();
  const removed = await act(a, 'withdraw', () => a.page.getByRole('dialog', { name: 'Withdraw this assignment?' })
    .getByRole('button', { name: 'Confirm withdrawal', exact: true }).click());
  assert.equal((await api(b, curriculum, 200, removed.command)).replayed, true);
  assert.ok((await api(b)).selected.withdrawnAt);
  await act(a, 'position', () => a.page.getByLabel('Assignment status', { exact: true }).selectOption('withdrawn'));
  const history = await document(b);
  assert.ok(history.includes(cohortName) && history.includes('Withdrawn'));
  assert.equal((await api(b)).page.items[0].id, id);
  mark('Withdrawal and the saved history filter restored in another session. Duplicate allocation and replay created no extra records.');

  const signedOwner = await login(owner);
  assert.equal((await api(signedOwner, curriculum + '?assignmentId=' + id)).selected.id, id);
  await api(signedOwner, orgApi(other) + '/curriculum');
  await api(signedOwner, orgApi(other) + '/curriculum?assignmentId=' + id, 404);
  await api(signedOwner, orgApi(unapproved) + '/curriculum', 404);
  const foreign = await newCohort(signedOwner, orgApi(other) + '/cohorts', 'Other workspace ' + Date.now().toString(36));
  const own = await api(signedOwner);
  await api(signedOwner, curriculum, 404, command('draft', own.draft.revision, {
    value: { cohortId: foreign, cohortRevision: 1, reference: persisted.selected.reference },
  }));
  const ordinary = await login(member);
  await api(ordinary, curriculum, 404);
  await api(ordinary, curriculum, 404, command('draft', 0, { value: empty }));
  const audit = await api(a, orgApi(workspace) + '/audit?period=7&source=curriculum');
  for (const action of ['assigned','withdrawn']) {
    assert.equal(audit.entries.filter(row => row.reference === id && row.operation === 'organization.curriculum.' + action).length, 1);
  }
  assert.ok(audit.entries.every(row => row.source === 'curriculum'));
  assert.ok(!JSON.stringify(audit).includes(persisted.selected.reference.digest));
  assert.deepEqual(errors, []);
  mark('Published assignment changes appeared once in the redacted Curriculum audit. Wrong roles and copied workspace references were refused.');
  receipt.pinned = persisted.selected.reference;
  receipt.cohortId = cohortId;
  receipt.assignmentId = id;
  receipt.passed = true;
} finally {
  await browser.close();
  await writeFile(join(evidence, 'receipt.json'), JSON.stringify(receipt, null, 2) + '\n');
}
