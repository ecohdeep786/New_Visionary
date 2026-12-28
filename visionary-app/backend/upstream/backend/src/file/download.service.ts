// FILE-03 — private download/export gateway and revocation service.
//
// Delivery model (reviewed residual validity):
//   - AUTHENTICATED GATEWAY grants: every `read` re-checks that the grant is
//     ACTIVE, owned by the acting uid and inside its lease. `revoke` flips the
//     grant to REVOKED; the very next read is refused. There is NO residual
//     window on the gateway channel — this is the path to use wherever
//     immediate revocation is required.
//   - SIGNED LINKS: a one-shot/time-bounded link with an explicit expiry. Its
//     residual validity is documented and bounded: bytes already delivered to a
//     device are NOT recalled, and the link is consumable only until its
//     expiry or revocation, whichever comes first. Signed links are qualified
//     for offline-use leases and convenience delivery, never for content that
//     must stop propagating instantly.
//   - Only READY immutable generations (FILE-01 READY + FILE-02 manifest) are
//     deliverable; quarantine, REJECTED and CANCELLED objects are refused.
//     Ownership is server-authoritative: a non-owner cannot read, revoke or
//     expire another uid's grant/export. Revocation never changes retained
//     learner records and never promises removal of already-delivered bytes.
import { randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import type { DownloadChannel, DownloadGrant, DownloadPolicy, ExportRecord } from './download-types';
import { DEFAULT_DOWNLOAD_POLICY, GATEWAY_UNLIMITED_READS } from './download-types';
import type { DownloadStore, ExportWriteResult, GrantWriteResult } from './download-store';

export class DownloadPolicyError extends Error {
  constructor(public readonly code: 'unauthorized' | 'not_found' | 'not_ready' | 'revoked' | 'expired' | 'used' | 'out_of_bounds' | 'state_conflict' | 'link_not_found' | 'link_revoked' | 'link_expired' | 'link_used') {
    super(code);
  }
}

/** A READY immutable generation the gateway may deliver. */
export interface DeliverableObject {
  objectId: string;
  generation: number;
  digest: string;
  size: number;
  type: string;
  bytes: Uint8Array;
}

/**
 * Resolves a READY immutable generation for delivery. At FILE cutover this maps
 * onto the FILE-01 READY bytes (verified + scanned) and the FILE-02 manifest
 * row; the enabler injects an in-memory resolver so behavior is reproduced
 * without a live object store.
 */
export type DeliveryPin = Pick<DeliverableObject,'objectId'|'generation'|'digest'|'size'|'type'>;

type ExportCommit<T> = (consentIds: string[], tx?: Prisma.TransactionClient) => Promise<T>;
export interface ExportResolver extends ObjectResolver {
  withExportAccess<T>(uid: string, files: readonly Pick<DeliveryPin, 'objectId' | 'generation'>[],
    commit: ExportCommit<T>, tx?: Prisma.TransactionClient): Promise<T>;
}

export interface ObjectResolver {
  commitDelivery?(ownerUid:string,pins:readonly DeliveryPin[],ref:{kind:'download'|'export';id:string},
    write:(tx:Prisma.TransactionClient)=>Promise<void>, confirm?:(tx:Prisma.TransactionClient)=>Promise<void>):Promise<void>;
  /** Returns the READY generation owned by `ownerUid`, or throws `not_ready`/`unauthorized`. */
  requireReady(ownerUid: string, objectId: string, generation: number): Promise<DeliverableObject>;
}

async function persistDelivery(store:DownloadStore,resolver:ObjectResolver,uid:string,pins:readonly DeliveryPin[],
  ref:{kind:'download'|'export';id:string},write:(writer:Pick<DownloadStore,'insert'|'insertExport'>)=>Promise<void>,
  confirm?:(tx?:Prisma.TransactionClient)=>Promise<void>) {
  if (!resolver.commitDelivery) {
    if (ref.kind === 'export' && store.deliveryWriter) throw new DownloadPolicyError('state_conflict');
    await confirm?.();
    return write(store);
  }
  if (!store.deliveryWriter) throw new DownloadPolicyError('state_conflict');
  const writer = store.deliveryWriter.bind(store);
  return resolver.commitDelivery(uid,pins,ref,tx=>write(writer(tx)),confirm);
}

export interface IssueGrantOptions {
  ownerUid: string;
  objectId: string;
  generation: number;
  channel: DownloadChannel;
  /** Overrides the policy default lease for this grant. */
  leaseMs?: number;
  /** Overrides the policy default read budget (signed links: usually 1). */
  maxReads?: number;
}

export interface ReadResult {
  bytes: Uint8Array;
  type: string;
  digest: string;
  size: number;
  /** Largest slice actually delivered on this read (for gateway reads that may paginate). */
  deliveredBytes: number;
}

const nowIso = () => new Date().toISOString();
const plusMs = (ms: number) => new Date(Date.now() + ms).toISOString();

function assertPinned(object: DeliverableObject, expected: Pick<DeliverableObject, 'objectId' | 'generation' | 'digest' | 'size' | 'type'>) {
  if (object.objectId !== expected.objectId || object.generation !== expected.generation ||
      object.digest !== expected.digest || object.size !== expected.size ||
      object.type !== expected.type || !Number.isSafeInteger(object.size) || object.size < 0 ||
      object.bytes.byteLength !== expected.size) {
    throw new DownloadPolicyError('not_ready');
  }
}

function writeError(result: Extract<GrantWriteResult | ExportWriteResult, { ok: false }>) {
  return new DownloadPolicyError(result.reason === 'conflict' ? 'state_conflict' : result.reason);
}

function randomToken(): string {
  const bytes = new Uint8Array(24);
  globalThis.crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export class DownloadGateway {
  constructor(
    private readonly store: DownloadStore,
    private readonly resolver: ObjectResolver,
    private readonly policy: DownloadPolicy = DEFAULT_DOWNLOAD_POLICY,
  ) {}

  /** Issue a grant. The target generation must be READY + owned. */
  async issueGrant(opts: IssueGrantOptions): Promise<DownloadGrant> {
    if (opts.channel !== 'gateway' && opts.channel !== 'signed_link') throw new DownloadPolicyError('state_conflict');
    const maxLease = opts.channel === 'signed_link' ? this.policy.signedLinkTtlMs : this.policy.gatewayLeaseMs;
    const readLimit = Math.min(opts.channel === 'signed_link' ? this.policy.signedLinkMaxReads : GATEWAY_UNLIMITED_READS, GATEWAY_UNLIMITED_READS);
    const leaseMs = opts.leaseMs ?? maxLease;
    const maxReads = opts.maxReads ?? readLimit;
    if (!Number.isSafeInteger(leaseMs) || leaseMs < 1 || leaseMs > maxLease ||
        !Number.isSafeInteger(maxReads) || maxReads < 1 || maxReads > readLimit) {
      throw new DownloadPolicyError('out_of_bounds');
    }
    const object = await this.resolver.requireReady(opts.ownerUid, opts.objectId, opts.generation);
    assertPinned(object, {...object,objectId:opts.objectId,generation:opts.generation});
    if (object.size > this.policy.maxDeliverableBytes) throw new DownloadPolicyError('out_of_bounds');
    const grant: DownloadGrant = {
      id: `dl_${randomUUID()}`,
      ownerUid: opts.ownerUid,
      objectId: object.objectId,
      generation: object.generation,
      digest: object.digest,
      size: object.size,
      type: object.type,
      channel: opts.channel,
      state: 'ACTIVE',
      expiresAt: plusMs(leaseMs),
      token: opts.channel === 'signed_link' ? randomToken() : null,
      remainingReads: maxReads,
      revokedAt: null,
      lastReadAt: null,
      bytesDelivered: 0,
      createdAt: nowIso(),
    };
    await persistDelivery(this.store,this.resolver,grant.ownerUid,[grant],{kind:'download',id:grant.id},writer=>writer.insert(grant));
    return grant;
  }

  /**
   * Gateway read — the immediate-revocation path. The grant is re-checked on
   * every call: ACTIVE, owned, unexpired, within its read budget. A revoked
   * grant refuses the very next read.
   */
  async read(grantId: string, ownerUid: string, maxBytes = this.policy.maxDeliverableBytes): Promise<ReadResult> {
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > this.policy.maxDeliverableBytes) {
      throw new DownloadPolicyError('out_of_bounds');
    }
    const grant = await this.requireReadable(grantId, ownerUid);
    const object = await this.resolver.requireReady(ownerUid, grant.objectId, grant.generation);
    assertPinned(object, grant);
    const delivered = Math.min(object.bytes.byteLength, maxBytes);
    const res = await this.store.consumeGrant(grantId, ownerUid, delivered);
    if (res.ok === false) throw writeError(res);
    return { bytes: object.bytes.slice(0, delivered), type: object.type, digest: object.digest, size: object.size, deliveredBytes: delivered };
  }

  /** Immediate revocation of a gateway grant — subsequent reads are refused. */
  async revoke(grantId: string, ownerUid: string): Promise<DownloadGrant> {
    const grant = await this.store.grant(grantId);
    if (!grant) throw new DownloadPolicyError('not_found');
    if (grant.ownerUid !== ownerUid) throw new DownloadPolicyError('unauthorized');
    const res = await this.store.updateGrant(grantId, ownerUid, { state: 'REVOKED', revokedAt: nowIso() });
    if (res.ok === false) throw writeError(res);
    return res.grant;
  }

  /**
   * Issue a signed link. Residual validity is documented: the link stays
   * consumable until expiry or revocation (whichever is earlier) but bytes
   * already delivered to a device are NOT recalled, and a single-use link is
   * consumed by its first read.
   */
  async issueSignedLink(opts: { ownerUid: string; objectId: string; generation: number; ttlMs?: number; maxReads?: number }): Promise<{ grant: DownloadGrant; signedLink: { token: string; expiresAt: string } }> {
    const grant = await this.issueGrant({ ownerUid: opts.ownerUid, objectId: opts.objectId, generation: opts.generation, channel: 'signed_link', leaseMs: opts.ttlMs, maxReads: opts.maxReads });
    return { grant, signedLink: { token: grant.token!, expiresAt: grant.expiresAt } };
  }

  /** Consume a signed link by token. Single-use links are USED after the first read. */
  async readSignedLink(token: string, ownerUid: string): Promise<ReadResult> {
    const grant = await this.store.grantTokens(ownerUid);
    const match = grant.find((g) => g.token === token);
    if (!match) throw new DownloadPolicyError('link_not_found');
    if (match.state === 'REVOKED') throw new DownloadPolicyError('link_revoked');
    if (match.state === 'USED') throw new DownloadPolicyError('link_used');
    if (match.state !== 'ACTIVE') throw new DownloadPolicyError('link_expired');
    if (match.expiresAt <= nowIso()) throw new DownloadPolicyError('link_expired');
    try {
      return await this.read(match.id, ownerUid);
    } catch (error) {
      if (error instanceof DownloadPolicyError &&
          (error.code === 'revoked' || error.code === 'used' || error.code === 'expired')) {
        throw new DownloadPolicyError(`link_${error.code}`);
      }
      throw error;
    }
  }

  /** Mark ACTIVE gateway grants past their expiry as EXPIRED. */
  async expire(now = nowIso()): Promise<number> {
    const expired = await this.store.activeExpired(now);
    let count = 0;
    for (const g of expired) {
      const res = await this.store.updateGrant(g.id, g.ownerUid, { state: 'EXPIRED' }, true);
      if (res.ok) count += 1;
    }
    return count;
  }

  private async requireReadable(grantId: string, ownerUid: string): Promise<DownloadGrant> {
    const grant = await this.store.grant(grantId);
    if (!grant) throw new DownloadPolicyError('not_found');
    if (grant.ownerUid !== ownerUid) throw new DownloadPolicyError('unauthorized');
    if (grant.state === 'REVOKED' || grant.revokedAt) throw new DownloadPolicyError('revoked');
    if (grant.state === 'USED') throw new DownloadPolicyError('used');
    if (grant.state !== 'ACTIVE') throw new DownloadPolicyError('expired');
    if (grant.expiresAt <= nowIso()) throw new DownloadPolicyError('expired');
    if (grant.remainingReads <= 0) throw new DownloadPolicyError('used');
    return grant;
  }

}

export class ExportService {
  constructor(
    private readonly store: DownloadStore,
    private readonly resolver: ExportResolver,
    private readonly policy: DownloadPolicy = DEFAULT_DOWNLOAD_POLICY,
  ) {}

  private assertExportSize(objects: Array<{size:number}>): void {
    let total=0;
    for(const object of objects) {
      if(!Number.isSafeInteger(object.size) || object.size<0) throw new DownloadPolicyError('not_ready');
      total+=object.size;
      if(!Number.isSafeInteger(total) || total>this.policy.maxDeliverableBytes) throw new DownloadPolicyError('out_of_bounds');
    }
  }

  /**
   * Create a bounded, owner-scoped export of READY immutable generations.
   * Every member is resolved (READY + owned) at creation — an export never
   * silently drops a member that stopped being deliverable.
   */
  async createExport(opts: { ownerUid: string; objects: Array<{ objectId: string; generation: number }> }): Promise<ExportRecord> {
    if (opts.objects.length === 0) throw new DownloadPolicyError('out_of_bounds');
    if (opts.objects.length > this.policy.maxExportObjects) throw new DownloadPolicyError('out_of_bounds');
    if (this.store.deliveryWriter && !this.resolver.commitDelivery) throw new DownloadPolicyError('state_conflict');
    const { ownerUid } = opts;
    const files = opts.objects.map(({ objectId, generation }) => ({ objectId, generation }));
    const consentIds = await this.resolver.withExportAccess(ownerUid, files, async ids => ids);
    const pinned: ExportRecord['objects'] = [];
    for (const [index, o] of files.entries()) {
      if (index) await this.resolver.withExportAccess(ownerUid, files, async current => {
        if (current.length !== consentIds.length || current.some((id, i) => id !== consentIds[i]))
          throw new DownloadPolicyError('unauthorized');
      });
      const obj = await this.resolver.requireReady(ownerUid, o.objectId, o.generation);
      assertPinned(obj,{...obj,objectId:o.objectId,generation:o.generation});
      pinned.push({
        objectId: obj.objectId, generation: obj.generation, digest: obj.digest, size: obj.size,
        type: obj.type, consentId: consentIds[index],
      });
      this.assertExportSize(pinned);
    }
    const record: ExportRecord = {
      id: `exp_${randomUUID()}`,
      ownerUid,
      objects: pinned,
      state: 'ACTIVE',
      expiresAt: plusMs(this.policy.exportLeaseMs),
      createdAt: nowIso(),
      deliveredBytes: 0,
    };
    await persistDelivery(this.store, this.resolver, ownerUid, pinned, {kind: 'export', id: record.id},
      writer => writer.insertExport(record),
      tx => this.withPinnedAccess(record.ownerUid, record.objects, async () => {}, tx));
    return record;
  }

  private withPinnedAccess<T>(uid: string, files: ExportRecord['objects'],
    commit: (tx?: Prisma.TransactionClient) => Promise<T>, tx?: Prisma.TransactionClient) {
    return this.resolver.withExportAccess(uid, files, async (ids, active) => {
      if (!!this.store.deliveryWriter !== !!active || (tx && active !== tx))
        throw new DownloadPolicyError('state_conflict');
      if (ids.length !== files.length || files.some((file, i) => !file.consentId || file.consentId !== ids[i]))
        throw new DownloadPolicyError('unauthorized');
      return commit(active);
    }, tx);
  }

  /** Read an export through the same gateway discipline (immediate revocation). */
  async readExport(exportId: string, ownerUid: string, onMember?: (member: DeliverableObject) => Promise<void> | void): Promise<{ members: DeliverableObject[]; deliveredBytes: number }> {
    const record = await this.requireActiveExport(exportId, ownerUid);
    if (!record.objects.length || record.objects.length>this.policy.maxExportObjects) throw new DownloadPolicyError('out_of_bounds');
    this.assertExportSize(record.objects);
    await this.withPinnedAccess(ownerUid, record.objects, async () => {});
    const account = (files: ExportRecord['objects'], count: number) =>
      this.withPinnedAccess(ownerUid, files, async tx => {
        const writer = tx ? this.store.deliveryWriter!(tx) : this.store;
        const result = await writer.recordExportDelivery(exportId, ownerUid, count);
        if (result.ok === false) throw writeError(result);
      });
    const members: DeliverableObject[] = [];
    let bytes = 0;
    for (const o of record.objects) {
      if (members.length) {
        await this.requireActiveExport(exportId, ownerUid);
        await this.withPinnedAccess(ownerUid, record.objects, async () => {});
      }
      const obj = await this.resolver.requireReady(ownerUid, o.objectId, o.generation);
      assertPinned(obj, o);
      bytes += obj.bytes.byteLength;
      members.push(obj);
      if (onMember) {
        await account(record.objects, obj.bytes.byteLength);
        await onMember(obj);
      }
    }
    await account(record.objects, onMember ? 0 : bytes);
    return { members, deliveredBytes: bytes };
  }

  private async requireActiveExport(exportId: string, ownerUid: string) {
    const record = await this.store.exportById(exportId);
    if (!record) throw new DownloadPolicyError('not_found');
    if (record.ownerUid !== ownerUid) throw new DownloadPolicyError('unauthorized');
    if (record.state === 'REVOKED') throw new DownloadPolicyError('revoked');
    if (record.state !== 'ACTIVE') throw new DownloadPolicyError('expired');
    if (record.expiresAt <= nowIso()) throw new DownloadPolicyError('expired');
    return record;
  }

  /** Immediate export revocation — subsequent reads of the export are refused. */
  async revokeExport(exportId: string, ownerUid: string): Promise<ExportRecord> {
    const record = await this.store.exportById(exportId);
    if (!record) throw new DownloadPolicyError('not_found');
    if (record.ownerUid !== ownerUid) throw new DownloadPolicyError('unauthorized');
    const res = await this.store.updateExport(exportId, ownerUid, { state: 'REVOKED' });
    if (res.ok === false) throw writeError(res);
    return res.record;
  }

  /** Mark ACTIVE exports past their lease as EXPIRED. */
  async expireExports(now = nowIso()): Promise<number> {
    const expired = await this.store.exportedExpired(now);
    let count = 0;
    for (const e of expired) {
      const res = await this.store.updateExport(e.id, e.ownerUid, { state: 'EXPIRED' }, true);
      if (res.ok) count += 1;
    }
    return count;
  }

}
