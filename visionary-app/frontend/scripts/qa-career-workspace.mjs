import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { liveIdentity, loginViaUi } from './qa-session.mjs';

const base = 'http://127.0.0.2:5201';
const evidence = process.argv[2];
const commit = process.env.VISIONARY_CAREER_QA_COMMIT || null;
const users = [process.env.VISIONARY_CAREER_QA_OWNER, process.env.VISIONARY_CAREER_QA_RECIPIENT, process.env.VISIONARY_CAREER_QA_OBSERVER];
const password = process.env.VISIONARY_CAREER_QA_PASSWORD;
const databaseURL = process.env.VISIONARY_CAREER_QA_DB_URL;
assert.ok(evidence && password && users.every(email => email?.endsWith('@example.test')) && new Set(users).size === 3);
await mkdir(evidence, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--no-proxy-server'] });
const proof = { commit, environment: 'Product SSR with disposable PostgreSQL and Firebase emulators', steps: [], passed: false };
const mark = step => { proof.steps.push(step); console.log(step); };
const button = (page, name) => page.getByRole('button', { name, exact: true });
const link = (page, name) => page.getByRole('link', { name, exact: true });
const saved = page => page.getByText('Saved to your account', { exact: true });
const workspacePath = (device, path) => '/api/workspaces/' + device.me.workspaceId + path;
const careerPath = (device, path) => workspacePath(device, '/career' + path);
const envelope = data => ({ version: 1, commandId: randomUUID(), ...data });
const testKey = () => 'c' + randomUUID().replaceAll('-', '').slice(0, 24);

async function companyFixture(owner, member) {
  const location = new URL(databaseURL);
  const schema = location.searchParams.get('schema');
  assert.equal(location.hostname, '127.0.0.1');
  assert.equal(location.pathname, '/visionary_data_test_kan42');
  assert.match(schema ?? '', /^data02_[a-f0-9]{32}$/);
  assert.equal(location.username, schema.replace('data02_', 'data02m_'));
  const requireBackend = createRequire(new URL('../../backend/upstream/backend/package.json', import.meta.url));
  const { PrismaClient } = requireBackend('@prisma/client');
  const db = new PrismaClient({ datasourceUrl: location.href });
  const company = testKey();
  try {
    await db.$transaction(async tx => {
      const [identity] = await tx.$queryRaw`SELECT current_user AS role,current_schema() AS schema`;
      assert.deepEqual(identity, { role: location.username, schema });
      await tx.$executeRaw`INSERT INTO workspaces(id,uid,name,slug,"isPersonal","updatedAt")
        VALUES (${company},${owner},'Career QA Company',${'career-qa-company-' + company},false,clock_timestamp())`;
      await tx.$executeRaw`INSERT INTO workspace_memberships(id,uid,"workspaceId",role,source,"updatedAt")
        VALUES (${testKey()},${owner},${company},'OWNER','direct',clock_timestamp()),
          (${testKey()},${member},${company},'MEMBER','invitation',clock_timestamp())`;
    });
  } finally { await db.$disconnect(); }
  return company;
}

async function exchange(page, uid, path, data) {
  const headers = { 'X-Visionary-Account': uid, Accept: 'application/json' };
  const response = data === undefined ? await page.request.get(base + path, { headers }) : await page.request.post(base + path, {
    headers: { ...headers, Origin: base, 'X-CSRF-Token': (await (await page.request.get(base + '/api/auth/csrf')).json()).token }, data,
  });
  return { status: response.status(), body: await response.json() };
}
const api = (device, path, data) => exchange(device.page, device.me.personId, path, data);
function expect(result, status = 200) {
  assert.equal(result.status, status, JSON.stringify({ actual: result.status, code: result.body?.code, message: result.body?.message }));
  return result.body;
}

async function login(email, role, viewport = { width: 1440, height: 960 }) {
  const page = await browser.newPage({ viewport });
  page.on('pageerror', error => console.error('Browser error:', error.message));
  await loginViaUi(page, base, { email, password });
  const me = await (await page.request.get(base + '/api/auth/me?passive=1')).json();
  assert.equal(me.email, email);
  if (!me.onboarding_complete) {
    expect(await exchange(page, me.id, '/api/auth/onboarding', {
      full_name: role === 'professional' ? 'Career preview author' : 'Career preview reader', age_band: 'adult', identity: role,
      preferred_language: 'en', ...(role === 'student' && { education_stage: 'higher_ed', degree_program: 'Engineering' }),
    }), 201);
    expect(await exchange(page, me.id, '/api/auth/onboarding/introduction', {}), 201);
  }
  await page.goto(base + '/dashboard/home', { waitUntil: 'domcontentloaded' });
  await page.getByRole('main').waitFor();
  let identity = await liveIdentity(page);
  if (!identity.workspaceId) {
    const provision = await exchange(page, identity.personId, '/api/account/workspace/provision', {
      commandId: randomUUID(), payload: { source: 'manual' },
    });
    expect(provision, 201);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('.workspace-shell').first().waitFor();
    identity = await liveIdentity(page);
  }
  assert.equal(identity.role, role);
  assert.ok(identity.workspaceId);
  return { page, me: identity };
}

async function open(page, path, text) {
  const response = await page.goto(base + path, { waitUntil: 'domcontentloaded' });
  assert.equal(response.status(), 200);
  assert.match(response.headers()['cache-control'], /no-store/);
  if (commit) assert.ok(Object.values(response.headers()).includes(commit), 'Expected the exact app revision.');
  const html = await response.text();
  const markup = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
  assert.ok(markup.includes(text), path + ' did not render the requested content on the server.');
  return html;
}

async function posted(page, path, action) {
  const reply = page.waitForResponse(response => response.url() === base + path && response.request().method() === 'POST');
  await action();
  const response = await reply;
  return { output: expect({ status: response.status(), body: await response.json() }), input: response.request().postDataJSON() };
}
function waitForEvidenceDraft(page, path, note) {
  return page.waitForResponse(response => response.url() === base + path && response.request().method() === 'POST' &&
    response.request().postDataJSON()?.data?.evidence?.note === note);
}

try {
  const author = await login(users[0], 'professional');
  const recipient = await login(users[1], 'professional', { width: 390, height: 844 });
  const observer = await login(users[2], 'professional');
  const page = author.page;
  const projectTitle = 'Compare service reliability';
  const projectNote = 'This revision compares error rates before and after a small change.';
  const sourceCode = '<h1>Reliability before and after</h1>';
  const project = expect(await api(author, workspacePath(author, '/projects'), { commandId: randomUUID(), title: projectTitle }), 201);
  const projectPath = workspacePath(author, '/projects/' + project.projectId);
  const draftResponse = expect(await api(author, projectPath + '/drafts', envelope({
    operation: 'create', path: 'index.html', text: sourceCode, expectedHeadRevision: 0, expectedDraftRevision: 0,
    selection: { start: 0, end: 0, scrollTop: 0 },
  })), 201);
  const saveProject = (baseRevision, title, body, sourceDraft) => api(author, projectPath + '/revisions', {
    commandId: randomUUID(), baseRevision, draft: { title, body, status: 'in-progress', milestones: [true,false,false] },
    ...(sourceDraft && { sourceDraft }),
  });
  const revisionOne = expect(await saveProject(0, projectTitle, projectNote, {
    revision: draftResponse.revision, digest: draftResponse.manifestDigest,
  }), 201);
  assert.equal(revisionOne.revisionNo, 1);
  const lesson = expect(await api(author, '/api/account/learning/sessions', envelope({
    workspaceId: author.me.workspaceId, conceptId: 'qa:release-reliability:concept', sourceId: 'qa:release-reliability',
    provider: 'QA authored curriculum', sourceVersion: 'lesson-revision-1', criteriaVersion: 'criteria-1',
  })), 201);

  const title = 'Use evidence to improve a release ' + randomUUID().slice(0,6);
  await open(page, '/dashboard/career?new=1', 'New career goal');
  await page.getByLabel('Career or skill goal').fill(title);
  await page.getByLabel('Professional category').fill('Software engineering');
  await page.getByLabel('Skill track').fill('Release reliability');
  await page.getByLabel('What would useful progress look like?').fill('Review changes using real measurements.');
  const goalPath = careerPath(author, '/goals');
  const created = await posted(page, goalPath, () => button(page, 'Create goal').click());
  const id = created.output.id;
  const path = step => '/dashboard/career?' + new URLSearchParams({ goal: id, ...(step && { step }) });
  await page.waitForURL(base + path('direction'));
  assert.equal(expect(await api(author, goalPath, created.input)).revision, 1);
  assert.equal(expect(await api(observer, careerPath(observer, '/goals?goal=' + id)), 404).code, 'career_unavailable');
  await link(page, 'Evidence').click();
  await page.getByRole('combobox', { name: 'Build project', exact: true }).selectOption(project.projectId);
  const note = 'I compared the baseline and worked out which metric changed.';
  const projectDraft = waitForEvidenceDraft(page, goalPath, note);
  await page.getByLabel('Evidence note').fill(note);
  assert.equal((await projectDraft).status(), 200);
  await saved(page).waitFor();
  const submitted = await posted(page, careerPath(author, '/goals/' + id + '/evidence'), () => button(page, 'Add evidence').click());
  assert.equal(expect(await api(author, careerPath(author, '/goals/' + id + '/evidence'), submitted.input)).id, submitted.output.id);
  await page.getByRole('region', { name: 'Saved evidence' }).getByText(note, { exact: true }).waitFor();
  assert.equal(expect(await api(author, goalPath + '?goal=' + id)).selected.data.step, 'evidence');
  await page.getByRole('combobox', { name: 'Evidence source', exact: true }).selectOption('lesson');
  await page.getByRole('combobox', { name: 'Saved lesson', exact: true }).selectOption(lesson.sessionId);
  const lessonNote = 'The saved lesson helped me choose a meaningful baseline.';
  const learningDraft = waitForEvidenceDraft(page, goalPath, lessonNote);
  await page.getByLabel('Evidence note').fill(lessonNote);
  assert.equal((await learningDraft).status(), 200);
  await saved(page).waitFor();
  await posted(page, careerPath(author, '/goals/' + id + '/evidence'), () => button(page, 'Add evidence').click());
  await page.getByRole('region', { name: 'Saved evidence' }).getByText(lessonNote, { exact: true }).waitFor();
  const confirmedEvidence = expect(await api(author, careerPath(author, '/goals/' + id + '/evidence'))).items;
  assert.ok(confirmedEvidence.some(item => item.kind === 'lesson' && item.sourceId === lesson.sessionId && item.sourceRevision === 'lesson-revision-1'));
  await link(page, 'Self-review').click();
  const reflection = 'I can explain the comparison. Next I will add a repeatable check.';
  const reviewPath = careerPath(author, '/self-reviews');
  await posted(page, reviewPath, () => page.getByLabel('Your reflection').fill(reflection));
  await saved(page).waitFor();
  await page.context().close();
  const second = await login(users[0], 'professional', { width: 390, height: 844 });
  const mobile = second.page;
  await open(mobile, path(), reflection);
  assert.equal(await mobile.getByLabel('Your reflection').inputValue(), reflection);
  await open(mobile, '/dashboard/home', title);
  await link(mobile, 'Continue career goal').click();
  await mobile.waitForURL(base + path('review'));
  mark('A separate sign-in restored the server-rendered goal, the exact evidence revision and the private self-review. Home resumed the saved step.');

  await link(mobile, 'Portfolio').click();
  await mobile.getByRole('combobox', { name: 'Build project', exact: true }).selectOption(project.projectId);
  await mobile.getByLabel('Recipient email').fill(users[1]);
  await saved(mobile).waitFor();
  await open(mobile, path('portfolio'), 'Share a saved project');
  assert.equal(await mobile.getByLabel('Recipient email').inputValue(), users[1]);
  assert.equal(await mobile.getByRole('combobox', { name: 'Saved revision', exact: true }).inputValue(), '1');
  await button(mobile, 'Preview revision').click();
  await mobile.getByText(projectNote, { exact: true }).waitFor();
  await button(mobile, 'Share revision').click();
  const sharesPath = careerPath(second, '/portfolio/shares');
  const grant = await posted(mobile, sharesPath,
    () => mobile.getByRole('dialog', { name: 'Share this revision?' }).getByRole('button', { name: 'Confirm share', exact: true }).click());
  const shareUrl = '/dashboard/portfolio/' + grant.output.id;
  const shareApi = '/api/portfolio/shares/' + grant.output.id;
  assert.equal(expect(await api(second, sharesPath, grant.input)).id, grant.output.id);
  await link(mobile, 'Open shared view').waitFor();
  const revisionTwo = await api(second, projectPath + '/revisions', {
    commandId: randomUUID(), baseRevision: 1, draft: { title: 'Edited after sharing', body: 'New draft information',
      status: 'in-progress', milestones: [true,true,false] },
  });
  assert.equal(expect(revisionTwo, 201).revisionNo, 2);
  const view = await open(recipient.page, shareUrl, projectNote);
  assert.ok(!view.includes(reflection) && !view.includes('Edited after sharing'));
  const pinned = expect(await api(recipient, shareApi));
  assert.equal(pinned.revision, 1);
  assert.deepEqual(pinned.snapshot.files, [{ path: 'index.html', text: sourceCode }]);
  assert.equal((await api(observer, shareApi)).status, 404);
  assert.ok(!(await open(observer.page, shareUrl, 'This portfolio link is unavailable.')).includes(projectNote));
  await recipient.page.screenshot({ path: join(evidence, 'recipient-pinned-revision.png'), animations: 'disabled' });
  mark('The recipient opened the exact shared project after the owner saved a newer one. The link denied the unrelated account and never returned self-review text.');

  await open(mobile, path('portfolio'), 'Portfolio links');
  const sharedRow = mobile.getByRole('listitem').filter({ has: mobile.locator('a[href="' + shareUrl + '"]') });
  await sharedRow.getByRole('button', { name: 'Revoke access', exact: true }).click();
  await mobile.getByRole('dialog', { name: 'Revoke access?' }).getByRole('button', { name: 'Confirm revoke', exact: true }).click();
  await mobile.getByRole('region', { name: 'Portfolio links' }).getByText(/Revoked/).waitFor();
  assert.equal((await api(recipient, shareApi)).status, 404);
  assert.ok(!(await open(recipient.page, shareUrl, 'This portfolio link is unavailable.')).includes(projectNote));
  await link(mobile, 'Evidence').click();
  await mobile.getByText(note, { exact: true }).waitFor();
  await mobile.screenshot({ path: join(evidence, 'owner-saved-evidence.png'), animations: 'disabled' });
  proof.careerUrl = base + path('evidence');
  mark('Revocation removed the recipient view on the next read. The owner retained the personal goal and its saved evidence.');
  if (databaseURL) {
    const company = await companyFixture(recipient.me.personId, second.me.personId);
    const companyScope = '/api/workspaces/' + company + '/career/goals';
    const listing = expect(await api(second, '/api/overview/workspaces?limit=20'));
    const grant = listing.items.find(item => item.id === company);
    assert.ok(grant?.canLeave && grant.membershipRevision);
    assert.deepEqual(expect(await api(second, companyScope)).items, []);
    assert.equal((await api(second, companyScope + '?goal=' + id)).status, 404);
    const companyGoal = randomUUID();
    expect(await api(second, companyScope, envelope({ id: companyGoal, expectedRevision: 0, data: {
      ...created.input.data, title: 'Review the company deployment handoff',
    } })));
    assert.equal((await api(second, careerPath(second, '/goals?goal=' + companyGoal))).status, 404);
    assert.equal((await api(recipient, companyScope + '?goal=' + companyGoal)).status, 404);
    expect(await api(second, '/api/account/workspaces/leave', {
      workspaceId: company, expectedMembershipRevision: grant.membershipRevision, commandId: randomUUID(),
    }));
    assert.equal((await api(second, companyScope + '?goal=' + companyGoal)).status, 404);
    const remaining = expect(await api(second, careerPath(second, '/goals?goal=' + id)));
    assert.equal(remaining.selected.data.title, title);
    mark('A disposable company membership kept company and personal goals separate. The real leave command ended company access and preserved the personal goal.');
  }
  proof.passed = true;
} finally {
  await writeFile(join(evidence, 'result.json'), JSON.stringify(proof, null, 2) + '\n');
  await browser.close();
}
