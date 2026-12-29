// AI-09. Policy lookup and admission must share the same atomic operation.
import type { MlRunCaller } from './ml-resilience-types';
import { ResilienceError } from './ml-resilience-types';

export interface ResilienceStore {
  policyActive(caller: MlRunCaller): Promise<boolean>;
  /** Reserve one slot or throw with a retry delay. Recheck the grant at commit. */
  consumeSlot(caller: MlRunCaller): Promise<void>;
}

export interface ProviderBudget {
  windowMs: number;
  aggregate: number;
  perLearner: number;
}

type WindowState = { start: number; used: number; learners: Map<string, number> };

function scope(caller: MlRunCaller): string {
  const values = [caller?.uid, caller?.workspaceId, caller?.egressId];
  if (!values.every(value => typeof value === 'string' && value.length <= 256 && value.trim())) {
    throw new ResilienceError('policy_revoked');
  }
  return JSON.stringify(values);
}

/** Offline reference for the trusted grant owner. A shared adapter must use
 * server time and serialize grant checks and both counters across replicas. */
export class InMemoryResilienceStore implements ResilienceStore {
  private readonly policies = new Set<string>();
  private readonly windows = new Map<string, WindowState>();
  private readonly budget: ProviderBudget;

  constructor(budget: ProviderBudget, private readonly now: () => number = Date.now) {
    const { windowMs, aggregate, perLearner } = budget;
    if (![windowMs, aggregate, perLearner].every(n => Number.isSafeInteger(n) && n > 0) ||
        perLearner >= aggregate) throw new RangeError('Invalid shared window budget');
    this.budget = { windowMs, aggregate, perLearner };
  }

  setPolicyActive(caller: MlRunCaller, active: boolean): void {
    if (active === true) this.policies.add(scope(caller));
    else this.policies.delete(scope(caller));
  }

  async policyActive(caller: MlRunCaller): Promise<boolean> {
    return this.policies.has(scope(caller));
  }

  async consumeSlot(caller: MlRunCaller): Promise<void> {
    const { uid, workspaceId, egressId } = caller ?? {};
    const { windowMs, aggregate, perLearner } = this.budget;
    const time = this.now();
    if (!this.policies.has(scope({ uid, workspaceId, egressId }))) throw new ResilienceError('policy_revoked');
    if (!Number.isSafeInteger(time) || time < 0) throw new ResilienceError('egress_window_exhausted');
    // One current window per egress. Switching workspace cannot reset the UID cap.
    const start = time - time % windowMs;
    let window = this.windows.get(egressId);
    if (!window || window.start < start) {
      window = { start, used: 0, learners: new Map() };
      this.windows.set(egressId, window);
    }
    const used = window.learners.get(uid) ?? 0;
    if (start < window.start || window.used >= aggregate || used >= perLearner) {
      throw new ResilienceError('egress_window_exhausted', window.start - time + windowMs);
    }
    // No await between the permission check and both charges.
    window.learners.set(uid, used + 1);
    window.used++;
  }

  usedInWindow(egressId: string): number {
    return this.windows.get(egressId)?.used ?? 0;
  }
}
