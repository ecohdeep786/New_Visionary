import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { startCurriculumRealm } from './curriculum-realm.mjs';
import { professionalTracksFixture } from './professional-track-fixture.mjs';
import { liveIdentity, loginViaUi } from './qa-session.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const databaseUrl = process.env.DATA_TEST_DATABASE_URL;
assert.ok(databaseUrl, 'Use a disposable PostgreSQL database.');
const workDir = await mkdtemp(join(tmpdir(), 'visionary-classroom-handoff-'));
const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
const reviewerUid = 'qa-reviewer-' + randomUUID();
const verifierUid = 'qa-independent-verifier-' + randomUUID();
const privacyNamespace = 'role-invitation-rehearsal';
const invitationBase = '/api/account/invitations';
const password = 'Classroom-' + randomBytes(18).toString('hex');
const proof = { commit, environment: 'Compiled SSR with disposable PostgreSQL and Firebase emulators', assertions: [], passed: false };
const grantsPath = process.env.ROLE_HANDOFF_STAGING_GRANTS;
let releaseGrantReceipt;
if (grantsPath) {
  const receipt = await readFile(grantsPath, 'utf8');
  releaseGrantReceipt = JSON.parse(receipt);
  proof.databasePermissions = {
    profile: 'Separate workspace and project roles with staged baseline and release SQL',
    baselineSha256: createHash('sha256').update(receipt).digest('hex'),
  };
}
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
  assert.equal(response.status(), status, path + (body.message ? ': ' + body.message : ''));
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
async function serverMarkup(page, path, expected) {
  const response = await page.request.get('http://127.0.0.1:' + apiPort + path);
  assert.equal(response.status(), 200);
  assert.equal(response.headers()['x-visionary-revision'], commit);
  assert.match(response.headers()['cache-control'], /no-store/);
  const body = await response.text();
  const markup = body.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
  if (expected && !expected.test(markup)) {
    const embedded = /<script type="application\/json" id="visionary-server-state">([\s\S]*?)<\/script>/.exec(body);
    const state = embedded ? JSON.parse(embedded[1]) : {};
    const active = state.workspace?.workspaces?.find(row => row.id === state.workspace?.activeId);
    const failure = {
      path,
      requestReference: response.headers()['x-request-id'],
      workspaceStatus: state.workspace?.status,
      workspaceError: state.workspace?.error || undefined,
      personalWorkspace: active?.isPersonal,
      queries: state.queries?.map(row => ({ kind: row.key[2], readStatus: row.error?.status ?? 200, status: row.data?.status })),
    };
    (proof.ssrFailures ??= []).push(failure);
    assert.fail('Expected ' + expected + ' in the server document. ' + JSON.stringify(failure));
  }
  return markup;
}

async function goOfflineWithDraft(page, field, value) {
  // Keep the typed text in memory until the network is disconnected.
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 100));
  await field.evaluate((input, text) => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, value);
  assert.equal(await field.inputValue(), value);
  await page.context().setOffline(true);
  await page.clock.resume();
  await field.and(page.locator('textarea[readonly]')).waitFor({ timeout: 8000 });
}

async function verifyClassroomReconnect(actor, path, { fieldName, initial, value, draftKey, property, artifact }) {
  const { page } = actor;
  const field = page.getByRole('textbox', { name: fieldName, exact: true });
  const readOnly = field.and(page.locator('textarea[readonly]'));
  assert.equal(await field.inputValue(), initial);
  const before = (await read(actor, path))[draftKey].revision;
  await page.clock.install();
  await goOfflineWithDraft(page, field, value);
  await page.getByText('You are offline. Reconnect to save classroom changes.', { exact: true }).waitFor();
  assert.equal(await field.inputValue(), value);
  assert.equal(await page.getByRole('button', { name: 'Save draft', exact: true }).isEnabled(), false);
  assert.equal(await page.getByText('Saved to your account', { exact: true }).count(), 0);
  await page.screenshot({ path: join(workDir, artifact), animations: 'disabled' });

  const target = base + workPath(actor, path);
  const failRead = route => route.fulfill({ status: 503, json: { message: 'Temporary test interruption' } });
  await page.route(target, failRead);
  try {
    const unavailable = page.waitForResponse(response => response.url() === target && response.status() === 503);
    await page.context().setOffline(false);
    await unavailable;
    await page.getByText('Your classroom changes are paused. Retry to check the saved work.', { exact: true }).waitFor();
    assert.equal(await readOnly.inputValue(), value);
    assert.equal((await read(actor, path))[draftKey].revision, before);
  } finally {
    await page.unroute(target, failRead);
  }

  const checking = Promise.withResolvers();
  const release = Promise.withResolvers();
  await page.route(target, async route => {
    checking.resolve();
    await release.promise;
    await route.continue();
  }, { times: 1 });
  const fresh = page.waitForResponse(response => response.url() === target && response.request().method() === 'GET');
  try {
    await page.getByRole('button', { name: 'Retry', exact: true }).click();
    await Promise.race([checking.promise, new Promise((_, reject) => setTimeout(() => reject(Error('No classroom read on retry.')), 8000))]);
    assert.equal(await readOnly.inputValue(), value);
  } finally {
    release.resolve();
  }
  const confirmed = await fresh;
  assert.equal(confirmed.status(), 200);
  const requestId = confirmed.headers()['x-request-id'];
  assert.match(requestId, /^[a-f0-9-]{36}$/);
  await page.getByText('Saved to your account', { exact: true }).waitFor();
  const stored = (await read(actor, path))[draftKey];
  assert.equal(stored[property], value);
  assert.equal(stored.revision, before + 1);
  proof.classroomReconnect ??= [];
  proof.classroomReconnect.push({ field: fieldName, viewport: page.viewportSize(), requestId, before,
    after: stored.revision, screenshot: artifact });
  return stored;
}

async function joinClass(teacher, learner, classId) {
  const path = '/classes/' + classId;
  const code = (await read(teacher, path)).classroom.joinCode;
  await command(learner, '/classes/join', { code });
  const pending = await read(teacher, path + '/join-requests');
  assert.equal(pending.items.length, 1);
  await read(learner, path, 404);
  await command(teacher, path + '/join-requests', { enrollmentIds: [pending.items[0].enrollmentId] });
  assert.equal((await read(teacher, path + '/join-requests')).items.length, 0);
  assert.equal((await read(teacher, path + '/roster')).items[0].enrollmentId, pending.items[0].enrollmentId);
}

async function verifyPrivatePreparation(outsider) {
  const owner = await account('teacher', 'Lesson preparation teacher');
  const learner = await account('student', 'Lesson preparation learner');
  const { page, uid } = owner;
  const root = '/dashboard/prepare';
  const preparationApi = '/classroom/preparations';
  const title = 'Represent fractions with drawings';
  const firstLine = 'Shade one half.';
  const instructions = firstLine + '\nCompare the two drawings before sharing your explanation.';
  const button = (target, label) => target.getByRole('button', { name: label, exact: true });
  const lessonPanel = target => target.getByRole('region', { name: 'Lesson draft', exact: true });
  assert.deepEqual((await read(owner, '/classes')).items, []);
  assert.match(await serverMarkup(page, root), /No lesson drafts yet/);
  await page.goto(base + root, { waitUntil: 'networkidle' });
  await page.getByRole('textbox', { name: 'New lesson title', exact: true }).fill(title);
  await button(page, 'Create draft').click();
  await page.waitForURL(/\/dashboard\/prepare\?lesson=/);
  const lesson = new URL(page.url()).searchParams.get('lesson');
  const lessonUrl = root + '?lesson=' + lesson;
  const detail = preparationApi + '/' + lesson;
  const editor = lessonPanel(page);
  await editor.getByText('Create a class when you are ready to assign this lesson.', { exact: true }).waitFor();

  const catalog = await read(owner, '/classroom/library');
  const release = catalog.releases.find(item => item.board === 'CBSE' && item.grade === '9th' && item.medium === 'en');
  assert.ok(release, 'Load the reviewed school catalogue for the teacher fixture.');
  const topics = await read(owner, '/classroom/library?' + new URLSearchParams({ release: release.id }));
  const topic = topics.topics[0];
  assert.ok(topic);
  const pinned = (await read(owner, '/classroom/library?' + new URLSearchParams({ release: release.id, topic: topic.id }))).material;
  await button(editor, 'Choose curriculum topic').click();
  const picker = page.getByRole('dialog', { name: 'Published curriculum' });
  const edition = [release.academicYear, release.medium.toUpperCase()].join(' · ');
  const releaseRow = picker.getByRole('listitem').filter({ hasText: edition })
    .filter({ has: page.getByText('Revision ' + release.revision, { exact: true }) });
  await releaseRow.getByRole('button', { name: /CBSE.*Class 9\b/ }).click();
  await picker.getByLabel('Find a topic').fill(pinned.topic.title);
  await button(picker, 'Search topics').click();
  await picker.getByRole('button').filter({ has: page.getByText(pinned.topic.title, { exact: true }) }).click();
  await button(picker, 'Attach this topic').click();

  const field = editor.getByRole('textbox', { name: 'Lesson instructions', exact: true });
  await field.fill(instructions);
  await field.press('Control+Home');
  await field.press('Shift+End');
  await editor.getByText('Saved to your account', { exact: true }).waitFor();
  const original = await read(owner, detail);
  const selection = original.draft.value.editorPosition;
  assert.equal(original.draft.value.instructions, instructions);
  assert.deepEqual(original.draft.value.curriculum, pinned.reference);
  assert.equal(selection?.start, 0);
  assert.equal(selection.end, firstLine.length);

  await request(outsider.page, outsider.uid, workPath(owner, detail), undefined, 404);
  await request(outsider.page, outsider.uid, workPath(outsider, detail), undefined, 404);
  await request(learner.page, learner.uid, workPath(owner, detail), undefined, 404);
  const other = await signIn(owner.email);
  await other.setViewportSize({ width: 390, height: 844 });
  const home = await serverMarkup(other, '/dashboard/home');
  assert.ok(home.includes(title) && home.includes(lessonUrl));
  await other.goto(base + '/dashboard/home', { waitUntil: 'networkidle' });
  await other.getByRole('link', { name: 'Edit lesson', exact: true }).click();
  await other.waitForURL(base + lessonUrl);
  const markup = await serverMarkup(other, lessonUrl);
  assert.ok(markup.includes(instructions) && markup.includes(title) && markup.includes(pinned.topic.title));
  const phoneField = lessonPanel(other).getByRole('textbox', { name: 'Lesson instructions', exact: true });
  assert.equal(await phoneField.inputValue(), instructions);
  await phoneField.evaluate((input, expected) => new Promise((resolve, reject) => {
    const until = performance.now() + 2500;
    const check = () => {
      if (input.selectionStart === expected.start && input.selectionEnd === expected.end) resolve(true);
      else if (performance.now() > until) reject(Error('The lesson selection did not restore.'));
      else requestAnimationFrame(check);
    };
    check();
  }), selection);
  await lessonPanel(other).screenshot({ path: join(workDir, 'resumed-private-preparation.png'), animations: 'disabled' });

  const { id: classId } = await command(owner, '/classes', { name: 'Preparation workshop', subject: 'Mathematics' });
  await joinClass(owner, learner, classId);
  await request(page, uid, workPath(owner, detail + '/assignment'),
    { version: 1, commandId: randomUUID(), expectedRevision: original.draft.revision - 1, classId }, 409);
  const classChoice = await serverMarkup(other, lessonUrl);
  assert.ok(classChoice.includes('value="' + classId + '">Preparation workshop</option>'),
    'The current class must be offered in the server-rendered lesson editor.');
  await other.reload({ waitUntil: 'networkidle' });
  await lessonPanel(other).getByRole('combobox', { name: 'Choose a class', exact: true }).selectOption(classId);
  let lost, sent, copyStatus;
  await other.route(url => url.pathname === workPath(owner, detail + '/assignment'), async route => {
    sent = route.request().postDataJSON();
    const written = await route.fetch();
    copyStatus = written.status();
    lost = await written.json();
    await route.abort('failed');
  }, { times: 1 });
  await button(lessonPanel(other), 'Create class assignment draft').click();
  await other.getByText('The classroom change could not be confirmed. Retry to check the same command.', { exact: true }).waitFor();
  assert.equal(copyStatus, 200, lost?.message);
  const assignment = '/assignments/' + lost.id;
  await read(learner, assignment, 404);
  await button(lessonPanel(other), 'Create class assignment draft').click();
  await other.waitForURL(base + '/dashboard/class/' + classId + '?assignment=' + lost.id + '&step=prepare');
  assert.deepEqual(await request(page, uid, workPath(owner, detail + '/assignment'), sent), lost);
  assert.equal((await read(owner, '/classes/' + classId)).assignments.length, 1);
  const copied = await read(owner, assignment);
  assert.equal(copied.draft.instructions, instructions);
  assert.deepEqual(copied.draft.curriculum.reference, pinned.reference);
  assert.equal(copied.published, null);
  await command(owner, detail, { expectedRevision: original.draft.revision, ...original.draft.value,
    instructions: 'A later private lesson revision.', editorPosition: null });
  await command(owner, assignment + '/publish', { expectedRevision: copied.draft.revision });
  const visible = await read(learner, assignment);
  assert.equal(visible.published.instructions, instructions);
  assert.deepEqual(visible.published.curriculum.reference, pinned.reference);
  assert.ok(!JSON.stringify(visible).includes('A later private lesson revision.'));
  await other.context().close();
  note('Teacher prepared a private lesson before creating a class. An independent phone-sized sign-in restored the exact title, text selection and pinned curriculum in SSR. A stale copy was denied, a dropped copy response replayed without duplication, and only the explicitly published assignment version reached the enrolled learner.');
}

async function grantRehearsalAccess(fixture) {
  assert.match(fixture.schema, /^data02_[a-f0-9]{32}$/);
  assert.match(fixture.runtimeRole, /^data02r_[a-f0-9]{32}$/);
  const schema = '"' + fixture.schema + '"';
  const role = '"' + fixture.runtimeRole + '"';
  const grants = [
    ['project-source-editor/grants.sql', 'PROJECT_ROLE', ['project_drafts', 'project_source_snapshots', 'build_revision_sources', 'project_draft_commands']],
    ['career/grants.sql', 'WORKSPACE_ROLE', ['career_goals', 'career_evidence', 'self_reviews', 'portfolio_shares', 'career_commands', 'resources', 'career_direction_drafts']],
    ['organization/grants.sql', 'WORKSPACE_ROLE', ['organization_audit_positions']],
    ['organization-analytics/grants.sql', 'WORKSPACE_ROLE', ['organization_analytics_snapshots', 'organization_analytics_positions']],
  ];
  for (const [file, placeholder, tables] of grants) {
    await fixture.admin.$executeRawUnsafe('REVOKE ALL ON ' + tables.map(table => schema + '.' + table).join(', ') + ' FROM ' + role);
    const source = await readFile(join(root, 'infrastructure/gcp', file), 'utf8');
    for (const sql of source.replace(/^--.*$/gm, '').split(';').filter(statement => statement.trim())) {
      await fixture.admin.$executeRawUnsafe(sql.replaceAll('product.', schema + '.').replaceAll(placeholder, role));
    }
  }
  const req = createRequire(join(root, 'backend/upstream/backend/package.json'));
  const { verifyCareerAccess } = req('./dist/src/career/career-database.js');
  const { verifyProjectSourceAccess } = req('./dist/src/projects/project-source-authority.js');
  const { verifyOrganizationAccess } = req('./dist/src/organization/organization.service.js');
  const { verifyOrganizationAnalyticsAccess } = req('./dist/src/organization/organization-analytics.service.js');
  await fixture.runtime.$transaction(async tx => {
    await verifyCareerAccess(tx, true);
    await verifyProjectSourceAccess(tx);
    await verifyOrganizationAccess(tx);
    await verifyOrganizationAnalyticsAccess(tx);
  });
}

async function verifyTeacherGrowth(outsider, recipient) {
  const owner = await account('teacher', 'Teacher development author');
  const { page, uid, workspaceId } = owner;
  const savedTitle = 'Make fraction explanations easier to follow';
  const projectTitle = 'Fraction explanation practice';
  const packageText = 'An editable model for comparing the parts of a whole.';
  const evidenceText = 'I reviewed the labels with a colleague and identified one unclear step.';
  const reflection = 'Next I will check whether learners can name the whole before comparing.';
  const goalsPath = '/career/goals';
  const growth = '/dashboard/growth';
  const legacy = randomUUID();
  const legacyData = { title: 'Earlier professional goal', category: 'Engineering', skill: 'Review',
    outcome: 'Earlier personal work.', step: 'direction', evidence: { source: null, note: '' }, portfolio: null, recipient: '' };
  const store = realm.f.db;
  await store.$executeRaw`INSERT INTO career_goals (id,uid,workspace_id,revision,data)
    VALUES (${legacy}::uuid,${uid},${workspaceId},1,${JSON.stringify(legacyData)}::jsonb)`;
  const shared = randomUUID();
  await store.workspace.create({ data: { id: shared, name: 'Growth test institution', slug: shared, uid: outsider.uid, isPersonal: false,
    memberships: { create: [{ uid: outsider.uid, role: 'OWNER', source: 'direct' }, { uid, role: 'MEMBER', source: 'invitation' }] } } });
  await request(page, uid, '/api/workspaces/' + shared + goalsPath, undefined, 404);
  await read(owner, goalsPath + '?goal=' + legacy, 404);
  await request(page, uid, workPath(owner, goalsPath), {
    version: 1, commandId: randomUUID(), id: randomUUID(), expectedRevision: 0, data: legacyData,
  }, 404);

  const project = await request(page, uid, workPath(owner, '/projects'), { commandId: randomUUID(), title: projectTitle }, 201);
  const projectPath = workPath(owner, '/projects/' + project.projectId);
  const source = await request(page, uid, projectPath + '/drafts', {
    version: 1, commandId: randomUUID(), operation: 'create', path: 'index.html', text: '<h1>Compare fractions</h1>',
    expectedHeadRevision: 0, expectedDraftRevision: 0, selection: { start: 0, end: 0, scrollTop: 0 },
  }, 201);
  function saveVersion(baseRevision, body, extra = {}) {
    return request(page, uid, projectPath + '/revisions', {
      commandId: randomUUID(), baseRevision, draft: { title: projectTitle, body, status: 'in-progress', milestones: [true,false,false] }, ...extra,
    }, 201);
  }
  assert.equal((await saveVersion(0, packageText, { sourceDraft: { revision: source.revision, digest: source.manifestDigest } })).revisionNo, 1);
  const button = (view, name) => view.getByRole('button', { name, exact: true });
  const link = (view, name) => view.getByRole('link', { name, exact: true });
  const status = view => view.getByText('Saved to your account', { exact: true });
  async function post(view, path, action, matches = () => true) {
    const [response] = await Promise.all([
      view.waitForResponse(reply => new URL(reply.url()).pathname === workPath(owner, path) &&
        reply.request().method() === 'POST' && matches(reply.request().postDataJSON())),
      action(),
    ]);
    return response;
  }
  const newMarkup = await serverMarkup(page, growth + '?new=1');
  assert.match(newMarkup, /New teaching goal/);
  assert.ok(!newMarkup.includes(legacyData.title));
  await page.goto(base + growth + '?new=1', { waitUntil: 'networkidle' });
  await page.getByLabel('Teaching goal', { exact: true }).fill(savedTitle);
  await page.getByLabel('Teaching area', { exact: true }).fill('Mathematics');
  await page.getByLabel('Skill to improve', { exact: true }).fill('Visual explanation');
  const response = await post(page, goalsPath, () => button(page, 'Create goal').click());
  assert.equal(response.status(), 200, (await response.json()).message);
  const { id, goalKind } = await response.json();
  assert.equal(goalKind, 'teaching');
  const goalPath = growth + '?goal=' + id;
  await page.waitForURL(base + goalPath + '&step=direction');
  assert.equal((await request(page, uid, workPath(owner, goalsPath), response.request().postDataJSON())).id, id);
  await read(outsider, goalsPath + '?goal=' + id, 404);
  await read(recipient, goalsPath, 404);

  await link(page, 'Evidence').click();
  await page.getByRole('combobox', { name: 'Build project', exact: true }).selectOption(project.projectId);
  const savedEvidence = await post(page, goalsPath, () => page.getByLabel('Evidence note', { exact: true }).fill(evidenceText),
    body => body.data.evidence.note === evidenceText);
  assert.equal(savedEvidence.status(), 200);
  await status(page).waitFor();

  const fresh = await signIn(owner.email);
  await fresh.setViewportSize({ width: 390, height: 844 });
  assert.match(await serverMarkup(fresh, goalPath), /I reviewed the labels with a colleague/);
  const resumePage = await fresh.goto(base + goalPath, { waitUntil: 'networkidle' });
  assert.equal(resumePage.status(), 200);
  const reopenedNote = fresh.getByRole('textbox', { name: 'Evidence note', exact: true });
  const value = await reopenedNote.inputValue({ timeout: 10000 }).catch(async error => {
    await fresh.screenshot({ path: join(workDir, 'teacher-growth-resume-failure.png'), animations: 'disabled' });
    const headings = await fresh.getByRole('heading').allTextContents();
    throw new Error('Teacher Growth did not reopen the saved evidence in the browser (' +
      new URL(fresh.url()).pathname + '): ' + headings.join(', '), { cause: error });
  });
  assert.equal(value, evidenceText);
  const evidencePath = '/career/goals/' + id + '/evidence';
  assert.equal((await post(fresh, evidencePath, () => button(fresh, 'Add evidence').click())).status(), 200);
  await fresh.getByRole('region', { name: 'Saved evidence' }).getByText(evidenceText, { exact: true }).waitFor();
  const [linked] = (await read(owner, evidencePath)).items;
  assert.equal(linked.sourceId, project.projectId);
  assert.equal(linked.sourceRevision, '1');

  await link(fresh, 'Self-review').click();
  const savedReview = await post(fresh, '/career/self-reviews', () => fresh.getByLabel('Your reflection', { exact: true }).fill(reflection));
  assert.equal(savedReview.status(), 200);
  await status(fresh).waitFor();
  assert.ok((await serverMarkup(page, goalPath)).includes(reflection));
  assert.ok((await serverMarkup(page, '/dashboard/home')).includes(goalPath + '&amp;step=review'));
  await fresh.screenshot({ path: join(workDir, 'teacher-growth-review.png'), animations: 'disabled' });

  await link(fresh, 'Portfolio').click();
  await fresh.getByRole('combobox', { name: 'Build project', exact: true }).selectOption(project.projectId);
  const portfolioDraft = await post(fresh, goalsPath, () => fresh.getByLabel('Recipient email', { exact: true }).fill(recipient.email),
    body => body.data.recipient === recipient.email && body.data.portfolio?.revision === 1);
  assert.equal(portfolioDraft.status(), 200);
  await status(fresh).waitFor();
  await button(fresh, 'Preview revision').click();
  await fresh.getByText(packageText, { exact: true }).waitFor();
  await button(fresh, 'Share revision').click();
  const grant = await post(fresh, '/career/portfolio/shares',
    () => button(fresh.getByRole('dialog', { name: 'Share this revision?' }), 'Confirm share').click());
  assert.equal(grant.status(), 200);
  const shareId = (await grant.json()).id;
  assert.equal((await saveVersion(1, 'Revised after sharing the first version.')).revisionNo, 2);
  const shareURL = '/dashboard/portfolio/' + shareId;
  const share = await serverMarkup(recipient.page, shareURL);
  assert.ok(share.includes(packageText) && !share.includes(reflection) && !share.includes('Revised after sharing the first version.'));
  const shareApi = '/api/portfolio/shares/' + shareId;
  await request(outsider.page, outsider.uid, shareApi, undefined, 404);
  await button(fresh, 'Revoke access').click();
  const revoked = await post(fresh, '/career/portfolio/shares/' + shareId + '/revoke',
    () => button(fresh.getByRole('dialog', { name: 'Revoke access?' }), 'Confirm revoke').click());
  assert.equal(revoked.status(), 200);
  await fresh.getByRole('region', { name: 'Portfolio links', exact: true }).getByText('Revision 1 · Revoked', { exact: true }).waitFor();
  await request(recipient.page, recipient.uid, shareApi, undefined, 404);
  assert.match(await serverMarkup(recipient.page, shareURL), /This portfolio link is unavailable/);

  await link(fresh, 'Goal').click();
  await button(fresh, 'Ask about this goal').click();
  await fresh.waitForURL(/\/dashboard\/ask\?conversation=/);
  const question = 'How can I check whether learners recognize the whole?';
  const conversation = new URL(fresh.url()).searchParams.get('conversation');
  await fresh.getByRole('textbox', { name: 'Question draft', exact: true }).fill(question);
  const saveDraft = button(fresh, 'Save draft');
  if (await saveDraft.isEnabled()) await saveDraft.click();
  await fresh.getByText('Draft saved to your account', { exact: true }).waitFor();
  const mentoring = await serverMarkup(page, '/dashboard/ask?conversation=' + conversation);
  assert.ok(mentoring.includes(question) && mentoring.includes(savedTitle) && mentoring.includes(goalPath));
  await read(outsider, '/guide/conversations/' + conversation, 404);
  await fresh.context().close();
  await page.context().close();
  note('Teacher Growth saved private goals, pinned Build evidence, a reflection and an Ask draft. A separate sign-in restored them from SSR. The verified recipient saw only the shared Build revision until revocation. Other accounts, organization workspaces and the earlier career namespace could not open teaching goals.');
}

async function verifyReportConversation(parent, outsider, linkId, first, second) {
  const { page, uid } = parent;
  const guardian = '/guardian';
  const reportPath = guardian + '/children/' + linkId + '/reports';
  const askPath = workPath(parent, guardian + '/children/' + linkId + '/questions');
  const positionPath = workPath(parent, guardian + '/reports/position');
  const route = snapshotId => '/dashboard/reports?' + new URLSearchParams({ child: linkId, period: snapshotId });
  const periodPicker = view => view.getByRole('combobox', { name: 'Report period', exact: true });
  const draft = view => view.getByRole('combobox', { name: 'Report question', exact: true });
  const conversation = view => view.getByRole('region', { name: 'Report conversation', exact: true });
  const saved = view => view.getByText('Saved to your account', { exact: true });
  const posted = (view, path, condition = () => true) => view.waitForResponse(response =>
    new URL(response.url()).pathname === path && response.request().method() === 'POST' && condition(response.request().postDataJSON()));

  async function choose(view, id, prompt) {
    const [response] = await Promise.all([
      posted(view, positionPath, body => body.snapshotId === id && body.prompt === prompt),
      draft(view).selectOption(prompt),
    ]);
    assert.equal(response.status(), 200);
    await saved(view).waitFor();
  }
  async function ask(prompt, label) {
    await choose(page, first.id, prompt);
    const [response] = await Promise.all([
      posted(page, askPath),
      page.getByRole('region', { name: 'Ask about this snapshot', exact: true })
        .getByRole('button', { name: 'Ask', exact: true }).click(),
    ]);
    assert.equal(response.status(), 200);
    const receipt = await response.json();
    await conversation(page).getByRole('listitem', { name: 'Saved answer', exact: true })
      .getByRole('button', { name: label, exact: true }).waitFor();
    assert.deepEqual(await request(page, uid, askPath, response.request().postDataJSON()), receipt);
    return receipt.id;
  }

  await page.goto(base + route(first.id) + '&section=updates', { waitUntil: 'networkidle' });
  const initial = await ask('learning', 'How many lessons were started?');
  const followUp = await ask('updates', 'How many teacher reviews were released?');
  const answer = await read(parent, guardian + '/questions/' + followUp);
  assert.equal(answer.count, first.reviews);
  assert.equal(answer.snapshotId, first.id);
  assert.deepEqual((await read(parent, reportPath + '?period=' + first.id)).questions.map(question => question.id), [followUp, initial]);
  await read(outsider, guardian + '/questions/' + followUp, 404);
  await choose(page, first.id, 'practice');
  await page.waitForURL(url => url.searchParams.get('period') === first.id && url.searchParams.get('question') === followUp);
  const firstUrl = page.url();

  await periodPicker(page).selectOption(second.id);
  await page.waitForURL(url => url.searchParams.get('period') === second.id);
  await choose(page, second.id, 'learning');
  assert.equal(await conversation(page).count(), 0);

  const returning = await signIn(parent.email);
  await returning.setViewportSize({ width: 390, height: 844 });
  const alternate = await serverMarkup(returning, '/dashboard/reports');
  assert.ok(alternate.includes('<option value="learning" selected=""') && !alternate.includes('Report conversation'));
  const markup = await serverMarkup(returning, route(first.id));
  assert.ok(markup.includes('Report conversation') && markup.includes('How many teacher reviews were released?') &&
    markup.includes('Released classroom reviews') && markup.includes('<option value="practice" selected=""'));
  await returning.goto(base + route(first.id), { waitUntil: 'networkidle' });
  assert.equal(await draft(returning).inputValue(), 'practice');
  assert.equal(await conversation(returning).getByRole('listitem').count(), 2);
  await page.waitForURL(url => url.searchParams.get('period') === second.id);
  await saved(returning).waitFor();
  const before = (await read(parent, reportPath + '?period=' + first.id)).position.revision;
  await returning.screenshot({ path: join(workDir, 'parent-report-conversation.png'), animations: 'disabled' });
  await returning.clock.install();
  await returning.clock.pauseAt(await returning.evaluate(() => Date.now() + 100));
  await draft(returning).selectOption('updates');
  assert.equal(await draft(returning).inputValue(), 'updates');
  await returning.context().setOffline(true);
  await returning.clock.resume();
  await draft(returning).and(returning.locator('select:disabled')).waitFor({ timeout: 8000 });
  await returning.getByText('You are offline. Reconnect to save changes to this report.', { exact: true }).waitFor();
  assert.equal(await draft(returning).inputValue(), 'updates');
  assert.equal(await returning.getByRole('button', { name: 'Ask', exact: true }).isEnabled(), false);
  assert.equal(await saved(returning).count(), 0);
  const reportRequest = workPath(parent, reportPath);
  const matches = url => url.pathname === reportRequest;
  const failedRead = route => route.fulfill({ status: 503, json: { message: 'Temporary report read failure' } });
  await returning.route(matches, failedRead);
  try {
    const failed = returning.waitForResponse(response => matches(new URL(response.url())) && response.status() === 503);
    await returning.context().setOffline(false);
    await failed;
    await returning.getByText('Your report could not be checked. Try again before making changes.', { exact: true }).waitFor();
    assert.equal(await draft(returning).inputValue(), 'updates');
    assert.equal(await draft(returning).isEnabled(), false);
  } finally {
    await returning.unroute(matches, failedRead);
  }
  const checkStarted = Promise.withResolvers();
  const releaseCheck = Promise.withResolvers();
  await returning.route(matches, async route => {
    checkStarted.resolve();
    await releaseCheck.promise;
    await route.continue();
  }, { times: 1 });
  const retry = returning.getByRole('button', { name: 'Try again', exact: true });
  const [confirmed, committed] = await Promise.all([
    returning.waitForResponse(response => matches(new URL(response.url())) && response.status() === 200),
    posted(returning, positionPath, body => body.snapshotId === first.id && body.prompt === 'updates'),
    (async () => {
      try {
        await retry.click({ timeout: 8000 });
        await Promise.race([checkStarted.promise, new Promise((_, reject) => setTimeout(() => reject(Error('No report read on retry.')), 8000))]);
        await returning.getByText('Checking whether this report is still shared…', { exact: true }).waitFor({ timeout: 8000 });
        assert.equal(await draft(returning).isEnabled(), false);
        assert.equal(await draft(returning).inputValue(), 'updates');
        assert.equal((await read(parent, reportPath + '?period=' + first.id)).position.revision, before);
        await returning.screenshot({ path: join(workDir, 'parent-report-reconnect.png'), animations: 'disabled', timeout: 8000 });
      } finally {
        releaseCheck.resolve();
      }
    })(),
  ]);
  const requestId = confirmed.headers()['x-request-id'];
  assert.match(requestId, /^[a-f0-9-]{36}$/);
  assert.equal(committed.status(), 200);
  await saved(returning).waitFor();
  const restoredReport = await read({ ...parent, page: returning }, reportPath + '?period=' + first.id);
  assert.equal(restoredReport.position.prompt, 'updates');
  assert.equal(restoredReport.position.revision, before + 1);
  proof.parentReconnect = { requestId, before, revision: restoredReport.position.revision, screenshot: 'parent-report-reconnect.png' };
  note('An unsent Parent question stayed visible through a network loss and a failed reconnect read. A confirmed reread reopened editing and saved the same draft.');
  note('The parent asked two questions on one shared report, saved a third as a draft, and switched periods. A fresh sign-in restored the two pinned answers and the first report’s unsent choice in SSR. The second period retained its own draft. Replaying the send produced one answer and the other account was denied.');
  return { returning, followUp, route, firstUrl };
}

async function verifyCareerReconnect(professional, editor, goalId, goal) {
  const reviewPath = '/career/self-reviews';
  const reviewUrl = reviewPath + '?' + new URLSearchParams({ goal: goalId });
  const savedReflection = 'Review the dashboard with the team.';
  const unsent = 'Review the dashboard and compare the weekly figures.';
  await command(professional, reviewPath, { goalId, expectedRevision: 0, body: savedReflection });
  await editor.setViewportSize({ width: 390, height: 844 });
  await editor.goto(base + '/dashboard/growth', { waitUntil: 'networkidle' });
  const field = editor.getByRole('textbox', { name: 'Your reflection', exact: true });
  await editor.getByRole('heading', { name: goal.title, exact: true }).waitFor();
  assert.equal(await field.inputValue(), savedReflection);
  const before = (await read(professional, reviewUrl)).draft.revision;
  await editor.clock.install();
  await goOfflineWithDraft(editor, field, unsent);
  await editor.getByText('You are offline. Reconnect to save changes to your goals.', { exact: true }).waitFor();
  assert.equal(await editor.getByRole('button', { name: 'Save draft', exact: true }).isEnabled(), false);
  assert.equal(await editor.getByText('Saved to your account', { exact: true }).count(), 0);
  // Changing the last goal from another sign-in must not displace the open reflection.
  await command(professional, '/career/goals', { id: randomUUID(), expectedRevision: 0,
    data: { ...goal, title: 'Another career goal' } });

  const matches = url => url.pathname === workPath(professional, reviewPath) && url.searchParams.get('goal') === goalId;
  const failRead = route => route.fulfill({ status: 503, json: { message: 'Temporary career read failure' } });
  await editor.route(matches, failRead);
  try {
    const failed = editor.waitForResponse(response => matches(new URL(response.url())) && response.status() === 503);
    await editor.context().setOffline(false);
    await failed;
    await editor.getByText('Your saved goals could not be checked. Try again before editing.', { exact: true }).waitFor();
    assert.equal(await field.and(editor.locator('textarea[readonly]')).inputValue(), unsent);
  } finally {
    await editor.unroute(matches, failRead);
  }

  const checking = Promise.withResolvers();
  const release = Promise.withResolvers();
  await editor.route(matches, async route => {
    checking.resolve();
    await release.promise;
    await route.continue();
  }, { times: 1 });
  const [confirmed] = await Promise.all([
    editor.waitForResponse(response => matches(new URL(response.url())) && response.status() === 200),
    (async () => {
      try {
        await editor.getByRole('button', { name: 'Try again', exact: true }).click({ timeout: 8000 });
        await Promise.race([checking.promise, new Promise((_, reject) => setTimeout(() => reject(Error('No career read on retry.')), 8000))]);
        await editor.getByText('Checking your saved goals…', { exact: true }).waitFor({ timeout: 8000 });
        assert.equal(await field.and(editor.locator('textarea[readonly]')).inputValue(), unsent);
        assert.equal((await read(professional, reviewUrl)).draft.revision, before);
        await editor.screenshot({ path: join(workDir, 'career-reflection-reconnect.png'), animations: 'disabled', timeout: 8000 });
      } finally {
        release.resolve();
      }
    })(),
  ]);
  await editor.getByText('Saved to your account', { exact: true }).waitFor();
  const { draft: stored } = await read(professional, reviewUrl);
  assert.equal(stored.body, unsent);
  assert.equal(stored.revision, before + 1);
  assert.match(await serverMarkup(professional.page, '/dashboard/growth?goal=' + goalId + '&step=review'), /compare the weekly figures/);
  const requestId = confirmed.headers()['x-request-id'];
  assert.match(requestId, /^[a-f0-9-]{36}$/);
  proof.careerReconnect = { requestId, before, revision: stored.revision, screenshot: 'career-reflection-reconnect.png' };
  note('An offline Professional reflection stayed with its original goal through a failed reread and a newer goal created in another sign-in. The authorized retry saved the reflection once and the other sign-in received it in SSR.');
}

async function verifyCareerMentoring(professional, outsider) {
  const goalId = randomUUID();
  const title = 'Build a useful demand dashboard';
  const question = 'How should I test whether the first screen is useful?';
  const goal = { title, category: 'Analytics', skill: 'Dashboard design',
    outcome: 'Give the team one dependable view of weekly demand.', step: 'direction',
    evidence: { source: null, note: 'A private evidence note' }, portfolio: null, recipient: '' };
  await command(professional, '/career/goals', { id: goalId, expectedRevision: 0, data: goal });
  const career = '/dashboard/career?goal=' + goalId;
  const initial = await serverMarkup(professional.page, career);
  assert.ok(initial.includes(title) && initial.includes('Ask about this goal'));
  await professional.page.goto(base + career, { waitUntil: 'networkidle' });
  await professional.page.getByRole('button', { name: 'Ask about this goal', exact: true }).click();
  await professional.page.waitForURL(/\/dashboard\/ask\?conversation=/);
  const id = new URL(professional.page.url()).searchParams.get('conversation');
  const path = '/guide/conversations/' + id;
  const ask = '/dashboard/ask?conversation=' + id;
  await professional.page.getByRole('textbox', { name: 'Question draft', exact: true }).fill(question);
  const saveDraft = professional.page.getByRole('button', { name: 'Save draft', exact: true });
  if (await saveDraft.isEnabled()) await saveDraft.click();
  await professional.page.getByText('Draft saved to your account', { exact: true }).waitFor();
  const confirmed = await read(professional, path);
  assert.equal(confirmed.context.id, goalId);
  assert.equal(confirmed.draft.text, question);
  assert.ok(!JSON.stringify(confirmed).includes(goal.evidence.note));

  const second = await signIn(professional.email);
  await second.goto(base + career, { waitUntil: 'networkidle' });
  await second.getByRole('button', { name: 'Ask about this goal', exact: true }).click();
  await second.waitForURL(base + ask);
  const restored = await serverMarkup(second, ask);
  assert.ok(restored.includes(title) && restored.includes(question));
  await request(outsider.page, outsider.uid, workPath(professional, path), undefined, 404);
  assert.ok(!(await serverMarkup(outsider.page, ask)).includes(question));
  await second.getByRole('link', { name: 'Back to saved goal', exact: true }).click();
  await second.waitForURL(base + career);
  note('Career opened one goal-bound Ask thread. A fresh sign-in resumed the saved question in the initial HTML, and a different professional could not open it.');
  await verifyCareerReconnect(professional, second, goalId, goal);
  await second.context().close();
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
  await serverMarkup(returningProfessional, '/dashboard/learn', /Software Engineering/);

  const operation = 'workspace.membership.revoked';
  const audit = (await read(admin, '/organization/audit?period=7&source=membership')).entries;
  assert.equal(audit.filter(row => row.operation === operation && row.reference === grant.id).length, 1);
  const notices = (await read(admin, '/organization/notifications')).items;
  assert.equal(notices.filter(row => row.operation === operation && row.targetId === grant.id).length, 1);
  assert.equal(await realm.f.db.outboxEvent.count({ where: { topic: operation, uid: professional.uid, workspaceId } }), 1);
  note('An owner confirmed removal in People. A lost response retried the same receipt, while a former member’s still-signed-in browser lost the assigned topic and reopened its own saved Learn workspace. One audit entry and one organization update recorded the change.');
}

async function verifyInvitations({ admin, organization, professional, parent, reviewer }) {
  const { db, schema, runtimeRole } = realm.f;
  assert.match(schema, /^data02_[a-f0-9]{32}$/);
  assert.match(runtimeRole, /^data02r_[a-f0-9]{32}$/);
  for (const table of ['invitations', 'institution_approvals']) {
    await db.$executeRawUnsafe('REVOKE SELECT, INSERT, UPDATE, DELETE ON "' + schema + '".' + table + ' FROM "' + runtimeRole + '"');
  }
  const path = join(root, 'infrastructure/gcp/organization/invitation-grants.sql');
  const grants = (await readFile(path, 'utf8')).replace(/^--.*$/gm, '').split(';').map(sql => sql.trim()).filter(Boolean);
  for (const grant of grants) {
    await db.$executeRawUnsafe(grant.replaceAll('product.', '"' + schema + '".').replaceAll('WORKSPACE_ROLE', '"' + runtimeRole + '"'));
  }
  const req = createRequire(join(root, 'backend/upstream/backend/package.json'));
  const { verifyInvitationAccess } = req('./dist/src/invitations/invitation-access.js');
  await realm.f.runtime.$transaction(verifyInvitationAccess);
  const { privacyPolicyDraft, digest } = req('./dist/src/privacycore/privacy-policy.js');
  const { FirebaseProductService } = req('./dist/src/auth/firebase-product/firebase-product.service.js');
  const accounts = realm.app.get(FirebaseProductService).getDatabase();
  const control = accounts.collection('visionary_privacy_control').doc(privacyNamespace);
  const draft = privacyPolicyDraft();
  for (const row of draft.policy.classes) row.retention = { mode: 'owner_controlled', rationale: 'Disposable role journey only.' };
  const policyDigest = digest(draft.policy);
  const approvedAt = new Date();
  const expiresAt = new Date(Date.now() + 14 * 86400000);
  await control.collection('policies').doc('current').set({ policy: draft.policy, approval: {
    state: 'approved', policyVersion: draft.policy.policyVersion, policyDigest, approvedBy: verifierUid, approvedAt: approvedAt.toISOString(),
  } });
  const list = invitationBase + '?' + new URLSearchParams({ workspaceId: admin.workspaceId });
  await request(admin.page, admin.uid, list, undefined, 403);
  for (const actor of [parent, reviewer]) {
    await control.collection('acknowledgements').doc(digest(actor.uid)).set({
      uid: actor.uid, policyVersion: draft.policy.policyVersion, policyDigest, purpose: 'personal-policy-review',
      status: 'active', expiresAt: expiresAt.toISOString(), revokedAt: null,
    });
  }
  for (const actor of [organization, parent, reviewer]) {
    await db.admissionAssurance.create({ data: { uid: actor.uid, classification: 'adult', reviewerUid: verifierUid,
      policy: 'admission-all-ages-v1', evidenceRef: 'proof_verified_adult_role_fixture',
      issuedAt: approvedAt, expiresAt, revision: 1 } });
  }
  const workspacesPage = '/dashboard/workspaces?invitation=1';
  const policyCommandPath = invitationBase + '/policy-acknowledgement';
  const capabilityPath = '/api/auth/me?passive=1&workspaceFeatures=1';
  const verifiedPolicyText = 'Authenticate and secure the owning account.';
  const currentPolicy = { policyVersion: draft.policy.policyVersion, policyDigest, expectedRevision: 0 };
  const renderedReview = await serverMarkup(admin.page, workspacesPage);
  assert.ok(renderedReview.includes(verifiedPolicyText) && renderedReview.includes('Owner-controlled retention'),
    'The installed policy purpose and retention must appear in the initial Workspaces document.');
  await admin.page.goto(base + workspacesPage, { waitUntil: 'networkidle' });
  await admin.page.getByRole('button', { name: 'Acknowledge privacy policy', exact: true }).click();
  await admin.page.getByText('Privacy acknowledgement saved to your account.', { exact: true }).waitFor();
  const approval = await request(reviewer.page, reviewer.uid, invitationBase + '/institution/approve', {
    workspaceId: admin.workspaceId, administratorUid: admin.uid, evidenceRef: 'proof_curriculum_delivery_test',
    expiresAt: expiresAt.toISOString(),
  }, 201);

  await request(parent.page, parent.uid, list, undefined, 403);
  const current = await request(admin.page, admin.uid, '/api/account/preferences');
  await request(admin.page, admin.uid, '/api/account/preferences', { version: 1, commandId: randomUUID(),
    expectedRevision: current.revision, payload: { lastWorkspaceId: admin.workspaceId } }, 200, 'PATCH');
  const people = '/dashboard/people';
  const markup = await serverMarkup(admin.page, people);
  assert.match(markup, /Workspace invitations/);
  assert.ok(markup.includes('No pending invitations on this page.'), 'The compiled People document must render the authorized invitation record list.');
  await admin.page.goto(base + people, { waitUntil: 'networkidle' });
  await admin.page.getByLabel('Recipient email').fill(professional.email);
  // Lose only the readback response. The saved code appears after explicit
  // confirmation, and the server still owns exactly one pending delivery.
  await admin.page.route(url => url.pathname === invitationBase + '/pending', route => route.fulfill({
    status: 503, contentType: 'application/json', body: JSON.stringify({ message: 'Synthetic interrupted invitation readback.' }),
  }), { times: 1 });
  const issueResponse = admin.page.waitForResponse(response => new URL(response.url()).pathname === invitationBase + '/issue', { timeout: 15000 });
  await admin.page.getByRole('button', { name: 'Create invitation', exact: true }).click();
  const issued = await issueResponse;
  if (issued.status() !== 201) {
    const { message, code } = await issued.json();
    assert.fail('Invitation issue returned ' + issued.status() + ' ' + (code ?? message));
  }
  const retry = admin.page.getByRole('button', { name: 'Retry confirmation', exact: true });
  try { await retry.waitFor({ timeout: 12000 }); }
  catch {
    const statuses = await admin.page.locator('#main [role="alert"], #main [role="status"]').allTextContents();
    assert.fail('Expected an explicit readback retry. Statuses: ' + statuses.join(' | '));
  }
  assert.equal(await admin.page.getByLabel('Invitation code', { exact: true }).count(), 0);
  await retry.click();
  const codeInput = admin.page.getByLabel('Invitation code', { exact: true });
  await codeInput.waitFor();
  const token = await codeInput.inputValue();
  assert.match(token, /^[A-Za-z0-9_-]{43}$/);
  const operatorB = await signIn(organization.email);
  const html = await serverMarkup(operatorB, people);
  assert.ok(html.includes(professional.email));
  assert.ok(!html.includes(token));
  const pending = await request(operatorB, organization.uid, list);
  assert.equal(pending.entries.length, 1);
  assert.equal(pending.entries[0].email, professional.email);
  assert.ok(!Object.hasOwn(pending.entries[0], 'tokenHash'));
  await request(admin.page, admin.uid, invitationBase + '/issue',
    { workspaceId: admin.workspaceId, email: professional.email, role: 'MEMBER' }, 409);
  await request(professional.page, professional.uid, invitationBase + '/accept', { token }, 403);
  await request(parent.page, parent.uid, invitationBase + '/accept', { token }, 404);
  await request(professional.page, professional.uid, policyCommandPath, { ...currentPolicy, commandId: randomUUID() }, 403);
  await professional.page.goto(base + '/dashboard/workspaces', { waitUntil: 'networkidle' });
  await professional.page.getByText('Have an invitation?', { exact: true }).click();
  await professional.page.waitForURL(base + workspacesPage);
  await professional.page.getByRole('button', { name: 'Request age verification', exact: true }).click();
  const reviewReference = professional.page.getByText(/^admission_[A-Za-z0-9_-]{24}$/);
  await reviewReference.waitFor();
  const reference = await reviewReference.innerText();
  assert.match(reference, /^admission_[A-Za-z0-9_-]{24}$/);
  assert.ok((await serverMarkup(professional.page, workspacesPage)).includes(reference));
  assert.ok(!(await serverMarkup(parent.page, workspacesPage)).includes(reference));
  await request(professional.page, professional.uid, '/api/auth/admission/command', {
    reference, commandId: randomUUID(), operation: 'age.assure', expectedRevision: 0,
    payload: { classification: 'adult', evidenceRef: 'proof_professional_verified_adult', expiresAt: expiresAt.toISOString() },
  }, 404);
  await request(reviewer.page, reviewer.uid, '/api/auth/admission/command', {
    reference, commandId: randomUUID(), operation: 'age.assure', expectedRevision: 0,
    payload: { classification: 'adult', evidenceRef: 'proof_professional_verified_adult', expiresAt: expiresAt.toISOString() },
  });
  await professional.page.getByRole('button', { name: 'Check verification status', exact: true }).click();
  await professional.page.getByText(verifiedPolicyText, { exact: true }).waitFor();
  assert.ok((await serverMarkup(professional.page, workspacesPage)).includes(verifiedPolicyText));
  await request(professional.page, professional.uid, invitationBase + '/accept', { token }, 403);
  await request(professional.page, professional.uid, policyCommandPath,
    { ...currentPolicy, commandId: randomUUID(), policyDigest: 'a'.repeat(64) }, 409);
  await request(professional.page, parent.uid, policyCommandPath, { ...currentPolicy, commandId: randomUUID() }, 409);
  let firstCommand;
  await professional.page.route(url => url.pathname === policyCommandPath, async route => {
    firstCommand = route.request().postDataJSON();
    const committed = await route.fetch();
    await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ message: 'Interrupted acknowledgement.' }) });
    assert.equal(committed.status(), 200);
  }, { times: 1 });
  const acknowledge = professional.page.getByRole('button', { name: 'Acknowledge privacy policy', exact: true });
  await acknowledge.click();
  await professional.page.getByText('Privacy acknowledgement could not be confirmed. Try again to check.', { exact: true }).waitFor();
  const replayResponse = professional.page.waitForResponse(response => new URL(response.url()).pathname === policyCommandPath);
  await acknowledge.click();
  const policyReplay = await (await replayResponse).json();
  assert.equal(policyReplay.commandId, firstCommand.commandId);
  assert.equal(policyReplay.replay, true);
  assert.equal(policyReplay.revision, 1);
  await professional.page.getByText('Privacy acknowledgement saved to your account.', { exact: true }).waitFor();
  const capability = await request(professional.page, professional.uid, capabilityPath);
  assert.equal(capability.workspace_features.accept_invitation, true);
  const stored = (await control.collection('acknowledgements').doc(digest(professional.uid)).get()).data();
  assert.equal(stored.policyDigest, policyDigest);
  assert.equal(stored.expiresAt, expiresAt.toISOString());
  const returningProfessional = await signIn(professional.email);
  assert.ok((await serverMarkup(returningProfessional, workspacesPage)).includes('Accept invitation'));
  note('The issuer and recipient acknowledged the approved policy in Workspaces. The recipient resumed the saved verification reference and policy in SSR. A dropped acknowledgement replay yielded one revision, and a fresh sign-in opened the invitation form.');
  await professional.page.getByLabel('Invitation code', { exact: true }).fill(token);
  const accepted = professional.page.waitForResponse(response => new URL(response.url()).pathname === invitationBase + '/accept');
  await professional.page.getByRole('button', { name: 'Accept invitation', exact: true }).click();
  assert.equal((await accepted).status(), 201);
  await professional.page.getByText('Invitation accepted. Your workspace membership is confirmed.', { exact: true }).waitFor();
  const delivery = pending.entries[0].id;
  const replay = await request(professional.page, professional.uid, invitationBase + '/accept', { token }, 201);
  assert.equal(replay.invitationId, delivery);
  assert.equal(replay.replay, true);
  const grant = await db.workspaceMembership.findUniqueOrThrow({
    where: { uid_workspaceId: { uid: professional.uid, workspaceId: admin.workspaceId } },
  });
  assert.equal(grant.source, 'invitation');
  assert.equal(await db.auditEvent.count({ where: { resourceId: delivery, operation: 'invitation.accepted' } }), 1);
  assert.equal((await request(operatorB, organization.uid, list)).entries.length, 0);
  await admin.page.getByRole('button', { name: 'Close', exact: true }).click();
  await operatorB.context().close();
  note('People issued an invitation with server readback and restored the pending entry on an independent sign-in. Only the matching verified adult account joined through Workspaces. Replaying acceptance kept one membership and audit event.');
  return { approvalId: approval.approvalId, grantId: grant.id, returningProfessional };
}

async function verifyEarlierSeatRequests(admin, outsider, second) {
  const { page, uid, workspaceId } = admin;
  const { db, schema, runtimeRole } = realm.f;
  assert.match(schema, /^data02_[a-f0-9]{32}$/);
  assert.match(runtimeRole, /^data02r_[a-f0-9]{32}$/);
  await db.$executeRawUnsafe('REVOKE ALL ON "' + schema + '".billing_seat_drafts, "' + schema + '".billing_seat_requests, "' +
    schema + '".billing_earlier_seat_requests FROM "' + runtimeRole + '"');
  const grants = (await readFile(join(root, 'infrastructure/gcp/organization-seats/grants.sql'), 'utf8'))
    .replace(/^--.*$/gm, '').split(';').map(sql => sql.trim()).filter(Boolean);
  for (const grant of grants) {
    await db.$executeRawUnsafe(grant.replaceAll('product.', '"' + schema + '".').replaceAll('WORKSPACE_ROLE', '"' + runtimeRole + '"'));
  }
  const req = createRequire(join(root, 'backend/upstream/backend/package.json'));
  const { verifySeatRequestAccess } = req('./dist/src/organization/seat-request.service.js');
  const { migrationDigest } = req('./dist/src/migration/local-migration.contract.js');
  await realm.f.runtime.$transaction(verifySeatRequestAccess);

  const deviceKey = 'visionary_organization_billing_v1';
  const settings = '/dashboard/personalization';
  const subscription = '/dashboard/subscription?section=seats#plan-seat-history';
  const seatApi = '/organization/billing/seat-requests';
  const transferApi = '/api/account/migration/local';
  const earlierApi = transferApi + '/seat-requests';
  const defaults = { requestedBy: uid, organizationEmail: admin.email, at: '2026-11-30T10:11:12.000Z' };
  const pending = { ...defaults, id: randomUUID(), status: 'pending', seats: 24, purpose: 'Seats for the physics discussion group.' };
  const acknowledged = { ...defaults, id: randomUUID(), status: 'acknowledged', seats: 12, purpose: 'Seats from the last reading workshop.',
    updatedAt: '2026-12-01T11:12:13.000Z', updatedBy: uid };
  const cancelled = { ...defaults, id: randomUUID(), status: 'cancelled', seats: 5, purpose: 'Seats for the cancelled lab session.',
    updatedAt: '2026-12-02T11:12:13.000Z', updatedBy: uid };
  const blocked = { ...pending, id: randomUUID(), purpose: 'A'.repeat(1001) };
  const foreign = { ...pending, id: randomUUID(), requestedBy: outsider.uid, purpose: 'Another account’s request.' };
  const bytes = JSON.stringify([pending, acknowledged, cancelled, blocked, foreign]);
  await page.goto(base + settings, { waitUntil: 'networkidle' });
  assert.ok((await serverMarkup(page, settings)).includes('Move earlier seat requests'));
  await page.evaluate(({ uid, email, deviceKey, bytes }) => {
    const earlierWorkspace = { id: uid + ':organization', personId: uid, role: 'organization' };
    localStorage.setItem('visionary_workspace_v2', JSON.stringify({
      version: 2, people: [{ id: uid, email, roles: ['organization'] }], workspaces: [earlierWorkspace], data: {}, relationships: [],
    }));
    localStorage.setItem(deviceKey, bytes);
  }, { uid, email: admin.email, deviceKey, bytes });

  const button = name => page.getByRole('button', { name, exact: true });
  const message = label => page.getByText(label, { exact: true });
  const readDevice = () => page.evaluate(key => localStorage.getItem(key), deviceKey);
  const query = (path, fields) => path + '?' + new URLSearchParams({ workspaceId, ...fields });
  const inspect = async () => {
    await button('Review device records').click();
    const list = page.getByRole('list', { name: 'Earlier seat requests' });
    await list.getByText(pending.purpose).waitFor();
    assert.equal(await list.getByRole('listitem').count(), 3);
    await message('One earlier seat request stays on this device.').waitFor();
    assert.ok(!(await page.locator('#settings-device-transfer').textContent()).includes(foreign.purpose));
  };
  await inspect();
  const copyCount = async () => (await db.$queryRaw`SELECT count(*)::int AS total FROM billing_earlier_seat_requests WHERE workspace_id=${workspaceId}`)[0].total;
  assert.equal(await copyCount(), 0);
  await request(outsider.page, outsider.uid, query(earlierApi, { sources: pending.id }), undefined, 404);
  const downloadEvent = page.waitForEvent('download');
  await button('Download earlier seat request backup').click();
  assert.deepEqual(JSON.parse(await readFile(await (await downloadEvent).path(), 'utf8')).requests, [pending, acknowledged, cancelled, blocked]);

  let lost, sent, writeStatus;
  await page.route('**/api/account/migration/local/*/batches', async route => {
    sent = route.request().postDataJSON();
    const written = await route.fetch();
    writeStatus = written.status();
    lost = await written.json();
    await route.abort('failed');
  }, { times: 1 });
  const interrupted = () => message('The transfer was interrupted. Retry to continue. Your device copy is still here.').waitFor();
  await button('Move reviewed records').click();
  await interrupted();
  assert.equal(writeStatus, 200, lost?.message);
  assert.equal(await readDevice(), bytes);
  const legacyId = sent.records.seatRequests[0].id;
  const copiedId = lost.mapping[legacyId];
  assert.notEqual(copiedId, legacyId);
  const different = structuredClone(sent);
  different.records.seatRequests[0].purpose = 'Changed earlier request.';
  await request(page, uid, transferApi + '/' + lost.migrationId + '/batches', different, 409);
  await request(outsider.page, outsider.uid, query(earlierApi, { record: copiedId }), undefined, 404);

  await page.reload({ waitUntil: 'networkidle' });
  await inspect();
  const restore = url => url.pathname === earlierApi && url.searchParams.has('record');
  let deniedReads = 0;
  await page.route(restore, route => { deniedReads++; return route.abort('failed'); });
  await button('Move reviewed records').click();
  await interrupted();
  await page.unroute(restore);
  assert.ok(deniedReads > 0);
  assert.equal(await readDevice(), bytes);
  await button('Try again').click();
  await message('Moved 3 earlier seat requests to your organization.').waitFor();
  assert.deepEqual(JSON.parse(await readDevice()), [blocked, foreign]);
  assert.equal(await copyCount(), 3);
  assert.equal(await db.billingSeatRequest.count({ where: { workspaceId } }), 0);
  const detail = await request(page, uid, query(earlierApi, { record: copiedId }));
  assert.equal(detail.item.fingerprint, migrationDigest(sent.records.seatRequests[0]));
  assert.equal(detail.item.purpose, pending.purpose);
  assert.equal((await read(admin, seatApi)).pending, null);
  assert.equal((await read(admin, seatApi)).draft.revision, 0);

  const audit = await read(admin, '/organization/audit?period=7&source=billing');
  assert.equal(audit.entries.filter(row => row.operation === 'organization.seats.transferred').length, 3);
  const returned = await serverMarkup(second, settings);
  assert.ok(returned.includes('Moved 3 earlier seat requests to your organization.') && returned.includes('Open seat request history'));
  await second.goto(base + settings, { waitUntil: 'networkidle' });
  await second.getByRole('link', { name: 'Open seat request history', exact: true }).click();
  const renderedHistory = await serverMarkup(second, subscription);
  for (const row of [pending, acknowledged, cancelled]) assert.ok(renderedHistory.includes(row.purpose));
  assert.ok(!renderedHistory.includes(foreign.purpose) && !renderedHistory.includes('Pending review'));
  assert.ok(!(await serverMarkup(outsider.page, subscription)).includes(pending.purpose));
  const history = second.getByRole('region', { name: 'Request history' });
  await history.getByText('Acknowledged on the earlier device', { exact: true }).waitFor();
  await history.screenshot({ path: join(workDir, 'earlier-seat-request-history.png'), animations: 'disabled' });
  await history.getByRole('button', { name: 'Use in a new draft', exact: true }).click();
  const save = second.getByRole('button', { name: 'Save draft', exact: true });
  if (await save.isEnabled()) await save.click();
  await second.locator('#plan-seats').getByText('Saved to your account', { exact: true }).waitFor();
  const saved = await read(admin, seatApi);
  assert.equal(saved.draft.revision, 1);
  assert.deepEqual(saved.draft.value, { seats: '24', purpose: pending.purpose });
  assert.equal(saved.pending, null);
  assert.equal(await db.billingSeatRequest.count({ where: { workspaceId } }), 0);
  const savedDocument = await serverMarkup(page, subscription);
  assert.match(savedDocument, /<textarea[^>]+id="organization-seat-purpose"[^>]*>Seats for the physics discussion group\./);
  await second.getByRole('button', { name: 'Review request', exact: true }).click();
  const dialog = second.getByRole('dialog', { name: 'Submit for billing review?' });
  const billingBefore = await request(second, uid, '/api/billing/account');
  assert.equal(typeof billingBefore.plan, 'string');
  assert.ok(billingBefore.entitlement);
  const submission = second.waitForResponse(response => new URL(response.url()).pathname === workPath(admin, seatApi) &&
    response.request().method() === 'POST' && response.request().postDataJSON()?.action === 'submit');
  await dialog.getByRole('button', { name: 'Submit request', exact: true }).click();
  const submitted = await submission;
  const receipt = await submitted.json();
  assert.equal(submitted.status(), 201, receipt.message);
  const replay = await request(second, uid, workPath(admin, seatApi), submitted.request().postDataJSON());
  assert.equal(replay.replayed, true);
  assert.equal(replay.requestId, receipt.requestId);
  proof.organization.seatRequest = { id: receipt.requestId, commandId: receipt.commandId,
    requestId: submitted.headers()['x-request-id'] ?? null, replayed: replay.replayed };
  await second.getByRole('heading', { name: 'Pending review', exact: true }).waitFor();
  assert.equal((await read(admin, seatApi)).pending.id, receipt.requestId);
  assert.equal(await db.billingSeatRequest.count({ where: { workspaceId } }), 1);
  const billingAfter = await request(second, uid, '/api/billing/account');
  for (const field of ['plan', 'entitlement', 'subscription', 'pending', 'invoices']) {
    assert.deepEqual(billingAfter[field], billingBefore[field]);
  }
  const activity = await read(admin, '/organization/audit?period=7&source=billing');
  assert.equal(activity.entries.filter(row => row.operation === 'organization.seats.submitted' && row.reference === receipt.requestId).length, 1);
  assert.ok(!JSON.stringify(activity).includes(pending.purpose));
  await second.context().close();
  note('Organization transfer preserved the three earlier states, denied another account, and retained blocked copies. It recovered a lost acknowledgement and failed readback without duplicating requests or changing the pending queue. A fresh sign-in rendered the receipt and history on the server and reused the earlier pending request in a synced draft.');
  note('The returning organization owner submitted one seat request after restoring Audit. Replay yielded the same request and the redacted billing audit recorded it once. The account plan and entitlements stayed the same.');
}

async function verifyProfessionalTracks(professional, teacher) {
  const { page, uid } = professional;
  const root = '/dashboard/career?new=1';
  const tracksPath = '/career/tracks';
  const catalogue = query => read(professional, tracksPath + (query ? '?' + new URLSearchParams(query) : ''));
  assert.match(await serverMarkup(page, root), /No published skill tracks are available for your curriculum/);
  await read(teacher, tracksPath, 404);
  await realm.importCurriculumBundle(realm.f.db, professionalTracksFixture({ status: 'candidate' }));
  await realm.importCurriculumBundle(realm.f.db, professionalTracksFixture({ medium: 'bn' }));
  assert.equal((await catalogue()).edition, null);
  await realm.importCurriculumBundle(realm.f.db, professionalTracksFixture({ revision: 2 }));

  const first = await catalogue();
  assert.deepEqual(first.items.map(item => item.name), ['Software Engineering', 'User Research']);
  const [engineering, research] = first.items;
  const { edition } = first;
  const subcategories = await catalogue({ edition, categoryId: engineering.id });
  assert.deepEqual(subcategories.items.map(item => item.name), ['Software Quality', 'Software Delivery']);
  const quality = subcategories.items[0];
  const options = await catalogue({ edition, categoryId: engineering.id, subcategoryId: quality.id });
  await read(professional, tracksPath + '?' + new URLSearchParams({ edition, categoryId: research.id, subcategoryId: quality.id }), 404);
  const [track] = options.items;
  assert.equal(track.title, 'Service Reliability');
  assert.match(await serverMarkup(page, root), /Software Engineering/);
  await page.goto(base + root, { waitUntil: 'networkidle' });
  await page.getByRole('combobox', { name: 'Track category', exact: true }).selectOption(engineering.id);
  await page.getByRole('combobox', { name: 'Track subcategory', exact: true }).selectOption(quality.id);
  await page.getByRole('combobox', { name: 'Skill track', exact: true }).selectOption(track.id);
  await page.getByLabel('Career or skill goal', { exact: true }).fill('Measure my service availability');
  const response = page.waitForResponse(reply => reply.url() === base + workPath(professional, '/career/goals') && reply.request().method() === 'POST');
  await page.getByRole('button', { name: 'Create goal', exact: true }).click();
  const mutation = await response;
  assert.equal(mutation.status(), 200);
  const saved = mutation.request().postDataJSON();
  assert.deepEqual(saved.data.track, track);
  const goalURL = '/dashboard/career?' + new URLSearchParams({ goal: saved.id, step: 'direction' });
  await page.waitForURL(base + goalURL);
  const api = workPath(professional, '/career/goals');
  const forged = { ...saved, commandId: randomUUID(), id: randomUUID(), data: { ...saved.data, track: { ...track, title: 'Altered title' } } };
  await request(page, uid, api, forged, 404);
  assert.equal((await request(page, uid, api, saved)).revision, 1);

  const returning = await signIn(professional.email);
  const goal = await serverMarkup(returning, goalURL);
  // The saved record is server-rendered. Its navigation becomes actionable
  // after the account and editor have finished restoring on this device.
  assert.ok(goal.includes(track.title) && goal.includes(track.subcategory) && goal.includes(track.category));
  await returning.goto(base + goalURL, { waitUntil: 'networkidle' });
  const learn = '/dashboard/learn?' + new URLSearchParams({ node: track.id });
  const openTrack = returning.getByRole('link', { name: 'Open track in Learn', exact: true });
  assert.equal(await openTrack.getAttribute('href'), learn);
  await openTrack.click();
  await returning.waitForURL(base + learn);
  assert.match(await serverMarkup(returning, learn), /Measuring Service Availability/);
  note('An adult professional selected a published category, subcategory and track. A fresh sign-in rendered the saved track in the initial goal HTML and opened its exact syllabus chapter in Learn. Teacher access, unmatched paths and altered track titles were denied.');

  await realm.importCurriculumBundle(realm.f.db, professionalTracksFixture({ revision: 3 }));
  await read(professional, tracksPath + '?' + new URLSearchParams({ edition, categoryId: engineering.id }), 409);
  const stale = { ...saved, commandId: randomUUID(), id: randomUUID() };
  assert.equal((await request(page, uid, api, stale, 409)).code, 'career_track_changed');
  assert.equal((await request(page, uid, api, saved)).revision, 1);
  const { track: _, ...olderClient } = saved.data;
  await command(professional, '/career/goals', { id: saved.id, expectedRevision: 1, data: { ...olderClient, outcome: 'Review the earlier track.' } });
  const selected = await read(professional, '/career/goals?goal=' + saved.id);
  assert.deepEqual(selected.selected.data.track, track);
  const retired = await serverMarkup(returning, goalURL);
  assert.ok(retired.includes('This track is unavailable in your current curriculum.') && !retired.includes('Open track in Learn'));
  await returning.context().close();
  note('A catalogue replacement rejected new attachments to the earlier edition, preserved the prior command receipt, and kept the pinned reference on an older client’s subsequent goal update.');
}

async function verifyCompanyCareer(company, personalWorkspaceId) {
  const { page, uid } = company;
  const { edition, items: [category] } = await read(company, '/career/tracks');
  const byCategory = new URLSearchParams({ edition, categoryId: category.id });
  const { items: [subcategory] } = await read(company, '/career/tracks?' + byCategory);
  byCategory.set('subcategoryId', subcategory.id);
  const { items: [track] } = await read(company, '/career/tracks?' + byCategory);
  const id = randomUUID();
  await command(company, '/career/goals', { id, expectedRevision: 0, data: {
    title: 'Plan a reliability review for the company workspace', category: track.category, skill: track.title,
    outcome: '', step: 'direction', evidence: { source: null, note: '' }, portfolio: null, recipient: '', track,
  } });
  const goal = '/dashboard/career?' + new URLSearchParams({ goal: id });
  const learn = '/dashboard/learn?' + new URLSearchParams({ node: track.id });
  const savedTrack = await serverMarkup(page, goal);
  assert.ok(savedTrack.includes(track.title) && savedTrack.includes(track.category) && savedTrack.includes(track.subcategory));
  await page.goto(base + goal, { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Open track in personal Learn', exact: true }).click();
  await page.waitForURL(base + learn);
  const preferences = await request(page, uid, '/api/account/preferences');
  assert.equal(preferences.lastWorkspaceId, personalWorkspaceId);
  assert.match(await serverMarkup(page, learn), /Measuring Service Availability/);
  await read({ ...company, workspaceId: personalWorkspaceId }, '/career/goals?goal=' + id, 404);
  assert.deepEqual((await read(company, '/career/goals?goal=' + id)).selected.data.track, track);
  note('A company goal opened the same published edition in personal Learn after a confirmed workspace switch. The goal stayed in the company workspace.');
}

async function verifyAuditRecovery(admin, competing, applyFilter) {
  const { page } = admin;
  const path = workPath(admin, '/organization/audit/position');
  const button = name => page.getByRole('button', { name, exact: true });
  const responseToPosition = () => page.waitForResponse(response => new URL(response.url()).pathname === path);
  let original;
  await page.route(url => url.pathname === path, async route => {
    original = route.request().postDataJSON();
    const committed = await route.fetch();
    assert.equal(committed.status(), 200);
    await route.abort('failed');
  }, { times: 1 });
  await applyFilter('curriculum');
  await page.getByRole('alert').filter({ hasText: 'Your audit view could not be saved.' }).waitFor();
  assert.ok(original);
  assert.equal((await read(competing, '/organization/audit')).revision, original.expectedRevision + 1);
  const replay = responseToPosition();
  await button('Retry change').click();
  const replayed = await replay;
  assert.deepEqual(replayed.request().postDataJSON(), original);
  assert.equal((await replayed.json()).replayed, true);
  await page.getByText('Saved to your account', { exact: true }).waitFor();

  await page.route(url => url.pathname === path, async route => {
    const committed = await route.fetch();
    const receipt = await committed.json();
    assert.equal(committed.status(), 200, receipt.message);
    await command(competing, '/organization/audit/position', { expectedRevision: receipt.revision,
      position: { period: 30, source: 'workspace', cursor: null, eventId: null } });
    await route.fulfill({ response: committed });
  }, { times: 1 });
  await button('Older events').click();
  await page.getByRole('alert').filter({ hasText: 'The saved view changed.' }).waitFor();
  assert.equal(await page.getByText('Saved to your account', { exact: true }).count(), 0);
  await button('Load saved view').click();
  await page.getByText('Audit refreshed', { exact: true }).waitFor();
  assert.equal(await page.getByRole('combobox', { name: 'Action source', exact: true }).inputValue(), 'workspace');
  note('Audit retried the original command after a lost acknowledgement. When another sign-in saved a newer view before readback, the first session reported a conflict and loaded the newer view only after confirmation.');
}

async function verifyOrganizationAuditAndSnapshot(admin, member, { cohortId, cohortName, assignmentId }) {
  const { page, uid, workspaceId } = admin;
  const analyticsPath = '/organization/analytics';
  const analyticsPage = '/dashboard/analytics';
  const auditPath = '/organization/audit';
  const auditPage = '/dashboard/audit';
  const button = name => page.getByRole('button', { name, exact: true });
  const select = (name, value) => page.getByRole('combobox', { name, exact: true }).selectOption(value);
  await page.goto(base + analyticsPage, { waitUntil: 'domcontentloaded' });
  await select('Cohort', cohortId);
  await select('Period', '30');
  await select('Activity source', 'curriculum');
  const atStart = await read(admin, analyticsPath);
  const captureButton = button('Capture snapshot');
  await page.context().setOffline(true);
  await page.getByText('You are offline. Reconnect to change this analytics view.', { exact: true }).waitFor();
  assert.equal(await captureButton.isEnabled(), false);
  const checking = Promise.withResolvers();
  const release = Promise.withResolvers();
  const matches = url => url.pathname === workPath(admin, analyticsPath);
  await page.route(matches, async route => {
    checking.resolve();
    await release.promise;
    await route.continue();
  }, { times: 1 });
  const [reread] = await Promise.all([
    page.waitForResponse(response => matches(new URL(response.url())) && response.status() === 200),
    (async () => {
      try {
        await page.context().setOffline(false);
        await Promise.race([checking.promise, new Promise((_, reject) => setTimeout(() => reject(Error('No analytics read on reconnect.')), 8000))]);
        await page.getByText('Checking your saved analytics view…', { exact: true }).waitFor({ timeout: 8000 });
        assert.equal(await captureButton.isEnabled(), false);
        assert.equal(await page.getByRole('combobox', { name: 'Cohort', exact: true }).inputValue(), cohortId);
        assert.equal(await page.getByRole('combobox', { name: 'Activity source', exact: true }).inputValue(), 'curriculum');
        assert.equal((await read(admin, analyticsPath)).revision, atStart.revision);
        await page.screenshot({ path: join(workDir, 'organization-analytics-reconnect.png'), animations: 'disabled', timeout: 8000 });
      } finally {
        release.resolve();
      }
    })(),
  ]);
  const reconnectRequestId = reread.headers()['x-request-id'];
  assert.match(reconnectRequestId, /^[a-f0-9-]{36}$/);
  const capture = page.waitForResponse(response => new URL(response.url()).pathname === workPath(admin, analyticsPath + '/position') &&
    response.request().method() === 'POST');
  await button('Capture snapshot').click();
  const captured = await capture;
  const receipt = await captured.json();
  assert.equal(captured.status(), 200, `Analytics capture failed: ${receipt.message ?? receipt.code}`);
  const snapshot = await read(admin, analyticsPath);
  assert.equal(snapshot.report?.id, receipt.snapshotId);
  try {
    await page.getByText('Snapshot captured and saved', { exact: true }).waitFor();
  } catch (error) {
    throw new Error('The captured snapshot was not confirmed in the browser. ' + await page.locator('#main').innerText(), { cause: error });
  }
  proof.organization = {
    analytics: { snapshotId: receipt.snapshotId, revision: receipt.revision, sourceRevision: snapshot.report.sourceRevision,
      requestId: captured.headers()['x-request-id'] ?? null, reconnectRequestId, before: atStart.revision,
      screenshot: 'organization-analytics-reconnect.png' },
  };
  assert.equal(receipt.revision, atStart.revision + 1);
  assert.deepEqual(snapshot.filters, { period: 30, cohortId, source: 'curriculum' });
  note('Organization Analytics preserved the selected cohort and source through a disconnection and held capture until a new administrator read. The same filters produced one confirmed snapshot.');
  assert.deepEqual(snapshot.report.metrics, {
    activeCohorts: 1, activeAssignments: 1, cohortMembers: null, cohortChanges: 0, assigned: 1, withdrawn: 0,
  });
  assert.equal(snapshot.report.cohortName, cohortName);
  await Promise.all([read(member, analyticsPath, 404), read(member, auditPath, 404),
    read(member, '/organization/billing/seat-requests', 404)]);

  // Historical fixture entries fill an older page without changing the assignment under test.
  await realm.f.db.auditEvent.createMany({ data: Array.from({ length: 24 }, (_, index) => ({
    uid, workspaceId, operation: 'organization.curriculum.assigned', actorType: 'user',
    resourceType: 'organizationCurriculum', resourceId: randomUUID(), outcome: 'SUCCESS',
    createdAt: new Date(Date.now() - 3_600_000 - index * 1_000),
  })) });
  await page.goto(base + auditPage, { waitUntil: 'networkidle' });
  async function applyFilter(source) {
    await select('Period', '7');
    await select('Action source', source);
    await button('Apply filters').click();
  }
  const competing = { ...admin, page: await signIn(admin.email) };
  await verifyAuditRecovery(admin, competing, applyFilter);
  await competing.page.context().close();
  await applyFilter('curriculum');
  await button('Older events').click();
  await button('Newer events').waitFor();
  await button('View details').first().click();
  await button('Close details').waitFor();
  const saved = await read(admin, auditPath);
  assert.equal(saved.position.period, 7);
  assert.equal(saved.position.source, 'curriculum');
  assert.ok(saved.position.cursor && saved.position.eventId);
  assert.equal(saved.entries.length, 5);

  await command(admin, '/organization/curriculum', { action: 'withdraw', expectedRevision: 1, assignmentId, confirmed: true });
  const newest = await read(admin, auditPath + '?period=7&source=curriculum');
  assert.ok(newest.entries.some(row => row.operation === 'organization.curriculum.withdrawn' && row.reference === assignmentId));
  assert.ok(newest.entries.some(row => row.operation === 'organization.curriculum.assigned' && row.reference === assignmentId));
  const returning = await signIn(admin.email);
  await returning.setViewportSize({ width: 390, height: 844 });
  const doc = await serverMarkup(returning, auditPage);
  assert.ok(doc.includes('Newer events') && doc.includes('Close details') && doc.includes('Event details'));
  const reopened = await read({ ...admin, page: returning }, auditPath);
  assert.deepEqual(reopened.position, saved.position);
  assert.equal(reopened.asOf, saved.asOf);
  assert.deepEqual(reopened.entries, saved.entries);
  proof.organization.audit = { period: saved.position.period, source: saved.position.source, asOf: saved.asOf,
    revision: saved.revision, eventCount: saved.entries.length, viewport: { width: 390, height: 844 } };
  const sameSnapshot = await read({ ...admin, page: returning }, analyticsPath);
  assert.deepEqual(sameSnapshot.report, snapshot.report);
  assert.match(await serverMarkup(returning, analyticsPage), /Saved snapshot/);
  await returning.goto(base + auditPage, { waitUntil: 'domcontentloaded' });
  await returning.getByRole('button', { name: 'Close details', exact: true }).waitFor();
  await returning.screenshot({ path: join(workDir, 'organization-resumed-audit.png'), fullPage: true, animations: 'disabled' });
  note('The organization owner opened People, created a cohort, assigned the reviewed topic and captured its period-pinned Analytics. A new sign-in reopened the exact filtered Audit page and event after the withdrawal was appended. The saved Analytics snapshot stayed identical and an ordinary member could not read either admin view.');
  return returning;
}

async function verifyOrganizationDelivery({ teacher, learner, parent, reviewer }) {
  const organization = await account('organization', 'Curriculum administrator');
  const professional = await account('professional', 'Professional learner');
  const analyst = await account('professional', 'Independent analyst');
  await verifyCareerMentoring(professional, analyst);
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
  await verifyProfessionalTracks(professional, teacher);
  const workspaceId = randomUUID();
  const store = realm.f.db;
  await store.workspace.create({ data: { id: workspaceId, uid: organization.uid, isPersonal: false,
    slug: 'curriculum-test-' + workspaceId, name: 'Curriculum test school' } });
  const membershipIds = new Map();
  for (const actor of [organization, teacher, learner, parent]) {
    const { id } = await store.workspaceMembership.create({ data: { uid: actor.uid, workspaceId,
      role: actor === organization ? 'OWNER' : 'MEMBER', source: 'direct' } });
    membershipIds.set(actor.uid, id);
  }
  const admin = { ...organization, workspaceId };
  const { approvalId, grantId, returningProfessional } = await verifyInvitations({ admin, organization, professional, parent, reviewer });
  const orgPreferences = await request(admin.page, admin.uid, '/api/account/preferences');
  if (orgPreferences.lastWorkspaceId !== workspaceId) {
    await request(admin.page, admin.uid, '/api/account/preferences', { version: 1, commandId: randomUUID(),
      expectedRevision: orgPreferences.revision, payload: { lastWorkspaceId: workspaceId } }, 200, 'PATCH');
  }
  membershipIds.set(professional.uid, grantId);
  const audiences = [teacher, learner, professional].map(actor => ({ ...actor, workspaceId }));
  const cohorts = '/organization/cohorts', curriculum = '/organization/curriculum', memberRoute = '/cohorts';
  const cohortName = 'Mathematics cohort';
  const peopleDocument = await serverMarkup(admin.page, '/dashboard/people');
  assert.ok(peopleDocument.includes('Workspace members') && peopleDocument.includes('Professional learner'));
  await admin.page.goto(base + '/dashboard/cohorts', { waitUntil: 'domcontentloaded' });
  await admin.page.getByRole('button', { name: 'Create cohort', exact: true }).click();
  await admin.page.getByRole('textbox', { name: 'Cohort name', exact: true }).fill(cohortName);
  await admin.page.getByRole('textbox', { name: 'Purpose', exact: true }).fill('Explore the reviewed mathematics outline.');
  await admin.page.getByRole('button', { name: 'Review cohort', exact: true }).click();
  const createCohort = admin.page.waitForResponse(response => new URL(response.url()).pathname === workPath(admin, cohorts) &&
    response.request().method() === 'POST' && response.request().postDataJSON()?.action === 'save');
  await admin.page.getByRole('button', { name: 'Save cohort', exact: true }).click();
  const cohortResponse = await createCohort;
  const { cohortId, message } = await cohortResponse.json();
  assert.equal(cohortResponse.status(), 200, message);
  await admin.page.getByText('Cohort updated.', { exact: true }).waitFor();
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
  const library = '/dashboard/library';
  assert.match(await serverMarkup(admin.page, library), /Published curriculum/);
  await admin.page.goto(base + library, { waitUntil: 'domcontentloaded' });
  const releaseLabel = [schoolRelease.board, schoolRelease.grade, schoolRelease.exam, schoolRelease.state].filter(Boolean).join(' · ');
  await admin.page.getByRole('button', { name: releaseLabel, exact: true }).click();
  await admin.page.getByRole('button', { name: topic.title, exact: true }).click();
  await admin.page.getByRole('link', { name: 'Open topic in Curriculum', exact: true }).waitFor();
  const secondAdmin = await signIn(admin.email);
  const libraryHtml = await serverMarkup(secondAdmin, library);
  assert.ok(libraryHtml.includes(topic.title) && libraryHtml.includes(material.source.officialUrl));
  await secondAdmin.goto(base + library, { waitUntil: 'networkidle' });
  await secondAdmin.getByRole('link', { name: 'Open topic in Curriculum', exact: true }).click();
  await secondAdmin.waitForURL(url => url.pathname === '/dashboard/curriculum' && url.searchParams.get('topic') === topic.id);
  await secondAdmin.getByRole('combobox', { name: 'Cohort', exact: true }).selectOption(cohortId);
  await secondAdmin.getByRole('button', { name: 'Select this topic', exact: true }).click();
  await secondAdmin.getByRole('button', { name: 'Review assignment', exact: true }).click();
  const assignmentResponse = secondAdmin.waitForResponse(response =>
    response.url() === base + workPath(admin, curriculum) && response.request().method() === 'POST' &&
    response.request().postDataJSON()?.action === 'assign');
  await secondAdmin.getByRole('button', { name: 'Confirm assignment', exact: true }).click();
  const confirmation = await assignmentResponse;
  assert.equal(confirmation.status(), 200);
  const { assignmentId } = await confirmation.json();
  await secondAdmin.context().close();
  note('Organization Content restored the exact published source in a fresh sign-in. Curriculum opened that source, saved the assignment draft and assigned it to the selected cohort.');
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
  const html = await serverMarkup(returningProfessional, sourcePage);
  assert.ok(html.includes('Curriculum test school') && html.includes(material.source.officialUrl));
  assert.ok(!(await serverMarkup(returningProfessional, library)).includes(material.source.officialUrl));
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

  await store.workspaceMembership.create({ data: { workspaceId, uid: analyst.uid, role: 'MEMBER', source: 'direct' } });
  const analystPreferences = await request(analyst.page, analyst.uid, '/api/account/preferences');
  await request(analyst.page, analyst.uid, '/api/account/preferences', { version: 1, commandId: randomUUID(),
    expectedRevision: analystPreferences.revision, payload: { lastWorkspaceId: workspaceId } }, 200, 'PATCH');
  await verifyCompanyCareer({ ...analyst, workspaceId }, analyst.workspaceId);
  await addOrRemove(audiences[1], false);
  await read(audiences[1], memberRoute + assignmentQuery, 404);
  assert.ok(!(await serverMarkup(learner.page, sourcePage)).includes(material.source.officialUrl));
  assert.equal((await read(audiences[2], memberRoute + assignmentQuery)).selected.id, assignmentId);
  await verifyMembershipRevocation({ admin, professional, returningProfessional, cohortId, assignmentId, sourcePage, material });
  const reissued = await request(admin.page, admin.uid, invitationBase + '/issue',
    { workspaceId, email: professional.email, role: 'MEMBER' }, 201);
  const restored = await request(returningProfessional, professional.uid, invitationBase + '/accept', { token: reissued.token }, 201);
  assert.equal(restored.workspaceId, workspaceId);
  const preferencesBeforeLeave = await request(returningProfessional, professional.uid, '/api/account/preferences');
  await request(returningProfessional, professional.uid, '/api/account/preferences', {
    version: 1, commandId: randomUUID(), expectedRevision: preferencesBeforeLeave.revision, payload: { lastWorkspaceId: workspaceId },
  }, 200, 'PATCH');
  const membershipPage = '/dashboard/workspaces';
  const workspaceResponses = [];
  const observeWorkspace = response => {
    const path = new URL(response.url()).pathname;
    if (['/api/overview/workspaces', '/api/account/preferences', '/api/account/workspaces/leave'].includes(path)) {
      workspaceResponses.push({ path, status: response.status() });
    }
  };
  returningProfessional.on('response', observeWorkspace);
  try {
    const document = await returningProfessional.goto(base + membershipPage, { waitUntil: 'domcontentloaded' });
    assert.equal(document.status(), 200);
    assert.match(await document.text(), /Leave Curriculum test school/);
    await returningProfessional.getByRole('button', { name: /Curriculum test school.*Current/ }).waitFor();
    await returningProfessional.getByRole('button', { name: 'Leave Curriculum test school', exact: true }).click();
    const leave = returningProfessional.getByRole('dialog', { name: 'Leave Curriculum test school?' });
    const [leaveResponse] = await Promise.all([
      returningProfessional.waitForResponse(response => new URL(response.url()).pathname === '/api/account/workspaces/leave' &&
        response.request().method() === 'POST'),
      leave.getByRole('button', { name: 'Leave workspace', exact: true }).click(),
    ]);
    assert.equal(leaveResponse.status(), 200);
    await returningProfessional.getByText('You left Curriculum test school.', { exact: true }).waitFor({ timeout: 10000 });
    await returningProfessional.getByRole('button', { name: 'Leave Curriculum test school', exact: true }).waitFor({ state: 'hidden' });
    await returningProfessional.getByRole('button', { name: /Personal workspace.*Current/ }).waitFor();
    const requestId = leaveResponse.headers()['x-request-id'];
    assert.match(requestId, /^[a-f0-9-]{36}$/);
    proof.workspaceLeave = { requestId, screenshot: 'active-workspace-leave-confirmed.png' };
    await returningProfessional.screenshot({ path: join(workDir, proof.workspaceLeave.screenshot), animations: 'disabled' });
  } catch (error) {
    const visible = await returningProfessional.locator('body').innerText({ timeout: 3000 }).catch(() => 'Workspace page did not render.');
    throw new Error('Could not confirm leaving the active workspace. Responses ' + JSON.stringify(workspaceResponses) + '. ' + visible.slice(-1600), { cause: error });
  } finally {
    returningProfessional.off('response', observeWorkspace);
  }
  assert.equal(await store.workspaceMembership.findUnique({ where: { uid_workspaceId: { uid: professional.uid, workspaceId } } }), null);
  await serverMarkup(returningProfessional, '/dashboard/learn', /Software Engineering/);
  note('The Professional left their active organization. Workspaces confirmed departure after selecting the personal workspace, which kept its own Learn catalogue.');
  const auditSession = await verifyOrganizationAuditAndSnapshot(admin, audiences[0], { cohortId, cohortName, assignmentId });
  await verifyEarlierSeatRequests(admin, professional, auditSession);
  await read(audiences[0], memberRoute + assignmentQuery, 404);
  assert.deepEqual((await read(audiences[0], memberRoute + cohortQuery)).items, []);
  await store.institutionApproval.update({ where: { id: approvalId }, data: { revokedAt: new Date(), revokedByUid: reviewer.uid } });
  await read(audiences[0], memberRoute, 404);
  assert.ok(!(await serverMarkup(teacher.page, sourcePage)).includes(material.source.officialUrl));
  note('Roster removal, assignment withdrawal and approval revocation each closed access on the next authorized read. Member accounts could not open organization administration.');
}

async function verifyPrivacyDocuments(learner, other) {
  const purpose = 'Sharing a saved work example';
  const route = '/dashboard/privacy';
  const grant = await realm.f.db.consentGrant.create({ data: {
    uid: learner.uid, purpose, version: 'rehearsal-1', consentVersion: 'rehearsal-1',
  } });
  const first = await serverMarkup(learner.page, route, /Sharing a saved work example/);
  assert.match(first, /Policy reference/);
  assert.match(first, /Account and device security/);
  assert.doesNotMatch(first, /Checking your consents|Checking the approved policy/);
  assert.match(first, /<button[^>]+disabled[^>]*>Withdraw consent<\/button>/);
  assert.doesNotMatch(await serverMarkup(other.page, route), /Sharing a saved work example/);
  await request(other.page, other.uid, '/api/account/privacy/consents/revoke', { grantId: grant.id }, 403);
  const { page } = learner;
  await page.goto(base + route, { waitUntil: 'domcontentloaded' });
  const consents = page.getByRole('region', { name: 'Sharing consents' });
  const row = consents.getByRole('listitem').filter({ hasText: purpose });
  await row.getByRole('button', { name: 'Withdraw consent', exact: true }).click();
  const [response] = await Promise.all([
    page.waitForResponse(reply => new URL(reply.url()).pathname === '/api/account/privacy/consents/revoke' &&
      reply.request().method() === 'POST'),
    row.getByRole('button', { name: 'Confirm withdrawal', exact: true }).click(),
  ]).catch(async error => {
    throw new Error('Withdrawal did not reach the product API. ' + await consents.innerText({ timeout: 3000 }), { cause: error });
  });
  assert.equal(response.status(), 201);
  const receipt = await response.json();
  assert.equal(receipt.id, grant.id);
  assert.ok(Number.isFinite(Date.parse(receipt.revokedAt)));
  await consents.getByText('Consent revoked.', { exact: true }).waitFor();
  const fresh = await signIn(learner.email);
  const reopened = await serverMarkup(fresh, route, /Sharing a saved work example.*Revoked/);
  assert.match(reopened, /Policy reference/);
  assert.ok((await realm.f.db.consentGrant.findUnique({ where: { id: grant.id } })).revokedAt);
  await fresh.goto(base + route, { waitUntil: 'domcontentloaded' });
  await fresh.getByText(purpose + ' · Revoked', { exact: true }).waitFor();
  await fresh.screenshot({ path: join(workDir, 'privacy-consent-restored.png'), animations: 'disabled' });
  await fresh.context().close();
  proof.privacy = { requestId: response.headers()['x-request-id'] ?? null, state: 'revoked', screenshot: 'privacy-consent-restored.png' };
  note('Privacy rendered the approved policy and the owner’s consent in the first document. Only the owner could withdraw the grant, and a fresh sign-in rendered its confirmed revocation.');
}

try {
  Object.assign(process.env, { DATA_CLASSROOM_ENABLED: 'true', DATA_GUARDIAN_ENABLED: 'true', DATA_GUARDIAN_REVIEWER_UIDS: reviewerUid,
    DATA_CAREER_ENABLED: 'true', DATA_GUIDE_ENABLED: 'true',
    DATA_ORGANIZATION_ENABLED: 'true', DATA_ORGANIZATION_COHORTS_ENABLED: 'true', DATA_ORGANIZATION_CURRICULUM_ENABLED: 'true',
    DATA_ORGANIZATION_ANALYTICS_ENABLED: 'true',
    DATA_ORGANIZATION_NOTIFICATIONS_ENABLED: 'true', DATA_ORGANIZATION_SEAT_REQUESTS_ENABLED: 'true', DATA_LOCAL_MIGRATION_ENABLED: 'true',
    DATA_WORKSPACE_SELF_LEAVE_ENABLED: 'true', DATA_ADMISSION_ENABLED: 'true',
    DATA_ADMISSION_REVIEWER_UIDS: reviewerUid + ',' + verifierUid, DATA_INSTITUTION_INVITATIONS_ENABLED: 'true',
    DATA_INSTITUTION_REVIEWER_UIDS: reviewerUid, DATA_PRIVACY_CONTROL_NAMESPACE: privacyNamespace, DATA_PRIVACY_APPROVER_UIDS: verifierUid });
  realm = await startCurriculumRealm({ root, workDir, databaseUrl, note, config: { base, apiPort,
    authHost: '127.0.0.1:' + authPort, firestoreHost: '127.0.0.1:' + firestorePort, hubPort,
    isolatedFrontendBuild: true, syntheticProjects: true, syntheticProjectSources: true, syntheticConsents: true,
    productionDocumentsCommit: commit, releaseGrantReceipt } });
  if (!releaseGrantReceipt) await grantRehearsalAccess(realm.f);
  browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--no-proxy-server'] });
  const teacher = await account('teacher', 'Mathematics teacher');
  const learner = await account('student', 'Mathematics learner');
  const parent = await account('parent', 'Verified guardian');
  const reviewer = await account('teacher', 'Authorized reviewer', reviewerUid);
  await verifyPrivacyDocuments(learner, parent);
  await verifyPrivatePreparation(reviewer);
  await verifyTeacherGrowth(reviewer, learner);
  const className = 'Fractions workshop';
  const { id: classId } = await command(teacher, '/classes', { name: className, subject: 'Mathematics' });
  const classPath = '/classes/' + classId;
  await joinClass(teacher, learner, classId);
  const title = 'Explain equivalent fractions';
  const answer = 'Four quarters cover the same area as two halves.';
  const feedback = 'Your drawing explains why the whole stays the same.';
  const assignment = await command(teacher, classPath + '/assignments', { title, instructions: 'Compare the two diagrams.', maxPoints: 10 });
  const assignmentPath = '/assignments/' + assignment.id;
  await command(teacher, assignmentPath + '/publish', { expectedRevision: assignment.revision });
  const { id: submissionId } = await command(learner, assignmentPath + '/submissions', {});
  const submissionPath = '/submissions/' + submissionId;
  const outline = 'I compared the four quarters with the two halves.';
  await command(learner, submissionPath + '/draft', { expectedRevision: 1, step: 'respond', answer: outline });
  const workRoute = '/dashboard/class/' + classId + '?' + new URLSearchParams({
    assignment: assignment.id, submission: submissionId, step: 'respond',
  });
  await learner.page.setViewportSize({ width: 390, height: 844 });
  await learner.page.goto(base + workRoute, { waitUntil: 'domcontentloaded' });
  const learnerDraft = await verifyClassroomReconnect(learner, submissionPath, { fieldName: 'Your response', initial: outline,
    value: answer, draftKey: 'draft', property: 'answer', artifact: 'learner-offline-response.png' });
  const draft = await command(learner, submissionPath + '/draft', { expectedRevision: learnerDraft.revision, step: 'review', answer });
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
  assert.ok(html.includes(className) && html.includes('1 submission awaiting review') && !html.includes(answer));
  await secondTeacher.goto(base + insightsPage, { waitUntil: 'domcontentloaded' });
  await secondTeacher.getByRole('link', { name: 'Review 1 submission', exact: true }).click();
  await secondTeacher.getByRole('heading', { name: 'Submissions', exact: true }).waitFor();
  const queuedWork = secondTeacher.getByRole('link', { name: /Explain equivalent fractions.*Mathematics learner/ });
  await queuedWork.waitFor();
  assert.equal(new URL(await queuedWork.getAttribute('href'), base).searchParams.get('submission'), submissionId);
  assert.equal((await read(teacher, classPath + '/review-queue')).items[0].submissionId, submissionId);
  note('Teacher Insights SSR and review links tracked the learner’s current submission. Another teacher and the learner could not read the private report.');

  const reviewNote = 'Check whether the areas match.';
  await command(teacher, submissionPath + '/reviews', { expectedRevision: 0, submissionRevision: 1, feedback: reviewNote, points: 8 });
  await queuedWork.click();
  const review = await verifyClassroomReconnect({ ...teacher, page: secondTeacher }, submissionPath, { fieldName: 'Feedback', initial: reviewNote,
    value: feedback, draftKey: 'reviewDraft', property: 'feedback', artifact: 'teacher-offline-review.png' });
  note('Learner responses and teacher feedback survived an offline interval and a failed refresh, then saved after an authorized reread.');
  assert.equal((await read(teacher, insights)).totals.pendingReviews, 1);
  assert.ok(!JSON.stringify(await read(learner, submissionPath)).includes(feedback));
  const alternateFeedback = 'A private follow-up that has not been saved.';
  const feedbackField = secondTeacher.getByRole('textbox', { name: 'Feedback', exact: true });
  await goOfflineWithDraft(secondTeacher, feedbackField, alternateFeedback);
  await command(teacher, submissionPath + '/finalize', { expectedRevision: review.revision, submissionRevision: 1 });
  await secondTeacher.context().setOffline(false);
  await secondTeacher.getByRole('alert').filter({ hasText: 'This classwork changed.' }).waitFor();
  assert.equal(await feedbackField.and(secondTeacher.locator('textarea[readonly]')).inputValue(), alternateFeedback);
  await secondTeacher.screenshot({ path: join(workDir, 'teacher-review-replaced.png'), animations: 'disabled' });
  await secondTeacher.getByRole('button', { name: 'Open current work', exact: true }).click();
  await feedbackField.waitFor({ state: 'hidden' });
  await secondTeacher.getByText(feedback, { exact: true }).waitFor();
  assert.equal((await read(teacher, insights)).totals.pendingReviews, 0);
  const graded = await read(learner, submissionPath);
  assert.equal(graded.submission.state, 'graded');
  assert.equal(graded.history[0].review.feedback, feedback);
  assert.equal(graded.history[0].review.points, 8);
  note('Releasing a grade from another sign-in kept the earlier unsaved review visible for copying. The learner received the released feedback and score.');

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
  const shorter = await link(learner, { action: 'capture', linkId, expectedRevision: consent.revision, from: day(-3), to: day(0) });
  const alternate = await read(parent, reportPath + '?period=' + shorter.id);
  const { returning, followUp, route, firstUrl } = await verifyReportConversation(parent, reviewer, linkId, snapshot.report, alternate.report);
  await Promise.all([parent.page.context().setOffline(true), returning.context().setOffline(true)]);
  await command(learner, '/guardian/links/' + linkId + '/revoke', { expectedRevision: consent.revision }, false);
  for (const view of [parent.page, returning]) {
    await view.context().setOffline(false);
    await view.getByRole('heading', { name: 'No longer shared', exact: true }).waitFor();
    assert.equal(await view.getByRole('region', { name: 'Report conversation', exact: true }).count(), 0);
    assert.equal(await view.getByRole('combobox', { name: 'Report question', exact: true }).count(), 0);
  }
  const openedEarlier = Promise.withResolvers();
  const releaseEarlier = Promise.withResolvers();
  await parent.page.route(url => url.pathname === workPath(parent, reportPath) &&
    url.searchParams.get('period') === snapshot.report.id, async route => {
    openedEarlier.resolve();
    await releaseEarlier.promise;
    await route.continue();
  }, { times: 1 });
  try {
    await parent.page.goBack({ waitUntil: 'domcontentloaded' });
    await parent.page.waitForURL(firstUrl);
    await Promise.race([openedEarlier.promise, new Promise((_, reject) => setTimeout(() => reject(Error('No authorized read of the earlier period.')), 8000))]);
    assert.equal(await parent.page.getByRole('region', { name: 'Report conversation', exact: true }).count(), 0);
    assert.equal(await parent.page.getByRole('combobox', { name: 'Report question', exact: true }).count(), 0);
  } finally {
    releaseEarlier.resolve();
  }
  await parent.page.getByRole('heading', { name: 'No longer shared', exact: true }).waitFor();
  await parent.page.screenshot({ path: join(workDir, 'parent-report-closed.png'), animations: 'disabled' });
  assert.equal((await read(parent, reportPath)).report, null);
  await request(returning, parent.uid, workPath(parent, '/guardian/questions/' + followUp), undefined, 404);
  for (const view of [parent.page, returning]) {
    const closed = await serverMarkup(view, route(snapshot.report.id) + '&question=' + followUp);
    assert.ok(closed.includes('No longer shared') && !closed.includes('Report conversation') && !closed.includes('Released classroom reviews'));
  }
  await returning.context().close();
  note('The guardian received one released review in the fixed, consented aggregate. Revocation closed both open reports on reconnect, blocked the saved answer and kept the earlier period hidden on browser Back until the server reread it.');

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
