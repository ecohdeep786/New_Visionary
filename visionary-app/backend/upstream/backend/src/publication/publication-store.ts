import { PublicationError } from './publication-errors';
import type { PublicationEvent, PublicationEventPage, PublicationHead, PublicationRecord } from './publication-types';

export interface OperationKey { actorUid: string; commandId: string; digest: string }
export interface PublicationWrite {
  key: OperationKey;
  next: PublicationRecord;
  expectedRevision: number | null;
  event: Omit<PublicationEvent, 'seq'>;
  head?: { expectedRevision: number; action: 'replace' | 'withdraw' };
}

export interface PublicationStore {
  getPublication(id: string): Promise<PublicationRecord | null>;
  getHead(nodeKey: string): Promise<PublicationHead>;
  replay(key: OperationKey): Promise<PublicationRecord | null>;
  /** Commit the record, node head, displaced record, audit and immutable replay response together. */
  commit(write: PublicationWrite): Promise<PublicationRecord>;
  listEvents(id: string, cursor?: number, limit?: number): Promise<PublicationEventPage>;
}

function conflict(): never {
  throw new PublicationError('CONCURRENT_REVISION_CONFLICT', 'This edition changed. Read the current revision.');
}

type NodeHead = PublicationHead & { ownerUid: string; workspaceId: string | null };
type Receipt = { digest: string; response: PublicationRecord };

/** Reference transaction implementation used by contract tests. */
export class InMemoryPublicationStore implements PublicationStore {
  private readonly records = new Map<string, PublicationRecord>();
  private readonly active = new Map<string, string>();
  private readonly heads = new Map<string, NodeHead>();
  private readonly receipts = new Map<string, Receipt>();
  private readonly events = new Map<string, PublicationEvent[]>();

  async getPublication(id: string): Promise<PublicationRecord | null> {
    return structuredClone(this.records.get(id) ?? null);
  }

  async getHead(nodeKey: string): Promise<PublicationHead> {
    const head = this.heads.get(nodeKey);
    return { revision: head?.revision ?? 0, publicationId: head?.publicationId ?? null };
  }

  private response(key: OperationKey): PublicationRecord | null {
    const receipt = this.receipts.get(JSON.stringify([key.actorUid, key.commandId]));
    if (!receipt) return null;
    if (receipt.digest !== key.digest) conflict();
    return structuredClone(receipt.response);
  }

  async replay(key: OperationKey): Promise<PublicationRecord | null> { return this.response(key); }

  async commit({ key, next, expectedRevision, event, head }: PublicationWrite): Promise<PublicationRecord> {
    const seen = this.response(key);
    if (seen) return seen;
    const old = this.records.get(next.publicationId);
    if ((old?.revision ?? null) !== expectedRevision || next.revision !== (expectedRevision ?? -1) + 1) conflict();
    const current = this.heads.get(next.nodeKey);
    if (current && (current.ownerUid !== next.ownerUid || current.workspaceId !== next.workspaceId)) {
      throw new PublicationError('AUTHORITY_DENIED', 'This node belongs to another publisher or workspace.');
    }
    const identity = (record: PublicationRecord) => JSON.stringify([record.nodeKey, record.source.provider, record.source.edition, record.source.version]);
    const versionKey = identity(next);
    const activeId = this.active.get(versionKey);
    if (next.state !== 'withdrawn' && activeId && activeId !== next.publicationId) {
      throw new PublicationError('DUPLICATE_PUBLICATION', 'An active review or release already exists for this edition.');
    }
    const generation = current?.revision ?? 0;
    if (head && head.expectedRevision !== generation) conflict();
    if (head?.action === 'withdraw' && current?.publicationId !== next.publicationId) conflict();
    if (head?.action === 'replace' && next.pointer?.revision !== generation + 1) conflict();

    const saved = structuredClone(next);
    const previous = current?.publicationId ? this.records.get(current.publicationId) : null;
    if (head?.action === 'replace' && previous && previous.publicationId !== next.publicationId) {
      this.records.set(previous.publicationId, { ...previous, state: 'withdrawn', revision: previous.revision + 1,
        pointer: null, review: null, updatedAt: event.at });
      this.recordEvent(previous.publicationId, { ...event, type: 'superseded', detail: next.publicationId });
      this.active.delete(identity(previous));
    }
    const publicationId = head ? (head.action === 'replace' ? next.publicationId : null) : current?.publicationId ?? null;
    this.heads.set(next.nodeKey, { ownerUid: next.ownerUid, workspaceId: next.workspaceId, publicationId,
      revision: head ? generation + 1 : generation });
    if (saved.state !== 'withdrawn') this.active.set(versionKey, saved.publicationId);
    else if (activeId === saved.publicationId) this.active.delete(versionKey);
    this.records.set(saved.publicationId, saved);
    this.recordEvent(saved.publicationId, event);
    this.receipts.set(JSON.stringify([key.actorUid, key.commandId]), { digest: key.digest, response: saved });
    return structuredClone(saved);
  }

  async listEvents(id: string, cursor = 0, limit = 50): Promise<PublicationEventPage> {
    const events = this.events.get(id) ?? [];
    const offset = Number.isSafeInteger(cursor) ? Math.max(0, cursor) : 0;
    const size = Number.isSafeInteger(limit) ? Math.min(250, Math.max(1, limit)) : 50;
    const page = events.slice(offset, offset + size);
    return { events: structuredClone(page), nextCursor: offset + size < events.length ? offset + size : null };
  }

  private recordEvent(id: string, event: Omit<PublicationEvent, 'seq'>) {
    const entries = this.events.get(id) ?? [];
    entries.push({ ...event, seq: entries.length + 1 });
    this.events.set(id, entries);
  }
}
