import { ForbiddenException, HttpException, Inject, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { fileScope } from '../file/file-store.sql';
import { OverviewPolicyError } from '../overview/overview.service';
import { ProductOverviewStore } from '../overview/product-overview.store';

@Injectable()
export class LearningWorkspaceAccess {
  constructor(@Inject(ProductOverviewStore) private readonly workspaces: Pick<ProductOverviewStore, 'withWorkspace'>) {}

  async currentScope(uid: string, workspaceId: string) {
    try {
      return await this.workspaces.withWorkspace(uid, workspaceId, async (tx, role) => {
        if (!role) throw new NotFoundException('This learning workspace is unavailable.');
        const owner = role === 'OWNER' && Boolean(await tx.workspace.findFirst({
          where: { id: workspaceId, uid, isPersonal: true, memberships: { some: { uid, role: 'OWNER' } } }, select: { id: true },
        }));
        return owner ? 'personal' : role === 'GUEST' ? 'guest' : 'member';
      });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      if (error instanceof OverviewPolicyError) throw new ForbiddenException('This account is unavailable.');
      throw new ServiceUnavailableException('Your learning workspace could not be confirmed.');
    }
  }

  async ownedPersonalWorkspace(uid: string, fromWorkspaceId: string) {
    return this.workspaces.withWorkspace(uid, fromWorkspaceId, async (tx, role) => {
      if (!role) throw new NotFoundException('This learning workspace is unavailable.');
      const rows = await tx.$queryRaw<{ id: string }[]>`
        SELECT w.id FROM workspaces w JOIN workspace_memberships m ON m."workspaceId"=w.id AND m.uid=${uid}
        WHERE w.uid=${uid} AND w."isPersonal" AND m.role='OWNER' AND ${fileScope(Prisma.sql`${uid}`, Prisma.sql`w.id`)}
        LIMIT 2`;
      if (rows.length > 1) throw new ServiceUnavailableException('Your personal learning workspace could not be confirmed.');
      return rows[0]?.id ?? null;
    });
  }

  private async confirm(uid: string, workspaceId: string) {
    if (await this.currentScope(uid, workspaceId) !== 'personal') throw new NotFoundException('This learning workspace is unavailable.');
  }

  async withOwner<T>(uid: string, workspaceId: string, operation: () => Promise<T>) {
    await this.confirm(uid, workspaceId);
    const result = await operation();
    // A membership may change during a read or write in Firestore.
    await this.confirm(uid, workspaceId);
    return result;
  }
}
