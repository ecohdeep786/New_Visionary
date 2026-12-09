import { Body, Controller, Get, Header, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import { ProductRequestAuthority } from '../auth/firebase-product/request-authority';
import { cohortCommand, cohortQuery } from './cohort.contract';
import { CohortService } from './cohort.service';

@Controller('workspaces/:workspaceId/organization/cohorts')
export class CohortController extends ProductRequestAuthority {
  constructor(accounts: FirebaseProductService, config: ConfigService, private readonly cohorts: CohortService) {
    super(accounts, config);
  }

  @Get()
  @Header('Cache-Control', 'private, no-store')
  async list(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Query() query: unknown) {
    const { uid } = await this.commandAccount(req, false);
    await this.service.rateLimit('organization-cohorts-read', uid, 90);
    return this.cohorts.list(uid, workspaceId, cohortQuery(query));
  }

  @Post()
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  async command(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Body() input: unknown) {
    this.csrf(req);
    const { uid } = await this.commandAccount(req, false);
    const command = cohortCommand(input);
    await this.service.rateLimit('organization-cohorts-' + command.action, uid, ['draft','position'].includes(command.action) ? 90 : 35);
    return this.cohorts.command(uid, workspaceId, command);
  }
}
