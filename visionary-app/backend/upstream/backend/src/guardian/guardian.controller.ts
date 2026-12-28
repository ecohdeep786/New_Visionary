import { Body, Controller, Get, Header, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import { ConfigService } from '@nestjs/config';
import { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import { ProductRequestAuthority } from '../auth/firebase-product/request-authority';
import { guardianActor, guardianAskCommand, guardianDenied, guardianId, guardianLinkCommand, guardianNoticeCommand, guardianPage,
  guardianPositionCommand, guardianReportQuery, guardianReviewers, guardianRevokeCommand } from './guardian.contract';
import { GuardianService } from './guardian.service';

@Controller('workspaces/:workspaceId/guardian')
export class GuardianController extends ProductRequestAuthority {
  constructor(accounts: FirebaseProductService, config: ConfigService, private readonly guardian: GuardianService) { super(accounts, config); }

  private async actor(req: Request, workspaceId: string, write = false) {
    if (write) this.csrf(req);
    const { uid } = await this.commandAccount(req, false);
    if (this.config.get('DATA_GUARDIAN_ENABLED') !== 'true') throw guardianDenied();
    const actor = guardianActor(await this.service.me(uid), workspaceId);
    if (!actor.role && !guardianReviewers(this.config).has(uid)) throw guardianDenied();
    await this.service.rateLimit(write ? 'guardian-write' : 'guardian-read', uid, write ? 60 : 180);
    return actor;
  }

  @Get('links')
  @Header('Cache-Control', 'private, no-store')
  async links(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Query() query: unknown) {
    return this.guardian.links(await this.actor(req, workspaceId), guardianPage(query).after);
  }

  @Post('links')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  async saveLink(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Body() body: unknown) {
    const actor = await this.actor(req, workspaceId, true);
    const input = guardianLinkCommand(body);
    if (input.action === 'invite' || input.action === 'claim' || input.action === 'consent' || input.action === 'capture') {
      await this.service.rateLimit('guardian-' + input.action, actor.uid, 12);
    }
    return this.guardian.command(actor, input);
  }

  @Get('links/:linkId/review')
  @Header('Cache-Control', 'private, no-store')
  async review(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Param('linkId') id: string) {
    return this.guardian.review(await this.actor(req, workspaceId), guardianId(id));
  }

  @Post('links/:linkId/revoke')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  async revoke(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Param('linkId') id: string, @Body() body: unknown) {
    return this.guardian.revoke(await this.actor(req, workspaceId, true), guardianId(id), guardianRevokeCommand(body));
  }

  @Get('children')
  @Header('Cache-Control', 'private, no-store')
  async children(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Query() query: unknown) {
    return this.guardian.links(await this.actor(req, workspaceId), guardianPage(query).after, true);
  }

  @Get('children/:childId/reports')
  @Header('Cache-Control', 'private, no-store')
  async reports(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Param('childId') id: string, @Query() query: unknown) {
    const { period, questionAfter } = guardianReportQuery(query);
    return this.guardian.reports(await this.actor(req, workspaceId), guardianId(id), period, questionAfter);
  }

  @Post('reports/position')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  async position(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Body() body: unknown) {
    return this.guardian.setPosition(await this.actor(req, workspaceId, true), guardianPositionCommand(body));
  }

  @Post('children/:childId/questions')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  async ask(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Param('childId') id: string, @Body() body: unknown) {
    return this.guardian.ask(await this.actor(req, workspaceId, true), guardianId(id), guardianAskCommand(body));
  }

  @Get('questions/:questionId')
  @Header('Cache-Control', 'private, no-store')
  async question(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Param('questionId') id: string) {
    return this.guardian.question(await this.actor(req, workspaceId), guardianId(id));
  }

  @Get('notifications')
  @Header('Cache-Control', 'private, no-store')
  async notifications(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Query() query: unknown) {
    return this.guardian.notifications(await this.actor(req, workspaceId), guardianPage(query));
  }

  @Post('notifications')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  async markRead(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Body() body: unknown) {
    return this.guardian.readNotification(await this.actor(req, workspaceId, true), guardianNoticeCommand(body));
  }
}
