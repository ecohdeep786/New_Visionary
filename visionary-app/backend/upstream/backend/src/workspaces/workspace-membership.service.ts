import { BadRequestException, ConflictException, HttpException, Injectable, NotFoundException, OnModuleDestroy, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import { workspaceRuntimeTarget } from '../overview/workspace-runtime-target';
import { assertWorkspaceRuntimeIdentity } from './workspace-runtime-identity';
import { membershipRevision } from './membership-revision';
import { hash } from './provision-types';

interface LeaveCommand { commandId: string; workspaceId: string; expectedMembershipRevision: string }
const unavailable = () => new ServiceUnavailableException('Workspace membership could not be confirmed.');
const missing = () => new NotFoundException('Workspace membership is unavailable.');
const changed = () => new ConflictException('Workspace membership changed. Refresh your workspaces.');

function parseCommand(input: unknown): LeaveCommand {
  const c = input as Record<string, unknown> | null;
  if (!c || typeof c !== 'object' || Array.isArray(c) || Object.keys(c).length !== 3 ||
    typeof c.commandId !== 'string' || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(c.commandId) ||
    typeof c.workspaceId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(c.workspaceId) ||
    typeof c.expectedMembershipRevision !== 'string' || !/^[a-f0-9]{64}$/.test(c.expectedMembershipRevision)) {
    throw new BadRequestException('Invalid workspace membership command.');
  }
  return { commandId: c.commandId, workspaceId: c.workspaceId, expectedMembershipRevision: c.expectedMembershipRevision };
}

@Injectable()
export class WorkspaceMembershipService implements OnModuleDestroy {
  private client?: PrismaClient;
  private binding?: string;
  constructor(private readonly accounts: FirebaseProductService, private readonly config: ConfigService) {}

  async leave(uid: string, input: unknown) {
    const { commandId, workspaceId, expectedMembershipRevision } = parseCommand(input);
    if (this.config.get('DATA_WORKSPACE_SELF_LEAVE_ENABLED') !== 'true') throw unavailable();
    await this.accounts.rateLimit('workspace-membership-leave', uid, 10);
    try {
      const { binding, url, identity } = workspaceRuntimeTarget(this.config);
      if (!this.client) {
        this.client = new PrismaClient({ datasources: { db: { url } } });
        this.binding = binding;
      }
      if (this.binding !== binding) throw unavailable();
      const kind = 'workspace.membership.left';
      const key = 'leave-v1-' + hash([uid, commandId]);
      const payloadDigest = hash([kind, workspaceId, expectedMembershipRevision]);
      const result = { commandId, workspaceId, membershipRevision: expectedMembershipRevision, state: 'left' };
      return await this.client.$transaction(async tx => {
        await assertWorkspaceRuntimeIdentity(tx, identity);
        // Use the same account → workspace → grant lock order as invitation acceptance.
        const actors = await tx.$queryRaw<{ uid: string }[]>`SELECT uid FROM persons WHERE uid=${uid} FOR UPDATE`;
        if (!actors.length || await tx.deletionTombstone.findFirst({ where: { uid, resourceType: 'person' } })) throw missing();
        const prior = await tx.commandResult.findUnique({ where: { commandId: key } });
        if (prior) {
          if (prior.uid !== uid || prior.kind !== kind || prior.status !== 'COMMITTED' || prior.payloadDigest !== payloadDigest) throw changed();
          return { ...result, replay: true };
        }
        const [workspace] = await tx.$queryRaw<{ uid: string; isPersonal: boolean }[]>`
          SELECT w.uid,w."isPersonal" FROM workspaces w WHERE w.id=${workspaceId}
            AND (w.uid=${uid} OR EXISTS (SELECT 1 FROM workspace_memberships m WHERE m."workspaceId"=w.id AND m.uid=${uid}))
            FOR UPDATE OF w`;
        if (!workspace) throw missing();
        if (workspace.uid === uid || workspace.isPersonal) throw changed();
        const tombstone = await tx.deletionTombstone.findFirst({ where: { OR: [
          { uid: workspace.uid, resourceType: 'person' },
          { resourceId: workspaceId, resourceType: 'workspace' },
        ] } });
        if (tombstone) throw missing();
        const [grant] = await tx.$queryRaw<{ id: string; role: string; version: string; updatedAt: Date }[]>`
          SELECT id,role::text,xmin::text AS version,"updatedAt" FROM workspace_memberships
          WHERE uid=${uid} AND "workspaceId"=${workspaceId} FOR UPDATE`;
        if (!grant) throw missing();
        if (!['ADMIN', 'MEMBER', 'GUEST'].includes(grant.role) ||
          membershipRevision(grant.id, grant.version, grant.updatedAt, grant.role) !== expectedMembershipRevision) throw changed();
        await tx.workspaceMembership.delete({ where: { id: grant.id } });
        await tx.commandResult.create({ data: { commandId: key, uid, workspaceId, kind, payloadDigest,
          status: 'COMMITTED', committedAt: new Date(), resultJson: result } });
        await tx.auditEvent.create({ data: { uid, actorUid: uid, workspaceId, operation: kind,
          actorType: 'user', resourceType: 'membership', resourceId: grant.id, outcome: 'SUCCESS' } });
        await tx.outboxEvent.create({ data: { uid, workspaceId, topic: kind, payload: { membershipId: grant.id } } });
        return { ...result, replay: false };
      }, { maxWait: 3000, timeout: 6000 });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw unavailable();
    }
  }

  async onModuleDestroy() { await this.client?.$disconnect(); }
}
