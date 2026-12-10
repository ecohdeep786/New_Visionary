import { BadRequestException, Body, Controller, Get, Header, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Request } from 'express';
import { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import { ProductRequestAuthority } from '../auth/firebase-product/request-authority';
import { observeContinuityRequest } from '../platform/product-request-reference';
import { learningPageScope, resumeWorkspaceId } from './learning-resume.contract';
import { LearningService } from './learning.service';
import { LearningWorkspaceAccess } from './learning-workspace-access';
import { practiceGuidanceCommand, type PracticeOperation } from './practice-guidance';

@Controller('account/learning/practice')
export class LearningPracticeController extends ProductRequestAuthority {
  constructor(accounts: FirebaseProductService, config: ConfigService, private readonly learning: LearningService,
    private readonly workspaces: LearningWorkspaceAccess) {
    super(accounts, config);
  }

  @Get('tracks')
  @Header('Cache-Control', 'no-store')
  async tracks(@Req() req: Request, @Query() query: Record<string, unknown>) {
    const { workspaceId, after } = query;
    if (Object.keys(query).some(key => !['workspaceId', 'after'].includes(key)) || typeof workspaceId !== 'string' ||
        !resumeWorkspaceId.test(workspaceId) || after !== undefined && (typeof after !== 'string' ||
          !/^[a-f0-9]{64}:[A-Za-z0-9_:.~-]{1,600}$/.test(after))) throw new BadRequestException('Open a valid page of practice tracks.');
    const cursor = typeof after === 'string' ? { edition: after.slice(0, 64), topicId: after.slice(65) } : undefined;
    const { uid } = await this.commandAccount(req, false);
    await this.service.rateLimit('learning-practice-read', uid, 90);
    return this.workspaces.withOwner(uid, workspaceId, () => this.learning.practiceTracks(uid, workspaceId, cursor));
  }

  @Get()
  @Header('Cache-Control', 'no-store')
  async list(@Req() req: Request, @Query() query: Record<string, unknown>) {
    const { workspaceId, cursor } = learningPageScope(query);
    const { uid } = await this.commandAccount(req, false);
    await this.service.rateLimit('learning-practice-read', uid, 90);
    return this.workspaces.withOwner(uid, workspaceId, () => this.learning.practice(uid, workspaceId, cursor));
  }

  @Post(':topicId/next')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  next(@Req() req: Request, @Param('topicId') topicId: string, @Body() input: unknown) {
    return this.guide(req, topicId, 'next', input);
  }

  @Post(':topicId/hint')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  hint(@Req() req: Request, @Param('topicId') topicId: string, @Body() input: unknown) {
    return this.guide(req, topicId, 'hint', input);
  }

  private async guide(req: Request, topicId: string, action: PracticeOperation, input: unknown) {
    this.csrf(req);
    const { sessionId, command, guidance } = practiceGuidanceCommand(topicId, action, input);
    const { uid } = await this.commandAccount(req);
    await this.service.rateLimit('learning-position-write', uid, 30);
    const observation = observeContinuityRequest(req, 'checkpoint');
    const result = await this.workspaces.withOwner(uid, command.workspaceId, () => this.learning.checkpointResume(uid, sessionId, command, guidance));
    observation.replayed = result.replayed === true;
    return result;
  }
}
