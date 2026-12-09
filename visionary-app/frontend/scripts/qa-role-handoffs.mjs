import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { startCurriculumRealm } from './curriculum-realm.mjs';
import { liveIdentity, loginViaUi } from './qa-session.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const databaseUrl = process.env.DATA_TEST_DATABASE_URL;
assert.ok(databaseUrl, 'Use a disposable PostgreSQL database.');
const workDir = await mkdtemp(join(tmpdir(), 'visionary-classroom-handoff-'));
const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
const reviewerUid = 'qa-reviewer-' + randomUUID();
const password = 'Classroom-' + randomBytes(18).toString('hex');
const proof = { commit, environment: 'Compiled SSR with disposable PostgreSQL and Firebase emulators', assertions: [], passed: false };
const note = message => { proof.assertions.push(message); console.log(message); };
const listeners = await Promise.all(Array.from({ length: 5 }, async () => {
  const listener = createServer();
  await new Promise((resolve, reject) => listener.once('error', reject).listen(0, '127.0.0.1', resolve));
  return listener;
}));
const [pagePort, apiPort, authPort, firestorePort, hubPort] = listeners.map(listener => listener.address().port);
await Promise.all(listeners.map(listener => new Promise(resolve => listener.close(resolve))));
const base = 'http://127.0.0.1:' + pagePort;
const insights = '/classroom/insights';
const insightsPage = '/dashboard/insights';
let realm, browser;

async function request(page, uid, path, data, status = 200, method = 'POST') {
  const headers = { Accept: 'application/json', 'X-Visionary-Account': uid };
  const response = data === undefined ? await page.request.get(base + path, { headers }) : await page.request.fetch(base + path, {
    method, headers: { ...headers, Origin: base, 'X-CSRF-Token': (await (await page.request.get(base + '/api/auth/csrf')).json()).token }, data,
  });
  const body = await response.json();
  assert.equal(response.status(), status, body.message ?? path);
  if (data === undefined && path.startsWith('/api/workspaces/') && status === 200) assert.match(response.headers()['cache-control'], /no-store/);
  return body;
}

const profiles = {
  teacher: { teacher_category: 'school', board: 'CBSE', medium: 'English', teacher_role: 'subject_teacher' },
  student: { education_stage: 'school', board: 'CBSE', grade_level: 'Class 9', medium: 'English' },
  parent: { parent_relation: 'guardian', child_stage: 'school', board: 'CBSE', grade_level: 'Class 9', medium: 'English' },
  professional: { career_goal: 'Prepare a portfolio', medium: 'English' },
  organization: { org_type: 'school', org_name: 'Curriculum test school', org_board: 'CBSE', org_medium: ['English'] },
};

async function signIn(email) {
  const context = await browser.newContext({ reducedMotion: 'reduce' });
  const page = await context.newPage();
  await loginViaUi(page, base, { email, password });
  return page;
}

async function account(role, name, uid = randomUUID()) {
  const email = uid + '@example.test';
  await realm.admin.createUser({ uid, email, password, emailVerified: true });
  const page = await signIn(email);
  await request(page, uid, '/api/auth/onboarding',
    { full_name: name, age_band: 'adult', identity: role, preferred_language: 'en', ...profiles[role] }, 201);
  await request(page, uid, '/api/auth/onboarding/introduction', {}, 201);
  await request(page, uid, '/api/account/workspace/provision', { commandId: randomUUID(), payload: { source: 'manual' } }, 201);
  await page.goto(base + '/dashboard/home', { waitUntil: 'domcontentloaded' });
  await page.locator('.workspace-shell').waitFor();
  const identity = await liveIdentity(page);
  assert.ok(identity?.workspaceId);
  assert.equal(identity.personId, uid);
  assert.equal(identity.role, role);
  return { page, uid, email, workspaceId: identity.workspaceId };
}

const workPath = (actor, path) => '/api/workspaces/' + actor.workspaceId + path;
const read = (actor, path, status) => request(actor.page, actor.uid, workPath(actor, path), undefined, status);
const command = (actor, path, input, versioned = true) => request(actor.page, actor.uid, workPath(actor, path),
  { ...(versioned ? { version: 1 } : {}), commandId: randomUUID(), ...input });
async function serverMarkup(page, path) {
  const response = await page.request.get('http://127.0.0.1:' + apiPort + path);
  assert.equal(response.status(), 200);
  assert.equal(response.headers()['x-visionary-revision'], commit);
  assert.match(response.headers()['cache-control'], /no-store/);
  return (await response.text()).replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
}

async function verifyMembershipRevocation({ admin, professional, returningProfessional, cohortId, assignmentId, sourcePage, material }) {
  const workspaceId = admin.workspaceId;
  const formerMember = { ...professional, page: returningProfessional, workspaceId };
  const directory = '/organization/people';
  const grant = (await read(admin, directory)).entries.find(row => row.name === 'Professional learner');
  assert.match(grant?.membershipRevision, /^[a-f0-9]{64}$/);
  assert.equal((await read(admin, directory)).entries.find(row => row.currentAccount).membershipRevision, undefined);
  const route = directory + '/' + grant.id + '/revoke';
  const scopedRoute = workPath(admin, route);
  const command = { version: 1, commandId: randomUUID(), expectedMembershipRevision: grant.membershipRevision, confirmed: true };
  await request(returningProfessional, professional.uid, scopedRoute, command, 404);
  await request(admin.page, admin.uid, scopedRoute, { ...command, confirmed: false }, 400);
  const preferences = await request(admin.page, admin.uid, '/api/account/preferences');
  await request(admin.page, admin.uid, '/api/account/preferences', { version: 1, commandId: randomUUID(),
    expectedRevision: preferences.revision, payload: { lastWorkspaceId: workspaceId } }, 200, 'PATCH');
  const peoplePage = '/dashboard/people';
  const rendered = await serverMarkup(admin.page, peoplePage);
  assert.ok(rendered.includes('Remove access for Professional learner'));

  await admin.page.goto(base + peoplePage, { waitUntil: 'domcontentloaded' });
  const remove = admin.page.getByRole('button', { name: 'Remove access for Professional learner', exact: true });
  const review = admin.page.getByRole('dialog', { name: 'Remove access for Professional learner?' });
  const confirm = review.getByRole('button', { name: 'Confirm removal', exact: true });
  await remove.click();
  await review.getByRole('button', { name: 'Cancel', exact: true }).click();
  assert.equal((await read(formerMember, '/cohorts?' + new URLSearchParams({ cohortId, assignmentId }))).selected.id, assignmentId);

  let firstBody, firstReceipt;
  await admin.page.route(response => response.pathname === scopedRoute, async route => {
    firstBody = route.request().postDataJSON();
    const applied = await route.fetch();
    assert.equal(applied.status(), 200);
    firstReceipt = await applied.json();
    await route.abort('failed');
  }, { times: 1 });
  await remove.click();
  await confirm.click();
  await review.getByRole('alert').filter({ hasText: 'The change could not be confirmed.' }).waitFor();
  assert.equal(firstReceipt.replayed, false);
  const responsePromise = admin.page.waitForResponse(response => new URL(response.url()).pathname === scopedRoute);
  await review.getByRole('button', { name: 'Retry confirmation', exact: true }).click();
  const response = await responsePromise;
  assert.deepEqual(response.request().postDataJSON(), firstBody);
  assert.deepEqual(await response.json(), { ...firstReceipt, replayed: true });
  await admin.page.getByText('Workspace access removed for Professional learner.', { exact: true }).waitFor();
  assert.ok(!(await read(admin, directory)).entries.some(row => row.id === grant.id));
  await read(formerMember, '/cohorts?' + new URLSearchParams({ cohortId, assignmentId }), 404);
  const current = await request(returningProfessional, professional.uid, '/api/account/preferences');
  assert.equal(current.lastWorkspaceId, null);
  assert.ok(!(await serverMarkup(returningProfessional, sourcePage)).includes(material.source.officialUrl));
  await returningProfessional.goto(base + '/dashboard/home', { waitUntil: 'domcontentloaded' });
  assert.equal((await liveIdentity(returningProfessional)).workspaceId, professional.workspaceId);
  assert.match(await serverMarkup(returningProfessional, '/dashboard/learn'), /Preparation request saved/);

  const operation = 'workspace.membership.revoked';
  const audit = (await read(admin, '/organization/audit?period=7&source=membership')).entries;
  assert.equal(audit.filter(row => row.operation === operation && row.reference === grant.id).length, 1);
  const notices = (await read(admin, '/organization/notifications')).items;
  assert.equal(notices.filter(row => row.operation === operation && row.targetId === grant.id).length, 1);
  assert.equal(await realm.f.db.outboxEvent.count({ where: { topic: operation, uid: professional.uid, workspaceId } }), 1);
  note('An owner confirmed removal in People. A lost response retried the same receipt, while a former member’s still-signed-in browser lost the assigned topic and reopened its own saved Learn workspace. One audit entry and one organization update recorded the change.');
}

async function verifyOrganizationDelivery({ teacher, learner, parent, reviewer }) {
  const organization = await account('organization', 'Curriculum administrator');
  const professional = await account('professional', 'Professional learner');
  const learn = '/dashboard/learn';
  assert.match(await serverMarkup(professional.page, learn), /pc-preparing-title/);
  const selection = '/api/account/learning/curriculum?' + new URLSearchParams({ workspaceId: professional.workspaceId });
  const initial = await request(professional.page, professional.uid, selection);
  assert.equal(initial.selection.kind, 'professional');
  assert.deepEqual(initial.subjects, []);
  await professional.page.goto(base + learn, { waitUntil: 'domcontentloaded' });
  await professional.page.getByText('Preparation request saved', { exact: false }).waitFor({ timeout: 15000 });
  const prepared = await request(professional.page, professional.uid, selection);
  assert.ok(prepared.preparation.requestedAt);
  note('Professional Learn used the account’s server curriculum selection and saved the preparation request while the reviewed skill catalogue was empty.');
  const workspaceId = randomUUID();
  const approvalId = randomUUID();
  const store = realm.f.db;
  await store.workspace.create({ data: { id: workspaceId, uid: organization.uid, isPersonal: false,
    slug: 'curriculum-test-' + workspaceId, name: 'Curriculum test school' } });
  const membershipIds = new Map();
  for (const actor of [organization, teacher, learner, professional, parent]) {
    const { id } = await store.workspaceMembership.create({ data: { uid: actor.uid, workspaceId,
      role: actor === organization ? 'OWNER' : 'MEMBER', source: 'direct' } });
    membershipIds.set(actor.uid, id);
  }
  await store.institutionApproval.create({ data: { id: approvalId, workspaceId, administratorUid: organization.uid, reviewerUid: reviewer.uid,
    policy: 'institution-invitations-v1', evidenceRef: 'proof_curriculum_delivery_test',
    approvedAt: new Date(), expiresAt: new Date(Date.now() + 14 * 86400000) } });
  const admin = { ...organization, workspaceId };
  const audiences = [teacher, learner, professional].map(actor => ({ ...actor, workspaceId }));
  const cohorts = '/organization/cohorts', curriculum = '/organization/curriculum', memberRoute = '/cohorts';
  const cohortName = 'Mathematics cohort';
  const draft = await command(admin, cohorts, { action: 'draft', expectedRevision: 0,
    value: { name: cohortName, purpose: 'Explore the reviewed mathematics outline.', cohortId: null, baseRevision: null } });
  const { cohortId } = await command(admin, cohorts, { action: 'save', expectedRevision: draft.revision, confirmed: true });
  const cohortQuery = '?' + new URLSearchParams({ cohortId });
  assert.deepEqual((await read(audiences[0], memberRoute)).cohorts, []);
  await read(audiences[0], memberRoute + cohortQuery, 404);
  await read({ ...parent, workspaceId }, memberRoute, 404);
  await read({ ...reviewer, workspaceId }, memberRoute, 404);
  await read(learner, memberRoute, 404);
  await read(audiences[0], '/organization/people', 404);

  const people = (await read(admin, '/organization/people')).entries;
  const addOrRemove = async (actor, add) => {
    const { revision } = (await read(admin, cohorts + cohortQuery)).selected;
    const memberId = membershipIds.get(actor.uid);
    assert.ok(people.some(person => person.id === memberId && person.role === 'MEMBER'));
    return command(admin, cohorts, { action: 'member', expectedRevision: revision, cohortId, memberId, add });
  };
  for (const actor of audiences) await addOrRemove(actor, true);
  const catalogue = await read(admin, curriculum + cohortQuery);
  const schoolRelease = catalogue.catalogue.releases.find(row => row.board === 'CBSE' && row.grade === '9th');
  assert.ok(schoolRelease, 'Load the verified Class 9 release in the disposable catalogue.');
  const release = schoolRelease.id;
  const topicPage = await read(admin, curriculum + '?' + new URLSearchParams({ cohortId, release }));
  const topic = topicPage.catalogue.topics[0];
  const { material } = (await read(admin, curriculum + '?' + new URLSearchParams({ cohortId, release, topic: topic.id }))).catalogue;
  const plan = await command(admin, curriculum, { action: 'draft', expectedRevision: catalogue.draft.revision,
    value: { cohortId, cohortRevision: catalogue.selectedCohort.revision, reference: material.reference } });
  const { assignmentId } = await command(admin, curriculum, { action: 'assign', expectedRevision: plan.revision, confirmed: true });
  const assignmentQuery = '?' + new URLSearchParams({ cohortId, assignmentId });
  const sourcePage = '/dashboard/cohorts' + assignmentQuery;
  for (const actor of audiences) {
    const cohortsList = await read(actor, memberRoute);
    assert.deepEqual(cohortsList.cohorts, [{ id: cohortId, name: cohortName }]);
    const details = await read(actor, memberRoute + assignmentQuery);
    assert.deepEqual(details.items, [{ id: assignmentId, title: topic.title }]);
    assert.deepEqual(details.selected.source.reference, material.reference);
    assert.deepEqual(details.selected.source.source, material.source);
    assert.deepEqual(details.selected.learn, actor.uid === learner.uid
      ? { workspaceId: learner.workspaceId, topicId: topic.id } : null);
    await read(actor, curriculum, 404);
    const preferences = await request(actor.page, actor.uid, '/api/account/preferences');
    await request(actor.page, actor.uid, '/api/account/preferences', { version: 1, commandId: randomUUID(),
      expectedRevision: preferences.revision, payload: { lastWorkspaceId: workspaceId } }, 200, 'PATCH');
    const html = await serverMarkup(actor.page, sourcePage);
    assert.ok(html.includes('Assigned topic') && html.includes(material.source.officialUrl), 'The official topic should appear in initial HTML.');
  }
  const returningProfessional = await signIn(professional.email);
  const html = await serverMarkup(returningProfessional, sourcePage);
  assert.ok(html.includes('Curriculum test school') && html.includes(material.source.officialUrl));
  await returningProfessional.goto(base + '/dashboard/home', { waitUntil: 'domcontentloaded' });
  await returningProfessional.getByRole('link', { name: 'Open your cohorts', exact: true }).click();
  await returningProfessional.getByRole('link', { name: cohortName, exact: true }).click();
  await returningProfessional.getByRole('link', { name: topic.title, exact: true }).click();
  await returningProfessional.getByRole('heading', { name: 'Assigned topic', exact: true }).waitFor();
  note('One organization assignment reached the enrolled Student, Teacher and Professional in SSR. A returning sign-in restored the selected organization workspace and opened the same edition from Home.');

  await learner.page.goto(base + sourcePage, { waitUntil: 'domcontentloaded' });
  await learner.page.getByRole('button', { name: 'Open topic in Learn', exact: true }).click();
  await learner.page.waitForURL(url => url.pathname === '/dashboard/learn' && url.searchParams.get('node') === topic.id);
  await learner.page.getByRole('heading', { name: topic.title, exact: true }).first().waitFor();
  const personal = await request(learner.page, learner.uid, '/api/account/preferences');
  assert.equal(personal.lastWorkspaceId, learner.workspaceId);
  assert.ok((await serverMarkup(learner.page, '/dashboard/learn?' + new URLSearchParams({ node: topic.id }))).includes(material.source.officialUrl));
  await request(learner.page, learner.uid, '/api/account/preferences', { version: 1, commandId: randomUUID(),
    expectedRevision: personal.revision, payload: { lastWorkspaceId: workspaceId } }, 200, 'PATCH');
  note('The enrolled student opened the assigned edition inside the account’s own Learn workflow. Roles without a matching personal edition kept their shared source access.');

  await addOrRemove(audiences[1], false);
  await read(audiences[1], memberRoute + assignmentQuery, 404);
  assert.ok(!(await serverMarkup(learner.page, sourcePage)).includes(material.source.officialUrl));
  assert.equal((await read(audiences[2], memberRoute + assignmentQuery)).selected.id, assignmentId);
  await verifyMembershipRevocation({ admin, professional, returningProfessional, cohortId, assignmentId, sourcePage, material });
  await command(admin, curriculum, { action: 'withdraw', expectedRevision: 1, assignmentId, confirmed: true });
  await read(audiences[0], memberRoute + assignmentQuery, 404);
  assert.deepEqual((await read(audiences[0], memberRoute + cohortQuery)).items, []);
  await store.institutionApproval.update({ where: { id: approvalId }, data: { revokedAt: new Date(), revokedByUid: reviewer.uid } });
  await read(audiences[0], memberRoute, 404);
  assert.ok(!(await serverMarkup(teacher.page, sourcePage)).includes(material.source.officialUrl));
  note('Roster removal, assignment withdrawal and approval revocation each closed access on the next authorized read. Member accounts could not open organization administration.');
}

try {
  Object.assign(process.env, { DATA_CLASSROOM_ENABLED: 'true', DATA_GUARDIAN_ENABLED: 'true', DATA_GUARDIAN_REVIEWER_UIDS: reviewerUid,
    DATA_ORGANIZATION_ENABLED: 'true', DATA_ORGANIZATION_COHORTS_ENABLED: 'true', DATA_ORGANIZATION_CURRICULUM_ENABLED: 'true',
    DATA_ORGANIZATION_NOTIFICATIONS_ENABLED: 'true' });
  realm = await startCurriculumRealm({ root, workDir, databaseUrl, note, config: { base, apiPort,
    authHost: '127.0.0.1:' + authPort, firestoreHost: '127.0.0.1:' + firestorePort, hubPort,
    isolatedFrontendBuild: true, productionDocumentsCommit: commit } });
  browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--no-proxy-server'] });
  const teacher = await account('teacher', 'Mathematics teacher');
  const learner = await account('student', 'Mathematics learner');
  const parent = await account('parent', 'Verified guardian');
  const reviewer = await account('teacher', 'Authorized reviewer', reviewerUid);
  const className = 'Fractions workshop';
  const { id: classId } = await command(teacher, '/classes', { name: className, subject: 'Mathematics' });
  const classPath = '/classes/' + classId;
  await command(learner, '/classes/join', { code: (await read(teacher, classPath)).classroom.joinCode });
  const title = 'Explain equivalent fractions';
  const answer = 'Four quarters cover the same area as two halves.';
  const feedback = 'Your drawing explains why the whole stays the same.';
  const assignment = await command(teacher, classPath + '/assignments', { title, instructions: 'Compare the two diagrams.', maxPoints: 10 });
  const assignmentPath = '/assignments/' + assignment.id;
  await command(teacher, assignmentPath + '/publish', { expectedRevision: assignment.revision });
  const { id: submissionId } = await command(learner, assignmentPath + '/submissions', {});
  const submissionPath = '/submissions/' + submissionId;
  const draft = await command(learner, submissionPath + '/draft', { expectedRevision: 1, step: 'review', answer });
  assert.deepEqual((await read(teacher, insights)).totals, { classes: 1, learners: 1, assignments: 1, pendingReviews: 0 });
  await read(learner, insights, 404);
  assert.deepEqual((await read(reviewer, insights)).totals, { classes: 0, learners: 0, assignments: 0, pendingReviews: 0 });
  await request(reviewer.page, reviewer.uid, workPath(teacher, insights), undefined, 404);
  await read(reviewer, insights + '?after=' + classId, 404);
  assert.ok(!(await serverMarkup(reviewer.page, insightsPage)).includes(className));

  await command(learner, submissionPath + '/revisions', { expectedRevision: draft.revision });
  const report = await read(teacher, insights);
  assert.deepEqual(report.totals, { classes: 1, learners: 1, assignments: 1, pendingReviews: 1 });
  assert.deepEqual(report.items, [{ classId, name: className, subject: 'Mathematics', learners: 1, assignments: 1, pendingReviews: 1 }]);
  const secondTeacher = await signIn(teacher.email);
  const html = await serverMarkup(secondTeacher, insightsPage);
  assert.ok(html.includes(className) && html.includes('Submissions awaiting review 1') && !html.includes(answer));
  await secondTeacher.goto(base + insightsPage, { waitUntil: 'domcontentloaded' });
  await secondTeacher.getByRole('link', { name: 'Review submissions 1', exact: true }).click();
  await secondTeacher.getByRole('heading', { name: 'Review queue', exact: true }).waitFor();
  const queuedWork = secondTeacher.getByRole('link', { name: /Explain equivalent fractions.*Mathematics learner/ });
  await queuedWork.waitFor();
  assert.equal(new URL(await queuedWork.getAttribute('href'), base).searchParams.get('submission'), submissionId);
  assert.equal((await read(teacher, classPath + '/review-queue')).items[0].submissionId, submissionId);
  note('Teacher Insights SSR and review links tracked the learner’s current submission. Another teacher and the learner could not read the private report.');

  const review = await command(teacher, submissionPath + '/reviews', { expectedRevision: 0, submissionRevision: 1, feedback, points: 8 });
  assert.equal((await read(teacher, insights)).totals.pendingReviews, 1);
  assert.ok(!JSON.stringify(await read(learner, submissionPath)).includes(feedback));
  await command(teacher, submissionPath + '/finalize', { expectedRevision: review.revision, submissionRevision: 1 });
  assert.equal((await read(teacher, insights)).totals.pendingReviews, 0);
  const graded = await read(learner, submissionPath);
  assert.equal(graded.submission.state, 'graded');
  assert.equal(graded.history[0].review.feedback, feedback);
  assert.equal(graded.history[0].review.points, 8);
  note('A private review left the item pending. Releasing the grade cleared Insights and made the released feedback and score available to the learner.');

  const link = (actor, input) => command(actor, '/guardian/links', input, false);
  const { id: linkId } = await link(learner, { action: 'invite' });
  const claimed = await link(parent, { action: 'claim', linkId });
  const reportPath = '/guardian/children/' + linkId + '/reports';
  assert.equal((await read(parent, reportPath)).report, null);
  const day = offset => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
  const verified = await link(reviewer, { action: 'review', linkId, expectedRevision: claimed.revision,
    expires: day(30), proofRef: 'proof_' + randomUUID().replaceAll('-', '') });
  const consent = await link(learner, { action: 'consent', linkId, expectedRevision: verified.revision, from: day(-7),
    to: day(0), expires: day(21), name: 'Mathematics learner' });
  const snapshot = await read(parent, reportPath);
  assert.equal(snapshot.report.reviews, 1);
  for (const privateText of [title, answer, feedback]) assert.ok(!JSON.stringify(snapshot).includes(privateText));
  const parentUrl = '/dashboard/reports?' + new URLSearchParams({ child: linkId, period: snapshot.report.id, section: 'updates' });
  const parentHtml = await serverMarkup(parent.page, parentUrl);
  assert.ok(parentHtml.includes('Teacher updates') && parentHtml.includes('Released classroom reviews') && !parentHtml.includes(feedback));
  await command(learner, '/guardian/links/' + linkId + '/revoke', { expectedRevision: consent.revision }, false);
  assert.equal((await read(parent, reportPath)).report, null);
  assert.ok(!(await serverMarkup(parent.page, parentUrl)).includes('Released classroom reviews'));
  note('The guardian received one released review in the fixed, consented aggregate. Private responses and feedback stayed with the classroom, and revocation removed the report from SSR.');

  const enrollment = (await read(teacher, classPath + '/roster')).items[0];
  await command(teacher, classPath + '/roster/' + enrollment.enrollmentId + '/revoke', {});
  assert.deepEqual((await read(teacher, insights)).totals, { classes: 1, learners: 0, assignments: 1, pendingReviews: 0 });
  await verifyOrganizationDelivery({ teacher, learner, parent, reviewer });
  proof.passed = true;
} finally {
  const evidence = join(workDir, 'proof.json');
  await writeFile(evidence, JSON.stringify(proof, null, 2) + '\n');
  console.log('Evidence ' + evidence);
  await browser?.close();
  await realm?.close();
}
