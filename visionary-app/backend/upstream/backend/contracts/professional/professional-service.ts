import { randomUUID } from 'node:crypto';
// ROLE-05 (KAN-97) — separate professional personal/company records,
// sponsored membership and explicit portfolio/project shares.
//
// Core responsibilities (server-owned; separation enforced; fail closed):
//   1. SEPARATE records: personal and company scopes are strictly separate
//      stores; a company record carrying a personal-learning reference
//      refuses (`personal_learning_forbidden`); reading is owner-only
//      (uniform `not_owner`, no leak).
//   2. SPONSORED membership: a company sponsor (only) grants a member the
//      sponsored tier — the sponsorship grants company benefits ONLY and
//      NEVER personal-learning access (`grantsPersonalLearningAccess` is
//      false by construction).
//   3. EXPLICIT portfolio/project shares: visibility of a personal item to a
//      company exists ONLY through an explicit, purpose-bound, revocable
//      share grant by the item's owner.
//   4. EMPLOYER ACCESS BOUNDARY: the company view of a member returns the
//      member's company records plus explicitly granted items ONLY — personal
//      learning is absent even with an active sponsorship; a company-side
//      personal-learning read refuses (`share_grant_required`).
import type {
  ProfessionalError as ProfessionalErrorType,
  ProOwner,
  ProRecord,
  ShareGrant,
  Sponsorship,
} from './professional-types';
import { ProfessionalError } from './professional-types';
import type { ProfessionalStore } from './professional-lookups';

/** Reference markers that indicate private personal-learning content. */
const PERSONAL_LEARNING_HINTS = ['learning', 'learner', 'mastery', 'session_ref', 'conversation'];

export class ProfessionalService {

  constructor(private readonly store: ProfessionalStore) {}

  private async requireCompanyAffiliation(companyId: string, principal: ProOwner): Promise<void> {
    // SERVER-DERIVED membership: an actor may only act on a company it
    // belongs to (never a caller claim).
    if (!(await this.store.companyRole(companyId, principal))) {
      throw new ProfessionalError('sponsor_only');
    }
  }

  private async requireCompanyPrincipal(companyId: string, principal: ProOwner): Promise<void> {
    // Only the COMPANY-SIDE principal sponsors and views (the employee
    // affiliation above is not enough for company-authority actions).
    if (await this.store.companyRole(companyId, principal) !== 'principal') throw new ProfessionalError('sponsor_only');
  }

  /** Add a PERSONAL professional record (owner scope only). */
  async addPersonalRecord(owner: ProOwner, kind: string, value: string): Promise<ProRecord> {
    if (!kind || !value) throw new ProfessionalError('profile_definition_invalid');
    const record: ProRecord = {
      recordId: `rec_${randomUUID()}`,
      ownerUid: owner.uid,
      workspaceId: owner.workspaceId,
      scope: 'personal',
      companyId: null,
      kind,
      value,
      createdAt: new Date().toISOString(),
    };
    await this.store.saveRecord(record);
    return record;
  }

  /** Add a COMPANY professional record (company scope; no personal-learning refs). */
  async addCompanyRecord(
    owner: ProOwner,
    companyId: string,
    kind: string,
    value: string,
  ): Promise<ProRecord> {
    // Definition validation FIRST (a malformed request is a malformed request
    // regardless of authority), then the company-affiliation authorization.
    if (!companyId || !kind || !value) throw new ProfessionalError('profile_definition_invalid');
    owner = { ...owner };
    await this.requireCompanyAffiliation(companyId, owner);
    const lowered = `${kind} ${value}`.toLowerCase();
    if (PERSONAL_LEARNING_HINTS.some((h) => lowered.includes(h))) {
      throw new ProfessionalError('personal_learning_forbidden');
    }
    const record: ProRecord = {
      recordId: `rec_${randomUUID()}`,
      ownerUid: owner.uid,
      workspaceId: owner.workspaceId,
      scope: 'company',
      companyId,
      kind,
      value,
      createdAt: new Date().toISOString(),
    };
    await this.store.saveRecord(record);
    return record;
  }

  /** Read one record (owner only; uniform denial otherwise). */
  async readRecord(owner: ProOwner, recordId: string): Promise<ProRecord> {
    const { uid, workspaceId } = owner;
    if (!uid?.trim() || !workspaceId?.trim()) throw new ProfessionalError('not_owner');
    const record = await this.store.record(recordId);
    if (!record || record.ownerUid !== uid || record.workspaceId !== workspaceId) {
      throw new ProfessionalError('not_owner');
    }
    return record;
  }

  /** Sponsor a member (company sponsor only; benefits only, never learning). */
  async sponsorMembership(
    sponsor: ProOwner,
    companyId: string,
    memberUid: string,
    tier: string,
  ): Promise<Sponsorship> {
    sponsor = { ...sponsor };
    await this.requireCompanyPrincipal(companyId, sponsor);
    if (!companyId || !memberUid || !tier) throw new ProfessionalError('profile_definition_invalid');
    const sponsorship: Sponsorship = {
      sponsorshipId: `spn_${randomUUID()}`,
      companyId,
      memberUid,
      tier,
      sponsoredBy: sponsor.uid,
      grantsPersonalLearningAccess: false,
    };
    await this.store.saveSponsorship(sponsorship, sponsor);
    return sponsorship;
  }

  /** Explicitly share one portfolio/project item to one company (owner only). */
  async shareToCompany(
    owner: ProOwner,
    companyId: string,
    itemType: 'portfolio' | 'project',
    itemRef: string,
    purpose: string,
  ): Promise<ShareGrant> {
    if (!['project', 'portfolio'].includes(itemType) ||
      ![companyId, itemRef, purpose].every(value => typeof value === 'string' && value.trim())) {
      throw new ProfessionalError('profile_definition_invalid');
    }
    const { uid, workspaceId } = owner;
    const actual = await this.store.itemOwner(itemType, itemRef);
    if (!actual || actual.uid !== uid || actual.workspaceId !== workspaceId) throw new ProfessionalError('not_owner');
    const share: ShareGrant = {
      shareId: `shr_${randomUUID()}`,
      ownerUid: uid,
      workspaceId,
      companyId,
      itemType,
      itemRef,
      purpose,
      revoked: false,
    };
    await this.store.saveShare(share, actual.revision);
    return share;
  }

  /** Revoke one share (owner only). */
  async revokeShare(owner: ProOwner, shareId: string): Promise<void> {
    owner = { ...owner };
    const share = await this.store.share(shareId);
    if (!share || share.ownerUid !== owner.uid || share.workspaceId !== owner.workspaceId) throw new ProfessionalError('not_owner');
    await this.store.saveShare({ ...share, revoked: true });
  }

  /**
   * The company view of one member: company-scope records + explicitly
   * granted items ONLY. Personal learning is structurally absent.
   */
  async companyView(companyPrincipal: ProOwner, companyId: string, memberUid: string) {
    companyPrincipal = { ...companyPrincipal };
    await this.requireCompanyPrincipal(companyId, companyPrincipal);
    const companyRecords = (await this.store.records(memberUid, 'company')).filter(
      (r) => r.companyId === companyId,
    );
    const grants = await this.store.activeShares(companyId, memberUid, companyPrincipal);
    return {
      memberUid,
      companyRecords,
      sharedItems: grants.map((g) => ({ itemType: g.itemType, itemRef: g.itemRef, purpose: g.purpose })),
      // The boundary made explicit: personal learning is NEVER in this view.
      personalLearningCount: 0,
    };
  }

  /** A company-side personal-learning read always refuses. */
  async readPersonalLearningAsCompany(): Promise<never> {
    throw new ProfessionalError('share_grant_required');
  }
}

export type { ProfessionalErrorType };
