import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { liveIdentity, loginViaUi } from './qa-session.mjs';

const base = process.env.VISIONARY_CLASSROOM_QA_ORIGIN ?? 'http://127.0.0.1:5197';
assert.ok(['http://127.0.0.1:5197', 'http://localhost:5220'].includes(base), 'Use a disposable loopback preview.');
const evidence = process.argv[2];
const commit = process.env.VISIONARY_CLASSROOM_QA_COMMIT;
const teacher = {
  email: process.env.VISIONARY_CLASSROOM_QA_TEACHER_EMAIL,
  password: process.env.VISIONARY_CLASSROOM_QA_TEACHER_PASSWORD,
};
const learner = {
  email: process.env.VISIONARY_CLASSROOM_QA_LEARNER_EMAIL,
  password: process.env.VISIONARY_CLASSROOM_QA_LEARNER_PASSWORD,
};
assert.ok(evidence, 'Provide an evidence directory for the disposable Classroom exercise.');
for (const account of [teacher, learner]) {
  assert.ok(account.email?.endsWith('@example.test') && account.password, 'Use disposable Firebase emulator identities.');
}
assert.notEqual(teacher.email, learner.email);
await mkdir(evidence, { recursive: true });

const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--no-proxy-server'] });
const proof = { environment: 'Disposable PostgreSQL and Firebase emulators with the product SSR renderer', commit: commit ?? null, steps: [], passed: false };
const mark = step => { proof.steps.push(step); console.log(step); };
const button = (page, name) => page.getByRole('button', { name, exact: true });
const heading = (page, name) => page.getByRole('heading', { name, exact: true });
const link = (page, name) => page.getByRole('link', { name, exact: true });
const saved = page => page.getByText('Saved to your account', { exact: true }).waitFor();
const api = (device, path) => '/api/workspaces/' + device.me.workspaceId + path;
const read = (device, path) => call(device.page, api(device, path), device.me.personId);

async function call(page, path, uid, data) {
  const headers = { Accept: 'application/json', 'X-Visionary-Account': uid };
  const target = base + path;
  const response = data === undefined ? await page.request.get(target, { headers }) : await page.request.post(target, {
    headers: { ...headers, 'X-CSRF-Token': (await (await page.request.get(base + '/api/auth/csrf')).json()).token, Origin: base },
    data,
  });
  return { status: response.status(), body: await response.json() };
}

function expectStatus(result, status = 200) {
  const detail = JSON.stringify({ status: result.status, code: result.body?.code, message: result.body?.message });
  assert.equal(result.status, status, detail);
  return result.body;
}

async function device(account, viewport = { width: 1440, height: 940 }) {
  const page = await browser.newPage({ viewport });
  page.on('pageerror', error => console.error('Browser error:', error.message));
  await loginViaUi(page, base, account);
  const profile = await (await page.request.get(base + '/api/auth/me?passive=1')).json();
  assert.equal(profile.email, account.email);
  if (!profile.onboarding_complete) {
    const onboarding = account === teacher ? {
      full_name: 'Preview science teacher', age_band: 'adult', identity: 'teacher', teacher_category: 'school',
      board: 'CBSE', medium: 'English', teacher_role: 'subject_teacher', preferred_language: 'en',
    } : {
      full_name: 'Preview science learner', age_band: 'adult', identity: 'student', education_stage: 'higher_ed',
      subjects: ['Science'], institution_type: 'college', degree_program: 'B.Sc', department: 'Science',
      semester: 'Semester 1', career_goal: 'research', preferred_language: 'en',
    };
    expectStatus(await call(page, '/api/auth/onboarding', profile.id, onboarding), 201);
    expectStatus(await call(page, '/api/auth/onboarding/introduction', profile.id, {}), 201);
  }
  await page.goto(base + '/dashboard/classes', { waitUntil: 'domcontentloaded' });
  await heading(page, account === teacher ? 'Create a class' : 'Join a class').waitFor({ timeout: 25000 });
  const me = await liveIdentity(page);
  assert.ok(me?.personId && me.workspaceId);
  assert.equal(me.role, account === teacher ? 'teacher' : 'student');
  return { page, me };
}

async function openServerPage(page, url, expectedText) {
  const response = await page.goto(url, { waitUntil: 'domcontentloaded' });
  assert.equal(response.status(), 200);
  assert.match(response.headers()['cache-control'], /no-store/);
  if (commit) assert.ok(Object.values(response.headers()).includes(commit), 'Expected exact application commit');
  const html = await response.text();
  assert.ok(html.includes(expectedText), 'Expected a server-rendered snapshot of the stored work');
  return html;
}

async function command(page, path, buttonName, confirmation, confirmLabel = 'Confirm') {
  const posted = page.waitForResponse(response => response.url() === base + path && response.request().method() === 'POST');
  await button(page, buttonName).click();
  if (confirmation) {
    await page.getByRole('dialog', { name: confirmation }).getByRole('button', { name: confirmLabel, exact: true }).click();
  }
  const response = await posted;
  const data = expectStatus({ status: response.status(), body: await response.json() });
  return { data, request: response.request().postDataJSON() };
}

async function selectDraftText(page, field, path) {
  await field.focus();
  const response = page.waitForResponse(reply => reply.url() === base + path &&
    reply.request().method() === 'POST' && reply.status() === 200);
  await field.evaluate(node => {
    node.setSelectionRange(5, 13, 'backward');
    node.scrollTop = 60;
    document.dispatchEvent(new Event('selectionchange'));
    node.dispatchEvent(new Event('scroll'));
  });
  const request = (await response).request().postDataJSON();
  await saved(page);
  assert.deepEqual([request.editorPosition.start, request.editorPosition.end, request.editorPosition.direction], [5, 13, 'backward']);
  assert.ok(request.editorPosition.scrollTop > 0);
  assert.equal(typeof request.editorPosition.anchorOffset, 'number');
  return request;
}

async function restoredEditor(page, field, position) {
  const id = await field.getAttribute('id');
  await page.waitForFunction(({ id, position }) => {
    const input = document.getElementById(id);
    return input && input.selectionStart === position.start && input.selectionEnd === position.end &&
      input.selectionDirection === position.direction &&
      Math.abs(input.scrollTop - Math.min(position.scrollTop, input.scrollHeight - input.clientHeight)) <= 1;
  }, { id, position });
  const canSee = await field.evaluate(input => {
    const rect = input.getBoundingClientRect();
    const main = input.closest('main').getBoundingClientRect();
    return rect.bottom > main.top && rect.top < main.bottom;
  });
  assert.equal(canSee, true);
}

try {
  const firstTeacher = await device(teacher);
  const className = 'Cell science workshop ' + randomUUID().slice(0, 6);
  const title = 'Cell observation response';
  const instructions = 'Describe what you observed under the microscope and support your conclusion with one detail.';
  const firstAnswer = 'I observed a rectangular boundary and distinct structures in the onion cells.' +
    '\nI checked the outline against another view of the same slide.'.repeat(12);
  const nextAnswer = 'The boundary was rigid and rectangular. I used the stain to distinguish each nucleus.';
  const firstFeedback = 'Explain which observation supports your conclusion.' +
    '\nUse a specific observation from the slide to support your claim.'.repeat(10);
  const lastFeedback = 'You connected the visible boundary and nucleus to specific observations.';
  const day = 24 * 60 * 60 * 1000;
  const dueDate = new Date(Date.now() + day).toISOString().slice(0, 10);
  const changedDate = new Date(Date.now() + 11 * day).toISOString().slice(0, 10);
  const criteria = [
    { label: 'Observation', description: 'Describe a feature visible in the sample.', maxPoints: 6 },
    { label: 'Reasoning', description: 'Use that feature to support your conclusion.', maxPoints: 4 },
  ];
  const { page: tp, me: tm } = firstTeacher;
  const catalogPath = '/classroom/library';
  const release = expectStatus(await read(firstTeacher, catalogPath)).releases
    .find(item => item.id.startsWith('cbse-class9-') && item.medium === 'en');
  assert.ok(release, 'Load the reviewed Class 9 curriculum into the disposable database.');
  const releaseQuery = '?' + new URLSearchParams({ release: release.id });
  const getMaterial = async name => {
    let after;
    do {
      const { topics, nextAfter } = expectStatus(await read(firstTeacher, catalogPath + '?' +
        new URLSearchParams({ release: release.id, q: name, ...(after && { after }) })));
      const topic = topics.find(item => item.title === name);
      if (topic) return expectStatus(await read(firstTeacher, catalogPath + releaseQuery + '&topic=' + encodeURIComponent(topic.id))).material;
      after = nextAfter;
    } while (after);
    assert.fail('Published topic is missing: ' + name);
  };
  const material = await getMaterial('Discovery of Cell');
  const nextMaterial = await getMaterial('Plant and Animal Cells');
  await openServerPage(tp, base + '/dashboard/library', 'Published curriculum');
  await link(tp, [release.board, release.grade, release.exam, release.state].filter(Boolean).join(' · ')).click();
  await tp.getByLabel('Find a topic').fill(material.topic.title);
  await button(tp, 'Search topics').click();
  await link(tp, material.topic.title).click();
  const topicUrl = tp.url();
  assert.equal(new URL(topicUrl).searchParams.get('topic'), material.reference.topicId);
  await openServerPage(tp, topicUrl, material.topic.title);
  assert.equal(await tp.getByRole('link', { name: /^Open official / }).getAttribute('href'), material.source.officialUrl);
  await openServerPage(tp, base + '/dashboard/classes', 'Create a class');
  await tp.getByLabel('Class name').fill(className);
  await tp.getByLabel('Subject (optional)').fill('Science');
  await button(tp, 'Create class').click();
  await heading(tp, className).waitFor();
  const classUrl = tp.url();
  const classId = new URL(classUrl).pathname.split('/').at(-1);
  const classPath = '/classes/' + classId;
  await link(tp.getByRole('navigation', { name: 'Classroom sections' }), 'Students').click();
  const joinCode = await tp.locator('.v-classroom-code').innerText();
  assert.match(joinCode, /^[a-f0-9-]{36}$/i);
  await link(tp, 'Assignments').click();
  await tp.getByLabel('Assignment title').fill(title);
  await button(tp, 'Create assignment draft').click();
  await heading(tp, 'Assignment draft').waitFor();
  const assignmentId = new URL(tp.url()).searchParams.get('assignment');
  const assignmentPath = '/assignments/' + assignmentId;
  await tp.getByLabel('Instructions').fill(instructions);
  await tp.getByLabel('Due date (optional)', { exact: true }).fill(dueDate);
  await tp.getByText('Scoring rubric', { exact: true }).click();
  for (const [index, item] of criteria.entries()) {
    await button(tp, 'Add criterion').click();
    const fields = tp.getByRole('group', { name: 'Criterion ' + (index + 1), exact: true });
    await fields.getByLabel('Criterion name', { exact: true }).fill(item.label);
    await fields.getByLabel('Scoring guidance (optional)', { exact: true }).fill(item.description);
    await fields.getByLabel('Criterion points', { exact: true }).fill(String(item.maxPoints));
  }
  const rehearsal = tp.locator('details').filter({ has: tp.locator('summary').filter({ hasText: /^Rehearsal questions$/ }) });
  await rehearsal.locator('summary').click();
  const authored = [
    { prompt: 'Which tool makes cell boundaries easier to see?', options: ['Stopwatch', 'Microscope', 'Thermometer'],
      answerIndex: 1, explanation: 'A microscope magnifies the sample.' },
    { prompt: 'Which detail can support your response?', options: ['A guess', 'The visible cell boundary', 'The label on the drawer'],
      answerIndex: 1, explanation: 'Use an observation from the sample as evidence.' },
  ];
  for (const [index, item] of authored.entries()) {
    await button(rehearsal, 'Add question').click();
    const fields = rehearsal.getByRole('group', { name: 'Question ' + (index + 1), exact: true });
    await fields.getByLabel('Question prompt').fill(item.prompt);
    for (const [option, value] of item.options.entries()) await fields.getByLabel('Choice ' + (option + 1), { exact: true }).fill(value);
    await fields.getByLabel('Correct choice').selectOption(String(item.answerIndex));
    await fields.getByLabel('Explanation (optional)').fill(item.explanation);
  }
  await button(tp, 'Choose curriculum topic').click();
  const picker = tp.getByRole('dialog', { name: 'Published curriculum' });
  await button(picker, [release.board, release.grade, release.exam, release.state].filter(Boolean).join(' · ')).click();
  await picker.getByLabel('Find a topic').fill(material.topic.title);
  await button(picker, 'Search topics').click();
  await button(picker, material.topic.title).click();
  await picker.getByText(material.topic.title, { exact: true }).waitFor();
  await tp.screenshot({ path: join(evidence, 'teacher-published-curriculum-picker.png'), animations: 'disabled' });
  await button(picker, 'Attach this topic').click();
  try {
    await saved(tp);
  } catch (error) {
    const state = await tp.getByRole('region', { name: 'Assignment draft' }).locator('[role="status"],[role="alert"]').allTextContents();
    console.error('Assignment draft state:', state);
    throw error;
  }
  const draft = expectStatus(await read(firstTeacher, assignmentPath));
  assert.equal(draft.draft.dueDate, dueDate);
  const rubric = draft.draft.rubric;
  assert.deepEqual(rubric.map(({ id, ...criterion }) => criterion), criteria);
  assert.equal(draft.draft.instructions, instructions);
  assert.deepEqual(draft.draft.practice.map(({ id, ...item }) => item), authored);
  assert.deepEqual(draft.draft.curriculum.reference, material.reference);
  const rejected = await call(tp, api(firstTeacher, assignmentPath + '/draft'), tm.personId, {
    version: 1, commandId: randomUUID(), expectedRevision: draft.draft.revision,
    title, instructions, maxPoints: draft.draft.maxPoints,
    curriculum: { ...material.reference, digest: '0'.repeat(64) },
  });
  assert.equal(expectStatus(rejected, 409).code, 'curriculum_source_changed');
  assert.deepEqual(expectStatus(await read(firstTeacher, assignmentPath)).draft, draft.draft);
  assert.equal(draft.published, null);
  const preparationHome = await openServerPage(tp, base + '/dashboard/home', 'Edit assignment');
  assert.ok(!preparationHome.includes(instructions));
  const preparation = link(tp, 'Edit assignment');
  assert.equal(new URL(await preparation.getAttribute('href'), base).searchParams.get('assignment'), assignmentId);
  await preparation.click();
  await heading(tp, 'Assignment draft').waitFor();

  const firstLearner = await device(learner);
  const { page: lp, me: lm } = firstLearner;
  const homePath = '/continuity/next';
  assert.notEqual(lm.workspaceId, tm.workspaceId);
  assert.equal((await read(firstLearner, catalogPath)).status, 404);
  assert.equal((await read(firstLearner, classPath + '/library')).status, 404);
  assert.equal((await read(firstLearner, classPath)).status, 404);
  await button(lp, 'Join').click();
  const joinDialog = lp.getByRole('dialog', { name: 'Join a class' });
  await joinDialog.getByLabel('Join code').fill(joinCode);
  await joinDialog.getByRole('button', { name: 'Join class', exact: true }).click();
  const joinedClass = lp.getByRole('link', { name: className, exact: true, current: true });
  await joinedClass.waitFor();
  assert.equal(new URL(lp.url()).pathname, '/dashboard/classes');
  await joinedClass.click();
  await heading(lp, className).waitFor();
  assert.equal((await read(firstLearner, assignmentPath)).status, 404);
  assert.deepEqual(expectStatus(await read(firstLearner, classPath + '/library')).items, []);
  const learnerClass = expectStatus(await read(firstLearner, classPath));
  assert.equal(learnerClass.classroom.joinCode, undefined);
  assert.equal(learnerClass.learnerCount, undefined);
  assert.equal((await read(firstLearner, classPath + '/roster')).status, 404);
  assert.equal((await read(firstLearner, '/learners')).status, 404);
  assert.equal((await read(firstLearner, classPath + '/review-queue')).status, 404);
  assert.equal((await call(lp, api(firstTeacher, classPath), tm.personId)).status, 409);

  const [rosterLearner] = expectStatus(await read(firstTeacher, classPath + '/roster')).items;
  const learnersUrl = base + '/dashboard/learners?class=' + classId;
  await openServerPage(tp, learnersUrl, rosterLearner.name);
  assert.equal(expectStatus(await read(firstTeacher, classPath)).learnerCount, 1);
  await tp.getByText('Filter by name', { exact: true }).click();
  await tp.getByLabel('Find a student').fill(rosterLearner.name);
  await button(tp, 'Search students').click();
  await tp.waitForURL(url => url.searchParams.get('q') === rosterLearner.name);
  const learnerRow = tp.getByRole('row').filter({ hasText: rosterLearner.name });
  await learnerRow.getByRole('link', { name: 'Review submissions', exact: true }).click();
  await tp.getByText('No submissions are waiting for review.', { exact: true }).waitFor();
  assert.equal(new URL(tp.url()).searchParams.get('learner'), rosterLearner.enrollmentId);
  await tp.locator('.v-class-byline').getByText('1 student', { exact: true }).waitFor();
  await tp.getByText('Switch class', { exact: true }).click();
  await link(tp, 'All classes').waitFor();
  await openServerPage(tp, classUrl + '?assignment=' + assignmentId, 'Assignment draft');

  await button(tp, 'Publish version').click();
  await tp.getByRole('dialog', { name: 'Publish assignment version?' }).getByRole('button', { name: 'Cancel', exact: true }).click();
  assert.equal(expectStatus(await read(firstTeacher, assignmentPath)).published, null);
  const published = await command(tp, api(firstTeacher, assignmentPath + '/publish'), 'Publish version', 'Publish assignment version?', 'Publish');
  await tp.getByText('Published version 1', { exact: true }).waitFor();
  assert.deepEqual(expectStatus(await call(tp, api(firstTeacher, assignmentPath + '/publish'), tm.personId, published.request)), published.data);
  const storedVersion = expectStatus(await read(firstTeacher, assignmentPath)).published;
  assert.deepEqual(storedVersion.curriculum.reference, material.reference);
  assert.equal(storedVersion.dueDate, dueDate);
  assert.deepEqual(storedVersion.rubric, rubric);
  const classLibraryUrl = classUrl + '?tab=library';
  await openServerPage(lp, classLibraryUrl, material.topic.title);
  const classMaterials = expectStatus(await read(firstLearner, classPath + '/library')).items;
  assert.equal(classMaterials[0].submissionId, null);
  assert.deepEqual(classMaterials[0].curriculum.reference, material.reference);
  assert.equal(await lp.getByRole('link', { name: /^Open official / }).getAttribute('href'), material.source.officialUrl);
  await lp.screenshot({ path: join(evidence, 'learner-class-library.png'), animations: 'disabled' });
  mark('A teacher attached a published topic from the database. Learner SSR revealed the exact source only after publication. A stale source reference was rejected and the original draft was preserved.');
  const assignedHome = expectStatus(await read(firstLearner, homePath));
  const dueAction = [assignedHome.next, ...assignedHome.secondary].find(item => item.assignmentId === assignmentId);
  assert.equal(dueAction.dueDate, dueDate);
  assert.equal(dueAction.dueSoon, true);
  await openServerPage(lp, base + '/dashboard/home', title);
  if (assignedHome.next.assignmentId === assignmentId) await link(lp, 'View assignment').click();
  else await lp.getByRole('region', { name: 'Class assignments' }).getByRole('link', { name: new RegExp(title) }).click();
  await heading(lp, title).waitFor();
  await lp.locator('time[datetime="' + dueDate + '"]').waitFor();
  await lp.getByText('Scoring rubric', { exact: true }).click();
  await lp.getByText(criteria[0].description, { exact: true }).waitFor();
  await lp.screenshot({ path: join(evidence, 'learner-deadline-and-rubric.png'), animations: 'disabled' });
  await button(lp, 'Open classwork').click();
  await button(lp, 'Respond').click();
  await lp.getByLabel('Your response').fill(firstAnswer);
  await saved(lp);
  await lp.waitForURL(url => url.searchParams.get('step') === 'respond');
  const resumeUrl = lp.url();
  const submissionId = new URL(resumeUrl).searchParams.get('submission');
  const submissionPath = '/submissions/' + submissionId;
  const workPath = api(firstLearner, submissionPath + '/draft');
  const workRequest = await selectDraftText(lp, lp.getByLabel('Your response'), workPath);
  const privateDraft = expectStatus(await read(firstLearner, submissionPath));
  assert.equal(privateDraft.draft.answer, firstAnswer);
  assert.deepEqual(privateDraft.draft.editorPosition, workRequest.editorPosition);
  assert.equal(expectStatus(await call(lp, workPath, lm.personId, workRequest)).revision, privateDraft.draft.revision);
  const shifted = { ...workRequest.editorPosition, start: 6 };
  assert.equal(expectStatus(await call(lp, workPath, lm.personId, { ...workRequest, editorPosition: shifted }), 409).code, 'command_conflict');
  expectStatus(await call(lp, workPath, lm.personId, { ...workRequest, commandId: randomUUID(),
    expectedRevision: privateDraft.draft.revision, editorPosition: { ...shifted, end: firstAnswer.length + 1 } }), 400);
  expectStatus(await call(lp, workPath, lm.personId, {
    version: 1, commandId: randomUUID(), expectedRevision: privateDraft.draft.revision, answer: firstAnswer, step: 'respond',
  }));
  assert.deepEqual(expectStatus(await read(firstLearner, submissionPath)).draft.editorPosition, workRequest.editorPosition);
  assert.equal((await read(firstTeacher, submissionPath)).status, 404);
  assert.equal(expectStatus(await read(firstTeacher, classPath + '/gradebook')).items.length, 0);
  assert.equal(expectStatus(await read(firstTeacher, classPath + '/review-queue')).items.length, 0);
  const staleDraft = await call(lp, api(firstLearner, submissionPath + '/draft'), lm.personId, {
    version: 1, commandId: randomUUID(), expectedRevision: privateDraft.draft.revision - 1, answer: 'Old edit', step: 'respond',
  });
  assert.equal(expectStatus(staleDraft, 409).code, 'revision_conflict');
  await lp.context().close();
  mark('Teacher Home reopened the preparation draft. Learner Home showed the published assignment, and the teacher could not read the unsubmitted response.');

  let secondLearner = await device(learner, { width: 390, height: 844 });
  let mobile = secondLearner.page;
  assert.equal(secondLearner.me.personId, lm.personId);
  const learnerHome = await openServerPage(mobile, base + '/dashboard/home', 'Continue classwork');
  assert.ok(!learnerHome.includes(firstAnswer));
  const learnerResume = link(mobile, 'Continue classwork');
  const canonicalResume = new URL(resumeUrl);
  if (canonicalResume.searchParams.get('tab') === 'assignments') canonicalResume.searchParams.delete('tab');
  assert.equal(new URL(await learnerResume.getAttribute('href'), base).href, canonicalResume.href);
  await mobile.screenshot({ path: join(evidence, 'learner-continue-home.png'), animations: 'disabled' });
  await learnerResume.click();
  assert.equal(await mobile.getByLabel('Your response').inputValue(), firstAnswer);
  await restoredEditor(mobile, mobile.getByLabel('Your response'), workRequest.editorPosition);
  await mobile.screenshot({ path: join(evidence, 'learner-mobile-resume.png'), animations: 'disabled' });
  await link(mobile, 'Private study').click();
  const question = 'Which of my observations best explains the difference between the two samples?' +
    '\nI want to connect the description of each cell to the right observation.'.repeat(10);
  const studyPath = submissionPath + '/study';
  await mobile.getByLabel('Your private question', { exact: true }).fill(question);
  await saved(mobile);
  const studyRequest = await selectDraftText(mobile, mobile.getByLabel('Your private question'), api(secondLearner, studyPath));
  await button(mobile, 'Rehearsal').click();
  await saved(mobile);
  await button(mobile, 'Next question').click();
  await mobile.getByText('Question 2 of 2', { exact: true }).waitFor();
  await mobile.getByRole('radio', { name: authored[1].options[0], exact: true }).check();
  await saved(mobile);
  const studyUrl = mobile.url();
  const privateStudy = expectStatus(await read(secondLearner, studyPath));
  assert.deepEqual(privateStudy.curriculum.reference, material.reference);
  assert.equal(privateStudy.draft.question, question);
  assert.deepEqual(privateStudy.draft.editorPosition, studyRequest.editorPosition);
  assert.equal(privateStudy.draft.position, 1);
  assert.equal(privateStudy.draft.choice, 0);
  assert.equal(privateStudy.result, null);
  assert.ok(privateStudy.questions.every(item => !('answerIndex' in item) && !('explanation' in item)));
  assert.equal((await read(firstTeacher, studyPath)).status, 404);
  await mobile.context().close();

  secondLearner = await device(learner, { width: 390, height: 844 });
  mobile = secondLearner.page;
  const studyHome = await openServerPage(mobile, base + '/dashboard/home', 'Continue private study');
  assert.ok(!studyHome.includes(question) && !studyHome.includes(authored[1].prompt));
  const studyLink = link(mobile, 'Continue private study');
  assert.equal(new URL(await studyLink.getAttribute('href'), base).href, studyUrl);
  const studyDocument = await mobile.request.get(studyUrl);
  assert.equal(studyDocument.status(), 200);
  assert.ok(!(await studyDocument.text()).includes(authored[1].explanation));
  await studyLink.click();
  const selected = mobile.getByRole('radio', { name: authored[1].options[0], exact: true });
  assert.equal(await selected.isChecked(), true);
  await mobile.screenshot({ path: join(evidence, 'learner-rehearsal-resume.png'), animations: 'disabled' });
  await button(mobile, 'Question').click();
  await restoredEditor(mobile, mobile.getByLabel('Your private question'), studyRequest.editorPosition);
  await saved(mobile);
  await mobile.screenshot({ path: join(evidence, 'learner-study-question-resume.png'), animations: 'disabled' });
  await button(mobile, 'Rehearsal').click();
  await saved(mobile);
  const checked = await command(mobile, api(secondLearner, studyPath + '/attempts'), 'Check answer');
  await mobile.getByText(authored[1].explanation, { exact: true }).waitFor();
  assert.deepEqual(expectStatus(await call(mobile, api(secondLearner, studyPath + '/attempts'), lm.personId, checked.request)), checked.data);
  const incorrect = expectStatus(await read(secondLearner, studyPath));
  assert.equal(incorrect.attempts.length, 1);
  assert.equal(incorrect.result.correct, false);
  await command(mobile, api(secondLearner, studyPath + '/retry'), 'Try again');
  const correct = mobile.getByRole('radio', { name: authored[1].options[1], exact: true });
  await correct.check();
  await saved(mobile);
  await command(mobile, api(secondLearner, studyPath + '/attempts'), 'Check answer');
  const attempts = expectStatus(await read(secondLearner, studyPath));
  assert.deepEqual(attempts.attempts.map(item => item.correct), [true, false]);
  assert.equal(attempts.draft.question, question);
  await link(mobile, 'Back to classwork').click();
  assert.equal(await mobile.getByLabel('Your response').inputValue(), firstAnswer);
  mark('Another sign-in continued the exact private question, rehearsal position and selected answer. Server scoring kept both attempts and rejected teacher access.');
  await button(mobile, 'Review').click();
  await saved(mobile);
  const submitted = await command(mobile, api(secondLearner, submissionPath + '/revisions'), 'Submit response', 'Submit this response?');
  assert.deepEqual(expectStatus(await call(mobile, api(secondLearner, submissionPath + '/revisions'), lm.personId, submitted.request)), submitted.data);
  const gradebookUrl = classUrl + '?tab=gradebook';
  await openServerPage(tp, gradebookUrl, title);
  const filters = tp.getByRole('form', { name: 'Gradebook filters' });
  await filters.getByLabel('Assignment', { exact: true }).selectOption(assignmentId);
  await filters.getByLabel('Submission status', { exact: true }).selectOption('submitted');
  await button(tp, 'Apply filters').click();
  await tp.waitForURL(url => url.searchParams.get('status') === 'submitted' && url.searchParams.get('filterAssignment') === assignmentId);
  const storedFilters = expectStatus(await read(firstTeacher, classPath + '/gradebook')).preference;
  assert.equal(storedFilters.assignmentId, assignmentId);
  assert.equal(storedFilters.status, 'submitted');
  assert.ok(!JSON.stringify(expectStatus(await read(firstTeacher, submissionPath))).includes(question));
  const queuePath = classPath + '/review-queue';
  const queueUrl = classUrl + '?tab=review&learner=' + rosterLearner.enrollmentId;
  const queueHtml = await openServerPage(tp, queueUrl, title);
  assert.ok(!queueHtml.includes(firstAnswer));
  const pending = expectStatus(await read(firstTeacher, queuePath + '?learner=' + rosterLearner.enrollmentId));
  assert.deepEqual(pending.items.map(item => [item.submissionId, item.revision, item.hasDraft]), [[submissionId, 1, false]]);
  const queueFilters = tp.getByRole('form', { name: 'Filter submissions' });
  await queueFilters.getByRole('combobox', { name: 'Assignment', exact: true }).selectOption(assignmentId);
  await button(tp, 'Apply filters').click();
  await tp.waitForURL(url => url.searchParams.get('filterAssignment') === assignmentId);
  await tp.getByRole('region', { name: 'Submissions' }).getByRole('link', { name: new RegExp(title) }).click();
  await heading(tp, 'Teacher review draft').waitFor();
  assert.equal(await tp.getByText(firstAnswer, { exact: true }).count(), 1);
  await tp.getByLabel('Feedback', { exact: true }).fill(firstFeedback);
  await tp.getByLabel('Observation score', { exact: true }).fill('4');
  await saved(tp);
  const feedbackRequest = await selectDraftText(tp, tp.getByLabel('Feedback', { exact: true }), api(firstTeacher, submissionPath + '/reviews'));
  const pendingDraft = expectStatus(await read(firstTeacher, queuePath)).items[0];
  assert.equal(pendingDraft.hasDraft, true);
  assert.equal(pendingDraft.feedback, undefined);
  const reviewUrl = tp.url();
  proof.teacherUrl = reviewUrl;
  const beforeRelease = expectStatus(await read(secondLearner, submissionPath));
  assert.equal(beforeRelease.reviewDraft, null);
  assert.equal(beforeRelease.history[0].review, null);
  const partial = expectStatus(await read(firstTeacher, submissionPath)).reviewDraft;
  assert.deepEqual(partial.rubricScores, [{ criterionId: rubric[0].id, points: 4 }]);
  assert.deepEqual(partial.editorPosition, feedbackRequest.editorPosition);
  assert.equal(partial.points, null);
  await tp.context().close();
  mark('A separate mobile sign-in continued the exact response and step from SSR Home, then submitted once. The teacher saved a private review.');

  const secondTeacher = await device(teacher);
  const desktop = secondTeacher.page;
  const restoredAssignment = await openServerPage(desktop,
    classUrl + '?assignment=' + assignmentId, material.topic.title);
  assert.ok(restoredAssignment.includes(material.source.officialUrl));
  assert.equal(await desktop.getByLabel('Due date (optional)', { exact: true }).inputValue(), dueDate);
  await openServerPage(desktop, gradebookUrl, title);
  const restoredFilters = desktop.getByRole('form', { name: 'Gradebook filters' });
  assert.equal(await restoredFilters.getByLabel('Assignment', { exact: true }).inputValue(), assignmentId);
  assert.equal(await restoredFilters.getByLabel('Submission status', { exact: true }).inputValue(), 'submitted');
  await desktop.waitForURL(url => url.searchParams.get('status') === 'submitted' && url.searchParams.get('filterAssignment') === assignmentId);
  await desktop.screenshot({ path: join(evidence, 'teacher-gradebook-filter-resume.png'), animations: 'disabled' });
  const staleFilters = await call(desktop, api(secondTeacher, classPath + '/gradebook/preferences'), tm.personId, {
    version: 1, commandId: randomUUID(), expectedRevision: storedFilters.revision - 1, status: 'all', assignmentId: null,
  });
  assert.equal(expectStatus(staleFilters, 409).code, 'revision_conflict');
  assert.equal((await read(secondLearner, classPath + '/gradebook')).status, 404);
  const teacherHome = await openServerPage(desktop, base + '/dashboard/home', 'Continue review');
  assert.ok(!teacherHome.includes(firstFeedback) && !teacherHome.includes(firstAnswer));
  const teacherResume = link(desktop, 'Continue review');
  const reviewTarget = new URL(await teacherResume.getAttribute('href'), base);
  assert.equal(reviewTarget.searchParams.get('step'), 'review');
  reviewTarget.searchParams.delete('step');
  const savedReview = new URL(reviewUrl);
  savedReview.searchParams.delete('status');
  savedReview.searchParams.delete('filterAssignment');
  savedReview.searchParams.delete('learner');
  assert.equal(reviewTarget.href, savedReview.href);
  await desktop.screenshot({ path: join(evidence, 'teacher-continue-home.png'), animations: 'disabled' });
  await teacherResume.click();
  try {
    assert.equal(await desktop.getByLabel('Feedback', { exact: true }).inputValue({ timeout: 8000 }), firstFeedback);
    assert.equal(await desktop.getByLabel('Observation score', { exact: true }).inputValue(), '4');
    await restoredEditor(desktop, desktop.getByLabel('Feedback', { exact: true }), feedbackRequest.editorPosition);
  } catch (failure) {
    console.error('Review restore:', { url: desktop.url(), main: (await desktop.locator('main').innerText()).slice(0, 1500) });
    throw failure;
  }
  assert.equal(await button(desktop, 'Release grade').isEnabled(), false);
  const partialGrade = await call(desktop, api(secondTeacher, submissionPath + '/finalize'), tm.personId, {
    version: 1, commandId: randomUUID(), submissionRevision: 1, expectedRevision: partial.revision,
  });
  assert.equal(expectStatus(partialGrade, 409).code, 'rubric_scores_required');
  await desktop.screenshot({ path: join(evidence, 'teacher-review-resume.png'), animations: 'disabled' });
  mark('The response, study question and teacher feedback restored their text selection and editor scroll. Older clients retained the position, replay returned the original receipt, and an invalid selection or changed replay was refused.');
  await command(desktop, api(secondTeacher, submissionPath + '/return'), 'Return for revision', 'Return for revision?');
  assert.deepEqual(expectStatus(await read(secondTeacher, queuePath)).items, []);
  await openServerPage(mobile, base + '/dashboard/home', 'Continue classwork');
  const returned = link(mobile, 'Continue classwork');
  assert.equal(new URL(await returned.getAttribute('href'), base).searchParams.get('step'), 'revise');
  await returned.click();
  await mobile.getByText(firstFeedback, { exact: true }).waitFor();
  assert.equal(await mobile.getByLabel('Your response').inputValue(), firstAnswer);
  await mobile.waitForURL(url => url.searchParams.get('step') === 'revise');
  await mobile.getByLabel('Your response').fill(nextAnswer);
  await button(mobile, 'Review').click();
  await saved(mobile);
  await command(mobile, api(secondLearner, submissionPath + '/revisions'), 'Submit revision', 'Submit this response?');
  await openServerPage(desktop, reviewUrl, nextAnswer);
  await desktop.getByLabel('Feedback', { exact: true }).fill(lastFeedback);
  await desktop.getByLabel('Observation score', { exact: true }).fill('5');
  await desktop.getByLabel('Reasoning score', { exact: true }).fill('3');
  await saved(desktop);
  const scoredDraft = expectStatus(await read(secondTeacher, submissionPath)).reviewDraft;
  const overLimit = await call(desktop, api(secondTeacher, submissionPath + '/reviews'), tm.personId, {
    version: 1, commandId: randomUUID(), submissionRevision: 2, expectedRevision: scoredDraft.revision, feedback: lastFeedback,
    points: null, rubricScores: [{ criterionId: rubric[0].id, points: 7 }],
  });
  assert.equal(expectStatus(overLimit, 409).code, 'rubric_scores_invalid');
  assert.deepEqual(expectStatus(await read(secondTeacher, submissionPath)).reviewDraft, scoredDraft);
  const released = await command(desktop, api(secondTeacher, submissionPath + '/finalize'), 'Release grade', 'Release this grade?');
  assert.deepEqual(expectStatus(await call(desktop, api(secondTeacher, submissionPath + '/finalize'), tm.personId, released.request)), released.data);
  await openServerPage(mobile, resumeUrl, lastFeedback);
  await mobile.getByText('8 of 10 points', { exact: true }).waitFor();
  const result = expectStatus(await read(secondLearner, submissionPath));
  assert.equal(result.submission.state, 'graded');
  assert.deepEqual(result.history.map(entry => [entry.revision, entry.answer, entry.review?.points]), [
    [2, nextAnswer, 8], [1, firstAnswer, null],
  ]);
  assert.equal(result.history[1].review.feedback, firstFeedback);
  assert.deepEqual(result.history[1].review.rubricScores, []);
  assert.deepEqual(result.history[0].review.rubricScores, rubric.map(({ id, label, maxPoints }, index) => ({
    criterionId: id, label, maxPoints, points: [5, 3][index],
  })));
  assert.equal(expectStatus(await read(secondTeacher, classPath + '/gradebook')).items.length, 0);
  assert.deepEqual(expectStatus(await read(secondTeacher, queuePath)).items, []);
  const grades = expectStatus(await read(secondTeacher, classPath + '/gradebook?status=graded&filterAssignment=' + assignmentId));
  assert.equal(grades.preference.status, 'submitted');
  assert.deepEqual(grades.items.map(row => [row.submissionId, row.state, row.revision, row.points]), [[submissionId, 'graded', 2, 8]]);
  await mobile.screenshot({ path: join(evidence, 'learner-released-grade.png'), animations: 'disabled' });
  await mobile.getByText('5 of 6 points', { exact: true }).waitFor();
  assert.equal((await mobile.locator('time[datetime="' + dueDate + '"]').count()) > 0, true);
  mark('Published dates and scoring criteria restored across sessions. A complete rubric released the server-calculated total and showed the learner only the released scores.');
  mark('An independent teacher session restored Gradebook filters and the review draft. A stale filter write was rejected. The completed grade left the Submitted filter and appeared under Graded.');

  const write = (actor, path, data) => call(actor.page, api(actor, path), actor.me.personId, { version: 1, commandId: randomUUID(), ...data });
  const isolated = expectStatus(await write(secondTeacher, '/classes', { name: 'Enrollment access check', subject: '' }));
  const isolatedPath = '/classes/' + isolated.id;
  const access = expectStatus(await read(secondTeacher, isolatedPath));
  const unstarted = expectStatus(await write(secondTeacher, isolatedPath + '/assignments', {
    title: 'Enrollment visibility check', instructions: 'Compare two observations.', maxPoints: 10, curriculum: material.reference,
  }));
  expectStatus(await write(secondTeacher, '/assignments/' + unstarted.id + '/publish', { expectedRevision: unstarted.revision }));
  const enrollment = expectStatus(await write(secondLearner, '/classes/join', { code: access.classroom.joinCode }));
  assert.equal(enrollment.id, isolated.id);
  assert.ok(expectStatus(await read(secondLearner, homePath)).secondary.some(item => item.assignmentId === unstarted.id));
  const isolatedSubmission = expectStatus(await write(secondLearner, '/assignments/' + unstarted.id + '/submissions', {}));
  const isolatedStudy = '/submissions/' + isolatedSubmission.id + '/study';
  const savedIsolatedStudy = expectStatus(await write(secondLearner, isolatedStudy, {
    assignmentVersion: 1, expectedRevision: 0, question: 'Private note from the access check.', mode: 'question', position: 0, choice: null,
  }));
  const isolatedGuideInput = { assignmentVersion: 1, expectedRevision: savedIsolatedStudy.revision };
  assert.equal((await write(secondTeacher, isolatedStudy + '/guide', isolatedGuideInput)).status, 404);
  const openedIsolatedGuide = expectStatus(await write(secondLearner, isolatedStudy + '/guide', isolatedGuideInput));
  const isolatedGuide = '/guide/conversations/' + openedIsolatedGuide.id;
  assert.equal(expectStatus(await read(secondLearner, isolatedGuide)).draft.text, 'Private note from the access check.');
  assert.equal((await read(secondTeacher, isolatedGuide)).status, 404);
  assert.equal((await call(desktop, api(secondLearner, isolatedGuide), secondTeacher.me.personId)).status, 404);
  const roster = expectStatus(await read(secondTeacher, isolatedPath + '/roster'));
  assert.equal(roster.items.length, 1);
  const isolatedLearners = '/learners?class=' + isolated.id;
  assert.equal(expectStatus(await read(secondTeacher, isolatedLearners)).items[0].enrollmentId, roster.items[0].enrollmentId);
  expectStatus(await write(secondTeacher, isolatedPath + '/roster/' + roster.items[0].enrollmentId + '/revoke', {}));
  assert.deepEqual(expectStatus(await read(secondTeacher, isolatedLearners)).items, []);
  assert.equal((await read(secondTeacher, isolatedPath + '/review-queue?learner=' + roster.items[0].enrollmentId)).status, 404);
  assert.equal((await read(secondLearner, isolatedPath)).status, 404);
  assert.equal((await read(secondLearner, isolatedPath + '/library')).status, 404);
  assert.equal((await read(secondLearner, isolatedStudy)).status, 404);
  assert.equal((await read(secondLearner, isolatedGuide)).status, 404);
  assert.equal((await write(secondLearner, isolatedGuide + '/draft', {
    expectedRevision: 1, text: 'A newer draft', selectionStart: 0, selectionEnd: 0, scrollTop: 0,
  })).status, 404);
  assert.ok(!expectStatus(await read(secondLearner, '/guide/conversations')).items.some(item => item.id === openedIsolatedGuide.id));
  assert.equal((await write(secondLearner, '/classes/join', { code: access.classroom.joinCode })).status, 404);
  const afterRemoval = expectStatus(await read(secondLearner, homePath));
  assert.ok(!JSON.stringify(afterRemoval).includes(isolated.id));
  assert.ok(!JSON.stringify(afterRemoval).includes(openedIsolatedGuide.id));
  mark('Gradebook showed the released score. Revoking a separate enrollment removed its assignment from Home and blocked class reads and re-entry.');
  proof.learnerUrl = base + '/dashboard/class/' + classId + '?' + new URLSearchParams({ assignment: assignmentId, submission: submissionId });

  const demonstration = expectStatus(await write(secondTeacher, classPath + '/assignments', {
    title: 'Compare two microscope samples', instructions: 'Compare the visible boundaries in two cell samples.', maxPoints: 10,
    curriculum: material.reference, dueDate, rubric,
    practice: authored.map(item => ({ ...item, id: randomUUID() })),
  }));
  const demoAssignmentPath = '/assignments/' + demonstration.id;
  expectStatus(await write(secondTeacher, demoAssignmentPath + '/publish', { expectedRevision: demonstration.revision }));
  const demo = expectStatus(await write(secondLearner, demoAssignmentPath + '/submissions', {}));
  const answer = 'The onion sample had a rigid boundary. I’ll compare it with the cheek cell outline next.';
  expectStatus(await write(secondLearner, '/submissions/' + demo.id + '/draft', { expectedRevision: 1, step: 'respond', answer }));
  const demoStudyPath = '/submissions/' + demo.id + '/study';
  const demoQuestion = 'How should I describe the boundaries I can see in the two samples?';
  const study = expectStatus(await write(secondLearner, demoStudyPath, {
    assignmentVersion: 1, expectedRevision: 0, question: demoQuestion, mode: 'practice', position: 1, choice: null,
  }));
  const seed = expectStatus(await write(secondLearner, demoStudyPath, {
    assignmentVersion: 1, expectedRevision: study.revision, question: demoQuestion, mode: 'practice', position: 1, choice: 1,
  }));
  const guideOpenPath = demoStudyPath + '/guide';
  assert.equal(expectStatus(await write(secondLearner, guideOpenPath, {
    assignmentVersion: 1, expectedRevision: seed.revision - 1,
  }), 409).code, 'revision_conflict');
  const demoStudyUrl = classUrl + '?' + new URLSearchParams({ assignment: demonstration.id, submission: demo.id, step: 'study' });
  await openServerPage(mobile, demoStudyUrl, 'Ask about this assignment');
  const opened = await command(mobile, api(secondLearner, guideOpenPath), 'Ask about this assignment');
  const guideId = opened.data.id;
  const guidePath = '/guide/conversations/' + guideId;
  const guideUrl = base + '/dashboard/ask?conversation=' + guideId;
  await mobile.waitForURL(guideUrl);
  const original = expectStatus(await read(secondLearner, guidePath));
  assert.equal(original.draft.text, demoQuestion);
  assert.equal(original.context.assignmentVersion, 1);
  assert.equal(original.context.id, demo.id);
  assert.equal(original.context.assignmentId, demonstration.id);
  assert.equal(original.context.curriculum.title, material.topic.title);
  assert.ok(!JSON.stringify(original).includes(answer));
  assert.equal(expectStatus(await call(mobile, api(secondLearner, guideOpenPath), secondLearner.me.personId, opened.request)).id, guideId);
  assert.equal(expectStatus(await write(secondLearner, guideOpenPath, { assignmentVersion: 1, expectedRevision: seed.revision })).id, guideId);
  assert.equal(expectStatus(await write(secondLearner, guidePath + '/turns', {}), 503).code, 'awaiting_model_runtime');
  const guideQuestion = 'Which visible details support a careful comparison of the samples?';
  const guideSaved = mobile.waitForResponse(response =>
    response.url() === base + api(secondLearner, guidePath + '/draft') && response.request().method() === 'POST');
  await mobile.getByRole('textbox', { name: 'Question draft' }).fill(guideQuestion);
  assert.equal((await guideSaved).status(), 200);
  await mobile.getByText('Draft saved to your account', { exact: true }).waitFor();
  assert.equal(expectStatus(await read(secondLearner, guidePath)).draft.text, guideQuestion);
  assert.equal(expectStatus(await read(secondLearner, demoStudyPath)).draft.question, demoQuestion);
  await mobile.context().close();
  secondLearner = await device(learner, { width: 390, height: 844 });
  mobile = secondLearner.page;
  await openServerPage(mobile, guideUrl, guideQuestion);
  assert.equal(await mobile.getByRole('textbox', { name: 'Question draft' }).inputValue(), guideQuestion);
  assert.equal(await link(mobile, 'Back to private study').count(), 1);
  await mobile.screenshot({ path: join(evidence, 'learner-assignment-guide.png'), animations: 'disabled' });
  mark('Private study opened one conversation for the assignment version. Its edited question survived a fresh sign-in and SSR, and enrollment revocation removed Guide access and continuation.');
  const nextPrompt = 'Which detail helps you compare the two cell samples?';
  const nextRubric = [{ id: randomUUID(), label: 'Comparison', description: 'Compare both visible samples.', maxPoints: 10 }];
  const edited = expectStatus(await write(secondTeacher, demoAssignmentPath + '/draft', {
    title: 'Compare two microscope samples', instructions: 'Compare the visible boundaries in two cell samples.', maxPoints: 10,
    curriculum: nextMaterial.reference, dueDate: changedDate, rubric: nextRubric,
    practice: authored.map((item, index) => ({ ...item, id: randomUUID(), prompt: index === 1 ? nextPrompt : item.prompt })),
    expectedRevision: demonstration.revision,
  }));
  expectStatus(await write(secondTeacher, demoAssignmentPath + '/publish', { expectedRevision: edited.revision }));
  const pinned = expectStatus(await read(secondLearner, demoStudyPath));
  assert.equal(pinned.questions[1].prompt, authored[1].prompt);
  assert.equal(pinned.assignmentVersion, 1);
  assert.deepEqual(pinned.curriculum.reference, material.reference);
  assert.deepEqual(expectStatus(await read(secondLearner, demoAssignmentPath)).published.curriculum.reference, material.reference);
  const teacherMaterials = expectStatus(await read(secondTeacher, classPath + '/library')).items;
  assert.deepEqual(teacherMaterials.find(item => item.assignmentId === demonstration.id).curriculum.reference, nextMaterial.reference);
  const pinnedMaterials = expectStatus(await read(secondLearner, classPath + '/library')).items;
  assert.deepEqual(pinnedMaterials.find(item => item.assignmentId === demonstration.id).curriculum.reference, material.reference);
  assert.equal(pinnedMaterials.find(item => item.assignmentId === demonstration.id).submissionId, demo.id);
  const beforeAdopt = expectStatus(await read(secondLearner, '/submissions/' + demo.id));
  assert.equal(beforeAdopt.assignment.dueDate, dueDate);
  assert.deepEqual(beforeAdopt.assignment.rubric, rubric);
  expectStatus(await write(secondLearner, '/submissions/' + demo.id + '/adopt', { expectedRevision: beforeAdopt.draft.revision }));
  const archived = expectStatus(await read(secondLearner, demoStudyPath + '?assignmentVersion=1'));
  assert.equal(archived.historic, true);
  assert.equal(archived.draft.question, demoQuestion);
  assert.equal(archived.draft.choice, 1);
  assert.deepEqual(archived.curriculum.reference, material.reference);
  assert.equal(archived.guideConversation.id, guideId);
  const earlierGuide = expectStatus(await read(secondLearner, guidePath));
  assert.equal(earlierGuide.context.historical, true);
  assert.equal(earlierGuide.context.curriculum.title, material.topic.title);
  assert.equal(earlierGuide.draft.text, guideQuestion);
  assert.equal(expectStatus(await write(secondLearner, guidePath + '/draft', {
    expectedRevision: earlierGuide.draft.revision, text: 'An edit to the older version', selectionStart: 0, selectionEnd: 0, scrollTop: 0,
  }), 409).code, 'study_version_changed');
  await openServerPage(mobile, guideUrl, 'This draft is from an earlier assignment version.');
  assert.equal(await mobile.getByRole('textbox', { name: 'Question draft' }).evaluate(field => field.readOnly), true);
  assert.match(await link(mobile, 'Back to private study').getAttribute('href'), /studyVersion=1$/);
  const obsolete = await write(secondLearner, demoStudyPath, {
    assignmentVersion: 1, expectedRevision: archived.draft.revision, question: 'Obsolete edit', mode: 'question', position: 1, choice: 1,
  });
  assert.equal(expectStatus(obsolete, 409).code, 'study_version_changed');
  const currentStudy = expectStatus(await read(secondLearner, demoStudyPath));
  assert.equal(currentStudy.assignmentVersion, 2);
  assert.deepEqual(currentStudy.curriculum.reference, nextMaterial.reference);
  const nextGuide = expectStatus(await write(secondLearner, guideOpenPath, {
    assignmentVersion: 2, expectedRevision: currentStudy.draft.revision,
  }));
  assert.notEqual(nextGuide.id, guideId);
  const currentGuide = expectStatus(await read(secondLearner, '/guide/conversations/' + nextGuide.id));
  assert.equal(currentGuide.context.assignmentVersion, 2);
  assert.equal(currentGuide.context.curriculum.title, nextMaterial.topic.title);
  assert.equal(currentGuide.draft, null);
  const adopted = expectStatus(await read(secondLearner, '/submissions/' + demo.id));
  assert.equal(adopted.draft.answer, answer);
  assert.equal(adopted.assignment.dueDate, changedDate);
  assert.deepEqual(adopted.assignment.rubric, nextRubric);
  assert.equal(currentStudy.questions[1].prompt, nextPrompt);
  const moved = expectStatus(await write(secondLearner, demoStudyPath, {
    assignmentVersion: 2, expectedRevision: currentStudy.draft.revision, question: demoQuestion, mode: 'practice', position: 1, choice: null,
  }));
  expectStatus(await write(secondLearner, demoStudyPath, {
    assignmentVersion: 2, expectedRevision: moved.revision, question: demoQuestion, mode: 'practice', position: 1, choice: 1,
  }));
  const demoHome = await openServerPage(mobile, base + '/dashboard/home', 'Continue private study');
  assert.ok(!demoHome.includes(answer));
  const continueLink = link(mobile, 'Continue private study');
  const demoUrl = new URL(await continueLink.getAttribute('href'), base);
  assert.equal(demoUrl.searchParams.get('submission'), demo.id);
  await continueLink.click();
  assert.equal(await mobile.getByRole('radio', { name: authored[1].options[1], exact: true }).isChecked(), true);
  mark('Publishing a new assignment left the prior rehearsal pinned to its source. Adopting the new version kept earlier study read-only and restored the new position from Home.');
  proof.homeUrl = base + '/dashboard/home';
  proof.guideUrl = guideUrl;
  proof.resumeUrl = demoUrl.href;
  proof.libraryUrl = classLibraryUrl;
  proof.learnersUrl = learnersUrl;
  const previewTask = expectStatus(await write(secondTeacher, classPath + '/assignments', {
    title: 'Explain your microscope evidence', instructions: 'Use an observed detail to explain the difference between the two samples.',
    maxPoints: 10, curriculum: nextMaterial.reference, dueDate, rubric,
  }));
  const previewAssignment = '/assignments/' + previewTask.id;
  expectStatus(await write(secondTeacher, previewAssignment + '/publish', { expectedRevision: previewTask.revision }));
  const previewWork = expectStatus(await write(secondLearner, previewAssignment + '/submissions', {}));
  const previewWorkPath = '/submissions/' + previewWork.id;
  const checkpoint = expectStatus(await write(secondLearner, previewWorkPath + '/draft', { answer: nextAnswer, step: 'review', expectedRevision: 1 }));
  expectStatus(await write(secondLearner, previewWorkPath + '/revisions', { expectedRevision: checkpoint.revision }));
  expectStatus(await write(secondTeacher, previewWorkPath + '/reviews', {
    expectedRevision: 0, submissionRevision: 1, feedback: firstFeedback, points: null,
    rubricScores: [{ criterionId: rubric[0].id, points: 4 }],
  }));
  proof.reviewQueueUrl = classUrl + '?' + new URLSearchParams({ tab: 'review', assignment: previewTask.id, submission: previewWork.id });
  await openServerPage(desktop, proof.reviewQueueUrl, nextAnswer);
  assert.equal(await desktop.getByLabel('Feedback', { exact: true }).inputValue(), firstFeedback);
  assert.equal(await desktop.getByLabel('Observation score', { exact: true }).inputValue(), '4');
  await desktop.screenshot({ path: join(evidence, 'teacher-review-queue.png'), animations: 'disabled' });
  await openServerPage(desktop, learnersUrl, rosterLearner.name);
  await desktop.screenshot({ path: join(evidence, 'teacher-learners.png'), animations: 'disabled' });
  proof.gradedRubricUrl = resumeUrl;
  mark('Learners showed only active scoped enrollments. The review queue admitted submitted work, shared no private draft text and restored the teacher’s feedback from another sign-in.');
  proof.passed = true;
} finally {
  await writeFile(join(evidence, 'result.json'), JSON.stringify(proof, null, 2) + '\n');
  await browser.close();
}
