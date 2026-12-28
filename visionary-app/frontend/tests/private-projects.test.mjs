import test from 'node:test';
import assert from 'node:assert/strict';
import { projectCopy, projectStatusLabel } from '../src/lib/projectCopy.js';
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


test('private downloads check the exact bytes and account before handing a file to the browser', async () => {
  const { createAuthTransport } = await import('../src/api/firebase/authTransport.js');
  const { createHash } = await import('node:crypto');
  const uploadId = 'file_01234567-0123-4567-89ab-0123456789ab';
  const file = {uploadId, name:'পরীক্ষা.txt', type:'text/plain', size:5, digest:createHash('sha256').update('hello').digest('hex')};
  let uid = scope.personId, value = 'hello', length = '5', status = 200, switchAfter = false, type = 'application/octet-stream';
  const policy = 'owner:v2.1';
  let available = true;
  const confirmations = new Set();
  const transport = createAuthTransport({basePath:'/api', fetchImpl: async (url, init) => {
    if (url === '/api/auth/csrf') return Response.json({ token: 'test-csrf' });
    assert.equal(init.headers['X-Visionary-Account'], scope.personId);
    assert.equal(init.cache, 'no-store');
    if (url.startsWith('/api/auth/me')) return Response.json({id:uid,workspace_features:{
      private_projects:true, private_project_uploads:true, private_project_downloads:available, private_project_download_policy:policy
    }});
    assert.equal(url, '/api/workspaces/work/projects/' + id + '/revisions/8/files/' + uploadId);
    assert.equal(init.method, 'POST');
    assert.equal(init.headers['X-CSRF-Token'], 'test-csrf');
    const body = JSON.parse(init.body);
    assert.match(body.confirmationId, /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
    assert.deepEqual(body, { policy, confirmationId: body.confirmationId, confirmed: true });
    assert.ok(!confirmations.has(body.confirmationId));
    confirmations.add(body.confirmationId);
    assert.equal(init.redirect, 'error');
    if (switchAfter) uid = 'another';
    return status === 200 ? new Response(value, {headers:{'Content-Type':type, ...(length && {'Content-Length':length})}}) :
      Response.json({message:'File unavailable.', ...(status === 403 && {code:'download_permission'})},{status});
  }});
  const client = privateProjects(scope, () => uid, () => true, transport);
  const fetchSaved = async (overrides = {}) => {
    const item = {...file,...overrides};
    return client.downloadFile(id, 8, item, new AbortController().signal, client.reviewDownload(id, 8, item));
  };
  await assert.rejects(fetchSaved());
  await client.available();
  const download = await fetchSaved();
  assert.equal(download.name, file.name);
  assert.equal(await download.blob.text(), 'hello');
  assert.equal((await fetchSaved({name:'notes.exe'})).name, 'notes.exe.txt');
  status = 403; await assert.rejects(fetchSaved(), {status:403,code:'download_permission'});
  status = 404; await assert.rejects(fetchSaved(), {status:404});
  status = 200; value = 'world'; await assert.rejects(fetchSaved(), /Unverified file/);
  value = 'hell'; await assert.rejects(fetchSaved(), /Unverified file/);
  length = null; value = 'hello!'; await assert.rejects(fetchSaved(), /Unverified file/);
  length = '9'; value = 'hello'; await assert.rejects(fetchSaved(), /Unverified file/);
  length = '5'; type = 'text/html'; await assert.rejects(fetchSaved(), /Unverified file/);
  type = 'application/octet-stream'; switchAfter = true;
  await assert.rejects(fetchSaved(), {status:409});
  uid = scope.personId; available = false; await client.available();
  await assert.rejects(fetchSaved(), /File unavailable/);
  for (const action of ['Download', 'Download {name}', 'Downloading…', 'Download permission is inactive.', 'Couldn’t download the file. Try again.']) {
    assert.match(projectCopy('bn')(action), /\p{Script=Bengali}/u);
    assert.match(projectCopy('hi')(action), /\p{Script=Devanagari}/u);
  }
});

test('downloads need a current policy and an unused review for the exact saved file', async t => {
  const file = { uploadId: 'file_01234567-0123-4567-89ab-0123456789ab', name: 'notes.txt', digest: 'a'.repeat(64) };
  const flags = { private_projects: true, private_project_uploads: true, private_project_downloads: true };
  const policy = 'version_2:2026.1';
  let currentPolicy = policy;
  let calls = 0;
  const make = value => privateProjects(scope, () => scope.personId, () => true, async path => {
    if (path.startsWith('/auth/me')) return { id: scope.personId, workspace_features: { ...flags, private_project_download_policy: currentPolicy } };
    calls++;
    throw Object.assign(Error('Permission withdrawn'), { status: 403, code: 'download_permission' });
  }, { ...flags, private_project_download_policy: value });
  for (const value of [undefined, null, [], ['abc'], 'bad policy', 'abc/', '', 'a'.repeat(65)]) {
    assert.equal(make(value).downloadsEnabled, false);
  }
  const client = make(policy);
  const review = () => client.reviewDownload(id, 8, file);
  const confirm = (ticket, version = 8, item = file) => client.downloadFile(id, version, item, new AbortController().signal, ticket);
  await assert.rejects(confirm());
  await assert.rejects(confirm({ ...review() }));
  await assert.rejects(confirm(make(policy).reviewDownload(id, 8, file)));
  await assert.rejects(confirm(review(), 9));
  await assert.rejects(confirm(review(), 8, { ...file, uploadId: file.uploadId.replace('0123', 'abcd') }));
  const changed = review();
  currentPolicy = 'v3';
  await client.available();
  await assert.rejects(confirm(changed));
  const expired = review();
  const now = Date.now();
  t.mock.method(Date, 'now', () => now + 5 * 60_000);
  await assert.rejects(confirm(expired));
  assert.equal(calls, 0);
  const single = review();
  await assert.rejects(confirm(single), { code: 'download_permission' });
  await assert.rejects(confirm(single));
  assert.equal(calls, 1);
});

test('an interrupted CSRF session cannot automatically replay a confirmed download', async () => {
  const { createAuthTransport } = await import('../src/api/firebase/authTransport.js');
  const paths = [];
  const transport = createAuthTransport({ basePath: '/api', fetchImpl: async path => {
    paths.push(path);
    return path === '/api/auth/csrf' ? Response.json({ token: 'test-csrf' })
      : Response.json({ message: 'Reload this page before continuing.' }, { status: 403 });
  } });
  const client = privateProjects(scope, () => scope.personId, () => true, transport, {
    private_projects: true, private_project_uploads: true, private_project_downloads: true, private_project_download_policy: 'v1',
  });
  const file = { uploadId: 'file_01234567-0123-4567-89ab-0123456789ab', name: 'notes.txt', digest: 'a'.repeat(64) };
  await assert.rejects(client.downloadFile(id, 1, file, new AbortController().signal, client.reviewDownload(id, 1, file)), { status: 403 });
  assert.deepEqual(paths, ['/api/auth/csrf', '/api/workspaces/work/projects/' + id + '/revisions/1/files/' + file.uploadId]);
});

test('withdrawal during an in-flight download discards the result even if the same policy returns', async () => {
  const flags = { private_projects: true, private_project_uploads: true, private_project_downloads: true,
    private_project_download_policy: 'current' };
  const pending = Promise.withResolvers();
  const client = privateProjects(scope, () => scope.personId, () => true, async path => path.startsWith('/auth/me')
    ? { id: scope.personId, workspace_features: flags } : pending.promise, flags);
  const file = { uploadId: 'file_01234567-0123-4567-89ab-0123456789ab', name: 'notes.txt', digest: 'a'.repeat(64) };
  const review = client.reviewDownload(id, 2, file);
  const result = client.downloadFile(id, 2, file, new AbortController().signal, review);
  flags.private_project_downloads = false;
  await client.available();
  assert.equal(client.downloadsEnabled, false);
  flags.private_project_downloads = true;
  await client.available();
  assert.equal(client.downloadsEnabled, true);
  pending.resolve({ blob: new Blob(['test']), name: file.name });
  await assert.rejects(result, { code: 'download_permission' });
});

test('project status keeps the server value separate from its localized display name', () => {
  const keys = ['all', 'draft', 'in-progress', 'completed'];
  for (const [locale, labels] of Object.entries({
    en: ['All projects', 'Draft', 'In progress', 'Completed'],
    hi: ['सभी प्रोजेक्ट', 'ड्राफ़्ट', 'चल रहा है', 'पूरा हुआ'],
    bn: ['সব প্রকল্প', 'খসড়া', 'চলছে', 'সমাপ্ত'],
  })) {
    const t = projectCopy(locale);
    assert.deepEqual(keys.map(key => projectStatusLabel(key, t)), labels);
    for (const key of ['Preview', 'Edit document', 'Creating…', 'Saving…', 'No projects yet',
      'Start with a private document. You can save versions as you work.',
      'Reconnect to save your changes. Keep this page open.']) {
      assert.equal(t(key) === key, locale === 'en', key);
    }
  }
});
