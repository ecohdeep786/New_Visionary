import { BadRequestException, Controller, ForbiddenException, Get, Header, HttpCode, HttpException, NotFoundException,
  Param, Post, Query, Req, Body, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Request } from 'express';
import { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import { ProductRequestAuthority } from '../auth/firebase-product/request-authority';
import { OverviewPolicyError } from '../overview/overview.service';
import { ProductOverviewStore } from '../overview/product-overview.store';
import { learningId } from './learning.contract';
import { learningCheckpoint, resumeWorkspaceId } from './learning-resume.contract';
import { LearningService } from './learning.service';

@Controller('account/learning/sessions/:sessionId/resume')
export class LearningResumeController extends ProductRequestAuthority {
  constructor(accounts: FirebaseProductService, config: ConfigService, private readonly learning: LearningService,
    private readonly workspaces: ProductOverviewStore) {
    super(accounts, config);
  }

  private reference(sessionId: string, workspaceId: unknown): string {
    if (!learningId.test(sessionId) || typeof workspaceId !== 'string' || !resumeWorkspaceId.test(workspaceId)) {
      throw new BadRequestException('This learning session reference is invalid.');
    }
    return workspaceId;
  }

  private async confirmWorkspace(uid: string, workspaceId: string) {
    try {
      await this.workspaces.withWorkspace(uid, workspaceId, async (tx, role) => {
        if (role !== 'OWNER' || !await tx.workspace.findFirst({
          where: { id: workspaceId, uid, isPersonal: true, memberships: { some: { uid, role: 'OWNER' } } }, select: { id: true },
        })) throw new NotFoundException('This learning session is unavailable.');
      });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      if (error instanceof OverviewPolicyError) throw new ForbiddenException('This account is unavailable.');
      throw new ServiceUnavailableException('Your learning workspace could not be confirmed.');
    }
  }

  private async scoped<T>(uid: string, workspaceId: string, write: boolean, operation: () => Promise<T>) {
    await this.service.rateLimit(write ? 'learning-position-write' : 'learning-position-read', uid, write ? 30 : 90);
    await this.confirmWorkspace(uid, workspaceId);
    const result = await operation();
    // Workspace membership and learning use different owning stores. Recheck
    // before showing the committed result or exposing a Firestore projection.
    await this.confirmWorkspace(uid, workspaceId);
    return result;
  }

  @Get()
  @Header('Cache-Control', 'no-store')
  async read(@Req() req: Request, @Param('sessionId') sessionId: string, @Query() query: Record<string, unknown>) {
    if (Object.keys(query).length !== 1) throw new BadRequestException('Provide the current learning workspace.');
    const workspaceId = this.reference(sessionId, query.workspaceId);
    const { uid } = await this.commandAccount(req, false);
    return this.scoped(uid, workspaceId, false, () => this.learning.readResume(uid, workspaceId, sessionId));
  }

  @Post('checkpoints')
  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  async save(@Req() req: Request, @Param('sessionId') sessionId: string, @Body() input: unknown) {
    this.csrf(req);
    const command = learningCheckpoint(input);
    const workspaceId = this.reference(sessionId, command.workspaceId);
    const { uid } = await this.commandAccount(req);
    return this.scoped(uid, workspaceId, true, () => this.learning.checkpointResume(uid, sessionId, command));
  }
}
