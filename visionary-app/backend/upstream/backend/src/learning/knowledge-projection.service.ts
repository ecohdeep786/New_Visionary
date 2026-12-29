import { ConflictException, HttpException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { Firestore, type DocumentData, type Transaction } from 'firebase-admin/firestore';
import { createHash } from 'node:crypto';
import { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import { accountPath } from '../auth/firebase-product/account-storage';
import { boundedReference, knowledgeId, knowledgeProjectionCommand, KnowledgeProjectionCommand } from './knowledge-command';
import { isReviewedStudySession, PublishedLessonSource, PublishedSourceChanged } from './published-lesson.source';
import { LearningWorkspaceAccess } from './learning-workspace-access';
import { requireModelVersion, selectCalibratedModel } from './knowledge-calibration';
import { matchesGradingRevision, teachingLoopState, updateKnowledge, TeachingPolicyError, AssessedReceipt, KnowledgeProjection, LearningScope } from './teaching-policy';

type AssessmentRef = Pick<KnowledgeProjectionCommand, 'sessionId' | 'receiptId'>;
export const KNOWLEDGE_VERSION = 1;
const scopeKey = (scope: LearningScope) =>
  'u' + createHash('sha256').update(JSON.stringify([scope.workspaceId, scope.conceptId, scope.sourceVersion, scope.criteriaVersion])).digest('hex').slice(0, 32);
const eventKey = (uid: string, receiptId: string) => createHash('sha256').update(uid + '|' + receiptId).digest('hex').slice(0, 32);
const unavailable = () => new ServiceUnavailableException('The assessed evidence could not be verified for this account.');
type AssessmentPosition = Pick<AssessedReceipt, 'assessedAt' | 'id'>;
function byAssessment(a: AssessmentPosition, b: AssessmentPosition) {
  return a.assessedAt - b.assessedAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}
const serverEvidenceError = () => new ServiceUnavailableException('Knowledge projection could not be confirmed from saved evidence. Retry with the same receipt.');
function mapTeachingError(error: TeachingPolicyError) {
  if (error.code === 'scope_mismatch') return new ConflictException('Saved knowledge state does not match this assessed scope. Load the saved activity.');
  if (error.code === 'conflict') return new ConflictException('This assessed receipt conflicts with existing knowledge evidence.');
  if (error.code === 'rebuild_required') return new ConflictException('The knowledge model for this source changed; evidence must replay before continuing. Original receipt retained.');
  return serverEvidenceError();
}

// Owner-scoped knowledge projections. Every estimate is a bounded view over
// immutable server-assessed receipts from the durable learning store: the
// browser references a receipt, never a verdict, digest or timestamp. Receipt,
// projection and outbox commit in one transaction; already-projected evidence
// replays instead of double-counting, and a model change refuses to inherit
// probability until ordered replay. No mastery, teacher contact or escalation
// is inferred from a probability.
@Injectable()
export class KnowledgeProjectionService {
  constructor(private readonly accounts: FirebaseProductService, private readonly workspaces: LearningWorkspaceAccess,
    private readonly catalogue: PublishedLessonSource) {}
  private db() { return this.accounts.getDatabase(); }
  private sessions(db: Firestore, uid: string) { return db.collection(`${accountPath(uid)}/learningSessions`); }
  private commands(db: Firestore, uid: string) { return db.collection(`${accountPath(uid)}/knowledgeCommands`); }
  private receipts(db: Firestore, uid: string) { return db.collection(`${accountPath(uid)}/knowledgeReceipts`); }
  private projections(db: Firestore, uid: string) { return db.collection(`${accountPath(uid)}/knowledgeProjections`); }
  private outbox(db: Firestore, uid: string) { return db.collection(`${accountPath(uid)}/knowledgeOutbox`); }
  private async stored<T>(operation: () => Promise<T>): Promise<T> {
    try { return await operation(); }
    catch (error) { if (error instanceof HttpException) throw error; throw serverEvidenceError(); }
  }
  private scopeOf(record: any, uid: string): LearningScope {
    if (!record || record.uid !== uid) throw unavailable();
    const scope = { uid, workspaceId: record.workspaceId, conceptId: record.conceptId, sourceVersion: record.sourceVersion, criteriaVersion: record.criteriaVersion };
    if (![scope.workspaceId, scope.conceptId, scope.sourceVersion, scope.criteriaVersion].every(boundedReference)) throw unavailable();
    return scope;
  }
  /** The reviewed evidence source: one session and its immutable assessment
   *  from the owner's durable learning store. The verdict, digest and timestamp
   *  come from that record, never from the command. */
  private async assessed(tx: Transaction, db: Firestore, uid: string, command: AssessmentRef) {
    const ref = this.sessions(db, uid).doc(command.sessionId);
    const session = (await tx.get(ref)).data();
    if (!session) throw new NotFoundException('No server-assessed learning session was found for this reference.');
    if (session.uid !== uid || session.sessionId !== command.sessionId) throw unavailable();
    if (!isReviewedStudySession(session, uid, session.workspaceId, ref.id))
      throw new NotFoundException('No reviewed lesson was found for this reference.');
    const assessment = (await tx.get(ref.collection('assessments').doc(command.receiptId))).data();
    if (!assessment) throw new NotFoundException('No server-assessed receipt was found for this reference.');
    const concept = session.concept;
    const scope = this.scopeOf({ uid, workspaceId: session.workspaceId, conceptId: concept.conceptId,
      sourceVersion: concept.sourceVersion, criteriaVersion: concept.criteriaVersion }, uid);
    if (assessment.uid !== uid ||
      assessment.sessionId !== command.sessionId || assessment.receiptId !== command.receiptId) throw unavailable();
    if (typeof assessment.passed !== 'boolean' || !boundedReference(assessment.digest) || !boundedReference(assessment.checkId)) throw unavailable();
    // A pass ends the teaching loop. Older attempts can only be failures.
    // A newly presented retry changes checkId but keeps the previous receipt.
    const loop = teachingLoopState(session.loop);
    const latest = loop.lastReceiptId === command.receiptId;
    if (!matchesGradingRevision(assessment.grading, loop, latest)) throw unavailable();
    if (!latest && assessment.grading !== undefined) {
      // A later check replaces the loop's receipt. The original assess command
      // still pins the exact revision committed with this earlier attempt.
      const commandRef = db.collection(`${accountPath(uid)}/learningCommands`).doc(command.receiptId);
      const saved = (await tx.get(commandRef)).data();
      const result = saved?.receipt;
      if (saved?.kind !== 'assess' || saved.uid !== uid || saved.commandId !== command.receiptId ||
          saved.sessionId !== command.sessionId || result?.uid !== uid || result.sessionId !== command.sessionId ||
          result.workspaceId !== scope.workspaceId || result.concept?.conceptId !== scope.conceptId ||
          result.concept.sourceVersion !== scope.sourceVersion || result.concept.criteriaVersion !== scope.criteriaVersion ||
          result.revision !== assessment.grading.teachingRevision + 1 || result.receipt?.id !== command.receiptId ||
          result.receipt.checkId !== assessment.checkId || result.receipt.passed !== assessment.passed) throw unavailable();
    }
    const passed = loop.phase === 'check_passed';
    if (!loop.lastReceiptId || !loop.lastReceiptDigest || assessment.passed !== (latest && passed)) throw unavailable();
    const earlierFailures = loop.failedChecks - (passed ? 0 : 1);
    if (earlierFailures < (latest ? 0 : 1)) throw unavailable();
    if (latest && (assessment.digest !== loop.lastReceiptDigest ||
        (loop.phase !== 'check' && assessment.checkId !== loop.checkId))) throw unavailable();
    const assessedAt = Date.parse(assessment.at);
    if (!Number.isSafeInteger(assessedAt) || assessedAt < 0) throw unavailable();
    return { scope, correct: assessment.passed, digest: assessment.digest, assessedAt, pin: session.publishedTopic };
  }
  private async verifyReceipt(tx: Transaction, db: Firestore, scope: LearningScope, receiptId: string, evidence: DocumentData) {
    const { sessionId } = evidence;
    if (!knowledgeId.test(receiptId) || evidence.id !== receiptId || evidence.origin !== 'server_assessment' ||
      typeof sessionId !== 'string' || !knowledgeId.test(sessionId)) throw unavailable();
    this.requireScope(evidence, scope);
    const original = await this.assessed(tx, db, scope.uid, { sessionId, receiptId });
    this.requireScope(original.scope, scope);
    if (original.digest !== evidence.digest || original.correct !== evidence.correct || original.assessedAt !== evidence.assessedAt)
      throw unavailable();
    return original.pin;
  }
  // Older projections may predate the reviewed-only rule. Validate their
  // latest evidence before displaying them or extending the estimate.
  private async verifySaved(tx: Transaction, db: Firestore, scope: LearningScope, state: DocumentData, replay?: DocumentData) {
    this.requireScope(state, scope);
    const id = state.lastReceiptId;
    if (typeof id !== 'string' || !knowledgeId.test(id)) throw unavailable();
    const latest = replay?.id === id ? replay : (await tx.get(this.receipts(db, scope.uid).doc(id))).data();
    if (!latest || latest.digest !== state.lastReceiptDigest || latest.sequence !== state.lastSequence) throw unavailable();
    // All receipts in this estimate share one content digest. Confirm the
    // current edition once, including on replay and cached projection reads.
    const pin = await this.verifyReceipt(tx, db, scope, id, latest);
    if (!(await this.catalogue.confirm(scope.uid, scope.workspaceId, pin)).study) throw new PublishedSourceChanged();
    if (replay && replay.id !== id) await this.verifyReceipt(tx, db, scope, replay.id, replay);
    if (state.assessedCount !== state.lastSequence || state.revision !== state.lastSequence ||
        !Number.isSafeInteger(state.lastSequence) || state.lastSequence < 1) throw unavailable();
    // The ledger head can be an older assessment delivered by a second device.
    // Verify the chronological end independently before extending a cached estimate.
    const marker = state.assessmentOrder;
    if (marker === undefined) return null;
    if (marker?.version !== 1 || typeof marker.throughId !== 'string' || !knowledgeId.test(marker.throughId)) throw unavailable();
    const through = marker.throughId === id ? latest
      : (await tx.get(this.receipts(db, scope.uid).doc(marker.throughId))).data();
    if (!through || !Number.isSafeInteger(through.sequence) || through.sequence < 1 ||
        through.sequence > state.lastSequence || (through.sequence === state.lastSequence && through.id !== id)) throw unavailable();
    if (marker.throughId !== id) await this.verifyReceipt(tx, db, scope, marker.throughId, through);
    const end = { assessedAt: through.assessedAt, id: through.id };
    if (byAssessment(end, { assessedAt: latest.assessedAt, id }) < 0) throw unavailable();
    return end;
  }

  private scopedReceipts(db: Firestore, scope: LearningScope) {
    return this.receipts(db, scope.uid)
      .where('workspaceId', '==', scope.workspaceId).where('conceptId', '==', scope.conceptId)
      .where('sourceVersion', '==', scope.sourceVersion).where('criteriaVersion', '==', scope.criteriaVersion);
  }

  /** Only late deliveries and pre-ordering estimates need the full scoped history.
   * Check the immutable append sequence before assigning temporary calculation positions. */
  private async history(tx: Transaction, db: Firestore, scope: LearningScope, count: number) {
    const { docs } = await tx.get(this.scopedReceipts(db, scope).limit(count + 1));
    if (docs.length !== count) throw unavailable();
    const rows = docs.map(doc => ({ id: doc.id, data: doc.data() })).sort((a, b) => a.data.sequence - b.data.sequence);
    for (let offset = 0; offset < rows.length; offset += 12) {
      await Promise.all(rows.slice(offset, offset + 12).map(async ({ id, data }, index) => {
        if (data.sequence !== offset + index + 1) throw unavailable();
        await this.verifyReceipt(tx, db, scope, id, data);
      }));
    }
    return rows.map(({ data }) => data as AssessedReceipt);
  }

  private async estimate(tx: Transaction, db: Firestore, scope: LearningScope, saved?: DocumentData,
    added?: AssessedReceipt, replay?: DocumentData) {
    try {
      const model = saved ? requireModelVersion(scope, saved.modelVersion) : selectCalibratedModel(scope);
      const initial: KnowledgeProjection = { ...scope, modelVersion: model.version, pKnown: model.initial,
        revision: 0, lastSequence: 0, lastReceiptId: null, lastReceiptDigest: null, assessedCount: 0 };
      const end = saved ? await this.verifySaved(tx, db, scope, saved, replay) : null;
      if (!saved && (await tx.get(this.scopedReceipts(db, scope).limit(1))).docs.length) throw unavailable();
      if (saved && (!end || (added && byAssessment(added, end) < 0))) {
        const rows = await this.history(tx, db, scope, saved.lastSequence);
        const head = rows[rows.length - 1];
        if (head.id !== saved.lastReceiptId || head.digest !== saved.lastReceiptDigest) throw unavailable();
        if (added) rows.push(added);
        rows.sort(byAssessment);
        const result = rows.reduce((state, row, index) =>
          updateKnowledge(state, { ...row, sequence: index + 1 }, model).projection, initial);
        const ledger = added ?? head;
        return { ...result, lastReceiptId: ledger.id, lastReceiptDigest: ledger.digest,
          assessmentOrder: { version: 1, throughId: rows[rows.length - 1].id } };
      }
      if (!added) return saved as KnowledgeProjection;
      // Keep client envelope fields and other document metadata out of the policy state.
      const state: KnowledgeProjection = saved ? {
        ...scope, modelVersion: saved.modelVersion, pKnown: saved.pKnown, revision: saved.revision,
        lastSequence: saved.lastSequence, lastReceiptId: saved.lastReceiptId,
        lastReceiptDigest: saved.lastReceiptDigest, assessedCount: saved.assessedCount,
      } : initial;
      const { projection } = updateKnowledge(state, added, model);
      return { ...projection, assessmentOrder: { version: 1, throughId: added.id } };
    } catch (error) {
      if (error instanceof TeachingPolicyError) throw mapTeachingError(error);
      throw error;
    }
  }
  private requireScope(state: any, expected: LearningScope) {
    if (!state || !(['uid', 'workspaceId', 'conceptId', 'sourceVersion', 'criteriaVersion'] as const)
      .every(key => state[key] === expected[key])) throw new ConflictException('Saved knowledge state does not match this assessed scope. Load the saved activity.');
  }
  private receipt(uid: string, state: any, replay: boolean) {
    if (!state || state.uid !== uid) throw unavailable();
    if (![state.workspaceId, state.conceptId, state.sourceVersion, state.criteriaVersion, state.modelVersion].every(boundedReference)) throw unavailable();
    if (typeof state.pKnown !== 'number' || !Number.isFinite(state.pKnown) || state.pKnown < 0 || state.pKnown > 1) throw unavailable();
    if (![state.revision, state.lastSequence, state.assessedCount].every(value => Number.isSafeInteger(value) && value >= 0)) throw unavailable();
    return { version: KNOWLEDGE_VERSION, uid, replay, workspaceId: state.workspaceId, conceptId: state.conceptId,
      sourceVersion: state.sourceVersion, criteriaVersion: state.criteriaVersion, modelVersion: state.modelVersion, pKnown: state.pKnown,
      revision: state.revision, lastSequence: state.lastSequence, lastReceiptId: state.lastReceiptId ?? null,
      lastReceiptDigest: state.lastReceiptDigest ?? null, assessedCount: state.assessedCount };
  }
  /** Server-selected calibrated parameters for the scope. No mastery label is
   *  attached: a probability and its parameters are not an assessed mastery. */
  async model(uid: string, sourceVersion: string, criteriaVersion: string) {
    return this.stored(async () => {
      try { return selectCalibratedModel({ sourceVersion, criteriaVersion }); }
      catch (error) { if (error instanceof TeachingPolicyError) throw mapTeachingError(error); throw error; }
    });
  }
  async project(uid: string, input: unknown) {
    const command = knowledgeProjectionCommand(input);
    return this.stored(async () => {
      const db = this.db();
      // The command carries no workspace claim. Obtain it from the owned
      // session, then bind the transaction to that same workspace.
      const session = (await this.sessions(db, uid).doc(command.sessionId).get()).data();
      if (!session) throw new NotFoundException('No server-assessed learning session was found for this reference.');
      if (session.uid !== uid || session.sessionId !== command.sessionId || !boundedReference(session.workspaceId)) throw unavailable();
      if (!isReviewedStudySession(session, uid, session.workspaceId, command.sessionId))
        throw new NotFoundException('No reviewed lesson was found for this reference.');
      const workspaceId = session.workspaceId;
      const fingerprint = createHash('sha256').update(JSON.stringify([uid, command.sessionId, command.receiptId])).digest('hex');
      const commandRef = this.commands(db, uid).doc(command.commandId);
      const evidenceRef = this.receipts(db, uid).doc(command.receiptId);
      return this.workspaces.withOwner(uid, workspaceId, () => db.runTransaction(async tx => {
        const previousCommand = (await tx.get(commandRef)).data();
        if (previousCommand && (previousCommand.uid !== uid || previousCommand.kind !== 'knowledge-projected' ||
          previousCommand.fingerprint !== fingerprint || previousCommand.sessionId !== command.sessionId ||
          previousCommand.receiptId !== command.receiptId || !boundedReference(previousCommand.projectionKey)))
          throw new ConflictException('This projection command already has different evidence. Load the saved activity.');
        const evidence = (await tx.get(evidenceRef)).data();
        if (evidence) {
          if (evidence.sessionId !== command.sessionId || evidence.id !== command.receiptId)
            throw new ConflictException('This assessed receipt belongs to a different saved session.');
          const scope = this.scopeOf(evidence, uid), key = scopeKey(scope);
          if (scope.workspaceId !== workspaceId) throw unavailable();
          if (previousCommand && previousCommand.projectionKey !== key)
            throw new ConflictException('Saved projection command scope does not match its assessed receipt.');
          const projection = (await tx.get(this.projections(db, uid).doc(key))).data();
          if (!projection) throw new ServiceUnavailableException('Projection continuity data is incomplete for this scope.');
          const estimate = await this.estimate(tx, db, scope, projection, undefined, evidence);
          if (!previousCommand) tx.set(commandRef, { uid, commandId: command.commandId, kind: 'knowledge-projected', fingerprint,
            sessionId: command.sessionId, receiptId: command.receiptId, projectionKey: key, schemaVersion: KNOWLEDGE_VERSION, createdAt: new Date().toISOString() });
          return this.receipt(uid, estimate, true);
        }
        if (previousCommand) throw new ServiceUnavailableException('Projection continuity data is incomplete for this scope.');
        const { scope, correct, digest, assessedAt, pin } = await this.assessed(tx, db, uid, command);
        if (scope.workspaceId !== workspaceId) throw unavailable();
        const projectionRef = this.projections(db, uid).doc(scopeKey(scope));
        const saved = (await tx.get(projectionRef)).data();
        if (!saved && !(await this.catalogue.confirm(uid, workspaceId, pin)).study) throw new PublishedSourceChanged();
        const receipt: AssessedReceipt = { ...scope, id: command.receiptId, digest, sequence: (saved?.lastSequence ?? 0) + 1,
          correct, origin: 'server_assessment', assessedAt };
        const projection = await this.estimate(tx, db, scope, saved, receipt);
        const at = new Date().toISOString(), key = scopeKey(scope);
        tx.create(evidenceRef, { uid, scope: 'knowledge-receipt', sessionId: command.sessionId, ...receipt, schemaVersion: KNOWLEDGE_VERSION, createdAt: at });
        tx.set(projectionRef, { uid, scope: 'knowledge-projection', ...projection, schemaVersion: KNOWLEDGE_VERSION, updatedAt: at });
        tx.create(this.outbox(db, uid).doc(eventKey(uid, command.receiptId)), { uid, scope: 'knowledge-outbox', event: 'knowledge_projected',
          receiptId: command.receiptId, sequence: receipt.sequence, modelVersion: projection.modelVersion, schemaVersion: KNOWLEDGE_VERSION, createdAt: at });
        tx.set(commandRef, { uid, commandId: command.commandId, kind: 'knowledge-projected', fingerprint,
          sessionId: command.sessionId, receiptId: command.receiptId, projectionKey: key, schemaVersion: KNOWLEDGE_VERSION, createdAt: at });
        return this.receipt(uid, projection, false);
      }));
    });
  }
  async projection(uid: string, options: { workspaceId: string; conceptId: string; sourceVersion: string; criteriaVersion: string }) {
    return this.stored(async () => {
      const db = this.db(), scope = { ...options, uid };
      return this.workspaces.withOwner(uid, scope.workspaceId, () => db.runTransaction(async tx => {
        const existing = (await tx.get(this.projections(db, uid).doc(scopeKey(scope)))).data();
        if (!existing) throw new NotFoundException('No assessments are projected for this scope yet.');
        return this.receipt(uid, await this.estimate(tx, db, scope, existing), false);
      }, { readOnly: true }));
    });
  }
}
