import {
  BadRequestException, Body, Controller, Get, Header, HttpCode, NotFoundException, Param, Post, Query, Req,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ActivityKind, ActivityStatus } from '@prisma/client';
import { Request } from 'express';
import { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import { ProductRequestAuthority } from '../auth/firebase-product/request-authority';
import { observeContinuityRequest } from '../platform/product-request-reference';
import { activeProjectAccount } from '../projects/project-types';
import { continuityId, Operation } from './activity.contract';
import { ActivityService } from './activity.service';

@Controller('workspaces/:workspaceId/activities')
export class ActivityController extends ProductRequestAuthority {
  constructor(accounts: FirebaseProductService, config: ConfigService, private readonly activities: ActivityService) {
    super(accounts, config);
  }

  private async scope(req: Request, workspaceId: string, write = false) {
    continuityId(workspaceId);
    if (write) this.csrf(req);
    const { uid } = await this.commandAccount(req, write);
    if (this.config.get('DATA_CONTINUITY_ENABLED') !== 'true' || this.config.get('DATA_BUILD_PROJECTS_ENABLED') !== 'true' ||
        !activeProjectAccount(await this.service.me(uid))) {
      throw new NotFoundException('Activity continuity is unavailable.');
    }
    await this.service.rateLimit(write ? 'activity-command' : 'activity-read', uid, write ? 45 : 120);
    return { uid, workspaceId };
  }

  @Get()
  @Header('Cache-Control', 'no-store')
  async list(@Req() req: Request, @Param('workspaceId') workspaceId: string,
    @Query('after') after?: string, @Query('limit') limit = '20',
    @Query('status') status?: ActivityStatus, @Query('kind') kind?: ActivityKind, @Query('objectId') objectId?: string) {
    const scope = await this.scope(req, workspaceId);
    if (!/^(?:[1-9]|[1-4][0-9]|50)$/.test(limit) || status !== undefined && !Object.values(ActivityStatus).includes(status) ||
        kind !== undefined && !Object.values(ActivityKind).includes(kind)) throw new BadRequestException('Invalid activity filter.');
    return this.activities.list(scope, { after: after === undefined ? undefined : continuityId(after), limit: Number(limit), status, kind,
      objectId: objectId === undefined ? undefined : continuityId(objectId) });
  }

  @Get(':activityId')
  @Header('Cache-Control', 'no-store')
  async read(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Param('activityId') id: string) {
    const scope = await this.scope(req, workspaceId);
    observeContinuityRequest(req, 'activity');
    return this.activities.read(scope, continuityId(id));
  }

  @Get(':activityId/drafts/:draftId')
  @Header('Cache-Control', 'no-store')
  async readDraft(@Req() req: Request, @Param('workspaceId') workspaceId: string,
    @Param('activityId') id: string, @Param('draftId') draftId: string) {
    const scope = await this.scope(req, workspaceId);
    observeContinuityRequest(req, 'activity');
    return this.activities.readDraft(scope, continuityId(id), continuityId(draftId));
  }

  private async write(req: Request, workspaceId: string, operation: Operation, input: unknown, id?: string) {
    const scope = await this.scope(req, workspaceId, true);
    const observation = observeContinuityRequest(req, 'checkpoint');
    const result = await this.activities.command(scope, operation, input, id === undefined ? undefined : continuityId(id));
    observation.replayed = result.replayed === true;
    return result;
  }

  @Post()
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  ensure(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Body() input: unknown) {
    return this.write(req, workspaceId, 'ensure', input);
  }

  @Post(':activityId/checkpoints')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  checkpoint(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Param('activityId') id: string, @Body() input: unknown) {
    return this.write(req, workspaceId, 'checkpoint', input, id);
  }

  @Post(':activityId/complete')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  complete(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Param('activityId') id: string, @Body() input: unknown) {
    return this.write(req, workspaceId, 'complete', input, id);
  }

  @Post(':activityId/abandon')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  abandon(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Param('activityId') id: string, @Body() input: unknown) {
    return this.write(req, workspaceId, 'abandon', input, id);
  }

  @Post(':activityId/drafts')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  draft(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Param('activityId') id: string, @Body() input: unknown) {
    return this.write(req, workspaceId, 'draft', input, id);
  }
}
