import test from 'node:test';
import assert from 'node:assert/strict';
import { projectCopy, projectStatusLabel } from '../src/lib/projectCopy.js';
import { privateProjects } from '../src/services/privateProjects.js';

const scope = { personId: 'owner', workspaceId: 'work' },
  id = 'prj_01234567-0123-4567-89ab-0123456789ab';
test('KAN-73 an authenticated project profile negotiates draft saves without weakening reviewed revisions', async () => {
  const features = { private_projects: true };
  const client = privateProjects(scope, () => scope.personId, () => true,
    async () => ({ id: scope.personId, workspace_features: features }));
  assert.equal(client.draftOnly, false);
  assert.equal(await client.available(), true);
  assert.equal(client.draftOnly, true);
  features.private_project_review_version = 1;
  await client.available();
  assert.equal(client.draftOnly, false);
  features.private_project_review_version = 2;
  await assert.rejects(client.available(), /review version/);
  features.private_projects = false;
  assert.equal(await client.available(), false);
  assert.equal(client.draftOnly, false);
});

test('guided project reopens a server-pinned brief and refuses tampered criteria or private answer content', async () => {
  const origin = { sessionId: crypto.randomUUID(), sourceRevision: 'b'.repeat(64), title: 'Equal groups' };
  const brief = { objective: origin.title, rubric: 'apply-review-v1', criteriaVersion: 'published-study-v1',
    practiceCount: 2, evidenceDigest: 'a'.repeat(64) };
  const project = { projectId: id, owner: { uid: scope.personId, workspaceId: scope.workspaceId },
    currentRevision: 0, title: 'Garden', status: 'draft' };
  const client = privateProjects(scope, () => 'owner', () => true, async () => ({ project, head: null }));
  assert.equal((await client.current(id)).project.learningOrigin, undefined);
  project.learningOrigin = origin;
  assert.equal((await client.current(id)).project.learningOrigin.brief, undefined);
  origin.brief = brief;
  assert.deepEqual((await client.current(id)).project.learningOrigin.brief, brief);
  for (const change of [{ rubric: 'other' }, { criteriaVersion: 'other' }, { practiceCount: 0 }, { practiceCount: 9 },
    { evidenceDigest: '' }, { objective: 'unrelated' }, { mastered: true }, { selection: 0 }]) {
    origin.brief = { ...brief, ...change };
    await assert.rejects(client.current(id), /Unverified project lesson/);
  }
});
test('revision-bound self-review preserves its original criteria without accepting a grade or mastery', async () => {
  const review = { version: 1, kind: 'self-review', criteria: [
    'Define the idea and success criteria', 'Create and check your artifact', 'Reflect on evidence and limitations',
  ] };
  const payload = { title: 'First', body: 'Evidence', status: 'completed', milestones: [true, true, true], review };
  const project = { projectId: id, owner: { uid: scope.personId, workspaceId: scope.workspaceId },
    title: 'First', currentRevision: 4, status: 'completed' };
  const head = { projectId: id, savedBy: project.owner, revisionNo: 4, manifest: { contentDigest: 'e'.repeat(64) }, payload };
  const client = privateProjects(scope, () => 'owner', () => true, async () => ({ project, head }));
  assert.deepEqual((await client.current(id)).head.payload.review, review);
  for (const altered of [{ ...review, version: 2 }, { ...review, kind: 'assessed' }, { ...review, mastered: true },
    { ...review, criteria: [...review.criteria].reverse() }, { ...review, criteria: [] }]) {
    payload.review = altered;
    await assert.rejects(client.current(id), /Unverified project revision/);
  }
  payload.review = review;
  payload.milestones[2] = false;
  await assert.rejects(client.current(id), /Unverified project revision/);
  delete payload.review;
  assert.equal((await client.current(id)).head.payload.review, undefined);
});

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

for (const outcome of ['committed', 'duplicate']) {
  test(`${outcome} restore receipts must identify the requested source revision`, async () => {
    const command = { commandId: 'restore-first', baseRevision: 3, fromRevision: 1 };
    const receipt = {
      projectId: id, revisionNo: 4, outcome,
      manifest: { contentDigest: 'a'.repeat(64), byteSize: 84, restoredFrom: 1 },
    };
    const client = privateProjects(scope, () => scope.personId, () => true, async () => receipt);
    assert.equal((await client.restore(id, command)).manifest.restoredFrom, 1);
    for (const source of [2, null, '1', undefined]) {
      if (source === undefined) delete receipt.manifest.restoredFrom;
      else receipt.manifest.restoredFrom = source;
      await assert.rejects(client.restore(id, command), /Unverified save receipt/, `source ${source}`);
    }
  });

  test(`${outcome} ordinary saves accept a receipt with no restore source`, async () => {
    const client = privateProjects(scope, () => scope.personId, () => true, async () => ({
      projectId: id, revisionNo: 4, outcome,
      manifest: { contentDigest: 'a'.repeat(64), byteSize: 84, restoredFrom: null },
    }));
    const draft = { title: 'Notes', body: 'Updated', milestones: [true, false, false], status: 'draft' };
    const saved = await client.save(id, { commandId: 'save-notes', baseRevision: 3, draft });
    assert.equal(saved.outcome, outcome);
  });
}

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
  for (const key of ['uploadId', 'digest']) {
    const value = file[key];
    file[key] = [value];
    await assert.rejects(client.history(id), /Unverified project revision/);
    file[key] = value;
  }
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
  let available = true, policy = 'review-v1';
  const confirmations = new Set();
  const transport = createAuthTransport({basePath:'/api', fetchImpl: async (url, init) => {
    if (url === '/api/auth/csrf') return Response.json({token: 'c'.repeat(64)});
    assert.equal(init.headers['X-Visionary-Account'], scope.personId);
    assert.equal(init.cache, 'no-store');
    if (url.startsWith('/api/auth/me')) return Response.json({id:uid,workspace_features:{
      private_projects:true, private_project_uploads:true, private_project_downloads:available, private_project_download_policy:policy
    }});
    assert.equal(url, '/api/workspaces/work/projects/' + id + '/revisions/8/files/' + uploadId);
    assert.equal(init.method, 'POST');
    assert.equal(init.headers['X-CSRF-Token'], 'c'.repeat(64));
    const decision = JSON.parse(init.body);
    assert.deepEqual(decision, { policy, confirmed: true, confirmationId: decision.confirmationId });
    assert.match(decision.confirmationId, /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
    assert.ok(!confirmations.has(decision.confirmationId));
    confirmations.add(decision.confirmationId);
    assert.equal(init.redirect, 'error');
    if (switchAfter) uid = 'another';
    return status === 200 ? new Response(value, {headers:{'Content-Type':type, ...(length && {'Content-Length':length})}}) :
      Response.json({message:'File unavailable.', ...(status === 403 && {code:'download_permission'})},{status});
  }});
  const client = privateProjects(scope, () => uid, () => true, transport);
  const fetchSaved = (overrides = {}, confirm = () => true) =>
    client.downloadFile(id, 8, {...file,...overrides}, new AbortController().signal, confirm);
  await assert.rejects(fetchSaved());
  await client.available();
  assert.equal(await fetchSaved({}, () => false), null);
  await assert.rejects(client.downloadFile(id, 8, file, new AbortController().signal));
  assert.equal(confirmations.size, 0);
  policy = undefined;
  await client.available();
  assert.equal(client.downloadsEnabled, false);
  await assert.rejects(fetchSaved());
  policy = 'review-v2';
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
  for (const action of ['Download', 'Download {name}', 'Save a copy of “{name}” from version {version} on this device?', 'Downloading…', 'Download permission is inactive.', 'Couldn’t download the file. Try again.']) {
    assert.match(projectCopy('bn')(action), /\p{Script=Bengali}/u);
    assert.match(projectCopy('hi')(action), /\p{Script=Devanagari}/u);
  }
});

test('KAN-58 a confirmed file cannot outlive download permission or an account change', async () => {
  const { createAuthTransport } = await import('../src/api/firebase/authTransport.js');
  const { createHash } = await import('node:crypto');
  const file = { uploadId: 'file_01234567-0123-4567-89ab-0123456789ab', name: 'note.txt',
    type: 'text/plain', size: 5, digest: createHash('sha256').update('hello').digest('hex') };
  const features = { private_projects: true, private_project_uploads: true,
    private_project_downloads: true, private_project_download_policy: 'v1' };
  for (const scenario of ['withdrawn', 'replaced', 'restored', 'wrong account', 'unconfirmed', 'cancelled', 'same']) {
    const controller = new AbortController();
    let client, posts = 0, reads = 0;
    const current = { ...features };
    const transport = createAuthTransport({ basePath: '/api', pause: async () => {}, fetchImpl: async (path, init) => {
      if (path === '/api/auth/csrf') return Response.json({ token: 'c'.repeat(64) });
      assert.equal(init.headers['X-Visionary-Account'], scope.personId);
      if (path === '/api/auth/me?passive=1&projectFeatures=1') {
        reads++;
        assert.equal(init.method, 'GET');
        assert.equal(init.cache, 'no-store');
        if (scenario === 'unconfirmed') return Response.json({}, { status: 503 });
        if (scenario === 'cancelled') controller.abort();
        return Response.json({ id: scenario === 'wrong account' ? 'another' : scope.personId, workspace_features: current });
      }
      assert.equal(init.method, 'POST');
      posts++;
      if (scenario === 'withdrawn') current.private_project_downloads = false;
      if (scenario === 'replaced') current.private_project_download_policy = 'v2';
      if (scenario === 'restored') {
        current.private_project_downloads = false;
        await client.available();
        current.private_project_downloads = true;
        await client.available();
      }
      return new Response('hello', { headers: { 'Content-Type': 'application/octet-stream' } });
    } });
    client = privateProjects(scope, () => scope.personId, () => true, transport, features);
    const pending = client.downloadFile(id, 8, file, controller.signal, () => true);
    if (scenario === 'same') {
      assert.equal(await (await pending).blob.text(), 'hello');
      assert.equal(reads, 1);
    } else if (scenario === 'unconfirmed') await assert.rejects(pending, { status: 503 });
    else if (scenario === 'cancelled') await assert.rejects(pending, { name: 'AbortError' });
    else if (scenario === 'wrong account') await assert.rejects(pending, /Unverified account/);
    else await assert.rejects(pending, { code: 'download_permission' }, scenario);
    assert.equal(posts, 1, 'permission checks never repeat a download');
  }
});

test('KAN-58 a newer feature read cannot be undone by a slower, older allow response', async () => {
  const older = Promise.withResolvers();
  const permissions = { private_projects: true, private_project_uploads: true,
    private_project_downloads: true, private_project_download_policy: 'v1' };
  let reads = 0;
  const client = privateProjects(scope, () => scope.personId, () => true, async () => ++reads === 1 ? older.promise :
    { id: scope.personId, workspace_features: { ...permissions, private_project_downloads: false } });
  const first = client.available();
  assert.equal(await client.available(), true);
  older.resolve({ id: scope.personId, workspace_features: permissions });
  await assert.rejects(first, { status: 409 });
  assert.equal(client.downloadsEnabled, false);
});

test('KAN-58 two independent files can finish together and a withdrawn confirmation cannot send a POST', async () => {
  const { createAuthTransport } = await import('../src/api/firebase/authTransport.js');
  const { createHash } = await import('node:crypto');
  const features = { private_projects: true, private_project_uploads: true,
    private_project_downloads: true, private_project_download_policy: 'v1' };
  let client, posts = 0, reads = 0, withdraw = false;
  const bothReady = Promise.withResolvers();
  const transport = createAuthTransport({ basePath: '/api', fetchImpl: async (url, init) => {
    if (url === '/api/auth/csrf') {
      if (withdraw) {
        features.private_project_downloads = false;
        await client.available();
      }
      return Response.json({ token: 'c'.repeat(64) });
    }
    if (url.startsWith('/api/auth/me')) {
      if (++reads === 2) bothReady.resolve();
      await bothReady.promise;
      return Response.json({ id: scope.personId, workspace_features: features });
    }
    assert.equal(init.method, 'POST');
    posts++;
    return new Response('hello', { headers: { 'Content-Type': 'application/octet-stream' } });
  } });
  client = privateProjects(scope, () => scope.personId, () => true, transport, features);
  const save = name => client.downloadFile(id, 1, { uploadId: 'file_' + crypto.randomUUID(), name,
    size: 5, type: 'text/plain', digest: createHash('sha256').update('hello').digest('hex') },
    new AbortController().signal, () => true);
  const files = await Promise.all([save('one.txt'), save('two.txt')]);
  assert.deepEqual(files.map(file => file.name), ['one.txt', 'two.txt']);
  withdraw = true;
  await assert.rejects(save('three.txt'), { code: 'download_permission' });
  assert.equal(posts, 2);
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
