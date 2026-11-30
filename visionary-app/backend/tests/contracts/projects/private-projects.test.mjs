/**
 * BUILD-01 (KAN-75) â€” private projects, immutable revisions/manifests,
 * conditional draft saves, history and restore-as-new-revision with
 * actor/workspace ownership.
 *
 * Proven here:
 *   1. projects are private and owner-scoped (wrong actor/workspace denied),
 *   2. conditional draft saves: revision-fenced; stale bases refused with
 *      visible local preservation and the current revision for rebase,
 *   3. revisions are immutable with SHA-256 manifests; history is append-only
 *      and byte-stable; tampered payloads are detectable,
 *   4. duplicate saves are idempotent by save id,
 *   5. restore-as-new-revision: restoring appends a new revision recording
 *      restoredFrom; history never rewrites.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import fixture from '../data-02/postgres-fixture.cjs';

const { PrivateProjectService } = fixture.req('./dist/src/projects/project-service.js');
const { canonicalMigrations } = fixture.req('./dist/src/data/migration-registry.js');
const { MigrationRunner } = fixture.req('./dist/src/data/migration-runner.js');
const OWNER = { uid: 'uid_builder_1', workspaceId: 'ws_personal' };
const OTHER = { uid: 'uid_stranger', workspaceId: 'ws_personal' };
async function makeService(t) {
  const env = await fixture.stagingDatabase();
  t.after(() => env.close());
  const { db, runtime, schema, runtimeRole } = env;
  await new MigrationRunner(env.store(), canonicalMigrations(fixture.backend)).applyAll();
  const sql = readFileSync(
    new URL('../../../../infrastructure/gcp/project-api/grants.sql', import.meta.url),
    'utf8',
  );
  for (const g of sql.split('\n').filter((line) => line.startsWith('GRANT '))) {
    await db.$executeRawUnsafe(
      g.replaceAll('product', '"' + schema + '"').replace('PROJECT_ROLE', '"' + runtimeRole + '"'),
    );
  }
  await db.person.createMany({ data: [{ uid: OWNER.uid }, { uid: OTHER.uid }] });
  for (const id of ['ws_personal', 'ws_other']) {
    await db.workspace.create({ data: { id, uid: OWNER.uid, name: 'Workspace', slug: id } });
  }
  await db.workspaceMembership.create({
    data: { workspaceId: OWNER.workspaceId, uid: OTHER.uid, role: 'MEMBER', source: 'direct' },
  });
  const svc = new PrivateProjectService(runtime);
  const project = await svc.createProject(OWNER, 'Solar system model', 'create1');
  return { ...env, svc, project };
}

// ---------------------------------------------------------------------------

test('projects are private and owner-scoped: wrong uid and wrong workspace denied before anything persists', async (t) => {
  const { svc, project } = await makeService(t);
  const stranger = await svc.saveDraft({
    projectId: project.projectId,
    owner: OTHER,
    saveId: 's1',
    payload: { x: 1 },
    expectedBaseRevision: 0,
  });
  assert.equal(stranger.ok, false);
  assert.equal(stranger.reason, 'not_owner');
  assert.equal(stranger.preservedLocal, true);

  const wrongWs = await svc.saveDraft({
    projectId: project.projectId,
    owner: { uid: OWNER.uid, workspaceId: 'ws_other' },
    saveId: 's1',
    payload: { x: 1 },
    expectedBaseRevision: 0,
  });
  assert.equal(wrongWs.reason, 'not_owner');

  const strangerHistory = await svc.history(project.projectId, OTHER);
  assert.equal(strangerHistory.ok, false);
  assert.equal(strangerHistory.reason, 'not_owner');
});

test('conditional draft saves: revision-fenced; stale base refused with visible preservation and rebase revision', async (t) => {
  const { svc, project } = await makeService(t);
  const first = await svc.saveDraft({
    projectId: project.projectId,
    owner: OWNER,
    saveId: 's1',
    payload: { slide: 1 },
    expectedBaseRevision: 0,
  });
  assert.equal(first.outcome, 'committed');
  assert.equal(first.revisionNo, 1);

  // Stale base (0 already consumed).
  const stale = await svc.saveDraft({
    projectId: project.projectId,
    owner: OWNER,
    saveId: 's2',
    payload: { slide: 2 },
    expectedBaseRevision: 0,
  });
  assert.equal(stale.ok, false);
  assert.equal(stale.reason, 'revision_conflict');
  assert.equal(stale.preservedLocal, true);
  assert.equal(stale.currentRevision, 1, 'current revision returned for rebase');

  // Rebased save commits.
  const rebased = await svc.saveDraft({
    projectId: project.projectId,
    owner: OWNER,
    saveId: 's2',
    payload: { slide: 2 },
    expectedBaseRevision: 1,
  });
  assert.equal(rebased.outcome, 'committed');
  assert.equal(rebased.revisionNo, 2);
});

test('revisions are immutable with SHA-256 manifests; history is append-only and byte-stable; tampering detectable', async (t) => {
  const { svc, project } = await makeService(t);
  await svc.saveDraft({
    projectId: project.projectId,
    owner: OWNER,
    saveId: 's1',
    payload: { slide: 1 },
    expectedBaseRevision: 0,
  });
  await svc.saveDraft({
    projectId: project.projectId,
    owner: OWNER,
    saveId: 's2',
    payload: { slide: 2 },
    expectedBaseRevision: 1,
  });

  let history = await svc.history(project.projectId, OWNER);
  assert.equal(history.length, 2);
  const snapshot = JSON.stringify(history);
  for (const rev of history) {
    assert.ok(PrivateProjectService.verifyManifest(rev), 'manifest digest matches payload');
  }

  await svc.saveDraft({
    projectId: project.projectId,
    owner: OWNER,
    saveId: 's3',
    payload: { slide: 3 },
    expectedBaseRevision: 2,
  });
  history = await svc.history(project.projectId, OWNER);
  assert.equal(history.length, 3, 'append-only growth');
  assert.equal(JSON.stringify(history.slice(0, 2)), snapshot, 'earlier revisions byte-stable');

  // Tampering detection: mutate a payload copy, digest no longer matches.
  const tampered = { ...history[0], payload: { slide: 999 } };
  assert.equal(
    PrivateProjectService.verifyManifest(tampered),
    false,
    'tampered payload detected by manifest digest',
  );
});

test('duplicate saves are idempotent by save id: same revision returned, no duplicate row', async (t) => {
  const { svc, project } = await makeService(t);
  const first = await svc.saveDraft({
    projectId: project.projectId,
    owner: OWNER,
    saveId: 'save_retry',
    payload: { doc: 'v1' },
    expectedBaseRevision: 0,
  });
  assert.equal(first.outcome, 'committed');
  const replay = await svc.saveDraft({
    projectId: project.projectId,
    owner: OWNER,
    saveId: 'save_retry',
    payload: { doc: 'v1' },
    expectedBaseRevision: 0,
  });
  assert.equal(replay.outcome, 'duplicate');
  assert.equal(replay.revisionNo, first.revisionNo);
  const history = await svc.history(project.projectId, OWNER);
  assert.equal(history.length, 1, 'no duplicate revision row');
});

test('restore-as-new-revision: restoring an earlier revision appends a NEW revision recording restoredFrom; history never rewrites', async (t) => {
  const { svc, project } = await makeService(t);
  await svc.saveDraft({
    projectId: project.projectId,
    owner: OWNER,
    saveId: 's1',
    payload: { doc: 'v1' },
    expectedBaseRevision: 0,
  });
  await svc.saveDraft({
    projectId: project.projectId,
    owner: OWNER,
    saveId: 's2',
    payload: { doc: 'v2' },
    expectedBaseRevision: 1,
  });
  await svc.saveDraft({
    projectId: project.projectId,
    owner: OWNER,
    saveId: 's3',
    payload: { doc: 'v3' },
    expectedBaseRevision: 2,
  });
  const before = await svc.history(project.projectId, OWNER);
  const beforeSnapshot = JSON.stringify(before);

  const restored = await svc.restore({
    projectId: project.projectId,
    owner: OWNER,
    saveId: 'restore_1',
    fromRevisionNo: 1,
    expectedBaseRevision: 3,
  });
  assert.equal(restored.outcome, 'committed');
  assert.equal(restored.revisionNo, 4, 'restore APPENDS a new revision');
  assert.equal(restored.manifest.restoredFrom, 1, 'manifest records the restore provenance');

  const history = await svc.history(project.projectId, OWNER);
  assert.equal(history.length, 4);
  assert.equal(JSON.stringify(history.slice(0, 3)), beforeSnapshot, 'history never rewritten by restore');
  assert.deepEqual(history[3].payload, { doc: 'v1' }, 'restored content matches the source revision');
  assert.ok(PrivateProjectService.verifyManifest(history[3]), 'restored revision manifest intact');

  await assert.rejects(
    () =>
      svc.restore({
        projectId: project.projectId,
        owner: OWNER,
        saveId: 'restore_2',
        fromRevisionNo: 99,
        expectedBaseRevision: 4,
      }),
    (e) => e.code === 'unknown_revision',
  );
});

test('a retried creation, save and restore retain one receipt across callers', async (t) => {
  const { svc, project, runtime } = await makeService(t);
  const second = new PrivateProjectService(runtime);
  const replay = await second.createProject(OWNER, 'Solar system model', 'create1');
  assert.equal(replay.projectId, project.projectId);
  await assert.rejects(second.createProject(OWNER, 'Different title', 'create1'), {
    code: 'command_conflict',
  });
  const change = { projectId: project.projectId, owner: OWNER, expectedBaseRevision: 0 };
  const payload = { doc: 'First', nested: { z: 3, a: 1 } };
  const [first, another] = await Promise.all([
    svc.saveDraft({ ...change, saveId: 'first', payload }),
    second.saveDraft({ ...change, saveId: 'writer2', payload: { doc: 'Other' } }),
  ]);
  assert.equal([first, another].filter((r) => r.outcome === 'committed').length, 1);
  assert.equal(
    [first, another].filter((r) => r.reason === 'revision_conflict' && r.currentRevision === 1).length,
    1,
  );
  const lost = await svc.current(project.projectId, OWNER);
  const original = structuredClone(lost.head.payload);
  lost.head.payload.doc = 'Edited outside the store';
  payload.doc = 'Edited outside the store';
  assert.deepEqual((await second.current(project.projectId, OWNER)).head.payload, original);
  const same = await second.saveDraft({ ...change, saveId: lost.head.saveId, payload: original });
  assert.equal(same.outcome, 'duplicate');
  await assert.rejects(
    second.saveDraft({ ...change, saveId: lost.head.saveId, payload: { doc: 'Different' } }),
    { code: 'command_conflict' },
  );
  const restore = {
    projectId: project.projectId,
    owner: OWNER,
    expectedBaseRevision: 1,
    fromRevisionNo: 1,
    saveId: 'restore',
  };
  const [a, b] = await Promise.all([svc.restore(restore), second.restore(restore)]);
  assert.deepEqual([a.outcome, b.outcome].sort(), ['committed', 'duplicate']);
  assert.equal(a.revisionNo, b.revisionNo);
  await assert.rejects(second.restore({ ...restore, fromRevisionNo: 2 }), { code: 'command_conflict' });
  assert.equal((await svc.history(project.projectId, OWNER)).length, 2);
});

test('private reads, writes and command replay stop after workspace membership is lost', async (t) => {
  const { svc, db, runtime } = await makeService(t);
  const privateProject = await svc.createProject(OTHER, 'Member draft', 'create1');
  assert.deepEqual(
    (await svc.list(OTHER)).items.map((p) => p.projectId),
    [privateProject.projectId],
  );
  await assert.rejects(svc.current(privateProject.projectId, OWNER), { code: 'unavailable' });
  await db.workspaceMembership.deleteMany({ where: { uid: OTHER.uid, workspaceId: OTHER.workspaceId } });
  for (const action of [
    () => svc.current(privateProject.projectId, OTHER),
    () => svc.list(OTHER),
    () => svc.createProject(OTHER, 'Member draft', 'create1'),
    () =>
      svc.saveDraft({
        owner: OTHER,
        projectId: privateProject.projectId,
        saveId: 'draft',
        expectedBaseRevision: 0,
        payload: { doc: 'private' },
      }),
  ]) {
    await assert.rejects(action(), { code: 'unavailable' });
  }
  const [priv] =
    await runtime.$queryRaw`SELECT has_table_privilege(current_user,'build_revisions','DELETE') AS remove,
    has_any_column_privilege(current_user,'build_revisions','UPDATE') AS rewrite`;
  assert.deepEqual(priv, { remove: false, rewrite: false });
});

test('v18 preserves populated v17 data and refuses broad default project access', async (t) => {
  const env = await fixture.stagingDatabase();
  t.after(() => env.close());
  const all = canonicalMigrations(fixture.backend).filter((m) => m.version <= 18);
  await new MigrationRunner(
    env.store(),
    all.filter((m) => m.version <= 17),
  ).applyAll();
  await env.db.person.create({ data: { uid: 'already-present' } });
  const before = await env.db.$queryRaw`SELECT * FROM "_visionary_migrations" ORDER BY sequence`;
  const ddl = 'ALTER DEFAULT PRIVILEGES IN SCHEMA "' + env.schema + '" ';
  await env.db.$executeRawUnsafe(ddl + 'GRANT SELECT ON TABLES TO "' + env.runtimeRole + '"');
  const runner = new MigrationRunner(env.store(), all);
  await assert.rejects(runner.applyAll(), /PRIVATE_PROJECT_RUNTIME_GRANTS_DENIED/);
  await env.db.$executeRawUnsafe(ddl + 'REVOKE SELECT ON TABLES FROM "' + env.runtimeRole + '"');
  assert.equal((await runner.applyAll()).applied, 1);
  assert.deepEqual(
    before,
    await env.db.$queryRaw`SELECT * FROM "_visionary_migrations" WHERE version<=17 ORDER BY sequence`,
  );
  assert.ok(await env.db.person.findUnique({ where: { uid: 'already-present' } }));
});

test('the registered controller derives ownership from the session and fences conflicting editor saves', async (t) => {
  const { svc } = await makeService(t);
  const { ProjectsController } = fixture.req('./dist/src/projects/projects.controller.js');
  const host = 'https://fixture.visionary.example';
  const token = '1'.repeat(64);
  const headers = { Origin: host, 'X-Visionary-Account': OWNER.uid, 'X-CSRF-Token': token };
  const req = {
    get: (name) => headers[name],
    cookies: {
      '__Host-visionary-session': 'session',
      '__Host-visionary-device': 'device',
      '__Host-visionary-csrf': token,
    },
  };
  let authCount = 0,
    eligible = true;
  const accounts = {
    me: async () => ({ onboarding_complete: true, age_band: eligible ? 'adult' : 'minor' }),
    authenticate: async (cookie, device) => {
      assert.equal(cookie, 'session');
      assert.equal(device, 'device');
      authCount++;
      return { uid: OWNER.uid };
    },
    rateLimit: async () => {},
  };
  const config = { get: (name) => ({ AUTH_PUBLIC_ORIGIN: host, DATA_BUILD_PROJECTS_ENABLED: 'true' })[name] };
  const controller = new ProjectsController(accounts, config, { open: async () => svc });
  const ws = OWNER.workspaceId;
  const project = await controller.create(req, ws, { commandId: 'editor-create', title: 'My draft' });
  const draft = {
    title: 'Renamed draft',
    body: 'A private note',
    milestones: [true, false, false],
    status: 'in-progress',
  };
  const cmd = { commandId: 'editor-save', baseRevision: 0, draft };
  await controller.save(req, ws, project.projectId, cmd);
  assert.equal((await controller.save(req, ws, project.projectId, cmd)).outcome, 'duplicate');
  assert.deepEqual((await controller.getProject(req, ws, project.projectId)).head.payload, draft);
  assert.equal(
    (await controller.list(req, ws, undefined, 'Renamed', 'in-progress')).items[0].projectId,
    project.projectId,
  );
  assert.equal((await controller.history(req, ws, project.projectId)).items.length, 1);
  for (let baseRevision = 1; baseRevision < 30; baseRevision++) {
    await controller.save(req, ws, project.projectId, {
      ...cmd,
      commandId: 'page-' + baseRevision,
      baseRevision,
    });
  }
  const fullPage = await controller.history(req, ws, project.projectId);
  assert.equal(fullPage.items.length, 30);
  assert.equal(fullPage.next, null);
  await controller.save(req, ws, project.projectId, { ...cmd, commandId: 'page-30', baseRevision: 30 });
  assert.equal((await controller.history(req, ws, project.projectId)).next, 30);
  assert.deepEqual(
    (await controller.history(req, ws, project.projectId, '30')).items.map((r) => r.revisionNo),
    [31],
  );
  const originalReceipt = await controller.create(req, ws, { commandId: 'editor-create', title: 'My draft' });
  assert.equal(originalReceipt.currentRevision, 0);
  assert.equal(originalReceipt.title, 'My draft');
  await assert.rejects(
    controller.save(req, ws, project.projectId, { ...cmd, commandId: 'different' }),
    (e) => e.status === 412,
  );
  await assert.rejects(
    controller.create(req, ws, { commandId: 'other', title: 'Fake owner', uid: OTHER.uid }),
    (e) => e.status === 400,
  );
  headers['X-Visionary-Account'] = OTHER.uid;
  await assert.rejects(controller.list(req, ws), (e) => e.status === 409);
  headers['X-Visionary-Account'] = OWNER.uid;
  headers.Origin = 'https://other.example';
  await assert.rejects(
    controller.create(req, ws, { commandId: 'other', title: 'Draft' }),
    (e) => e.status === 403,
  );
  eligible = false;
  headers.Origin = host;
  await assert.rejects(controller.getProject(req, ws, project.projectId), (e) => e.status === 404);
  assert.ok(authCount > 5);
});

test('project credentials with update access to creation receipts cannot open the service', async (t) => {
  const { db, runtime, schema, runtimeRole } = await makeService(t);
  const { verifyProjectAuthority } = fixture.req('./dist/src/projects/product-projects.js');
  const [{ database }] = await runtime.$queryRaw`SELECT current_database() AS database`;
  const check = () => verifyProjectAuthority(runtime, runtimeRole, database, schema);
  await check();
  for (const immutable of ['initial_title', 'create_key']) {
    await db.$executeRawUnsafe('GRANT UPDATE(' + immutable + ') ON build_projects TO "' + runtimeRole + '"');
    await assert.rejects(check(), /Invalid project database authority/);
    await db.$executeRawUnsafe(
      'REVOKE UPDATE(' + immutable + ') ON build_projects FROM "' + runtimeRole + '"',
    );
    await check();
  }
});

const uploadMetadata = {
  name: 'My notes.txt',
  declaredType: 'text/plain',
  declaredSize: 5,
  expectedDigest: '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824',
};

async function grantProjectUploads({ db, schema, runtimeRole }) {
  const sql = readFileSync(new URL('../../../../infrastructure/gcp/project-api/upload-intent-grants.sql', import.meta.url), 'utf8');
  for (const line of sql.split('\n').filter((s) => s.startsWith('GRANT '))) {
    await db.$executeRawUnsafe(line.replaceAll('product', '"' + schema + '"').replace('PROJECT_ROLE', '"' + runtimeRole + '"'));
  }
}

test('concurrent project upload commands reserve one file and resume its server progress after restart', async (t) => {
  const env = await makeService(t);
  await grantProjectUploads(env);
  const { svc, runtime, project, db } = env;
  const begin = (metadata) => svc.beginUpload(project.projectId, OWNER, 'start1', metadata);
  const [a, b] = await Promise.all([begin(uploadMetadata), begin(uploadMetadata)]);
  assert.deepEqual(a, b);
  assert.equal(a.state, 'uploading');
  assert.equal(a.bytesReceived, 0);
  assert.equal(await db.fileUpload.count(), 1);
  await assert.rejects(begin({ ...uploadMetadata, name: 'different.txt' }), { code: 'command_conflict' });
  await assert.rejects(svc.beginUpload(project.projectId, OWNER, 'bad', { ...uploadMetadata, expectedDigest: [uploadMetadata.expectedDigest] }), { code: 'invalid_intent' });
  assert.equal(await db.fileUpload.count(), 1);
  const restarted = new PrivateProjectService(runtime);
  assert.deepEqual(await restarted.uploadProgress(project.projectId, OWNER, a.uploadId), a);
  await db.$executeRaw`UPDATE file_uploads SET state='UPLOADING', "bytesReceived"=5, revision=1 WHERE id=${a.uploadId}`;
  assert.equal((await restarted.beginUpload(project.projectId, OWNER, 'start1', uploadMetadata)).bytesReceived, 5);
  // A failure between the two writes must leave no orphan upload.
  await db.$executeRawUnsafe('REVOKE INSERT(upload_id,project_id,owner_uid,workspace_id,command_id) ON project_file_uploads FROM "' + env.runtimeRole + '"');
  await assert.rejects(svc.beginUpload(project.projectId, OWNER, 'new', uploadMetadata));
  assert.equal(await db.fileUpload.count(), 1);
});

test('project upload authority follows the current owner, project and membership on every resume', async (t) => {
  const env = await makeService(t);
  await grantProjectUploads(env);
  const { svc, db, project, runtime } = env;
  const memberProject = await svc.createProject(OTHER, 'My project', 'member1');
  const second = await svc.createProject(OTHER, 'My other project', 'member2');
  const upload = await svc.beginUpload(memberProject.projectId, OTHER, 'start1', uploadMetadata);
  await assert.rejects(svc.uploadProgress(second.projectId, OTHER, upload.uploadId), { code: 'unavailable' });
  await assert.rejects(svc.uploadProgress(memberProject.projectId, OWNER, upload.uploadId), { code: 'unavailable' });
  await assert.rejects(svc.uploadProgress(memberProject.projectId, { ...OTHER, workspaceId: 'ws_other' }, upload.uploadId), { code: 'unavailable' });
  await assert.rejects(svc.beginUpload(project.projectId, OTHER, 'start1', uploadMetadata), { code: 'unavailable' });
  await assert.rejects(db.$executeRaw`UPDATE project_file_uploads SET project_id=${project.projectId} WHERE upload_id=${upload.uploadId}`, /foreign key/i);
  await assert.rejects(runtime.$executeRaw`UPDATE project_file_uploads SET project_id=${second.projectId} WHERE upload_id=${upload.uploadId}`, /permission denied/i);
  await assert.rejects(runtime.$executeRaw`UPDATE file_uploads SET state='READY' WHERE id=${upload.uploadId}`, /permission denied/i);
  await db.workspaceMembership.deleteMany({ where: { uid: OTHER.uid, workspaceId: OTHER.workspaceId } });
  await assert.rejects(svc.uploadProgress(memberProject.projectId, OTHER, upload.uploadId), { code: 'unavailable' });
  await assert.rejects(svc.beginUpload(memberProject.projectId, OTHER, 'start1', uploadMetadata), { code: 'unavailable' });
});

test('the student receipt distinguishes scanned bytes from an owner-matched promoted original', async (t) => {
  const env = await makeService(t);
  await grantProjectUploads(env);
  const { svc, project, db } = env;
  const { uploadId } = await svc.beginUpload(project.projectId, OWNER, 'start1', uploadMetadata);
  const progress = () => svc.uploadProgress(project.projectId, OWNER, uploadId);
  await db.$executeRaw`UPDATE file_uploads SET state='READY', "bytesReceived"="declaredSize", digest="expectedDigest",
    revision=2, "sniffedType"="declaredType", "scanResult"='clean' WHERE id=${uploadId}`;
  assert.equal((await progress()).state, 'checking');
  await db.$executeRaw`INSERT INTO file_original_objects(id,uid,workspace_id) VALUES (${uploadId},${OTHER.uid},${OWNER.workspaceId})`;
  await db.$executeRaw`INSERT INTO file_original_manifests(object_id,generation,upload_id,upload_revision,bucket,digest,size,content_type,
    object_name,state,storage_generation,scanner_id,scanned_at) VALUES (${uploadId},1,${uploadId},2,'fixture',${uploadMetadata.expectedDigest},5,'text/plain',
    ${'file-02/originals/' + uploadId + '/' + uploadMetadata.expectedDigest},'ready','1','fixture',clock_timestamp())`;
  assert.equal((await progress()).state, 'unavailable');
  await db.$executeRaw`UPDATE file_original_objects SET uid=${OWNER.uid} WHERE id=${uploadId}`;
  assert.equal((await progress()).state, 'unavailable');
  await db.$executeRaw`UPDATE file_original_manifests SET scanner_id='ClamAV/1.5.5/28196' WHERE upload_id=${uploadId}`;
  assert.equal((await progress()).state, 'ready');
  await db.$executeRaw`UPDATE file_original_manifests SET state='collecting' WHERE upload_id=${uploadId}`;
  assert.equal((await progress()).state, 'unavailable');
  await db.$executeRaw`UPDATE file_uploads SET state='REJECTED', "scanResult"=NULL WHERE id=${uploadId}`;
  assert.equal((await progress()).state, 'rejected');
});

test('project upload associations migrate on a populated v18 database without giving general runtime access', async (t) => {
  const env = await fixture.stagingDatabase();
  t.after(() => env.close());
  const all = canonicalMigrations(fixture.backend);
  await new MigrationRunner(env.store(), all.filter((m) => m.version <= 18)).applyAll();
  await env.db.person.create({ data: { uid: OWNER.uid } });
  await env.db.workspace.create({ data: { id: OWNER.workspaceId, uid: OWNER.uid, name: 'Existing', slug: 'existing' } });
  const project = await new PrivateProjectService(env.db).createProject(OWNER, 'Existing project', 'prior');
  const receipts = () => env.db.$queryRaw`SELECT * FROM "_visionary_migrations" WHERE version<=18 ORDER BY sequence`;
  const before = await receipts();
  const defaults = 'ALTER DEFAULT PRIVILEGES IN SCHEMA "' + env.schema + '" ';
  await env.db.$executeRawUnsafe(defaults + 'GRANT SELECT ON TABLES TO "' + env.runtimeRole + '"');
  const runner = new MigrationRunner(env.store(), all);
  await assert.rejects(runner.applyAll(), /PROJECT_UPLOAD_RUNTIME_GRANTS_DENIED/);
  await env.db.$executeRawUnsafe(defaults + 'REVOKE SELECT ON TABLES FROM "' + env.runtimeRole + '"');
  assert.equal((await runner.applyAll()).applied, 1);
  assert.equal((await runner.applyAll()).applied, 0);
  assert.deepEqual(await receipts(), before);
  assert.equal((await new PrivateProjectService(env.db).current(project.projectId, OWNER)).project.title, 'Existing project');
  assert.equal((await env.db.$queryRaw`SELECT COUNT(*)::int AS n FROM project_file_uploads`)[0].n, 0);
});
