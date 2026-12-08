import { Body, Controller, Get, Header, Param, Patch, Req } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import { ProductRequestAuthority } from '../auth/firebase-product/request-authority';
import { AccountPreferenceService } from './account-preference.service';

@Controller('workspaces/:workspaceId/preferences')
export class WorkspacePreferenceController extends ProductRequestAuthority {
  constructor(accounts: FirebaseProductService, config: ConfigService, private readonly preferences: AccountPreferenceService) {
    super(accounts, config);
  }

  @Get()
  @Header('Cache-Control', 'private, no-store')
  async read(@Req() req: Request, @Param('workspaceId') id: string) {
    const { uid } = await this.commandAccount(req, false);
    await this.service.rateLimit('workspace-preferences-read', uid, 120);
    return this.preferences.readWorkspace(uid, id);
  }

  @Patch()
  @Header('Cache-Control', 'private, no-store')
  async update(@Req() req: Request, @Param('workspaceId') id: string, @Body() input: unknown) {
    this.csrf(req);
    const { uid } = await this.commandAccount(req, true);
    await this.service.rateLimit('workspace-preferences-write', uid, 60);
    return this.preferences.updateWorkspace(uid, id, input);
  }
}
