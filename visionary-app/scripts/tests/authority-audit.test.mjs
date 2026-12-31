import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateMapping, verifyMapping } from '../authority-audit.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const mapping = JSON.parse(read('integration/contracts/operation-authority.v1.json'));
const expected = generateMapping();
const route = name => mapping.registered.find(row => row.route === name);
const mutation = change => { const value = structuredClone(mapping); change(value); return value; };

test('committed source inventory is complete and reproducible', () => {
  assert.deepEqual(verifyMapping(mapping), { registered:426, infrastructure:8, proposed:12, future:15, productGroups:54 });
  assert.equal(route('POST /api/workspaces/:workspaceId/guide/agent').profile, 'guideAgent');
  assert.equal(route('GET /api/workspaces/:workspaceId/guide/sandbox').profile, 'guideSandbox');
  assert.equal(route('GET /api/workspaces/:workspaceId/submissions/:submissionId/history').profile, 'classroomRead');
  assert.equal(route('POST /api/workspaces/:workspaceId/assignments/:assignmentId/lifecycle').profile, 'classroomWrite');
  assert.equal(route('GET /api/workspaces/:workspaceId/apps/directory').profile, 'workspaceAppsRead');
  assert.equal(route('GET /api/workspaces/:workspaceId/apps/items/:itemId/media/:fileId').profile, 'workspaceAppsRead');
  assert.equal(route('POST /api/workspaces/:workspaceId/apps/items/:itemId/responder-link').profile, 'workspaceAppsWrite');
  assert.equal(route('GET /api/workspaces/:workspaceId/files/items/:itemId/versions').profile, 'workspaceFilesRead');
  assert.equal(route('POST /api/workspaces/:workspaceId/files/items/:itemId/versions/:revision/manage').profile, 'workspaceFilesWrite');
  assert.equal(route('GET /api/workspaces/:workspaceId/files/items/:itemId/move-review').profile, 'workspaceFilesRead');
  for (const row of [
    ['POST /api/workspaces/:workspaceId/apps/meetings/lookup', 'workspaceAppsWrite'],
    ['PATCH /api/workspaces/:workspaceId/apps/meetings/:meetingId', 'workspaceAppsWrite'],
    ['DELETE /api/workspaces/:workspaceId/apps/meetings/:meetingId', 'workspaceAppsWrite'],
    ['POST /api/workspaces/:workspaceId/apps/meetings/:meetingId/participants', 'workspaceAppsWrite'],
    ['POST /api/workspaces/:workspaceId/apps/meetings/:meetingId/deny/:participantUid', 'workspaceAppsWrite'],
    ['POST /api/workspaces/:workspaceId/apps/meetings/:meetingId/remove/:participantUid', 'workspaceAppsWrite'],
    ['POST /api/workspaces/:workspaceId/apps/meetings/:meetingId/hands/:participantUid/lower', 'workspaceAppsWrite'],
    ['GET /api/workspaces/:workspaceId/apps/meetings/:meetingId/signal', 'workspaceAppsRead'],
    ['POST /api/workspaces/:workspaceId/apps/meetings/:meetingId/signal', 'workspaceAppsWrite'],
  ]) {
    const entry = route(row[0]);
    assert.equal(entry.profile, row[1]);
    assert.equal(entry.exposure, 'service-attached');
    assert.equal(entry.controller, 'WorkspaceMeetingsService');
    assert.equal(entry.sourceFile, 'backend/upstream/backend/src/workspace-apps/workspace-meetings.signaling.ts');
  }
  assert.equal(route('GET /api/workspaces/:workspaceId/classes/file-assignments').profile, 'classroomTeachingRead');
  for (const suffix of ['open', 'visibility', 'description', 'requests', 'requests/:requestId/resolve', 'comments/:commentId/resolution']) {
    assert.equal(route('POST /api/workspaces/:workspaceId/files/items/:itemId/' + suffix).profile, 'workspaceFilesWrite');
  }
  assert.equal(mapping.registeredUpgrades[0].route, 'WS /api/workspaces/:workspaceId/voice/sessions/:sessionId');
  assert.equal(mapping.registeredUpgrades[0].profile, 'liveVoice');
  const live = mapping.registeredUpgrades.find(row => row.route === 'WS /api/workspaces/:workspaceId/classes/:classId/live-3d');
  assert.equal(live.profile, 'classroomLive');
  assert.equal(live.exposure, 'device-bound-websocket');
  assert.ok(mapping.profiles.classroomLive);
  assert.equal(route('POST /api/auth/admission/command').profile, 'studentAdmission');
  assert.equal(route('POST /api/workspaces/:workspaceId/continuity/deferrals').profile, 'planDeferralWrite');
  assert.equal(route('POST /api/workspaces/:workspaceId/guide/conversations/:conversationId/turns').profile, 'guideRunCommands');
  assert.equal(route('POST /api/workspaces/:workspaceId/guide/runs/:runId/cancel').profile, 'guideRunCommands');
  assert.equal(route('GET /api/workspaces/:workspaceId/career/tracks').profile, 'careerRead');
  assert.equal(route('GET /api/workspaces/:workspaceId/career/self-reviews/versions').profile, 'careerRead');
  assert.equal(route('POST /api/workspaces/:workspaceId/career/self-reviews/versions').profile, 'careerWrite');
  assert.equal(route('POST /api/workspaces/:workspaceId/career/directions/:directionId').profile, 'careerDirectionWrite');
  assert.equal(route('POST /api/workspaces/:workspaceId/career/directions/:directionId/goal').profile, 'careerDirectionWrite');
  assert.equal(route('POST /api/workspaces/:workspaceId/career/goals/:goalId/mentoring').profile, 'careerMentoring');
  assert.equal(route('GET /api/workspaces/:workspaceId/classes/:classId/join-requests').profile, 'classroomRead');
  assert.equal(route('POST /api/workspaces/:workspaceId/classes/:classId/join-requests').profile, 'classroomWrite');
  assert.equal(route('GET /api/workspaces/:workspaceId/classes/:classId/announcements').profile, 'classroomRead');
  assert.equal(route('GET /api/workspaces/:workspaceId/classroom/comments').profile, 'classroomRead');
  assert.equal(route('GET /api/workspaces/:workspaceId/assignments/:assignmentId/outstanding').profile, 'classroomRead');
  assert.equal(route('POST /api/workspaces/:workspaceId/classes/:classId/announcements').profile, 'classroomWrite');
  assert.equal(route('POST /api/workspaces/:workspaceId/classroom/comments').profile, 'classroomWrite');
  assert.equal(route('POST /api/workspaces/:workspaceId/assignments/:assignmentId/outstanding').profile, 'classroomWrite');
  assert.equal(route('POST /api/workspaces/:workspaceId/classes/:classId/announcements/:postId').profile, 'classroomWrite');
  assert.equal(route('POST /api/workspaces/:workspaceId/classes/:classId/code').profile, 'classroomWrite');
  assert.equal(route('POST /api/workspaces/:workspaceId/classes/:classId/cover').profile, 'classroomWrite');
  assert.equal(route('POST /api/workspaces/:workspaceId/classes/:classId/manage').profile, 'classroomWrite');
  assert.equal(route('GET /api/workspaces/:workspaceId/classroom/insights').profile, 'classroomTeachingRead');
  assert.equal(route('GET /api/workspaces/:workspaceId/learners').profile, 'classroomTeachingRead');
  assert.equal(route('GET /api/workspaces/:workspaceId/classes/:classId/review-queue').profile, 'classroomTeachingRead');
  assert.equal(route('GET /api/workspaces/:workspaceId/classroom/library').profile, 'classroomCurriculumRead');
  assert.equal(route('GET /api/workspaces/:workspaceId/classes/:classId/library').profile, 'classroomCurriculumRead');
  assert.equal(route('GET /api/workspaces/:workspaceId/submissions/:submissionId/study').profile, 'classroomStudyRead');
  assert.equal(route('POST /api/workspaces/:workspaceId/submissions/:submissionId/study/attempts').profile, 'classroomStudyWrite');
  assert.equal(route('POST /api/workspaces/:workspaceId/submissions/:submissionId/study/guide').profile, 'classroomStudyGuide');
  assert.equal(route('GET /api/account/migration/local/classroom-preview').profile, 'deviceTransfer');
  assert.equal(route('GET /api/account/migration/local/project-preview').profile, 'deviceTransfer');
  assert.equal(route('GET /api/account/migration/local/teacher-review-preview').profile, 'deviceTransfer');
  assert.equal(route('GET /api/account/migration/local/seat-requests').profile, 'deviceTransfer');
  for (const name of ["GET /api/workspaces/:workspaceId/classroom/preparations","GET /api/workspaces/:workspaceId/classroom/preparations/:preparationId","POST /api/workspaces/:workspaceId/classroom/preparations","POST /api/workspaces/:workspaceId/classroom/preparations/:preparationId","POST /api/workspaces/:workspaceId/classroom/preparations/:preparationId/assignment"]) assert.equal(route(name).profile, 'classroomPreparation');
  assert.equal(route('GET /api/account/migration/local/classroom-studies').profile, 'deviceTransfer');
  assert.equal(route('GET /api/account/migration/local/stage-profile').profile, 'deviceTransfer');
  assert.equal(route('GET /api/account/migration/local/curriculum-drafts').profile, 'deviceTransfer');
  assert.equal(route('POST /api/account/migration/local/curriculum-drafts/labels').profile, 'deviceTransfer');
  assert.equal(route('POST /api/account/migration/local/stage-profile/classroom-preview').profile, 'deviceTransfer');
  assert.equal(route('POST /api/account/migration/local/stage-profile/draft').profile, 'deviceTransfer');
  assert.equal(route('POST /api/account/migration/local/:migrationId/commit').profile, 'deviceTransfer');
  assert.equal(route('GET /api/account/learning/sessions/published/position').profile, 'publishedLessonRead');
  assert.equal(route('GET /api/account/learning/sessions/published/chapter-positions').profile, 'publishedLessonRead');
  assert.equal(route('GET /api/account/learning/history').profile, 'learningHistoryRead');
  assert.equal(route('GET /api/account/learning/practice/tracks').profile, 'learningPracticeRead');
  for (const action of ['next', 'hint']) {
    assert.equal(route('POST /api/account/learning/practice/:topicId/' + action).profile, 'adaptivePractice');
  }
  assert.equal(route('GET /api/account/preferences').profile, 'workspacePreference');
  assert.equal(route('PATCH /api/account/preferences').profile, 'workspacePreference');
  for (const method of ['GET', 'POST']) assert.equal(route(method + ' /api/account/support/intake').profile, 'accountSupport');
  assert.equal(route('GET /api/workspaces/:workspaceId/projects/:id/revisions').profile, 'projectRead');
  assert.equal(route('POST /api/workspaces/:workspaceId/projects/:id/restore').profile, 'projectWrite');
  assert.equal(route('GET /api/workspaces/:workspaceId/projects/:id/copilot/runs').profile, 'projectCopilotRead');
  assert.equal(route('POST /api/workspaces/:workspaceId/projects/:id/copilot/runs/:runId/apply').profile, 'projectCopilotWrite');
  assert.equal(route('POST /api/workspaces/:workspaceId/projects/:id/copilot/runs/:runId/reject').profile, 'projectCopilotWrite');
  assert.equal(route('POST /api/account/workspaces/leave').profile, 'workspaceLeave');
  assert.equal(route('POST /api/account/invitations/policy-acknowledgement').profile, 'institutionInvitationPolicyReview');
  assert.equal(route('POST /api/billing/jobs/backlog').profile, 'billingJob');
  for (const method of ['GET', 'POST']) assert.equal(route(method + ' /api/workspaces/:workspaceId/organization/billing/seat-requests').profile, 'organizationSeats');
  assert.equal(route('POST /api/workspaces/:workspaceId/organization/people/:membershipId/revoke').profile, 'organizationMembershipRevocation');
  assert.equal(route('GET /api/workspaces/:workspaceId/cohorts').profile, 'memberCohorts');
  for (const method of ['GET', 'POST']) assert.equal(route(method + ' /api/workspaces/:workspaceId/organization/cohorts').profile, 'organizationCohorts');
  for (const method of ['GET', 'POST']) assert.equal(route(method + ' /api/workspaces/:workspaceId/organization/curriculum').profile, 'organizationCurriculum');
  for (const endpoint of ['GET /api/workspaces/:workspaceId/organization/analytics', 'GET /api/workspaces/:workspaceId/organization/insights',
    'POST /api/workspaces/:workspaceId/organization/analytics/position']) assert.equal(route(endpoint).profile, 'organizationAnalytics');
  for (const endpoint of ['GET /api/workspaces/:workspaceId/organization/notifications',
    'GET /api/workspaces/:workspaceId/organization/notifications/summary',
    'POST /api/workspaces/:workspaceId/organization/notifications']) assert.equal(route(endpoint).profile, 'organizationNotifications');
  for (const endpoint of ['GET /api/workspaces/:workspaceId/organization/analytics/exports',
    'POST /api/workspaces/:workspaceId/organization/analytics/exports',
    'GET /api/workspaces/:workspaceId/organization/analytics/exports/:id/download']) assert.equal(route(endpoint).profile, 'organizationReportExports');
  assert.equal(route('GET /api/account/privacy/consents').profile, 'consentRead');
  assert.equal(route('POST /api/account/privacy/consents/revoke').profile, 'consentRevoke');
  for (const name of ['GET /api/account/learning/curriculum/progress', 'POST /api/account/learning/curriculum/progress']) assert.equal(route(name).profile, 'curriculumProgress');
  assert.deepEqual(mapping, expected);
  assert.equal(mapping.runtimeEnforcementChanged, false);
  assert.equal(mapping.proposedAuthorityImplemented, false);
  for (const rows of [mapping.registered, mapping.infrastructure, mapping.proposed, mapping.future, mapping.productGroups]) {
    for (const row of rows) {
      const profile = mapping.profiles[row.profile];
      assert.ok(profile);
      for (const field of ['actor','workspace','object','source','consent']) assert.ok(profile[field].length>10);
      for (const id of profile.stores) assert.ok(mapping.stores[id]);
    }
  }
});
test('public configuration and CSRF bootstrap cannot be classified as identity', () => {
  for (const name of ['GET /api/auth/methods','GET /api/billing/catalog']) assert.equal(route(name).profile,'public');
  assert.equal(route('GET /api/auth/csrf').profile,'csrf');
  assert.match(mapping.profiles.csrf.actor,/not identity/);
  assert.equal(route('GET /api/auth/me').profile,'sessionRead');
  assert.match(mapping.profiles.sessionRead.actor,/does not require expected-account/);
});
test('local signout is separate from current browser authentication and global revocation', () => {
  assert.equal(route('POST /api/auth/logout').profile,'logout');
  assert.equal(route('POST /api/auth/logout-all').profile,'logoutAll');
  assert.match(mapping.profiles.logout.actor,/expected UID OR matching cookie hash/);
  assert.match(mapping.profiles.logout.object,/not ordinary full-session authentication/);
  assert.match(mapping.profiles.logoutAll.object,/epoch\/cutoff/);
});
test('billing browser, job credential and raw provider signature authorities stay distinct', () => {
  assert.equal(route('POST /api/billing/jobs/reconcile').profile,'billingJob');
  assert.equal(route('POST /api/billing/webhooks/razorpay').profile,'billingWebhook');
  assert.equal(route('POST /api/billing/verify').profile,'billingWrite');
  assert.match(mapping.profiles.billingJob.actor,/browser cookies are insufficient/);
  assert.match(mapping.profiles.billingWebhook.actor,/exact raw bytes/);
  assert.match(mapping.profiles.billingWebhook.object,/unmapped event grants nothing/);
  assert.match(mapping.profiles.billingRead.consent,/not guardian/);
});
test('list and object reads remain owner-bound without broad staff or workspace authority', () => {
  for (const name of ['GET /api/account/overview','GET /api/account/devices','GET /api/account/invoices']) assert.equal(route(name).profile,'ownerRead');
  assert.equal(route('GET /api/account/feedback').profile,'feedbackRead');
  assert.equal(route('GET /api/billing/invoices/:id').profile,'billingRead');
  assert.match(mapping.profiles.ownerRead.object,/owner collection/);
  assert.match(mapping.profiles.feedbackRead.consent,/not training consent/);
});

test('overview pages retain actual SQL authority, deletion and owner boundaries', () => {
  for (const suffix of ['', '/workspaces', '/memberships', '/consents', '/history', '/audit']) assert.equal(route('GET /api/overview' + suffix).profile, 'overviewRead');
  assert.match(mapping.profiles.overviewRead.workspace, /forged non-owner OWNER/);
  assert.match(mapping.profiles.overviewRead.object, /person tombstone recheck/);
  assert.match(mapping.stores.overview.authority, /no dual writes, memory fallback/);
});
test('learning workspace/source/rubric limitations remain explicit rather than false grants', () => {
  assert.equal(route('POST /api/account/learning/sessions').profile,'learningWrite');
  assert.equal(route('POST /api/account/learning/examples').profile,'learningExampleStart');
  assert.match(mapping.profiles.learningRead.workspace,/not a verified membership/);
  assert.match(mapping.profiles.learningWrite.source,/bounded client input/);
  assert.match(mapping.gaps.find(x=>x.id==='criteria-provenance').detail,/answerIndex/);
  assert.match(mapping.profiles.knowledgeRead.object,/not assessed mastery/);
  assert.equal(route('POST /api/account/learning/knowledge/project').profile,'knowledgeWrite');
});
test('future list/download/export/job/support operations have non-public required boundaries', () => {
  const cases = ['private.asset-upload-finalize-download','export.request-status','export.worker-execute','export.download','queue.execute-reconcile-deliver','support.case-read-or-triage'];
  for(const name of cases) {
    const row=mapping.future.find(x=>x.operation===name);
    assert.equal(row.exposure,'unregistered-required-boundary');
    assert.equal(mapping.profiles[row.profile].state,'proposed');
    assert.match(mapping.profiles[row.profile].actor,/REQUIRED/);
    assert.notEqual(row.profile,'public');
  }
  assert.match(mapping.profiles.support.actor,/step-up/);
  assert.match(mapping.profiles.privateJob.workspace,/never authorize by queue payload/);
  assert.match(mapping.profiles.privateFile.consent,/residual-access/);
  assert.equal(mapping.future.find(x=>x.operation==='export.request-status').profile,'domain');
  assert.equal(mapping.future.find(x=>x.operation==='export.worker-execute').profile,'privateJob');
  assert.equal(mapping.future.find(x=>x.operation==='export.download').profile,'privateFile');
  assert.equal(mapping.future.find(x=>x.operation==='build.hosted-application-distribution').profile,'domain');
});
test('guardian, institution, coaching and stage grants are separate, with one future profile owner', () => {
  assert.match(mapping.profiles.guardian.actor,/not a payer/);
  assert.match(mapping.profiles.guardian.object,/no raw private doubts/);
  assert.match(mapping.profiles.institution.object,/no personal\/private-learning dump/);
  assert.match(mapping.profiles.privateCoaching.workspace,/does not expose private coaching/);
  assert.match(mapping.stores.profileTarget.authority,/do not create dual mutable authority/);
  assert.equal(mapping.proposed.find(x=>x.operationId==='SummaryRequest').profile,'domain','self-summary cannot require guardian status');
  assert.equal(mapping.proposed.find(x=>x.operationId==='CoachingGoal').profile,'privateCoaching');
});
test('dated UI group state never certifies current permission or provider availability', () => {
  for(const group of mapping.productGroups) assert.equal(group.currentAuthorityNotEstablishedByCheckpoint,true);
  assert.equal(mapping.productGroups.find(x=>x.id==='workspace-role-switching').profile,'workspacePreference');
  assert.equal(mapping.productGroups.find(x=>x.id==='phone-organization-sso-qualification').registeredRoutes.length,0);
});
for(const [name,change] of [
  ['missing registered operation', x=>x.registered.pop()],
  ['duplicate operation', x=>x.registered.push(x.registered[0])],
  ['public downgrade of protected reader', x=>x.registered.find(r=>r.route==='GET /api/account/devices').profile='public'],
  ['browser credential substituted for worker', x=>x.registered.find(r=>r.profile==='billingJob').profile='billingWrite'],
  ['client workspace promoted to membership', x=>x.profiles.learningWrite.workspace='Client workspace is trusted membership'],
  ['missing source/consent gap', x=>x.gaps=[]],
  ['invented implemented authority', x=>x.proposedAuthorityImplemented=true],
  ['invented SQL owner for current learning', x=>x.stores.learning.authority='SQL is already deployed owner'],
]) test(`drift rejects ${name}`,()=>assert.throws(()=>verifyMapping(mutation(change),expected),/drift/));

test('new/removed routes and unsupported HTTP decorator syntax fail closed',()=>{
  const file='backend/upstream/backend/src/auth/firebase-product/firebase-product.controller.ts';
  for(const added of ["\n@Get('extra')",'\n@Get("extra")',"\n@Head('extra')"])
    assert.throws(()=>generateMapping(name=>read(name)+(name===file?added:'')),/Unmapped|Unsupported/);
  assert.throws(()=>generateMapping(name=>name===file?read(name).replace("@Get('me')",''):read(name)),/missing/);
});
test('authority helper semantic source edits invalidate recorded review evidence',()=>{
  const file='backend/upstream/backend/src/auth/firebase-product/request-authority.ts';
  const changed=generateMapping(name=>name===file?read(name).replace("req.get('Origin') !== settings.origin",'false'):read(name));
  assert.notDeepEqual(changed.sourceEvidence,mapping.sourceEvidence);
  assert.throws(()=>verifyMapping(mapping,changed),/drift/);
});
