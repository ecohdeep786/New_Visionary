// AI-07 (KAN-89). Every state transition is a single store operation.
// Supply the same server-issued run ID when retrying a timed-out reservation.
// An unkeyed request starts a new run. A replay is never a new execution grant.
import { randomUUID } from 'node:crypto';
import type { UsageBounds, UsageError as UsageErrorType, UsageOwner, UsageReservation } from './usage-reservation-types';
import { UsageError, requireCount } from './usage-reservation-types';
import type { UsageStore } from './usage-reservation-lookups';

export class UsageReservationService {
  constructor(
    private readonly store: UsageStore,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async reserve({ uid, workspaceId }: UsageOwner, requestedTokens: number, bounds: UsageBounds, runId: string = randomUUID()): Promise<UsageReservation> {
    const { maxTokens, maxToolLoops, maxAttempts } = bounds;
    requireCount(maxTokens);
    requireCount(maxToolLoops);
    // No attempt can consume a hold when dispatch is disabled.
    requireCount(maxAttempts, 1);
    requireCount(requestedTokens, 1);
    if (requestedTokens > maxTokens) throw new UsageError('bound_exceeded');
    return this.store.reserve({ uid, workspaceId }, runId, requestedTokens, this.now().toISOString());
  }

  ensureWithinBound(kind: 'toolLoop' | 'attempt', usedCount: number, bounds: UsageBounds): void {
    if (kind !== 'toolLoop' && kind !== 'attempt') throw new UsageError('bound_exceeded');
    const cap = kind === 'toolLoop' ? bounds.maxToolLoops : bounds.maxAttempts;
    requireCount(cap);
    requireCount(usedCount);
    if (usedCount >= cap) throw new UsageError('bound_exceeded');
  }

  async settle({ uid, workspaceId }: UsageOwner, reservationId: string, measuredUsedTokens: number) {
    requireCount(measuredUsedTokens);
    return this.store.settle({ uid, workspaceId }, reservationId, measuredUsedTokens, this.now().toISOString());
  }
}

export type { UsageErrorType };
