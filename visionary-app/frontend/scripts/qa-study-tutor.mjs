import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import fixture from '../../backend/tests/contracts/data-02/postgres-fixture.cjs';

const adapterVersion = 'tutor-test-contract-1';
const question = 'Why can three quarters also be written as seventy-five hundredths?';
const stepTitle = 'Compare the same amount';
const doubtTitle = 'Multiply both parts by 25';
const description = 'Four equal blocks in a row represent quarters.';
const blocks = (count, highlighted) => Array.from({ length: count }, (_, index) => ({
  id: 'part-' + String(index + 1), shape: 'box', center: [index - (count - 1) / 2, 0, 0], size: [0.85, 0.85, 0.85],
  color: index < highlighted ? 'blue' : 'gray',
}));
const scene = {
  description, nodes: blocks(4, 3), camera: { yaw: 24, pitch: 18, zoom: 115 },
  hotspots: [{ id: 'first', nodeId: 'part-1', label: 'A quarter', text: 'One of the four equal parts.' }],
};
const explained = [
  { title: 'Make four equal parts', text: 'Each block is one of four equal parts of the whole.', scene },
  { title: stepTitle, text: 'Three blue blocks show three quarters of the whole.', scene },
];

async function waitFor(read, predicate) {
  for (let attempt = 0; attempt < 60; attempt++) {
    const reply = await read();
    if (reply.status === 200 && predicate(reply.body)) return reply.body;
    await delay(250);
  }
  throw new Error('The tutor revision was not confirmed.');
}

async function attemptCheckpoint(page, realm, me, sessionId, saved) {
  const csrf = await page.request.get(realm.base + '/api/auth/csrf');
  assert.equal(csrf.status(), 200);
  return page.request.post(realm.base + '/api/account/learning/sessions/' + sessionId + '/resume/checkpoints', {
    headers: { Origin: realm.base, 'X-CSRF-Token': (await csrf.json()).token, 'X-Visionary-Account': me.personId },
    data: { version: 1, commandId: randomUUID(), workspaceId: me.workspaceId, expectedRevision: saved.resume.revision,
      expectedTeachingRevision: saved.session.revision, sourceVersion: saved.session.concept.sourceVersion,
      criteriaVersion: saved.session.concept.criteriaVersion, step: 'review', position: { anchor: 'lesson-view', offset: 0 } },
  });
}

export function studyTutorContract(realm) {
  const { req } = fixture;
  const { FirebaseProductService } = req('./dist/src/auth/firebase-product/firebase-product.service.js');
  const { LearningWorkspaceAccess } = req('./dist/src/learning/learning-workspace-access.js');
  const { PublishedLessonSource } = req('./dist/src/learning/published-lesson.source.js');
  const { TutorWorker } = req('./dist/src/learning/tutor-worker.js');
  const { TutorIntelligenceAdapter } = req('./dist/src/learning/tutor-intelligence-adapter.js');
  const accounts = realm.app.get(FirebaseProductService);
  const workspace = realm.app.get(LearningWorkspaceAccess);
  const catalogue = realm.app.get(PublishedLessonSource);
  let requests = 0;
  let failDoubt = false;
  const doubtRequests = [];
  const adapter = new TutorIntelligenceAdapter('https://tutor-contract.a.run.app',
    async origin => {
      assert.equal(origin, 'https://tutor-contract.a.run.app');
      return { Authorization: 'Bearer contract.header.signature' };
    },
    async (url, request) => {
      assert.equal(request.redirect, 'error');
      assert.ok(request.headers.has('Authorization'));
      if (url.endsWith('/ml/capabilities')) {
        return Response.json({ version: 1, capabilities: [{ capability: 'tutor', state: 'ready', adapterVersion }] });
      }
      assert.ok(url.endsWith('/ml/tutor'));
      const input = JSON.parse(request.body);
      assert.equal(input.category, 'student');
      assert.ok(input.subcategory);
      assert.equal(input.locale, 'en');
      assert.equal(input.position.stage, 'explain');
      assert.equal(request.headers.get('Idempotency-Key'), input.requestId);
      assert.doesNotMatch(request.body, /answerIndex|answerKeySalt|Which ratio equals/);
      requests++;
      if (input.kind === 'doubt') {
        assert.equal(input.question, question);
        assert.equal(input.position.stepTitle, stepTitle);
        doubtRequests.push(input);
        if (failDoubt) {
          failDoubt = false;
          return Response.json({
            version: 1, requestId: input.requestId, sourceRevision: input.sourceRevision, adapterVersion,
            outcome: 'abstained', sequence: null,
          });
        }
      }
      return Response.json({
        version: 1, requestId: input.requestId, sourceRevision: input.sourceRevision, adapterVersion, outcome: 'answered',
        sequence: { locale: input.locale, steps: input.kind === 'explanation' ? explained : [
          { title: doubtTitle, text: 'Multiply 3 and 4 by 25. The equal fraction is 75/100.', scene },
        ] },
      });
    });
  const worker = () => new TutorWorker(accounts.getDatabase(), adapter, async ({ input, pin }) => {
    if (await workspace.currentScope(input.uid, input.workspaceId) !== 'personal') return false;
    await catalogue.confirm(input.uid, input.workspaceId, pin);
    return true;
  });
  return { worker, adapterVersion, requests: () => requests, doubtRequests, failNextDoubt: () => { failDoubt = true; } };
}

export async function verifyStudyTutor({ realm, first, login, identity, phone, me, lesson, api, read, document, note, evidence }) {
  const openDoubt = page => page.getByRole('button', { name: 'Ask a doubt', exact: true });
  const returnToLesson = page => page.getByRole('button', { name: 'Return to lesson' });
  const field = page => page.getByRole('textbox', { name: 'Your question' });
  const contract = studyTutorContract(realm);
  await first.getByText('Live explanations are unavailable until the teaching runtime is connected.', { exact: true }).waitFor();
  await openDoubt(first).click();
  await field(first).fill(question);
  await waitFor(() => read(first, api, me), body => body.tutor?.doubt.question === question);
  assert.equal(await first.getByRole('button', { name: 'Send to tutor' }).count(), 0);
  await first.context().close();

  const learner = await login(identity, phone);
  await learner.goto(realm.base + lesson);
  await field(learner).waitFor();
  assert.equal(await field(learner).inputValue(), question);
  const paused = (await read(learner, api, me)).body;
  const conflict = await attemptCheckpoint(learner, realm, me, paused.session.sessionId, paused);
  assert.equal(conflict.status(), 409);
  assert.equal((await conflict.json()).code, 'lesson_paused_for_doubt');
  await document(learner, lesson, question);
  note('A fresh sign-in received the saved doubt while the runtime was disconnected. The server held the original lesson position.');

  const worker = contract.worker();
  assert.equal(await worker.probe(), adapterVersion);
  await returnToLesson(learner).click();
  await learner.reload();
  await waitFor(() => read(learner, api, me), body => body.tutor?.explanation?.status === 'queued');
  const claims = await Promise.all([worker.runOne(adapterVersion), contract.worker().runOne(adapterVersion)]);
  assert.equal(claims.filter(Boolean).length, 1);
  assert.equal(contract.requests(), 1);
  await learner.getByRole('img', { name: description }).waitFor();
  await learner.getByRole('button', { name: 'Next step', exact: true }).click();
  await waitFor(() => read(learner, api, me), body => body.tutor?.explanation.cursor.step === 1);
  await learner.getByRole('slider', { name: 'Rotate', exact: true }).press('End');
  await waitFor(() => read(learner, api, me), body => body.tutor?.explanation.cursor.camera?.yaw === 360);
  await learner.getByRole('button', { name: 'A quarter', exact: true }).click();
  const original = await waitFor(() => read(learner, api, me), body => body.tutor?.explanation.cursor.hotspot === 'first');
  await learner.screenshot({ path: join(evidence, 'tutor-model-phone.png') });

  await openDoubt(learner).click();
  await field(learner).waitFor();
  assert.equal(await field(learner).inputValue(), question);
  await learner.getByRole('button', { name: 'Send to tutor', exact: true }).click();
  await waitFor(() => read(learner, api, me), body => body.tutor?.doubt.run?.status === 'queued');
  await learner.context().close();

  const restored = await login(identity, { width: 1120, height: 900 });
  await restored.goto(realm.base + lesson);
  await restored.getByText('Your question is queued.', { exact: true }).waitFor();
  await document(restored, lesson, question);
  assert.equal(await contract.worker().runOne(adapterVersion), true);
  assert.equal(contract.requests(), 2);
  await restored.getByRole('heading', { name: doubtTitle }).waitFor();
  await restored.screenshot({ path: join(evidence, 'tutor-doubt-desktop.png') });
  await returnToLesson(restored).click();
  await restored.getByRole('heading', { name: stepTitle }).waitFor();
  const resumed = (await read(restored, api, me)).body;
  assert.deepEqual(resumed.tutor.explanation.cursor, original.tutor.explanation.cursor);
  assert.equal(await restored.getByRole('slider', { name: 'Rotate', exact: true }).inputValue(), '360');
  assert.equal(await restored.getByRole('button', { name: 'A quarter', exact: true }).getAttribute('aria-pressed'), 'true');
  assert.match(await document(restored, lesson, stepTitle), /value="360"/);
  assert.ok(await restored.evaluate(() => document.querySelector('main').scrollWidth <= document.querySelector('main').clientWidth + 1));
  note('Independent sign-ins restored the pending question, completed its reply through the worker, then returned to the original 3D step, camera and hotspot.');

  await restored.setViewportSize({ width: 1120, height: 520 });
  const source = restored.locator('details[data-lesson-anchor="lesson-source"]');
  await source.locator('summary').click();
  const opened = await waitFor(() => read(restored, api, me), body => body.resume?.position.disclosure === 'source-reading');
  await restored.locator('[data-lesson-anchor="source-paragraph-0"]').evaluate(element => {
    const viewport = element.closest('main');
    viewport.scrollTop += element.getBoundingClientRect().top - viewport.getBoundingClientRect().top - viewport.clientTop + 4;
  });
  const reading = await waitFor(() => read(restored, api, me), body => body.resume?.revision > opened.resume.revision &&
    body.resume.position.disclosure === 'source-reading' && body.resume.position.readingAnchor?.target !== 'lesson-start' &&
    Boolean(body.resume.position.readingAnchor));
  const anchor = reading.resume.position.readingAnchor;
  const small = await login(identity, phone);
  const initial = await document(small, lesson, 'Source and reading');
  assert.match(initial, /<details[^>]+data-lesson-anchor="lesson-source"[^>]+open=""/);
  await small.goto(realm.base + lesson);
  const verifyPlace = () => small.waitForFunction(({ target, progress }) => {
    const element = Array.from(document.querySelectorAll('[data-lesson-anchor]')).find(node => node.dataset.lessonAnchor === target);
    const viewport = element?.closest('main');
    if (!viewport || !element.getClientRects().length) return false;
    const bounds = element.getBoundingClientRect();
    const intended = viewport.scrollTop + bounds.top - viewport.getBoundingClientRect().top - viewport.clientTop + bounds.height * progress / 10000;
    const attainable = Math.max(0, Math.min(viewport.scrollHeight - viewport.clientHeight, intended));
    return Math.abs(viewport.scrollTop - attainable) <= 3;
  }, anchor);
  await verifyPlace();
  await small.setViewportSize({ width: 680, height: 540 });
  await verifyPlace();
  const saved = (await read(small, api, me)).body;
  assert.deepEqual(saved.resume.position.readingAnchor, anchor);
  assert.deepEqual(saved.tutor.explanation.cursor, original.tutor.explanation.cursor);
  await small.screenshot({ path: join(evidence, 'tutor-source-resumed.png') });
  await small.context().close();
  await restored.setViewportSize({ width: 1120, height: 900 });
  note('The learner’s opened source panel and semantic reading position restored in a fresh sign-in and after a viewport change.');
  return restored;
}
