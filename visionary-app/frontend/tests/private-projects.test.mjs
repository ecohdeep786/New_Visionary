import test from 'node:test';
import assert from 'node:assert/strict';
import { projectCopy } from '../src/lib/projectCopy.js';
import { privateProjects } from '../src/services/privateProjects.js';

const scope = { personId: 'owner', workspaceId: 'work' },
  id = 'prj_01234567-0123-4567-89ab-0123456789ab';
test('the project client binds reads and writes to the active account and workspace', async () => {
  let uid = 'owner',
    active = true,
    other = false;
  const project = {
    projectId: id,
    owner: { uid: 'owner', workspaceId: 'work' },
    title: 'Draft',
    currentRevision: 0,
    status: 'draft',
  };
  const calls = [];
  const client = privateProjects(
    scope,
    () => uid,
    () => active,
    async (path, options) => {
      calls.push({ path, options });
      options.beforeSend();
      if (path.startsWith('/auth/me')) return { id: uid, workspace_features: { private_projects: true } };
      if (path.endsWith('/revisions'))
        return {
          projectId: id,
          revisionNo: 1,
          outcome: 'committed',
          manifest: { contentDigest: 'f'.repeat(64) },
        };
      return {
        items: [other ? { ...project, owner: { uid: 'other', workspaceId: 'work' } } : project],
        next: null,
      };
    },
  );
  assert.equal(await client.available(), true);
  assert.equal((await client.list({ search: 'draft', status: 'draft' })).items[0].projectId, id);
  const command = { commandId: 's1', baseRevision: 0, draft: {} };
  await client.save(id, command);
  assert.equal(calls.at(-1).options.method, 'POST');
  assert.equal(calls.at(-1).options.accountId, 'owner');
  assert.equal(calls.at(-1).options.body, command);
  other = true;
  await assert.rejects(client.list(), /Unverified project/);
  uid = 'other';
  await assert.rejects(client.list(), { status: 409 });
  uid = 'owner';
  active = false;
  await assert.rejects(client.save(id, command), { status: 409 });
  assert.equal(calls.length, 4);
});

test('navigation and recovery actions use the selected project language', () => {
  for (const [locale, script] of [['bn', /\p{Script=Bengali}/u], ['hi', /\p{Script=Devanagari}/u]]) {
    for (const action of ['Back to projects', 'Cancel', 'Project unavailable', 'Keep editing', 'Leave project']) {
      assert.match(projectCopy(locale)(action), script, action);
      assert.equal(projectCopy('en')(action), action);
    }
  }
});
