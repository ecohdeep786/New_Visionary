import { Body, Controller, Get, Header, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import { ProductRequestAuthority } from '../auth/firebase-product/request-authority';
import { analyticsQuery, analyticsCommand } from './organization-analytics.contract';
import { OrganizationAnalyticsService } from './organization-analytics.service';

@Controller('workspaces/:workspaceId/organization')
export class OrganizationAnalyticsController extends ProductRequestAuthority {
  constructor(accounts: FirebaseProductService, config: ConfigService, private readonly analytics: OrganizationAnalyticsService) {
    super(accounts, config);
  }

  private async read(req: Request, workspaceId: string, query: unknown, mode: 'analytics' | 'insights') {
    const { uid } = await this.commandAccount(req, false);
    await this.service.rateLimit('organization-analytics-read', uid, 90);
    return this.analytics.list(uid, workspaceId, analyticsQuery(query), mode);
  }

  @Get('analytics')
  @Header('Cache-Control', 'private, no-store')
  overview(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Query() query: unknown) {
    return this.read(req, workspaceId, query, 'analytics');
  }

  @Get('insights')
  @Header('Cache-Control', 'private, no-store')
  insights(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Query() query: unknown) {
    return this.read(req, workspaceId, query, 'insights');
  }

  @Post('analytics/position')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  async command(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Body() input: unknown) {
    this.csrf(req);
    const { uid } = await this.commandAccount(req, false);
    const command = analyticsCommand(input);
    await this.service.rateLimit('organization-analytics-' + command.action, uid, command.action === 'capture' ? 12 : 80);
    return this.analytics.command(uid, workspaceId, command);
  }
}
