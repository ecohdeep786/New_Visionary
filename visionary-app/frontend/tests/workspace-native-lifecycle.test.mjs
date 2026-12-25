import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createWorkspaceAppsClient } from '../src/services/workspaceAppsClient.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = path => readFileSync(join(root, path), 'utf8');
const workspaceId = 'workspace-test';
const itemId = '11111111-1111-4111-8111-111111111111';
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[0-9a-f]{4}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const commandBody = body => {
  assert.equal(body.version, 1);
  assert.match(body.commandId, uuid);
  return body;
};

function makeClient() {
  const calls = [];
  const request = async (path, options) => {
    calls.push({ path, options });
    return { path };
  };
  const client = createWorkspaceAppsClient({ getAccountId: () => 'account-test', workspaceId, request });
  return { client, calls };
}

test('Workspace native lifecycle client methods use workspace-scoped paths and idempotent command envelopes', async () => {
  const { client, calls } = makeClient();
  const signal = new AbortController().signal;
  const itemRoot = `/workspaces/${workspaceId}/apps/items/${itemId}`;

  await client.renameItem(itemId, 'Renamed document', signal);
  let call = calls.at(-1);
  assert.equal(call.path, `${itemRoot}/rename`);
  assert.equal(call.options.method, 'POST');
  assert.equal(call.options.signal, signal);
  assert.equal(call.options.accountId, 'account-test');
  assert.equal(typeof call.options.beforeSend, 'function');
  assert.deepEqual(Object.keys(commandBody(call.options.body)).sort(), ['commandId', 'name', 'version']);
  assert.equal(call.options.body.name, 'Renamed document');

  await client.trashItem(itemId, signal);
  call = calls.at(-1);
  assert.equal(call.path, `${itemRoot}/trash`);
  assert.equal(call.options.method, 'POST');
  assert.equal(call.options.signal, signal);
  assert.deepEqual(Object.keys(commandBody(call.options.body)).sort(), ['commandId', 'version']);

  await client.restoreItem(itemId, signal);
  call = calls.at(-1);
  assert.equal(call.path, `${itemRoot}/restore`);
  assert.equal(call.options.method, 'POST');
  assert.deepEqual(Object.keys(commandBody(call.options.body)).sort(), ['commandId', 'version']);

  await client.deleteItemForever(itemId, signal);
  call = calls.at(-1);
  assert.equal(call.path, itemRoot);
  assert.equal(call.options.method, 'DELETE');
  assert.equal(call.options.signal, signal);
  assert.deepEqual(Object.keys(commandBody(call.options.body)).sort(), ['commandId', 'version']);

  await client.emptyTrash('forms', signal);
  call = calls.at(-1);
  assert.equal(call.path, `/workspaces/${workspaceId}/apps/trash?app=forms`);
  assert.equal(call.options.method, 'DELETE');
  assert.equal(call.options.signal, signal);
  assert.deepEqual(Object.keys(commandBody(call.options.body)).sort(), ['commandId', 'version']);

  const commandIds = calls.map(entry => entry.options.body.commandId);
  assert.equal(new Set(commandIds).size, commandIds.length, 'each command call gets a fresh commandId');
});

test('Workspace native appList carries search and trash filters while keeping the normal list shape', async () => {
  const { client, calls } = makeClient();
  const signal = new AbortController().signal;

  const normal = await client.appList('documents', { q: 'plan' }, signal);
  let call = calls.at(-1);
  assert.equal(call.path, `/workspaces/${workspaceId}/apps/documents/items?q=plan`);
  assert.equal(call.options.signal, signal);
  assert.equal(call.options.method, undefined);
  assert.equal(call.options.body, undefined);
  assert.deepEqual(normal, { path: call.path });

  await client.appList('documents', { q: 'plan', trash: 1 }, signal);
  call = calls.at(-1);
  assert.equal(call.path, `/workspaces/${workspaceId}/apps/documents/items?q=plan&trash=1`);
  assert.equal(call.options.signal, signal);
  assert.equal(call.options.method, undefined);

  await client.appList('notes', { trash: true }, signal);
  assert.equal(calls.at(-1).path, `/workspaces/${workspaceId}/apps/notes/items?trash=1`);
  await client.appList('notes', { trash: 0 }, signal);
  assert.equal(calls.at(-1).path, `/workspaces/${workspaceId}/apps/notes/items`);
  await client.appList('forms', {}, signal);
  assert.equal(calls.at(-1).path, `/workspaces/${workspaceId}/apps/forms/items`);
  // The client does not rewrite the server's { app, items } response shape.
  const source = read('src/services/workspaceAppsClient.js');
  assert.match(source, /appList\(app, params = \{\}, signal\)/);
  assert.match(source, /if \(params\.trash === 1 \|\| params\.trash === true \|\| params\.trash === '1' \|\| params\.trash === 'true'\) query\.set\('trash', '1'\);/);
  assert.match(source, /renameItem\(itemId, name, signal\)/);
  assert.match(source, /trashItem\(itemId, signal\)/);
  assert.match(source, /restoreItem\(itemId, signal\)/);
  assert.match(source, /deleteItemForever\(itemId, signal\)/);
  assert.match(source, /emptyTrash\(app, signal\)/);
});

test('Workspace native lifecycle routes are wired on the shared controller, service and authority', () => {
  const controller = read('../backend/upstream/backend/src/workspace-apps/workspace-apps.controller.ts');
  const service = read('../backend/upstream/backend/src/workspace-apps/workspace-native.service.ts');
  const authority = read('../backend/upstream/backend/src/workspace-apps/workspace-apps.authority.ts');
  assert.match(controller, /@Post\('items\/:itemId\/rename'\)[\s\S]*?this\.native\.rename\(await this\.actor\(req, workspace, true\), itemId, input\)/);
  assert.match(controller, /@Post\('items\/:itemId\/trash'\)[\s\S]*?this\.native\.trash\(await this\.actor\(req, workspace, true\), itemId, input\)/);
  assert.match(controller, /@Post\('items\/:itemId\/restore'\)[\s\S]*?this\.native\.restore\(await this\.actor\(req, workspace, true\), itemId, input\)/);
  assert.match(controller, /@Delete\('items\/:itemId'\)[\s\S]*?this\.native\.deleteForever\(await this\.actor\(req, workspace, true\), itemId, input\)/);
  assert.match(controller, /@Delete\('trash'\)[\s\S]*?@Query\(\) query[\s\S]*?this\.native\.emptyTrash\(await this\.actor\(req, workspace, true\), query, input\)/);
  for (const method of ['rename', 'trash', 'restore', 'deleteForever', 'emptyTrash']) {
    assert.match(service, new RegExp(`async ${method}\\(actor: Actor,`), `service exposes ${method}`);
  }
  for (const method of ['nativeRename', 'nativeTrash', 'nativeRestore', 'nativeDeleteForever', 'nativeEmptyTrash']) {
    assert.match(authority, new RegExp(`async ${method}\\(actor: Actor,`), `authority exposes ${method}`);
  }
});
