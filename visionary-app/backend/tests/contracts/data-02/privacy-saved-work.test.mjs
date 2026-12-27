
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import fixture from './postgres-fixture.cjs';

const { backend, req, stagingDatabase } = fixture;
const { canonicalMigrations } = req('./dist/src/data/migration-registry.js');
const { MigrationRunner } = req('./dist/src/data/migration-runner.js');
const { readSavedWork, verifySavedWorkReader } = req('./dist/src/privacycore/privacy-work-export.js');
const { PrivacyJobsService } = req('./dist/src/privacycore/privacy-jobs.service.js');
const { verifyOrganizationExportAccess } = req('./dist/src/organization/organization-export.service.js');
const { PostgresOverviewStore } = req('./dist/src/overview/postgres-overview.store.js');
const { LearningWorkspaceAccess } = req('./dist/src/learning/learning-workspace-access.js');

const q = value => '"' + value + '"';
const digest = body => createHash('sha256').update(body).digest('hex');

test('the export worker reads bounded personal saved work using only the release grants', async t => {
  const environment = await stagingDatabase();
  t.after(() => environment.close());
  const { db, runtime, runtimeRole, schema } = environment;
  await new MigrationRunner(environment.store(), canonicalMigrations(backend)).applyAll();
  const grant = readFileSync('infrastructure/gcp/privacy/saved-work-grants.sql', 'utf-8').replace(/^--.*$/gm, '');
  for (const statement of grant.split(';').filter(entry => entry.trim())) {
    await db.$executeRawUnsafe(statement.replace(/\bproduct\b/g, q(schema)).replaceAll('ACCOUNT_EXPORT_WORKER_ROLE', q(runtimeRole)));
  }
  const identity = { role: runtimeRole, schema, database: new URL(environment.config.runtimeUrl).pathname.slice(1) };
  const worker = new PrivacyJobsService(undefined, { get: () => undefined }, undefined, undefined, undefined,
    { connect: () => ({ client: runtime, identity }) });
  await worker.checkWorkerGrants();
  const reportGrant = readFileSync('infrastructure/gcp/organization-report-exports/grants.sql', 'utf-8').replace(/^--.*$/gm, '');
  for (const statement of reportGrant.split(';').filter(entry => entry.includes('REPORT_EXPORT_WORKER_ROLE'))) {
    await db.$executeRawUnsafe(statement.replace(/\bproduct\b/g, q(schema))
      .replace('WORKSPACE_ROLE, ', '').replaceAll('REPORT_EXPORT_WORKER_ROLE', q(runtimeRole)));
  }
  await runtime.$transaction(tx => verifyOrganizationExportAccess(tx, true));
  await worker.checkWorkerGrants();

  await db.$executeRawUnsafe('REVOKE SELECT (policy) ON institution_approvals FROM ' + q(runtimeRole));
  await assert.rejects(runtime.$transaction(tx => verifyOrganizationExportAccess(tx, true)), /report|export job grants/);
  await worker.checkWorkerGrants();

  await db.$executeRawUnsafe('GRANT SELECT ("storage_generation") ON build_revision_files TO ' + q(runtimeRole));
  await assert.rejects(worker.checkWorkerGrants(), /export grants/);
  await db.$executeRawUnsafe('REVOKE SELECT ("storage_generation") ON build_revision_files FROM ' + q(runtimeRole));
  await db.$executeRawUnsafe('REVOKE SELECT (original) ON stage_transitions FROM ' + q(runtimeRole));
  await assert.rejects(worker.checkWorkerGrants(), /export grants/);
  await db.$executeRawUnsafe('GRANT SELECT (original) ON stage_transitions TO ' + q(runtimeRole));
  await db.$executeRawUnsafe('GRANT SELECT (last_command_id) ON stage_profile_drafts TO ' + q(runtimeRole));
  await assert.rejects(worker.checkWorkerGrants(), /export grants/);
  await db.$executeRawUnsafe('REVOKE SELECT (last_command_id) ON stage_profile_drafts FROM ' + q(runtimeRole));

  const uid = 'fixture-export-owner', outsider = 'fixture-export-outsider';
  await db.person.createMany({ data: [{ uid }, { uid: outsider }] });
  const personal = randomUUID(), shared = randomUUID(), foreign = randomUUID();
  for (const [id, owner, isPersonal] of [[personal,uid,true],[shared,uid,false],[foreign,outsider,true]]) {
    await db.workspace.create({ data: { id, uid: owner, name:'Fixture workspace', slug:id, isPersonal } });
    await db.workspaceMembership.create({ data: { workspaceId:id, uid:owner, role:'OWNER', source:'direct' } });
  }
  const overview = new PostgresOverviewStore(runtime, { role:runtimeRole, schema, database:new URL(environment.config.runtimeUrl).pathname.slice(1) },
    async () => { throw Error('Workspace authorization should not read unrelated account details.'); });
  const personalAccess = new LearningWorkspaceAccess(overview);
  assert.equal(await personalAccess.currentScope(uid,personal),'personal');
  const projectId = 'prj_' + randomUUID();
  const learningOrigin = { sessionId: randomUUID(), sourceRevision: digest('fixture-edition'), title:'Light and shadows' };
  await db.buildProject.createMany({ data: [
    { id:projectId, ownerUid:uid, workspaceId:personal, initialTitle:'Light journal', title:'Light journal', createKey:'owner', learningOrigin },
    { id:'prj_'+randomUUID(), ownerUid:uid, workspaceId:shared, initialTitle:'Shared board', title:'Shared board', createKey:'shared' },
    { id:'prj_'+randomUUID(), ownerUid:outsider, workspaceId:foreign, initialTitle:'Foreign board', title:'Foreign board', createKey:'foreign' },
  ] });
  const document = { title:'Light journal', body:'The original note.', milestones:[true,false,false], status:'draft' };
  const payloadText = JSON.stringify(document), contentDigest = digest(payloadText);
  await db.buildRevision.create({ data: { projectId, revisionNo:1, baseRevision:0, saveKey:'fixture-save', payloadText, contentDigest } });
  await db.buildProject.update({ where:{id:projectId}, data:{currentRevision:1} });
  const activity = await db.activity.create({ data: { uid, workspaceId:personal, kind:'BUILD', objectType:'project', objectId:projectId,
    route:'/dashboard/build', title:'Light journal', currentStep:'editor' } });
  const draft = { ...document, body:'The working note.', sourceRevision:1 };
  await db.activityDraft.create({ data: { activityId:activity.id, uid, workspaceId:personal, kind:'BUILD',
    content:draft, revision:1, contentDigest:digest(JSON.stringify(draft)) } });
  const sourceFiles = [{ path:'index.html', content:'<p>Saved source</p>' }];
  const sourceDigest = digest(JSON.stringify(sourceFiles));
  await db.projectSourceSnapshot.create({ data:{projectId,digest:sourceDigest,sourceFiles} });
  await db.buildRevisionSource.create({ data:{projectId,revisionNo:1,snapshotDigest:sourceDigest} });
  await db.projectDraft.create({ data:{projectId,baseRevision:1,revision:1,manifestDigest:sourceDigest,sourceFiles,selectedPath:'index.html'} });

  const conversationId = randomUUID(), classId = randomUUID();
  const deviceFingerprint = 'sha256:'+digest('fixture-device-record');
  await db.guideConversation.createMany({ data: [
    { id:conversationId,uid,workspaceId:personal,title:'Sunlight notes',deviceFingerprint },
    { id:classId,uid,workspaceId:personal,contextKind:'classwork',contextId:randomUUID(),sourceRevision:'1' },
  ] });
  await db.guideDraft.create({ data:{ conversationId, text:'What about shade?', revision:1, selectionStart:2, selectionEnd:3, scrollTop:5 } });
  await db.guideDeviceTurn.create({ data:{ conversationId, deviceFingerprint, sequence:1,role:'user',text:'An earlier observation.',
    createdAt:new Date('2026-12-05T08:00:00Z') } });
  await db.guideTurn.createMany({ data:[
    {conversationId,sequence:1,role:'guide',text:'A saved reply.',sources:[{id:'runtime-only-source'}]},
    {conversationId:classId,sequence:1,role:'guide',text:'Classroom-only reply'},
  ] });
  const editorPosition = { start: 0, end: 5, scrollTop: 24 };
  const instructions = 'Shade the unequal parts.\nExplain the difference.';
  const savedAt = new Date('2026-12-10T08:00:01.240Z');
  const preparationId = randomUUID();
  const checks = [{ id: randomUUID(), prompt: 'How would you choose a common whole?' }];
  const preparations = [
    [preparationId, uid, personal, 'Restored lesson preparation'],
    [randomUUID(), uid, shared, 'Shared preparation'],
    [randomUUID(), outsider, foreign, 'Foreign preparation'],
    [randomUUID(), outsider, personal, 'Other author preparation'],
  ];
  for (const [id, owner, workspaceId, title] of preparations) {
    await db.$executeRaw`INSERT INTO resources(id,uid,workspace_id,kind,created_at)
      VALUES (${id}::uuid,${owner},${workspaceId},'teacher-lesson',${savedAt})`;
    await db.$executeRaw`INSERT INTO resource_drafts(resource_id,title,instructions,editor_position,updated_at,checks)
      VALUES (${id}::uuid,${title},${instructions},${JSON.stringify(editorPosition)}::jsonb,${savedAt},${JSON.stringify(checks)}::jsonb)`;
  }
  await assert.rejects(runtime.$executeRaw`UPDATE resource_drafts SET instructions='Replacement'`, /permission denied/i);
  await db.$executeRawUnsafe('REVOKE SELECT (instructions) ON resource_drafts FROM ' + q(runtimeRole));
  await assert.rejects(runtime.$transaction(verifySavedWorkReader), /export grants/);
  await db.$executeRawUnsafe('GRANT SELECT (instructions) ON resource_drafts TO ' + q(runtimeRole));

  const teachingGoal = randomUUID(), professionalGoal = randomUUID(), shareId = randomUUID();
  const reflection = 'Next week I will ask learners to explain the whole.';
  const goalData = {
    title: 'Compare fractions in diagrams', category: 'Mathematics', skill: 'Visual explanation',
    outcome: 'Show where the models differ.', step: 'review', evidence: { source: null, note: '' }, portfolio: null, recipient: '',
  };
  const goals = [
    [teachingGoal, uid, personal, 'teaching', goalData.title],
    [professionalGoal, uid, personal, 'professional', 'Personal professional goal'],
    [randomUUID(), uid, shared, 'professional', 'Shared-workspace goal'],
    [randomUUID(), outsider, foreign, 'teaching', 'Foreign teaching goal'],
    [randomUUID(), outsider, personal, 'professional', 'Other author goal'],
  ];
  for (const [id, owner, workspace, kind, title] of goals) {
    await db.$executeRaw`INSERT INTO career_goals(id,uid,workspace_id,goal_kind,revision,data,updated_at)
      VALUES (${id}::uuid,${owner},${workspace},${kind},1,${JSON.stringify({...goalData,title})}::jsonb,${savedAt})`;
    await db.$executeRaw`INSERT INTO self_reviews(goal_id,revision,body,updated_at)
      VALUES (${id}::uuid,1,${id === teachingGoal ? reflection : title},${savedAt})`;
    await db.$executeRaw`INSERT INTO self_review_versions(goal_id,revision,body,saved_at)
      VALUES (${id}::uuid,1,${id === professionalGoal ? 'My saved version' : 'Excluded version'},${savedAt})`;
  }
  const evidenceId = randomUUID();
  await db.$executeRaw`INSERT INTO career_evidence(id,goal_id,kind,source_id,source_revision,title,note,created_at)
    VALUES (${evidenceId}::uuid,${teachingGoal}::uuid,'project',${projectId},'1','Light journal','I tested the diagrams.',${savedAt})`;
  await db.$executeRaw`INSERT INTO portfolio_shares(id,goal_id,recipient_uid,project_id,project_revision,snapshot_digest,snapshot,created_at,revoked_at)
    VALUES (${shareId}::uuid,${teachingGoal}::uuid,${outsider},${projectId},1,${contentDigest},
      '{"body":"Internal share payload"}'::jsonb,${savedAt},${savedAt})`;
  await assert.rejects(runtime.$queryRaw`SELECT recipient_uid FROM portfolio_shares`, /permission denied/i);
  await assert.rejects(runtime.$queryRaw`SELECT snapshot FROM portfolio_shares`, /permission denied/i);
  await assert.rejects(runtime.$executeRaw`UPDATE self_reviews SET body='Replacement'`, /permission denied/i);
  await assert.rejects(runtime.$executeRaw`UPDATE self_review_versions SET body='Replacement'`, /permission denied/i);
  await assert.rejects(runtime.$executeRaw`DELETE FROM self_review_versions`, /permission denied/i);
  await assert.rejects(runtime.$executeRaw`INSERT INTO self_review_versions(goal_id,revision,body)
    VALUES (${professionalGoal}::uuid,2,'Other')`, /permission denied/i);

  const earlierDirectionId = randomUUID();
  const earlierText = { title: 'Earlier goal draft', outcome: 'Earlier notes.', savedAt: savedAt.toISOString() };
  const earlierDirection = { id: 'new:goal', base: null, draft: earlierText };
  const directionFields = { title: earlierText.title, outcome: 'Updated private notes.', category: '', skill: '' };
  for (const [id, owner, workspaceId, confirmedAt, text] of [
    [earlierDirectionId, uid, personal, savedAt, directionFields.outcome],
    [randomUUID(), uid, personal, null, 'Unconfirmed goal draft'],
    [randomUUID(), uid, shared, savedAt, 'Shared-workspace goal draft'],
    [randomUUID(), outsider, personal, savedAt, 'Other owner goal draft'],
  ]) {
    await db.$executeRaw`INSERT INTO resources(id,uid,workspace_id,kind)
      VALUES (${id}::uuid,${owner},${workspaceId},'teaching-direction')`;
    await db.$executeRaw`INSERT INTO career_direction_drafts(resource_id,revision,original,fingerprint,data,confirmed_at,updated_at)
      VALUES (${id}::uuid,2,${JSON.stringify(earlierDirection)}::jsonb,${'sha256:' + digest(JSON.stringify(earlierDirection))},
        ${JSON.stringify({ ...directionFields, outcome: text })}::jsonb,${confirmedAt},${savedAt})`;
  }
  await assert.rejects(runtime.$queryRaw`SELECT fingerprint FROM career_direction_drafts`, /permission denied/i);
  await assert.rejects(runtime.$executeRaw`UPDATE career_direction_drafts SET data='{}'::jsonb`, /permission denied/i);

  const day = new Date('2026-12-10T00:00:00Z');
  const deferral = { id: randomUUID(), uid, workspaceId: personal, day, stepKey: 'unit:light-and-shadows' };
  await db.planDeferral.createMany({ data: [
    deferral,
    { ...deferral, id: randomUUID(), workspaceId: shared, stepKey: 'unit:shared-deferral' },
    { ...deferral, id: randomUUID(), uid: outsider, stepKey: 'unit:other-author-deferral' },
  ] });
  const earlierStudyId = randomUUID();
  const study = { id: 'earlier-light-study', title: 'Earlier light study', sourceFingerprint: deviceFingerprint,
    question: 'Why does the shadow move?', position: 2, round: 0, questions: [], attempts: [] };
  for (const [id, actor, workspaceId, title] of [
    [earlierStudyId, uid, personal, study.title],
    [randomUUID(), uid, shared, 'Shared study'],
    [randomUUID(), outsider, personal, 'Other author study'],
  ]) {
    const snapshot = JSON.stringify({ ...study, title });
    await db.$executeRaw`INSERT INTO earlier_classroom_studies(id, uid, workspace_id, source_id, fingerprint, snapshot, imported_at)
      VALUES (${id}::uuid, ${actor}, ${workspaceId}, ${study.id}, ${'sha256:' + digest(snapshot)}, ${snapshot}::jsonb, ${savedAt})`;
  }
  const stageDraftId = randomUUID(), transitionId = randomUUID(), lastCommandId = randomUUID();
  const stageOriginal = { kind: 'draft', id: 'stage-profile', base: { classLevel: 'Class 9' }, fields: { classLevel: 'Class 10' } };
  const stageFields = { classLevel: 'Class 11' };
  await db.stageProfileDraft.createMany({ data: [
    { id: stageDraftId, uid, workspaceId: personal, original: stageOriginal, fields: stageFields,
      revision: 2, updatedAt: savedAt, lastCommandId, lastFingerprint: 'internal-stage-command-fingerprint' },
    { id: randomUUID(), uid, workspaceId: shared, original: stageOriginal, fields: { classLevel: 'Shared stage draft' } },
    { id: randomUUID(), uid: outsider, workspaceId: personal, original: stageOriginal, fields: { classLevel: 'Other author stage draft' } },
  ] });
  const transitionOriginal = { kind: 'transition', id: 'earlier-stage-notice', state: 'notified',
    from: { classLevel: 'Class 9' }, to: { classLevel: 'Class 10' }, notifiedAt: savedAt.toISOString() };
  const classroomStage = { ...transitionOriginal, state: 'applied', trigger: 'teacher-promotion',
    promotion: { classId: randomUUID(), teacherUid: 'private-earlier-teacher', organization: false } };
  const sharedStage = randomUUID(), otherStage = randomUUID();
  await db.stageTransition.createMany({ data: [
    { id: transitionId, uid, workspaceId: personal, original: classroomStage, recordedAt: savedAt },
    { id: randomUUID(), uid, workspaceId: personal, original: { ...classroomStage, id: 'pending-stage-notice' }, recordedAt: savedAt },
    { id: sharedStage, uid, workspaceId: shared, original: { ...transitionOriginal, id: 'shared-stage-notice' }, recordedAt: savedAt },
    { id: otherStage, uid: outsider, workspaceId: personal, original: { ...transitionOriginal, id: 'other-author-stage-notice' }, recordedAt: savedAt },
  ] });
  await db.stageTransitionConfirmation.createMany({ data: [transitionId, sharedStage, otherStage]
    .map(transitionId => ({ transitionId, confirmedAt: savedAt })) });
  const curriculumId = randomUUID();
  const outlineLabels = { chapter: 'Private optics project', topic: 'Refraction', concept: 'Lens' };
  const originalOutline = { id: 'provisional:0123456789abcdef', selection: { board: 'CBSE', classLevel: 'Class 9', subject: 'Optics' },
    labels: { ...outlineLabels, chapter: 'Original optics notes' }, recordedAt: savedAt.toISOString() };
  await db.curriculumDraft.createMany({ data: [
    { id: curriculumId, uid, workspaceId: personal, confirmedAt: savedAt, revision: 2, updatedAt: savedAt, original: originalOutline,
      labels: outlineLabels, lastCommandId, lastFingerprint: 'sha256:' + 'c'.repeat(64) },
    { id: randomUUID(), uid, workspaceId: personal, original: originalOutline, labels: { ...outlineLabels, chapter: 'Pending optics' } },
    { id: randomUUID(), uid, workspaceId: shared, original: originalOutline, confirmedAt: savedAt, labels: { ...outlineLabels, chapter: 'Shared optics' } },
    { id: randomUUID(), uid: outsider, workspaceId: personal, original: originalOutline, confirmedAt: savedAt, labels: { ...outlineLabels, chapter: 'Other optics' } },
  ] });
  await assert.rejects(runtime.$queryRaw`SELECT last_fingerprint FROM curriculum_drafts`, /permission denied/i);
  await assert.rejects(runtime.$queryRaw`SELECT last_fingerprint FROM stage_profile_drafts`, /permission denied/i);
  await assert.rejects(runtime.$executeRaw`UPDATE plan_deferrals SET step_key='unit:changed'`, /permission denied/i);
  const guideMemoryId = randomUUID();
  const guideMemory = { id: 'memory:ref-0123456789abcdef', kind: 'memory', at: savedAt.toISOString(),
    app: 'PRACTICE', action: 'answer', conceptId: 'light-and-shadows' };
  for (const [id, actor, workspaceId, sourceId, confirmed] of [
    [guideMemoryId, uid, personal, guideMemory.id, savedAt],
    [randomUUID(), uid, personal, 'memory:ref-1123456789abcdef', null],
    [randomUUID(), uid, shared, guideMemory.id, savedAt],
    [randomUUID(), outsider, personal, guideMemory.id, savedAt],
  ]) {
    await db.$executeRaw`INSERT INTO earlier_mentor_records(id,uid,workspace_id,source_id,kind,recorded_at,memory_record,confirmed_at)
      VALUES (${id}::uuid,${actor},${workspaceId},${sourceId},'memory',${savedAt},${JSON.stringify({ ...guideMemory, id: sourceId })}::jsonb,${confirmed})`;
  }
  await db.$executeRaw`INSERT INTO earlier_mentor_records(id,uid,workspace_id,source_id,kind,recorded_at,confirmed_at)
    VALUES (${randomUUID()}::uuid,${uid},${personal},'memory:ref-2123456789abcdef','memory',${savedAt},${savedAt})`;
  await assert.rejects(runtime.$queryRaw`SELECT source_id FROM earlier_mentor_records`, /permission denied/i);

  const capture = (actor = uid, workspace = personal) => runtime.$transaction(tx => readSavedWork(tx,actor,workspace));
  const archive = await capture();
  assert.deepEqual(archive.savedBuild.projects.map(row=>row.id),[projectId]);
  assert.deepEqual(archive.savedBuild.projects[0].learningOrigin,learningOrigin);
  assert.deepEqual(archive.savedBuild.versions[0].document,document);
  assert.deepEqual(archive.savedBuild.drafts[0].document,draft);
  assert.deepEqual(archive.savedBuild.sourceDrafts[0].files,sourceFiles);
  assert.deepEqual(archive.savedBuild.sourceSnapshots[0].files,sourceFiles);
  assert.equal(archive.savedAsk.conversations[0].title,'Sunlight notes');
  assert.equal(archive.savedAsk.drafts[0].selectionEnd,3);
  assert.equal(archive.savedAsk.importedMessages[0].text,'An earlier observation.');
  assert.equal(archive.savedAsk.messages[0].text,'A saved reply.');
  assert.equal(archive.savedPreparation.drafts.length, 1);
  const { createdAt, updatedAt, ...exportedDraft } = archive.savedPreparation.drafts[0];
  assert.deepEqual(exportedDraft, {
    id: preparationId, revision: 1, title: 'Restored lesson preparation', instructions, curriculum: null, editorPosition, checks,
  });
  assert.equal(Date.parse(createdAt), savedAt.getTime());
  assert.equal(Date.parse(updatedAt), savedAt.getTime());
  assert.doesNotMatch(JSON.stringify(archive), /Shared board|Foreign board|runtime-only-source|Classroom-only reply|Shared preparation|Foreign preparation|Other author preparation/);
  const growth = archive.savedGrowth;
  assert.deepEqual(Object.fromEntries(growth.goals.map(goal => [goal.id,goal.kind])), {
    [teachingGoal]: 'teaching', [professionalGoal]: 'professional',
  });
  assert.deepEqual(growth.goals.find(goal => goal.id === teachingGoal).data, goalData);
  assert.equal(growth.directions.length, 1);
  const { confirmedAt, updatedAt: directionAt, ...direction } = growth.directions[0];
  assert.deepEqual(direction, { id: earlierDirectionId, kind: 'teaching-direction', revision: 2,
    original: earlierDirection, data: directionFields, convertedAt: null });
  assert.equal(Date.parse(confirmedAt), savedAt.getTime());
  assert.equal(Date.parse(directionAt), savedAt.getTime());
  assert.equal(growth.selfReviews.find(review => review.goalId === teachingGoal).body, reflection);
  assert.deepEqual(growth.selfReviews.map(review => review.goalId).sort(), [teachingGoal,professionalGoal].sort());
  assert.equal(growth.selfReviewVersions.length, 1);
  const { savedAt: versionTime, ...version } = growth.selfReviewVersions[0];
  assert.deepEqual(version, { goalId: professionalGoal, revision: 1, body: 'My saved version' });
  assert.equal(Date.parse(versionTime), savedAt.getTime());
  assert.doesNotMatch(JSON.stringify(archive), /Excluded version/);
  assert.deepEqual(growth.evidence.map(({id,goalId,sourceId,sourceRevision,note}) => ({id,goalId,sourceId,sourceRevision,note})), [
    {id:evidenceId,goalId:teachingGoal,sourceId:projectId,sourceRevision:'1',note:'I tested the diagrams.'},
  ]);
  assert.equal(growth.shares.length, 1);
  const { createdAt: sharedAt, revokedAt, ...sharedRevision } = growth.shares[0];
  assert.deepEqual(sharedRevision, {id:shareId,goalId:teachingGoal,projectId,projectRevision:1});
  assert.equal(Date.parse(sharedAt), savedAt.getTime());
  assert.equal(Date.parse(revokedAt), savedAt.getTime());
  assert.doesNotMatch(JSON.stringify(growth), /Shared-workspace goal|Foreign teaching goal|Other author goal|Internal share payload|fixture-export-outsider/);
  const continuity = archive.savedContinuity;
  assert.deepEqual(continuity.planDeferrals, [{ id: deferral.id, day: '2026-12-10', stepKey: deferral.stepKey }]);
  assert.equal(continuity.earlierClassroomStudies.length, 1);
  assert.equal(continuity.earlierClassroomStudies[0].id, earlierStudyId);
  assert.deepEqual(continuity.earlierClassroomStudies[0].study, study);
  assert.equal(Date.parse(continuity.earlierClassroomStudies[0].importedAt), savedAt.getTime());
  assert.deepEqual(continuity.stageDrafts.map(({ updatedAt, ...entry }) => ({ ...entry, updatedAt: Date.parse(updatedAt) })), [
    { id: stageDraftId, original: stageOriginal, fields: stageFields, revision: 2, updatedAt: savedAt.getTime() },
  ]);
  const { teacherUid, ...promotionRef } = classroomStage.promotion;
  assert.deepEqual(continuity.stageTransitions.map(({ recordedAt, ...entry }) => ({ ...entry, recordedAt: Date.parse(recordedAt) })), [
    { id: transitionId, original: { ...classroomStage, promotion: promotionRef }, verification: 'unverified', recordedAt: savedAt.getTime() },
  ]);
  assert.ok(!JSON.stringify(continuity).includes(teacherUid));
  assert.ok(!JSON.stringify(continuity).includes(lastCommandId));
  assert.deepEqual(continuity.earlierMentorHistory, [{ id: guideMemoryId, detail: guideMemory }]);
  assert.deepEqual(continuity.curriculumDrafts.map(({ updatedAt, ...entry }) => ({ ...entry, updatedAt: Date.parse(updatedAt) })), [
    { id: curriculumId, original: originalOutline, labels: outlineLabels, revision: 2, updatedAt: savedAt.getTime() },
  ]);
  const clipGrant = readFileSync('infrastructure/gcp/privacy/guide-clip-export-grants.sql', 'utf8').replace(/^--.*$/gm, '').trim();
  await db.$executeRawUnsafe(clipGrant.replace(/\bproduct\b/g, q(schema)).replaceAll('ACCOUNT_EXPORT_WORKER_ROLE', q(runtimeRole)));
  await runtime.$transaction(tx => verifySavedWorkReader(tx, true));
  await db.$executeRaw`INSERT INTO guide_transcriptions (conversation_id,id,adapter_version,consent,audio_digest,transcript,status)
    VALUES (${conversationId},${randomUUID()}::uuid,'clip-v1','guide-clip-v1',${digest('owned')},'Reviewable personal transcript.','ready'),
      (${classId},${randomUUID()}::uuid,'clip-v1','guide-clip-v1',${digest('class')},'Classroom transcript.','ready')`;
  const transcripts = (await runtime.$transaction(tx => readSavedWork(tx, uid, personal, true))).savedAsk.clipTranscripts;
  assert.deepEqual(transcripts.map(item => item.text), ['Reviewable personal transcript.']);
  await assert.rejects(runtime.$queryRaw`SELECT audio FROM guide_transcriptions`, /permission denied/i);
  for (const [actor, workspace] of [[uid,shared],[uid,foreign],[outsider,personal]]) {
    await assert.rejects(capture(actor,workspace), error=>error.getStatus()===404);
  }

  await db.$executeRaw`INSERT INTO guide_turns ("conversationId",sequence,role,text)
    SELECT ${conversationId}, n, 'user', repeat('X',12000) FROM generate_series(2,760) n`;
  assert.equal(await capture(),null);
  await db.$executeRaw`DELETE FROM guide_turns WHERE "conversationId"=${conversationId} AND sequence>1`;
  await db.$executeRaw`INSERT INTO guide_turns ("conversationId",sequence,role,text)
    SELECT ${conversationId}, n, 'user', 'Short turn' FROM generate_series(2,5001) n`;
  assert.equal(await capture(),null);
  await db.deletionTombstone.create({ data:{uid,resourceType:'workspace',resourceId:personal,
    reason:'owner-request'} });
  await assert.rejects(capture(),error=>error.getStatus()===404);
});
