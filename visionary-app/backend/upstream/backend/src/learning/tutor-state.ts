import { ConflictException, ServiceUnavailableException } from '@nestjs/common';
import type { DocumentReference, Firestore, Transaction } from 'firebase-admin/firestore';
import { accountPath } from '../auth/firebase-product/account-storage';
import { learningId } from './learning.contract';
import { firstTutorCursor, tutorCursor, tutorRunStates, tutorSequence, type TutorCursor, type TutorSequence } from './tutor.contract';

export type TutorRun = {
  id: string;
  status: typeof tutorRunStates[number];
  sequence: TutorSequence | null;
  cursor: TutorCursor;
};
export type TutorState = {
  version: 1;
  sourceVersion: string;
  revision: number;
  explanation: TutorRun | null;
  doubt: { open: boolean; question: string; run: TutorRun | null };
};

export const tutorJobCollection = 'lessonTutorJobs';
export const tutorWorkerHealthPath = 'visionary_operational_checks/tutor_worker';
export const learningSessionReference = (db: Firestore, uid: string, id: string) =>
  db.collection(`${accountPath(uid)}/learningSessions`).doc(id);
export const tutorReference = (session: DocumentReference) => session.collection('tutor').doc('current');
export const tutorJobReference = (session: DocumentReference, id: string) => session.collection(tutorJobCollection).doc(id);

export function newTutorRun(id: string): TutorRun {
  return { id, status: 'queued', sequence: null, cursor: firstTutorCursor };
}
export function tutorRunning(run: TutorRun | null): boolean {
  return run?.status === 'queued' || run?.status === 'running';
}

export function tutorCursorMatches(run: TutorRun, position: TutorCursor) {
  const step = run.sequence?.steps[position.step];
  if (!step) return false;
  return (!position.camera || Boolean(step.scene)) &&
    (!position.hotspot || Boolean(step.scene?.hotspots.some(spot => spot.id === position.hotspot)));
}

function checkedRun(value: unknown): TutorRun | null {
  if (value === null) return null;
  if (!value || typeof value !== 'object' || Object.keys(value).length !== 4) throw Error();
  const { id, status, sequence, cursor } = value as TutorRun;
  if (typeof id !== 'string' || !learningId.test(id) || !tutorRunStates.includes(status) ||
      (status === 'ready') !== (sequence !== null)) throw Error();
  const result = { id, status, sequence: sequence === null ? null : tutorSequence(sequence), cursor: tutorCursor(cursor) };
  if (result.sequence ? !tutorCursorMatches(result, result.cursor)
    : JSON.stringify(result.cursor) !== JSON.stringify(firstTutorCursor)) throw Error();
  return result;
}

export function readTutorState(value: unknown, sourceVersion: string): TutorState {
  if (value === undefined) {
    return { version: 1, sourceVersion, revision: 0, explanation: null, doubt: { open: false, question: '', run: null } };
  }
  try {
    if (!value || typeof value !== 'object' || Object.keys(value).length !== 5) throw Error();
    const state = value as TutorState;
    if (state.version !== 1 || state.sourceVersion !== sourceVersion || !Number.isSafeInteger(state.revision) ||
        state.revision < 1 || state.revision > 1_000_000_000 || !state.doubt || typeof state.doubt.open !== 'boolean' ||
        typeof state.doubt.question !== 'string' || Buffer.byteLength(state.doubt.question) > 2000 ||
        /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\p{Surrogate}]/u.test(state.doubt.question)) throw Error();
    const doubt = checkedRun(state.doubt.run);
    if (doubt && (!state.doubt.question.trim() || tutorRunning(doubt) && !state.doubt.open)) throw Error();
    return { version: 1, sourceVersion, revision: state.revision, explanation: checkedRun(state.explanation),
      doubt: { open: state.doubt.open, question: state.doubt.question, run: doubt } };
  } catch {
    throw new ServiceUnavailableException('Your saved tutor view could not be confirmed.');
  }
}

export async function assertTutorUnpaused(tx: Transaction, session: DocumentReference, sourceVersion: string) {
  const snapshot = await tx.get(tutorReference(session));
  if (snapshot.exists && readTutorState(snapshot.data(), sourceVersion).doubt.open) {
    throw new ConflictException({ code: 'lesson_paused_for_doubt', message: 'Return to the lesson before changing its saved place.' });
  }
}
