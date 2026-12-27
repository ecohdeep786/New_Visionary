import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { createServer } from 'vite';
import { classroomClient } from '../src/services/classroomClient.js';
import { useJoinApproval } from '../src/components/dashboard/classJoinRequests.js';

const scope = { personId: 'teacher', workspaceId: 'school', role: 'teacher' };
const classId = crypto.randomUUID();
const envelope = { version: 1, uid: scope.personId, workspaceId: scope.workspaceId, role: scope.role };
const page = id => ({ isSuccess: true, data: { pageParams: [null], pages: [{
  ...envelope, classId, nextAfter: null, items: [{ enrollmentId: id, name: 'Asha', device: 'phone' }],
}] } });

test('review survives an uncertain retry, resets on a new list and requires a fresh decision on conflict', async t => {
  const server = await createServer({
    configFile: false, root: fileURLToPath(new URL('../', import.meta.url)), appType: 'custom',
    server: { middlewareMode: true, hmr: false, ws: false, watch: null }, optimizeDeps: { noDiscovery: true },
    resolve: { alias: { '@': fileURLToPath(new URL('../src', import.meta.url)) } },
    ssr: { external: ['@tanstack/react-query'], resolve: { externalConditions: ['node', 'module-sync'] } },
  });
  t.after(() => server.close());
  const { useClassroomCommand } = await server.ssrLoadModule('/src/hooks/useClassroomCommand.js');
  const queries = { invalidateQueries() {} };
  const first = crypto.randomUUID(), second = crypto.randomUUID();
  const sent = [];
  const client = classroomClient(scope, () => true, () => scope.personId, async (_, { body }) => {
    sent.push(body);
    if (sent.length < 3) throw Object.assign(Error(), { status: 503 });
    if (sent.length === 3) throw Object.assign(Error(), { status: 409, code: 'join_requests_changed' });
    if (sent.length === 4) throw Object.assign(Error(), { status: 400 });
    return { ...envelope, commandId: body.commandId, id: classId, state: 'joined', approved: 1 };
  });
  let action, approval, completed = 0;
  function Harness({ requests }) {
    action = useClassroomCommand();
    approval = useJoinApproval({ scope, classId, client, action, queries, requests, onApproved: () => completed++ });
    return null;
  }
  globalThis.window = Object.assign(new EventTarget(), { HTMLIFrameElement: class {} });
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const root = createRoot(Object.assign(new EventTarget(), { nodeType: 1, tagName: 'DIV', ownerDocument: new EventTarget() }));
  t.after(async () => {
    await act(async () => root.unmount());
    delete globalThis.window;
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  });
  const show = id => act(async () => root.render(createElement(Harness, { requests: page(id) })));
  await show(first);
  await act(approval.submit);
  assert.equal(approval.confirming, true);
  await act(approval.cancel);
  assert.equal(approval.confirming, false);
  await act(approval.submit);
  assert.deepEqual(sent, []);
  await act(approval.submit);
  await show(first);
  await act(approval.submit);
  assert.deepEqual(sent[0].enrollmentIds, [first]);
  assert.deepEqual(sent[1], sent[0]);
  await show(second);
  assert.equal(approval.changed, true);
  assert.equal(approval.confirming, false);
  await act(approval.submit);
  assert.equal(sent.length, 2);
  await act(approval.submit);
  assert.notEqual(sent[2].commandId, sent[0].commandId, 'a different review needs a new command');
  assert.deepEqual(sent[2].enrollmentIds, [second]);
  assert.equal(action.notice, 'Join requests changed. Review the list again.');
  assert.equal(approval.confirming, false);
  assert.equal(completed, 0);
  await act(approval.submit);
  await act(approval.submit);
  assert.notEqual(sent[3].commandId, sent[2].commandId);
  assert.equal(action.notice, 'We couldn’t approve the request. Review the list or contact support.');
  assert.equal(approval.confirming, false);
  assert.equal(completed, 0);
  await act(approval.submit);
  assert.equal(sent.length, 4, 'a rejected review must not resubmit on the next click');
  await act(approval.submit);
  assert.notEqual(sent[4].commandId, sent[3].commandId);
  assert.deepEqual(sent[4].enrollmentIds, [second]);
  assert.equal(completed, 1);
});
