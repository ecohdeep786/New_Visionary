import { ConflictException, HttpException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { Firestore, type DocumentData, type Transaction } from 'firebase-admin/firestore';
import { createHash } from 'node:crypto';
import { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import { accountPath } from '../auth/firebase-product/account-storage';
import { boundedReference, knowledgeId, knowledgeProjectionCommand, KnowledgeProjectionCommand } from './knowledge-command';
import { isReviewedStudySession } from './published-lesson.source';
import { requireModelVersion, selectCalibratedModel } from './knowledge-calibration';
import { matchesGradingRevision, teachingLoopState, updateKnowledge, TeachingPolicyError, AssessedReceipt, KnowledgeProjection, LearningScope } from './teaching-policy';

type AssessmentRef = Pick<KnowledgeProjectionCommand, 'sessionId' | 'receiptId'>;
export const KNOWLEDGE_VERSION = 1;
const scopeKey = (scope: LearningScope) =>
  'u' + createHash('sha256').update(JSON.stringify([scope.workspaceId, scope.conceptId, scope.sourceVersion, scope.criteriaVersion])).digest('hex').slice(0, 32);
const eventKey = (uid: string, receiptId: string) => createHash('sha256').update(uid + '|' + receiptId).digest('hex').slice(0, 32);
const unavailable = () => new ServiceUnavailableException('The assessed evidence could not be verified for this account.');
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
  constructor(private readonly accounts: FirebaseProductService) {}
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
    return { scope, correct: assessment.passed, digest: assessment.digest, assessedAt };
  }
  private async verifyReceipt(tx: Transaction, db: Firestore, scope: LearningScope, receiptId: string, evidence: DocumentData) {
    const { sessionId } = evidence;
    if (evidence.id !== receiptId || evidence.origin !== 'server_assessment' ||
      typeof sessionId !== 'string' || !knowledgeId.test(sessionId)) throw unavailable();
    this.requireScope(evidence, scope);
    const original = await this.assessed(tx, db, scope.uid, { sessionId, receiptId });
    this.requireScope(original.scope, scope);
    if (original.digest !== evidence.digest || original.correct !== evidence.correct || original.assessedAt !== evidence.assessedAt)
      throw unavailable();
  }
  // Older projections may predate the reviewed-only rule. Validate their
  // latest evidence before displaying them or extending the estimate.
  private async verifySaved(tx: Transaction, db: Firestore, scope: LearningScope, state: DocumentData, replay?: DocumentData) {
    this.requireScope(state, scope);
    const id = state.lastReceiptId;
    if (typeof id !== 'string' || !knowledgeId.test(id)) throw unavailable();
    const latest = replay?.id === id ? replay : (await tx.get(this.receipts(db, scope.uid).doc(id))).data();
    if (!latest || latest.digest !== state.lastReceiptDigest || latest.sequence !== state.lastSequence) throw unavailable();
    await this.verifyReceipt(tx, db, scope, id, latest);
    if (replay && replay.id !== id) await this.verifyReceipt(tx, db, scope, replay.id, replay);
    // Reads and idempotent retries must honor the same calibration as new evidence.
    try { requireModelVersion(scope, state.modelVersion); }
    catch (error) { if (error instanceof TeachingPolicyError) throw mapTeachingError(error); throw error; }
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
      const fingerprint = createHash('sha256').update(JSON.stringify([uid, command.sessionId, command.receiptId])).digest('hex');
      const commandRef = this.commands(db, uid).doc(command.commandId);
      const evidenceRef = this.receipts(db, uid).doc(command.receiptId);
      return db.runTransaction(async tx => {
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
          if (previousCommand && previousCommand.projectionKey !== key)
            throw new ConflictException('Saved projection command scope does not match its assessed receipt.');
          const projection = (await tx.get(this.projections(db, uid).doc(key))).data();
          if (!projection) throw new ServiceUnavailableException('Projection continuity data is incomplete for this scope.');
          await this.verifySaved(tx, db, scope, projection, evidence);
          if (!previousCommand) tx.set(commandRef, { uid, commandId: command.commandId, kind: 'knowledge-projected', fingerprint,
            sessionId: command.sessionId, receiptId: command.receiptId, projectionKey: key, schemaVersion: KNOWLEDGE_VERSION, createdAt: new Date().toISOString() });
          return this.receipt(uid, projection, true);
        }
        if (previousCommand) throw new ServiceUnavailableException('Projection continuity data is incomplete for this scope.');
        const { scope, correct, digest, assessedAt } = await this.assessed(tx, db, uid, command);
        let model; try { model = selectCalibratedModel(scope); }
        catch (error) { if (error instanceof TeachingPolicyError) throw mapTeachingError(error); throw error; }
        const projectionRef = this.projections(db, uid).doc(scopeKey(scope));
        const saved = (await tx.get(projectionRef)).data();
        if (saved) await this.verifySaved(tx, db, scope, saved);
        const state: KnowledgeProjection = saved ? {
          uid: saved.uid, workspaceId: saved.workspaceId, conceptId: saved.conceptId, sourceVersion: saved.sourceVersion, criteriaVersion: saved.criteriaVersion,
          modelVersion: saved.modelVersion, pKnown: saved.pKnown, revision: saved.revision, lastSequence: saved.lastSequence,
          lastReceiptId: saved.lastReceiptId ?? null, lastReceiptDigest: saved.lastReceiptDigest ?? null, assessedCount: saved.assessedCount,
        } : { ...scope, modelVersion: model.version, pKnown: model.initial, revision: 0, lastSequence: 0, lastReceiptId: null, lastReceiptDigest: null, assessedCount: 0 };
        const receipt: AssessedReceipt = { ...scope, id: command.receiptId, digest, sequence: state.lastSequence + 1, correct, origin: 'server_assessment', assessedAt };
        let outcome: { projection: KnowledgeProjection; replay: boolean };
        try { outcome = updateKnowledge(state, receipt, model); }
        catch (error) { if (error instanceof TeachingPolicyError) throw mapTeachingError(error); throw error; }
        const at = new Date().toISOString(), key = scopeKey(scope);
        tx.create(evidenceRef, { uid, scope: 'knowledge-receipt', sessionId: command.sessionId, ...receipt, schemaVersion: KNOWLEDGE_VERSION, createdAt: at });
        tx.set(projectionRef, { uid, scope: 'knowledge-projection', ...outcome.projection, schemaVersion: KNOWLEDGE_VERSION, updatedAt: at });
        tx.create(this.outbox(db, uid).doc(eventKey(uid, command.receiptId)), { uid, scope: 'knowledge-outbox', event: 'knowledge_projected',
          receiptId: command.receiptId, sequence: receipt.sequence, modelVersion: model.version, schemaVersion: KNOWLEDGE_VERSION, createdAt: at });
        tx.set(commandRef, { uid, commandId: command.commandId, kind: 'knowledge-projected', fingerprint,
          sessionId: command.sessionId, receiptId: command.receiptId, projectionKey: key, schemaVersion: KNOWLEDGE_VERSION, createdAt: at });
        return this.receipt(uid, outcome.projection, false);
      });
    });
  }
  async projection(uid: string, options: { workspaceId: string; conceptId: string; sourceVersion: string; criteriaVersion: string }) {
    return this.stored(async () => {
      const db = this.db(), scope = { ...options, uid };
      return db.runTransaction(async tx => {
        const existing = (await tx.get(this.projections(db, uid).doc(scopeKey(scope)))).data();
        if (!existing) throw new NotFoundException('No assessments are projected for this scope yet.');
        await this.verifySaved(tx, db, scope, existing);
        return this.receipt(uid, existing, false);
      }, { readOnly: true });
    });
  }
}
