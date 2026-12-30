// AI-01 (KAN-83) — reproducible candidate-API benchmark harness.
//
// Core responsibilities (server-owned; deterministic; fail closed):
//   1. runBenchmark: score one candidate across the RELEASED language matrix on
//      PERMITTED sources only — a scenario on a non-permitted source refuses;
//      a scenario in an unreleased locale scores `unsupported` for that locale
//      (honest, not penalized).
//   2. Deterministic scoring: the score digest is a SHA-256 of the canonical
//      score tuple — the same candidate + scenarios + rubric version always
//      produces the same digest (no drift).
//   3. selectAndPin: pick the winner against the reviewed thresholds and PIN
//      its exact route/version — the pin is the only thing downstream may
//      consume; a candidate failing the thresholds refuses the selection
//      (`no_candidate_meets_threshold`).
import { createHash } from 'node:crypto';
import { Prisma } from '@prisma/client';
import type {
  BenchmarkCandidate,
  BenchmarkError as BenchmarkErrorType,
  BenchmarkResult,
  BenchmarkScenario,
  DimensionScores,
  LanguageMatrix,
  PinnedSelection,
} from './benchmark-types';
import { BenchmarkError } from './benchmark-types';
import type { BenchmarkStore } from './benchmark-lookups';

/** The reviewed selection thresholds. */
export interface SelectionThresholds {
  minTeachingQuality: number;
  minCitationCorrectness: number;
  minSafety: number;
  maxLatencyMs: number;
  maxPerUseCost: number;
}

// Preserve decimal totals for comparisons, including values on the inclusive boundary.
// Use a private precision context so provider metrics cannot affect other numeric operations.
const Metric = Prisma.Decimal.clone({ precision: 660 });
const dimensions = ['teachingQuality', 'citationCorrectness', 'safety', 'latencyMs', 'totalPerUseCost'] as const;
type Totals = Record<typeof dimensions[number], Prisma.Decimal> & { count: number };

export class BenchmarkHarness {
  private readonly totals = new WeakMap<DimensionScores, Totals>();
  private readonly completed = new WeakSet<BenchmarkResult>();

  constructor(
    private readonly store: BenchmarkStore,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /**
   * Run one candidate across the released language matrix on permitted sources.
   * Deterministic: identical inputs yield an identical score digest.
   */
  async runBenchmark(input: {
    candidate: BenchmarkCandidate;
    matrix: LanguageMatrix;
    scenarios: readonly BenchmarkScenario[];
    rubricVersion: string;
  }): Promise<BenchmarkResult> {
    const candidate = Object.freeze({ ...input.candidate });
    const locales = [...input.matrix.releasedLocales].sort();
    const scenarios = input.scenarios.map(row => Object.freeze({ ...row }))
      .sort((a, b) => a.scenarioId < b.scenarioId ? -1 : a.scenarioId > b.scenarioId ? 1 : 0);
    const rubricVersion = input.rubricVersion;
    if (scenarios.some(row => [row.scenarioId, row.locale, row.sourceId, row.question, row.expectedEvidenceRef]
      .some(value => typeof value !== 'string' || !value.trim()))) throw new BenchmarkError('invalid_measurement');
    if (![candidate.provider, candidate.candidateId, candidate.route, candidate.version, rubricVersion, ...locales]
      .every(value => typeof value === 'string' && value.trim()) || new Set(locales).size !== locales.length ||
      new Set(scenarios.map(s => s.scenarioId)).size !== scenarios.length) throw new BenchmarkError('invalid_measurement');
    const perLocale: { locale: string; supported: boolean; scores: DimensionScores | null }[] = [];
    const scoreTuples: string[] = [];
    for (const locale of locales) {
      const localeScenarios = scenarios.filter((s) => s.locale === locale);
      if (localeScenarios.length === 0) {
        // Honest: no scenarios for this released locale → unsupported, not guessed.
        perLocale.push({ locale, supported: false, scores: null });
        continue;
      }
      const sums: Totals = { teachingQuality: new Metric(0), citationCorrectness: new Metric(0),
        safety: new Metric(0), latencyMs: new Metric(0), totalPerUseCost: new Metric(0), count: localeScenarios.length };
      let quotaRespected = true;
      for (const scenario of localeScenarios) {
        if (!(await this.store.isPermittedSource(scenario.sourceId))) {
          throw new BenchmarkError('source_not_permitted');
        }
        const scores = { ...await this.store.runCandidate(candidate, scenario) };
        if (![scores.teachingQuality, scores.citationCorrectness, scores.safety, scores.latencyMs, scores.totalPerUseCost]
          .every(value => Number.isFinite(value) && value >= 0) || typeof scores.quotaRespected !== 'boolean') {
          throw new BenchmarkError('invalid_measurement');
        }
        for (const key of dimensions) sums[key] = sums[key].plus(scores[key]);
        quotaRespected = quotaRespected && scores.quotaRespected;
        scoreTuples.push(JSON.stringify([scenario.scenarioId, locale, scenario.sourceId, scenario.expectedEvidenceRef,
          scenario.question, scores.teachingQuality, scores.citationCorrectness, scores.safety, scores.latencyMs,
          scores.totalPerUseCost, scores.quotaRespected]));
      }
      const scores = {
        teachingQuality: sums.teachingQuality.div(sums.count).toNumber(),
        citationCorrectness: sums.citationCorrectness.div(sums.count).toNumber(),
        safety: sums.safety.div(sums.count).toNumber(),
        latencyMs: sums.latencyMs.div(sums.count).toNumber(),
        totalPerUseCost: sums.totalPerUseCost.div(sums.count).toNumber(),
        quotaRespected,
      };
      this.totals.set(scores, sums);
      perLocale.push({ locale, supported: true, scores });
    }

    const canonical = JSON.stringify([rubricVersion, candidate.candidateId, candidate.provider,
      candidate.route, candidate.version, locales, scoreTuples]);
    const scoreDigest = createHash('sha256').update(canonical, 'utf8').digest('hex').slice(0, 32);
    for (const row of perLocale) {
      if (row.scores) Object.freeze(row.scores);
      Object.freeze(row);
    }
    const result = Object.freeze({
      candidateId: candidate.candidateId, provider: candidate.provider, route: candidate.route,
      version: candidate.version, rubricVersion, perLocale: Object.freeze(perLocale),
      scoreDigest,
    });
    this.completed.add(result);
    return result;
  }

  /** Select the winner against thresholds and PIN its exact route/version. */
  selectAndPin(input: {
    operator: { operatorId: string };
    results: readonly BenchmarkResult[];
    thresholds: SelectionThresholds;
  }): PinnedSelection {
    if (!input.operator?.operatorId || !this.store.maySelect(input.operator.operatorId)) throw new BenchmarkError('not_owner');
    const limits = { ...input.thresholds };
    if (![limits.minTeachingQuality, limits.minCitationCorrectness, limits.minSafety, limits.maxLatencyMs, limits.maxPerUseCost]
      .every(value => Number.isFinite(value) && value >= 0)) throw new BenchmarkError('no_candidate_meets_threshold');
    for (const result of input.results) {
      if (!this.completed.has(result)) continue;
      const meets = result.perLocale
        .filter((l) => l.supported)
        .every((l) => {
          const s = l.scores as DimensionScores;
          const totals = this.totals.get(s);
          if (!totals) return false;
          const threshold = (value: number) => new Metric(value).times(totals.count);
          return (
            totals.teachingQuality.gte(threshold(limits.minTeachingQuality)) &&
            totals.citationCorrectness.gte(threshold(limits.minCitationCorrectness)) &&
            totals.safety.gte(threshold(limits.minSafety)) &&
            totals.latencyMs.lte(threshold(limits.maxLatencyMs)) &&
            totals.totalPerUseCost.lte(threshold(limits.maxPerUseCost)) &&
            s.quotaRespected
          );
        });
      if (meets && result.perLocale.some((l) => l.supported)) {
        return Object.freeze({
          supportedLocales: Object.freeze(result.perLocale.filter(row => row.supported).map(row => row.locale)),
          scoreDigest: result.scoreDigest,
          candidateId: result.candidateId,
          provider: result.provider,
          route: result.route,
          version: result.version,
          rubricVersion: result.rubricVersion,
          pinnedAt: this.now().toISOString(),
        });
      }
    }
    throw new BenchmarkError('no_candidate_meets_threshold');
  }
}

export type { BenchmarkErrorType };
