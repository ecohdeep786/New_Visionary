import { NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { learningId } from '../learning/learning.contract';
import type { LearningService } from '../learning/learning.service';
import { matchesPublishedConcept, PublishedSourceChanged, publishedStudyCriteria } from '../learning/published-lesson.source';
import type { ProjectLearningOrigin, ProjectLessonReference, ProjectOwner } from './project-types';

// Called only with a fresh server resume, never a browser-supplied lesson.
// Preserve an ordinary lesson link when the work has no assessed evidence.
export function projectLessonOrigin(owner: ProjectOwner, ref: ProjectLessonReference,
  view: Awaited<ReturnType<LearningService['readResume']>>): Pick<ProjectLearningOrigin, 'title' | 'brief'> {
  const { session, practice, practiceEvidence, publishedLesson } = view;
  const pin = session.publishedTopic;
  if (session.uid !== owner.uid || session.workspaceId !== owner.workspaceId || session.sessionId !== ref.sessionId ||
      session.status !== 'active' || !matchesPublishedConcept(pin, session.concept) || session.title !== pin.title)
    throw new NotFoundException('This published lesson is unavailable.');
  if (pin.digest !== ref.sourceRevision || publishedLesson?.pin.digest !== pin.digest) throw new PublishedSourceChanged();
  const title = pin.title;
  const check = 'lastAssessment' in view ? view.lastAssessment : undefined;
  const count = publishedLesson.study?.practiceTotal;
  if (session.phase !== 'check_passed' || !check?.passed || !learningId.test(check.id) || !check.checkId ||
      !Number.isSafeInteger(count) || count < 1 || count > 8 || practice?.question !== null ||
      practice.total !== count || practice.round !== count || practiceEvidence?.length !== count ||
      new Set(practiceEvidence.map(row => row.questionId)).size !== count ||
      !practiceEvidence.every(row => row.passed === true && row.questionId && Number.isFinite(Date.parse(row.assessedAt))))
    return { title };
  const rubric = 'apply-review-v1';
  const evidenceDigest = createHash('sha256').update(JSON.stringify([
    owner.uid, owner.workspaceId, ref.sessionId, pin.digest, title, publishedStudyCriteria, rubric,
    session.revision, check.id, check.checkId, practiceEvidence.map(row => [row.questionId, row.assessedAt]),
  ])).digest('hex');
  return { title, brief: { objective: title, criteriaVersion: publishedStudyCriteria, rubric, practiceCount: count, evidenceDigest } };
}
