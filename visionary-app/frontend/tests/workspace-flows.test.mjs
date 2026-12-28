import test from 'node:test';
import assert from 'node:assert/strict';
import { firstQuestion, questionAttempt, submitOnEnter } from '../src/lib/firstQuestion.js';
import { guideContinuityCopy } from '../src/lib/guideContinuityCopy.js';
import { projectCopy, projectStatusLabel } from '../src/lib/projectCopy.js';
import { guidePath, guideSelection, resolvedGuideSelection } from '../src/services/guideClient.js';
import { privateProjects } from '../src/services/privateProjects.js';

test('reopening Ask resumes the saved thread, new conversation starts blank', () => {
  const id = crypto.randomUUID();
  const history = { items: [{ id }], view: { revision: 1, position: { conversationId: id, q: 'cells', filter: 'lesson' } } };
  const resume = resolvedGuideSelection(guideSelection(new URLSearchParams()), history);
  assert.equal(resume.id, id);
  const fresh = new URL(guidePath(), 'https://example.org');
  const start = resolvedGuideSelection(guideSelection(fresh.searchParams), history);
  assert.equal(start.id, null);
  assert.equal(start.q, '');
  assert.equal(start.filter, 'all');
  assert.equal(start.resume, false);
});

test('a saved first question stays private on retry and changing lesson starts a new attempt', async () => {
  const lesson = { id: 'A', kind: 'lesson' };
  const draft = questionAttempt(null, 'How many?', false, lesson);
  const retry = questionAttempt(draft, draft.text, false, { ...lesson });
  assert.equal(draft, retry);
  const unchanged = { draft: { text: draft.text, revision: 1 } };
  assert.equal(await firstQuestion({ submit: assert.fail }, retry, unchanged, AbortSignal.timeout(1000)), unchanged);
  for (const changed of [questionAttempt(draft, draft.text, true, lesson),
    questionAttempt(draft, draft.text, false, null), questionAttempt(draft, draft.text, false, { ...lesson, id: 'B' }),
    questionAttempt(draft, draft.text + ' Why?', false, lesson)]) {
    assert.notEqual(changed.commandId, draft.commandId);
    assert.notEqual(changed.conversationId, draft.conversationId);
  }
});

test('phone return, line breaks, repeated keys and input composition never send', () => {
  const enter = { key: 'Enter' };
  assert.ok(submitOnEnter(enter, false));
  assert.ok(submitOnEnter({ ...enter, metaKey: true }, true));
  assert.ok(submitOnEnter({ ...enter, ctrlKey: true }, true));
  assert.ok(!submitOnEnter(enter, true));
  for (const extra of [{ shiftKey: true }, { isComposing: true }, { keyCode: 229 }, { repeat: true }, { key: 'Tab' }]) {
    assert.ok(!submitOnEnter({ ...enter, ...extra }, false));
  }
});

const scope = { personId: 'person', workspaceId: 'biology' };
test('Build combines project title and status with the same cursor and encodes special characters', async () => {
  const after = 'prj_' + crypto.randomUUID();
  const client = privateProjects(scope, () => scope.personId, () => true, async (url, options) => {
    options.beforeSend();
    const request = new URL(url, 'https://example.org');
    assert.equal(request.pathname, '/workspaces/biology/projects');
    assert.deepEqual(Object.fromEntries(request.searchParams), { search: 'R&D + कोशिका', status: 'in-progress', after });
    return { items: [], next: null };
  });
  assert.deepEqual(await client.list({ search: 'R&D + कोशिका', status: 'in-progress', after }), { items: [], next: null });
});

test('a project search response from a previous workspace is rejected', async () => {
  let active = true;
  const client = privateProjects(scope, () => scope.personId, () => active, async () => {
    active = false;
    return { items: [], next: null };
  });
  await assert.rejects(client.list({ search: 'Sketch' }), { status: 409 });
});

test('the shared workspace labels cover Hindi and Bengali', () => {
  for (const language of ['hi', 'bn']) {
    const ask = guideContinuityCopy(language);
    const project = projectCopy(language);
    for (const label of ['Conversation options', 'Back to Ask', 'Use this lesson', 'Explain this in simple terms']) {
      assert.notEqual(ask(label), label);
    }
    for (const label of ['Clear search', 'Find a project', 'Canvas']) assert.notEqual(project(label), label);
    assert.notEqual(projectStatusLabel('in-progress', project), 'In progress');
  }
});
