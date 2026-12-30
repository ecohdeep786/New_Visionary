// AI-07 (KAN-89). A durable adapter must commit the balance, run mapping,
// reservation and measured ledger together, including the concurrent replay path.
import { randomUUID } from 'node:crypto';
import type { UsageLedgerEntry, UsageOwner, UsageReservation } from './usage-reservation-types';
import { UsageError, requireCount } from './usage-reservation-types';

type Settlement =
  | { outcome: 'settled' | 'duplicate'; usedTokens: number; releasedTokens: number }
  | { ok: false; reason: 'not_owner' | 'unknown_reservation' };

export interface UsageStore {
  reserve(owner: UsageOwner, runId: string, amount: number, at: string): Promise<UsageReservation>;
  settle(owner: UsageOwner, reservationId: string, used: number, at: string): Promise<Settlement>;
  ledgerFor(owner: UsageOwner): Promise<UsageLedgerEntry[]>;
}

function scope({ uid, workspaceId }: UsageOwner): string {
  if (typeof uid !== 'string' || !uid.trim() || uid.length > 128 ||
      typeof workspaceId !== 'string' || !workspaceId.trim() || workspaceId.length > 160) {
    throw new UsageError('not_owner');
  }
  return JSON.stringify([uid, workspaceId]);
}

function entry(reservation: UsageReservation, kind: UsageLedgerEntry['kind'], amountTokens: number, at: string): UsageLedgerEntry {
  return {
    entryId: 'uln_' + randomUUID(), reservationId: reservation.reservationId,
    owner: { ...reservation.owner }, kind, amountTokens, at,
  };
}

function snapshot(r: UsageReservation): UsageReservation {
  return { ...r, owner: { ...r.owner } };
}

/** In-process contract. Prepare receipts before the synchronous commit, with no await inside. */
export class InMemoryUsageStore implements UsageStore {
  private readonly balances = new Map<string, number>();
  private readonly reservations = new Map<string, UsageReservation>();
  private readonly runs = new Map<string, string>();
  private readonly ledger: UsageLedgerEntry[] = [];

  seedQuota(owner: UsageOwner, tokens: number): void {
    requireCount(tokens);
    this.balances.set(scope(owner), tokens);
  }

  async reserve({ uid, workspaceId }: UsageOwner, runId: string, amount: number, at: string): Promise<UsageReservation> {
    const owner = { uid, workspaceId };
    const key = scope(owner);
    requireCount(amount, 1);
    if (typeof runId !== 'string' || !runId.trim() || runId.length > 160) throw new UsageError('run_conflict');
    const run = JSON.stringify([key, runId]);
    const previous = this.runs.get(run);
    if (previous !== undefined) {
      const saved = this.reservations.get(previous);
      if (!saved || saved.reservedTokens !== amount) throw new UsageError('run_conflict');
      return snapshot(saved);
    }
    const balance = this.balances.get(key) ?? 0;
    if (balance < amount) throw new UsageError('insufficient_quota');

    const reservation: UsageReservation = {
      reservationId: 'res_' + randomUUID(), owner,
      reservedTokens: amount, status: 'reserved', settledUsedTokens: null, createdAt: at,
    };
    const receipt = entry(reservation, 'reserved', amount, at);
    this.balances.set(key, balance - amount);
    this.reservations.set(reservation.reservationId, reservation);
    this.runs.set(run, reservation.reservationId);
    this.ledger.push(receipt);
    return snapshot(reservation);
  }

  async settle(owner: UsageOwner, reservationId: string, used: number, at: string): Promise<Settlement> {
    const key = scope(owner);
    const reservation = this.reservations.get(reservationId);
    if (!reservation) return { ok: false, reason: 'unknown_reservation' };
    if (scope(reservation.owner) !== key) return { ok: false, reason: 'not_owner' };
    requireCount(used);
    if (used > reservation.reservedTokens) throw new UsageError('bound_exceeded');
    if (reservation.settledUsedTokens !== null) {
      return { outcome: 'duplicate', usedTokens: reservation.settledUsedTokens, releasedTokens: 0 };
    }

    const released = reservation.reservedTokens - used;
    const balance = (this.balances.get(key) ?? 0) + released;
    requireCount(balance);
    const receipts = [entry(reservation, 'settled', used, at)];
    if (released > 0) receipts.push(entry(reservation, 'released', released, at));

    this.balances.set(key, balance);
    this.reservations.set(reservationId, { ...reservation, status: 'settled', settledUsedTokens: used });
    this.ledger.push(...receipts);
    return { outcome: 'settled', usedTokens: used, releasedTokens: released };
  }

  async ledgerFor(owner: UsageOwner): Promise<UsageLedgerEntry[]> {
    const key = scope(owner);
    return this.ledger.filter(e => scope(e.owner) === key).map(e => ({ ...e, owner: { ...e.owner } }));
  }

  balanceOf(owner: UsageOwner): number {
    return this.balances.get(scope(owner)) ?? 0;
  }
}
