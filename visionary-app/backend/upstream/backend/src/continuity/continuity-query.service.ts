import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LearningService } from '../learning/learning.service';
import { LearningWorkspaceAccess } from '../learning/learning-workspace-access';
import { PersonalCurriculumService } from '../learning/personal-curriculum.service';
import { ActivityService } from './activity.service';
import { GuideService } from '../guide/guide.service';
import { ClassroomHomeService } from '../classroom/classroom-home.service';
import type { ClassroomActor } from '../classroom/classroom-contract';
import { CareerService } from '../career/career.service';

function lessonTitle(concept: string) {
  const parts = concept.split(':').filter(Boolean);
  const label = parts.at(-2) ?? parts[0];
  if (!label || /^[0-9a-f-]{16,}$/i.test(label) || /^\d+$/.test(label)) return 'Learning unit';
  return label.replace(/[-_]+/g, ' ').replace(/\b[a-z]/g, letter => letter.toUpperCase()).trim().slice(0, 80) || 'Learning unit';
}

type HomeOptions = { includeProjects: boolean; includeCareer?: boolean; identity?: string; classroom?: ClassroomActor | null };

function recentOrder(left: { targetWorkspaceId?: string; updatedAt: string }, right: typeof left) {
  return Number(Boolean(left.targetWorkspaceId)) - Number(Boolean(right.targetWorkspaceId)) ||
    Date.parse(right.updatedAt) - Date.parse(left.updatedAt);
}

@Injectable()
export class ContinuityQueryService {
  constructor(private readonly access: LearningWorkspaceAccess, private readonly learning: LearningService,
    private readonly curriculum: PersonalCurriculumService, private readonly config: ConfigService,
    private readonly activities: ActivityService, private readonly guide: GuideService, private readonly classroom: ClassroomHomeService,
    private readonly career: CareerService) {}

  async next(uid: string, workspaceId: string, options: HomeOptions) {
    const scope = await this.access.currentScope(uid, workspaceId);
    const member = scope !== 'guest';
    const [lessons, project, draft, classroom, career] = await Promise.all([
      scope === 'personal' ? this.learning.latestResume(uid, workspaceId) : null,
      member && options.includeProjects
        ? this.activities.latestProject({ uid, workspaceId }, this.config.get('DATA_PROJECT_SOURCE_EDITOR_ENABLED') === 'true') : null,
      member && this.config.get('DATA_GUIDE_ENABLED') === 'true' ? this.guide.latestDraft({ uid, workspaceId }) : null,
      member && options.classroom ? this.classroom.read(options.classroom) : null,
      member && options.includeCareer ? this.career.latest({ uid, workspaceId }) : null,
    ]);
    if (lessons?.incomplete) throw new ServiceUnavailableException('Your recent lesson could not be confirmed.');
    const projectStep = project?.checkpoint?.stepKey ?? 'editor';
    if (project && !['editor', 'history'].includes(projectStep)) {
      throw new ServiceUnavailableException('Your project position could not be checked.');
    }
    const lessonAction = (lesson: NonNullable<typeof lessons>['active'], kind: 'LEARN' | 'PRACTICE') => {
      if (!lesson) return null;
      const { session, effectiveStep } = lesson;
      return { activityId: session.sessionId, kind, title: session.title ?? lessonTitle(session.concept.conceptId), step: effectiveStep,
        route: '/dashboard/learn?' + new URLSearchParams({ session: session.sessionId, step: effectiveStep }),
        reason: kind === 'LEARN' ? 'Your place is saved.' : 'Your lesson is ready for review.',
        primaryLabel: kind === 'LEARN' ? 'Continue' : 'Review lesson', updatedAt: session.updatedAt };
    };
    const projectAction = project && { activityId: project.activity?.id ?? null, kind: 'BUILD', title: project.object.title,
      step: projectStep, objectId: project.object.id,
      ...(project.workspaceId === workspaceId ? {} : { targetWorkspaceId: project.workspaceId }),
      route: '/dashboard/build?' + new URLSearchParams({ artifact: project.object.id,
        ...(project.activity && { activity: project.activity.id, step: projectStep }) }),
      reason: 'Your place is saved.', primaryLabel: 'Continue', updatedAt: project.openedAt.toISOString() };
    const askAction = draft && { activityId: draft.id, kind: 'ASK', title: 'Ask draft', step: 'composer',
      route: '/dashboard/ask?' + new URLSearchParams({ conversation: draft.id }),
      reason: 'Your place is saved.', primaryLabel: 'Continue draft', updatedAt: draft.updatedAt.toISOString() };
    const recent = [lessonAction(lessons?.active ?? null, 'LEARN'), projectAction, askAction, classroom?.recent ?? null, career];
    const latest = recent.filter(value => value !== null).sort(recentOrder)[0];
    const queue = classroom?.queue ?? [];
    const next = latest ?? (options.identity === 'teacher' ? queue[0] : null) ?? lessonAction(lessons?.due ?? null, 'PRACTICE')
      ?? queue.find(item => item.kind === 'CLASSROOM_ASSIGNMENT' && item.dueSoon)
      ?? await this.startingPoint(uid, workspaceId, scope === 'personal', options.identity);
    if (scope !== await this.access.currentScope(uid, workspaceId)) {
      throw new ServiceUnavailableException('Your workspace changed. Check your saved activities again.');
    }
    const secondary = queue.filter(item => item.route !== next.route).slice(0, 4);
    return { version: 1, uid, workspaceId, next, secondary, teaching: classroom?.teaching ?? null, ...(career && { career }), stale: false };
  }

  private async startingPoint(uid: string, workspaceId: string, personal: boolean, identity?: string) {
    if (identity === 'teacher') {
      return { activityId: null, kind: 'FIRST_STEP', title: 'Prepare your next lesson', route: '/dashboard/prepare', updatedAt: null };
    }
    if (identity === 'professional') {
      return { activityId: null, kind: 'FIRST_STEP', title: 'Set a skill goal', route: '/dashboard/career', updatedAt: null };
    }
    if (personal) {
      if (this.config.get('DATA_PERSONAL_CURRICULUM_ENABLED') !== 'true') {
        throw new ServiceUnavailableException('Your curriculum place could not be checked.');
      }
      const { progress } = await this.curriculum.progress(uid, workspaceId);
      if (progress) {
        return { activityId: progress.nodeId, kind: 'CURRICULUM', title: progress.title,
          subtitle: progress.trail.map(item => item.title).join(' › '),
          route: '/dashboard/learn?' + new URLSearchParams({ node: progress.nodeId }),
          reason: 'Your place is saved.', primaryLabel: 'Continue', updatedAt: progress.updatedAt };
      }
    }
    return { activityId: null, kind: 'FIRST_STEP', title: 'Start learning', route: '/dashboard/learn',
      reason: 'No saved lesson or curriculum place.', primaryLabel: 'Start learning', updatedAt: null };
  }
}
