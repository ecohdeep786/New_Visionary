import { Body, Controller, Get, Header, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import { ProductRequestAuthority } from '../auth/firebase-product/request-authority';
import { productRequestReference } from '../platform/product-request-reference';
import { casesQuery, intakeQuery, openCase, readCommand, saveIntake, savePosition, sendMessage, supportDraft,
  supportPosition, threadQuery, updateId, updateMissing } from './account-updates.contract';
import { SupportService } from './support.service';

@Controller('account/support')
export class SupportController extends ProductRequestAuthority {
  constructor(accounts: FirebaseProductService, config: ConfigService, private readonly support: SupportService) {
    super(accounts, config);
  }

  private async actor(req: Request, write = false, opening = false) {
    if (write) this.csrf(req);
    const { uid } = await this.commandAccount(req, write);
    if (this.config.get('DATA_SUPPORT_CASES_ENABLED') !== 'true') throw updateMissing();
    await this.service.rateLimit(opening ? 'support-open' : write ? 'support-write' : 'support-read', uid, opening ? 8 : write ? 90 : 180);
    return uid;
  }

  @Get('cases')
  @Header('Cache-Control', 'no-store')
  async cases(@Req() req: Request, @Query() query: unknown) {
    return this.support.cases(await this.actor(req), casesQuery(query));
  }

  @Post('cases')
  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  async open(@Req() req: Request, @Body() input: unknown) {
    return this.support.open(await this.actor(req, true, true), openCase(input), productRequestReference(req)?.id);
  }

  @Get('intake')
  @Header('Cache-Control', 'no-store')
  async intake(@Req() req: Request, @Query() query: unknown) {
    return this.support.readIntake(await this.actor(req), intakeQuery(query));
  }

  @Post('intake')
  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  async saveIntake(@Req() req: Request, @Body() input: unknown) {
    return this.support.saveIntake(await this.actor(req, true), saveIntake(input));
  }

  @Get('cases/:caseId')
  @Header('Cache-Control', 'no-store')
  async thread(@Req() req: Request, @Param('caseId') id: string, @Query() query: unknown) {
    return this.support.thread(await this.actor(req), updateId(id), threadQuery(query));
  }

  @Post('cases/:caseId/draft')
  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  async draft(@Req() req: Request, @Param('caseId') id: string, @Body() input: unknown) {
    return this.support.draft(await this.actor(req, true), updateId(id), supportDraft(input));
  }

  @Get('cases/:caseId/draft')
  @Header('Cache-Control', 'no-store')
  async readDraft(@Req() req: Request, @Param('caseId') id: string) {
    return this.support.readDraft(await this.actor(req), updateId(id));
  }

  @Post('cases/:caseId/messages')
  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  async message(@Req() req: Request, @Param('caseId') id: string, @Body() input: unknown) {
    return this.support.send(await this.actor(req, true), updateId(id), sendMessage(input));
  }

  @Post('cases/:caseId/close')
  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  async close(@Req() req: Request, @Param('caseId') id: string, @Body() input: unknown) {
    return this.support.close(await this.actor(req, true), updateId(id), readCommand(input));
  }

  @Post('position')
  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  async position(@Req() req: Request, @Body() input: unknown) {
    return this.support.position(await this.actor(req, true), savePosition(input, supportPosition));
  }
}
