import { HttpException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LearningService } from '../learning/learning.service';
import { LearningWorkspaceAccess } from '../learning/learning-workspace-access';
import { PersonalCurriculumService } from '../learning/personal-curriculum.service';
import { ActivityService } from './activity.service';
import { GuideService } from '../guide/guide.service';
import { ClassroomHomeService } from '../classroom/classroom-home.service';
import type { ClassroomActor } from '../classroom/classroom-contract';
import type { CareerGoalKind } from '../career/career-contract';
import { CareerService } from '../career/career.service';
import { GuardianService } from '../guardian/guardian.service';
import { guardianActor } from '../guardian/guardian.contract';
import { OrganizationHomeService } from '../organization/organization-home.service';
import { projectRunPosition } from './activity.contract';
import { type DeferPlanCommand, planDay, PlanDeferralsService, planStepKey } from './plan-deferrals.service';

function lessonTitle(concept: string) {
  const parts = concept.split(':').filter(Boolean);
  const label = parts.at(-2) ?? parts[0];
  if (!label || /^[0-9a-f-]{16,}$/i.test(label) || /^\d+$/.test(label)) return 'Learning unit';
  return label.replace(/[-_]+/g, ' ').replace(/\b[a-z]/g, letter => letter.toUpperCase()).trim().slice(0, 80) || 'Learning unit';
}

type HomeOptions = { includeProjects: boolean; careerKind?: CareerGoalKind | null; identity?: string; classroom?: ClassroomActor | null;
  includeGuardian?: boolean; includeOrganization?: boolean };

const firstStep = (route: string) => ({ activityId: null, kind: 'FIRST_STEP', route, updatedAt: null });
const targetWorkspace = (current: string, target?: string | null) =>
  target && target !== current ? { targetWorkspaceId: target } : {};
const workspaceEnded = (error: unknown) => error instanceof HttpException && [403, 404].includes(error.getStatus());

function recentOrder(left: { targetWorkspaceId?: string; updatedAt: string }, right: typeof left) {
  return Number(Boolean(left.targetWorkspaceId)) - Number(Boolean(right.targetWorkspaceId)) ||
    Date.parse(right.updatedAt) - Date.parse(left.updatedAt);
}

@Injectable()
export class ContinuityQueryService {
  constructor(private readonly access: LearningWorkspaceAccess, private readonly learning: LearningService,
    private readonly curriculum: PersonalCurriculumService, private readonly config: ConfigService,
    private readonly activities: ActivityService, private readonly guide: GuideService, private readonly classroom: ClassroomHomeService,
    private readonly career: CareerService, private readonly guardian: GuardianService,
    private readonly organization: OrganizationHomeService, private readonly deferrals: PlanDeferralsService) {}

  async next(uid: string, workspaceId: string, options: HomeOptions) {
    const scope = await this.access.currentScope(uid, workspaceId);
    const base = { version: 1, uid, workspaceId, stale: false };
    const confirmScope = async () => {
      if (scope !== await this.access.currentScope(uid, workspaceId)) {
        throw new ServiceUnavailableException('Your workspace changed. Check your saved activities again.');
      }
    };
    if (options.identity === 'parent') {
      const guardian = scope === 'personal' && options.includeGuardian;
      const report = guardian ? await this.guardian.home(guardianActor({ id: uid, identity: options.identity }, workspaceId)) : null;
      await confirmScope();
      return { ...base, next: report ?? firstStep(guardian ? '/dashboard/child' : '/dashboard/workspaces'), secondary: [], teaching: null };
    }
    if (options.identity === 'organization') {
      const home = options.includeOrganization ? await this.organization.read(uid, workspaceId) : null;
      await confirmScope();
      return { ...base, next: home?.next ?? firstStep(home?.approved ? '/dashboard/people' : '/dashboard/workspaces'),
        secondary: [], teaching: null, organization: home?.organization ?? null };
    }
    const member = scope !== 'guest';
    const [lessons, project, draft, classroom, career] = await Promise.all([
      scope === 'personal' ? this.learning.latestResume(uid, workspaceId) : null,
      member && options.includeProjects
        ? this.activities.latestProject({ uid, workspaceId }, this.config.get('DATA_PROJECT_SOURCE_EDITOR_ENABLED') === 'true') : null,
      member && this.config.get('DATA_GUIDE_ENABLED') === 'true' ? this.guide.latestDraft({ uid, workspaceId }) : null,
      member && options.classroom ? this.classroom.read(options.classroom) : null,
      member && options.careerKind && (options.careerKind === 'professional' || scope === 'personal')
        ? this.career.latest({ uid, workspaceId, goalKind: options.careerKind }) : null,
    ]);
    if (lessons?.incomplete) throw new ServiceUnavailableException('Your recent lesson could not be confirmed.');
    const savedProjectStep = project?.checkpoint?.stepKey ?? 'editor';
    if (project && !['editor', 'history', 'run'].includes(savedProjectStep)) {
      throw new ServiceUnavailableException('Your project position could not be checked.');
    }
    const projectStep = savedProjectStep === 'run' && this.config.get('DATA_BUILD_RUNS_ENABLED') !== 'true'
      ? 'editor' : savedProjectStep;
    let run: ReturnType<typeof projectRunPosition> | null = null;
    if (projectStep === 'run') {
      try { run = projectRunPosition((project?.checkpoint?.position as { run?: unknown } | null)?.run); }
      catch { throw new ServiceUnavailableException('Your project run position could not be checked.'); }
    }
    const lessonAction = (lesson: NonNullable<typeof lessons>['active'], kind: 'LEARN' | 'PRACTICE', target?: string | null) => {
      if (!lesson) return null;
      const { session, effectiveStep } = lesson;
      const step = kind === 'PRACTICE' && lesson.practiceReview?.due ? 'practice' : effectiveStep;
      return { activityId: session.sessionId, kind, title: session.title ?? lessonTitle(session.concept.conceptId), step,
        route: '/dashboard/learn?' + new URLSearchParams({ session: session.sessionId, step }),
        reason: kind === 'LEARN' ? 'Your place is saved.' : 'Your lesson is ready for review.',
        primaryLabel: kind === 'LEARN' ? 'Continue' : 'Review lesson', updatedAt: session.updatedAt,
        ...targetWorkspace(workspaceId, target) };
    };
    const projectAction = project && { activityId: project.activity?.id ?? null, kind: 'BUILD', title: project.object.title,
      step: projectStep, objectId: project.object.id,
      ...(run && { runId: run.runId, projectRevision: run.revision }),
      ...targetWorkspace(workspaceId, project.workspaceId),
      route: '/dashboard/build?' + new URLSearchParams({ artifact: project.object.id,
        ...(project.activity && { activity: project.activity.id, step: projectStep }),
        ...(run && { run: run.runId, revision: String(run.revision) }) }),
      reason: 'Your place is saved.', primaryLabel: 'Continue', updatedAt: project.openedAt.toISOString() };
    const askAction = draft && { activityId: draft.id, kind: 'ASK', title: 'Ask draft', step: 'composer',
      route: '/dashboard/ask?' + new URLSearchParams({ conversation: draft.id }),
      reason: 'Your place is saved.', primaryLabel: 'Continue draft', updatedAt: draft.updatedAt.toISOString(),
      ...targetWorkspace(workspaceId, draft.workspaceId) };
    const recent = [lessonAction(lessons?.active ?? null, 'LEARN'), projectAction, askAction, classroom?.recent ?? null, career];
    let personalWorkspace = scope === 'personal' ? workspaceId : null;
    let personalLessons = lessons;
    if (!personalWorkspace && options.identity === 'student' && !recent.some(value => value && !value.targetWorkspaceId)) {
      personalWorkspace = await this.access.ownedPersonalWorkspace(uid, workspaceId);
      if (personalWorkspace) {
        const target = personalWorkspace;
        try {
          personalLessons = await this.access.withOwner(uid, target, () => this.learning.latestResume(uid, target));
        } catch (error) {
          if (!workspaceEnded(error)) throw error;
          personalWorkspace = null;
        }
        if (personalLessons?.incomplete) throw new ServiceUnavailableException('Your recent lesson could not be confirmed.');
        recent.push(lessonAction(personalLessons?.active ?? null, 'LEARN', personalWorkspace));
      }
    }
    const latest = recent.filter(value => value !== null).sort(recentOrder)[0];
    const day = planDay();
    const deferred = personalWorkspace && this.planDeferralsEnabled(options)
      ? await this.deferrals.read({ uid, workspaceId: personalWorkspace }, day) : null;
    const personalPlan = Boolean(deferred && personalWorkspace === workspaceId);
    const queue = (classroom?.queue ?? []).flatMap(item => {
      if (!personalPlan || item.kind !== 'CLASSROOM_ASSIGNMENT') return [item];
      const stepKey = 'classwork:' + item.assignmentId;
      return deferred?.has(stepKey) ? [] : [{ ...item, reminder: { day, stepKey } }];
    });
    const due = personalLessons?.due ?? null;
    const conceptId = deferred ? due?.session.concept?.conceptId : undefined;
    const dueKey = conceptId ? 'review:' + conceptId : '';
    const review = deferred?.has(dueKey) ? null : lessonAction(due, 'PRACTICE', personalWorkspace);
    const practice = review && personalPlan && planStepKey.test(dueKey)
      ? { ...review, reminder: { day, stepKey: dueKey } } : review;
    const next = latest ?? (options.identity === 'teacher' ? queue[0] : null) ?? practice
      ?? queue.find(item => item.kind === 'CLASSROOM_ASSIGNMENT' && item.dueSoon)
      ?? await this.startingPoint(uid, workspaceId, personalWorkspace, options.identity);
    if ('targetWorkspaceId' in next && next.targetWorkspaceId) {
      const target = await this.access.currentScope(uid, next.targetWorkspaceId).catch(error => {
        if (!workspaceEnded(error)) throw error;
        return null;
      });
      if (!target || target === 'guest' || (['LEARN', 'PRACTICE', 'CURRICULUM'].includes(next.kind) && target !== 'personal')) {
        throw new ServiceUnavailableException('Your saved workspace could not be opened. Check your saved activities again.');
      }
    }
    await confirmScope();
    const secondary = queue.filter(item => item.route !== next.route).slice(0, 4);
    return { ...base, next, secondary, teaching: classroom?.teaching ?? null, ...(career && !career.targetWorkspaceId && { career }) };
  }

  planDeferralsEnabled(options: Pick<HomeOptions, 'identity'>) {
    return this.config.get('DATA_PLAN_DEFERRALS_ENABLED') === 'true' &&
      (options.identity === 'student' || options.identity === 'professional');
  }

  async deferReminder(uid: string, workspaceId: string, options: HomeOptions, command: DeferPlanCommand) {
    const result = await this.next(uid, workspaceId, options);
    const eligible = [result.next, ...result.secondary].some(item =>
      'reminder' in item && item.reminder?.day === command.day && item.reminder.stepKey === command.stepKey);
    return this.deferrals.defer({ uid, workspaceId }, command, eligible);
  }

  private async startingPoint(uid: string, workspaceId: string, personalWorkspace: string | null, identity?: string) {
    if (identity === 'teacher') {
      return { activityId: null, kind: 'FIRST_STEP', title: 'Prepare your next lesson', route: '/dashboard/prepare', updatedAt: null };
    }
    if (identity === 'professional') {
      return { activityId: null, kind: 'FIRST_STEP', title: 'Set a skill goal', route: '/dashboard/career', updatedAt: null };
    }
    if (personalWorkspace) {
      if (this.config.get('DATA_PERSONAL_CURRICULUM_ENABLED') !== 'true') {
        throw new ServiceUnavailableException('Your curriculum place could not be checked.');
      }
      const { progress } = await this.curriculum.progress(uid, personalWorkspace);
      if (progress) {
        return { activityId: progress.nodeId, kind: 'CURRICULUM', title: progress.title,
          subtitle: progress.trail.map(item => item.title).join(' › '),
          route: '/dashboard/learn?' + new URLSearchParams({ node: progress.nodeId }),
          ...targetWorkspace(workspaceId, personalWorkspace),
          reason: 'Your place is saved.', primaryLabel: 'Continue', updatedAt: progress.updatedAt };
      }
    }
    return { activityId: null, kind: 'FIRST_STEP', title: 'Start learning', route: '/dashboard/learn',
      reason: 'No saved lesson or curriculum place.', primaryLabel: 'Start learning', updatedAt: null };
  }
}
