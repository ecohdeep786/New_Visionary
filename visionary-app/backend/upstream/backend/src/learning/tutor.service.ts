import { BadRequestException, ConflictException, HttpException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import { accountPath } from '../auth/firebase-product/account-storage';
import { IntelligenceGateway } from '../guide/intelligence-gateway';
import { modelProfile } from '../guide/model-profile';
import { LearningService } from './learning.service';
import { PublishedSourceChanged } from './published-lesson.source';
import { isSavedLearningPosition } from './learning-resume.contract';
import { tutorInput, type tutorCommand, type TutorInput } from './tutor.contract';
import { learningSessionReference, tutorReference, tutorJobReference, readTutorState, newTutorRun, tutorRunning,
  tutorCursorMatches, type TutorState } from './tutor-state';

type Command = ReturnType<typeof tutorCommand>;
type Lesson = Awaited<ReturnType<LearningService['readResume']>>;
type SpokenDoubt = { runId: string; question: string };
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const changed = () => new ConflictException({ code: 'tutor_revision_conflict', message: 'This lesson or tutor view changed. Load the saved view to continue.' });
const unavailable = () => new NotFoundException('This published lesson is unavailable.');

@Injectable()
export class TutorService {
  constructor(private readonly accounts: FirebaseProductService, private readonly lessons: LearningService,
    private readonly gateway: IntelligenceGateway) {}

  async command(uid: string, sessionId: string, command: Command) {
    try { return await this.save(uid, sessionId, command); }
    catch (error) {
      if (error instanceof HttpException) throw error;
      throw new ServiceUnavailableException('The tutor action could not be confirmed. Retry to check your saved view.');
    }
  }

  async speakDoubt(uid: string, workspaceId: string, sessionId: string, sourceVersion: string, runId: string,
    question: string, retryCommandId?: string) {
    const lesson = await this.lessons.readResume(uid, workspaceId, sessionId);
    if (!lesson.resume) throw unavailable();
    return this.save(uid, sessionId, { workspaceId, commandId: retryCommandId ?? runId, sourceVersion, expectedRevision: lesson.tutor?.revision ?? 0,
      expectedPositionRevision: lesson.resume.revision, expectedTeachingRevision: lesson.session.revision,
      action: { kind: 'ask' } }, lesson, { runId, question });
  }

  private async save(uid: string, sessionId: string, command: Command, prepared?: Lesson, spoken?: SpokenDoubt) {
    const lesson = prepared ?? await this.lessons.readResume(uid, command.workspaceId, sessionId);
    const material = lesson.publishedLesson;
    if (!material || lesson.session.status !== 'active') throw unavailable();
    if (command.sourceVersion !== material.pin.digest) throw new PublishedSourceChanged();
    const db = this.accounts.getDatabase();
    const session = learningSessionReference(db, uid, sessionId);
    const positionRef = session.collection('resume').doc('current');
    const stateRef = tutorReference(session);
    const receiptRef = db.collection(`${accountPath(uid)}/learningCommands`).doc(command.commandId);
    const runId = spoken?.runId ?? command.commandId;
    const originalRef = runId === command.commandId ? null : receiptRef.parent.doc(runId);
    const spokenFingerprint = spoken && digest(['spoken-doubt', sessionId, command.workspaceId, command.sourceVersion, runId, spoken.question]);
    const fingerprint = originalRef ? digest(['spoken-doubt-retry', spokenFingerprint])
      : spokenFingerprint ?? digest(['tutor', sessionId, command]);
    const action = command.action;
    const startsRun = action.kind === 'start' || action.kind === 'ask';
    const capability = startsRun ? await this.gateway.tutorStatus() : null;
    const profile = capability?.state === 'ready' ? modelProfile(await this.accounts.me(uid)) : null;
    return db.runTransaction(async tx => {
      const [storedSession, storedPosition, storedState, receipt, original] = await tx.getAll(
        session, positionRef, stateRef, receiptRef, ...(originalRef ? [originalRef] : []));
      const data = storedSession.data();
      if (data?.uid !== uid || data.sessionId !== sessionId || data.workspaceId !== command.workspaceId || data.status !== 'active') throw unavailable();
      if (data.publishedTopic?.digest !== command.sourceVersion || data.concept?.sourceVersion !== command.sourceVersion) {
        throw new PublishedSourceChanged();
      }
      if (receipt.exists) {
        const saved = receipt.data();
        if (saved?.kind !== 'tutor' || saved.uid !== uid || saved.sessionId !== sessionId || saved.fingerprint !== fingerprint ||
            (spoken ? !Number.isSafeInteger(saved.revision) : saved.revision !== command.expectedRevision + 1)) throw changed();
        return { version: 1, uid, workspaceId: command.workspaceId, sessionId, revision: saved.revision, commandId: command.commandId };
      }
      const state = readTutorState(storedState.data(), command.sourceVersion);
      const position = storedPosition.data();
      if (!isSavedLearningPosition(position) || state.revision !== command.expectedRevision ||
          data.loop?.revision !== command.expectedTeachingRevision || position.revision !== command.expectedPositionRevision ||
          lesson.session.revision !== command.expectedTeachingRevision || lesson.resume?.revision !== command.expectedPositionRevision) throw changed();

      const next: TutorState = { ...state, revision: state.revision + 1, doubt: { ...state.doubt } };
      const savedReceipt = { uid, sessionId, kind: 'tutor', fingerprint, revision: next.revision };
      if (action.kind === 'draft') {
        if (tutorRunning(state.doubt.run)) throw changed();
        next.doubt.open = true;
        next.doubt.question = action.question;
        if (action.question !== state.doubt.question) next.doubt.run = null;
      } else if (action.kind === 'return') {
        if (!state.doubt.open) throw changed();
        next.doubt.open = false;
        if (state.doubt.run && tutorRunning(state.doubt.run)) {
          tx.delete(tutorJobReference(session, state.doubt.run.id));
          next.doubt.run = null;
        }
      } else if (action.kind === 'position') {
        const run = action.track === 'doubt' ? state.doubt.run : state.explanation;
        if ((action.track === 'doubt') !== state.doubt.open || run?.status !== 'ready' ||
            !tutorCursorMatches(run, action.cursor)) throw changed();
        const updated = { ...run, cursor: action.cursor };
        if (action.track === 'doubt') next.doubt.run = updated;
        else next.explanation = updated;
      } else {
        if (!profile || !capability?.adapterVersion) this.gateway.unavailable('tutor',
          capability?.state === 'degraded' ? 'degraded' : 'awaiting_model_runtime');
        if (action.kind === 'start' && (state.doubt.open || state.explanation && state.explanation.status !== 'failed' ||
            lesson.effectiveStep !== 'explain')) throw changed();
        if (spoken) {
          if (originalRef) {
            const prior = original?.data();
            if (!state.doubt.open || state.doubt.run?.id !== runId || state.doubt.run.status !== 'failed' ||
                state.doubt.question !== spoken.question || prior?.kind !== 'tutor' || prior.uid !== uid ||
                prior.sessionId !== sessionId || prior.fingerprint !== spokenFingerprint) throw changed();
          } else if (state.doubt.open && (state.doubt.question !== spoken.question || state.doubt.run?.status !== 'failed')) throw changed();
          next.doubt = { open: true, question: spoken.question, run: null };
        } else if (action.kind === 'ask' && (!state.doubt.open || !state.doubt.question.trim() ||
            state.doubt.run && state.doubt.run.status !== 'failed')) throw changed();
        const request = this.input(lesson, material, next, uid, sessionId, runId, action.kind === 'start' ? 'explanation' : 'doubt', profile);
        const run = newTutorRun(runId);
        if (spoken) {
          const proof = { digest: digest(request), adapterVersion: capability.adapterVersion };
          if (originalRef) {
            const previous = original.get('spokenRequest');
            if (previous !== undefined && (previous?.digest !== proof.digest || previous?.adapterVersion !== proof.adapterVersion)) throw changed();
            if (previous === undefined) tx.update(originalRef, { spokenRequest: proof });
          } else {
            Object.assign(savedReceipt, { spokenRequest: proof });
          }
        }
        if (request.kind === 'doubt') next.doubt.run = run;
        else next.explanation = run;
        const time = Date.now();
        tx.create(tutorJobReference(session, run.id), {
          pin: material.pin, input: request, adapterVersion: capability.adapterVersion,
          attempt: 0, dispatchAt: time, expiresAt: time + 300_000, leaseToken: null,
        });
      }
      tx.set(stateRef, next);
      tx.create(receiptRef, savedReceipt);
      return { version: 1, uid, workspaceId: command.workspaceId, sessionId, revision: next.revision, commandId: command.commandId };
    });
  }

  private input(lesson: Lesson, material: NonNullable<Lesson['publishedLesson']>, state: TutorState,
    uid: string, sessionId: string, runId: string, kind: TutorInput['kind'], profile: ReturnType<typeof modelProfile>): TutorInput {
    const original = state.explanation?.sequence?.steps[state.explanation.cursor.step];
    try {
      return tutorInput({
        version: 1, requestId: runId, uid, workspaceId: lesson.session.workspaceId, sessionId,
        sourceRevision: material.pin.digest, ...profile, kind,
        position: { stage: lesson.effectiveStep, stepTitle: original?.title ?? '', stepText: original?.text ?? '' },
        question: kind === 'explanation' ? null : state.doubt.question,
        topic: { title: material.pin.title, trail: material.trail, concepts: material.concepts,
          reference: { provider: material.source.provider, url: material.source.officialUrl, version: material.source.version },
          explanation: material.study?.explanation ?? [] },
      });
    } catch { throw new BadRequestException('This teaching request could not be prepared for the current lesson.'); }
  }
}
