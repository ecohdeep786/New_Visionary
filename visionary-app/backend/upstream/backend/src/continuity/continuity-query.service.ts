import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LearningService } from '../learning/learning.service';
import { LearningWorkspaceAccess } from '../learning/learning-workspace-access';
import { PersonalCurriculumService } from '../learning/personal-curriculum.service';
import { ActivityService } from './activity.service';
import { GuideService } from '../guide/guide.service';

function lessonTitle(concept: string) {
  const parts = concept.split(':').filter(Boolean);
  const label = parts.at(-2) ?? parts[0];
  if (!label || /^[0-9a-f-]{16,}$/i.test(label) || /^\d+$/.test(label)) return 'Learning unit';
  return label.replace(/[-_]+/g, ' ').replace(/\b[a-z]/g, letter => letter.toUpperCase()).trim().slice(0, 80) || 'Learning unit';
}

@Injectable()
export class ContinuityQueryService {
  constructor(private readonly access: LearningWorkspaceAccess, private readonly learning: LearningService,
    private readonly curriculum: PersonalCurriculumService, private readonly config: ConfigService,
    private readonly activities: ActivityService, private readonly guide: GuideService) {}

  async next(uid: string, workspaceId: string, includeProjects: boolean) {
    const next = await this.access.withOwner(uid, workspaceId, async () => {
      const [{ active, due, incomplete }, project, draft] = await Promise.all([
        this.learning.latestResume(uid, workspaceId),
        includeProjects ? this.activities.latestProject({ uid, workspaceId }, this.config.get('DATA_PROJECT_SOURCE_EDITOR_ENABLED') === 'true') : null,
        this.config.get('DATA_GUIDE_ENABLED') === 'true' ? this.guide.latestDraft({ uid, workspaceId }) : null,
      ]);
      if (incomplete) throw new ServiceUnavailableException('Your recent lesson could not be confirmed.');
      const localProject = project?.workspaceId === workspaceId;
      if (draft && (!active || draft.updatedAt.getTime() > Date.parse(active.session.updatedAt)) &&
          (!localProject || draft.updatedAt.getTime() > project.openedAt.getTime())) {
        return { activityId: draft.id, kind: 'ASK', title: 'Ask draft', step: 'composer',
          route: '/dashboard/ask?' + new URLSearchParams({ conversation: draft.id }),
          reason: 'Your place is saved.', primaryLabel: 'Continue draft', updatedAt: draft.updatedAt.toISOString() };
      }
      if (project && (!active || (localProject && project.openedAt.getTime() > Date.parse(active.session.updatedAt)))) {
        const { activity, checkpoint, object } = project;
        const step = checkpoint?.stepKey ?? 'editor';
        if (!['editor', 'history'].includes(step)) {
          throw new ServiceUnavailableException('Your project position could not be checked.');
        }
        return { activityId: activity?.id ?? null, kind: 'BUILD', title: object.title, step, objectId: object.id,
          ...(localProject ? {} : { targetWorkspaceId: project.workspaceId }),
          route: '/dashboard/build?' + new URLSearchParams({ artifact: object.id, ...(activity && { activity: activity.id, step }) }),
          reason: 'Your place is saved.', primaryLabel: 'Continue', updatedAt: project.openedAt.toISOString() };
      }
      const lesson = active ?? due;
      if (lesson) {
        const { session, effectiveStep } = lesson;
        return { activityId: session.sessionId, kind: active ? 'LEARN' : 'PRACTICE', title: session.title ?? lessonTitle(session.concept.conceptId), step: effectiveStep,
          route: '/dashboard/learn?' + new URLSearchParams({ session: session.sessionId, step: effectiveStep }),
          reason: active ? 'Your place is saved.' : 'Your lesson is ready for review.',
          primaryLabel: active ? 'Continue' : 'Review lesson', updatedAt: session.updatedAt };
      }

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
      return { activityId: null, kind: 'FIRST_STEP', title: 'Start learning', route: '/dashboard/learn',
        reason: 'No saved lesson or curriculum place.', primaryLabel: 'Start learning', updatedAt: null };
    });
    return { version: 1, uid, workspaceId, next, secondary: [], stale: false };
  }
}
