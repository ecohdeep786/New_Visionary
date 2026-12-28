import { BadRequestException, Body, Controller, Get, Header, HttpCode, NotFoundException, Param, Post, Query, Req } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import { ProductRequestAuthority } from '../auth/firebase-product/request-authority';
import { classroomProfileRole } from '../classroom/classroom-contract';
import { careerKindForProfile } from '../career/career-contract';
import { learningId } from '../learning/learning.contract';
import { observeContinuityRequest } from '../platform/product-request-reference';
import { activeProjectAccount } from '../projects/project-types';
import { migrationBatch, migrationClassroomQuery, migrationCommit, migrationProjectQuery, migrationReviewQuery, migrationSeatQuery, migrationSession, migrationStatusQuery, migrationStudyQuery } from './local-migration.contract';
import { LocalMigrationService } from './local-migration.service';
import { stageClassroomPreview, stageDraftCommand, stageProfileQuery } from './stage-transfer.contract';
import { mentorClassroomQuery, mentorHistoryCommand, mentorHistoryQuery } from './mentor-history.contract';
import { curriculumDraftCommand, curriculumDraftQuery } from './curriculum-draft.contract';
import { earlierSubmissionPreview, earlierSubmissionQuery } from './classroom-submission-transfer.contract';

@Controller('account/migration/local')
export class LocalMigrationController extends ProductRequestAuthority {
  constructor(accounts: FirebaseProductService, config: ConfigService, private readonly migrations: LocalMigrationService) {
    super(accounts, config);
  }

  private async actor(req: Request, operation: string, limit: number, write = false) {
    if (this.config.get('DATA_LOCAL_MIGRATION_ENABLED') !== 'true') throw new NotFoundException('Device transfer is unavailable.');
    if (write) this.csrf(req);
    const { uid } = await this.commandAccount(req, write);
    await this.service.rateLimit('device-transfer-' + operation, uid, limit);
    const account = await this.service.me(uid);
    const classroomRole = classroomProfileRole(account);
    if (!account.onboarding_complete || !(['student', 'professional', 'organization'].includes(account.identity) || classroomRole === 'teacher')) {
      throw new NotFoundException('Device transfer is unavailable for this workspace.');
    }
    return { uid, role: account.identity, classworkEligible: classroomRole === 'learner', projectEligible: activeProjectAccount(account),
      careerEligible: careerKindForProfile(account) !== null };
  }

  private migrationId(value: string) {
    if (!learningId.test(value)) throw new BadRequestException('Invalid device transfer reference.');
    return value;
  }

  @Get('status')
  @Header('Cache-Control', 'no-store')
  async status(@Req() req: Request, @Query() query: Record<string, unknown>) {
    const { uid, role, classworkEligible, projectEligible, careerEligible } = await this.actor(req, 'status', 60);
    return this.migrations.read(uid, role, migrationStatusQuery(query), classworkEligible, projectEligible, careerEligible);
  }

  @Get('curriculum-drafts')
  @Header('Cache-Control', 'no-store')
  async curriculumDrafts(@Req() req: Request, @Query() query: Record<string, unknown>) {
    const { uid, role } = await this.actor(req, 'curriculum-drafts', 60);
    return this.migrations.curriculumDrafts(uid, role, curriculumDraftQuery(query));
  }

  @Post('curriculum-drafts/labels')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async saveCurriculumDraft(@Req() req: Request, @Body() input: unknown) {
    const { uid, role } = await this.actor(req, 'curriculum-draft-labels', 60, true);
    return this.migrations.saveCurriculumDraft(uid, role, curriculumDraftCommand(input));
  }

  @Get('stage-profile')
  @Header('Cache-Control', 'no-store')
  async stageProfile(@Req() req: Request, @Query() query: Record<string, unknown>) {
    const { uid, role, classworkEligible } = await this.actor(req, 'stage-profile', 60);
    return this.migrations.stageProfile(uid, role, stageProfileQuery(query), classworkEligible);
  }

  @Post('stage-profile/classroom-preview')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async stageClassrooms(@Req() req: Request, @Body() input: unknown) {
    const { uid, role, classworkEligible } = await this.actor(req, 'stage-classroom-preview', 60, true);
    return this.migrations.previewStageClassrooms(uid, role, stageClassroomPreview(input), classworkEligible);
  }

  @Post('stage-profile/draft')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async stageDraft(@Req() req: Request, @Body() input: unknown) {
    const { uid, role } = await this.actor(req, 'stage-draft', 60, true);
    return this.migrations.saveStageProfileDraft(uid, role, stageDraftCommand(input));
  }

  @Get('mentor-history')
  @Header('Cache-Control', 'no-store')
  async mentorHistory(@Req() req: Request, @Query() query: Record<string, unknown>) {
    const { uid, role, classworkEligible } = await this.actor(req, 'mentor-history', 60);
    return this.migrations.mentorHistory(uid, role, mentorHistoryQuery(query), classworkEligible);
  }

  @Get('mentor-classroom-preview')
  @Header('Cache-Control', 'no-store')
  async previewMentorClassrooms(@Req() req: Request, @Query() query: Record<string, unknown>) {
    const { uid, classworkEligible } = await this.actor(req, 'mentor-classroom-preview', 60);
    return this.migrations.previewMentorClassrooms(uid, mentorClassroomQuery(query), classworkEligible);
  }

  @Post('mentor-history/settings')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async mentorSettings(@Req() req: Request, @Body() input: unknown) {
    const { uid, role } = await this.actor(req, 'mentor-history-settings', 20, true);
    return this.migrations.saveMentorHistorySettings(uid, role, mentorHistoryCommand(input));
  }

  @Get('classroom-preview')
  @Header('Cache-Control', 'no-store')
  async previewClassroom(@Req() req: Request, @Query() query: Record<string, unknown>) {
    const { uid, classworkEligible } = await this.actor(req, 'classroom-preview', 60);
    return this.migrations.previewClassroom(uid, migrationClassroomQuery(query), classworkEligible);
  }

  @Get('project-preview')
  @Header('Cache-Control', 'no-store')
  async previewProjects(@Req() req: Request, @Query() query: Record<string, unknown>) {
    const { uid, role, projectEligible } = await this.actor(req, 'project-preview', 60);
    if (!projectEligible) throw new NotFoundException('Build transfer is unavailable.');
    return this.migrations.previewProjects(uid, role, migrationProjectQuery(query));
  }

  @Get('teacher-review-preview')
  @Header('Cache-Control', 'no-store')
  async previewReviews(@Req() req: Request, @Query() query: Record<string, unknown>) {
    const { uid, role } = await this.actor(req, 'teacher-review-preview', 60);
    return this.migrations.previewReviews(uid, role, migrationReviewQuery(query));
  }

  @Get('seat-requests')
  @Header('Cache-Control', 'no-store')
  async earlierSeats(@Req() req: Request, @Query() query: Record<string, unknown>) {
    const { uid, role } = await this.actor(req, 'earlier-seats', 60);
    return this.migrations.earlierSeats(uid, role, migrationSeatQuery(query));
  }

  @Get('classroom-studies')
  @Header('Cache-Control', 'no-store')
  async earlierStudies(@Req() req: Request, @Query() query: Record<string, unknown>) {
    const { uid, classworkEligible } = await this.actor(req, 'classroom-studies', 60);
    return this.migrations.earlierStudies(uid, migrationStudyQuery(query), classworkEligible);
  }

  @Post('classroom-submissions/preview')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async previewSubmissions(@Req() req: Request, @Body() input: unknown) {
    const { uid, classworkEligible } = await this.actor(req, 'classroom-submission-preview', 60, true);
    return this.migrations.previewSubmissions(uid, earlierSubmissionPreview(input), classworkEligible);
  }

  @Get('classroom-submissions')
  @Header('Cache-Control', 'no-store')
  async earlierSubmissions(@Req() req: Request, @Query() input: Record<string, unknown>) {
    const { uid, classworkEligible } = await this.actor(req, 'classroom-submissions', 60);
    return this.migrations.earlierSubmissions(uid, earlierSubmissionQuery(input), classworkEligible);
  }

  @Post('sessions')
  @Header('Cache-Control', 'no-store')
  async begin(@Req() req: Request, @Body() input: unknown) {
    const { uid, role, classworkEligible, projectEligible, careerEligible } = await this.actor(req, 'start', 12, true);
    return this.migrations.begin(uid, migrationSession(input, uid, role), classworkEligible, projectEligible, careerEligible);
  }

  @Post(':migrationId/batches')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async batch(@Req() req: Request, @Param('migrationId') migrationId: string, @Body() input: unknown) {
    const { uid, role, classworkEligible, projectEligible, careerEligible } = await this.actor(req, 'batch', 24, true);
    const batch = migrationBatch(input);
    const email = role === 'organization' && batch.kind === 'seatRequests'
      ? (await this.service.currentVerifiedAccountEmail(uid)).verifiedEmail : undefined;
    const observation = observeContinuityRequest(req, 'migrationBatch');
    const result = await this.migrations.batch(uid, role, this.migrationId(migrationId), batch, classworkEligible, email, projectEligible, careerEligible);
    observation.replayed = result.replayed;
    return result;
  }

  @Post(':migrationId/commit')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async commit(@Req() req: Request, @Param('migrationId') migrationId: string, @Body() input: unknown) {
    const { uid, role, classworkEligible, projectEligible, careerEligible } = await this.actor(req, 'commit', 12, true);
    const observation = observeContinuityRequest(req, 'migrationComplete');
    return this.migrations.commit(uid, role, this.migrationId(migrationId), migrationCommit(input), classworkEligible,
      replayed => { observation.replayed = replayed; }, projectEligible, careerEligible);
  }
}
