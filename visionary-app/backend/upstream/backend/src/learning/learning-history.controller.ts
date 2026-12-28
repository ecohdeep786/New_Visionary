import { Controller, Get, Header, Query, Req } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import { ProductRequestAuthority } from '../auth/firebase-product/request-authority';
import { learningPageScope } from './learning-resume.contract';
import { LearningWorkspaceAccess } from './learning-workspace-access';
import { LearningService } from './learning.service';

@Controller('account/learning/history')
export class LearningHistoryController extends ProductRequestAuthority {
  constructor(accounts: FirebaseProductService, config: ConfigService, private readonly learning: LearningService,
    private readonly workspaces: LearningWorkspaceAccess) { super(accounts, config); }

  @Get()
  @Header('Cache-Control', 'no-store')
  async list(@Req() req: Request, @Query() query: Record<string, unknown>) {
    const { workspaceId, cursor } = learningPageScope(query);
    const { uid } = await this.commandAccount(req, false);
    await this.service.rateLimit('learning-history-read', uid, 90);
    return this.workspaces.withOwner(uid, workspaceId, () => this.learning.recentHistory(uid, workspaceId, cursor));
  }
}
