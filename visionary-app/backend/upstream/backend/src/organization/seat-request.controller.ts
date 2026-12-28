import { Body, Controller, Get, Header, Param, Post, Query, Req, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import { ProductRequestAuthority } from '../auth/firebase-product/request-authority';
import { seatCommand, seatHistoryQuery } from './seat-request.contract';
import { SeatRequestService } from './seat-request.service';

@Controller('workspaces/:workspaceId/organization/billing/seat-requests')
export class SeatRequestController extends ProductRequestAuthority {
  constructor(accounts: FirebaseProductService, config: ConfigService, private readonly seats: SeatRequestService) {
    super(accounts, config);
  }

  @Get()
  @Header('Cache-Control', 'private, no-store')
  async list(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Query() query: unknown) {
    const { uid } = await this.commandAccount(req, false);
    await this.service.rateLimit('organization-seat-requests-read', uid, 90);
    return this.seats.list(uid, workspaceId, seatHistoryQuery(query));
  }

  @Post()
  @Header('Cache-Control', 'private, no-store')
  async command(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Body() input: unknown,
    @Res({ passthrough: true }) response: Response) {
    this.csrf(req);
    const { uid } = await this.commandAccount(req, false);
    const command = seatCommand(input);
    await this.service.rateLimit('organization-seat-requests-' + command.action, uid, command.action === 'draft' ? 90 : 12);
    const receipt = await this.seats.command(uid, workspaceId, command);
    response.status(receipt.action === 'submit' && !receipt.replayed ? 201 : 200);
    return receipt;
  }
}
