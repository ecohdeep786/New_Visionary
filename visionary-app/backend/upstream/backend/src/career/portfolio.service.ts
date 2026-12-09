import { ConflictException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash, randomUUID } from 'node:crypto';
import { FirebaseAdminService } from '../auth/firebase/firebase-admin.service';
import { CareerDatabase, careerWorkspaceAuthority } from './career-database';
import { CareerService, ownedGoal, touchGoal } from './career.service';
import { careerEnvelope, careerUnavailable, portfolioUnavailable, type CareerActor, type GoalDraft, type ProjectPin, type revokeCommand, type shareCommand } from './career-contract';

type Snapshot = Awaited<ReturnType<CareerService['pinnedProject']>>;
type SharedVersion = { id: string; projectId: string; revision: number; createdAt: Date; revokedAt: Date | null; title: string };
const snapshotDigest = ({ title, body, savedAt, files }: Snapshot) =>
  createHash('sha256').update(JSON.stringify([title, body, savedAt, files.map(file => [file.path, file.text])])).digest('hex');
const pinChanged = () => new ConflictException({ code: 'portfolio_pin_changed', message: 'Preview the currently selected saved revision before sharing.' });

@Injectable()
export class PortfolioService {
  constructor(private readonly db: CareerDatabase, private readonly career: CareerService, private readonly firebase: FirebaseAdminService) {}

  async preview(actor: CareerActor, pin: ProjectPin) {
    await this.db.scoped(actor, async () => undefined);
    const snapshot = await this.career.pinnedProject(actor, pin);
    return this.db.scoped(actor, async () => ({ ...careerEnvelope(actor), ...pin, snapshot, digest: snapshotDigest(snapshot) }));
  }

  list(actor: CareerActor, goalId: string, after: string | null) {
    return this.db.scoped(actor, async tx => {
      await ownedGoal(tx, actor, goalId);
      const rows = await tx.$queryRaw<SharedVersion[]>`
        SELECT s.id,s.project_id AS "projectId",s.project_revision AS revision,s.created_at AS "createdAt",
          s.revoked_at AS "revokedAt",s.snapshot->>'title' AS title
        FROM portfolio_shares s WHERE s.goal_id=${goalId}::uuid
          AND (${after}::uuid IS NULL OR (s.created_at,s.id) < (SELECT created_at,id FROM portfolio_shares
            WHERE id=${after}::uuid AND goal_id=s.goal_id))
        ORDER BY s.created_at DESC,s.id DESC LIMIT 21`;
      return { ...careerEnvelope(actor), goalId, items: rows.slice(0,20).map(row => ({
        ...row, createdAt: row.createdAt.toISOString(), revokedAt: row.revokedAt?.toISOString() ?? null,
      })), next: rows.length > 20 ? rows[19].id : null };
    });
  }

  private async recipient(email: string) {
    try {
      const record = await this.firebase.getAuth().getUserByEmail(email);
      return !record.disabled && record.emailVerified ? record.uid : null;
    } catch (error) {
      if ((error as { code?: string })?.code === 'auth/user-not-found') return null;
      throw new ServiceUnavailableException({ code: 'portfolio_recipient_unavailable', message: 'The recipient could not be checked. Try again.' });
    }
  }

  async share(actor: CareerActor, input: ReturnType<typeof shareCommand>) {
    const prior = await this.db.replay(actor, 'share_portfolio', input);
    if (prior) return prior;
    const { goalId, pin, digest } = input;
    const assertSelected = ({ portfolio: selection, recipient }: GoalDraft) => {
      if (selection?.projectId !== pin.projectId || selection.revision !== pin.revision ||
          recipient?.trim().toLowerCase() !== input.recipient) throw pinChanged();
    };
    assertSelected(await this.db.scoped(actor, async tx => (await ownedGoal(tx, actor, goalId)).data));
    const snapshot = await this.career.pinnedProject(actor, pin);
    if (snapshotDigest(snapshot) !== digest) throw pinChanged();
    const recipient = await this.recipient(input.recipient);
    if (!recipient || recipient === actor.uid) throw portfolioUnavailable();
    return this.db.command(actor, 'share_portfolio', input, async tx => {
      assertSelected((await ownedGoal(tx, actor, goalId)).data);
      const [eligible] = await tx.$queryRaw<{ allowed: boolean }[]>`
        SELECT ${careerWorkspaceAuthority(Prisma.sql`${actor.uid}`, Prisma.sql`${actor.workspaceId}::text`)}
          AND EXISTS (SELECT 1 FROM persons p WHERE p.uid=${recipient} AND NOT EXISTS (
            SELECT 1 FROM deletion_tombstones d WHERE d.uid=p.uid AND d."resourceType"='person')) AS allowed`;
      if (!eligible?.allowed) throw portfolioUnavailable();
      const [existing] = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM portfolio_shares WHERE goal_id=${goalId}::uuid AND recipient_uid=${recipient}
          AND project_id=${pin.projectId} AND project_revision=${pin.revision} AND revoked_at IS NULL
        ORDER BY created_at DESC LIMIT 1`;
      if (existing) return existing;
      const id = randomUUID();
      await tx.$executeRaw`INSERT INTO portfolio_shares(id,goal_id,recipient_uid,project_id,project_revision,snapshot_digest,snapshot)
        VALUES (${id}::uuid,${goalId}::uuid,${recipient},${pin.projectId},${pin.revision},${digest},${JSON.stringify(snapshot)}::jsonb)`;
      await touchGoal(tx, goalId);
      return { id };
    });
  }

  revoke(actor: CareerActor, id: string, input: ReturnType<typeof revokeCommand>) {
    const command = { ...input, id };
    return this.db.command(actor, 'revoke_portfolio', command, async tx => {
      const [share] = await tx.$queryRaw<{ goal: string }[]>`
        SELECT s.goal_id AS goal FROM portfolio_shares s JOIN career_goals g ON g.id=s.goal_id
        WHERE s.id=${id}::uuid AND g.uid=${actor.uid} AND g.workspace_id=${actor.workspaceId}
          AND g.goal_kind=${actor.goalKind ?? 'professional'}`;
      if (!share) throw careerUnavailable();
      await tx.$executeRaw`UPDATE portfolio_shares SET revoked_at=clock_timestamp()
        WHERE id=${id}::uuid AND revoked_at IS NULL`;
      return { id };
    });
  }

  read(uid: string, id: string) {
    return this.db.transaction(async tx => {
      const [row] = await tx.$queryRaw<{ snapshot: Snapshot; digest: string; projectId: string; revision: number }[]>`
        SELECT s.snapshot,s.snapshot_digest AS digest,s.project_id AS "projectId",s.project_revision AS revision
        FROM portfolio_shares s JOIN career_goals g ON g.id=s.goal_id
        WHERE s.id=${id}::uuid AND s.revoked_at IS NULL AND (s.recipient_uid=${uid} OR g.uid=${uid})
          AND ${careerWorkspaceAuthority(Prisma.sql`g.uid`, Prisma.sql`g.workspace_id`, Prisma.sql`g.goal_kind='teaching'`)}
          AND NOT EXISTS(SELECT 1 FROM deletion_tombstones d WHERE d.uid=s.recipient_uid AND d."resourceType"='person')`;
      if (!row) throw portfolioUnavailable();
      if (snapshotDigest(row.snapshot) !== row.digest) throw new ServiceUnavailableException('The pinned portfolio could not be verified.');
      return { version: 1, uid, id, ...row };
    });
  }
}
