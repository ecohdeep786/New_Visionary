import { Body, Controller, Get, Header, Param, Post, Query, Req, Res, StreamableFile, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import { ProductRequestAuthority } from '../auth/firebase-product/request-authority';
import { reportExportCommand, reportExportFilename, reportExportQuery } from './organization-export.contract';
import { OrganizationExportService } from './organization-export.service';

@Controller('workspaces/:workspaceId/organization/analytics/exports')
export class OrganizationExportController extends ProductRequestAuthority {
  constructor(accounts: FirebaseProductService, config: ConfigService, private readonly reports: OrganizationExportService) {
    super(accounts, config);
  }

  @Get()
  @Header('Cache-Control', 'private, no-store')
  async status(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Query() query: unknown) {
    const { uid } = await this.commandAccount(req, false);
    await this.service.rateLimit('organization-report-status', uid, 90);
    return this.reports.status(uid, workspaceId, reportExportQuery(query));
  }

  @Post()
  @Header('Cache-Control', 'private, no-store')
  async start(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Body() input: unknown,
    @Res({ passthrough: true }) response: Response) {
    this.csrf(req);
    const { uid } = await this.commandAccount(req, false);
    await this.service.rateLimit('organization-report-start', uid, 8);
    const reply = await this.reports.start(uid, workspaceId, reportExportCommand(input));
    response.status(reply.created ? 201 : 200);
    return reply;
  }

  @Get(':id/download')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  async download(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Param('id') id: string) {
    const session = await this.commandAccount(req, false);
    await this.service.rateLimit('organization-report-download', session.uid, 12);
    const bytes = await this.reports.download(session.uid, workspaceId, id, async () => {
      const current = await this.commandAccount(req, false);
      if (current.sessionId !== session.sessionId || current.authSessionVersion !== session.authSessionVersion) throw new UnauthorizedException();
    });
    return new StreamableFile(bytes, { type: 'application/json', disposition: 'attachment; filename="' + reportExportFilename + '"', length: bytes.length });
  }
}
