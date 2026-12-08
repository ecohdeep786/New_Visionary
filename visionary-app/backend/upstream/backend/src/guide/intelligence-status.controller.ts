import { Controller, Get, Header, Req } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import { ProductRequestAuthority } from '../auth/firebase-product/request-authority';
import { IntelligenceGateway } from './intelligence-gateway';

@Controller('system/intelligence')
export class IntelligenceStatusController extends ProductRequestAuthority {
  constructor(accounts: FirebaseProductService, config: ConfigService, private readonly gateway: IntelligenceGateway) {
    super(accounts, config);
  }

  @Get('status')
  @Header('Cache-Control', 'no-store')
  async status(@Req() req: Request) {
    const { uid } = await this.commandAccount(req, false);
    await this.service.rateLimit('intelligence-status', uid, 60);
    return this.gateway.status();
  }
}
