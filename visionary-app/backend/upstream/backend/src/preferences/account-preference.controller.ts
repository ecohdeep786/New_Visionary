import { Body, Controller, Get, Header, Patch, Req } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Request } from 'express';
import { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import { ProductRequestAuthority } from '../auth/firebase-product/request-authority';
import { AccountPreferenceService } from './account-preference.service';

@Controller('account/preferences')
export class AccountPreferenceController extends ProductRequestAuthority {
  constructor(accounts: FirebaseProductService, config: ConfigService, private readonly preferences: AccountPreferenceService) {
    super(accounts, config);
  }

  @Get()
  @Header('Cache-Control', 'private, no-store')
  async read(@Req() req: Request) {
    const { uid } = await this.commandAccount(req, false);
    await this.service.rateLimit('account-preference-read', uid, 120);
    return this.preferences.read(uid);
  }

  @Patch()
  @Header('Cache-Control', 'private, no-store')
  async select(@Req() req: Request, @Body() input: unknown) {
    this.csrf(req);
    const { uid } = await this.commandAccount(req, true);
    await this.service.rateLimit('account-preference-write', uid, 40);
    return this.preferences.select(uid, input);
  }
}
