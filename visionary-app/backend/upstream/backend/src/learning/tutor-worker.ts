import { randomUUID } from 'node:crypto';
import { teachingReply } from '../guide/cloud-run-intelligence-client';
import type { DocumentData, DocumentReference, Firestore } from 'firebase-admin/firestore';
import { firstTutorCursor, tutorJobInput, tutorSequence, tutorVersion,
  type TutorInput, type TutorSequence, type TutorTrackKind } from './tutor.contract';
import { learningSessionReference, readTutorState, tutorJobCollection, tutorReference, tutorWorkerHealthPath,
  tutorRunning, type TutorRun, type TutorState } from './tutor-state';

type Job = ReturnType<typeof tutorJobInput>;
type Lease = Job & { ref: DocumentReference; token: string; adapterVersion: string; expiresAt: number };
type Adapter = { capability(signal?: AbortSignal): Promise<string | null>;
  explain(input: TutorInput, adapterVersion: string, signal?: AbortSignal): Promise<TutorSequence | null> };
const leaseMs = 45_000;
const maxAttempts = 3;

function track(state: TutorState, kind: TutorTrackKind) {
  return kind === 'doubt' ? state.doubt.run : state.explanation;
}

function updateTrack(state: TutorState, kind: TutorTrackKind, run: TutorRun): TutorState {
  const next = { ...state, revision: state.revision + 1 };
  return kind === 'doubt' ? { ...next, doubt: { ...next.doubt, run } } : { ...next, explanation: run };
}

function matchesSession(data: DocumentData | undefined, request: TutorInput) {
  return data?.uid === request.uid && data.workspaceId === request.workspaceId && data.sessionId === request.sessionId &&
    data.status === 'active' && data.publishedTopic?.digest === request.sourceRevision &&
    data.concept?.sourceVersion === request.sourceRevision;
}

export class TutorWorker {
  constructor(private readonly db: Firestore, private readonly adapter: Adapter,
    private readonly authorize: (job: Job) => Promise<boolean>, private readonly now = Date.now) {}

  private due(limit: number) {
    return this.db.collectionGroup(tutorJobCollection).where('dispatchAt', '<=', this.now()).orderBy('dispatchAt').limit(limit);
  }

  async probe(signal?: AbortSignal) {
    if (signal?.aborted) return null;
    const health = this.db.doc(tutorWorkerHealthPath);
    // Use the database clock across worker instances. Never hold the health
    // document lock over a provider or collection-group request.
    const initial = await health.get();
    const started = initial.readTime;
    if (signal?.aborted) return null;
    const version = await this.adapter.capability(signal).catch(() => null);
    if (signal?.aborted) return null;
    const publish = (adapterVersion: string | null) => this.db.runTransaction(async tx => {
      const current = await tx.get(health);
      if (signal?.aborted) return null;
      const newer = current.data()?.probeStartedAt;
      if (newer && (newer.seconds > started.seconds ||
          newer.seconds === started.seconds && newer.nanoseconds >= started.nanoseconds)) return null;
      // A concurrent legacy worker has no start stamp. Do not overwrite
      // its result with a response based on the previous document.
      if (!newer && current.updateTime && !current.updateTime.isEqual(initial.updateTime)) return null;
      const checkedAt = started.toMillis();
      const fresh = current.readTime.toMillis() - checkedAt < 90_000 ? adapterVersion : null;
      tx.set(health, { adapterVersion: fresh, checkedAt, probeStartedAt: started });
      return fresh;
    });
    try {
      await this.due(1).get();
    } catch (error) {
      await publish(null);
      throw error;
    }
    return publish(typeof version === 'string' && tutorVersion.test(version) ? version : null);
  }

  async runOne(version: string | null, signal?: AbortSignal) {
    if (signal?.aborted) return false;
    const { docs } = await this.due(8).get();
    for (const document of docs) {
      if (signal?.aborted) break;
      const lease = await this.claim(document.ref, version);
      if (!lease) continue;
      let outcome: TutorSequence | 'retry' | 'withdrawn' | null;
      try {
        if (await this.authorize(lease)) {
          // Returning to the lesson deletes the pending doubt job. Stop work
          // on that deletion, a lost lease or a failed observer.
          const reply = await teachingReply(lease.expiresAt - this.now(), signal,
            cancel => lease.ref.onSnapshot(snapshot => {
              if (snapshot.data()?.leaseToken !== lease.token) cancel();
            }, cancel),
            active => this.adapter.explain(lease.input, lease.adapterVersion, active));
          const sequence = reply && tutorSequence(reply);
          if (sequence && (sequence.locale !== lease.input.locale ||
              lease.input.kind === 'explanation' && !sequence.steps.some(step => step.scene))) throw Error();
          outcome = sequence;
          if (!await this.authorize(lease)) outcome = 'withdrawn';
        } else outcome = 'withdrawn';
      } catch { outcome = 'retry'; }
      await this.finish(lease, outcome);
      return true;
    }
    return false;
  }

  private async claim(ref: DocumentReference, version: string | null): Promise<Lease | null> {
    return this.db.runTransaction(async tx => {
      const data = (await tx.get(ref)).data();
      const now = this.now();
      if (!data || data.dispatchAt > now) return null;
      let job: Job;
      try { job = tutorJobInput({ pin: data.pin, input: data.input }); }
      catch { tx.delete(ref); return null; }
      const { input } = job;
      const lesson = learningSessionReference(this.db, input.uid, input.sessionId);
      if (ref.parent.parent?.path !== lesson.path || ref.id !== input.requestId) { tx.delete(ref); return null; }
      const savedTutor = tutorReference(lesson);
      const [source, view] = await tx.getAll(lesson, savedTutor);
      if (!matchesSession(source.data(), input)) { tx.delete(ref); return null; }
      const state = readTutorState(view.data(), input.sourceRevision);
      const run = track(state, input.kind);
      if (!run || !tutorRunning(run) || run.id !== ref.id || input.kind === 'doubt' &&
          (!state.doubt.open || state.doubt.question !== input.question)) { tx.delete(ref); return null; }
      if (!Number.isSafeInteger(data.attempt) || data.attempt < 0 || data.attempt >= maxAttempts ||
          !Number.isSafeInteger(data.expiresAt) || data.expiresAt <= now || !tutorVersion.test(data.adapterVersion ?? '')) {
        tx.set(savedTutor, updateTrack(state, input.kind, { ...run, status: 'failed' }));
        tx.delete(ref);
        return null;
      }
      if (data.adapterVersion !== version) {
        tx.update(ref, { dispatchAt: Math.min(data.expiresAt, now + 12_000) });
        return null;
      }
      const token = randomUUID();
      tx.update(ref, { attempt: data.attempt + 1, leaseToken: token, dispatchAt: now + leaseMs });
      tx.set(savedTutor, updateTrack(state, input.kind, { ...run, status: 'running' }));
      return { ...job, ref, token, adapterVersion: data.adapterVersion as string, expiresAt: data.expiresAt as number };
    });
  }

  private async finish(lease: Lease, outcome: TutorSequence | 'retry' | 'withdrawn' | null) {
    const { input, ref } = lease;
    const lesson = learningSessionReference(this.db, input.uid, input.sessionId);
    const savedTutor = tutorReference(lesson);
    await this.db.runTransaction(async tx => {
      const [job, source, view] = await tx.getAll(ref, lesson, savedTutor);
      const data = job.data();
      const now = this.now();
      if (data?.leaseToken !== lease.token || data.dispatchAt <= now) return;
      if (!matchesSession(source.data(), input)) { tx.delete(ref); return; }
      const state = readTutorState(view.data(), input.sourceRevision);
      const run = track(state, input.kind);
      if (run?.id !== ref.id || run.status !== 'running') { tx.delete(ref); return; }
      if (outcome === 'retry' && data.attempt < maxAttempts && data.expiresAt > now) {
        tx.update(ref, { dispatchAt: Math.min(now + data.attempt * 5000, data.expiresAt), leaseToken: null });
        tx.set(savedTutor, updateTrack(state, input.kind, { ...run, status: 'queued' }));
        return;
      }
      const sequence = typeof outcome === 'object' && data.expiresAt > now ? outcome : null;
      const updated: TutorRun = { id: run.id, status: sequence ? 'ready' : 'failed', sequence, cursor: firstTutorCursor };
      tx.set(savedTutor, updateTrack(state, input.kind, updated));
      tx.delete(ref);
    });
  }
}
