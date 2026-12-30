import { learningResumeClient } from './learningResumeClient.js';
import { createKnowledgeProjectionClient } from './knowledgeProjectionClient.js';

const changed = () => Object.assign(new Error('Reopen this lesson to check its current evidence.'), { status: 409 });

// Read through the same validated resume boundary used by the lesson. Never
// infer a grade from the history row, a saved answer or a device self-check.
export async function readSessionEvidence(scope, { getAccountId, signal, updateReceipt, resume, knowledge }) {
  const guard = () => {
    signal?.throwIfAborted();
    if (!scope.accountId || scope.accountId !== getAccountId()) throw changed();
  };
  guard();
  const { session, lastAssessment, publishedLesson, practice, resume: place } =
    await learningResumeClient(scope, getAccountId, resume).read(signal);
  guard();
  if (session.status !== 'active') throw changed();
  const eligible = Boolean(publishedLesson?.study && lastAssessment);
  if (updateReceipt !== undefined && (!eligible || updateReceipt !== lastAssessment.id)) throw changed();

  const result = lastAssessment ? (lastAssessment.passed ? 'passed' : 'review') : place?.answerDraft ? 'draft' : 'none';
  const evidence = { result, estimate: null, updateReceipt: null };
  if (practice?.evidence?.length) {
    evidence.practice = { count: practice.evidence.length, correct: practice.evidence.filter(item => item.passed).length,
      due: practice.review?.due === true };
  }
  if (!eligible) return evidence;

  const client = createKnowledgeProjectionClient({ getAccountId, request: knowledge });
  const source = { workspaceId: scope.workspaceId, conceptId: session.concept,
    sourceVersion: session.sourceVersion, criteriaVersion: session.criteriaVersion };
  // Project only on explicit request. The assessment ID doubles as a stable
  // command ID in the separate knowledge ledger, including after a lost reply.
  const saved = updateReceipt
    ? await client.project({ ...source, commandId: updateReceipt, receiptId: updateReceipt, sessionId: scope.sessionId }, signal)
    : await client.projection(source, signal);
  guard();
  if (saved) {
    if (!saved.lastReceiptId || !saved.assessedCount || saved.assessedCount !== saved.lastSequence ||
        saved.revision !== saved.lastSequence || (updateReceipt && !saved.replay && saved.lastReceiptId !== updateReceipt)) throw changed();
    evidence.estimate = { percent: Math.round(saved.pKnown * 100), count: saved.assessedCount,
      model: saved.modelVersion, revision: saved.revision };
  }
  if (!updateReceipt && saved?.lastReceiptId !== lastAssessment.id) evidence.updateReceipt = lastAssessment.id;
  return evidence;
}
