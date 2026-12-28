import { Body, Controller, Get, Header, HttpCode, Post, Query, Req } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import { ProductRequestAuthority } from '../auth/firebase-product/request-authority';
import { LearningService } from './learning.service';
import { LearningWorkspaceAccess } from './learning-workspace-access';
import { openPublishedLesson, readPublishedChapter, readPublishedLesson } from './published-lesson.source';

@Controller('account/learning/sessions/published')
export class PublishedLessonController extends ProductRequestAuthority {
  constructor(accounts: FirebaseProductService, config: ConfigService, private readonly learning: LearningService,
    private readonly workspaces: LearningWorkspaceAccess) { super(accounts, config); }

  @Get('position')
  @Header('Cache-Control', 'no-store')
  async read(@Req() req: Request, @Query() query: Record<string, unknown>) {
    const selection = readPublishedLesson(query);
    const { uid } = await this.commandAccount(req, false);
    await this.service.rateLimit('learning-read-published', uid, 90);
    return this.workspaces.withOwner(uid, selection.workspaceId, () => this.learning.publishedPosition(uid, selection));
  }

  @Get('chapter-positions')
  @Header('Cache-Control', 'no-store')
  async chapterPositions(@Req() req: Request, @Query() query: Record<string, unknown>) {
    const selection = readPublishedChapter(query);
    const { uid } = await this.commandAccount(req, false);
    await this.service.rateLimit('learning-read-published-chapter', uid, 60);
    return this.workspaces.withOwner(uid, selection.workspaceId, () => this.learning.publishedChapterPositions(uid, selection));
  }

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
