import { Controller, Get, Header, Param, Req } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import { ProductRequestAuthority } from '../auth/firebase-product/request-authority';
import { careerId, portfolioUnavailable } from './career-contract';
import { PortfolioService } from './portfolio.service';

@Controller('portfolio/shares')
export class PortfolioController extends ProductRequestAuthority {
  constructor(accounts: FirebaseProductService, config: ConfigService, private readonly portfolio: PortfolioService) { super(accounts, config); }

  @Get(':shareId')
  @Header('Cache-Control', 'no-store')
  @Header('X-Robots-Tag', 'noindex, nofollow')
  async read(@Req() req: Request, @Param('shareId') id: string) {
    const { uid } = await this.commandAccount(req, false);
    if (this.config.get('DATA_CAREER_ENABLED') !== 'true') throw portfolioUnavailable();
    await this.service.rateLimit('portfolio-recipient-read', uid, 90);
    return this.portfolio.read(uid, careerId(id));
  }
}
