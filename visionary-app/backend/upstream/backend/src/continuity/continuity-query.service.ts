import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LearningService } from '../learning/learning.service';
import { LearningWorkspaceAccess } from '../learning/learning-workspace-access';
import { PersonalCurriculumService } from '../learning/personal-curriculum.service';

function lessonTitle(concept: string) {
  const parts = concept.split(':').filter(Boolean);
  const label = parts.at(-2) ?? parts[0];
  if (!label || /^[0-9a-f-]{16,}$/i.test(label) || /^\d+$/.test(label)) return 'Learning unit';
  return label.replace(/[-_]+/g, ' ').replace(/\b[a-z]/g, letter => letter.toUpperCase()).trim().slice(0, 80) || 'Learning unit';
}

@Injectable()
export class ContinuityQueryService {
  constructor(private readonly access: LearningWorkspaceAccess, private readonly learning: LearningService,
    private readonly curriculum: PersonalCurriculumService, private readonly config: ConfigService) {}

  async next(uid: string, workspaceId: string) {
    const next = await this.access.withOwner(uid, workspaceId, async () => {
      const active = await this.learning.latestResume(uid, workspaceId);
      if (active) {
        const { session, effectiveStep } = active;
        return { activityId: session.sessionId, kind: 'LEARN', title: lessonTitle(session.concept.conceptId), step: effectiveStep,
          route: '/dashboard/learn?' + new URLSearchParams({ session: session.sessionId, step: effectiveStep }),
          reason: 'Your place is saved.', primaryLabel: 'Continue', updatedAt: session.updatedAt };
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
