import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { liveIdentity, loginViaUi } from './qa-session.mjs';

const base = process.env.VISIONARY_UPDATES_QA_ORIGIN || 'http://127.0.0.1:5203';
const origin = new URL(base);
assert.ok(origin.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(origin.hostname) && origin.origin === base,
  'Use the disposable loopback application preview.');
const evidence = process.argv[2];
assert.ok(evidence, 'Provide an evidence directory.');
const teacher = { email: process.env.VISIONARY_CLASSROOM_QA_TEACHER_EMAIL, password: process.env.VISIONARY_CLASSROOM_QA_TEACHER_PASSWORD };
const learner = { email: process.env.VISIONARY_CLASSROOM_QA_LEARNER_EMAIL, password: process.env.VISIONARY_CLASSROOM_QA_LEARNER_PASSWORD };
for (const account of [teacher, learner]) assert.ok(account.email?.endsWith('@example.test') && account.password, 'Use disposable identities.');
assert.notEqual(learner.email, teacher.email);
const commit = process.env.VISIONARY_UPDATES_QA_COMMIT;
const proof = { environment: 'Signed-in SSR preview, Firebase emulators, disposable PostgreSQL', commit: commit ?? null,
  assertions: [], passed: false };
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--no-proxy-server'] });
const heading = (page, name) => page.getByRole('heading', { name, exact: true });
const button = (page, name) => page.getByRole('button', { name, exact: true });
const link = (page, name) => page.getByRole('link', { name, exact: true });
const record = label => { proof.assertions.push(label); console.log(label); };
const command = values => ({ version: 1, commandId: randomUUID(), ...values });
const notices = '/api/account/notifications';
const support = '/api/account/support';

async function device(account, viewport = { width: 1440, height: 940 }) {
  const page = await browser.newPage({ viewport });
  page.on('pageerror', failure => console.error('Browser error:', failure.message));
  await loginViaUi(page, base, account);
  const me = await liveIdentity(page);
  assert.ok(me?.personId && me.workspaceId);
  assert.equal(me.role, account === teacher ? 'teacher' : 'student');
  return { page, me };
}

async function api(device, path, data, status = 200) {
  const { page, me } = device;
  const headers = { Accept: 'application/json', 'X-Visionary-Account': me.personId };
  let response;
  if (data === undefined) response = await page.request.get(base + path, { headers });
  else {
    const csrf = await (await page.request.get(base + '/api/auth/csrf')).json();
    response = await page.request.post(base + path, { headers: { ...headers, 'X-CSRF-Token': csrf.token, Origin: base }, data });
  }
  const result = await response.json();
  assert.equal(response.status(), status, path + ' ' + JSON.stringify(result.code ?? result.message ?? ''));
  if (status === 200) assert.match(response.headers()['cache-control'], /no-store/);
  return result;
}

const classroom = (device, path, data) => api(device, '/api/workspaces/' + device.me.workspaceId + path, data);
async function serverPage(device, path, expected) {
  const response = await device.page.goto(base + path, { waitUntil: 'domcontentloaded' });
  assert.equal(response.status(), 200, path);
  assert.match(response.headers()['cache-control'], /no-store/);
  if (commit) assert.ok(Object.values(response.headers()).includes(commit), 'Preview must serve the claimed application revision.');
  const html = (await response.text()).replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
  assert.ok(html.includes(expected), 'Expected rendered page content for ' + path);
  return html;
}
const posted = (page, path) => page.waitForResponse(response =>
  response.url() === base + path && response.request().method() === 'POST');

try {
  await mkdir(evidence, { recursive: true });
  const first = await device(teacher);
  const pupil = await device(learner);
  const { page: tp } = first;
  const { page: lp } = pupil;
  const suffix = randomUUID().slice(0, 6);
  const title = 'Observation notes ' + suffix;
  const initial = await api(first, notices + '/summary');
  const classId = (await classroom(first, '/classes', command({ name: 'Field study ' + suffix, subject: 'Science' }))).id;
  const { classroom: cls } = await classroom(first, '/classes/' + classId);
  await classroom(pupil, '/classes/join', command({ code: cls.joinCode }));
  const assignment = await classroom(first, '/classes/' + classId + '/assignments', command({
    title, maxPoints: 10, instructions: 'Use one observation to support your explanation.',
  }));
  await classroom(first, '/assignments/' + assignment.id + '/publish', command({ expectedRevision: assignment.revision }));
  const work = await classroom(pupil, '/assignments/' + assignment.id + '/submissions', command());
  const submissionPath = '/submissions/' + work.id;
  const answer = 'I recorded the change in the amount of daylight.';
  const draft = await classroom(pupil, submissionPath + '/draft', command({ expectedRevision: 1, answer, step: 'respond' }));
  const submit = command({ expectedRevision: draft.revision });
  const result = await classroom(pupil, submissionPath + '/revisions', submit);
  assert.deepEqual(await classroom(pupil, submissionPath + '/revisions', submit), result);
  const inbox = await api(first, notices + '?filter=all');
  const matching = inbox.items.filter(item => item.assignmentTitle === title);
  assert.equal(matching.length, 1);
  assert.equal(inbox.unread, initial.unread + 1);
  const [notice] = matching;
  assert.equal(notice.kind, 'classwork_submitted');
  assert.equal(notice.readAt, null);
  assert.ok(!JSON.stringify(notice).includes(answer));
  await api(pupil, notices + '/' + notice.id + '/read', command(), 404);
  assert.ok(!(await api(pupil, notices + '?filter=all')).items.some(item => item.id === notice.id));
  await serverPage(first, '/dashboard/notifications?filter=all', title);
  await tp.getByRole('link', { name: 'Notifications · ' + inbox.unread + ' unread', exact: true }).waitFor();
  record('An actual submission created one unread teacher notification in SSR, with learner response text and other-account access excluded.');

  const second = await device(teacher, { width: 400, height: 820 });
  await serverPage(second, '/dashboard/notifications?filter=all', title);
  const open = link(tp, 'Open assignment · ' + title);
  assert.equal(await open.getAttribute('href'), notice.href);
  await open.click();
  await tp.waitForURL(base + notice.href);
  assert.equal(new URL(tp.url()).searchParams.get('submission'), work.id);
  const otherRow = second.page.getByRole('listitem').filter({ has: heading(second.page, title) });
  await otherRow.getByText('Assignment submitted', { exact: true }).waitFor({ timeout: 20000 });
  assert.equal((await api(second, notices + '/summary')).unread, initial.unread);
  const setFilter = posted(second.page, notices + '/position');
  await link(second.page, 'Unread').click();
  assert.equal((await setFilter).status(), 200);
  await serverPage(first, '/dashboard/notifications', 'Notification inbox');
  assert.equal(await link(tp, 'Unread').getAttribute('aria-current'), 'page');
  record('Opening the exact submission cleared its unread state in a second session. The inbox filter also resumed on that account.');

  const review = await classroom(first, submissionPath + '/reviews', command({ expectedRevision: 0, submissionRevision: 1,
    feedback: 'Use a measurement to make the observation more specific.', points: null }));
  await classroom(first, submissionPath + '/return', command({ expectedRevision: review.revision, submissionRevision: 1 }));
  const learnerNotice = (await api(pupil, notices + '?filter=all')).items.find(item => item.assignmentTitle === title);
  assert.equal(learnerNotice?.kind, 'classwork_returned');
  assert.equal(new URL(learnerNotice.href, base).searchParams.get('step'), 'revise');
  await serverPage(pupil, '/dashboard/notifications?filter=all', 'Assignment returned');
  const bulk = posted(lp, notices + '/read-all');
  await button(lp, 'Mark all as read').click();
  assert.equal((await bulk).status(), 200);
  assert.equal((await api(pupil, notices + '/summary')).unread, 0);
  record('A returned assignment notified its learner, linked to revision and cleared through the bulk-read action.');

  const subject = 'Verify saved workspace activity ' + suffix;
  const requestBody = 'I reopened the same learning activity from a second browser session.';
  const replyBody = 'The saved learning activity is now visible in both sessions.';
  const intake = support + '/intake?workspaceId=' + encodeURIComponent(pupil.me.workspaceId);
  await serverPage(pupil, '/dashboard/support?new=1', 'Create case');
  await lp.getByRole('combobox', { name: 'Category', exact: true }).selectOption('workspace');
  await lp.getByLabel('Subject', { exact: true }).fill(subject);
  const description = lp.getByRole('textbox', { name: 'Describe what happened', exact: true });
  await description.fill(requestBody);
  await description.press('Control+Home');
  for (let index = 0; index < 10; index++) await description.press('Shift+ArrowRight');
  await lp.getByText('Saved to your account', { exact: true }).waitFor();
  const confirmed = (await api(pupil, intake)).intake;
  assert.equal(confirmed.value.category, 'workspace');
  assert.equal(confirmed.value.subject, subject);
  assert.equal(confirmed.value.body, requestBody);
  assert.deepEqual(confirmed.value.editor, { field: 'body', start: 0, end: 10, direction: 'forward', scrollTop: 0 });
  await api(first, intake, undefined, 404);
  await api(pupil, support + '/intake', command({ workspaceId: pupil.me.workspaceId, expectedRevision: confirmed.revision - 1,
    value: { ...confirmed.value, subject: 'A stale copy' } }), 409);
  await lp.screenshot({ path: join(evidence, 'support-intake-desktop.png'), animations: 'disabled' });

  const learnerSecond = await device(learner, { width: 390, height: 844 });
  const { page: mobile } = learnerSecond;
  const intakeHtml = await serverPage(learnerSecond, '/dashboard/support', subject);
  assert.ok(intakeHtml.includes(requestBody));
  assert.equal(await mobile.getByRole('combobox', { name: 'Category', exact: true }).inputValue(), 'workspace');
  const restoredDescription = mobile.getByRole('textbox', { name: 'Describe what happened', exact: true });
  assert.equal(await restoredDescription.inputValue(), requestBody);
  await mobile.waitForFunction(() => {
    const field = document.querySelector('textarea[name="body"]');
    return field && !field.disabled && field.selectionStart === 0 && field.selectionEnd === 10 && field.selectionDirection === 'forward';
  });
  await mobile.screenshot({ path: join(evidence, 'support-intake-mobile.png'), animations: 'disabled' });
  record('A separate sign-in restored the unsent subject, category, message and selection in Support. The API rejected a foreign workspace and a stale revision.');

  let accepted;
  await mobile.route(base + support + '/cases', async route => {
    const response = await route.fetch();
    assert.equal(response.status(), 200);
    accepted = { command: route.request().postDataJSON(), receipt: await response.json(), requestId: response.headers()['x-request-id'] };
    await route.abort();
  });
  await button(mobile, 'Create case').click();
  await button(mobile, 'Retry creating case').waitFor();
  assert.ok(accepted);
  assert.match(accepted.requestId, /^[a-f0-9-]{36}$/);
  assert.deepEqual(Object.keys(accepted.command).sort(), ['commandId', 'expectedRevision', 'version', 'workspaceId']);
  assert.equal(accepted.command.expectedRevision, confirmed.revision);
  await mobile.unroute(base + support + '/cases');
  const created = posted(mobile, support + '/cases');
  await button(mobile, 'Retry creating case').click();
  const response = await created;
  assert.equal(response.status(), 200);
  assert.notEqual((await response.allHeaders())['x-request-id'], accepted.requestId);
  assert.deepEqual(response.request().postDataJSON(), accepted.command);
  assert.deepEqual(await response.json(), accepted.receipt);
  const { id } = accepted.receipt;
  await heading(mobile, subject).waitFor();
  assert.equal((await api(pupil, intake)).intake.value.subject, '');
  assert.deepEqual((await api(pupil, support + '/cases')).items.filter(item => item.subject === subject).map(item => item.id), [id]);
  record('The case creation replay returned the same case after a lost response and the committed transaction cleared the intake.');

  const caseApi = support + '/cases/' + id;
  const casePath = '/dashboard/support?case=' + id;
  await serverPage(pupil, casePath, subject);
  const reply = lp.getByRole('textbox', { name: 'Reply', exact: true });
  const savedDraft = posted(lp, caseApi + '/draft');
  await reply.fill(replyBody);
  await reply.press('Home');
  assert.equal((await savedDraft).status(), 200);
  await button(lp, 'Send reply').waitFor({ state: 'visible' });
  await lp.getByText('Saved to your account', { exact: true }).waitFor();
  await lp.waitForFunction(async selected => {
    const profile = await (await fetch('/api/auth/me?passive=1')).json();
    const list = await (await fetch('/api/account/support/cases', { headers: { 'X-Visionary-Account': profile.id } })).json();
    return list.saved?.position?.caseId === selected;
  }, id);
  const html = await serverPage(learnerSecond, '/dashboard/support', replyBody);
  assert.ok(html.includes(requestBody));
  const otherReply = learnerSecond.page.getByRole('textbox', { name: 'Reply', exact: true });
  assert.equal(await otherReply.inputValue(), replyBody);
  assert.equal(await otherReply.evaluate(node => node.selectionStart), 0);
  const thread = await api(learnerSecond, caseApi);
  assert.equal(thread.case.workspaceId, pupil.me.workspaceId);
  assert.match(thread.case.requestId, /^[a-f0-9-]{36}$/);
  assert.equal(thread.case.requestId, accepted.requestId);
  const conflict = await api(learnerSecond, caseApi + '/draft', command({
    expectedRevision: thread.draft.revision - 1, text: 'An older edit', selectionStart: 0, selectionEnd: 0, scrollTop: 0,
  }), 409);
  assert.equal(conflict.code, 'revision_conflict');
  assert.equal((await api(pupil, caseApi + '/draft')).draft.value.text, replyBody);
  await api(first, caseApi, undefined, 404);
  await api(first, caseApi + '/draft', undefined, 404);
  await classroom(first, '/classes/' + classId); // Confirm this authenticated teacher remains active.
  record('A fresh session restored the owner’s selected case, reply and caret from SSR. Other-account access and stale edits were denied.');

  const sent = posted(lp, caseApi + '/messages');
  await button(lp, 'Send reply').click();
  const sendResponse = await sent;
  assert.equal(sendResponse.status(), 200);
  const sendReceipt = await sendResponse.json();
  assert.deepEqual(await api(learnerSecond, caseApi + '/messages', sendResponse.request().postDataJSON()), sendReceipt);
  assert.equal((await api(learnerSecond, caseApi + '/draft')).draft.value.text, '');
  const ordered = (await api(learnerSecond, caseApi)).items.map(message => [message.sequence, message.body]);
  assert.deepEqual(ordered, [[1, requestBody], [2, replyBody]]);
  await serverPage(learnerSecond, casePath, replyBody);
  const closing = posted(lp, caseApi + '/close');
  await button(lp, 'Close case').click();
  await lp.getByRole('dialog', { name: 'Close this case?', exact: true }).getByRole('button', { name: 'Close case', exact: true }).click();
  assert.equal((await closing).status(), 200);
  assert.ok((await api(learnerSecond, caseApi)).case.closedAt);
  const stale = await api(learnerSecond, caseApi + '/draft', command({
    expectedRevision: sendReceipt.revision, text: 'A new reply', selectionStart: 0, selectionEnd: 0, scrollTop: 0,
  }), 409);
  assert.equal(stale.code, 'support_case_closed');
  record('A replayed reply command kept exactly two ordered messages. The confirmed close and write restriction applied in both sessions.');
  proof.preview = { teacherInbox: '/dashboard/notifications?filter=all', learnerCase: casePath };
  proof.passed = true;
} finally {
  await writeFile(join(evidence, 'account-updates-proof.json'), JSON.stringify(proof, null, 2) + '\n');
  await browser.close();
}
