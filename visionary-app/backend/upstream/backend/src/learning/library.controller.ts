import { Controller, ForbiddenException, Get, Header, HttpException, Inject, Optional, NotFoundException, Query, Req, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Request } from 'express';
import { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import { ProductRequestAuthority } from '../auth/firebase-product/request-authority';
import { OverviewPolicyError } from '../overview/overview.service';
import { ProductOverviewStore } from '../overview/product-overview.store';
import { libraryQuery, readLibrary } from './library-read';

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
}
