import { BadRequestException, Controller, Get, Header, HttpCode, Param, Post, Query, Req, Body } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Request } from 'express';
import { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import { ProductRequestAuthority } from '../auth/firebase-product/request-authority';
import { classroomProfileRole } from '../classroom/classroom-contract';
import { ClassroomDatabase } from '../classroom/classroom-database';
import { confirmedLessonClassroom } from '../migration/device-classroom-scope';
import { observeContinuityRequest } from '../platform/product-request-reference';
import { assessTeachingCheckCommand, learningId } from './learning.contract';
import { learningCheckpoint, resumeWorkspaceId } from './learning-resume.contract';
import { LearningService } from './learning.service';
import { LearningWorkspaceAccess } from './learning-workspace-access';

@Controller('account/learning/sessions/:sessionId/resume')
export class LearningResumeController extends ProductRequestAuthority {
  constructor(accounts: FirebaseProductService, config: ConfigService, private readonly learning: LearningService,
    private readonly workspaces: LearningWorkspaceAccess, private readonly classrooms: ClassroomDatabase) {
    super(accounts, config);
  }

  private reference(sessionId: string, workspaceId: unknown): string {
    if (!learningId.test(sessionId) || typeof workspaceId !== 'string' || !resumeWorkspaceId.test(workspaceId)) {
      throw new BadRequestException('This learning session reference is invalid.');
    }
    return workspaceId;
  }

  private async scoped<T>(uid: string, workspaceId: string, write: boolean, operation: () => Promise<T>) {
    await this.service.rateLimit(write ? 'learning-position-write' : 'learning-position-read', uid, write ? 30 : 90);
    return this.workspaces.withOwner(uid, workspaceId, operation);
  }

  @Get()
  @Header('Cache-Control', 'no-store')
  async read(@Req() req: Request, @Param('sessionId') sessionId: string, @Query() query: Record<string, unknown>) {
    if (Object.keys(query).length !== 1) throw new BadRequestException('Provide the current learning workspace.');
    const workspaceId = this.reference(sessionId, query.workspaceId);
    const { uid } = await this.commandAccount(req, false);
    observeContinuityRequest(req, 'resume');
    return this.scoped(uid, workspaceId, false, () => this.learning.readResume(uid, workspaceId, sessionId, async (reference, fingerprint) => {
      if (this.config.get('DATA_CLASSROOM_ENABLED') !== 'true' || classroomProfileRole(await this.service.me(uid)) !== 'learner') return null;
      return this.classrooms.transaction(tx => confirmedLessonClassroom(tx, { uid, workspaceId }, sessionId, reference, fingerprint));
    }));
  }

  @Post('checkpoints')
  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  async save(@Req() req: Request, @Param('sessionId') sessionId: string, @Body() input: unknown) {
    this.csrf(req);
    const command = learningCheckpoint(input);
    const workspaceId = this.reference(sessionId, command.workspaceId);
    const { uid } = await this.commandAccount(req);
    const observation = observeContinuityRequest(req, 'checkpoint');
    const result = await this.scoped(uid, workspaceId, true, () => this.learning.checkpointResume(uid, sessionId, command));
    observation.replayed = result.replayed === true;
    return result;
  }

  @Post('assessments')
  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  async assess(@Req() req: Request, @Param('sessionId') sessionId: string, @Body() input: unknown) {
    this.csrf(req);
    const command = assessTeachingCheckCommand(input);
    const workspaceId = this.reference(sessionId, command.workspaceId);
    const { uid } = await this.commandAccount(req);
    await this.service.rateLimit('learning-personal-assessment', uid, 30);
    return this.workspaces.withOwner(uid, workspaceId, () => this.learning.assess(uid, sessionId, command));
  }
}
