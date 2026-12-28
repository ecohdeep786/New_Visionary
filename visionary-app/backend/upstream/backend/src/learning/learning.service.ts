import { BadRequestException, ConflictException, HttpException, Injectable, Logger, NotFoundException, Optional, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { FieldPath, Firestore, type DocumentData, type DocumentReference, type Query, type Transaction } from 'firebase-admin/firestore';
import { createHash, randomUUID } from 'node:crypto';
import { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import { accountPath } from '../auth/firebase-product/account-storage';
import { matchesGradingRevision, pedagogies, TeachingLoop, TeachingPolicyError, presentTeachingCheck, recordTeachingCheck, startTeachingLoop, teachingLoopState } from './teaching-policy';
import { assessTeachingCheckCommand, cancelLearningSessionCommand, learningId, presentTeachingCheckCommand, startLearningSessionCommand } from './learning.contract';

import { isSavedLearningPosition, learningCheckpoint, resumeStepFor, type ResumeStep, type SavedLearningPosition } from './learning-resume.contract';
import { changePractice, examplePractice, practiceOrder, practiceQuestion, practiceView, type AuthoredExample, type PracticeBank } from './learning-example-practice';
import { PracticeIntelligence, type PracticeModelInput, type PracticeOperation } from './practice-guidance';
import { beginPracticeReview, practiceEvidence, practiceReviewDueAt, revealPracticeHint, selectPracticeQuestion } from './published-practice';
import { modelProfile } from '../guide/model-profile';
import { migrationDigest, migrationUnit, type DeviceLessonClassroom, type LegacyLearningUnit } from '../migration/local-migration.contract';
import { displayPublishedLesson, isReviewedStudySession, matchesPublishedConcept, PublishedLessonSource, PublishedSourceChanged, publishedStudyCriteria,
  type openPublishedLesson, type readPublishedChapter, type readPublishedLesson } from './published-lesson.source';
import { studyPracticeLimit, type PublishedStudyContent } from './published-study.content';
import { assertTutorUnpaused, readTutorState, tutorReference } from './tutor-state';

type PublishedLesson = Awaited<ReturnType<PublishedLessonSource['current']>>;
type Checkpoint = ReturnType<typeof learningCheckpoint>;
type PublishedPosition = { sessionId: string; step: ResumeStep; practice: 'review_due' | 'finished' | null };
type PracticeGuidance = { topicId: string; operation: PracticeOperation };

export function guardianLearningQueries(sessions: Query, workspaceId: string, from: string, cutOff: string) {
  const started = sessions.where('workspaceId', '==', workspaceId).where('status', '==', 'active')
    .where('createdAt', '>=', from).where('createdAt', '<', cutOff);
  return [started.count(), started.orderBy('createdAt').orderBy(FieldPath.documentId()).limit(100)] as const;
}

export const learningHistoryStatuses = ['active', 'cancelled', 'completed'];

const digest = (value: string) => createHash('sha256').update(value).digest('hex');
const now = () => new Date().toISOString();
const referenceText = (value: unknown, maximum: number): value is string =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= maximum;
const changed = () => new ConflictException('This learning activity changed on another device or tab. Load the saved activity before continuing.');
const authoredExampleOf = (value: unknown): AuthoredExample | undefined =>
  value === 'fractions' || value === 'cube' ? value : undefined;
const examplePin = (concept?: { conceptId?: unknown; provider?: unknown; sourceId?: unknown }) =>
  [concept?.conceptId, concept?.sourceId].some(value => typeof value === 'string' && /^sample:/i.test(value.trim())) ||
  (typeof concept?.provider === 'string' && /^(authored-sample|visionary authored samples)$/i.test(concept.provider.trim()));

// The command fingerprint covers the request, not the stored result. Check the original
// public projection without consulting a later check or requiring a saved private choice.
function validAssessmentReplay(result: DocumentData, command: ReturnType<typeof assessTeachingCheckCommand>) {
  const only = (value: unknown, keys: string[]) => value !== null && typeof value === 'object' &&
    !Array.isArray(value) && Object.keys(value).every(key => keys.includes(key));
  const { concept, check, receipt, publishedTopic, failedChecks, maxFailedChecks } = result;
  if (!only(result, ['version', 'uid', 'sessionId', 'workspaceId', 'status', 'concept', 'authoredExample', 'title',
    'publishedTopic', 'phase', 'revision', 'failedChecks', 'maxFailedChecks', 'previousStrategy', 'checkPassed',
    'reviewSuggested', 'check', 'createdAt', 'updatedAt', 'receipt']) ||
    result.version !== 1 || result.status !== 'active' || result.workspaceId !== command.workspaceId ||
    result.revision !== command.expectedRevision + 1 || typeof result.createdAt !== 'string' || typeof result.updatedAt !== 'string' ||
    (result.title !== undefined && typeof result.title !== 'string') ||
    (result.authoredExample !== undefined && !authoredExampleOf(result.authoredExample))) return false;
  if (!only(concept, ['conceptId', 'provider', 'sourceId', 'sourceVersion', 'criteriaVersion']) ||
    typeof concept.conceptId !== 'string' || typeof concept.provider !== 'string' || typeof concept.sourceId !== 'string' ||
    concept.sourceVersion !== command.sourceVersion || concept.criteriaVersion !== command.criteriaVersion) return false;
  if (publishedTopic !== undefined || command.criteriaVersion === publishedStudyCriteria) {
    if (!only(publishedTopic, ['topicId', 'releaseId', 'title', 'digest']) ||
      !matchesPublishedConcept(publishedTopic, concept) || publishedTopic.title !== result.title) return false;
  }
  if (!only(check, ['checkId', 'strategy', 'optionCount']) || check.checkId !== command.checkId ||
    !pedagogies.includes(check.strategy) || result.previousStrategy !== check.strategy ||
    !Number.isInteger(check.optionCount) || check.optionCount < 2 || check.optionCount > 8 || command.selection >= check.optionCount ||
    !only(receipt, ['id', 'checkId', 'passed']) || receipt.id !== command.commandId || receipt.checkId !== command.checkId ||
    typeof receipt.passed !== 'boolean' || result.checkPassed !== receipt.passed) return false;
  if (!Number.isInteger(maxFailedChecks) || maxFailedChecks < 1 || maxFailedChecks > 3 ||
    !Number.isInteger(failedChecks) || failedChecks < (receipt.passed ? 0 : 1) || failedChecks > maxFailedChecks) return false;
  const review = failedChecks === maxFailedChecks;
  if (receipt.passed && review) return false;
  return result.reviewSuggested === review && result.phase === (review ? 'review_suggested' : receipt.passed ? 'check_passed' : 'explain');
}

function practiceBank(example: AuthoredExample | undefined, phase: string, study?: PublishedStudyContent): PracticeBank | undefined {
  if (example) return examplePractice[example];
  if (phase === 'check_passed' || phase === 'review_suggested') {
    return study?.practice.map(item => ({ id: item.id, prompt: item.prompt, options: item.options,
      key: item.answerIndex, explanation: item.feedback, hintLadders: item.hintLadders }));
  }
}

function reviewedCheck(study: PublishedStudyContent | undefined, failedChecks: number) {
  const item = study?.checks[failedChecks];
  if (!item) throw new ServiceUnavailableException('The reviewed check could not be confirmed.');
  const { id: checkId, strategy, prompt, options, answerIndex } = item;
  return { check: { checkId, strategy, prompt, options, optionCount: options.length }, answerIndex };
}

// Owner-scoped durable teaching sessions. The server holds authored criteria,
// assesses every answer itself and keeps bounded loop revisions; a browser
// flag, model reply or elapsed time never creates trusted evidence.
@Injectable()
export class LearningService {
  private readonly logger = new Logger(LearningService.name);
  private readonly fixtureMode: boolean;
  constructor(private readonly accounts: FirebaseProductService, @Optional() config?: ConfigService,
    @Optional() private readonly publishedLessons?: PublishedLessonSource, @Optional() private readonly practiceModel?: PracticeIntelligence) {
    this.fixtureMode = config?.get('NODE_ENV') === 'test' && config.get('FIREBASE_PROJECT_KIND') === 'emulator';
  }

  private archivedExample(data: { authoredExample?: unknown; concept?: Parameters<typeof examplePin>[0] }) {
    return !this.fixtureMode && (Boolean(authoredExampleOf(data.authoredExample)) || examplePin(data.concept));
  }
  private sessions(db: Firestore, uid: string) { return db.collection(`${accountPath(uid)}/learningSessions`); }
  private commands(db: Firestore, uid: string) { return db.collection(`${accountPath(uid)}/learningCommands`); }
  private topicSession(db: Firestore, uid: string, workspaceId: string, sourceRevision: string) {
    return db.collection(`${accountPath(uid)}/learningTopicSessions`).doc(digest(JSON.stringify([workspaceId, sourceRevision])));
  }
  private async indexedPublishedSession(tx: Transaction, db: Firestore, topic: DocumentReference, uid: string,
    workspaceId: string, sourceVersion: string) {
    const pointer = await tx.get(topic);
    if (!pointer.exists) return null;
    const ref = this.publishedSessionReference(db, uid, pointer.data());
    const data = this.confirmIndexedPublishedSession((await tx.get(ref)).data(), uid, workspaceId, ref.id, sourceVersion);
    return data.status === 'active' ? { ref, data } : null;
  }

  private publishedSessionReference(db: Firestore, uid: string, pointer: DocumentData | undefined) {
    const sessionId = pointer?.sessionId;
    if (typeof sessionId !== 'string' || !learningId.test(sessionId)) {
      throw new ServiceUnavailableException('Your saved lesson could not be confirmed.');
    }
    return this.sessions(db, uid).doc(sessionId);
  }

  private confirmIndexedPublishedSession(data: DocumentData | undefined, uid: string, workspaceId: string, sessionId: string, sourceVersion: string) {
    if (!data || data.uid !== uid || data.sessionId !== sessionId || data.workspaceId !== workspaceId ||
        this.publishedPin(data)?.digest !== sourceVersion || !['active', 'cancelled'].includes(data.status)) {
      throw new ServiceUnavailableException('Your saved lesson could not be confirmed.');
    }
    return data;
  }

  private publishedPin(data: any) {
    const pin = data.publishedTopic;
    if (pin === undefined) return null;
    if (!matchesPublishedConcept(pin, data.concept)) {
      throw new ServiceUnavailableException('Your saved lesson source could not be confirmed.');
    }
    return pin;
  }
  private sourceCatalogue() {
    if (!this.publishedLessons) throw new ServiceUnavailableException('Published lesson sources are unavailable.');
    return this.publishedLessons;
  }
  private async currentPublishedCommand(sessionRef: DocumentReference, uid: string, command: {
    workspaceId: string; sourceVersion: string; criteriaVersion: string;
  }) {
    if (command.criteriaVersion !== publishedStudyCriteria) return undefined;
    const data = (await sessionRef.get()).data();
    if (data?.uid !== uid || data.workspaceId !== command.workspaceId || data.sessionId !== sessionRef.id) {
      throw new NotFoundException('This learning session is unavailable.');
    }
    const pin = this.publishedPin(data);
    if (!pin || pin.digest !== command.sourceVersion) throw changed();
    return this.sourceCatalogue().confirm(uid, command.workspaceId, pin);
  }
  private async stored<T>(operation: () => Promise<T>): Promise<T> {
    try { return await operation(); }
    catch (error) {
      if (error instanceof HttpException) throw error;
      if (error instanceof TeachingPolicyError) {
        if (error.code === 'invalid') throw new BadRequestException('This learning command or saved activity is not valid. Load the saved activity and retry.');
        throw new ConflictException('This learning activity changed or belongs to another source revision. Load the saved activity and retry.');
      }
      throw new ServiceUnavailableException('Learning progress could not be confirmed. Your saved work is kept; retry when connected.');
    }
  }
  private replay(data: any, uid: string, kind: string, fingerprint: string, sessionId?: string) {
    if (!data || data.uid !== uid || data.kind !== kind || data.fingerprint !== fingerprint ||
      data.receipt?.uid !== uid || data.receipt?.sessionId !== data.sessionId || sessionId !== undefined && data.sessionId !== sessionId) throw new ConflictException('This learning command already has different content. Load the saved activity and retry.');
    if (!this.archivedExample(data.receipt)) return data.receipt;
    if (kind !== 'cancel') throw new NotFoundException('This learning session is unavailable.');
    const { authoredExample, ...receipt } = data.receipt;
    return { ...receipt, archivedExample: true };
  }
  private projection(data: any, extra: Record<string, unknown> = {}) {
    const loop = data.loop as TeachingLoop;
    const authoredExample = authoredExampleOf(data.authoredExample);
    const pin = this.publishedPin(data);
    const imported = data.importedLesson ? this.importedSnapshot(data).unit : null;
    const attached = data.attachedDeviceLesson ? this.attachedSnapshot(data).unit : null;
    const historical = imported?.stage === 'completed';
    const title = pin?.title ?? imported?.title ?? attached?.title;
    if (data.status === 'completed' && !historical) throw new ServiceUnavailableException('Your completed lesson could not be confirmed.');
    return { version: 1, uid: data.uid, sessionId: data.sessionId, workspaceId: data.workspaceId, status: historical ? 'completed' : data.status,
      concept: { conceptId: data.concept.conceptId, provider: data.concept.provider, sourceId: data.concept.sourceId,
        sourceVersion: data.concept.sourceVersion, criteriaVersion: data.concept.criteriaVersion },
      ...(authoredExample && this.fixtureMode ? { authoredExample } : {}),
      ...(title && { title }),
      ...(pin && { publishedTopic: pin }),
      ...(this.archivedExample(data) ? { archivedExample: true } : {}),
      phase: loop.phase, revision: loop.revision, failedChecks: loop.failedChecks, maxFailedChecks: loop.maxFailedChecks,
      previousStrategy: loop.previousStrategy, checkPassed: loop.phase === 'check_passed', reviewSuggested: loop.phase === 'review_suggested',
      check: data.check ? { checkId: data.check.checkId, strategy: data.check.strategy, optionCount: data.check.optionCount } : null,
      createdAt: data.createdAt, updatedAt: data.updatedAt, ...(data.cancelledAt ? { cancelledAt: data.cancelledAt } : {}), ...extra };
  }
  private read(data: any, uid: string) {
    if (data.uid !== uid) throw new ServiceUnavailableException('Learning progress is unavailable.');
    try { teachingLoopState(data.loop); }
    catch { throw new ServiceUnavailableException('Learning progress could not be confirmed. Load your saved activity.'); }
    return this.projection(data);
  }
  private active(data: any, uid: string) {
    if (data.uid !== uid) throw new ServiceUnavailableException('Learning progress is unavailable.');
    if (this.archivedExample(data)) throw new NotFoundException('This learning session is unavailable.');
    if (data.importedLesson) throw new ConflictException('This imported lesson has a draft and no verified assessment.');
    let loop: TeachingLoop;
    try { loop = teachingLoopState(data.loop); }
    catch { throw new ServiceUnavailableException('Learning progress could not be confirmed. Load your saved activity.'); }
    if (data.status !== 'active') throw new ConflictException('This learning session is closed. Start a new activity or resume another saved activity.');
    return loop;
  }
  private scope(data: any, command: { workspaceId: string; sourceVersion: string; criteriaVersion: string }) {
    if (data.workspaceId !== command.workspaceId || data.concept.sourceVersion !== command.sourceVersion || data.concept.criteriaVersion !== command.criteriaVersion)
      throw new ConflictException('This learning activity belongs to another workspace or source revision. Load the saved activity and retry.');
  }

  async start(uid: string, input: unknown) {
    const command = startLearningSessionCommand(input);
    if (command.criteriaVersion === publishedStudyCriteria || command.conceptId.startsWith('published-topic:')) {
      throw new BadRequestException('Open a published topic from the curriculum.');
    }
    if (!this.fixtureMode && examplePin(command)) throw new NotFoundException('This learning activity is unavailable.');
    return this.startSession(uid, command);
  }

  startExample(uid: string, input: { commandId: string; workspaceId: string; example: AuthoredExample; practice: boolean }) {
    if (!this.fixtureMode) throw new NotFoundException('This learning activity is unavailable.');
    const { commandId, workspaceId, example, practice } = input;
    return this.startSession(uid, startLearningSessionCommand({
      version: 1, commandId, workspaceId, conceptId: 'sample:' + example + ':concept',
      provider: 'Visionary authored samples', sourceId: 'sample:math', sourceVersion: '2', criteriaVersion: '2',
    }), { id: example, practice });
  }

  private async readPublishedPositions(uid: string, workspaceId: string, lessons: PublishedLesson[]): Promise<Map<string, PublishedPosition | null>> {
    if (!lessons.length) return new Map();
    const db = this.accounts.getDatabase();
    return db.runTransaction(async tx => {
      const pointers = await tx.getAll(...lessons.map(lesson => this.topicSession(db, uid, workspaceId, lesson.pin.digest)));
      const existing = pointers.flatMap((pointer, index) => pointer.exists
        ? [{ ref: this.publishedSessionReference(db, uid, pointer.data()), lesson: lessons[index] }]
        : []);
      const snapshots = existing.length ? await tx.getAll(...existing.flatMap(({ ref }) => [
        ref, ref.collection('resume').doc('current'),
      ])) : [];
      const positions = existing.map(({ ref, lesson }, index) => {
        const data = this.confirmIndexedPublishedSession(snapshots[index * 2].data(), uid, workspaceId, ref.id, lesson.pin.digest);
        if (data.status === 'cancelled') return [lesson.pin.topicId, null] as const;
        const view = this.resumeView(data, uid, workspaceId, ref.id, snapshots[index * 2 + 1].data(), lesson);
        if (!view.resume) throw new ServiceUnavailableException('Your saved lesson position could not be confirmed.');
        const practice = view.practiceReview ? view.practiceReview.due ? 'review_due' as const : 'finished' as const : null;
        return [lesson.pin.topicId, { sessionId: ref.id, step: view.effectiveStep, practice }] as const;
      });
      return new Map(positions);
    }, { readOnly: true });
  }

  publishedChapterPositions(uid: string, input: ReturnType<typeof readPublishedChapter>) {
    return this.stored(async () => {
      const catalogue = this.sourceCatalogue();
      const { lessons, nextAfter } = await catalogue.chapter(uid, input);
      const saved = await this.readPublishedPositions(uid, input.workspaceId, lessons);
      const checked = await catalogue.chapter(uid, input);
      if (checked.nextAfter !== nextAfter || checked.lessons.length !== lessons.length ||
          checked.lessons.some((lesson, index) => lesson.pin.digest !== lessons[index].pin.digest)) throw new PublishedSourceChanged();
      const topics = lessons.map(({ pin }) => {
        const position = saved.get(pin.topicId);
        return { topicId: pin.topicId, saved: position ? { step: position.step, practice: position.practice } : null };
      });
      return { version: 1, uid, ...input, topics, nextAfter };
    });
  }

  publishedPosition(uid: string, input: ReturnType<typeof readPublishedLesson>) {
    return this.stored(async () => {
      const { workspaceId, topicId, edition } = input;
      const catalogue = this.sourceCatalogue();
      const source = await catalogue.current(uid, workspaceId, topicId);
      if (source.edition !== edition) throw new PublishedSourceChanged();
      const positions = await this.readPublishedPositions(uid, workspaceId, [source]);
      await catalogue.confirm(uid, workspaceId, source.pin);
      return { version: 1, uid, workspaceId, topicId, edition, saved: positions.get(topicId) ?? null };
    });
  }

  openPublished(uid: string, input: ReturnType<typeof openPublishedLesson>) {
    return this.stored(async () => {
      const { workspaceId, topicId, edition, commandId } = input;
      const source = await this.sourceCatalogue().current(uid, workspaceId, topicId);
      if (source.edition !== edition) throw new PublishedSourceChanged();
      const { pin } = source;
      const command = startLearningSessionCommand({ version: 1, commandId, workspaceId,
        conceptId: 'published-topic:' + pin.digest, sourceId: pin.releaseId, sourceVersion: pin.digest,
        criteriaVersion: publishedStudyCriteria, provider: source.source.provider, maxFailedChecks: source.study?.checks.length });
      const receipt = await this.startSession(uid, command, undefined, source);
      await this.sourceCatalogue().confirm(uid, workspaceId, pin);
      return receipt;
    });
  }

  private async startSession(uid: string, command: ReturnType<typeof startLearningSessionCommand>,
    example?: { id: AuthoredExample; practice: boolean }, material?: PublishedLesson) {
    return this.stored(async () => {
      const published = material?.pin;
      const kind = example ? 'start-example' : published ? 'open-published-topic' : 'start';
      const fingerprint = digest(JSON.stringify(example ? [kind, command, ...(example.practice ? ['practice'] : [])]
        : published ? [kind, command, published] : command));
      const db = this.accounts.getDatabase();
      const receiptRef = this.commands(db, uid).doc(command.commandId);
      const sessions = this.sessions(db, uid);
      const topicRef = published && this.topicSession(db, uid, command.workspaceId, published.digest);
      return db.runTransaction(async tx => {
        const previous = await tx.get(receiptRef);
        if (previous.exists) return this.replay(previous.data(), uid, kind, fingerprint);
        if (topicRef) {
          const existing = await this.indexedPublishedSession(tx, db, topicRef, uid, command.workspaceId, published.digest);
          if (existing) {
            const receipt = this.read(existing.data, uid);
            tx.create(receiptRef, { uid, commandId: command.commandId, kind, fingerprint, sessionId: existing.ref.id, receipt, createdAt: now() });
            return receipt;
          }
        }
        // Explicit identifier: the client and controller validate one opaque UUID shape.
        const sessionId = randomUUID(), sessionRef = sessions.doc(sessionId), at = now();
        const loop = startTeachingLoop({ uid, workspaceId: command.workspaceId, conceptId: command.conceptId,
          sourceVersion: command.sourceVersion, criteriaVersion: command.criteriaVersion }, sessionId, command.maxFailedChecks);
        const data = { schemaVersion: 1, uid, sessionId, workspaceId: command.workspaceId,
          concept: { conceptId: command.conceptId, provider: command.provider, sourceId: command.sourceId,
            sourceVersion: command.sourceVersion, criteriaVersion: command.criteriaVersion },
          status: 'active', createdAt: at, updatedAt: at, loop, check: null,
          ...(published && { publishedTopic: published }),
          ...(material?.study && { reviewedPractice: { subject: material.trail[0], total: material.study.practice.length, round: 0 },
            practiceResults: [] }),
          ...(example ? { authoredExample: example.id, ...(example.practice ? { practiceActive: true } : {}) } : {}) };
        const receipt = this.projection(data, example?.practice ? { startedInPractice: true } : {});
        tx.create(sessionRef, data);
        if (example?.practice || topicRef) {
          const initial: SavedLearningPosition = { version: 1, revision: 1, teachingRevision: 0, step: topicRef ? 'explain' : 'practice',
            position: { anchor: 'lesson-view', offset: 0 }, updatedAt: at };
          tx.create(sessionRef.collection('resume').doc('current'), initial);
        }
        if (topicRef) tx.set(topicRef, { sessionId });
        tx.set(receiptRef, { uid, commandId: command.commandId, kind, fingerprint, sessionId, receipt, createdAt: at });
        return receipt;
      });
    });
  }

  async get(uid: string, sessionId: string) {
    return this.stored(async () => {
      const stored = await this.sessions(this.accounts.getDatabase(), uid).doc(sessionId).get();
      if (!stored.exists) throw new NotFoundException('This learning session is unavailable.');
      const session = this.read(stored.data(), uid);
      if (session.publishedTopic && session.status === 'active') {
        await this.sourceCatalogue().confirm(uid, session.workspaceId, session.publishedTopic);
      }
      return session;
    });
  }

  private importedSnapshot(data: any) {
    return this.deviceLessonSnapshot(data.importedLesson);
  }

  private attachedSnapshot(data: any) {
    const copy = this.deviceLessonSnapshot(data.attachedDeviceLesson);
    if (copy.unit.connected?.sessionId !== data.sessionId || copy.unit.stage === 'completed') {
      throw new ServiceUnavailableException('Your attached lesson could not be confirmed.');
    }
    return copy;
  }

  private deviceLessonSnapshot(snapshot: unknown) {
    try {
      const { fingerprint, unit } = snapshot as { fingerprint?: string; unit?: unknown };
      const record = migrationUnit(unit);
      if (fingerprint !== migrationDigest(record)) throw Error();
      return { fingerprint: fingerprint as string, unit: record };
    } catch {
      throw new ServiceUnavailableException('Your imported lesson could not be confirmed.');
    }
  }

  private confirmDeviceLessonOrigin(uid: string, workspaceId: string, unit: LegacyLearningUnit, data: any, position: unknown) {
    const link = unit.connected!;
    const lesson = this.resumeView(data, uid, workspaceId, link.sessionId, position);
    const { concept, revision } = lesson.session;
    const source = unit.source!;
    if (lesson.imported || concept.conceptId !== unit.conceptId || concept.provider !== source.provider ||
        concept.sourceId !== source.sourceId || concept.sourceVersion !== source.version || concept.criteriaVersion !== source.version ||
        link.teachingRevision > revision) {
      throw new ConflictException('The earlier lesson does not match this saved source. The device copy was kept.');
    }
    return lesson;
  }

  private attachedDevicePosition(lesson: ReturnType<LearningService['resumeView']>, unit: LegacyLearningUnit, updatedAt: string): SavedLearningPosition {
    const { session, question } = lesson;
    const step = unit.stage as SavedLearningPosition['step'];
    const compatible = step === resumeStepFor(session.phase) || session.phase === 'check_passed' && step === 'build';
    if (lesson.resume || session.status !== 'active' || unit.connected!.teachingRevision !== session.revision || !compatible) {
      throw new ConflictException('The saved place changed. The earlier device copy was kept.');
    }
    const expected = unit.question;
    if (step === 'check' ? !question || !expected || expected.id !== question.checkId || expected.prompt !== question.prompt ||
        JSON.stringify(expected.options) !== JSON.stringify(question.options)
      : unit.selection !== undefined && step !== 'practice') {
      throw new ConflictException('The saved question changed. The earlier choice was kept on its device.');
    }
    return { version: 1, revision: 1, teachingRevision: session.revision, step, updatedAt,
      position: { anchor: 'lesson-view', offset: 0 },
      ...(unit.representation && { representation: unit.representation }),
      ...(step === 'check' && expected && unit.selection !== undefined && { answerDraft: { checkId: expected.id, selection: unit.selection } }) };
  }

  async importDeviceLessons(uid: string, workspaceId: string, entries: { id: string; unit: LegacyLearningUnit }[]) {
    return this.stored(async () => {
      const db = this.accounts.getDatabase();
      const sessions = this.sessions(db, uid);
      const refs = entries.map(entry => sessions.doc(entry.id));
      const originals = entries.flatMap(({ unit }) => {
        if (!unit.connected) return [];
        const ref = sessions.doc(unit.connected.sessionId);
        return [ref, ref.collection('resume').doc('current')];
      });
      const reads = [...new Map([...refs, ...originals].map(ref => [ref.path, ref])).values()];
      await db.runTransaction(async tx => {
        const snapshots = new Map((await tx.getAll(...reads)).map(row => [row.ref.path, row]));
        for (const [index, { id, unit }] of entries.entries()) {
          const snapshot = snapshots.get(refs[index].path)!;
          const existing = snapshot.data();
          const fingerprint = migrationDigest(unit);
          const historical = unit.stage === 'completed';
          if (unit.connected) {
            const ref = sessions.doc(unit.connected.sessionId);
            const resumeRef = ref.collection('resume').doc('current');
            const original = this.confirmDeviceLessonOrigin(uid, workspaceId, unit,
              snapshots.get(ref.path)?.data(), snapshots.get(resumeRef.path)?.data());
            if (!historical) {
              if (id !== ref.id) throw changed();
              if (original.attachment?.fingerprint === fingerprint && original.resume) continue;
              const at = snapshot.readTime.toDate().toISOString();
              const position = this.attachedDevicePosition(original, unit, at);
              tx.create(resumeRef, position);
              tx.update(ref, { updatedAt: at, attachedDeviceLesson: { fingerprint, unit } });
              continue;
            }
          }
          if (existing) {
            if (existing.uid !== uid || existing.workspaceId !== workspaceId || existing.sessionId !== id ||
                !existing.importedLesson || this.importedSnapshot(existing).fingerprint !== fingerprint) {
              throw new ConflictException('This lesson was already transferred with other content. The device copy was kept.');
            }
            if (historical && existing.status !== 'completed') tx.update(refs[index], { status: 'completed' });
            continue;
          }
          const pins = { uid, workspaceId, conceptId: 'device-transfer:' + id, sourceVersion: 'device-transfer-v1', criteriaVersion: 'unassessed' };
          const at = historical ? unit.updatedAt : snapshot.readTime.toDate().toISOString();
          const loop = startTeachingLoop(pins, id, 3);
          const step = unit.stage === 'completed' ? 'review' : unit.stage;
          const resume: SavedLearningPosition = {
            version: 1, revision: 1, teachingRevision: 0, step, position: { anchor: 'lesson-view', offset: 0 },
            updatedAt: at,
            ...(unit.representation ? { representation: unit.representation } : {}),
            ...(unit.question && unit.selection !== undefined ? { answerDraft: { checkId: unit.question.id, selection: unit.selection } } : {}),
          };
          tx.create(refs[index], { schemaVersion: 1, uid, sessionId: id, workspaceId, status: historical ? 'completed' : 'active',
            createdAt: at, updatedAt: at, loop, check: null,
            concept: { conceptId: pins.conceptId, provider: 'Imported device lesson', sourceId: id,
              sourceVersion: pins.sourceVersion, criteriaVersion: pins.criteriaVersion },
            importedLesson: { fingerprint, unit },
          });
          tx.create(refs[index].collection('resume').doc('current'), resume);
        }
      });
    });
  }

  async verifyDeviceLessons(uid: string, workspaceId: string, entries: { id: string; fingerprint: string }[]) {
    if (!entries.length) return [];
    return this.stored(async () => {
      const db = this.accounts.getDatabase();
      const sessions = this.sessions(db, uid);
      const refs = entries.flatMap(entry => {
        const ref = sessions.doc(entry.id);
        return [ref, ref.collection('resume').doc('current')];
      });
      const snapshots = await db.getAll(...refs);
      return entries.flatMap((entry, index) => {
        const data = snapshots[index * 2].data(), position = snapshots[index * 2 + 1].data();
        const restored = this.resumeView(data, uid, workspaceId, entry.id, position);
        const copy = data?.importedLesson ? this.importedSnapshot(data) : this.attachedSnapshot(data);
        if (!restored.resume || copy.fingerprint !== entry.fingerprint) {
          throw new ServiceUnavailableException('Your imported lesson could not be read back.');
        }
        return copy.unit.classroom ? [copy.unit.classroom] : [];
      });
    });
  }

  async list(uid: string, options: { workspaceId: string; after?: string; limit?: number }) {
    if (typeof options.workspaceId !== 'string' || !/^[A-Za-z0-9:._-]{1,128}$/.test(options.workspaceId)) throw new BadRequestException('Use a valid learning workspace.');
    return this.stored(async () => {
      let query = this.sessions(this.accounts.getDatabase(), uid).orderBy(FieldPath.documentId())
        .where('workspaceId', '==', options.workspaceId);
      if (options.after) query = query.startAfter(options.after);
      const maximum = options.limit ?? 20;
      const result = await query.limit(maximum + 1).get(), rows = result.docs.slice(0, maximum);
      return { version: 1, uid, items: rows.map(row => this.read(row.data(), uid)),
        nextCursor: result.docs.length > maximum ? rows.at(-1).id : null };
    });
  }


  private resumeView(data: any, uid: string, workspaceId: string, sessionId: string, stored: unknown, material?: PublishedLesson) {
    if (data?.uid !== uid || data.workspaceId !== workspaceId || data.sessionId !== sessionId || this.archivedExample(data)) {
      throw new NotFoundException('This learning session is unavailable.');
    }
    const session = this.read(data, uid);
    if (!learningHistoryStatuses.includes(session.status) || data.loop.sessionId !== sessionId ||
        data.loop.uid !== uid || data.loop.workspaceId !== workspaceId || data.loop.conceptId !== session.concept.conceptId ||
        data.loop.sourceVersion !== session.concept.sourceVersion || data.loop.criteriaVersion !== session.concept.criteriaVersion) {
      throw new ServiceUnavailableException('Your saved position could not be checked.');
    }
    if (stored !== undefined && !isSavedLearningPosition(stored)) {
      throw new ServiceUnavailableException('Your saved position could not be checked.');
    }
    const saved = stored as SavedLearningPosition | undefined;
    const check = data.check;
    const imported = data.importedLesson ? this.importedSnapshot(data) : null;
    const attachment = data.attachedDeviceLesson ? this.attachedSnapshot(data) : null;
    const question = session.status === 'active' && session.phase === 'check' && referenceText(check?.checkId, 256) &&
      referenceText(check.prompt, 512) && Array.isArray(check.options) && check.options.length === check.optionCount &&
      check.options.length >= 2 && check.options.length <= 8 && check.options.every(option => referenceText(option, 256))
      ? { checkId: check.checkId as string, prompt: check.prompt as string, options: check.options as string[] }
      : imported?.unit.question ? { checkId: imported.unit.question.id, prompt: imported.unit.question.prompt, options: imported.unit.question.options } : null;
    const answerDraft = saved?.teachingRevision === session.revision && question &&
      saved?.answerDraft?.checkId === question.checkId && saved.answerDraft.selection < question.options.length
      ? saved.answerDraft : undefined;
    const resume = saved ? { version: 1, revision: saved.revision, teachingRevision: saved.teachingRevision, step: saved.step,
      position: { anchor: saved.position.anchor, offset: saved.position.offset,
        ...(saved.position.representationOpen === undefined ? {} : { representationOpen: saved.position.representationOpen }),
        ...(saved.position.readingAnchor && { readingAnchor: { target: saved.position.readingAnchor.target, progress: saved.position.readingAnchor.progress } }),
        ...(saved.position.disclosure === undefined ? {} : { disclosure: saved.position.disclosure }) },
      updatedAt: saved.updatedAt, ...(saved.representation ? { representation: saved.representation } : {}),
      ...(saved.practice ? { practice: saved.practice } : {}),
      ...(answerDraft ? { answerDraft } : {}) } : null;
    if (resume && resume.teachingRevision > session.revision) {
      throw new ServiceUnavailableException('Your saved position could not be checked.');
    }
    const effectiveStep = resume?.teachingRevision === session.revision ? resume.step : resumeStepFor(session.phase);
    const bank = practiceBank(session.authoredExample, session.phase, material?.study);
    const practice = session.status === 'active' && (!session.publishedTopic || material)
      ? practiceView(bank, saved?.practice) : undefined;
    const evidence = material?.study && bank && practice
      ? practiceEvidence(data.practiceResults, bank, saved?.practice) : undefined;
    const reviewDueAt = material?.study && practice?.question === null
      ? practiceReviewDueAt(data.practiceResults, practice.total) : undefined;
    return { version: 1, session, resume, effectiveStep, ...(question ? { question } : {}),
      ...(imported ? { imported: { fingerprint: imported.fingerprint, title: imported.unit.title, stage: imported.unit.stage,
        locale: imported.unit.locale, practiceRound: imported.unit.practiceRound, savedAt: imported.unit.updatedAt,
        ...(imported.unit.explanation ? { explanation: imported.unit.explanation } : {}),
        ...(imported.unit.source ? { source: imported.unit.source } : {}),
        ...(imported.unit.earlierAttempts ? { earlierAttempts: imported.unit.earlierAttempts } : {}),
        ...(imported.unit.connected ? { originalSessionId: imported.unit.connected.sessionId } : {}) } } : {}),
      ...(attachment ? { attachment: { fingerprint: attachment.fingerprint, title: attachment.unit.title,
        locale: attachment.unit.locale, savedAt: attachment.unit.updatedAt,
        ...(attachment.unit.explanation && { explanation: attachment.unit.explanation }),
        ...(attachment.unit.earlierAttempts && { earlierAttempts: attachment.unit.earlierAttempts }),
        ...(attachment.unit.stage === 'practice' && attachment.unit.question &&
          { practiceDraft: { question: attachment.unit.question, ...(attachment.unit.selection !== undefined &&
            { selection: attachment.unit.selection }) } }) } } : {}),
      ...(session.status === 'active' && practice ? { practice } : {}),
      ...(reviewDueAt && { practiceReview: { dueAt: reviewDueAt, due: Date.parse(reviewDueAt) <= Date.now() } }),
      ...(evidence && { practiceEvidence: evidence }) };
  }

  /** A single read snapshot of the owner's lessons. The controller's workspace
   * authority wraps this export as it wraps interactive resume. */
  async personalExport(uid: string, workspaceId: string, byteLimit: number) {
    const maximum = 500;
    const pageSize = 50;
    return this.stored(async () => {
      const db = this.accounts.getDatabase();
      return db.runTransaction(async tx => {
        const scope = this.sessions(db, uid).where('workspaceId', '==', workspaceId).orderBy(FieldPath.documentId()).limit(pageSize);
        const result = [];
        let after: string | undefined;
        let count = 0;
        let bytes = 2;
        do {
          const page = await tx.get(after ? scope.startAfter(after) : scope);
          count += page.size;
          if (count > maximum) return null;
          const batch = page.docs.filter(row => !this.archivedExample(row.data()));
          const published = batch.filter(item => item.data().publishedTopic);
          const [positions, tutors] = await Promise.all([
            batch.length ? tx.getAll(...batch.map(item => item.ref.collection('resume').doc('current'))) : [],
            published.length ? tx.getAll(...published.map(item => tutorReference(item.ref))) : [],
          ]);
          const savedTutors = new Map(published.map((item, index) => [item.id, tutors[index]?.data()]));
          for (const [index, row] of batch.entries()) {
            const data = row.data();
            const { session, resume, effectiveStep } = this.resumeView(data, uid, workspaceId, row.id, positions[index].data());
            const tutor = savedTutors.get(row.id);
            const reviews = data.latestPracticeReview
              ? await tx.get(row.ref.collection('practiceReviews').orderBy(FieldPath.documentId()).limit(maximum - count + 1)) : null;
            count += reviews?.size ?? 0;
            if (count > maximum) return null;
            const item = { session, resume, effectiveStep,
              ...(tutor && { tutor: readTutorState(tutor, session.concept.sourceVersion) }),
              ...(data.reviewedPractice && { practiceResults: data.practiceResults }),
              ...(reviews && { practiceReviews: reviews.docs.map(review => ({ id: review.id, ...review.data() })) }),
              ...(data.importedLesson && { importedLesson: this.importedSnapshot(data).unit }),
              ...(data.attachedDeviceLesson && { attachedLesson: this.attachedSnapshot(data).unit }),
            };
            bytes += Buffer.byteLength(JSON.stringify(item), 'utf8') + (result.length ? 1 : 0);
            if (bytes > byteLimit) return null;
            result.push(item);
          }
          after = page.size === pageSize ? page.docs.at(-1)?.id : undefined;
        } while (after);
        return result;
      }, { readOnly: true });
    });
  }

  async readResume(uid: string, workspaceId: string, sessionId: string,
    confirmClassroom?: (classroom: DeviceLessonClassroom, fingerprint: string) => Promise<{ id: string; name: string } | null>) {
    return this.stored(async () => {
      const db = this.accounts.getDatabase();
      const sessions = this.sessions(db, uid);
      const { response, classroomSource } = await db.runTransaction(async tx => {
        const ref = sessions.doc(sessionId);
        const [session, position] = await Promise.all([
          tx.get(ref),
          tx.get(ref.collection('resume').doc('current')),
        ]);
        const data = session.data();
        const pin = data?.uid === uid && data.workspaceId === workspaceId && data.sessionId === sessionId && this.publishedPin(data);
        const material = pin ? await this.sourceCatalogue().confirm(uid, workspaceId, pin) : undefined;
        const savedTutor = material && data.status === 'active' ? (await tx.get(tutorReference(ref))).data() : undefined;
        const view = { ...this.resumeView(data, uid, workspaceId, sessionId, position.data(), material),
          ...(material && savedTutor && { tutor: readTutorState(savedTutor, material.pin.digest) }),
          ...(material && { publishedLesson: displayPublishedLesson(material) }) };
        const classroomSource = confirmClassroom && (data.importedLesson?.unit?.classroom ? this.importedSnapshot(data)
          : data.attachedDeviceLesson?.unit?.classroom ? this.attachedSnapshot(data) : null);
        const id = data.loop.lastReceiptId;
        if (view.session.status !== 'active' || view.session.phase === 'check' || !id) return { response: view, classroomSource };
        if (!learningId.test(id)) throw new ServiceUnavailableException('The check result could not be confirmed.');
        const result = (await tx.get(ref.collection('assessments').doc(id))).data();
        if (result?.receiptId !== id || result.uid !== uid || result.sessionId !== sessionId ||
            !matchesGradingRevision(result.grading, data.loop, true) ||
            !referenceText(result.checkId, 256) || result.checkId !== data.loop.checkId || result.digest !== data.loop.lastReceiptDigest ||
            result.passed !== (view.session.phase === 'check_passed')) {
          throw new ServiceUnavailableException('The check result could not be confirmed.');
        }
        const feedback = material?.study?.checks.find(item => item.id === result.checkId)?.feedback;
        return { response: { ...view, lastAssessment: { id: id as string, checkId: result.checkId as string, passed: result.passed as boolean,
          ...(feedback && { feedback }) } }, classroomSource };
      }, { readOnly: true });
      const classroom = classroomSource?.unit.classroom && await confirmClassroom?.(classroomSource.unit.classroom, classroomSource.fingerprint);
      this.logger.log('continuity.resume.read');
      return { ...response, ...(classroom && { classroom }) };
    });
  }

  async latestResume(uid: string, workspaceId: string) {
    return this.stored(async () => {
      const db = this.accounts.getDatabase();
      const limit = this.fixtureMode ? 1 : 30;
      const scope = this.sessions(db, uid).where('workspaceId', '==', workspaceId).where('status', '==', 'active');
      return db.runTransaction(async tx => {
        let remainingSourceReads = 4;
        const candidate = async (filter: Query) => {
          const query = filter.orderBy('updatedAt', 'desc').orderBy(FieldPath.documentId(), 'desc').limit(limit);
          let page = query;
          for (let batch = 0; batch < 4; batch++) {
            const { docs } = await tx.get(page);
            for (const latest of docs) {
              const data = latest.data();
              if (this.archivedExample(data) || data.importedLesson?.unit?.stage === 'completed') continue;
              if (!learningId.test(latest.id) || typeof data.updatedAt !== 'string' || !Number.isFinite(Date.parse(data.updatedAt))) {
                throw new ServiceUnavailableException('Your recent lesson could not be confirmed.');
              }
              const position = await tx.get(latest.ref.collection('resume').doc('current'));
              const pin = this.publishedPin(data);
              if (pin && data.reviewedPractice && data.reviewedPractice.round === data.reviewedPractice.total &&
                  position.data()?.step === 'practice' &&
                  Date.parse(practiceReviewDueAt(data.practiceResults, data.reviewedPractice.total)) > Date.now()) continue;
              let material;
              if (pin) {
                // Bound catalogue reads even when the learner has many retired editions.
                if (!remainingSourceReads) return { view: null, due: false, incomplete: true };
                remainingSourceReads -= 1;
                try {
                  material = await this.sourceCatalogue().confirm(uid, workspaceId, pin);
                } catch (error) {
                  if (error instanceof PublishedSourceChanged) continue;
                  throw error;
                }
              }
              const view = this.resumeView(data, uid, workspaceId, latest.id, position.data(), material);
              const graded = ['check_passed', 'review_suggested'].includes(view.session.phase);
              if (material?.study && view.practice?.question === null) return { view, due: view.practiceReview?.due ?? false, incomplete: false };
              return { view, due: graded && !(data.practiceActive === true && view.practice?.question), incomplete: false };
            }
            const last = docs.at(-1);
            if (!last || docs.length < limit) return { view: null, due: false, incomplete: false };
            page = query.startAfter(last);
          }
          return { view: null, due: false, incomplete: true };
        };
        const latest = await candidate(scope);
        if (!latest.due) return { active: latest.view, due: null, incomplete: latest.incomplete };
        // A recent assessment can be newer than unfinished work. Query both
        // indexed kinds in the same snapshot before recommending a review.
        const [teaching, practice] = await Promise.all([
          candidate(scope.where('loop.phase', 'in', ['explain', 'check'])),
          candidate(scope.where('practiceActive', '==', true)),
        ]);
        const active = [teaching, practice].filter(item => item.view && !item.due).map(item => item.view)
          .sort((a, b) => b.session.updatedAt.localeCompare(a.session.updatedAt) || b.session.sessionId.localeCompare(a.session.sessionId))[0] ?? null;
        return { active, due: latest.view, incomplete: teaching.incomplete || practice.incomplete };
      }, { readOnly: true });
    });
  }

  private async latestPractice(uid: string, workspaceId: string) {
    const db = this.accounts.getDatabase();
    const query = this.sessions(db, uid).where('workspaceId', '==', workspaceId)
      .where('status', '==', 'active').where('practiceActive', '==', true)
      .orderBy('updatedAt', 'desc').orderBy(FieldPath.documentId(), 'desc').limit(1);
    return db.runTransaction(async tx => {
      const latest = (await tx.get(query)).docs[0];
      if (!latest) return null;
      const data = latest.data();
      const invalid = () => new ServiceUnavailableException('Your practice position could not be checked.');
      if (!learningId.test(latest.id) || data.uid !== uid || data.workspaceId !== workspaceId || data.sessionId !== latest.id) {
        throw invalid();
      }
      const pin = this.publishedPin(data);
      const material = pin ? await this.sourceCatalogue().confirm(uid, workspaceId, pin) : undefined;
      const position = await tx.get(latest.ref.collection('resume').doc('current'));
      const { session, resume, practice } = this.resumeView(data, uid, workspaceId, latest.id, position.data(), material);
      if (!practice?.question) throw invalid();
      // Published questions share the active index but already have their own
      // queue row. Only the emulator's authored examples use currentPractice.
      if (pin) {
        const progress = data.reviewedPractice;
        if (data.authoredExample !== undefined || !resume || progress?.round !== practice.round ||
            progress.total !== practice.total || progress.subject !== material?.trail[0]) throw invalid();
        return null;
      }
      if (!session.authoredExample) throw invalid();
      return { sessionId: latest.id, example: session.authoredExample, round: practice.round, total: practice.total };
    }, { readOnly: true });
  }

  // The consent writer receives aggregate counts only. Guardian reads use the fixed SQL snapshot.
  async captureGuardianCounts(uid: string, workspaceId: string, period: { from: string; to: string }, captureTime: Date) {
    return this.stored(async () => {
      const end = Math.min(+captureTime, Date.parse(period.to + 'T00:00:00.000Z') + 86400_000);
      const db = this.accounts.getDatabase();
      const [sessions, page] = guardianLearningQueries(this.sessions(db, uid), workspaceId,
        period.from + 'T00:00:00.000Z', new Date(end).toISOString());
      return db.runTransaction(async tx => {
        const total = (await tx.get(sessions)).data().count;
        const invalid = () => new ServiceUnavailableException('Report counts could not be confirmed.');
        if (!Number.isSafeInteger(total) || total < 0 || total > 2147483647) throw invalid();
        // The aggregate bounds this snapshot. Read only the fields needed
        // to validate provenance, never questions, answers or private drafts.
        let query = page, scanned = 0, lessons = 0, passed = 0;
        while (scanned < total) {
          const { docs } = await tx.get(query.select('createdAt', 'uid', 'workspaceId', 'sessionId', 'publishedTopic', 'concept', 'loop'));
          scanned += docs.length;
          if (!docs.length || scanned > total) throw invalid();
          for (const doc of docs) {
            const row = doc.data();
            if (!isReviewedStudySession(row, uid, workspaceId, doc.id)) continue;
            lessons++;
            if (row.loop.phase === 'check_passed') passed++;
          }
          query = page.startAfter(docs[docs.length - 1]);
        }
        return { lessons, passed };
      }, { readOnly: true });
    });
  }

  async recentHistory(uid: string, workspaceId: string, after?: { updatedAt: string; id: string }) {
    return this.stored(async () => {
      let query = this.sessions(this.accounts.getDatabase(), uid)
        .where('workspaceId', '==', workspaceId).where('status', 'in', learningHistoryStatuses)
        .orderBy('updatedAt', 'desc').orderBy(FieldPath.documentId(), 'desc');
      if (after) query = query.startAfter(after.updatedAt, after.id);
      const pageSize = 20;
      const { docs } = await query.limit(pageSize + 1).get();
      const items = docs.slice(0, pageSize).map(doc => {
        const data = doc.data();
        const row = this.read(data, uid);
        const timestamp = Date.parse(row.updatedAt);
        if (!learningId.test(doc.id) || row.sessionId !== doc.id || row.workspaceId !== workspaceId ||
            typeof row.concept.conceptId !== 'string' || !row.concept.conceptId.trim() || row.concept.conceptId.length > 256 ||
            !learningHistoryStatuses.includes(row.status) || !['explain', 'check', 'check_passed', 'review_suggested'].includes(row.phase) ||
            !Number.isFinite(timestamp) || new Date(timestamp).toISOString() !== row.updatedAt) {
          throw new ServiceUnavailableException('Your recent learning could not be confirmed.');
        }
        return { sessionId: doc.id, concept: row.concept.conceptId, updatedAt: row.updatedAt, phase: row.phase,
          ...(row.title ? { title: row.title } : {}),
          status: row.status, ...(row.archivedExample ? { archivedExample: true } : {}) };
      });
      const last = items.at(-1);
      return { version: 1, uid, workspaceId, items, nextCursor: docs.length > pageSize ? last.updatedAt + '~' + last.sessionId : null };
    });
  }

  async practice(uid: string, workspaceId: string, after?: { updatedAt: string; id: string }) {
    return this.stored(async () => {
      const due = ['check_passed', 'review_suggested'];
      let query = this.sessions(this.accounts.getDatabase(), uid)
        .where('workspaceId', '==', workspaceId).where('status', '==', 'active')
        .where('loop.phase', 'in', due)
        .orderBy('updatedAt', 'desc').orderBy(FieldPath.documentId(), 'desc');
      if (after) query = query.startAfter(after.updatedAt, after.id);
      const pageSize = 20;
      const continuation = after || !this.fixtureMode ? [] : [this.latestPractice(uid, workspaceId)];
      const [{ docs }, [recent]] = await Promise.all([query.limit(pageSize + 1).get(), Promise.allSettled(continuation)]);
      if (recent?.status === 'rejected') this.logger.warn('continuity.practice.resume.read_failure');
      const items = docs.slice(0, pageSize).map(doc => {
        const data = doc.data();
        const row = this.read(data, uid);
        const timestamp = Date.parse(row.updatedAt);
        if (row.workspaceId !== workspaceId || row.sessionId !== doc.id || !learningId.test(doc.id) ||
            row.status !== 'active' || !due.includes(row.phase) ||
            !Number.isFinite(timestamp) || new Date(timestamp).toISOString() !== row.updatedAt ||
            typeof row.concept.conceptId !== 'string' || !row.concept.conceptId) {
          throw new ServiceUnavailableException('The practice queue could not be confirmed.');
        }
        const practice = row.publishedTopic && data.reviewedPractice;
        if (practice && (!referenceText(practice.subject, 240) || !Number.isInteger(practice.total) ||
            practice.total < 1 || practice.total > studyPracticeLimit || !Number.isInteger(practice.round) ||
            practice.round < 0 || practice.round > practice.total)) {
          throw new ServiceUnavailableException('Your practice queue could not be confirmed.');
        }
        const complete = practice && practice.round === practice.total;
        const reviewDueAt = complete ? practiceReviewDueAt(data.practiceResults, practice.total) : undefined;
        const reviewDue = reviewDueAt !== undefined && Date.parse(reviewDueAt) <= Date.now();
        return { sessionId: doc.id, concept: row.concept.conceptId as string, updatedAt: row.updatedAt as string, phase: row.phase,
          ...(row.title && { title: row.title }),
          ...(practice && { practice: { subject: practice.subject as string, round: practice.round as number, total: practice.total as number,
            ...(reviewDue && { reviewDueAt }) } }),
          pin: row.publishedTopic, archived: this.archivedExample(data), completed: Boolean(complete && !reviewDue) };
      });
      // The cursor belongs to the scanned records, including retired editions.
      const last = items.at(-1);
      const nextCursor = last && docs.length > pageSize ? last.updatedAt + '~' + last.sessionId : null;
      const candidates = items.filter(item => !item.archived && !item.completed);
      const completedScanned = items.filter(item => !item.archived && item.completed).length;
      // Confirm each distinct topic and edition once per request. Keep catalogue concurrency bounded.
      const confirmations = new Map<string, Promise<{ title: string; subject: string; practiceTotal: number | undefined } | null>>();
      const confirm = (pin: NonNullable<typeof items[number]['pin']>) => {
        const key = pin.topicId + '~' + pin.digest;
        let result = confirmations.get(key);
        if (!result) {
          result = this.sourceCatalogue().confirm(uid, workspaceId, pin)
            .then(material => ({ title: material.pin.title, subject: material.trail[0], practiceTotal: material.study?.practice.length }))
            .catch(error => {
              if (error instanceof PublishedSourceChanged) return null;
              throw error;
            });
          confirmations.set(key, result);
        }
        return result;
      };
      const liveItems = [];
      for (let i = 0; i < candidates.length; i += 4) {
        const batch = await Promise.all(candidates.slice(i, i + 4).map(async ({ pin, archived, completed, ...item }) => {
          if (!pin) return item;
          const current = await confirm(pin);
          // A session can have a stale count even when another session on this edition is valid.
          if (!current || (item.practice && item.practice.total !== current.practiceTotal)) return null;
          return { ...item, title: current.title, ...(item.practice && { practice: { ...item.practice, subject: current.subject } }) };
        }));
        for (const item of batch) if (item) liveItems.push(item);
      }
      const archivedScanned = items.length - liveItems.length - completedScanned;
      return { version: 1, uid, workspaceId, items: liveItems, nextCursor,
        ...(archivedScanned ? { archivedScanned } : {}),
        ...(completedScanned ? { completedScanned } : {}),
        ...(recent?.status === 'fulfilled' && recent.value ? { currentPractice: recent.value } : {}),
        ...(recent?.status === 'rejected' ? { currentPracticeUnavailable: true } : {}) };
    });
  }

  async practiceTracks(uid: string, workspaceId: string, cursor?: { edition: string; topicId: string }) {
    return this.stored(async () => {
      const { edition, lessons, nextCursor } = await this.sourceCatalogue().practiceCatalogue(uid, workspaceId, cursor);
      const db = this.accounts.getDatabase();
      const tracks = lessons.length ? await db.runTransaction(async tx => {
        const pointers = await tx.getAll(...lessons.map(lesson => this.topicSession(db, uid, workspaceId, lesson.pin.digest)));
        return Promise.all(lessons.map(async (lesson, index) => {
          const { topicId, title } = lesson.pin;
          const subject = lesson.trail[0], subjectId = lesson.subjectId;
          const bank = practiceBank(undefined, 'check_passed', lesson.study);
          if (!bank) throw new ServiceUnavailableException('Your practice track could not be checked.');
          const entry = { topicId, title, subject, subjectId, total: bank.length };
          const pointer = pointers[index].data();
          if (!pointer) return { ...entry, state: 'not_started', evidence: [] };
          if (!learningId.test(pointer.sessionId)) throw new ServiceUnavailableException('Your saved practice could not be checked.');
          const ref = this.sessions(db, uid).doc(pointer.sessionId);
          const [session, position] = await tx.getAll(ref, ref.collection('resume').doc('current'));
          const data = session.data();
          const view = this.resumeView(data, uid, workspaceId, ref.id, position.data(), lesson);
          if (view.session.publishedTopic?.digest !== lesson.pin.digest) {
            throw new ServiceUnavailableException('Your saved practice source could not be checked.');
          }
          if (view.session.status === 'cancelled') return { ...entry, state: 'not_started', evidence: [] };
          const evidence = view.practiceEvidence ?? [];
          const older = data.latestPracticeReview ? await this.previousPracticeReview(tx, ref, data, bank) : [];
          const state = view.practiceReview?.due ? 'needs_review' : view.practiceReview ? 'completed'
            : view.practice ? 'in_progress' : 'not_started';
          return { ...entry, state, sessionId: ref.id, round: view.practice?.round ?? 0,
            evidence: [...older, ...evidence], ...(view.practiceReview && { dueAt: view.practiceReview.dueAt }) };
        }));
      }, { readOnly: true }) : [];
      return { version: 1, uid, workspaceId, edition, tracks, nextCursor };
    });
  }

  private async previousPracticeReview(tx: Transaction, ref: DocumentReference, data: any, bank: PracticeBank) {
    const invalid = () => new ServiceUnavailableException('Your previous practice review could not be checked.');
    if (typeof data.latestPracticeReview !== 'string' || !learningId.test(data.latestPracticeReview)) throw invalid();
    const review = (await tx.get(ref.collection('practiceReviews').doc(data.latestPracticeReview))).data();
    const saved = review && { round: bank.length, order: review.order };
    if (!review || review.version !== 1 || review.sessionId !== ref.id || review.uid !== data.uid ||
        review.workspaceId !== data.workspaceId || review.sourceVersion !== data.concept.sourceVersion ||
        !Array.isArray(review.order) || review.order.length !== bank.length || new Set(review.order).size !== bank.length) throw invalid();
    return practiceEvidence(review.results, bank, saved);
  }

  private assertResumeRevision(current: ReturnType<LearningService['resumeView']>, command: Checkpoint) {
    if (current.session.status !== 'active' || current.session.revision !== command.expectedTeachingRevision ||
        (current.resume?.revision ?? 0) !== command.expectedRevision) {
      throw new ConflictException({ code: 'revision_conflict', message: 'This lesson changed on another device.',
        currentRevision: current.resume?.revision ?? 0, resolution: ['reload_latest', 'keep_my_draft'] });
    }
  }

  private async practiceCandidate(uid: string, command: Checkpoint, operation: PracticeOperation, material: PublishedLesson,
    sessionRef: DocumentReference, resumeRef: DocumentReference, commandRef: DocumentReference) {
    const plan = await sessionRef.firestore.runTransaction(async tx => {
      const [session, position, reservation] = await tx.getAll(sessionRef, resumeRef, commandRef);
      if (reservation.exists) return undefined;
      const current = this.resumeView(session.data(), uid, command.workspaceId, sessionRef.id, position.data(), material);
      this.assertResumeRevision(current, command);
      await assertTutorUnpaused(tx, sessionRef, material.pin.digest);
      const bank = practiceBank(undefined, current.session.phase, material.study);
      if (!bank || !material.study || !command.practice) throw new BadRequestException('Finish the lesson check before beginning practice.');
      const progress = command.practice.kind === 'review'
        ? beginPracticeReview(bank, current.resume?.practice, command.practice.round, session.data()?.practiceResults)
        : changePractice(bank, current.resume?.practice, command.practice);
      if (!progress) throw new BadRequestException('This practice action is unavailable.');
      const question = material.study.practice[practiceOrder(bank, progress)[progress.round]];
      if (operation === 'next') {
        const candidates = practiceOrder(bank, progress).slice(progress.round)
          .map(index => ({ index, text: material.study!.practice[index].prompt }));
        return candidates.length > 1 ? { candidates, evidence: current.practiceEvidence ?? [] } : undefined;
      }
      const retained = progress.hint?.ladder;
      if (retained !== undefined) {
        revealPracticeHint(bank, progress, retained);
        return { retained };
      }
      if (!question?.hintLadders) throw new BadRequestException('This question has no reviewed hints.');
      return { candidates: question.hintLadders.map((ladder, index) => ({ index, text: ladder.approach })),
        question: { id: question.id, prompt: question.prompt }, evidence: current.practiceEvidence ?? [] };
    }, { readOnly: true });
    if (!plan) return undefined;
    if (plan.retained !== undefined) return plan.retained;
    const readiness = await this.practiceModel?.status();
    if (readiness?.state === 'ready') {
      const { category, subcategory, locale } = modelProfile(await this.accounts.me(uid));
      const selected = await this.practiceModel?.choose({
        version: 1, requestId: command.commandId, uid, workspaceId: command.workspaceId, category, subcategory, locale,
        sourceRevision: material.pin.digest, topic: { id: material.pin.topicId, title: material.pin.title, section: material.study!.sourceSection },
        operation, candidates: plan.candidates,
        evidence: plan.evidence.map(({ questionId, passed }) => ({ questionId, passed })),
        ...(plan.question && { question: plan.question }),
      } satisfies PracticeModelInput);
      if (selected !== undefined) return selected;
    }
    if (operation === 'hint') throw new ServiceUnavailableException({ code: 'practice_runtime_unavailable',
      message: 'Guided hints are unavailable while the practice runtime is disconnected. You can still answer this question.' });
    return undefined;
  }

  async checkpointResume(uid: string, sessionId: string, command: Checkpoint, guidance?: PracticeGuidance) {
    return this.stored(async () => {
      const db = this.accounts.getDatabase();
      const sessions = this.sessions(db, uid);
      const sessionRef = sessions.doc(sessionId);
      const material = await this.currentPublishedCommand(sessionRef, uid, command);
      if (guidance && material?.pin.topicId !== guidance.topicId) throw new NotFoundException('This practice topic is unavailable.');
      const resumeRef = sessionRef.collection('resume').doc('current');
      const receiptRef = sessionRef.collection('resumeCommands').doc(command.commandId);
      const commandRef = this.commands(db, uid).doc(command.commandId);
      const fingerprint = digest(JSON.stringify(['resume-checkpoint', sessionId, command, ...(guidance ? [guidance] : [])]));
      const candidate = guidance && material
        ? await this.practiceCandidate(uid, command, guidance.operation, material, sessionRef, resumeRef, commandRef) : undefined;
      const result = await db.runTransaction(async tx => {
        const [session, position, reservation, receipt] = await Promise.all([
          tx.get(sessionRef), tx.get(resumeRef), tx.get(commandRef), tx.get(receiptRef),
        ]);
        const data = session.data();
        const current = this.resumeView(data, uid, command.workspaceId, sessionId, position.data(), material);
        this.scope(data, command);
        const { authoredExample } = current.session;
        const view = command.representation;
        if ((!authoredExample && !current.imported && !current.attachment && (view || command.position.representationOpen !== undefined)) ||
            (current.imported && command.practice) ||
            (authoredExample === 'cube' && view?.point !== undefined) ||
            (authoredExample === 'fractions' && view &&
              ((view.point ?? 0) > 8 || view.size !== 3 || view.rotation !== 25))) {
          throw new BadRequestException('This model view is unavailable for this lesson.');
        }

        if (reservation.exists || receipt.exists) {
          const prior = reservation.data();
          const saved = receipt.data();
          if (prior?.uid !== uid || prior.kind !== 'resume-checkpoint' || prior.sessionId !== sessionId ||
              prior.fingerprint !== fingerprint || saved?.fingerprint !== fingerprint ||
              saved.result?.session?.uid !== uid || saved.result?.session?.workspaceId !== command.workspaceId ||
              saved.result?.session?.sessionId !== sessionId || !isSavedLearningPosition(saved.result?.resume)) {
            throw new ConflictException('This learning command already has different content. Load your saved place and retry.');
          }
          return { ...saved.result, replayed: true };
        }

        this.assertResumeRevision(current, command);
        if (material) await assertTutorUnpaused(tx, sessionRef, material.pin.digest);
        const at = now();
        const answerDraft = command.answerDraft === undefined ? current.resume?.answerDraft : command.answerDraft;
        if (answerDraft && (!current.question || answerDraft.checkId !== current.question.checkId ||
            answerDraft.selection >= current.question.options.length)) throw changed();
        const representation = command.representation ?? current.resume?.representation;
        const representationOpen = command.position.representationOpen ?? current.resume?.position.representationOpen;
        const disclosure = command.position.disclosure === undefined ? current.resume?.position.disclosure : command.position.disclosure;
        if (disclosure === 'source-reading' && !material ||
            disclosure === 'saved-model' && (!(current.imported || current.attachment) || !representation)) {
          throw new BadRequestException('That reading panel is unavailable in this lesson.');
        }
        const bank = practiceBank(authoredExample, current.session.phase, material?.study);
        const startingReview = guidance?.operation === 'next' && command.practice?.kind === 'review' && bank && material?.study;
        let practice = startingReview
          ? beginPracticeReview(bank!, current.resume?.practice, command.practice!.round, data.practiceResults)
          : changePractice(bank, current.resume?.practice, command.practice);
        if (guidance?.operation === 'hint' && candidate === undefined) {
          throw new ServiceUnavailableException('The saved hint could not be confirmed. Retry the same action.');
        }
        if (guidance && bank && practice && candidate !== undefined) {
          practice = guidance.operation === 'next' ? selectPracticeQuestion(bank, practice, candidate)
            : revealPracticeHint(bank, practice, candidate);
        }
        const update: Record<string, unknown> = { updatedAt: at };
        let teachingRevision = current.session.revision;
        if (material?.study && current.session.phase === 'explain' && command.step === 'check') {
          const loop = teachingLoopState(data.loop);
          const { check } = reviewedCheck(material.study, loop.failedChecks);
          const next = presentTeachingCheck(loop, { ...loop, checkId: check.checkId, strategy: check.strategy, validation: 'passed' });
          update.check = check;
          update.loop = next;
          teachingRevision = next.revision;
        }
        if (bank && material?.study && practice) {
          update.reviewedPractice = { subject: material.trail[0], total: bank.length, round: practice.round };
          if (startingReview) {
            const preceding = current.resume!.practice!;
            tx.create(sessionRef.collection('practiceReviews').doc(command.commandId), { version: 1, uid, sessionId,
              workspaceId: command.workspaceId, sourceVersion: material.pin.digest, reviewedAt: at,
              order: practiceOrder(bank, preceding), results: data.practiceResults });
            update.latestPracticeReview = command.commandId;
            update.practiceResults = [];
          }
          if (command.practice?.kind === 'submit') {
            if (!Array.isArray(data.practiceResults) || data.practiceResults.length !== practice.round) {
              throw new ServiceUnavailableException('Your earlier practice answers could not be confirmed.');
            }
            update.practiceResults = [...data.practiceResults, { round: practice.round,
              questionId: practiceQuestion(bank, practice)!.id, selection: practice.selection, passed: practice.passed, assessedAt: at }];
          }
        }
        const saved: SavedLearningPosition = { version: 1, revision: command.expectedRevision + 1,
          teachingRevision, step: command.step, updatedAt: at,
          position: { ...command.position, ...(representationOpen === undefined ? {} : { representationOpen }),
            ...(disclosure === undefined ? {} : { disclosure }) },
          ...(representation ? { representation } : {}),
          ...(practice ? { practice } : {}),
          ...(answerDraft ? { answerDraft } : {}) };
        const reply = { ...this.resumeView({ ...data, ...update }, uid, command.workspaceId, sessionId, saved, material),
          committedAt: at, replayed: false };
        const practiceActive = Boolean(reply.practice?.question && (data.practiceActive === true || command.step === 'practice' || command.practice));
        tx.update(sessionRef, { ...update, ...(bank ? { practiceActive } : {}) });
        tx.set(resumeRef, saved);
        tx.create(receiptRef, { fingerprint, result: reply });
        tx.create(commandRef, { uid, commandId: command.commandId, kind: 'resume-checkpoint', fingerprint, sessionId, createdAt: at });
        return reply;
      });
      this.logger.log(result.replayed ? 'continuity.resume.replay' : 'continuity.resume.commit');
      if (material) {
        const confirmed = await this.sourceCatalogue().confirm(uid, command.workspaceId, material.pin);
        return { ...result, publishedLesson: displayPublishedLesson(confirmed) };
      }
      return result;
    });
  }

  async present(uid: string, sessionId: string, input: unknown) {
    const command = presentTeachingCheckCommand(input);
    return this.stored(async () => {
      const db = this.accounts.getDatabase(), fingerprint = digest(JSON.stringify(['present', sessionId, command]));
      const receiptRef = this.commands(db, uid).doc(command.commandId);
      const sessionRef = this.sessions(db, uid).doc(sessionId);
      return db.runTransaction(async tx => {
        const previous = await tx.get(receiptRef);
        if (previous.exists) return this.replay(previous.data(), uid, 'present', fingerprint, sessionId);
        const stored = await tx.get(sessionRef);
        if (!stored.exists) throw new NotFoundException('This learning session is unavailable.');
        const data = stored.data(), loop = this.active(data, uid);
        this.scope(data, command);
        if (authoredExampleOf(data.authoredExample) || data.publishedTopic) {
          throw new BadRequestException('A reviewed check has not been released for this lesson.');
        }
        if (command.expectedRevision !== loop.revision) throw changed();
        const next = presentTeachingCheck(loop, { uid, workspaceId: data.workspaceId, conceptId: data.concept.conceptId,
          sourceVersion: data.concept.sourceVersion, criteriaVersion: data.concept.criteriaVersion,
          sessionId, strategy: command.strategy, checkId: command.checkId, validation: 'passed' });
        const at = now();
        const updated = { ...data, loop: next, updatedAt: at,
          check: { checkId: command.checkId, prompt: command.prompt, options: command.options,
            optionCount: command.options.length, answerIndex: command.answerIndex, strategy: command.strategy } };
        const receipt = this.projection(updated);
        tx.set(sessionRef, updated);
        tx.set(receiptRef, { uid, commandId: command.commandId, kind: 'present', fingerprint, sessionId, receipt, createdAt: at });
        return receipt;
      });
    });
  }

  async assess(uid: string, sessionId: string, input: unknown) {
    const command = assessTeachingCheckCommand(input);
    return this.stored(async () => {
      const db = this.accounts.getDatabase(), fingerprint = digest(JSON.stringify(['assess', sessionId, command]));
      const receiptRef = this.commands(db, uid).doc(command.commandId);
      const sessionRef = this.sessions(db, uid).doc(sessionId);
      const material = await this.currentPublishedCommand(sessionRef, uid, command);
      const resumeRef = sessionRef.collection('resume').doc('current');
      return db.runTransaction(async tx => {
        const previous = await tx.get(receiptRef);
        if (previous.exists) {
          const saved = previous.data();
          const result = this.replay(saved, uid, 'assess', fingerprint, sessionId);
          if (saved?.commandId !== command.commandId || !validAssessmentReplay(result, command))
            throw new ServiceUnavailableException('The check result could not be confirmed.');
          return result;
        }
        const stored = await tx.get(sessionRef);
        if (!stored.exists) throw new NotFoundException('This learning session is unavailable.');
        const data = stored.data(), loop = this.active(data, uid);
        this.scope(data, command);
        if (command.expectedRevision !== loop.revision) throw changed();
        const check = data.check;
        if (loop.phase !== 'check' || !check || check.checkId !== command.checkId)
          throw new ConflictException('This check is no longer awaiting an assessment. Load the saved activity before answering.');
        let answerIndex = check.answerIndex;
        let savedPosition: SavedLearningPosition | undefined;
        if (material) {
          await assertTutorUnpaused(tx, sessionRef, material.pin.digest);
          const position = (await tx.get(resumeRef)).data();
          if (!isSavedLearningPosition(position)) throw new ServiceUnavailableException('Your saved position could not be checked.');
          if (command.expectedResumeRevision !== position.revision) throw changed();
          savedPosition = position;
          const published = reviewedCheck(material.study, loop.failedChecks);
          if (published.check.checkId !== check.checkId || published.check.strategy !== check.strategy ||
              published.check.prompt !== check.prompt || published.check.optionCount !== check.optionCount ||
              !Array.isArray(check.options) || check.options.length !== check.optionCount ||
              !published.check.options.every((choice, index) => choice === check.options[index])) {
            throw new ServiceUnavailableException('The reviewed check could not be confirmed.');
          }
          answerIndex = published.answerIndex;
        }
        if (!Number.isSafeInteger(check.optionCount) || check.optionCount < 2 || check.optionCount > 8 ||
          !Number.isSafeInteger(answerIndex) || answerIndex < 0 || answerIndex >= check.optionCount)
          throw new ServiceUnavailableException('The authored check could not be verified. Load the saved activity and retry.');
        if (command.selection >= check.optionCount) throw new BadRequestException('Choose one of the available answers.');
        const passed = command.selection === answerIndex;
        const receiptDigest = digest([uid, sessionId, command.checkId, command.selection, passed, loop.revision].join('|'));
        const recorded = recordTeachingCheck(loop, { uid, workspaceId: data.workspaceId, conceptId: data.concept.conceptId,
          sourceVersion: data.concept.sourceVersion, criteriaVersion: data.concept.criteriaVersion,
          sessionId, checkId: command.checkId, id: command.commandId, digest: receiptDigest, origin: 'server_assessment', passed });
        const at = now();
        const updated = { ...data, loop: recorded.loop, updatedAt: at };
        const receipt = this.projection(updated, { receipt: { id: command.commandId, checkId: command.checkId, passed } });
        tx.set(sessionRef, updated);
        if (savedPosition) {
          const { answerDraft, ...position } = savedPosition;
          const { disclosure, representationOpen } = position.position;
          tx.set(resumeRef, { ...position, revision: position.revision + 1, teachingRevision: recorded.loop.revision,
            step: resumeStepFor(recorded.loop.phase), position: { anchor: 'lesson-view', offset: 0,
              ...(disclosure === undefined ? {} : { disclosure }), ...(representationOpen === undefined ? {} : { representationOpen }) }, updatedAt: at });
        }
        tx.create(sessionRef.collection('assessments').doc(command.commandId), { uid, sessionId, checkId: command.checkId,
          grading: { sourceVersion: loop.sourceVersion, criteriaVersion: loop.criteriaVersion, teachingRevision: loop.revision },
          strategy: check.strategy, selection: command.selection, receiptId: command.commandId, digest: receiptDigest, passed, at });
        tx.set(receiptRef, { uid, commandId: command.commandId, kind: 'assess', fingerprint, sessionId, receipt, createdAt: at });
        return receipt;
      });
    });
  }

  async cancel(uid: string, sessionId: string, input: unknown) {
    const command = cancelLearningSessionCommand(input);
    return this.stored(async () => {
      const db = this.accounts.getDatabase(), fingerprint = digest(JSON.stringify(['cancel', sessionId, command]));
      const receiptRef = this.commands(db, uid).doc(command.commandId);
      const sessionRef = this.sessions(db, uid).doc(sessionId);
      return db.runTransaction(async tx => {
        const previous = await tx.get(receiptRef);
        if (previous.exists) return this.replay(previous.data(), uid, 'cancel', fingerprint, sessionId);
        const stored = await tx.get(sessionRef);
        if (!stored.exists) throw new NotFoundException('This learning session is unavailable.');
        const data = stored.data();
        if (data.uid !== uid) throw new ServiceUnavailableException('Learning progress is unavailable.');
        let loop: TeachingLoop;
        try { loop = teachingLoopState(data.loop); }
        catch { throw new ServiceUnavailableException('Learning progress could not be confirmed. Load your saved activity.'); }
        this.scope(data, command);
        if (command.expectedRevision !== loop.revision) throw changed();
        if (data.importedLesson && this.importedSnapshot(data).unit.stage === 'completed') {
          throw new ConflictException('This earlier completed lesson is read-only.');
        }
        const at = now();
        const updated = data.status === 'active' ? { ...data, status: 'cancelled', cancelledAt: at, updatedAt: at } : data;
        const receipt = this.projection(updated);
        if (updated !== data) tx.set(sessionRef, updated);
        tx.set(receiptRef, { uid, commandId: command.commandId, kind: 'cancel', fingerprint, sessionId, receipt, createdAt: at });
        return receipt;
      });
    });
  }
}
