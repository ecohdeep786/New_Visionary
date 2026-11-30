import { Body, Controller, Header, HttpCode, Post, Req } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Request } from 'express';
import { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import { ProductRequestAuthority } from '../auth/firebase-product/request-authority';
import { WorkspaceMembershipService } from './workspace-membership.service';

@Controller('account/workspaces')
export class WorkspaceMembershipController extends ProductRequestAuthority {
  constructor(accounts: FirebaseProductService, config: ConfigService, private readonly memberships: WorkspaceMembershipService) {
    super(accounts, config);
  }

  @Post('leave')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async leave(@Req() req: Request, @Body() input: unknown) {
    this.csrf(req);
    const { uid } = await this.commandAccount(req, false);
    return this.memberships.leave(uid, input);
  }
}
