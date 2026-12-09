import { Controller, Get, Header, Param, Query, Req } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import { ProductRequestAuthority } from '../auth/firebase-product/request-authority';
import { memberCohortQuery } from './cohort.contract';
import { OrganizationCurriculumService } from './organization-curriculum.service';

@Controller('workspaces/:workspaceId/cohorts')
export class MemberCohortController extends ProductRequestAuthority {
  constructor(accounts: FirebaseProductService, config: ConfigService, private readonly curriculum: OrganizationCurriculumService) {
    super(accounts, config);
  }

  @Get()
  @Header('Cache-Control', 'private, no-store')
  async list(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Query() query: unknown) {
    const { uid } = await this.commandAccount(req, false);
    await this.service.rateLimit('cohort-member-read', uid, 90);
    return this.curriculum.memberCohorts(uid, workspaceId, memberCohortQuery(query));
  }
}
