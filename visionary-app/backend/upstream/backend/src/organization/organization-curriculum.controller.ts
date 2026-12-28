import { Body, Controller, Get, Header, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import { ProductRequestAuthority } from '../auth/firebase-product/request-authority';
import { organizationCurriculumCommand, organizationCurriculumQuery } from './organization-curriculum.contract';
import { OrganizationCurriculumService } from './organization-curriculum.service';

@Controller('workspaces/:workspaceId/organization/curriculum')
export class OrganizationCurriculumController extends ProductRequestAuthority {
  constructor(accounts: FirebaseProductService, config: ConfigService, private readonly curriculum: OrganizationCurriculumService) {
    super(accounts, config);
  }

  @Get()
  @Header('Cache-Control', 'private, no-store')
  async list(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Query() query: unknown) {
    const { uid } = await this.commandAccount(req, false);
    await this.service.rateLimit('organization-curriculum-read', uid, 90);
    return this.curriculum.list(uid, workspaceId, organizationCurriculumQuery(query));
  }

  @Post()
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  async command(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Body() input: unknown) {
    this.csrf(req);
    const { uid } = await this.commandAccount(req, false);
    const command = organizationCurriculumCommand(input);
    await this.service.rateLimit('organization-curriculum-' + command.action, uid, ['assign','withdraw'].includes(command.action) ? 24 : 90);
    return this.curriculum.command(uid, workspaceId, command);
  }
}
