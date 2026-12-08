import { Body, Controller, Get, Header, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import { ProductRequestAuthority } from '../auth/firebase-product/request-authority';
import { classroomProfileRole } from '../classroom/classroom-contract';
import { inboxPosition, inboxQuery, readAllCommand, readCommand, savePosition, updateId, updateMissing } from './account-updates.contract';
import { NotificationService, type NotificationActor } from './notification.service';

@Controller('account/notifications')
export class NotificationController extends ProductRequestAuthority {
  constructor(accounts: FirebaseProductService, config: ConfigService, private readonly notices: NotificationService) {
    super(accounts, config);
  }

  private async actor(req: Request, write = false): Promise<NotificationActor> {
    if (write) this.csrf(req);
    const { uid } = await this.commandAccount(req, write);
    if (this.config.get('DATA_NOTIFICATIONS_ENABLED') !== 'true') throw updateMissing();
    await this.service.rateLimit(write ? 'notifications-write' : 'notifications-read', uid, write ? 90 : 180);
    const role = this.config.get('DATA_CLASSROOM_ENABLED') === 'true'
      ? classroomProfileRole(await this.service.me(uid)) : null;
    return { uid, role };
  }

  @Get()
  @Header('Cache-Control', 'no-store')
  async inbox(@Req() req: Request, @Query() query: unknown) {
    return this.notices.inbox(await this.actor(req), inboxQuery(query));
  }

  @Get('summary')
  @Header('Cache-Control', 'no-store')
  async summary(@Req() req: Request) {
    return this.notices.summary(await this.actor(req));
  }

  @Post('position')
  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  async position(@Req() req: Request, @Body() input: unknown) {
    return this.notices.position(await this.actor(req, true), savePosition(input, inboxPosition));
  }

  @Post('read-all')
  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  async readAll(@Req() req: Request, @Body() input: unknown) {
    return this.notices.markAll(await this.actor(req, true), readAllCommand(input));
  }

  @Post(':notificationId/read')
  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  async read(@Req() req: Request, @Param('notificationId') id: string, @Body() input: unknown) {
    return this.notices.mark(await this.actor(req, true), updateId(id), readCommand(input));
  }
}
