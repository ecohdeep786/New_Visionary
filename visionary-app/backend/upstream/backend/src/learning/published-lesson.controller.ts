import { Body, Controller, Header, HttpCode, Post, Req } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import { ProductRequestAuthority } from '../auth/firebase-product/request-authority';
import { LearningService } from './learning.service';
import { LearningWorkspaceAccess } from './learning-workspace-access';
import { openPublishedLesson } from './published-lesson.source';

@Controller('account/learning/sessions/published')
export class PublishedLessonController extends ProductRequestAuthority {
  constructor(accounts: FirebaseProductService, config: ConfigService, private readonly learning: LearningService,
    private readonly workspaces: LearningWorkspaceAccess) { super(accounts, config); }

  @Post()
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async open(@Req() req: Request, @Body() body: unknown) {
    this.csrf(req);
    const command = openPublishedLesson(body);
    const { uid } = await this.commandAccount(req);
    await this.service.rateLimit('learning-open-published', uid, 30);
    return this.workspaces.withOwner(uid, command.workspaceId, () => this.learning.openPublished(uid, command));
  }
}
