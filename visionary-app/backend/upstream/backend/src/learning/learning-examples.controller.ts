import { BadRequestException, Body, Controller, Header, Post, Req } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Request } from 'express';
import { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import { ProductRequestAuthority } from '../auth/firebase-product/request-authority';
import { learningId } from './learning.contract';
import { resumeWorkspaceId } from './learning-resume.contract';
import { LearningService } from './learning.service';
import { LearningWorkspaceAccess } from './learning-workspace-access';

@Controller('account/learning/examples')
export class LearningExamplesController extends ProductRequestAuthority {
  constructor(accounts: FirebaseProductService, config: ConfigService, private readonly learning: LearningService,
    private readonly workspaces: LearningWorkspaceAccess) { super(accounts, config); }

  @Post()
  @Header('Cache-Control', 'no-store')
  async start(@Req() req: Request, @Body() input: unknown) {
    this.csrf(req);
    const invalid = () => new BadRequestException('Choose an available learning example.');
    if (!input || typeof input !== 'object' || Array.isArray(input) ||
        Object.keys(input).some(key => !['version', 'commandId', 'workspaceId', 'example', 'practice'].includes(key))) throw invalid();
    const { version, commandId, workspaceId, example, practice } = input as Record<string, unknown>;
    if (version !== 1 || typeof commandId !== 'string' || !learningId.test(commandId) ||
        typeof workspaceId !== 'string' || !resumeWorkspaceId.test(workspaceId) ||
        (example !== 'fractions' && example !== 'cube') || (practice !== undefined && practice !== true)) throw invalid();
    const { uid } = await this.commandAccount(req);
    await this.service.rateLimit('learning-example-start', uid, 30);
    return this.workspaces.withOwner(uid, workspaceId, () =>
      this.learning.startExample(uid, { commandId, workspaceId, example, practice: practice === true }));
  }
}
