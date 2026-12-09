import { BadRequestException, Body, Controller, Get, Header, Param, Post, Query, Req, Res, StreamableFile, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import { ProductRequestAuthority } from '../auth/firebase-product/request-authority';
import { PrivacyJobsService } from './privacy-jobs.service';

@Controller('account/privacy')
export class PrivacyJobsController extends ProductRequestAuthority {
  constructor(accounts: FirebaseProductService, config: ConfigService, private readonly jobs: PrivacyJobsService) {
    super(accounts, config);
  }

  @Get('requests')
  @Header('Cache-Control', 'private, no-store')
  async requests(@Req() req: Request, @Query('version') version?: string) {
    const { uid } = await this.commandAccount(req, false);
    if (version !== undefined && version !== '1' && version !== '2') throw new BadRequestException('Invalid privacy export version.');
    await this.service.rateLimit('privacy-job-status', uid, 60);
    return this.jobs.status(uid, version === '2' ? 2 : 1);
  }

  @Get('exports/:exportId')
  @Header('Cache-Control', 'private, no-store')
  async status(@Req() req: Request, @Param('exportId') id: string) {
    const { uid } = await this.commandAccount(req, false);
    await this.service.rateLimit('privacy-job-status', uid, 60);
    return this.jobs.detail(uid, id);
  }

  @Get('exports/:exportId/download')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  async download(@Req() req: Request, @Param('exportId') id: string) {
    const session = await this.commandAccount(req, false);
    await this.service.rateLimit('privacy-job-download', session.uid, 6);
    const { bytes, archiveVersion } = await this.jobs.download(session.uid, id, async () => {
      const current = await this.commandAccount(req, false);
      if (current.sessionId !== session.sessionId || current.authSessionVersion !== session.authSessionVersion) throw new UnauthorizedException();
    });
    const filename = archiveVersion === 2 ? 'visionary-saved-work.json' : 'visionary-saved-lessons.json';
    return new StreamableFile(bytes, {
      type: 'application/json', disposition: 'attachment; filename="' + filename + '"', length: bytes.length,
    });
  }

  @Post('exports')
  @Header('Cache-Control', 'private, no-store')
  async startExport(@Req() req: Request, @Body() input: unknown, @Res({ passthrough: true }) res: Response) {
    this.csrf(req);
    const { uid } = await this.commandAccount(req, false);
    await this.service.rateLimit('privacy-job-export', uid, 5);
    const result = await this.jobs.request(uid, 'export', input);
    res.status(result.created ? 201 : 200);
    return result;
  }

  @Post('deletions')
  @Header('Cache-Control', 'private, no-store')
  async requestDeletion(@Req() req: Request, @Body() input: unknown, @Res({ passthrough: true }) res: Response) {
    this.csrf(req);
    const { uid, authenticatedAt } = await this.commandAccount(req, false);
    await this.service.rateLimit('privacy-job-deletion', uid, 4);
    const age = Date.now() / 1000 - authenticatedAt;
    if (!Number.isSafeInteger(authenticatedAt) || age < 0 || age > 300) {
      throw new UnauthorizedException('Sign in again before requesting account deletion.');
    }
    const result = await this.jobs.request(uid, 'deletion', input);
    res.status(result.created ? 201 : 200);
    return result;
  }
}
