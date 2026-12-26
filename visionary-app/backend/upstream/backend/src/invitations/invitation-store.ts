import { randomUUID } from 'node:crypto';
import { currentAgeAssurance } from '../admission/admission.repository';
import { assertWorkspaceRuntimeIdentity } from '../workspaces/workspace-runtime-identity';
import { assertActiveInstitutionApproval, assertInstitutionReviewer, createInstitutionApproval, INSTITUTION_INVITATION_POLICY, InstitutionApproval } from './institution-approval';
import type { Invitation, PrismaClient, Prisma } from '@prisma/client';
import { digest, InvitationIssue, InvitationPolicyError, InvitationStore, InvitationView, rank, WorkspaceRole, assertId } from './invitation-types';
type Tx = Prisma.TransactionClient;
/** DML-only PostgreSQL owner. Every command locks its workspace before reading
 * mutable invitation/membership state. SQL row locks also fence external changes
 * to the workspace and current issuer/recipient authority until commit. */
export class PostgresInvitationStore implements InvitationStore {
  constructor(private readonly db: PrismaClient, private readonly target: { role: string; schema: string; database: string }, private readonly institutionReviewers: ReadonlySet<string> = new Set(),
    private readonly adultReviewers?: ReadonlySet<string>,
    private readonly administratorProfile?: (uid: string) => Promise<boolean | null>) {}
  private transaction<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
    return this.db.$transaction(async tx => {
      try { await assertWorkspaceRuntimeIdentity(tx, this.target); }
      catch { throw new InvitationPolicyError('unavailable'); }
      return work(tx);
    }, { maxWait: 5000, timeout: 10000 });
  }
  private async workspace(tx: Tx, id: string) {
    const [w] = await tx.$queryRawUnsafe<any[]>('SELECT "id","uid","isPersonal" FROM "workspaces" WHERE "id"=$1 FOR UPDATE', id);
    if (!w || w.isPersonal) throw new InvitationPolicyError('unauthorized');
    if (await tx.deletionTombstone.findFirst({ where: { uid: w.uid, OR: [{ resourceType: 'workspace', resourceId: id }, { resourceType: 'person' }] }, select: { id: true } })) throw new InvitationPolicyError('unauthorized');
    return w;
  }
  private async anchor(tx: Tx, uid: string) {
    // Same UID order as WorkspaceRepository: acquire before workspace locks and
    // retain through outbox allocation/commit. Never upgrade a shared UID lock.
    const rows = await tx.$queryRawUnsafe<any[]>('SELECT "uid" FROM "persons" WHERE "uid"=$1 FOR UPDATE', uid);
    if (!rows.length) throw new InvitationPolicyError('unauthorized');
  }
  private async requireAdult(tx: Tx, uid: string) {
    if (!this.adultReviewers) return;
    const proof = await tx.admissionAssurance.findUnique({ where: { uid } });
    if (!currentAgeAssurance(proof, 'adult', this.adultReviewers, await this.databaseTime(tx)) ||
        await tx.deletionTombstone.findFirst({ where: { uid, resourceType: 'person' }, select: { id: true } })) {
      throw new InvitationPolicyError('unauthorized');
    }
  }
  private async unexpired(tx: Tx, expiresAt: Date, callerTime: Date) {
    // clock_timestamp is current at this statement, unlike transaction-start NOW.
    const [row] = await tx.$queryRawUnsafe<any[]>('SELECT clock_timestamp() AS current');
    const current = new Date(Math.max(row.current.getTime(), callerTime.getTime()));
    if (expiresAt <= current) throw new InvitationPolicyError('expired');
    return current;
  }
  private async member(tx: Tx, workspaceId: string, uid: string, minimum: number) {
    const [m] = await tx.$queryRaw<{ role: string; owner: string }[]>`
      SELECT m."role", w."uid" AS owner
      FROM "workspace_memberships" m JOIN "workspaces" w ON w."id" = m."workspaceId"
      WHERE m."workspaceId" = ${workspaceId} AND m."uid" = ${uid}
        AND NOT EXISTS (
          SELECT 1 FROM "deletion_tombstones" t WHERE t."uid" = m."uid"
            AND (t."resourceType" = 'person' OR
                 (t."resourceType" = 'workspace' AND t."resourceId" = m."workspaceId"))
        )
      FOR SHARE OF m
    `;
    if (!m || rank(m.role) < minimum || (m.role === 'OWNER' && m.owner !== uid)) throw new InvitationPolicyError('unauthorized');
    return m.role as WorkspaceRole;
  }
  private async databaseTime(tx: Tx): Promise<Date> {
    const [row] = await tx.$queryRawUnsafe<{ current: Date }[]>('SELECT clock_timestamp() AS current');
    return row.current;
  }

  private async lockApproval(tx: Tx, workspace: { id: string; uid: string }, approvalId?: string) {
    const ids = approvalId
      ? await tx.$queryRawUnsafe<{ id: string }[]>('SELECT "id" FROM "institution_approvals" WHERE "workspaceId"=$1 AND "id"=$2 FOR UPDATE', workspace.id, approvalId)
      : await tx.$queryRawUnsafe<{ id: string }[]>(`SELECT "id" FROM "institution_approvals"
          WHERE "workspaceId"=$1 AND "administratorUid"=$2 AND "policy"=$3 AND "revokedAt" IS NULL
            AND "approvedAt" <= (clock_timestamp() AT TIME ZONE 'UTC') AND "expiresAt" > (clock_timestamp() AT TIME ZONE 'UTC')
          ORDER BY "approvedAt" DESC, "id" DESC LIMIT 1 FOR UPDATE`, workspace.id, workspace.uid, INSTITUTION_INVITATION_POLICY);
    const row = ids[0] ? await tx.institutionApproval.findUnique({ where: { id: ids[0].id } }) : null;
    const approval: InstitutionApproval | null = row?.policy === INSTITUTION_INVITATION_POLICY ? { ...row, policy: INSTITUTION_INVITATION_POLICY } : null;
    if (!row) throw new InvitationPolicyError('unauthorized');
    await this.member(tx, workspace.id, workspace.uid, 3);
    assertActiveInstitutionApproval(approval, workspace.id, workspace.uid, await this.databaseTime(tx));
    return row;
  }

  async approveInstitution(input: { workspaceId: string; administratorUid: string; reviewerUid: string; evidenceRef: string; expiresAt: Date }) {
    assertInstitutionReviewer(input.reviewerUid, this.institutionReviewers);
    return this.transaction(async tx => {
      await this.anchor(tx, input.administratorUid);
      const workspace = await this.workspace(tx, input.workspaceId);
      await this.member(tx, workspace.id, input.administratorUid, 3);
      const now = await this.databaseTime(tx);
      const approval = createInstitutionApproval(input, workspace.uid, now, this.institutionReviewers);
      const existing = await tx.institutionApproval.findFirst({ where: {
        workspaceId: workspace.id, revokedAt: null, expiresAt: { gt: now },
      }, select: { id: true } });
      if (existing) throw new InvitationPolicyError('conflict');
      const id = 'iap_' + randomUUID().replaceAll('-', '');
      await tx.institutionApproval.create({ data: {
        id, workspaceId: approval.workspaceId, administratorUid: approval.administratorUid, reviewerUid: approval.reviewerUid,
        evidenceRef: approval.evidenceRef, policy: approval.policy, approvedAt: approval.approvedAt, expiresAt: approval.expiresAt,
      }, select: { id: true } });
      await this.audit(tx, workspace.uid, input.reviewerUid, workspace.id, 'institution.approved', 'institutionApproval', id);
      return { approvalId: id, expiresAt: approval.expiresAt };
    });
  }

  async revokeInstitution(reviewerUid: string, workspaceId: string, approvalId: string) {
    assertInstitutionReviewer(reviewerUid, this.institutionReviewers);
    assertId(approvalId);
    return this.transaction(async tx => {
      const owner = await tx.workspace.findUnique({ where: { id: workspaceId }, select: { uid: true } });
      if (!owner) throw new InvitationPolicyError('not_found');
      await this.anchor(tx, owner.uid);
      const workspace = await this.workspace(tx, workspaceId);
      if (workspace.uid !== owner.uid) throw new InvitationPolicyError('conflict');
      if (reviewerUid === workspace.uid) throw new InvitationPolicyError('unauthorized');
      const rows = await tx.$queryRawUnsafe<{ id: string }[]>('SELECT "id" FROM "institution_approvals" WHERE "workspaceId"=$1 AND "id"=$2 FOR UPDATE', workspace.id, approvalId);
      if (!rows.length) throw new InvitationPolicyError('not_found');
      const row = await tx.institutionApproval.findUniqueOrThrow({ where: { id: approvalId } });
      if (row.revokedAt) return { approvalId, revokedAt: row.revokedAt };
      const revokedAt = await this.databaseTime(tx);
      await tx.institutionApproval.update({ where: { id: approvalId }, data: { revokedAt, revokedByUid: reviewerUid } });
      await this.audit(tx, workspace.uid, reviewerUid, workspace.id, 'institution.revoked', 'institutionApproval', approvalId);
      return { approvalId, revokedAt };
    });
  }

  private view(i: any, replay = false, membershipRole?: WorkspaceRole): InvitationView {
    return { id: i.id, workspaceId: i.workspaceId, email: i.email, role: i.role, status: i.status.toLowerCase(),
      issuedAt: i.issuedAt?.toISOString() ?? '', expiresAt: i.expiresAt.toISOString(), acceptedBy: i.acceptedByUid,
      revokedAt: i.revokedAt?.toISOString() ?? null, replay, ...(membershipRole ? { membershipRole } : {}) };
  }
  private audit(tx: Tx, uid: string, actorUid: string, workspaceId: string, operation: string, resourceType: string, resourceId: string) {
    return tx.$executeRaw`INSERT INTO audit_events(id,uid,"workspaceId",operation,"actorType","actorUid","resourceType","resourceId",outcome)
      VALUES (${randomUUID()},${uid},${workspaceId},${operation},'user',${actorUid},${resourceType},${resourceId},'SUCCESS')`;
  }
  private async record(tx: Tx, uid: string, i: Pick<Invitation, 'id' | 'workspaceId' | 'tokenHash' | 'role'>, action: string, result: InvitationView) {
    const key = 'inv-v1-' + digest([action, i.id, uid]);
    const operation = 'invitation.' + action;
    const payloadDigest = digest([action, i.id, uid, i.tokenHash, i.role]);
    await tx.$executeRaw`INSERT INTO command_results(id,uid,"workspaceId","commandId",kind,"payloadDigest",status,"committedAt","resultJson")
      VALUES (${randomUUID()},${uid},${i.workspaceId},${key},${operation},${payloadDigest},'COMMITTED',CURRENT_TIMESTAMP,${JSON.stringify(result)}::jsonb)`;
    await this.audit(tx, uid, uid, i.workspaceId, operation, 'invitation', i.id);
    await tx.$executeRaw`INSERT INTO outbox_events(id,uid,"workspaceId",topic,payload)
      VALUES (${randomUUID()},${uid},${i.workspaceId},${operation},${JSON.stringify({ invitationId: i.id, status: result.status })}::jsonb)`;
  }
  issue(input: InvitationIssue) {
    return this.transaction(async tx => {
      await this.anchor(tx, input.actorUid);
      await this.requireAdult(tx, input.actorUid);
      const workspace = await this.workspace(tx, input.workspaceId);
      await this.member(tx, input.workspaceId, input.actorUid, 2);
      const approval = await this.lockApproval(tx, workspace);
      const [clock] = await tx.$queryRawUnsafe<any[]>('SELECT clock_timestamp() AS current');
      if (input.expiresAt <= clock.current) throw new InvitationPolicyError('expired');
      // Close only genuinely elapsed deliveries, under the same workspace lock.
      // Their tokens/IDs/history remain immutable; reissue creates a fresh row.
      // Equality is literal, including valid '%'/'_' email characters; avoid
      // an ILIKE filter that could interpret delivery text as a wildcard.
      // Prisma DateTime columns are UTC timestamp-without-time-zone. Compare
      // like types explicitly; a timestamptz cast would shift retained expiry
      // according to the connection timezone and close still-valid deliveries.
      const elapsed = await tx.$queryRawUnsafe<any[]>('SELECT * FROM "invitations" WHERE "workspaceId"=$1 AND lower("email")=lower($2) AND "status" IN (\'PENDING\',\'ISSUED\') AND "expiresAt"<=(clock_timestamp() AT TIME ZONE \'UTC\') FOR UPDATE', input.workspaceId, input.email);
      for (const old of elapsed) {
        const expired = await tx.invitation.update({ where: { id: old.id }, data: { status: 'EXPIRED' } });
        await this.record(tx, input.actorUid, expired, 'expired', this.view(expired));
      }
      // A replacement approval never revives an earlier delivery. Retire the
      // older delivery for this address in the same transaction as its reissue.
      const obsolete = await tx.$queryRawUnsafe<{ id: string }[]>(`SELECT "id" FROM "invitations"
        WHERE "workspaceId"=$1 AND lower("email")=lower($2) AND "status" IN ('PENDING','ISSUED')
          AND "institutionApprovalId" IS DISTINCT FROM $3 FOR UPDATE`, input.workspaceId, input.email, approval.id);
      for (const { id } of obsolete) {
        const revoked = await tx.invitation.update({ where: { id }, data: { status: 'REVOKED', revokedAt: await this.databaseTime(tx) } });
        await this.record(tx, input.actorUid, revoked, 'revoked', this.view(revoked));
      }
      const pending = await tx.$queryRawUnsafe<any[]>('SELECT "id" FROM "invitations" WHERE "workspaceId"=$1 AND lower("email")=lower($2) AND "status" IN (\'PENDING\',\'ISSUED\') LIMIT 1', input.workspaceId, input.email);
      if (pending.length) throw new InvitationPolicyError('conflict');
      const i = await tx.invitation.create({ data: { id: input.id, workspaceId: input.workspaceId, email: input.email, institutionApprovalId: approval.id,
        role: input.role, tokenHash: input.tokenHash, status: 'PENDING', issuedAt: clock.current, expiresAt: input.expiresAt } });
      const result = this.view(i);
      await this.record(tx, input.actorUid, i, 'issued', result);
      await this.lockApproval(tx, workspace, approval.id);
      await this.requireAdult(tx, input.actorUid);
      return result;
    });
  }
  private assertRecipientRole(role: WorkspaceRole, administratorProfile: boolean | null | undefined) {
    if (role !== 'ADMIN') return;
    if (administratorProfile === false) throw new InvitationPolicyError('organization_profile_required');
    if (administratorProfile !== true) throw new InvitationPolicyError('unavailable');
  }
  async accept(uid: string, tokenHash: string, verifiedEmail: string, at: Date) {
    // Resolve account authority before taking SQL locks. Apply it only to the
    // actual role after verifying the token, current email and institution.
    const administratorProfile = await this.administratorProfile?.(uid);
    return this.transaction(async tx => {
      // A token cannot create an identity; the canonical UID also fences events.
      await this.anchor(tx, uid);
      await this.requireAdult(tx, uid);
      const found = await tx.invitation.findUnique({ where: { tokenHash } });
      if (!found) throw new InvitationPolicyError('invalid_token');
      const workspace = await this.workspace(tx, found.workspaceId);
      await tx.$queryRawUnsafe('SELECT "id" FROM "invitations" WHERE "id"=$1 FOR UPDATE', found.id);
      const i = await tx.invitation.findUniqueOrThrow({ where: { id: found.id } });
      if (i.workspaceId !== found.workspaceId) throw new InvitationPolicyError('conflict');
      if (i.tokenHash !== tokenHash || !verifiedEmail || i.email.toLowerCase() !== verifiedEmail) throw new InvitationPolicyError('invalid_token');
      if (i.status === 'REVOKED' || i.revokedAt) throw new InvitationPolicyError('revoked');
      if (i.status === 'EXPIRED') throw new InvitationPolicyError('expired');
      if (!['MEMBER', 'ADMIN'].includes(i.role)) throw new InvitationPolicyError('unauthorized');
      if (await tx.deletionTombstone.findFirst({ where: { uid, OR: [{ resourceType: 'workspace', resourceId: i.workspaceId }, { resourceType: 'person' }] }, select: { id: true } })) throw new InvitationPolicyError('unauthorized');
      if (!i.institutionApprovalId) throw new InvitationPolicyError('unauthorized');
      await this.lockApproval(tx, workspace, i.institutionApprovalId);
      if (i.status === 'ACCEPTED') {
        if (i.acceptedByUid !== uid) throw new InvitationPolicyError('already_accepted');
        await this.assertAcceptanceReceipt(tx, uid, i);
        const membershipRole = await this.member(tx, i.workspaceId, uid, 0);
        this.assertRecipientRole(membershipRole, administratorProfile);
        return this.view(i, true, membershipRole);
      }
      if (i.status !== 'PENDING') throw new InvitationPolicyError('conflict');
      if (workspace.uid === uid) throw new InvitationPolicyError('unauthorized');
      // A pending token issued before a completed removal cannot re-create the grant.
      const issuedAt = (i.issuedAt ?? i.createdAt).toISOString();
      const [removal] = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM audit_events
        WHERE uid=${uid} AND "workspaceId"=${workspace.id} AND operation='workspace.membership.revoked'
          AND "resourceType"='membership' AND outcome='SUCCESS'
          AND "createdAt">=(${issuedAt}::timestamptz AT TIME ZONE current_setting('TimeZone'))
        LIMIT 1`;
      if (removal) throw new InvitationPolicyError('revoked');
      await this.unexpired(tx, i.expiresAt, at);
      const issued = await tx.auditEvent.findMany({ where: { workspaceId: i.workspaceId, resourceType: 'invitation', resourceId: i.id, operation: 'invitation.issued', outcome: 'SUCCESS' },
        select: { actorUid: true }, take: 2 });
      if (issued.length !== 1 || !issued[0].actorUid) throw new InvitationPolicyError('unauthorized');
      await this.member(tx, i.workspaceId, issued[0].actorUid, 2);
      const acceptedAt = await this.unexpired(tx, i.expiresAt, at);
      // Invites create membership, never perform a role change or owner transfer.
      const existing = await tx.workspaceMembership.findUnique({ where: { uid_workspaceId: { uid, workspaceId: i.workspaceId } } });
      const membershipRole = existing ? await this.member(tx, i.workspaceId, uid, 0) : i.role;
      this.assertRecipientRole(membershipRole, administratorProfile);
      if (!existing) await tx.workspaceMembership.create({ data: { uid, workspaceId: i.workspaceId, role: i.role, source: 'invitation', sourceVersion: 'v1' } });
      const saved = await tx.invitation.update({ where: { id: i.id }, data: { status: 'ACCEPTED', acceptedAt, acceptedByUid: uid } });
      const result = this.view(saved, false, membershipRole); await this.record(tx, uid, saved, 'accepted', result);
      await this.unexpired(tx, i.expiresAt, at);
      await this.lockApproval(tx, workspace, i.institutionApprovalId);
      await this.requireAdult(tx, uid);
      return result;
    });
  }
  private async assertAcceptanceReceipt(tx: Tx, uid: string, invitation: {
    id: string; workspaceId: string; tokenHash: string; role: string;
  }) {
    const { id, workspaceId, tokenHash, role } = invitation;
    const receipt = await tx.commandResult.findUnique({ where: { commandId: 'inv-v1-' + digest(['accepted', id, uid]) },
      select: { uid: true, workspaceId: true, kind: true, status: true, payloadDigest: true } });
    if (!receipt || receipt.uid !== uid || receipt.workspaceId !== workspaceId || receipt.kind !== 'invitation.accepted' ||
        receipt.status !== 'COMMITTED' || receipt.payloadDigest !== digest(['accepted', id, uid, tokenHash, role])) {
      throw new InvitationPolicyError('conflict');
    }
  }

  async acceptedMembership(uid: string, workspaceId: string, invitationId: string) {
    const administratorProfile = await this.administratorProfile?.(uid);
    return this.transaction(async tx => {
      await this.anchor(tx, uid);
      await this.requireAdult(tx, uid);
      const workspace = await this.workspace(tx, workspaceId);
      const invitation = await tx.invitation.findFirst({ where: {
        id: invitationId, workspaceId, status: 'ACCEPTED', acceptedByUid: uid,
      } });
      if (!invitation?.institutionApprovalId) throw new InvitationPolicyError('not_found');
      if (await tx.deletionTombstone.findFirst({ where: { uid, OR: [{ resourceType: 'workspace', resourceId: workspaceId }, { resourceType: 'person' }] }, select: { id: true } })) {
        throw new InvitationPolicyError('unauthorized');
      }
      await this.lockApproval(tx, workspace, invitation.institutionApprovalId);
      await this.assertAcceptanceReceipt(tx, uid, invitation);
      const role = await this.member(tx, workspaceId, uid, 0);
      this.assertRecipientRole(role, administratorProfile);
      return { workspaceId, role };
    });
  }

  revoke(uid: string, id: string, at: Date, workspaceId?: string) {
    return this.transaction(async tx => {
      await this.anchor(tx, uid);
      if (workspaceId !== undefined) {
        await this.workspace(tx, workspaceId);
        await this.member(tx, workspaceId, uid, 2);
      }
      const found = await tx.invitation.findFirst({ where: { id, workspaceId } });
      if (!found) throw new InvitationPolicyError('not_found');
      if (workspaceId === undefined) {
        await this.workspace(tx, found.workspaceId);
        await this.member(tx, found.workspaceId, uid, 2);
      }
      await tx.$queryRawUnsafe('SELECT "id" FROM "invitations" WHERE "id"=$1 FOR UPDATE', id);
      const i = await tx.invitation.findUniqueOrThrow({ where: { id } });
      if (i.workspaceId !== found.workspaceId) throw new InvitationPolicyError('conflict');
      if (i.status === 'REVOKED') return this.view(i, true);
      if (i.status !== 'PENDING' && i.status !== 'ISSUED') throw new InvitationPolicyError('already_accepted');
      const revokedAt = workspaceId === undefined ? at : await this.databaseTime(tx);
      const saved = await tx.invitation.update({ where: { id }, data: { status: 'REVOKED', revokedAt } });
      const result = this.view(saved); await this.record(tx, uid, saved, 'revoked', result); return result;
    });
  }
  pending(uid: string, workspaceId: string, email: string) {
    return this.transaction(async tx => {
      if (this.adultReviewers) await this.anchor(tx, uid);
      await this.requireAdult(tx, uid);
      const workspace = await this.workspace(tx, workspaceId);
      await this.member(tx, workspaceId, uid, 2);
      const approval = this.adultReviewers ? await this.lockApproval(tx, workspace) : null;
      const [row] = await tx.$queryRawUnsafe<{ id: string }[]>(`SELECT "id" FROM "invitations"
        WHERE "workspaceId"=$1 AND lower("email")=lower($2) AND "status" IN ('PENDING','ISSUED')
          AND ($3::text IS NULL OR "institutionApprovalId"=$3)
          AND "expiresAt">(clock_timestamp() AT TIME ZONE 'UTC')`, workspaceId, email, approval?.id ?? null);
      return { invitationId: row?.id ?? null };
    });
  }
  activePage(uid: string, workspaceId: string, after: string | null) {
    return this.transaction(async tx => {
      await this.anchor(tx, uid);
      await this.requireAdult(tx, uid);
      const workspace = await this.workspace(tx, workspaceId);
      await this.member(tx, workspaceId, uid, 2);
      const approval = await this.lockApproval(tx, workspace);
      // A cursor identifies a row in this institution. It stays usable after
      // that delivery closes, so another session can revoke without losing the page.
      const anchor = after && await tx.invitation.findFirst({
        where: { id: after, workspaceId, institutionApprovalId: approval.id }, select: { createdAt: true },
      });
      if (after && !anchor) throw new InvitationPolicyError('not_found');
      const rows = await tx.invitation.findMany({
        where: { workspaceId, institutionApprovalId: approval.id, role: { in: ['MEMBER', 'ADMIN'] }, status: { in: ['PENDING', 'ISSUED'] },
          expiresAt: { gt: await this.databaseTime(tx) },
          ...(anchor ? { OR: [{ createdAt: { lt: anchor.createdAt } }, { createdAt: anchor.createdAt, id: { gt: after! } }] } : {}) },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], take: 21,
        select: { id: true, email: true, role: true, expiresAt: true },
      });
      return { entries: rows.slice(0, 20).map(row => ({ ...row, expiresAt: row.expiresAt.toISOString() })),
        next: rows.length === 21 ? rows[19].id : null };
    });
  }
  list(uid: string, workspaceId: string) {
    return this.transaction(async tx => { await this.workspace(tx, workspaceId); await this.member(tx, workspaceId, uid, 2);
      return (await tx.invitation.findMany({ where: { workspaceId }, take: 100, orderBy: { id: 'asc' } })).map(i => this.view(i)); });
  }
  track(uid: string, workspaceId: string, id: string) {
    return this.transaction(async tx => { await this.workspace(tx, workspaceId); await this.member(tx, workspaceId, uid, 2);
      if (!await tx.invitation.findFirst({ where: { id, workspaceId } })) throw new InvitationPolicyError('not_found');
      const rows = await tx.auditEvent.findMany({ where: {
        workspaceId, resourceType: 'invitation', resourceId: id, outcome: 'SUCCESS',
        operation: { in: ['invitation.issued', 'invitation.accepted', 'invitation.revoked', 'invitation.expired'] },
      }, take: 100, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: { id: true, operation: true, actorUid: true, createdAt: true } });
      return rows.map(r => ({ id: r.id, invitationId: id, workspaceId, action: r.operation, actorUid: r.actorUid, at: r.createdAt.toISOString() })); });
  }
}
