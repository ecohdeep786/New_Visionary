import { Body, Controller, Get, Header, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import { ProductRequestAuthority } from '../auth/firebase-product/request-authority';
import { canonicalCurriculumSelection, curriculumSelectionKey } from '../learning/curriculum-selection';
import { careerDirectionCommand, careerKindForProfile, careerId, careerUnavailable, careerWorkspace, evidenceCommand, goalCommand, goalQuery, pageQuery, pinQuery,
  mentoringCommand, reviewCommand, reviewVersionCommand, reviewVersionsQuery, revokeCommand, scopeQuery, shareCommand,
  sourceQuery, trackQuery } from './career-contract';
import { CareerService } from './career.service';
import { PortfolioService } from './portfolio.service';

@Controller('workspaces/:workspaceId/career')
export class CareerController extends ProductRequestAuthority {
  constructor(accounts: FirebaseProductService, config: ConfigService, private readonly career: CareerService,
    private readonly portfolio: PortfolioService) { super(accounts, config); }

  private async actor(req: Request, workspace: string, write = false, share = false) {
    if (write) this.csrf(req);
    const { uid } = await this.commandAccount(req, write);
    if (this.config.get('DATA_CAREER_ENABLED') !== 'true') throw careerUnavailable();
    const profile = await this.service.me(uid);
    const goalKind = careerKindForProfile(profile);
    const expectedKind = req.body?.goalKind === undefined ? 'professional' : req.body.goalKind;
    if (!goalKind || write && expectedKind !== goalKind) throw careerUnavailable();
    await this.service.rateLimit(share ? 'portfolio-write' : write ? 'career-write' : 'career-read', uid, share ? 12 : write ? 90 : 150);
    const selection = goalKind === 'professional' && this.config.get('DATA_PERSONAL_CURRICULUM_ENABLED') === 'true'
      ? canonicalCurriculumSelection(profile) : null;
    return { uid, workspaceId: careerWorkspace(workspace), goalKind,
      ...(selection?.kind === 'professional' && { trackSelection: curriculumSelectionKey(selection) }) };
  }

  @Get('goals')
  @Header('Cache-Control', 'no-store')
  async goals(@Req() req: Request, @Param('workspaceId') workspace: string, @Query() query: unknown) {
    return this.career.goals(await this.actor(req, workspace), goalQuery(query));
  }

  @Get('tracks')
  @Header('Cache-Control', 'no-store')
  async tracks(@Req() req: Request, @Param('workspaceId') workspace: string, @Query() query: unknown) {
    return this.career.tracks(await this.actor(req, workspace), trackQuery(query));
  }

  @Post('goals')
  @HttpCode(200)
  async save(@Req() req: Request, @Param('workspaceId') workspace: string, @Body() input: unknown) {
    return this.career.save(await this.actor(req, workspace, true), goalCommand(input));
  }

  @Post('directions/:directionId')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async saveDirection(@Req() req: Request, @Param('workspaceId') workspace: string,
    @Param('directionId') direction: string, @Body() input: unknown) {
    return this.career.saveDirection(await this.actor(req, workspace, true), careerId(direction), careerDirectionCommand(input));
  }

  @Post('directions/:directionId/goal')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async createGoalFromDirection(@Req() req: Request, @Param('workspaceId') workspace: string,
    @Param('directionId') direction: string, @Body() input: unknown) {
    return this.career.createGoalFromDirection(await this.actor(req, workspace, true), careerId(direction), mentoringCommand(input));
  }

  @Post('goals/:goalId/mentoring')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async mentoring(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('goalId') goal: string, @Body() input: unknown) {
    return this.career.openMentoring(await this.actor(req, workspace, true), careerId(goal), mentoringCommand(input));
  }

  @Get('goals/:goalId/evidence')
  @Header('Cache-Control', 'no-store')
  async evidence(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('goalId') goal: string, @Query() query: unknown) {
    return this.career.evidence(await this.actor(req, workspace), careerId(goal), pageQuery(query));
  }

  @Post('goals/:goalId/evidence')
  @HttpCode(200)
  async addEvidence(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('goalId') goal: string, @Body() input: unknown) {
    return this.career.addEvidence(await this.actor(req, workspace, true), careerId(goal), evidenceCommand(input));
  }

  @Get('self-reviews')
  @Header('Cache-Control', 'no-store')
  async review(@Req() req: Request, @Param('workspaceId') workspace: string, @Query() query: unknown) {
    return this.career.review(await this.actor(req, workspace), scopeQuery(query).goal);
  }

  @Post('self-reviews')
  @HttpCode(200)
  async saveReview(@Req() req: Request, @Param('workspaceId') workspace: string, @Body() input: unknown) {
    return this.career.saveReview(await this.actor(req, workspace, true), reviewCommand(input));
  }

  @Get('self-reviews/versions')
  @Header('Cache-Control', 'no-store')
  async reviewVersions(@Req() req: Request, @Param('workspaceId') workspace: string, @Query() query: unknown) {
    return this.career.reviewVersions(await this.actor(req, workspace), reviewVersionsQuery(query));
  }

  @Post('self-reviews/versions')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async saveReviewVersion(@Req() req: Request, @Param('workspaceId') workspace: string, @Body() input: unknown) {
    return this.career.saveReviewVersion(await this.actor(req, workspace, true), reviewVersionCommand(input));
  }

  @Get('sources')
  @Header('Cache-Control', 'no-store')
  async sources(@Req() req: Request, @Param('workspaceId') workspace: string, @Query() query: unknown) {
    return this.career.sources(await this.actor(req, workspace), sourceQuery(query));
  }

  @Get('sources/revisions')
  @Header('Cache-Control', 'no-store')
  async revisions(@Req() req: Request, @Param('workspaceId') workspace: string, @Query() query: unknown) {
    return this.career.revisions(await this.actor(req, workspace), pinQuery(query));
  }

  @Get('portfolio/preview')
  @Header('Cache-Control', 'no-store')
  async preview(@Req() req: Request, @Param('workspaceId') workspace: string, @Query() query: unknown) {
    const actor = await this.actor(req, workspace);
    const pin = pinQuery(query);
    if (pin.revision === null || pin.after !== null) throw careerUnavailable();
    return this.portfolio.preview(actor, { projectId: pin.projectId, revision: pin.revision });
  }

  @Get('portfolio/shares')
  @Header('Cache-Control', 'no-store')
  async shares(@Req() req: Request, @Param('workspaceId') workspace: string, @Query() query: unknown) {
    const { goal, after } = scopeQuery(query);
    return this.portfolio.list(await this.actor(req, workspace), goal, after);
  }

  @Post('portfolio/shares')
  @HttpCode(200)
  async share(@Req() req: Request, @Param('workspaceId') workspace: string, @Body() input: unknown) {
    return this.portfolio.share(await this.actor(req, workspace, true, true), shareCommand(input));
  }

  @Post('portfolio/shares/:shareId/revoke')
  @HttpCode(200)
  async revoke(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('shareId') id: string, @Body() input: unknown) {
    return this.portfolio.revoke(await this.actor(req, workspace, true), careerId(id), revokeCommand(input));
  }
}
