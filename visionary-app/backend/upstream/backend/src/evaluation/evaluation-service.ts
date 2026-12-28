// LEARN-08 (KAN-74) — server-owned evaluation with versioned criteria and
// protected answer keys.
//
// Core responsibilities (server-owned; client flags never authoritative):
//   1. evaluate: run server-side against the PROTECTED key for the pinned check
//      revision and the VERSIONED criteria. Reproducible: the same answer
//      against the same (key, criteria) versions yields the identical verdict.
//   2. Client claims (pass/score/completion) are stored as CLAIMS only — a
//      claim that disagrees with the server verdict is OVERRULED and never
//      flips the outcome.
//   3. Every evaluation appends an immutable assessed outcome whose rubric
//      reference IS the criteria version — exactly the evidence LEARN-03 needs.
//   4. The answer key never leaves the store: evaluation results expose only
//      awarded/points/passed — never the key or the correct answer.
//   5. Wrong users denied; unknown check/criteria refused; fail closed.
import { createHash } from 'node:crypto';
import type {
  CheckRef,
  ClientClaim,
  EvaluationOwner,
  EvaluationResult,
} from './evaluation-types';
import { EvaluationError } from './evaluation-types';
import type { EvaluationStore } from './evaluation-lookups';

const hasId = (value: unknown) => typeof value === 'string' && value.trim().length > 0;

// Preserve exact JSON scoring without letting unsupported values disappear or
// change to null. Serialization errors must not expose an answer or key.
function encodedAnswer(answer: unknown, code: 'invalid_submission' | 'unknown_check'): string {
  try {
    return JSON.stringify(answer, (_, value) => {
      if (value === null || typeof value === 'string' || typeof value === 'boolean' || Number.isFinite(value)
        || Array.isArray(value) || (typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype)) return value;
      throw new EvaluationError(code);
    });
  } catch {
    throw new EvaluationError(code);
  }
}

export class EvaluationService {
  constructor(
    private readonly store: EvaluationStore,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /**
   * Authoritatively evaluate one submission. The verdict comes ONLY from the
   * server key + versioned criteria; the client claim never decides.
   */
  async evaluate(request: {
    owner: EvaluationOwner;
    submissionId: string;
    check: CheckRef;
    answer: unknown;
    claim?: ClientClaim;
  }): Promise<EvaluationResult> {
    // The caller may reuse its draft as soon as evaluation starts.
    let input: typeof request;
    try { input = structuredClone(request); }
    catch { throw new EvaluationError('invalid_submission'); }
    if (!hasId(input?.owner?.uid) || !hasId(input.owner.workspaceId)) throw new EvaluationError('not_owner');
    if (!hasId(input.check?.conceptId) || !hasId(input.check.sourceVersion) || !hasId(input.check.checkId))
      throw new EvaluationError('unknown_check');
    if (!hasId(input.submissionId)) throw new EvaluationError('invalid_submission');
    const { claim } = input;
    if (claim !== undefined && (typeof claim?.claimedPass !== 'boolean' ||
      (claim.claimedScore !== null && !Number.isFinite(claim.claimedScore)))) {
      throw new EvaluationError('invalid_submission');
    }
    const answer = encodedAnswer(input.answer, 'invalid_submission');

    // Give each lookup its own copy. Capture the key before waiting for the rubric.
    const key = await this.store.answerKey({ ...input.check });
    if (!key || key.checkId !== input.check.checkId || key.sourceVersion !== input.check.sourceVersion)
      throw new EvaluationError('unknown_check');
    const correct = answer === encodedAnswer(key.key, 'unknown_check');
    const criteria = await this.store.criteriaFor({ ...input.check });
    if (!criteria) throw new EvaluationError('unknown_criteria');
    const { criteriaVersion, points, passThreshold } = criteria;
    if (!hasId(criteriaVersion) || !Number.isFinite(points) || points <= 0 ||
      !Number.isFinite(passThreshold) || passThreshold < 0 || passThreshold > 1)
      throw new EvaluationError('unknown_criteria');
    const awarded = correct ? points : 0;
    const passed = awarded / points >= passThreshold;

    // The client claim is recorded, never authoritative: a disagreeing claim
    // is overruled by the server verdict.
    const claimOverruled = claim !== undefined && claim.claimedPass !== passed;

    const result: EvaluationResult = {
      submissionId: input.submissionId,
      checkId: input.check.checkId,
      criteriaVersion,
      awarded,
      points,
      passed,
      claimOverruled,
      evaluatedAt: this.now().toISOString(),
    };
    await this.store.recordOutcome(input.owner, { ...result }, input.answer);
    return result;
  }

  /**
   * Reproducibility fingerprint: identical (answer, key, criteria) produce the
   * same verdict digest — Doc 20's reproducible scoring.
   */
  static verdictDigest(result: Pick<EvaluationResult, 'criteriaVersion' | 'awarded' | 'points' | 'passed'>): string {
    const canonical = `${result.criteriaVersion}|${result.awarded}|${result.points}|${result.passed}`;
    return createHash('sha256').update(canonical, 'utf8').digest('hex').slice(0, 16);
  }
}
