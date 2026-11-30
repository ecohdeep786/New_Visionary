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

test('version file selection uses the scoped save command and verifies generation strings on history reads', async () => {
  const uploadId='file_01234567-0123-4567-89ab-0123456789ab';
  const file={uploadId,name:'Project notes.txt',size:5,type:'text/plain',objectId:'obj-1',generation:1,
    storageGeneration:'9007199254740993',digest:'1'.repeat(64)};
  const version={projectId:id,revisionNo:1,savedBy:{uid:'owner',workspaceId:'work'},
    payload:{title:'My work',body:'A paragraph.',milestones:[false,false,false],status:'draft'},
    manifest:{contentDigest:'2'.repeat(64),filesDigest:'3'.repeat(64)},files:[file]};
  let posted;
  const client=privateProjects(scope,()=>scope.personId,()=>true,async(path,options)=>{
    if(path.startsWith('/auth/me')) return {id:'owner',workspace_features:{private_projects:true,private_project_uploads:true,private_project_revision_files:true}};
    if(options.method==='POST') {posted=options.body;return {projectId:id,revisionNo:1,outcome:'committed',manifest:version.manifest};}
    return {items:[version],next:null};
  });
  assert.equal(await client.available(),true);
  assert.equal(client.revisionFilesEnabled,true);
  await client.save(id,{commandId:'first',baseRevision:0,draft:version.payload,fileIds:[uploadId]});
  assert.deepEqual(posted.fileIds,[uploadId]);
  assert.equal((await client.history(id)).items[0].files[0].storageGeneration,'9007199254740993');
  file.storageGeneration=Number(file.storageGeneration);
  await assert.rejects(client.history(id),/Unverified project revision/);
  for(const key of ['Files in this version','Include in version']) {
    assert.match(projectCopy('bn')(key),/\p{Script=Bengali}/u);
    assert.match(projectCopy('hi')(key),/\p{Script=Devanagari}/u);
  }
});
