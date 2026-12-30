import { randomUUID } from 'node:crypto';
import type { Prisma, PrismaClient } from '@prisma/client';
import type { UsageStore } from './usage-reservation-lookups';
import { requireCount, UsageError, type UsageOwner, type UsageLedgerEntry, type UsageReservation } from './usage-reservation-types';

type Tx = Prisma.TransactionClient;
type Budget = { available: bigint; revision: bigint; enabled: boolean };
type Receipt = { run_id: string; reservation_id: string; amount: bigint; created_at: Date; used: bigint | null };

function subject({ uid, workspaceId }: UsageOwner): UsageOwner {
  if (typeof uid !== 'string' || !uid.trim() || uid.length > 128 ||
      typeof workspaceId !== 'string' || !workspaceId.trim() || workspaceId.length > 160) throw new UsageError('not_owner');
  return { uid, workspaceId };
}

// Only the authorized service may supply the account, workspace, run and
// measurement. This store neither issues entitlements nor starts provider work.
export class PostgresUsageStore implements UsageStore {
  constructor(private readonly db: PrismaClient) {}

  // Independent workers serialize on the same budget, then read the receipts
  // in a new statement. No remote call or provider retry holds this lock.
  private async lock(tx: Tx, { uid, workspaceId }: UsageOwner) {
    const [budget] = await tx.$queryRaw<Budget[]>`
      SELECT available, revision, enabled FROM ai_usage_budgets
      WHERE uid=${uid} AND workspace_id=${workspaceId} FOR UPDATE`;
    return budget;
  }

  private async receipt(tx: Tx, { uid, workspaceId }: UsageOwner, run: string | null, reservation: string | null) {
    const [row] = await tx.$queryRaw<Receipt[]>`
      SELECT h.run_id, h.reservation_id, h.amount, h.created_at, s.amount AS used
      FROM ai_usage_events h LEFT JOIN ai_usage_events s
        ON s.uid=h.uid AND s.workspace_id=h.workspace_id AND s.reservation_id=h.reservation_id
        AND s.run_id=h.run_id AND s.kind='settled'
      WHERE h.uid=${uid} AND h.workspace_id=${workspaceId} AND h.kind='reserved'
        AND (h.run_id=${run}::text OR h.reservation_id=${reservation}::text)`;
    return row;
  }

  private async append(tx: Tx, owner: UsageOwner, budget: Budget, runId: string, reservationId: string,
    kind: UsageLedgerEntry['kind'], amount: number) {
    budget.revision++;
    const [event] = await tx.$queryRaw<{ created_at: Date }[]>`
      INSERT INTO ai_usage_events (id, uid, workspace_id, position, run_id, reservation_id, kind, amount)
      VALUES (${'uln_' + randomUUID()}, ${owner.uid}, ${owner.workspaceId}, ${budget.revision},
        ${runId}, ${reservationId}, ${kind}, ${BigInt(amount)}) RETURNING created_at`;
    return event.created_at.toISOString();
  }

  private async commit(tx: Tx, { uid, workspaceId }: UsageOwner, budget: Budget) {
    const writes = await tx.$executeRaw`UPDATE ai_usage_budgets
      SET available=${budget.available}, revision=${budget.revision}
      WHERE uid=${uid} AND workspace_id=${workspaceId}`;
    if (writes !== 1) throw new UsageError('run_conflict');
  }

  async reserve(scope: UsageOwner, runId: string, amount: number): Promise<UsageReservation> {
    const owner = subject(scope);
    requireCount(amount, 1);
    if (typeof runId !== 'string' || !runId.trim() || runId.length > 160) throw new UsageError('run_conflict');
    return this.db.$transaction(async tx => {
      const budget = await this.lock(tx, owner);
      if (!budget?.enabled) throw new UsageError('insufficient_quota');
      const prior = await this.receipt(tx, owner, runId, null);
      if (prior) {
        if (prior.amount !== BigInt(amount)) throw new UsageError('run_conflict');
        return { reservationId: prior.reservation_id, owner, reservedTokens: amount, createdAt: prior.created_at.toISOString(),
          status: prior.used === null ? 'reserved' : 'settled', settledUsedTokens: prior.used === null ? null : Number(prior.used) };
      }
      if (budget.available < BigInt(amount)) throw new UsageError('insufficient_quota');
      const reservationId = 'res_' + randomUUID();
      budget.available -= BigInt(amount);
      const createdAt = await this.append(tx, owner, budget, runId, reservationId, 'reserved', amount);
      await this.commit(tx, owner, budget);
      return { reservationId, owner, reservedTokens: amount, createdAt, status: 'reserved', settledUsedTokens: null };
    });
  }

  // Unknown provider outcomes retain the hold. A definitive cancellation
  // before dispatch may settle at zero. Disabling a budget stops new work
  // without preventing reconciliation of its earlier reservations.
  async settle(scope: UsageOwner, reservationId: string, used: number): ReturnType<UsageStore['settle']> {
    const owner = subject(scope);
    requireCount(used);
    if (typeof reservationId !== 'string' || !reservationId || reservationId.length > 160)
      return { ok: false, reason: 'unknown_reservation' };
    return this.db.$transaction(async tx => {
      const budget = await this.lock(tx, owner);
      const prior = budget && await this.receipt(tx, owner, null, reservationId);
      // Do not disclose whether another workspace owns this reference.
      if (!prior) return { ok: false, reason: 'unknown_reservation' } as const;
      if (BigInt(used) > prior.amount) throw new UsageError('bound_exceeded');
      if (prior.used !== null)
        return { outcome: 'duplicate', usedTokens: Number(prior.used), releasedTokens: 0 } as const;
      const releasedTokens = Number(prior.amount) - used;
      await this.append(tx, owner, budget, prior.run_id, reservationId, 'settled', used);
      if (releasedTokens) {
        await this.append(tx, owner, budget, prior.run_id, reservationId, 'released', releasedTokens);
        budget.available += BigInt(releasedTokens);
      }
      await this.commit(tx, owner, budget);
      return { outcome: 'settled', usedTokens: used, releasedTokens } as const;
    });
  }

  async ledgerFor(scope: UsageOwner): Promise<UsageLedgerEntry[]> {
    const owner = subject(scope);
    const rows = await this.db.$queryRaw<Array<{ id: string; reservation_id: string; amount: bigint;
      kind: UsageLedgerEntry['kind']; created_at: Date }>>`
      SELECT id, reservation_id, kind, amount, created_at FROM ai_usage_events
      WHERE uid=${owner.uid} AND workspace_id=${owner.workspaceId} ORDER BY position`;
    return rows.map(row => ({ owner: { ...owner }, entryId: row.id, reservationId: row.reservation_id,
      kind: row.kind, amountTokens: Number(row.amount), at: row.created_at.toISOString() }));
  }
}
