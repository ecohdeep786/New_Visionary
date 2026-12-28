import type { INestApplication } from '@nestjs/common';
import { ServiceUnavailableException } from '@nestjs/common';
import type { Request } from 'express';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { AdmissionController } from '../admission/admission.controller';
import { FirebaseProductController } from '../auth/firebase-product/firebase-product.controller';
import { ContinuityQueryController } from '../continuity/continuity-query.controller';
import { PersonalCurriculumController } from '../learning/personal-curriculum.controller';
import { OverviewController } from '../overview/overview.controller';
import { AccountPreferenceController } from '../preferences/account-preference.controller';
import { WorkspacePreferenceController } from '../preferences/workspace-preference.controller';
import { ProjectsController } from '../projects/projects.controller';
import { ActivityController } from '../continuity/activity.controller';
import { LearningController } from '../learning/learning.controller';
import { PublishedLessonController } from '../learning/published-lesson.controller';
import { LearningResumeController } from '../learning/learning-resume.controller';
import { LearningPracticeController } from '../learning/learning-practice.controller';
import { LearningHistoryController } from '../learning/learning-history.controller';
import { LocalMigrationController } from '../migration/local-migration.controller';
import { LearningLibraryController } from '../learning/library.controller';
import { GuideController } from '../guide/guide.controller';
import { ProductInvitationController } from '../invitations/product-invitation.controller';
import { VoiceController } from '../voice/voice.controller';
import { ClassroomController } from '../classroom/classroom.controller';
import { CareerController } from '../career/career.controller';
import { PortfolioController } from '../career/portfolio.controller';
import { GuardianController } from '../guardian/guardian.controller';
import { NotificationController } from '../notifications/notification.controller';
import { SupportController } from '../notifications/support.controller';
import { SeatRequestController } from '../organization/seat-request.controller';
import { CohortController } from '../organization/cohort.controller';
import { MemberCohortController } from '../organization/member-cohort.controller';
import { OrganizationCurriculumController } from '../organization/organization-curriculum.controller';
import { OrganizationAnalyticsController } from '../organization/organization-analytics.controller';
import { OrganizationNotificationsController } from '../organization/organization-notifications.controller';
import { OrganizationExportController } from '../organization/organization-export.controller';
import { OrganizationController } from '../organization/organization.controller';
import { ProductConsentController } from '../consent/product-consent.controller';
import { PrivacyJobsController } from '../privacycore/privacy-jobs.controller';
import { PrivacyPolicyController } from '../privacycore/privacy-policy.controller';
import { productRequestReference } from './product-request-reference';

type PageRead = (path: string, options?: { accountId?: string }) => Promise<unknown>;
export type RenderedPage = { status: number; location?: string; html?: string };
type Renderer = (template: string, url: URL, read: PageRead, manifest: unknown) => Promise<RenderedPage>;
const documentRetryDelayMs = 120;
const documentRetryWindowMs = 1_500;

function readStatus(error: unknown) {
  const failure = error as { getStatus?: () => number; status?: number } | undefined | null;
  return failure?.getStatus?.() ?? failure?.status;
}

function readingPlaceFailure(error: unknown) {
  if (!(error instanceof ServiceUnavailableException)) return false;
  const body = error.getResponse();
  return typeof body === 'object' && 'code' in body && body.code === 'curriculum_place_unconfirmed';
}

// This bundle is built from the same route tree as the browser and is kept
// outside the static directory. Load it once; create account authority per request.
export function productPage(app: INestApplication, publicRoot: string, origin: string) {
  const template = readFileSync(join(publicRoot, 'index.html'), 'utf8');
  const manifest = JSON.parse(readFileSync(join(publicRoot, '.vite', 'manifest.json'), 'utf8'));
  const { renderPage }: { renderPage: Renderer } = require(join(publicRoot, '..', 'server', 'entry-server.cjs'));
  if (typeof renderPage !== 'function') throw Error('The product page renderer is missing.');
  const accounts = app.get(FirebaseProductController);
  const admission = app.get(AdmissionController);
  const overview = app.get(OverviewController);
  const preferences = app.get(AccountPreferenceController);
  const workspacePreferences = app.get(WorkspacePreferenceController);
  const curriculum = app.get(PersonalCurriculumController);
  const continuity = app.get(ContinuityQueryController);
  const projects = app.get(ProjectsController);
  const activities = app.get(ActivityController);
  const learning = app.get(LearningController);
  const lessons = app.get(LearningResumeController);
  const publishedLessons = app.get(PublishedLessonController);
  const practice = app.get(LearningPracticeController);
  const history = app.get(LearningHistoryController);
  const migration = app.get(LocalMigrationController);
  const library = app.get(LearningLibraryController);
  const guide = app.get(GuideController);
  const voice = app.get(VoiceController);
  const classrooms = app.get(ClassroomController);
  const career = app.get(CareerController);
  const portfolio = app.get(PortfolioController);
  const guardians = app.get(GuardianController);
  const notifications = app.get(NotificationController);
  const support = app.get(SupportController);
  const consents = app.get(ProductConsentController);
  const privacy = app.get(PrivacyJobsController);
  const policy = app.get(PrivacyPolicyController);
  const organization = app.get(OrganizationController);
  const invitations = app.get(ProductInvitationController);
  const seatRequests = app.get(SeatRequestController);
  const cohorts = app.get(CohortController);
  const memberCohorts = app.get(MemberCohortController);
  const organizationCurriculum = app.get(OrganizationCurriculumController);
  const organizationAnalytics = app.get(OrganizationAnalyticsController);
  const organizationNotifications = app.get(OrganizationNotificationsController);
  const organizationExports = app.get(OrganizationExportController);
  return async (req: Request): Promise<RenderedPage> => {
    const url = new URL(origin);
    const requested = req.originalUrl;
    if (!requested.startsWith('/') || requested.startsWith('//') || requested.includes('\\')) return { status: 400 };
    const queryStart = requested.indexOf('?');
    url.pathname = queryStart < 0 ? requested : requested.slice(0, queryStart);
    url.search = queryStart < 0 ? '' : requested.slice(queryStart);
    let identity: ReturnType<typeof accounts.me> | undefined;
    const retryUntil = performance.now() + documentRetryWindowMs;
    const documentOpen = () => !req.res?.destroyed && !req.res?.writableEnded;
    // Give initial workspace and curriculum reads the browser's short retry.
    // Each controller runs its current account and workspace checks again.
    const initialRead = async <T>(attempt: () => Promise<T>, readingPlace = false): Promise<T> => {
      try { return await attempt(); }
      catch (error) {
        const status = readStatus(error);
        const retryable = status === 502 || status === 503 || status === 504;
        if (!retryable || (readingPlace && readingPlaceFailure(error)) || !documentOpen() ||
            performance.now() + documentRetryDelayMs >= retryUntil) throw error;
        await delay(documentRetryDelayMs);
        if (!documentOpen() || performance.now() >= retryUntil) throw error;
        return attempt();
      }
    };
    const read: PageRead = async (path, options = {}) => {
      try {
        identity ??= accounts.me(req, '1');
        const account = await identity;
        if (path === '/auth/me?passive=1') return account;
        if (!account?.id || account.id !== options.accountId) throw Object.assign(Error(), { status: 403 });
        const resource = new URL(path, origin);
        const query = Object.fromEntries(resource.searchParams);
        const scoped: Request = Object.create(req, {
          headers: { value: { ...req.headers, 'x-visionary-account': account.id } },
          query: { value: query },
        });
        if (path === '/auth/admission/connections') return await admission.connections(scoped);
        if (path === '/auth/me?passive=1&projectFeatures=1') return await accounts.me(scoped, '1', undefined, '1');
        if (path === '/auth/me?passive=1&libraryFeatures=1') return await accounts.me(scoped, '1', '1');
        if (path === '/auth/me?passive=1&workspaceFeatures=1') return await accounts.me(scoped, '1', undefined, undefined, '1');
        const libraryCatalog = /^\/workspaces\/([^/]+)\/classroom\/library$/.exec(resource.pathname);
        if (libraryCatalog) return await classrooms.library(scoped, decodeURIComponent(libraryCatalog[1]), query);
        const teachingInsights = /^\/workspaces\/([^/]+)\/classroom\/insights$/.exec(resource.pathname);
        if (teachingInsights) return await classrooms.insights(scoped, decodeURIComponent(teachingInsights[1]), query);
        const learners = /^\/workspaces\/([^/]+)\/learners$/.exec(resource.pathname);
        if (learners) return await classrooms.learners(scoped, decodeURIComponent(learners[1]), query);
        const teacherPreparations = /^\/workspaces\/([^/]+)\/classroom\/preparations(?:\/([a-f\d-]+))?$/.exec(resource.pathname);
        if (teacherPreparations) {
          return teacherPreparations[2]
            ? await classrooms.preparation(scoped, decodeURIComponent(teacherPreparations[1]), teacherPreparations[2])
            : await classrooms.preparationList(scoped, decodeURIComponent(teacherPreparations[1]), query);
        }
        const classes = /^\/workspaces\/([^/]+)\/classes(?:\/([a-f\d-]+)(?:\/(roster|gradebook|library|review-queue))?)?$/.exec(resource.pathname);
        if (classes) {
          const workspace = decodeURIComponent(classes[1]);
          if (!classes[2]) return await classrooms.list(scoped, workspace, query);
          if (classes[3] === 'roster') return await classrooms.roster(scoped, workspace, classes[2], query);
          if (classes[3] === 'gradebook') return await classrooms.gradebook(scoped, workspace, classes[2], query);
          if (classes[3] === 'library') return await classrooms.classLibrary(scoped, workspace, classes[2], query);
          if (classes[3] === 'review-queue') return await classrooms.reviewQueue(scoped, workspace, classes[2], query);
          return await classrooms.detail(scoped, workspace, classes[2], query);
        }
        const study = /^\/workspaces\/([^/]+)\/submissions\/([a-f\d-]+)\/study$/.exec(resource.pathname);
        if (study) return await classrooms.study(scoped, decodeURIComponent(study[1]), study[2], query);
        const classwork = /^\/workspaces\/([^/]+)\/(assignments|submissions)\/([a-f\d-]+)$/.exec(resource.pathname);
        if (classwork) return classwork[2] === 'assignments' ? await classrooms.assignment(scoped, decodeURIComponent(classwork[1]), classwork[3])
          : await classrooms.submission(scoped, decodeURIComponent(classwork[1]), classwork[3]);
        const sources = /^\/workspaces\/([^/]+)\/projects\/(prj_[a-f\d-]+)\/drafts$/.exec(resource.pathname);
        if (sources) return await projects.getSourceDraft(scoped, decodeURIComponent(sources[1]), sources[2], query);
        const copilot = /^\/workspaces\/([^/]+)\/projects\/(prj_[a-f\d-]+)\/copilot\/runs$/.exec(resource.pathname);
        if (copilot) return await projects.copilotState(scoped, decodeURIComponent(copilot[1]), copilot[2], query);
        const runs = /^\/workspaces\/([^/]+)\/projects\/(prj_[a-f\d-]+)\/runs(?:\/([a-f\d-]+)(\/events)?)?$/.exec(resource.pathname);
        if (runs) {
          const workspace = decodeURIComponent(runs[1]);
          if (!runs[3]) return await projects.listRuns(scoped, workspace, runs[2]);
          return runs[4] ? await projects.getRunEvents(scoped, workspace, runs[2], runs[3], query)
            : await projects.getRun(scoped, workspace, runs[2], runs[3]);
        }
        const deployments = /^\/workspaces\/([^/]+)\/projects\/(prj_[a-f\d-]+)\/deployments(?:\/(?:(reviews)\/)?([a-f\d-]+|current))?$/.exec(resource.pathname);
        if (deployments) {
          const workspace = decodeURIComponent(deployments[1]);
          if (!deployments[4]) return await projects.listDeployments(scoped, workspace, deployments[2], query);
          return deployments[3] ? await projects.getDeploymentReview(scoped, workspace, deployments[2], deployments[4])
            : await projects.getDeployment(scoped, workspace, deployments[2], deployments[4]);
        }
        const conversation = /^\/workspaces\/([A-Za-z0-9_-]+)\/guide\/conversations(?:\/([a-f\d-]+))?$/.exec(resource.pathname);
        if (conversation) return conversation[2]
          ? await guide.detail(scoped, conversation[1], conversation[2], query)
          : await guide.list(scoped, conversation[1], query);
        const voiceSession = /^\/workspaces\/([^/]+)\/voice\/sessions\/((?:guide|lesson)-[a-f\d-]+)$/.exec(resource.pathname);
        if (voiceSession) return await voice.read(scoped, decodeURIComponent(voiceSession[1]), voiceSession[2]);
        const careerPath = /^\/workspaces\/([^/]+)\/career\/(.+)$/.exec(resource.pathname);
        if (careerPath) {
          const workspace = decodeURIComponent(careerPath[1]);
          const route = careerPath[2];
          const evidence = /^goals\/([a-f\d-]+)\/evidence$/.exec(route);
          if (evidence) return await career.evidence(scoped, workspace, evidence[1], query);
          if (route === 'goals') return await career.goals(scoped, workspace, query);
          if (route === 'tracks') return await career.tracks(scoped, workspace, query);
          if (route === 'self-reviews') return await career.review(scoped, workspace, query);
          if (route === 'sources') return await career.sources(scoped, workspace, query);
          if (route === 'sources/revisions') return await career.revisions(scoped, workspace, query);
          if (route === 'portfolio/preview') return await career.preview(scoped, workspace, query);
          if (route === 'portfolio/shares') return await career.shares(scoped, workspace, query);
        }
        const portfolioPath = /^\/portfolio\/shares\/([a-f\d-]+)$/.exec(resource.pathname);
        if (portfolioPath) return await portfolio.read(scoped, portfolioPath[1]);
        const projectHistory = /^\/workspaces\/([A-Za-z0-9_-]+)\/projects\/(prj_[a-f\d-]+)\/revisions$/.exec(resource.pathname);
        if (projectHistory) return await projects.history(scoped, projectHistory[1], projectHistory[2], query.after);
        const project = /^\/workspaces\/([A-Za-z0-9_-]+)\/projects(?:\/(prj_[a-f\d-]+))?$/.exec(resource.pathname);
        if (project) return project[2] ? await projects.getProject(scoped, project[1], project[2]) :
          await projects.list(scoped, project[1], query.after, query.search, query.status);
        const activity = /^\/workspaces\/([A-Za-z0-9_-]+)\/activities(?:\/(c[a-z0-9]{24})(?:\/drafts\/(c[a-z0-9]{24}))?)?$/.exec(resource.pathname);
        if (activity) {
          if (activity[3]) return await activities.readDraft(scoped, activity[1], activity[2], activity[3]);
          if (activity[2]) return await activities.read(scoped, activity[1], activity[2]);
          return await activities.list(scoped, activity[1], query.after, query.limit, undefined, 'BUILD', query.objectId);
        }
        if (resource.pathname === '/overview/workspaces') return await initialRead(() => overview.workspaces(scoped, query.after, query.limit));
        if (resource.pathname === '/account/preferences') return await initialRead(() => preferences.read(scoped));
        if (resource.pathname === '/account/invitations') return await invitations.activePage(scoped, query.workspaceId, query.after);
        const workspacePreference = /^\/workspaces\/([A-Za-z0-9_-]+)\/preferences$/.exec(resource.pathname);
        if (workspacePreference) return await workspacePreferences.read(scoped, workspacePreference[1]);
        const seatRequestPath = /^\/workspaces\/([A-Za-z0-9_-]+)\/organization\/billing\/seat-requests$/.exec(resource.pathname);
        if (seatRequestPath) return await seatRequests.list(scoped, seatRequestPath[1], query);
        const orgCurriculumPath = /^\/workspaces\/([A-Za-z0-9_-]+)\/organization\/curriculum$/.exec(resource.pathname);
        if (orgCurriculumPath) return await organizationCurriculum.list(scoped, orgCurriculumPath[1], query);
        const memberCohortPath = /^\/workspaces\/([A-Za-z0-9_-]+)\/cohorts$/.exec(resource.pathname);
        if (memberCohortPath) return await memberCohorts.list(scoped, memberCohortPath[1], query);
        const cohortPath = /^\/workspaces\/([A-Za-z0-9_-]+)\/organization\/cohorts$/.exec(resource.pathname);
        if (cohortPath) return await cohorts.list(scoped, cohortPath[1], query);
        const analyticsPath = /^\/workspaces\/([A-Za-z0-9_-]+)\/organization\/(analytics|insights)$/.exec(resource.pathname);
        if (analyticsPath) return analyticsPath[2] === 'analytics'
          ? await organizationAnalytics.overview(scoped, analyticsPath[1], query) : await organizationAnalytics.insights(scoped, analyticsPath[1], query);
        const organizationPath = /^\/workspaces\/([A-Za-z0-9_-]+)\/organization\/(people|audit)$/.exec(resource.pathname);
        if (organizationPath) return organizationPath[2] === 'people'
          ? await organization.people(scoped, organizationPath[1], query) : await organization.audit(scoped, organizationPath[1], query);
        if (resource.pathname === '/account/privacy/consents') return await consents.list(scoped);
        if (resource.pathname === '/account/privacy/policy') return await policy.policy(scoped);
        if (resource.pathname === '/account/privacy/requests') return await privacy.requests(scoped, query.version);
        const reportExportPath = /^\/workspaces\/([A-Za-z0-9_-]+)\/organization\/analytics\/exports$/.exec(resource.pathname);
        if (reportExportPath) return await organizationExports.status(scoped, reportExportPath[1], query);
        const notificationPath = /^\/workspaces\/([A-Za-z0-9_-]+)\/organization\/notifications(\/summary)?$/.exec(resource.pathname);
        if (notificationPath) return notificationPath[2] ? await organizationNotifications.summary(scoped, notificationPath[1])
          : await organizationNotifications.list(scoped, notificationPath[1], query);
        const guardianPath = /^\/workspaces\/([A-Za-z0-9_-]+)\/guardian\/(.+)$/.exec(resource.pathname);
        if (guardianPath) {
          const [, workspace, route] = guardianPath;
          if (route === 'links') return await guardians.links(scoped, workspace, query);
          if (route === 'children') return await guardians.children(scoped, workspace, query);
          if (route === 'notifications') return await guardians.notifications(scoped, workspace, query);
          const child = /^children\/([a-f\d-]+)\/reports$/.exec(route);
          if (child) return await guardians.reports(scoped, workspace, child[1], query);
          const question = /^questions\/([a-f\d-]+)$/.exec(route);
          if (question) return await guardians.question(scoped, workspace, question[1]);
          const review = /^links\/([a-f\d-]+)\/review$/.exec(route);
          if (review) return await guardians.review(scoped, workspace, review[1]);
        }
        if (resource.pathname === '/account/notifications') return await notifications.inbox(scoped, query);
        if (resource.pathname === '/account/notifications/summary') return await notifications.summary(scoped);
        if (resource.pathname === '/account/support/cases') return await support.cases(scoped, query);
        const supportCase = /^\/account\/support\/cases\/([a-f\d-]+)$/.exec(resource.pathname);
        if (supportCase) return await support.thread(scoped, supportCase[1], query);
        if (resource.pathname === '/account/migration/local/status') return await migration.status(scoped, query);
        if (resource.pathname === '/account/migration/local/curriculum-drafts') return await initialRead(() => migration.curriculumDrafts(scoped, query));
        if (resource.pathname === '/account/migration/local/classroom-studies') return await migration.earlierStudies(scoped, query);
        if (resource.pathname === '/account/migration/local/stage-profile') return await initialRead(() => migration.stageProfile(scoped, query));
        if (resource.pathname === '/account/migration/local/mentor-history') return await initialRead(() => migration.mentorHistory(scoped, query));
        if (resource.pathname === '/account/learning/curriculum') return await initialRead(() => curriculum.overview(scoped, query));
        if (resource.pathname === '/account/learning/curriculum/node') return await initialRead(() => curriculum.node(scoped, query));
        if (resource.pathname === '/account/learning/curriculum/progress') return await initialRead(() => curriculum.progress(scoped, query), true);
        if (resource.pathname === '/account/learning/sessions/published/position') return await publishedLessons.read(scoped, query);
        if (resource.pathname === '/account/learning/sessions/published/chapter-positions') return await publishedLessons.chapterPositions(scoped, query);
        if (resource.pathname === '/account/learning/practice') return await practice.list(scoped, query);
        if (resource.pathname === '/account/learning/practice/tracks') return await practice.tracks(scoped, query);
        if (resource.pathname === '/account/learning/history') return await history.list(scoped, query);
        if (resource.pathname === '/account/learning/sessions') return await learning.list(scoped, query.workspaceId, query.after, query.limit);
        const lesson = /^\/account\/learning\/sessions\/([a-f0-9-]+)(\/resume)?$/.exec(resource.pathname);
        if (lesson) return lesson[2] ? await lessons.read(scoped, lesson[1], query) : await learning.get(scoped, lesson[1]);
        if (resource.pathname === '/account/learning/library') return await library.catalog(scoped, query);
        if (resource.pathname === '/account/learning/library/position') return await library.position(scoped, query);
        const match = /^\/workspaces\/([A-Za-z0-9_-]+)\/continuity\/next$/.exec(resource.pathname);
        if (match) return await continuity.next(scoped, match[1], query);
        throw Object.assign(Error(), { status: 404 });
      } catch (error) {
        const status = readStatus(error) ?? 503;
        const reference = productRequestReference(req);
        const recoverable = status === 429 || (Number.isInteger(status) && status >= 500 && status <= 599);
        if (reference && recoverable) reference.readStatus = Math.max(reference.readStatus ?? 0, status);
        throw Object.assign(Error('The account read could not be completed.'), {
          status, ...(reference && recoverable && { requestId: reference.id }),
          ...(path.split('?')[0] === '/account/learning/curriculum/progress' && readingPlaceFailure(error)
            && { code: 'curriculum_place_unconfirmed' }),
        });
      }
    };
    // Match the JSON representation returned by the API, including database timestamps.
    return renderPage(template, url, async (path, options) => JSON.parse(JSON.stringify(await read(path, options))), manifest);
  };
}
