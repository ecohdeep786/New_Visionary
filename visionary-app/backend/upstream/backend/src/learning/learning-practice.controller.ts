import { BadRequestException, Controller, Get, Header, Query, Req } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Request } from 'express';
import { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import { ProductRequestAuthority } from '../auth/firebase-product/request-authority';
import { learningId } from './learning.contract';
import { resumeWorkspaceId } from './learning-resume.contract';
import { LearningService } from './learning.service';
import { LearningWorkspaceAccess } from './learning-workspace-access';

@Controller('account/learning/practice')
export class LearningPracticeController extends ProductRequestAuthority {
  constructor(accounts: FirebaseProductService, config: ConfigService, private readonly learning: LearningService,
    private readonly workspaces: LearningWorkspaceAccess) {
    super(accounts, config);
  }

  @Get()
  @Header('Cache-Control', 'no-store')
  async list(@Req() req: Request, @Query() query: Record<string, unknown>) {
    const { workspaceId, after } = query;
    const invalid = () => new BadRequestException('Use the current workspace and a valid practice queue cursor.');
    if (Object.keys(query).some(key => key !== 'workspaceId' && key !== 'after') ||
        typeof workspaceId !== 'string' || !resumeWorkspaceId.test(workspaceId)) throw invalid();
    let cursor: { updatedAt: string; id: string } | undefined;
    if (after !== undefined) {
      if (typeof after !== 'string' || after.length !== 61) throw invalid();
      const [updatedAt, id] = after.split('~');
      const timestamp = Date.parse(updatedAt);
      if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString() !== updatedAt || !learningId.test(id ?? '')) throw invalid();
      cursor = { updatedAt, id };
    }
    const { uid } = await this.commandAccount(req, false);
    await this.service.rateLimit('learning-practice-read', uid, 90);
    return this.workspaces.withOwner(uid, workspaceId, () => this.learning.practice(uid, workspaceId, cursor));
  }
}
