import { BadRequestException, ConflictException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { DocumentData } from 'firebase-admin/firestore';
import { createHash } from 'node:crypto';
import { learningId } from './learning.contract';
import { resumeWorkspaceId } from './learning-resume.contract';
import { PersonalCurriculumService } from './personal-curriculum.service';
import { curriculumDigest } from './curriculum-bundle';
import { normalizePublishedStudy, type PublishedStudyContent } from './published-study.content';

const outlineId = /^[A-Za-z0-9_:.~-]{1,600}$/;
const releaseId = /^[A-Za-z0-9_:.~-]{1,180}$/;
const sha256 = /^[a-f0-9]{64}$/;
const text = (value: unknown, limit: number): value is string =>
  typeof value === 'string' && value.length <= limit && Boolean(value.trim()) && !/[\x00-\x1f\x7f]/.test(value);
export const publishedStudyCriteria = 'published-study-v1';
export class PublishedSourceChanged extends ConflictException {
  constructor() {
    super({
      code: 'curriculum_source_changed',
      message: 'This lesson uses an earlier source edition. Open the current published topic to continue.',
    });
  }
}
const unavailable = () => new NotFoundException('This published topic is unavailable in your curriculum.');

const invalidSelection = () => new BadRequestException('Choose a topic from your current published curriculum.');

export function readPublishedLesson(input: unknown) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).length !== 3) throw invalidSelection();
  const { workspaceId, topicId, edition } = input as Record<string, unknown>;
  if (typeof workspaceId !== 'string' || !resumeWorkspaceId.test(workspaceId) ||
      typeof topicId !== 'string' || !outlineId.test(topicId) || typeof edition !== 'string' || !sha256.test(edition)) throw invalidSelection();
  return { workspaceId, topicId, edition };
}

export function readPublishedChapter(input: unknown) {
  const invalid = () => new BadRequestException('Choose a chapter from your current published curriculum.');
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).some(key => !['workspaceId', 'chapterId', 'edition', 'afterTopic'].includes(key))) throw invalid();
  const { workspaceId, chapterId, edition, afterTopic } = input as Record<string, unknown>;
  if (typeof workspaceId !== 'string' || !resumeWorkspaceId.test(workspaceId) ||
      typeof chapterId !== 'string' || !outlineId.test(chapterId) || typeof edition !== 'string' || !sha256.test(edition) ||
      afterTopic !== undefined && (typeof afterTopic !== 'string' || !outlineId.test(afterTopic))) throw invalid();
  return { workspaceId, chapterId, edition, afterTopic: typeof afterTopic === 'string' ? afterTopic : null };
}

export function openPublishedLesson(input: unknown) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw invalidSelection();
  const { version, commandId, ...selection } = input as Record<string, unknown>;
  if (version !== 1 || typeof commandId !== 'string' || !learningId.test(commandId)) throw invalidSelection();
  return { commandId, ...readPublishedLesson(selection) };
}

export type PublishedLessonPin = { topicId: string; releaseId: string; title: string; digest: string };
export type PublishedLessonMaterial = {
  pin: PublishedLessonPin;
  edition: string;
  locale: string;
  trail: string[];
  concepts: string[];
  source: { provider: string; officialUrl: string; version: string; verifiedOn: string };
};

export function displayPublishedLesson(material: PublishedLessonMaterial & { study?: PublishedStudyContent }) {
  const { study, ...lesson } = material;
  return { ...lesson, ...(study && { study: { sourceSection: study.sourceSection, explanation: study.explanation,
    practiceTotal: study.practice.length } }) };
}

export function isPublishedLessonPin(value: unknown): value is PublishedLessonPin {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const { topicId, releaseId: source, title, digest } = value as Record<string, unknown>;
  return typeof topicId === 'string' && outlineId.test(topicId) && typeof source === 'string' && releaseId.test(source) &&
    text(title, 240) && typeof digest === 'string' && sha256.test(digest);
}

export function matchesPublishedConcept(pin: unknown, concept: DocumentData | undefined): pin is PublishedLessonPin {
  return isPublishedLessonPin(pin) && concept?.sourceVersion === pin.digest && concept.sourceId === pin.releaseId &&
    concept.conceptId === 'published-topic:' + pin.digest && concept.criteriaVersion === publishedStudyCriteria;
}

// Only the catalogue can pin a lesson. A private check can supply its own
// provider and answer key, so neither establishes reviewed progress.
export function isReviewedStudySession(row: DocumentData, uid: string, workspaceId: string, sessionId: string): boolean {
  const { publishedTopic, concept, loop } = row;
  return matchesPublishedConcept(publishedTopic, concept) && learningId.test(sessionId) &&
    row.uid === uid && row.workspaceId === workspaceId && row.sessionId === sessionId &&
    loop?.uid === uid && loop.workspaceId === workspaceId && loop.sessionId === sessionId &&
    loop.conceptId === concept.conceptId && loop.sourceVersion === concept.sourceVersion &&
    loop.criteriaVersion === concept.criteriaVersion;
}

@Injectable()
export class PublishedLessonSource {
  constructor(private readonly curriculum: PersonalCurriculumService, private readonly config: ConfigService) {}

  async current(uid: string, workspaceId: string, topicId: string): Promise<PublishedLessonMaterial & { study?: PublishedStudyContent }> {
    if (this.config.get('DATA_PERSONAL_CURRICULUM_ENABLED') !== 'true') throw unavailable();
    return this.material(await this.curriculum.lesson(uid, workspaceId, topicId), topicId);
  }

  async chapter(uid: string, input: ReturnType<typeof readPublishedChapter>) {
    if (this.config.get('DATA_PERSONAL_CURRICULUM_ENABLED') !== 'true') throw unavailable();
    const { workspaceId, chapterId, edition, afterTopic } = input;
    const page = await this.curriculum.chapterLessons(uid, workspaceId, chapterId, edition, afterTopic);
    return { ...page, lessons: page.lessons.map(row => this.material(row, row.view.node.id)) };
  }

  async practiceCatalogue(uid: string, workspaceId: string, cursor?: { edition: string; topicId: string }) {
    if (this.config.get('DATA_PERSONAL_CURRICULUM_ENABLED') !== 'true') return { edition: null, nextCursor: null, lessons: [] };
    const page = await this.curriculum.practiceLessons(uid, workspaceId, cursor);
    return { ...page, lessons: page.lessons.map(row => ({ ...this.material(row, row.view.node.id),
      subjectId: row.view.trail[0].id })) };
  }

  private material({ view, study: stored }: { view: Awaited<ReturnType<PersonalCurriculumService['lesson']>>['view'];
    study?: { sourceDigest: string; contentDigest: string; content: unknown } | null }, topicId: string) {
    const { node, trail, children, release, source } = view;
    if (node.kind !== 'topic' || node.id !== topicId) throw unavailable();
    const sourceUnavailable = () => new ServiceUnavailableException('This published lesson source could not be confirmed.');
    let official: URL;
    try { official = new URL(source.officialUrl); } catch { throw sourceUnavailable(); }
    const names = trail.slice(0, -1).map(item => item.title);
    const concepts = children.slice(0, 12).map(child => child.title);
    if (official.protocol !== 'https:' || official.username || official.password || official.href.length > 2048 ||
        !releaseId.test(release.id) || !sha256.test(release.manifestDigest) || !sha256.test(source.sha256) ||
        !text(node.title, 240) || !text(source.provider, 120) || !text(source.version, 160) ||
        !/^\d{4}-\d{2}-\d{2}$/.test(source.verifiedOn) || !/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(source.medium) ||
        names.length !== 3 || !names.every(name => text(name, 240)) ||
        !concepts.every(name => text(name, 240))) throw sourceUnavailable();
    const metadata = { provider: source.provider, officialUrl: official.href, version: source.version, verifiedOn: source.verifiedOn };
    let study;
    if (stored) {
      try { study = normalizePublishedStudy(stored.content); } catch { throw sourceUnavailable(); }
      if (source.sha256 !== stored.sourceDigest || curriculumDigest(study) !== stored.contentDigest) throw sourceUnavailable();
    }
    const digest = createHash('sha256').update(JSON.stringify([
      release.id, release.revision, release.manifestDigest, topicId, node.title, trail, children, source.sha256, source.medium, metadata,
      ...(stored ? [stored.contentDigest] : []),
    ])).digest('hex');
    return { pin: { topicId, releaseId: release.id, title: node.title, digest }, edition: release.manifestDigest,
      locale: source.medium, trail: names, concepts, source: metadata, ...(study ? { study } : {}) };
  }

  async confirm(uid: string, workspaceId: string, pin: PublishedLessonPin) {
    try {
      const material = await this.current(uid, workspaceId, pin.topicId);
      if (material.pin.digest !== pin.digest) throw new PublishedSourceChanged();
      return material;
    } catch (error) {
      if (error instanceof NotFoundException) throw new PublishedSourceChanged();
      throw error;
    }
  }
}
