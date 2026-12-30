// LEARN-04 (KAN-70) — the daily-plan domain's typed state seams. The owning
// stores (goals, plans, reviews; catalog eligibility; projection review-due;
// the immutable evidence ledger) implement these at integration; the in-memory
// implementation is contract-true and fails closed.
import type { DailyPlan, LearningGoal, PlanOwner, ScheduledReview } from './daily-plan-types';

interface PlanInputs {
  goals: LearningGoal[];
  goalRevision: number;
  previousVersion: number;
}

export interface PlanStore {
  saveGoal(goal: LearningGoal): Promise<void>;
  goalsFor(owner: PlanOwner): Promise<LearningGoal[]>;
  /** Read the learner's goals and the version for this day in one snapshot. */
  planInputs(owner: PlanOwner, planDate: string): Promise<PlanInputs>;
  /** Compare both revisions and append the next version in one operation. */
  savePlan(plan: DailyPlan, expectedPreviousVersion: number, expectedGoalRevision: number): Promise<{ ok: true } | { ok: false; current: DailyPlan[] }>;
  plansFor(owner: PlanOwner, planDate: string): Promise<DailyPlan[]>;
  saveReview(review: ScheduledReview): Promise<void>;
  reviewsFor(owner: PlanOwner): Promise<ScheduledReview[]>;
}

/** Released-revision eligibility (CONTENT lane integration). */
export interface PlanEligibilityLookup {
  isReleasedRevision(conceptId: string): Promise<boolean>;
}

/** Review-due facts (LEARN-03 projections): only assessed/self-review reasons. */
export interface ReviewDueLookup {
  dueReviews(owner: PlanOwner): Promise<readonly { conceptId: string; reason: string }[]>;
}

/**
 * The immutable evidence ledger, READ-ONLY to the planner. A rebuilding plan
 * must never write here — the integration adapter exposes reads only.
 */
export interface EvidenceLedgerReader {
  /** Canonical byte-form of the learner's evidence (integrity verification). */
  evidenceDigest(owner: PlanOwner): Promise<string>;
}

/** Contract-true in-memory store; tests drive the full domain without a DB. */
export class InMemoryPlanStore implements PlanStore, EvidenceLedgerReader {
  private goals = new Map<string, { revision: number; byId: Map<string, LearningGoal> }>();
  private plans: DailyPlan[] = [];
  private reviews: ScheduledReview[] = [];
  private evidence: string[] = [];

  private goalKey(owner: PlanOwner): string {
    return JSON.stringify([owner.uid, owner.workspaceId]);
  }

  async saveGoal(goal: LearningGoal): Promise<void> {
    const key = this.goalKey(goal.owner);
    const state = this.goals.get(key) ?? { revision: 0, byId: new Map<string, LearningGoal>() };
    state.byId.set(goal.goalId, { ...goal, owner: { ...goal.owner } });
    state.revision++;
    this.goals.set(key, state);
  }

  private goalSnapshot(owner: PlanOwner) {
    const state = this.goals.get(this.goalKey(owner));
    return {
      goalRevision: state?.revision ?? 0,
      goals: Array.from(state?.byId.values() ?? [], (g) => ({ ...g, owner: { ...g.owner } })),
    };
  }

  async goalsFor(owner: PlanOwner): Promise<LearningGoal[]> {
    return this.goalSnapshot(owner).goals;
  }

  private versions(owner: PlanOwner, planDate: string): DailyPlan[] {
    return this.plans.filter((p) => p.owner.uid === owner.uid && p.owner.workspaceId === owner.workspaceId && p.planDate === planDate);
  }

  async planInputs(owner: PlanOwner, planDate: string): Promise<PlanInputs> {
    return { ...this.goalSnapshot(owner), previousVersion: this.versions(owner, planDate).length };
  }

  async savePlan(plan: DailyPlan, expectedPreviousVersion: number, expectedGoalRevision: number): Promise<{ ok: true } | { ok: false; current: DailyPlan[] }> {
    // Never yield between checking these revisions and appending the new plan.
    const count = this.versions(plan.owner, plan.planDate).length;
    const revision = this.goals.get(this.goalKey(plan.owner))?.revision ?? 0;
    if (count !== expectedPreviousVersion || plan.version !== count + 1 || revision !== expectedGoalRevision) {
      return { ok: false, current: await this.plansFor(plan.owner, plan.planDate) };
    }
    this.plans.push({ ...plan, owner: { ...plan.owner }, items: plan.items.map((i) => ({ ...i })) });
    return { ok: true };
  }

  async plansFor(owner: PlanOwner, planDate: string): Promise<DailyPlan[]> {
    return this.versions(owner, planDate)
      .map((p) => ({ ...p, owner: { ...p.owner }, items: p.items.map((i) => ({ ...i })) }));
  }

  async saveReview(review: ScheduledReview): Promise<void> {
    this.reviews.push({ ...review, owner: { ...review.owner } });
  }

  async reviewsFor(owner: PlanOwner): Promise<ScheduledReview[]> {
    return this.reviews
      .filter((r) => r.owner.uid === owner.uid && r.owner.workspaceId === owner.workspaceId)
      .map((r) => ({ ...r, owner: { ...r.owner } }));
  }

  /** The planner appends evidence entries through this test hook only. */
  appendEvidence(entry: string): void {
    this.evidence = [...this.evidence, entry];
  }

  async evidenceDigest(owner: PlanOwner): Promise<string> {
    return this.evidence.filter((e) => e.startsWith(`${owner.uid}|`)).join(';');
  }

  static eligibility(concepts: readonly string[]): PlanEligibilityLookup {
    const released = new Set(concepts);
    return { async isReleasedRevision(conceptId: string) { return released.has(conceptId); } };
  }

  static reviewDue(entries: readonly { conceptId: string; reason: string }[]): ReviewDueLookup {
    return { async dueReviews() { return entries.map((e) => ({ ...e })); } };
  }
}
