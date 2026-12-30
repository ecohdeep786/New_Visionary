import { randomUUID } from 'node:crypto';
// ROLE-06 (KAN-98) — organization membership/invitations/roles, approved
// curriculum delivery/publication, settings permissions and scoped audited
// administrative actions.
//
// Core responsibilities (server-owned; role-aware; audited; fail closed):
//   1. createOrg (owner recorded) → inviteMember (ADMIN only; learner-bound
//      invite with opaque code, role and expiry) → joinByInvite (exact
//      invitee, valid unexpired unrevoked code — uniform no-leak refusal;
//      duplicate joins idempotent).
//   2. ROLE checks per operation: admin-only actions refuse members
//      (`not_org_admin`); curriculum delivery requires CURRENT membership
//      (`not_org_member`); unknown org denies uniformly (`not_owner`).
//   3. APPROVED curriculum publication: publishing refuses an unapproved
//      item (`curriculum_not_approved`); approval records a named approver;
//      a published item is versioned and immutable (edits are a new
//      version); members read published curriculum only.
//   4. SETTINGS permissions: settings updates are admin-only
//      (`settings_admin_required`).
//   5. SCOPED AUDITED administrative actions: every admin action appends an
//      append-only audit entry (actor, action, target, org scope) as part of
//      the action — the audit log is admin-readable only.
import type {
  AuditEntry,
  CurriculumItem,
  OrgError as OrgErrorType,
  OrgInvite,
  OrgMembership,
  OrgOwner,
  OrgRole,
} from './organization-types';
import { OrgError } from './organization-types';
import type { OrganizationStore, OrganizationTransaction } from './organization-lookups';

export interface OrgSettings {
  settings: Record<string, string>;
}

export class OrganizationService {

  constructor(
    private readonly store: OrganizationStore,
    private readonly now: () => Date = () => new Date(),
  ) {}

  private async audit(tx: OrganizationTransaction, orgId: string, actor: OrgOwner, action: string, target: string) {
    await tx.appendAudit({
      auditId: 'aud_' + randomUUID(), orgId, workspaceId: actor.workspaceId, actorUid: actor.uid,
      action, target, at: this.now().toISOString(),
    });
  }

  /** Resolve the authenticated actor before waiting for the store. */
  private asAdmin<T>(actor: OrgOwner, orgId: string, work: (tx: OrganizationTransaction, admin: OrgOwner) => Promise<T>) {
    const admin = { ...actor };
    return this.store.transaction(async tx => {
      const current = await tx.membership(orgId, admin.uid);
      if (!current || current.workspaceId !== admin.workspaceId) throw new OrgError('not_owner');
      if (current.role !== 'admin' && current.role !== 'owner') throw new OrgError('not_org_admin');
      return work(tx, admin);
    });
  }

  async createOrg(owner: OrgOwner, name: string): Promise<{ orgId: string }> {
    const actor = { uid: owner.uid, workspaceId: owner.workspaceId };
    if (!name?.trim() || !actor.uid?.trim() || !actor.workspaceId?.trim()) throw new OrgError('org_definition_invalid');
    const orgId = 'org_' + randomUUID();
    return this.store.transaction(async tx => {
      await tx.saveMembership({ orgId, ...actor, role: 'owner', joinedAt: this.now().toISOString() });
      await this.audit(tx, orgId, actor, 'org_created', orgId);
      return { orgId };
    });
  }

  async inviteMember(admin: OrgOwner, orgId: string, inviteeUid: string, role: OrgRole, ttlMs: number): Promise<OrgInvite> {
    return this.asAdmin(admin, orgId, async (tx, actor) => {
      const expires = new Date(this.now().getTime() + ttlMs);
      if (!inviteeUid?.trim() || !assignable(role) || !Number.isSafeInteger(ttlMs) ||
        ttlMs <= 0 || !Number.isFinite(expires.getTime())) throw new OrgError('org_definition_invalid');
      const invite: OrgInvite = {
        inviteId: 'oinv_' + randomUUID(), orgId, workspaceId: actor.workspaceId, inviteeUid, role,
        code: 'join_' + randomUUID(), expiresAt: expires.toISOString(), status: 'pending',
      };
      await tx.saveInvite(invite);
      await this.audit(tx, orgId, actor, 'member_invited', inviteeUid + ':' + role);
      return invite;
    });
  }

  async revokeInvite(admin: OrgOwner, orgId: string, inviteId: string) {
    return this.asAdmin(admin, orgId, async (tx, actor) => {
      const invite = await tx.invite(inviteId);
      if (!invite || invite.orgId !== orgId || invite.workspaceId !== actor.workspaceId || invite.status !== 'pending') {
        throw new OrgError('invite_invalid');
      }
      await tx.saveInvite({ ...invite, status: 'revoked' });
      await this.audit(tx, orgId, actor, 'invite_revoked', inviteId);
    });
  }

  async joinByInvite(joiner: OrgOwner, code: string): Promise<OrgMembership> {
    const { uid, workspaceId } = joiner;
    return this.store.transaction(async tx => {
      const invite = (await tx.invitesByCode(code)).find(i => i.inviteeUid === uid && i.workspaceId === workspaceId);
      if (!invite || !assignable(invite.role)) throw new OrgError('invite_invalid');
      if (invite.status === 'revoked') throw new OrgError('invite_revoked');
      const now = this.now();
      if (!(now.getTime() < Date.parse(invite.expiresAt))) throw new OrgError('invite_expired');
      const orgId = invite.orgId;
      const current = await tx.membership(orgId, uid);
      if (current && current.workspaceId !== workspaceId) throw new OrgError('invite_invalid');
      if (invite.status === 'accepted' && current) return current;
      if (invite.status !== 'pending' || current) throw new OrgError('invite_invalid');
      const membership: OrgMembership = { orgId, workspaceId, uid, role: invite.role, joinedAt: now.toISOString() };
      await tx.saveMembership(membership);
      await tx.saveInvite({ ...invite, status: 'accepted' });
      await this.audit(tx, orgId, { uid, workspaceId }, 'member_joined', invite.inviteId);
      return membership;
    });
  }

  async changeRole(admin: OrgOwner, orgId: string, memberUid: string, role: OrgRole): Promise<OrgMembership> {
    return this.asAdmin(admin, orgId, async (tx, actor) => {
      if (!assignable(role)) throw new OrgError('org_definition_invalid');
      const membership = await tx.membership(orgId, memberUid);
      if (!membership || membership.workspaceId !== actor.workspaceId || membership.role === 'owner') {
        throw new OrgError('not_org_member');
      }
      const updated = { ...membership, role };
      await tx.saveMembership(updated);
      await this.audit(tx, orgId, actor, 'role_changed', memberUid + ':' + role);
      return updated;
    });
  }

  async updateSettings(admin: OrgOwner, orgId: string, settings: Record<string, string>): Promise<void> {
    const patch = { ...settings };
    return this.asAdmin(admin, orgId, async (tx, actor) => {
      if (!Object.keys(patch).length || Object.entries(patch).some(([key, value]) => !key.trim() || typeof value !== 'string')) {
        throw new OrgError('org_definition_invalid');
      }
      await tx.saveSettings(orgId, { ...await tx.settings(orgId), ...patch });
      await this.audit(tx, orgId, actor, 'settings_updated', Object.keys(patch).sort().join(','));
    });
  }

  async getSettings(admin: OrgOwner, orgId: string) {
    return this.asAdmin(admin, orgId, tx => tx.settings(orgId));
  }

  async defineCurriculum(admin: OrgOwner, orgId: string, title: string, contentRef: string): Promise<CurriculumItem> {
    return this.asAdmin(admin, orgId, async (tx, actor) => {
      if (!title?.trim() || !contentRef?.trim()) throw new OrgError('org_definition_invalid');
      const curriculumId = curriculumIdOf(orgId, title);
      const version = (await tx.latestCurriculumVersion(orgId, curriculumId)) + 1;
      const item: CurriculumItem = {
        curriculumId, orgId, version, title, contentRef, approved: false, approvedBy: null, published: false,
      };
      await tx.saveCurriculum(item);
      await this.audit(tx, orgId, actor, 'curriculum_defined', curriculumId + '@' + version);
      return item;
    });
  }

  async approveCurriculum(admin: OrgOwner, orgId: string, curriculumId: string, version: number): Promise<CurriculumItem> {
    return this.asAdmin(admin, orgId, async (tx, actor) => {
      const item = await tx.curriculum(curriculumId, version);
      if (!item || item.orgId !== orgId) throw new OrgError('org_definition_invalid');
      if (item.published || item.approved) throw new OrgError('curriculum_not_approved');
      const updated = { ...item, approved: true, approvedBy: actor.uid };
      await tx.saveCurriculum(updated);
      await this.audit(tx, orgId, actor, 'curriculum_approved', curriculumId + '@' + version);
      return updated;
    });
  }

  async publishCurriculum(admin: OrgOwner, orgId: string, curriculumId: string, version: number): Promise<CurriculumItem> {
    return this.asAdmin(admin, orgId, async (tx, actor) => {
      const item = await tx.curriculum(curriculumId, version);
      if (!item || item.orgId !== orgId) throw new OrgError('org_definition_invalid');
      if (!item.approved || !item.approvedBy) throw new OrgError('curriculum_not_approved');
      if (item.published) return item;
      const published = { ...item, published: true };
      await tx.saveCurriculum(published);
      await this.audit(tx, orgId, actor, 'curriculum_published', curriculumId + '@' + version);
      return published;
    });
  }

  async readCurriculum(member: OrgOwner, orgId: string, curriculumId: string, version: number): Promise<CurriculumItem> {
    const { uid, workspaceId } = member;
    return this.store.transaction(async tx => {
      const membership = await tx.membership(orgId, uid);
      if (!membership || membership.workspaceId !== workspaceId) throw new OrgError('not_org_member');
      const item = await tx.curriculum(curriculumId, version);
      if (!item?.published || !item.approved || !item.approvedBy || item.orgId !== orgId) throw new OrgError('not_org_member');
      return item;
    });
  }

  async getAuditLog(admin: OrgOwner, orgId: string): Promise<AuditEntry[]> {
    return this.asAdmin(admin, orgId, tx => tx.auditLog(orgId));
  }
}

function assignable(role: OrgRole) {
  return role === 'admin' || role === 'member';
}

function curriculumIdOf(orgId: string, title: string): string {
  return `cur_${orgId}_${title.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 24)}`;
}

export type { OrgErrorType };
