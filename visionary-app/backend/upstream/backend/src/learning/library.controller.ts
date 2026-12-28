import { Body, Controller, ForbiddenException, Get, Header, HttpCode, HttpException, Inject, Optional, NotFoundException, Post, Query, Req, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Request } from 'express';
import { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import { ProductRequestAuthority } from '../auth/firebase-product/request-authority';
import { OverviewPolicyError } from '../overview/overview.service';
import { ProductOverviewStore } from '../overview/product-overview.store';
import { libraryQuery, readLibrary } from './library-read';
import { readingPositionSave, readingPositionScope, readingPositionTransactionConflict, readReadingPosition, saveReadingPosition } from './library-reading-position';

import { LIBRARY_SOURCE_OWNERS } from './library-access';
import type { LibrarySourceOwners } from '../publication/sql-publication-authority';

@Controller('account/learning/library')
export class LearningLibraryController extends ProductRequestAuthority {
  constructor(accounts: FirebaseProductService, config: ConfigService, private readonly store: ProductOverviewStore,
    @Optional() @Inject(LIBRARY_SOURCE_OWNERS) private readonly owners?: LibrarySourceOwners) { super(accounts, config); }

  @Get()
  @Header('Cache-Control', 'no-store')
  async catalog(@Req() req: Request, @Query() query: Record<string, unknown>) {
    const { uid } = await this.commandAccount(req, false);
    if (this.config.get('DATA_PUBLISHED_LIBRARY_ENABLED') !== 'true') throw new NotFoundException('The library is unavailable.');
    const page = libraryQuery(query);
    await this.service.rateLimit('learning-library', uid, 90);
    try {
      return await this.store.withWorkspace(uid, page.workspaceId, (tx, role) => {
        if (!role) throw new ForbiddenException('This workspace is unavailable.');
        return readLibrary(tx, uid, role, page, this.owners);
      });
    } catch (error) {
      if (error instanceof OverviewPolicyError) throw new ForbiddenException('This account is unavailable.');
      if (error instanceof HttpException) throw error;
      throw new ServiceUnavailableException('The library is temporarily unavailable.');
    }
  }

  private readingEnabled() {
    if (this.config.get('DATA_PUBLISHED_LIBRARY_ENABLED') !== 'true' || this.config.get('DATA_LIBRARY_READING_RESUME_ENABLED') !== 'true') {
      throw new NotFoundException('Saved reading is unavailable.');
    }
  }

  @Get('position')
  @Header('Cache-Control', 'no-store')
  async position(@Req() req: Request, @Query() query: Record<string, unknown>) {
    this.readingEnabled();
    const { uid } = await this.commandAccount(req, false);
    const scope = { uid, ...readingPositionScope(query) };
    await this.service.rateLimit('learning-reading-position-read', uid, 90);
    try {
      return await this.store.withWorkspace(uid, scope.workspaceId, async (tx, role) => {
        if (!role) throw new ForbiddenException('This workspace is unavailable.');
        return { version: 1, ...scope, ...await readReadingPosition(tx, scope, role, this.owners) };
      });
    } catch (error) {
      if (error instanceof OverviewPolicyError) throw new ForbiddenException('This account is unavailable.');
      if (error instanceof HttpException) throw error;
      throw new ServiceUnavailableException('Saved reading could not be checked.');
    }
  }

  @Post('position')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async savePosition(@Req() req: Request, @Body() body: unknown) {
    this.readingEnabled();
    this.csrf(req);
    const { uid } = await this.commandAccount(req);
    const command = readingPositionSave(body);
    const scope = { uid, workspaceId: command.workspaceId, locale: command.locale };
    await this.service.rateLimit('learning-reading-position-write', uid, 30);
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.store.withWorkspace(uid, scope.workspaceId, async (tx, role) => {
          if (!role) throw new ForbiddenException('This workspace is unavailable.');
          return { version: 1, ...scope, ...await saveReadingPosition(tx, scope, role, command, this.owners) };
        });
      } catch (error) {
        if (error instanceof OverviewPolicyError) throw new ForbiddenException('This account is unavailable.');
        if (error instanceof HttpException) throw error;
        if (attempt < 2 && readingPositionTransactionConflict(error)) continue;
        throw new ServiceUnavailableException('Your reading save could not be confirmed.');
      }
    }
  }
}
