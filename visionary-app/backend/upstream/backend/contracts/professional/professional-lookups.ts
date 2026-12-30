// ROLE-05 (KAN-97) — the professional domain's typed state seams.
import type { ProOwner, ProRecord, ShareGrant, Sponsorship } from './professional-types';
import { ProfessionalError } from './professional-types';

type ItemOwnership = ProOwner & { revision: number };

export interface ProfessionalStore {
  saveRecord(record: ProRecord): Promise<void>;
  record(recordId: string): Promise<ProRecord | undefined>;
  records(ownerUid: string, scope: RecordScopeOf): Promise<ProRecord[]>;
  /** Check the sponsoring principal in the same transaction as the write. */
  saveSponsorship(s: Sponsorship, principal: ProOwner): Promise<void>;
  sponsorship(companyId: string, memberUid: string): Promise<Sponsorship | undefined>;
  /** New grants must still match the ownership revision read by the requester. */
  saveShare(share: ShareGrant, ownershipRevision?: number): Promise<void>;
  share(shareId: string): Promise<ShareGrant | undefined>;
  /** Return current grants only, checking the principal and item owners in the same read. */
  activeShares(companyId: string, memberUid: string, principal: ProOwner): Promise<ShareGrant[]>;

  /** SERVER-DERIVED company membership (the enforcement source: a company-side
   * principal may only act on the company it belongs to). */
  companyRole(companyId: string, actor: ProOwner): Promise<'member' | 'principal' | undefined>;
  itemOwner(type: ShareGrant['itemType'], ref: string): Promise<ItemOwnership | undefined>;
}

type RecordScopeOf = 'personal' | 'company';

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** Contract-true in-memory store; every seam fails closed. */
export class InMemoryProfessionalStore implements ProfessionalStore {
  private companyMembers = new Map<string, 'member' | 'principal'>();
  private items = new Map<string, ItemOwnership>();
  private recordList = new Map<string, ProRecord>();
  private sponsorships = new Map<string, Sponsorship>();
  private shareList = new Map<string, ShareGrant>();

  async companyRole(companyId: string, actor: ProOwner) {
    return this.companyMembers.get(JSON.stringify([companyId, actor.uid, actor.workspaceId]));
  }
  async recordCompanyMember(companyId: string, uid: string, workspaceId: string, role: 'member' | 'principal' = 'member') {
    this.companyMembers.set(JSON.stringify([companyId, uid, workspaceId]), role);
  }
  async itemOwner(type: ShareGrant['itemType'], ref: string): Promise<ItemOwnership | undefined> {
    const actor = this.items.get(JSON.stringify([type, ref]));
    return actor ? { ...actor } : undefined;
  }
  /** Test fixture for the private portfolio or project owner store. */
  setItemOwner(type: ShareGrant['itemType'], ref: string, owner: ProOwner): void {
    const key = JSON.stringify([type, ref]);
    const previous = this.items.get(key);
    if (previous && previous.uid === owner.uid && previous.workspaceId === owner.workspaceId) return;
    this.items.set(key, { ...owner, revision: (previous?.revision ?? 0) + 1 });
    for (const grant of this.shareList.values()) {
      if (grant.itemType === type && grant.itemRef === ref &&
          (grant.ownerUid !== owner.uid || grant.workspaceId !== owner.workspaceId)) grant.revoked = true;
    }
  }
  async saveRecord(record: ProRecord): Promise<void> {
    this.recordList.set(record.recordId, clone(record));
  }

  async record(recordId: string): Promise<ProRecord | undefined> {
    const found = this.recordList.get(recordId);
    return found ? clone(found) : undefined;
  }

  async records(ownerUid: string, scope: RecordScopeOf): Promise<ProRecord[]> {
    return [...this.recordList.values()]
      .filter((r) => r.ownerUid === ownerUid && r.scope === scope)
      .map(clone);
  }

  async saveSponsorship(s: Sponsorship, principal: ProOwner): Promise<void> {
    const key = JSON.stringify([s.companyId, principal.uid, principal.workspaceId]);
    if (principal.uid !== s.sponsoredBy || this.companyMembers.get(key) !== 'principal') {
      throw new ProfessionalError('sponsor_only');
    }
    this.sponsorships.set(JSON.stringify([s.companyId, s.memberUid]), clone(s));
  }

  async sponsorship(companyId: string, memberUid: string): Promise<Sponsorship | undefined> {
    const found = this.sponsorships.get(JSON.stringify([companyId, memberUid]));
    return found ? clone(found) : undefined;
  }

  private currentOwner(share: ShareGrant): boolean {
    const owner = this.items.get(JSON.stringify([share.itemType, share.itemRef]));
    return Boolean(owner && owner.uid === share.ownerUid && owner.workspaceId === share.workspaceId);
  }

  async saveShare(share: ShareGrant, ownershipRevision?: number): Promise<void> {
    const owner = this.items.get(JSON.stringify([share.itemType, share.itemRef]));
    if (!share.revoked && (!owner || owner.revision !== ownershipRevision || !this.currentOwner(share))) {
      throw new ProfessionalError('not_owner');
    }
    this.shareList.set(share.shareId, clone(share));
  }

  async share(shareId: string): Promise<ShareGrant | undefined> {
    const found = this.shareList.get(shareId);
    return found ? clone(found) : undefined;
  }

  async activeShares(companyId: string, memberUid: string, principal: ProOwner): Promise<ShareGrant[]> {
    if (this.companyMembers.get(JSON.stringify([companyId, principal.uid, principal.workspaceId])) !== 'principal') {
      throw new ProfessionalError('sponsor_only');
    }
    return [...this.shareList.values()]
      .filter(s => s.companyId === companyId && s.ownerUid === memberUid && !s.revoked && this.currentOwner(s))
      .map(clone);
  }
}

export type { ProOwner };
