import React from 'react';
import { PassThrough } from 'node:stream';
import { renderToPipeableStream } from 'react-dom/server';
import { createStaticHandler, createStaticRouter, StaticRouterProvider } from 'react-router-dom';
import App, { productRoutes } from './App';
import { authLink, linkForDestination, safeReturnTo } from './lib/authReturnTo';
import { ROUTE_META } from './lib/routeMeta';
import { createConnectedWorkspaces, workspacePages } from './services/connectedWorkspaces';
import { workspaceSettingsKey } from './services/settingsPreferences';
import { privacyRequestsClient, privacyRequestsKey } from './services/privacyRequestsClient';
import { createConsentClient, consentsKey } from './services/consentClient';
import { createPrivacyPolicyClient, privacyPolicyKey } from './services/privacyPolicyClient';
import { seatHistoryCursor, seatRequestsClient, seatRequestsKey } from './services/seatRequestsClient';
import { cohortSelection, cohortsClient, cohortsKey } from './services/organizationCohortsClient';
import { memberCohortSelection, memberCohortsClient, memberCohortsEnabled, memberCohortsKey } from './services/memberCohortsClient';
import { organizationCurriculumClient, organizationCurriculumKey, organizationCurriculumSelection } from './services/organizationCurriculumClient';
import { organizationAnalyticsClient, organizationAnalyticsKey, organizationAnalyticsSelection } from './services/organizationAnalyticsClient';
import { organizationExportClient, organizationExportKey } from './services/organizationExportClient';
import { organizationInboxAccess, organizationNoticeKey, organizationNoticeSelection, organizationNoticeSummaryKey,
  organizationNotificationMode, organizationNotificationsClient } from './services/organizationNotificationsClient';
import { auditSelection, orgAuditKey, organizationClient, orgPeopleKey, peopleSelection } from './services/organizationClient';
import { invitationCursor, organizationInvitations, organizationInvitationsKey } from './services/organizationInvitations';
import { careerClient, careerKey, careerSelection, loadCareerPage, portfolioKey, readPortfolio } from './services/careerClient';
import { accountUpdatesClient, inboxKey, inboxSelection, noticeSummaryKey } from './services/accountUpdatesClient';
import { createPersonalCurriculum } from './services/personalCurriculum';
import { continuityClient, supportsContinuityHome } from './services/continuityClient';
import { hostedOrigin, recommendationsPaused } from './lib/workspaceProvider';
import { WorkspaceHostContext } from './lib/workspace-host-context';
import { privateProjects } from './services/privateProjects';
import { sourceRevisionParameter } from './services/projectSourceClient';
import { preloadProjectRuns } from './services/projectRunClient';
import { deploymentAddress, readProjectRelease } from './services/projectDeploymentClient';
import { copilotAddress } from './services/projectCopilotClient';
import { classroomClient, classroomId, classroomRole, classroomSelection, learnerDirectorySelection, loadClassroomPage, preparationKey, preparationListKey, preparationSelection, teachingInsightsAfter } from './services/classroomClient';
import { curriculumCatalogSelection } from './services/classroomCurriculum';
import { createLearningClosure, listPracticeQueue, listPracticeTracks, listRecentLearning, listSavedLearning } from './services/connectedLearning';
import { chapterStudyPage, chapterStudyPositionsKey, learningResumeClient, publishedStudyPositionKey, readChapterStudyPositions,
  readLearningIntelligence, readPublishedStudyPosition } from './services/learningResumeClient';
import { curriculumDraftSelection, earlierClassroomStudySelection, earlierClassroomSubmissionSelection, localMigrationClient, mentorHistorySelection } from './services/localMigrationClient';
import { createLearningLibrary, createReadingPositionClient } from './services/learningLibrary';
import { accountLocale, workspaceErrorCopy, workspaceErrorKey } from './hooks/ConnectedWorkspaceProvider';
import { readFailure } from './lib/readRecovery';
import { guideClient, guideConversationKey, guideHistoryKey, guideSelection, resolvedGuideSelection } from './services/guideClient';
import { liveVoiceClient, voiceScopeKey } from './services/liveVoiceClient';
import { requestReference } from './lib/requestReference';
import { guardianClient, guardianKey, guardianMode, guardianSelection, loadGuardianPage } from './services/guardianClient';

const handler = createStaticHandler(productRoutes);

async function projectPage(url, accountId, workspaceId, read) {
  const projectId = url.searchParams.get('project') ?? url.searchParams.get('artifact');
  const activityId = url.searchParams.get('activity');
  const sourceRevision = url.searchParams.get('revision');
  const result = { workspaceId, projectId, activityId, sourceRevision };
  try {
    const profile = await read('/auth/me?passive=1&projectFeatures=1', { accountId });
    if (profile?.id !== accountId || typeof profile.workspace_features?.private_projects !== 'boolean') throw Error();
    result.features = profile.workspace_features;
    if (!result.features.private_projects) return result;
    const client = privateProjects({ personId: accountId, workspaceId }, () => accountId, () => true, read, result.features);
    if (!projectId) result.page = await client.list();
    else {
      const reviewId = url.searchParams.get('review');
      const positionRead = client.position?.read(projectId, activityId);
      const historyRead = positionRead?.then(position => position?.open && position.step === 'history'
        ? client.history(projectId) : null).catch(() => null);
      const runsRead = client.runs && Promise.resolve(positionRead).then(position => {
        const run = position?.open ? position.run : null;
        const selected = url.searchParams.get('run') ?? run?.runId;
        return preloadProjectRuns(client.runs, projectId, selected, selected === run?.runId ? run?.sequence : undefined);
      }).catch(() => ({ error: 'retry' }));
      const [record, position, source, runs, deployments, review, copilot, history] = await Promise.all([client.current(projectId), positionRead,
        client.sources?.read(projectId, { revision: sourceRevisionParameter(sourceRevision) })
          .then(draft => ({ draft }), error => ({ unavailable: [401, 403, 404].includes(error?.status) })),
        runsRead,
        client.deployments?.list(projectId).catch(() => null),
        client.deployments && reviewId ? client.deployments.review(projectId, reviewId).catch(() => null) : null,
        client.copilot?.state(projectId, copilotAddress(url.searchParams.get('copilot')))
          .then(value => ({ value }), error => ({ error: [401, 403, 404].includes(error?.status) ? 'unavailable' : 'retry' })),
        historyRead]);
      result.record = record;
      result.position = position;
      result.history = history;
      result.source = source;
      result.runs = runs;
      result.deployments = deployments;
      result.review = review;
      result.copilot = copilot;
    }
  } catch (error) {
    result.failed = true;
    result.requestId = requestReference(error?.requestId);
  }
  return result;
}

async function learningPage(url, account, workspace, read, preference) {
  const { pathname, searchParams } = url;
  const workspaceId = workspace.id;
  const personalOwner = workspace.isPersonal && workspace.role === 'OWNER';
  const uid = account.id;
  const currentAccount = () => uid;
  const request = (path, options) => read('/account/learning' + path, options);
  const history = () => listRecentLearning(uid, { workspaceId, currentAccount, request });
  const curriculum = createPersonalCurriculum(currentAccount, read);
  const homeRoute = ['/dashboard', '/dashboard/', '/dashboard/home'].includes(pathname);
  const home = personalOwner && homeRoute && account.identity === 'student';
  const learn = personalOwner && pathname === '/dashboard/learn' &&
    !(searchParams.get('view') === 'earlier-outlines' && account.account_features?.curriculum_draft_transfer);
  const curriculumLearner = ['student', 'professional'].includes(account.identity);
  const practice = personalOwner && pathname === '/dashboard/practice';
  const ask = personalOwner && pathname === '/dashboard/ask';
  const build = personalOwner && pathname === '/dashboard/build' && !searchParams.has('project') && !searchParams.has('artifact');
  const explore = pathname === '/dashboard/explore';
  const library = pathname === '/dashboard/learn/sources';
  const sessionId = searchParams.get(ask || build ? 'learning' : 'session');
  const queries = [];
  function add(kind, parts, result) {
    addQuery(['account', uid, kind, workspaceId, ...parts], result);
  }
  function addQuery(key, result) {
    queries.push(result.then(data => ({ key, data }), cause => {
      const status = Number.isInteger(cause?.status) ? cause.status : 503;
      const code = ['library_unavailable', 'edition_changed', 'curriculum_source_changed', 'curriculum_place_unconfirmed', 'guide_disabled', 'guide_unavailable', 'guide_store_unavailable'].includes(cause?.code)
        ? cause.code : undefined;
      return { key, error: { ...readFailure(cause), status, code } };
    }));
  }
  const family = guardianMode(account, workspace, pathname);
  if (family) {
    const selection = guardianSelection(searchParams);
    const client = guardianClient(uid, workspaceId, currentAccount, read);
    addQuery(guardianKey(uid, workspaceId, family, selection), loadGuardianPage(client, family, selection, account));
  }
  if (preference.settings) {
    const client = createConnectedWorkspaces(currentAccount, read);
    addQuery(workspaceSettingsKey(uid, workspaceId), client.workspaceSettings(uid, workspaceId));
  }
  if (homeRoute && supportsContinuityHome(account.identity) && !recommendationsPaused(account.identity, url.host)) {
    const client = continuityClient({ accountId: uid, workspaceId, identity: account.identity }, currentAccount,
      (path, options) => read('/workspaces' + path, options));
    add('continuity-next', [account.identity], client.next());
  }
  if (pathname === '/dashboard/prepare' && account.identity === 'teacher') {
    const { lesson, after } = preparationSelection(searchParams);
    const classes = classroomClient({ personId: uid, workspaceId, role: 'teacher' }, () => true, currentAccount, read);
    addQuery(preparationListKey(uid, workspaceId, after), classes.preparations(after));
    if (classroomId(lesson)) addQuery(preparationKey(uid, workspaceId, lesson), classes.preparation(lesson));
  }
  if (pathname === '/dashboard/cohorts' && memberCohortsEnabled(account, workspace)) {
    const selection = memberCohortSelection(searchParams);
    const client = memberCohortsClient(uid, workspaceId, currentAccount, read);
    addQuery(memberCohortsKey(uid, workspaceId, selection), client.list(selection));
  }
  if (account.identity === 'organization' && account.account_features?.organization && !workspace.isPersonal) {
    const client = organizationClient(uid, workspaceId, currentAccount, read);
    if (pathname === '/dashboard/people') {
      const selection = peopleSelection(searchParams);
      addQuery(orgPeopleKey(uid, workspaceId, selection), client.people(selection));
      if (account.account_features.institution_invitations && ['OWNER', 'ADMIN'].includes(workspace.role)) {
        const after = invitationCursor(searchParams);
        const invitations = organizationInvitations(uid, workspaceId, currentAccount, read);
        addQuery(organizationInvitationsKey(uid, workspaceId, after), invitations.page(after));
      }
    }
    if (pathname === '/dashboard/subscription' && account.account_features.organization_seat_requests && workspace.role === 'OWNER') {
      const after = seatHistoryCursor(searchParams);
      const seats = seatRequestsClient(uid, workspaceId, currentAccount, read);
      addQuery(seatRequestsKey(uid, workspaceId, after), seats.list(after));
    }
    if (pathname === '/dashboard/cohorts' && account.account_features.organization_cohorts && ['OWNER','ADMIN'].includes(workspace.role)) {
      const selection = cohortSelection(searchParams);
      const cohorts = cohortsClient(uid, workspaceId, currentAccount, read);
      addQuery(cohortsKey(uid, workspaceId, selection), cohorts.list(selection));
    }
    if (['/dashboard/curriculum', '/dashboard/library'].includes(pathname) && account.account_features.organization_curriculum &&
        ['OWNER', 'ADMIN'].includes(workspace.role)) {
      const selection = organizationCurriculumSelection(searchParams);
      const curriculum = organizationCurriculumClient(uid, workspaceId, currentAccount, read);
      addQuery(organizationCurriculumKey(uid, workspaceId, selection), curriculum.list(selection));
    }
    if (['/dashboard/analytics','/dashboard/insights'].includes(pathname) && account.account_features.organization_analytics &&
        ['OWNER','ADMIN'].includes(workspace.role)) {
      const mode = pathname === '/dashboard/insights' ? 'insights' : 'analytics';
      const selection = organizationAnalyticsSelection(searchParams);
      const analytics = organizationAnalyticsClient(uid, workspaceId, currentAccount, read);
      const analyticsResult = analytics.list(mode, selection);
      addQuery(organizationAnalyticsKey(uid, workspaceId, mode, selection), analyticsResult);
      if (account.account_features.organization_report_exports) {
        const { report } = await analyticsResult.catch(() => ({}));
        if (report) {
          const exports = organizationExportClient(uid, workspaceId, report.id, report.sourceRevision, currentAccount, read);
          addQuery(organizationExportKey(uid, workspaceId, report.id, report.sourceRevision), exports.status());
        }
      }
    }
    if (pathname === '/dashboard/audit') {
      const selection = auditSelection(searchParams);
      addQuery(orgAuditKey(uid, workspaceId, selection), client.audit(selection));
    }
  }
  if (pathname === '/dashboard/privacy') {
    const consentClient = createConsentClient({ getAccountId: currentAccount,
      request: (path, options) => read('/account/privacy/consents' + path, options) });
    const policyClient = createPrivacyPolicyClient({ getAccountId: currentAccount,
      request: (path, options) => read('/account/privacy' + path, options) });
    addQuery(consentsKey(uid), consentClient.list());
    addQuery(privacyPolicyKey(uid), policyClient.read());
    if (account.account_features?.privacy_exports || account.account_features?.privacy_deletions) {
      addQuery(privacyRequestsKey(uid), privacyRequestsClient(uid, currentAccount, read).status());
    }
  }
  const organizationNotifications = organizationNotificationMode(account);
  if (organizationNotifications && organizationInboxAccess(workspace)) {
    const client = organizationNotificationsClient(uid, workspaceId, currentAccount, read);
    if (pathname === '/dashboard/notifications') {
      const selection = organizationNoticeSelection(searchParams);
      const inbox = client.list(selection);
      addQuery(organizationNoticeKey(uid, workspaceId, selection), inbox);
      addQuery(organizationNoticeSummaryKey(uid, workspaceId),
        inbox.then(({ unread, through }) => ({ version: 1, uid, workspaceId, unread, through })));
    } else addQuery(organizationNoticeSummaryKey(uid, workspaceId), client.summary());
  }
  if (account.account_features?.notifications && !organizationNotifications) {
    const client = accountUpdatesClient(uid, currentAccount, read);
    const selection = inboxSelection(searchParams);
    if (pathname === '/dashboard/notifications') {
      const inbox = client.inbox(selection);
      addQuery(inboxKey(uid, selection), inbox);
      addQuery(noticeSummaryKey(uid), inbox.then(({ unread, through }) => ({ version: 1, uid, unread, through })));
    } else addQuery(noticeSummaryKey(uid), client.summary());
  }
  const teachingGrowth = pathname === '/dashboard/growth' && account.identity === 'teacher' && workspace.isPersonal && workspace.role === 'OWNER';
  if (teachingGrowth || account.identity === 'professional' && ['/dashboard/career', '/dashboard/growth'].includes(pathname)) {
    const selection = careerSelection(searchParams);
    if (!teachingGrowth && pathname === '/dashboard/growth' && !selection.step) selection.step = 'review';
    const client = careerClient(uid, workspaceId, currentAccount, read, teachingGrowth);
    addQuery(careerKey(uid, workspaceId, selection.goal, selection.step, selection.page, teachingGrowth,
      selection.direction, selection.directionAfter), loadCareerPage(client, selection));
  }
  const share = /^\/dashboard\/portfolio\/([^/]+)$/.exec(pathname);
  if (share) addQuery(portfolioKey(uid, share[1]), readPortfolio(uid, share[1], currentAccount, read));
  if (pathname === '/dashboard/insights' && account.identity === 'teacher') {
    const after = teachingInsightsAfter(searchParams);
    const teaching = classroomClient({ personId: uid, workspaceId, role: account.identity }, () => true, currentAccount, read);
    add('teaching-insights', [after], teaching.insights(after));
  }
  if (home || (ask && !sessionId)) add('learning-overview', [], history());
  if (home || practice) {
    add('practice-queue', [], listPracticeQueue(uid, { workspaceId, currentAccount, request })
      .then(page => ({ pages: [page], pageParams: [null] })));
  }
  const progress = personalOwner && pathname === '/dashboard/progress' && account.identity !== 'parent';
  if (learn || practice || progress) add('saved-learning', [null], history());
  if (practice || progress) add('practice-tracks', [], listPracticeTracks(uid, { workspaceId, currentAccount, request })
    .then(page => ({ pages: [page], pageParams: [null] })));
  function addVoice(id, context, allowed) {
    const client = liveVoiceClient(uid, workspaceId, id, currentAccount, (path, options) => read('/workspaces' + path, options));
    addQuery(voiceScopeKey(uid, workspaceId, id), context.then(value => allowed(value) ? client.read() : null));
  }
  if (sessionId && (learn || ask || build)) {
    const lesson = learningResumeClient({ accountId: uid, workspaceId, sessionId }, currentAccount, request).read();
    add('lesson-position', [sessionId], lesson);
    if (learn) {
      addQuery(['account', uid, 'learning-intelligence'], lesson.then(view => view.publishedLesson
        ? readLearningIntelligence(uid, currentAccount, undefined, (path, options) => read('/system' + path, options))
        : null));
      addVoice('lesson-' + sessionId, lesson, value => value.publishedLesson && value.session.status === 'active');
    }
  }
  const learningOutline = learn && !sessionId && curriculumLearner && searchParams.get('view') !== 'history';
  let recentReading = home;
  if (home || learningOutline) {
    const node = learn ? searchParams.get('node') : null;
    const outline = node ? curriculum.node(uid, workspaceId, node) : curriculum.overview(uid, workspaceId);
    add('personal-curriculum', [node || 'root'], outline);
    // PersonalCurriculum reads the recent list on the shelf and subject pages.
    recentReading = !node;
    if (node) {
      const selected = await outline.catch(() => null);
      recentReading = selected?.node?.kind === 'subject';
      if (selected?.node?.kind === 'topic') {
        const edition = selected.release.manifestDigest;
        addQuery(publishedStudyPositionKey(uid, workspaceId, node, edition),
          readPublishedStudyPosition({ accountId: uid, workspaceId, topicId: node, edition }, currentAccount, undefined, request));
      } else if (selected?.node?.kind === 'chapter' && selected.children.length) {
        const edition = selected.release.manifestDigest;
        const { afterTopic } = chapterStudyPage(selected.children, searchParams.get('afterTopic'));
        addQuery(chapterStudyPositionsKey(uid, workspaceId, node, edition, afterTopic),
          readChapterStudyPositions({ accountId: uid, workspaceId, chapterId: node, edition, afterTopic }, currentAccount, undefined, request));
      }
    }
  }
  if (recentReading) add('recent-curriculum-reading', [], curriculum.progress(uid, workspaceId, undefined, { includeRecent: true }));
  else if (learningOutline || (ask && !sessionId)) add('personal-curriculum-place', [], curriculum.progress(uid, workspaceId));
  const canTransfer = personalOwner && ['student', 'professional', 'teacher'].includes(account.identity) ||
    !workspace.isPersonal && workspace.role === 'OWNER' && account.identity === 'organization' && account.account_features?.organization_seat_requests;
  if (canTransfer && ['/dashboard/settings', '/dashboard/personalization'].includes(pathname)) {
    const transfer = localMigrationClient(uid, workspaceId, currentAccount, (path, options) => read('/account/migration/local' + path, options));
    add('device-transfer', [], transfer.status());
  }
  if (pathname === '/dashboard/ask') {
    const scope = guideSelection(searchParams);
    const client = guideClient(uid, workspaceId, currentAccount, (path, options) => read('/workspaces' + path, options));
    const list = client.list(scope);
    addQuery(guideHistoryKey(uid, workspaceId, scope), list);
    const { id, before } = resolvedGuideSelection(scope, await list.catch(() => null));
    if (id) {
      const detail = client.detail(id, undefined, before);
      addQuery(guideConversationKey(uid, workspaceId, id, before), detail);
      if (!before) addVoice('guide-' + id, detail, value => !value.conversation.archivedAt && !value.context?.historical);
    }
  }
  if (library || explore) {
    const locale = accountLocale(account, preference);
    if (library && sessionId) {
      add('saved-source', [sessionId], createLearningClosure(currentAccount, request).source(uid, sessionId, workspaceId));
    } else {
      const node = library ? searchParams.get('node') : null;
      const after = searchParams.get('after');
      const edition = library ? searchParams.get('edition') : null;
      const readingAfter = library ? searchParams.get('readingAfter') : null;
      const scope = { accountId: uid, workspaceId, locale };
      const catalog = createLearningLibrary(currentAccount, read)({ ...scope, node, after, edition, readingAfter });
      add('source-library', [locale, node, after, edition, readingAfter], catalog);
      if (library) {
        if (!node) {
          const savedAfter = searchParams.get('savedAfter');
          add('library-sessions', [savedAfter], listSavedLearning(uid, { workspaceId, after: savedAfter, request }));
        }
        if (!node || (await catalog.catch(() => null))?.trail.at(-1)?.kind === 'topic') {
          add('library-position', [locale], createReadingPositionClient(currentAccount, read).read(scope));
        }
      }
    }
  }
  return Promise.all(queries);
}

// Cold Vite imports for Prepare can outlast React's render deadline. On the
// paired teacher server, let the client load its workspace and classroom once.
function clientPrepare(url, account) {
  return import.meta.env?.DEV && url.origin === 'http://teacher.localhost:5198'
    && url.pathname === '/dashboard/prepare' && account?.identity === 'teacher'
    && account.onboarding_complete === true && account.id.length > 0;
}

async function pageSession(url, read) {
  let account;
  try {
    account = await read('/auth/me?passive=1');
    if (typeof account?.id !== 'string' || typeof account.onboarding_complete !== 'boolean') throw Error();
  } catch (error) {
    return { account: null, ...(error?.status !== 401 && { unavailable: true, failure: readFailure(error), requestId: requestReference(error?.requestId) }) };
  }
  const session = { account };
  if (url.pathname === '/onboarding/verification' && account.account_features?.admission) {
    session.admissionConnections = await read('/auth/admission/connections', { accountId: account.id }).catch(() => null);
  }
  if (!account.onboarding_complete || !url.pathname.startsWith('/dashboard') || clientPrepare(url, account)) return session;
  session.path = url.pathname + url.search;
  const uid = account.id;
  try {
    const client = createConnectedWorkspaces(() => uid, read);
    const workspaces = [];
    let firstPage;
    for await (const page of workspacePages(client.list, uid)) {
      firstPage ??= page;
      workspaces.push(...page.items);
    }
    const personal = workspaces.find(row => row.isPersonal && row.role === 'OWNER');
    if (!personal) return session;
    const preference = await client.preferences(uid);
    const active = workspaces.find(row => row.id === preference.lastWorkspaceId) || personal;
    session.workspace = { status: 'ready', workspaces, activeId: active.id, preference, error: '' };
    if (url.pathname === '/dashboard/learn' && url.searchParams.get('view') === 'earlier-outlines' &&
        account.account_features?.curriculum_draft_transfer && ['student', 'teacher', 'professional'].includes(account.identity)) {
      const { draft, after, invalid } = curriculumDraftSelection(url.searchParams);
      if (!invalid) {
        const transfer = localMigrationClient(uid, personal.id, () => uid, (path, options) => read('/account/migration/local' + path, options));
        session.curriculumDrafts = await transfer.curriculumDrafts({ draft, after }).then(
          data => ({ workspaceId: personal.id, draft, after, data }),
          error => ({ workspaceId: personal.id, draft, after, ...(error?.status === 404 ? { unavailable: true } : { retry: true }) }));
      }
    }
    if (url.pathname === '/dashboard/profile' && url.searchParams.get('view') === 'learning-stage' &&
        account.account_features?.stage_profile_transfer && ['student', 'professional'].includes(account.identity)) {
      const after = url.searchParams.get('after') || undefined;
      const transport = (path, options) => read('/account/migration/local' + path, options);
      const transfer = localMigrationClient(uid, personal.id, () => uid, transport);
      session.stageProfile = await transfer.stageProfile(after).then(
        data => ({ workspaceId: personal.id, after, data }),
        () => ({ workspaceId: personal.id, after, retry: true }));
    }
    if (url.pathname === '/dashboard/personalization' && url.searchParams.get('view') === 'earlier-mentor' &&
        account.account_features?.mentor_history_transfer && ['student', 'teacher', 'professional'].includes(account.identity)) {
      const selection = mentorHistorySelection(url.searchParams);
      const transfer = localMigrationClient(uid, personal.id, () => uid, (path, options) => read('/account/migration/local' + path, options));
      session.mentorHistory = await transfer.mentorHistory(selection).then(
        data => ({ workspaceId: personal.id, ...selection, data }),
        () => ({ workspaceId: personal.id, ...selection, retry: true }));
    }
    const classPath = /^\/dashboard\/class\/([^/]+)$/.exec(url.pathname);
    const classroomView = url.searchParams.get('view');
    if (url.pathname === '/dashboard/classes' && ['earlier-study', 'earlier-submissions'].includes(classroomView)) {
      const submissions = classroomView === 'earlier-submissions';
      const field = submissions ? 'classroomSubmissionArchive' : 'classroomStudyArchive';
      const workspaceId = active.id;
      const unavailable = { workspaceId, unavailable: true };
      if (active.id !== personal.id || classroomRole(account.identity) !== 'learner' || !account.account_features?.classroom_study_transfer) {
        session[field] = unavailable;
      } else {
        const transfer = localMigrationClient(uid, workspaceId, () => uid, (path, options) => read('/account/migration/local' + path, options));
        const archive = submissions ? transfer.earlierSubmissions(earlierClassroomSubmissionSelection(url.searchParams))
          : transfer.earlierStudies(earlierClassroomStudySelection(url.searchParams));
        session[field] = await archive.then(
          data => ({ workspaceId, data }),
          error => [400, 401, 403, 404, 409].includes(error?.status) ? unavailable : { workspaceId, retry: true });
      }
    } else if (classPath || ['/dashboard/classes', '/dashboard/prepare'].includes(url.pathname)) {
      const scope = { personId: uid, workspaceId: active.id, role: account.identity };
      const unavailable = { workspaceId: active.id, unavailable: true };
      if (!classroomRole(scope.role)) session.classroom = unavailable;
      else {
        const classes = classroomClient(scope, () => true, () => uid, read);
        session.classroom = await loadClassroomPage(classes, classPath?.[1], classroomSelection(url.searchParams)).then(
          data => ({ workspaceId: active.id, data }),
          error => ({ workspaceId: active.id, failure: readFailure(error),
            ...([400, 401, 403, 404, 409].includes(error?.status) ? { unavailable: true } : { retry: true }) }));
      }
    }
    if (['/dashboard/library', '/dashboard/learners'].includes(url.pathname) && account.identity === 'teacher') {
      const scope = { personId: uid, workspaceId: active.id, role: 'teacher' };
      const classes = classroomClient(scope, () => true, () => uid, read);
      const learners = url.pathname === '/dashboard/learners';
      const response = learners ? classes.learners(learnerDirectorySelection(url.searchParams))
        : classes.curriculumCatalog(curriculumCatalogSelection(url.searchParams));
      session[learners ? 'classroomLearners' : 'classroomCatalog'] = await response.then(
        data => ({ workspaceId: active.id, data }),
        error => ({ workspaceId: active.id, failure: readFailure(error), ...([400, 401, 403, 404, 409].includes(error?.status)
          ? { unavailable: true } : { retry: true }) }),
      );
    }
    if (url.pathname === '/dashboard/build') session.build = await projectPage(url, uid, active.id, read);
    if (url.pathname === '/dashboard/build/release') {
      const address = deploymentAddress(url.searchParams);
      if (address && workspaces.some(workspace => workspace.id === address.workspaceId)) {
        const reader = privateProjects({ personId: uid, workspaceId: address.workspaceId }, () => uid, () => true, read);
        session.buildRelease = await readProjectRelease(reader, address).then(release => ({ release }),
          error => ({ unavailable: [400, 401, 403, 404, 409].includes(error?.status) }));
      } else session.buildRelease = { unavailable: true };
    }
    session.queries = await learningPage(url, account, active, read, preference);
    if (url.pathname === '/dashboard/workspaces') {
      session.queries.push({ key: ['account', uid, 'workspaces', null, personal.id], data: firstPage });
      if (url.searchParams.get('invitation') === '1') {
        session.invitationEntry = await client.invitationAccess(uid).catch(() => ({ state: 'error' }));
      }
    }
  } catch (error) {
    session.workspace = { status: 'unavailable', workspaces: [], activeId: null, error: workspaceErrorCopy(error),
      failure: readFailure(error), errorKey: workspaceErrorKey(error?.status),
      requestId: requestReference(error?.requestId) };
  }
  return session;
}

function markup(element) {
  return new Promise((resolve, reject) => {
    const output = new PassThrough();
    const chunks = [];
    output.on('data', part => chunks.push(part));
    output.once('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    output.once('error', reject);
    const stream = renderToPipeableStream(element, {
      onAllReady() { stream.pipe(output); },
      onError(error) { reject(error); },
    });
    const deadline = setTimeout(() => { stream.abort(); output.destroy(Error('Page rendering timed out.')); }, 10000);
    output.once('close', () => clearTimeout(deadline));
  });
}

function routeStyles(matches, manifest, template) {
  const visited = new Set();
  const styles = new Set();
  function collect(key) {
    if (!key || visited.has(key)) return;
    visited.add(key);
    const entry = manifest[key];
    if (!entry) return;
    for (const dependency of entry.imports ?? []) collect(dependency);
    for (const file of entry.css ?? []) {
      if (/^assets\/[\w./-]+\.css$/.test(file) && !template.includes('href="/' + file + '"')) styles.add(file);
    }
  }
  for (const match of matches) collect(match.route.element?.type?.modulePath);
  return [...styles].map(file => '<link rel="stylesheet" href="/' + file + '">').join('');
}

function styleDocument(template, routeCss, isDashboard) {
  if (!isDashboard || !template.includes('<!-- public-preloads -->')) {
    return template.replace('</head>', () => routeCss + '</head>');
  }
  // Preserve the Vite stylesheet order while requesting CSS ahead of modules.
  const globalCss = [];
  const shell = template.replace(/<link rel="stylesheet" crossorigin href="\/assets\/[\w./-]+\.css">/g, link => {
    globalCss.push(link);
    return '';
  });
  return shell.replace(/<!-- public-preloads -->[\s\S]*?<!-- \/public-preloads -->/,
    () => globalCss.join('') + routeCss);
}

export async function renderPage(template, url, read, manifest = {}) {
  const session = await pageSession(url, read);
  const protectedPage = /^\/(dashboard(?:\/|$)|onboarding(?:\/verification)?\/?$)/.test(url.pathname);
  if (protectedPage && !session.account && !session.unavailable) {
    return { status: 302, location: linkForDestination('/login', url.pathname + url.search) };
  }
  if (session.account && !session.account.onboarding_complete && url.pathname.startsWith('/dashboard')) {
    return { status: 302, location: linkForDestination('/onboarding', url.pathname + url.search) };
  }
  if (url.pathname === '/signin') return { status: 302, location: authLink('/login', url) };
  // Let a signed-out worktree browser mount the regular login directly.
  // A cold Vite route graph can exceed React's server render deadline.
  if (import.meta.env?.DEV && hostedOrigin(url.host) && url.pathname === '/login' && !session.account && !session.unavailable) {
    return { status: 200, html: template };
  }
  if (url.pathname === '/career') return { status: 302, location: '/careers' };
  const topic = /^\/dashboard\/learn\/([^/]+)\/?$/.exec(url.pathname);
  if (topic && topic[1] !== 'sources') {
    let node;
    try { node = decodeURIComponent(topic[1]); } catch { return { status: 400 }; }
    return { status: 302, location: '/dashboard/learn?' + new URLSearchParams({ node }) };
  }
  if ((['/login', '/register'].includes(url.pathname) && session.account) ||
      (['/', '/onboarding'].includes(url.pathname) && session.account?.onboarding_complete)) {
    const destination = safeReturnTo(url);
    return { status: 302, location: session.account.onboarding_complete || destination === '/onboarding/verification' ? destination : authLink('/onboarding', url) };
  }
  const context = await handler.query(new Request(url));
  if (context instanceof Response) return { status: context.status, location: context.headers.get('Location') };
  // Preserve route redirects and errors. Without server markup or embedded
  // state, main.jsx mounts normally and rechecks access before loading data.
  if (clientPrepare(url, session.account) && context.statusCode === 200 && !context.errors
      && context.matches.at(-1)?.route.path !== '*') return { status: 200, html: template };
  const router = createStaticRouter(handler.dataRoutes, context);
  const content = await markup(<WorkspaceHostContext.Provider value={url.host}>
    <App initialSession={session}>
      <StaticRouterProvider router={router} context={context} hydrate={false} />
    </App>
  </WorkspaceHostContext.Provider>);
  const data = JSON.stringify(session).replace(/[<>&\u2028\u2029]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
  const title = ROUTE_META[url.pathname]?.title;
  const localized = session.workspace?.status === 'ready'
    ? template.replace('<html lang="en">', () => '<html lang="' + accountLocale(session.account, session.workspace.preference) + '">')
    : template;
  const styled = styleDocument(localized, routeStyles(context.matches, manifest, template),
    /^\/dashboard(?:\/|$)/.test(url.pathname));
  const html = styled.replace('<div id="root"></div>', () => '<div id="root">' + content +
    '</div><script type="application/json" id="visionary-server-state">' + data + '</script>');
  return { status: session.unavailable && protectedPage ? 503 : context.matches.at(-1)?.route.path === '*' ? 404 : 200,
    html: title ? html.replace(/<title>[^<]*<\/title>/, () => '<title>' + title.replace(/&/g, '&amp;').replace(/</g, '&lt;') + '</title>') : html };
}
