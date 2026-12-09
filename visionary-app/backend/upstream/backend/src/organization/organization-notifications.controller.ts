import { Body, Controller, Get, Header, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import { ProductRequestAuthority } from '../auth/firebase-product/request-authority';
import { organizationNotificationCommand, organizationNotificationsQuery } from './organization-notifications.contract';
import { OrganizationNotificationsService } from './organization-notifications.service';

@Controller('workspaces/:workspaceId/organization/notifications')
export class OrganizationNotificationsController extends ProductRequestAuthority {
  constructor(accounts: FirebaseProductService, config: ConfigService, private readonly inbox: OrganizationNotificationsService) {
    super(accounts, config);
  }

  @Get()
  @Header('Cache-Control', 'private, no-store')
  async list(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Query() query: unknown) {
    const { uid } = await this.commandAccount(req, false);
    await this.service.rateLimit('organization-notifications-read', uid, 90);
    return this.inbox.list(uid, workspaceId, organizationNotificationsQuery(query));
  }

  @Get('summary')
  @Header('Cache-Control', 'private, no-store')
  async summary(@Req() req: Request, @Param('workspaceId') workspaceId: string) {
    const { uid } = await this.commandAccount(req, false);
    await this.service.rateLimit('organization-notifications-summary', uid, 90);
    return this.inbox.summary(uid, workspaceId);
  }

  @Post()
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  async command(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Body() input: unknown) {
    this.csrf(req);
    const { uid } = await this.commandAccount(req, false);
    const command = organizationNotificationCommand(input);
    await this.service.rateLimit('organization-notifications-' + command.action, uid, command.action === 'read-all' ? 10 : 90);
    return this.inbox.command(uid, workspaceId, command);
  }
}
