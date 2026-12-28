import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import fixture from '../../backend/tests/contracts/data-02/postgres-fixture.cjs';

const firstHint = 'Write the decimal using a denominator of ten.';
const secondHint = 'Divide both parts by the same factor.';
const adapterVersion = 'practice-test-contract-1';
const additionalPractice = [
  { id: 'practice-half', prompt: 'Which decimal equals one half?', options: ['0.1', '0.2', '0.5'],
    answerIndex: 2, feedback: 'One half is five tenths.' },
  { id: 'practice-tenths', prompt: 'Which decimal shows four tenths?', options: ['0.4', '0.04', '4.0'],
    answerIndex: 0, feedback: 'Four tenths is 0.4.' },
];

export function adaptiveStudyQuestions(first) {
  return [{ ...first, hintLadders: [
    { approach: 'Place value', steps: ['Find the first place to the right of the decimal point.'] },
    { approach: 'Simplify the fraction', steps: [firstHint, secondHint] },
  ] }, ...additionalPractice];
}

function practiceContract(realm) {
  const { CloudRunIntelligenceClient } = fixture.req('./dist/src/guide/cloud-run-intelligence-client.js');
  const { PracticeIntelligence } = fixture.req('./dist/src/learning/practice-guidance.js');
  const intelligence = realm.app.get(PracticeIntelligence);
  let connected = false;
  let malformed = false;
  const calls = [];
  intelligence.client = new CloudRunIntelligenceClient('https://practice-contract.a.run.app',
    async audience => {
      assert.equal(audience, 'https://practice-contract.a.run.app');
      return { Authorization: 'Bearer contract.header.signature' };
    },
    async (url, request) => {
      assert.equal(request.redirect, 'error');
      assert.equal(request.headers.get('Authorization'), 'Bearer contract.header.signature');
      if (url.endsWith('/ml/capabilities')) return Response.json({ version: 1, capabilities: [{ capability: 'practice',
        state: connected ? 'ready' : 'awaiting_model_runtime', adapterVersion: connected ? adapterVersion : null }] });
      assert.ok(connected);
      assert.ok(url.endsWith('/ml/practice'));
      const input = JSON.parse(request.body);
      assert.equal(input.version, 1);
      assert.equal(input.locale, 'en');
      assert.equal(input.category, 'student');
      assert.ok(input.subcategory && input.uid && input.workspaceId && input.topic.id);
      assert.equal(request.headers.get('Idempotency-Key'), input.requestId);
      assert.doesNotMatch(request.body, /answerIndex|answerKeySalt|"key"|"selection"|"feedback"|"options"/);
      calls.push(input);
      return Response.json({ version: 1, requestId: input.requestId, sourceRevision: input.sourceRevision,
        operation: input.operation, adapterVersion, index: input.candidates.at(-1).index,
        ...(malformed && { feedback: 'This field is outside the approved response.' }) });
    });
  return { calls, configure({ online, badReply = false }) {
    connected = online;
    malformed = badReply;
    intelligence.probe = undefined;
  } };
}

export async function verifyAdaptivePractice({ realm, page, login, onboard, identity, phone, desktop,
  me, lesson, api, topicId, title, firstPrompt, read, document, evidence, note }) {
  const contract = practiceContract(realm);
  const scope = new URLSearchParams({ workspaceId: me.workspaceId });
  const queueRoute = '/dashboard/practice';
  const progressRoute = '/dashboard/progress';
  const queueApi = '/api/account/learning/practice?' + scope;
  const tracksApi = '/api/account/learning/practice/tracks?' + scope;
  const mutation = (topic = topicId, action = 'hint') => '/api/account/learning/practice/' + encodeURIComponent(topic) + '/' + action;
  const practiceScope = () => page.getByRole('region', { name: 'Practice tracks' });
  const hint = () => page.getByRole('button', { name: 'Show first hint' });
  const answer = choice => page.getByRole('radio', { name: choice, exact: true });
  const saved = async () => (await read(page, api, me)).body;
  const submit = async choice => {
    await answer(choice).check();
    await page.getByRole('button', { name: 'Check practice answer' }).click();
    await page.getByText(/Your answer is saved\./).waitFor();
  };
  const post = async (viewer, route, body, owner = me) => {
    const csrf = await viewer.request.get(realm.base + '/api/auth/csrf');
    return viewer.request.post(realm.base + route, { data: body, headers: {
      Origin: realm.base, 'X-CSRF-Token': (await csrf.json()).token, 'X-Visionary-Account': owner.personId,
    } });
  };
  const lessonRoute = lesson + '&step=practice';

  await page.goto(realm.base + queueRoute);
  await practiceScope().getByRole('link', { name: new RegExp(title) }).waitFor();
  assert.match(await document(page, queueRoute, 'Practice tracks'), /Not started/);
  assert.ok((await read(page, tracksApi, me)).body.tracks.some(row => row.topicId !== topicId && row.state === 'not_started'));
  await page.goto(realm.base + lessonRoute);
  await hint().waitFor();
  await page.getByText('Guided hints are unavailable while the practice runtime is disconnected.').waitFor();
  assert.equal(await hint().isDisabled(), true);
  assert.equal((await saved()).practice.question.prompt, firstPrompt);

  contract.configure({ online: true, badReply: true });
  await page.reload();
  const before = await saved();
  await hint().click();
  await page.getByText('The hint could not be checked. Try again when connected.').waitFor();
  assert.equal((await saved()).resume.revision, before.resume.revision);
  assert.deepEqual((await saved()).practice.guidance.steps, []);

  contract.configure({ online: true });
  await answer('1/20').check();
  await page.getByRole('button', { name: 'Check practice answer' }).waitFor();
  const request = page.waitForRequest(req => req.method() === 'POST' && req.url().endsWith(mutation()));
  await hint().click();
  await page.getByText(firstHint, { exact: true }).waitFor();
  const original = (await request).postDataJSON();
  const confirmed = await saved();
  assert.equal(confirmed.resume.practice.selection, 2);
  assert.deepEqual(confirmed.practice.guidance.steps, [firstHint]);
  const replay = await post(page, mutation(), original);
  assert.equal(replay.status(), 200);
  assert.equal((await replay.json()).replayed, true);
  assert.equal(contract.calls.filter(call => call.operation === 'hint').length, 2);
  const stale = await post(page, mutation(), { ...original, checkpoint: { ...original.checkpoint, commandId: randomUUID() } });
  assert.equal(stale.status(), 409);
  const foreignTopic = await post(page, mutation('unrelated-topic'), original);
  assert.equal(foreignTopic.status(), 404);
  await page.context().close();

  page = await login(identity, phone);
  await page.goto(realm.base + lessonRoute);
  await page.getByText(firstHint, { exact: true }).waitFor();
  assert.equal(await answer('1/20').isChecked(), true);
  const restored = await document(page, lessonRoute, firstHint);
  assert.doesNotMatch(restored, new RegExp(secondHint.replace('.', '\\.')));
  await page.screenshot({ path: join(evidence, 'practice-hint-phone.png') });
  contract.configure({ online: false });
  await page.getByRole('button', { name: 'Show next hint' }).click();
  await page.getByText(secondHint, { exact: true }).waitFor();
  assert.equal(contract.calls.filter(call => call.operation === 'hint').length, 2);
  note('A phone sign-in restored the approved hint and unsubmitted radio selection from SSR. The next saved hint opened during a model outage.');

  await page.getByRole('button', { name: 'Check practice answer' }).click();
  await page.getByText('That answer was incorrect. Your answer is saved.').waitFor();
  contract.configure({ online: true });
  await page.getByRole('button', { name: 'Next question' }).click();
  await page.getByRole('group', { name: additionalPractice[1].prompt }).waitFor();
  assert.deepEqual(contract.calls.at(-1).evidence, [{ questionId: 'practice-decimal', passed: false }]);
  assert.equal((await saved()).practice.round, 1);
  await page.context().close();

  page = await login(identity, desktop);
  await page.goto(realm.base + lessonRoute);
  await document(page, lessonRoute, additionalPractice[1].prompt);
  await submit('0.4');
  await page.getByRole('button', { name: 'Next question' }).click();
  await page.getByRole('group', { name: additionalPractice[0].prompt }).waitFor();
  await submit('0.5');
  await page.getByRole('button', { name: 'Finish practice' }).click();
  await page.getByRole('button', { name: 'Start review' }).waitFor();
  assert.ok((await read(page, queueApi, me)).body.items.some(item => item.practice?.reviewDueAt));
  const tracks = (await read(page, tracksApi, me)).body.tracks;
  const reviewEvidence = tracks.find(row => row.topicId === topicId);
  assert.equal(reviewEvidence.state, 'needs_review');
  assert.deepEqual(reviewEvidence.evidence.map(row => row.questionId), ['practice-decimal', 'practice-tenths', 'practice-half']);
  assert.deepEqual(reviewEvidence.evidence.map(row => row.passed), [false, true, true]);
  note('The model selected an unused reviewed question from server evidence. The selected order survived a new sign-in, and grading scheduled a due review.');

  await page.goto(realm.base + progressRoute);
  const html = await document(page, progressRoute, '2 of 3 recent answers correct');
  assert.match(html, /Needs review/);
  await page.screenshot({ path: join(evidence, 'practice-progress-desktop.png') });
  const foreign = { email: randomUUID() + '@example.test', password: 'Study-' + randomBytes(16).toString('hex') };
  await realm.admin.createUser({ ...foreign, emailVerified: true });
  const other = await login(foreign, phone);
  const another = await onboard(other);
  const denied = await post(other, mutation(), { ...original, checkpoint: { ...original.checkpoint,
    workspaceId: another.workspaceId, commandId: randomUUID() } }, another);
  assert.equal(denied.status(), 404);
  const otherTracks = (await read(other, '/api/account/learning/practice/tracks?' + new URLSearchParams({ workspaceId: another.workspaceId }), another)).body;
  assert.equal(otherTracks.tracks.find(row => row.topicId === topicId).state, 'not_started');
  await other.context().close();

  contract.configure({ online: false });
  await page.goto(realm.base + lessonRoute);
  await page.getByRole('button', { name: 'Start review' }).click();
  await page.getByRole('group', { name: firstPrompt }).waitFor();
  const renewed = await saved();
  assert.equal(renewed.practice.round, 0);
  assert.equal(renewed.practice.selection, undefined);
  assert.deepEqual(renewed.practiceEvidence, []);
  const retained = (await read(page, tracksApi, me)).body.tracks.find(row => row.topicId === topicId);
  assert.equal(retained.state, 'in_progress');
  assert.deepEqual(retained.evidence, reviewEvidence.evidence);
  await page.goto(realm.base + queueRoute);
  // A resumed review already in the due list has just one continuation.
  const queue = await document(page, queueRoute, 'Practice tracks');
  assert.match(queue, /Question 1 of 3/);
  const current = page.locator('.v-practice-panel, .v-practice-tracks').getByRole('link', { name: new RegExp(title) });
  await current.waitFor();
  assert.equal(await current.count(), 1);
  assert.equal(await current.getAttribute('href'), lessonRoute);
  await page.screenshot({ path: join(evidence, 'practice-tracks-desktop.png') });
  note('A due review reopened with the deterministic order when the model was offline. Previous results remained visible in Progress and private to the owner.');
  return page;
}
