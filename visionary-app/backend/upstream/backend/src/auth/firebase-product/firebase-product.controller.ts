import { isConsentVersion } from '../../consent/consent-types';
import { activeProjectAccount } from '../../projects/project-types';
import { Controller, Get, Header, Post, Patch, Optional, Req, Res, Body, Query, BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomBytes } from 'node:crypto';
import { Request, Response } from 'express';
import { FirebaseProductService } from './firebase-product.service';
import { hasDisplayNameEdit } from './display-name-draft';
import { ProductInvitationService } from '../../invitations/product-invitation.service';
import { ProductRequestAuthority } from './request-authority';
import { PersonalWorkspaceService } from '../../workspaces/personal-workspace.service';

@Controller('auth')
export class FirebaseProductController extends ProductRequestAuthority {
  constructor(service: FirebaseProductService, config: ConfigService,
    @Optional() private readonly invitations?: ProductInvitationService,
    @Optional() private readonly personal?: PersonalWorkspaceService) { super(service, config); }
  @Get('methods')
  methods() { return this.service.signInMethods(); }
  @Get('csrf')
  getCsrf(@Res({ passthrough: true }) res: Response) {
    const token = randomBytes(32).toString('hex');
    res.cookie(this.settings().csrf, token, { ...this.options(), maxAge: 3600000 }); return { token };
  }
  @Post('session')
  async login(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Body() body: any) {
    this.csrf(req);
    // Express does not trust client-supplied forwarded headers in this local server.
    await this.service.rateLimit('session-ip', req.ip || req.socket.remoteAddress || 'unknown', 20);
    const settings = this.settings();
    const result = await this.service.signIn(body?.idToken, { ip: req.ip || req.socket.remoteAddress || 'unknown', userAgent: req.get('User-Agent') || '' }, { cookie: req.cookies?.[settings.session], device: req.cookies?.[settings.device] });
    res.cookie(settings.session, result.cookie, { ...this.options(), maxAge: result.expiresIn });
    res.cookie(settings.device, result.device, { ...this.options(), maxAge: result.expiresIn });
    return result.profile;
  }
  @Get('me')
  @Header('Cache-Control', 'no-store')
  async me(@Req() req: Request, @Query('passive') passive?: string, @Query('libraryFeatures') libraryFeatures?: string,
    @Query('projectFeatures') projectFeatures?: string, @Query('workspaceFeatures') workspaceFeatures?: string) {
    if (projectFeatures !== undefined) {
      if (projectFeatures !== '1' || passive !== '1' || libraryFeatures !== undefined || workspaceFeatures !== undefined) throw new BadRequestException('Invalid project capability request.');
      const { uid } = await this.commandAccount(req, false);
      const profile = await this.service.me(uid);
      const privateProjects = this.config.get('DATA_BUILD_PROJECTS_ENABLED') === 'true' && activeProjectAccount(profile);
      const sources = privateProjects && this.config.get('DATA_PROJECT_SOURCE_EDITOR_ENABLED') === 'true';
      const runs = sources && this.config.get('DATA_BUILD_RUNS_ENABLED') === 'true';
      const policy = this.config.get('DATA_PROJECT_DOWNLOAD_CONSENT_VERSION');
      const downloads = privateProjects && this.config.get('DATA_PROJECT_UPLOADS_ENABLED') === 'true' &&
        this.config.get('DATA_PROJECT_DOWNLOADS_ENABLED') === 'true' && this.config.get('DATA_CONSENT_ENABLED') === 'true' &&
        isConsentVersion(policy);
      return { ...profile, workspace_features: {
        private_projects: privateProjects,
        ...(privateProjects && { private_project_review_version: 1 }),
        private_project_continuity: privateProjects && this.config.get('DATA_CONTINUITY_ENABLED') === 'true',
        private_project_source_editor: sources,
        private_project_copilot: sources && this.config.get('DATA_BUILD_COPILOT_ENABLED') === 'true',
        private_project_runs: runs,
        private_project_deployments: runs && this.config.get('DATA_BUILD_DEPLOYMENTS_ENABLED') === 'true',
        private_project_revision_files: privateProjects && this.config.get('DATA_PROJECT_UPLOADS_ENABLED') === 'true' &&
          this.config.get('DATA_PROJECT_REVISION_FILES_ENABLED') === 'true',
        private_project_downloads: downloads,
        ...(downloads && { private_project_download_policy: policy }),
        private_project_uploads: privateProjects && this.config.get('DATA_PROJECT_UPLOADS_ENABLED') === 'true',
      } };
    }
    if (passive !== undefined && passive !== '1') throw new BadRequestException('Use passive=1 for session observation.');
    if (libraryFeatures !== undefined) {
      if (libraryFeatures !== '1' || passive !== '1' || workspaceFeatures !== undefined) throw new BadRequestException('Invalid library capability request.');
      const { uid } = await this.commandAccount(req, false);
      const profile = await this.service.me(uid);
      return { ...profile, workspace_features: { published_library: this.config.get('DATA_PUBLISHED_LIBRARY_ENABLED') === 'true' && this.config.get('DATA_OVERVIEW_ENABLED') === 'true' } };
    }
    if (workspaceFeatures !== undefined) {
      if (workspaceFeatures !== '1' || passive !== '1') throw new BadRequestException('Unsupported workspace feature request.');
      const { uid } = await this.commandAccount(req, false);
      const profile = await this.service.me(uid);
      const workspace_features = this.invitations ? await this.invitations.workspaceFeatures(uid) : { accept_invitation: false };
      return { ...profile, workspace_features };
    }
    return this.service.me((await this.current(req, passive !== '1', 'account')).uid);
  }
  @Post('onboarding/draft')
  @Header('Cache-Control', 'no-store')
  async onboardingDraft(@Req() req: Request, @Body() body: unknown) {
    this.csrf(req);
    const { uid, authSessionVersion } = await this.commandAccount(req, false, 'account');
    await this.service.rateLimit('onboarding-draft', uid, 120);
    return this.service.saveOnboardingDraft(uid, body, authSessionVersion);
  }
  @Post('onboarding') async onboarding(@Req() req: Request, @Body() body: unknown) {
    this.csrf(req);
    const { uid, authSessionVersion } = await this.commandAccount(req, true, 'account');
    await this.service.rateLimit('profile', uid, 20);
    return this.service.completeOnboarding(uid, body, authSessionVersion,
      this.personal && (student => this.personal.provision(uid, { commandId: 'onboarding-v1', payload: { source: 'onboarding' } }, student)));
  }
  @Patch('profile')
  @Header('Cache-Control', 'no-store')
  async profile(@Req() req: Request, @Body() body: unknown) {
    this.csrf(req);
    const { uid, authSessionVersion } = await this.commandAccount(req);
    if (hasDisplayNameEdit(body)) {
      await this.service.rateLimit('profile-draft', uid, 60);
      return this.service.saveDisplayNameEdit(uid, body, authSessionVersion);
    }
    await this.service.rateLimit('profile', uid, 20);
    return this.service.updateProfile(uid, body, authSessionVersion);
  }
  @Post('onboarding/introduction') async introduction(@Req() req: Request, @Body() body: unknown) {
    this.csrf(req); const { uid, authSessionVersion } = await this.commandAccount(req); await this.service.rateLimit('profile', uid, 20); return this.service.completeIntroduction(uid, body, authSessionVersion);
  }
  @Post('logout-all') async logoutAll(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    this.csrf(req); const settings = this.settings();
    await this.service.logoutAll(req.cookies?.[settings.session], req.cookies?.[settings.device], req.get('X-Visionary-Account'), { ip: req.ip || req.socket.remoteAddress || 'unknown', userAgent: req.get('User-Agent') || '' });
    for (const name of [settings.session, settings.device, settings.csrf]) res.clearCookie(name, this.options()); return { ok: true };
  }
  @Post('logout') async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    this.csrf(req); const settings = this.settings();
    await this.service.logout(req.cookies?.[settings.device], req.get('X-Visionary-Account'), req.cookies?.[settings.session], { ip: req.ip || req.socket.remoteAddress || 'unknown', userAgent: req.get('User-Agent') || '' });
    for (const name of [settings.session, settings.device, settings.csrf]) res.clearCookie(name, this.options()); return { ok: true };
  }
}
