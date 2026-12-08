import { Body, Controller, Get, Header, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import { ProductRequestAuthority } from '../auth/firebase-product/request-authority';
import { auditQuery, peopleQuery, positionCommand } from './organization.contract';
import { OrganizationService } from './organization.service';

@Controller('workspaces/:workspaceId/organization')
export class OrganizationController extends ProductRequestAuthority {
  constructor(accounts: FirebaseProductService, config: ConfigService, private readonly organization: OrganizationService) {
    super(accounts, config);
  }

  @Get('people')
  @Header('Cache-Control', 'private, no-store')
  async people(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Query() query: unknown) {
    const { uid } = await this.commandAccount(req, false);
    await this.service.rateLimit('organization-people', uid, 45);
    return this.organization.people(uid, workspaceId, peopleQuery(query));
  }

  @Get('audit')
  @Header('Cache-Control', 'private, no-store')
  async audit(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Query() query: unknown) {
    const { uid } = await this.commandAccount(req, false);
    await this.service.rateLimit('organization-audit', uid, 60);
    return this.organization.audit(uid, workspaceId, auditQuery(query));
  }

  @Post('audit/position')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  async position(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Body() input: unknown) {
    this.csrf(req);
    const { uid } = await this.commandAccount(req, false);
    await this.service.rateLimit('organization-audit-position', uid, 40);
    return this.organization.saveAudit(uid, workspaceId, positionCommand(input));
  }
}
