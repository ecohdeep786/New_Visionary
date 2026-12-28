import { BadRequestException, Body, Controller, Header, HttpCode, Param, Post, Req } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import { ProductRequestAuthority } from '../auth/firebase-product/request-authority';
import { learningId } from './learning.contract';
import { LearningWorkspaceAccess } from './learning-workspace-access';
import { tutorCommand } from './tutor.contract';
import { TutorService } from './tutor.service';

@Controller('account/learning/sessions/:sessionId')
export class TutorController extends ProductRequestAuthority {
  constructor(accounts: FirebaseProductService, config: ConfigService,
    private readonly tutor: TutorService, private readonly workspaces: LearningWorkspaceAccess) { super(accounts, config); }

  @Post('step-stream')
  @Header('Cache-Control', 'no-store')
  @HttpCode(202)
  async stream(@Req() req: Request, @Param('sessionId') sessionId: string, @Body() input: unknown) {
    return this.command(req, sessionId, input, 'step-stream');
  }

  @Post('doubt')
  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  async doubt(@Req() req: Request, @Param('sessionId') sessionId: string, @Body() input: unknown) {
    return this.command(req, sessionId, input, 'doubt');
  }

  @Post('tutor/position')
  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  async position(@Req() req: Request, @Param('sessionId') sessionId: string, @Body() input: unknown) {
    return this.command(req, sessionId, input, 'tutor/position');
  }

  private async command(req: Request, sessionId: string, input: unknown, endpoint: Parameters<typeof tutorCommand>[1]) {
    this.csrf(req);
    if (!learningId.test(sessionId)) throw new BadRequestException('Use a valid learning session reference.');
    const command = tutorCommand(input, endpoint);
    const { uid } = await this.commandAccount(req);
    const inference = command.action.kind === 'start' || command.action.kind === 'ask';
    await this.service.rateLimit(inference ? 'lesson-tutor-request' : 'lesson-tutor-position', uid, inference ? 6 : 60);
    return this.workspaces.withOwner(uid, command.workspaceId, () => this.tutor.command(uid, sessionId, command));
  }
}
