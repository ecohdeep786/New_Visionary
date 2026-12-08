import { ForbiddenException, HttpException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { OverviewPolicyError } from '../overview/overview.service';
import { ProductOverviewStore } from '../overview/product-overview.store';

@Injectable()
export class LearningWorkspaceAccess {
  constructor(private readonly workspaces: ProductOverviewStore) {}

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
