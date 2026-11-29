import { createHash, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { hasText, PublicationAuthority } from './publication-evidence';
import { PublicationError } from './publication-errors';
import type { OperationKey, PublicationStore, PublicationWrite } from './publication-store';
import type { PointerCommand, PublicationCommand, PublicationEventType, PublicationRecord, PublicationScope } from './publication-types';

function digest(value: unknown): string {
  const ordered = (_key: string, item: unknown) => item && typeof item === 'object' && !Array.isArray(item)
    ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) : item;
  return createHash('sha256').update(JSON.stringify(value, ordered)).digest('hex');
}
function deny(): never { throw new PublicationError('AUTHORITY_DENIED', 'Permission for this edition is required.'); }
function invalid(): never { throw new PublicationError('INVALID_TRANSITION', 'The current review state does not allow this change.'); }
function stale(): never { throw new PublicationError('CONCURRENT_REVISION_CONFLICT', 'Read the current edition before continuing.'); }
function revision(n: number): boolean { return Number.isSafeInteger(n) && n >= 0; }
function key(actorUid: string, commandId: string, payload: unknown): OperationKey {
  if (!hasText(actorUid)) deny();
  if (!hasText(commandId) || commandId.length > 128) throw new PublicationError('MALFORMED_IDENTITY', 'A command ID of up to 128 characters is required.');
  return { actorUid, commandId, digest: digest(payload) };
}

type Change = 'submit' | 'approve' | 'reject' | 'release' | 'withdraw' | 'restore';
const events: Record<Change, PublicationEventType> = { submit: 'submitted_for_review', approve: 'review_approved',
  reject: 'review_rejected', release: 'released', withdraw: 'withdrawn', restore: 'restored' };

function timestamp(value: string): boolean {
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time).toISOString() === value;
}

function targetDigest(record: PublicationRecord, generation: number) {
  return digest([record.nodeKey, record.source, record.jobId, record.ownerUid, record.workspaceId, generation, record.evidence]);
}

export async function readPublicationPointer(store: Pick<PublicationStore, 'getHead' | 'getPublication'>,
  authority: PublicationAuthority, nodeKey: string, uid: string) {
  if (!hasText(uid)) deny();
  const head = await store.getHead(nodeKey);
  const record = head.publicationId && await store.getPublication(head.publicationId);
  if (!record || record.state !== 'released' || record.nodeKey !== nodeKey || !record.pointer || !record.evidence
    || !record.review || !hasText(record.review.reviewerUid) || record.review.reviewerUid === record.ownerUid || record.rejection
    || !timestamp(record.review.decidedAt) || !timestamp(record.pointer.releasedAt) || record.review.decidedAt > record.pointer.releasedAt
    || record.pointer.nodeKey !== nodeKey || !isDeepStrictEqual(record.pointer.source, record.source)
    || record.pointer.revision !== head.revision || record.pointer.targetDigest !== targetDigest(record, head.revision)) {
    throw new PublicationError('PUB_NOT_RELEASED', 'This edition is unavailable.');
  }
  if (await authority.access.learnerAllowed(uid, record) !== true) deny();
  if (!isDeepStrictEqual(await authority.evidence(record, false, record.evidence.catalogLineage), record.evidence)) stale();
  if (await authority.learnerAllowed(uid, record) !== true) deny();
  const current = await store.getHead(nodeKey);
  if (current.revision !== head.revision || current.publicationId !== head.publicationId) stale();
  return record.pointer;
}

export class PublicationService {
  constructor(private readonly store: PublicationStore, private readonly authority: PublicationAuthority,
    private readonly clock: () => Date = () => new Date()) {}

  async createDraft(requesterUid: string, commandId: string, input: PublicationScope): Promise<PublicationRecord> {
    const { ownerUid, workspaceId, nodeKey, jobId } = input;
    if (!hasText(ownerUid) || requesterUid !== ownerUid) deny();
    const source = { provider: input.source?.provider, edition: input.source?.edition, version: input.source?.version };
    if (![nodeKey, jobId, ...Object.values(source)].every(hasText) || !(workspaceId === null || hasText(workspaceId))) {
      throw new PublicationError('MALFORMED_IDENTITY', 'A complete edition, node, ingestion job and workspace scope are required.');
    }
    const scope = { ownerUid, workspaceId, nodeKey, jobId, source };
    const operation = key(requesterUid, commandId, ['create', scope]);
    const seen = await this.store.replay(operation);
    if (seen) return seen;
    const evidence = await this.authority.evidence(scope, true);
    const at = this.clock().toISOString();
    const next: PublicationRecord = { ...scope, publicationId: 'pub_' + randomUUID(), revision: 0, state: 'draft',
      review: null, rejection: null, pointer: null, evidence, createdAt: at, updatedAt: at };
    return this.store.commit({ key: operation, next, expectedRevision: null,
      event: { actorUid: requesterUid, type: 'created', at, detail: jobId } });
  }

  submitDraft(id: string, uid: string, command: PublicationCommand) { return this.change('submit', id, uid, command); }
  approve(id: string, uid: string, command: PublicationCommand, note: string) { return this.change('approve', id, uid, command, note); }
  reject(id: string, uid: string, command: PublicationCommand, note: string) { return this.change('reject', id, uid, command, note); }
  release(id: string, uid: string, command: PointerCommand) { return this.change('release', id, uid, command); }
  withdraw(id: string, uid: string, command: PointerCommand) { return this.change('withdraw', id, uid, command); }
  restore(id: string, uid: string, command: PublicationCommand) { return this.change('restore', id, uid, command); }

  private async change(action: Change, id: string, uid: string, command: PublicationCommand & Partial<PointerCommand>, note = '') {
    command = { ...command };
    const old = await this.mustGet(id);
    const reviewing = action === 'approve' || action === 'reject';
    if (!hasText(uid)) deny();
    if (reviewing) {
      if (uid === old.ownerUid) throw new PublicationError('SELF_APPROVAL_DENIED', 'A separate assigned reviewer is required.');
      if (await this.authority.access.reviewerAssigned(uid, old) !== true) deny();
    } else if (old.ownerUid !== uid) deny();
    const movesHead = action === 'release' || action === 'withdraw';
    if (!command || !revision(command.expectedRevision) || (movesHead && !revision(command.expectedHeadRevision!))) stale();
    if (typeof note !== 'string' || note.length > 2000) throw new PublicationError('MALFORMED_IDENTITY', 'Review notes may contain up to 2000 characters.');
    const operation = key(uid, command.commandId, [action, id, command.expectedRevision, movesHead ? command.expectedHeadRevision : null, note]);
    const seen = await this.store.replay(operation);
    if (seen) return seen;
    if (old.revision !== command.expectedRevision) stale();
    const resubmitting = old.state === 'in_review' && old.rejection !== null;
    if ((action === 'submit' && old.state !== 'draft' && !resubmitting) || (action === 'restore' && old.state !== 'withdrawn')
      || (action === 'withdraw' && old.state !== 'released') || ((reviewing || action === 'release') && old.state !== 'in_review')) invalid();
    if (action === 'release') {
      if (!old.review || old.rejection) invalid();
      if (await this.authority.access.reviewerAssigned(old.review.reviewerUid, old) !== true) deny();
      if (await this.authority.catalogReleased(old) !== true) deny();
    }
    const at = this.clock().toISOString();
    const next = { ...old, revision: old.revision + 1, updatedAt: at };
    // Withdrawal and rejection must remain available after source permission is revoked.
    if (action !== 'withdraw' && action !== 'reject') {
      const current = await this.authority.evidence(old, action === 'restore' || action === 'submit');
      if (action === 'restore' || action === 'submit') next.evidence = current;
      else if (!isDeepStrictEqual(current, old.evidence)) stale();
    }
    let head: PublicationWrite['head'];
    switch (action) {
      case 'submit':
      case 'restore':
        next.state = 'in_review'; next.review = null; next.rejection = null;
        break;
      case 'approve':
        next.review = { reviewerUid: uid, decidedAt: at, note }; next.rejection = null;
        break;
      case 'reject':
        next.review = null; next.rejection = { reviewerUid: uid, decidedAt: at, note };
        break;
      case 'release': {
        const generation = command.expectedHeadRevision! + 1;
        next.state = 'released';
        next.pointer = { nodeKey: old.nodeKey, source: { ...old.source }, revision: generation, releasedAt: at,
          targetDigest: targetDigest(old, generation) };
        head = { expectedRevision: command.expectedHeadRevision!, action: 'replace' };
        break;
      }
      case 'withdraw':
        next.state = 'withdrawn'; next.pointer = null; next.review = null;
        head = { expectedRevision: command.expectedHeadRevision!, action: 'withdraw' };
        break;
    }
    const reviewerUid = reviewing ? uid : action === 'release' ? old.review?.reviewerUid : undefined;
    if (reviewerUid && await this.authority.access.reviewerAssigned(reviewerUid, old) !== true) deny();
    return this.store.commit({ key: operation, expectedRevision: old.revision, next, head,
      event: { at, type: events[action], actorUid: uid, detail: reviewing ? note : old.jobId } });
  }

  async readPointer(nodeKey: string, uid: string) {
    return readPublicationPointer(this.store, this.authority, nodeKey, uid);
  }

  async getRecord(id: string, uid: string) {
    const record = await this.mustGet(id);
    if (!hasText(uid) || uid !== record.ownerUid) deny();
    return record;
  }

  async getHead(id: string, uid: string) { return this.store.getHead((await this.getRecord(id, uid)).nodeKey); }

  async listEvents(id: string, uid: string, cursor?: number, limit?: number) {
    await this.getRecord(id, uid);
    return this.store.listEvents(id, cursor, limit);
  }

  private async mustGet(id: string): Promise<PublicationRecord> {
    const record = await this.store.getPublication(id);
    if (!record) throw new PublicationError('PUBLICATION_NOT_FOUND', 'Unknown publication.');
    return record;
  }
}
