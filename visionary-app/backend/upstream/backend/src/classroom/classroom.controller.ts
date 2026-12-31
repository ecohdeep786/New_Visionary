import { Body, Controller, Get, Header, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import { ProductRequestAuthority } from '../auth/firebase-product/request-authority';
import { GuideService } from '../guide/guide.service';
import { assignmentDraft, assignmentLifecycle, assignmentPublish, classroomActor, classroomCurriculumQuery, classroomId, classroomPage, classroomReceipt, classroomStudyVersion,
  classroomUnavailable, classroomVersion, createClassroom, manageClassroom, gradebookPreference, gradebookQuery, workMark, joinClassroom, joinApproval, learnerDirectoryQuery, preparationAssignment, preparationDraft, releaseReview, reviewDraft,
  reviewQueueQuery, studyAttempt, studyGuide, classroomCover, classroomCodeChange, teacherComments, newAnnouncement, changeAnnouncement,
  studyPosition, submissionHistoryQuery, workDraft, type ClassroomActor } from './classroom-contract';
import { ClassroomGradebookService } from './classroom-gradebook.service';
import { ClassroomCurriculumService } from './classroom-curriculum';
import { ClassroomTeachingService } from './classroom-teaching.service';
import { ClassroomPreparationService } from './classroom-preparation.service';
import { ClassroomService } from './classroom.service';
import { ClassworkStudyService } from './classwork-study.service';
import { ClassworkService } from './classwork.service';

@Controller('workspaces/:workspaceId')
export class ClassroomController extends ProductRequestAuthority {
  constructor(accounts: FirebaseProductService, config: ConfigService, private readonly classrooms: ClassroomService,
    private readonly classwork: ClassworkService, private readonly gradebooks: ClassroomGradebookService,
    private readonly studies: ClassworkStudyService, private readonly curriculum: ClassroomCurriculumService,
    private readonly teaching: ClassroomTeachingService, private readonly guide: GuideService,
    private readonly preparations: ClassroomPreparationService) { super(accounts, config); }

  private async actor(req: Request, workspace: string, write = false): Promise<ClassroomActor> {
    if (write) this.csrf(req);
    const { uid } = await this.commandAccount(req, write);
    if (this.config.get('DATA_CLASSROOM_ENABLED') !== 'true') throw classroomUnavailable();
    const active = classroomActor(uid, workspace, await this.service.me(uid));
    if (!active) throw classroomUnavailable();
    await this.service.rateLimit(write ? 'classroom-write' : 'classroom-read', uid, write ? 60 : 120);
    return active;
  }

  @Get('classroom/preparations')
  @Header('Cache-Control', 'no-store')
  async preparationList(@Req() req: Request, @Param('workspaceId') workspace: string, @Query() query: Record<string, unknown>) {
    return this.preparations.list(await this.actor(req, workspace), classroomPage(query));
  }

  @Post('classroom/preparations')
  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  async createPreparation(@Req() req: Request, @Param('workspaceId') workspace: string, @Body() input: unknown) {
    return this.preparations.create(await this.actor(req, workspace, true), preparationDraft(input, true));
  }

  @Get('classroom/preparations/:preparationId')
  @Header('Cache-Control', 'no-store')
  async preparation(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('preparationId') id: string) {
    return this.preparations.read(await this.actor(req, workspace), classroomId(id));
  }

  @Post('classroom/preparations/:preparationId')
  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  async savePreparation(@Req() req: Request, @Param('workspaceId') workspace: string,
    @Param('preparationId') id: string, @Body() input: unknown) {
    return this.preparations.save(await this.actor(req, workspace, true), classroomId(id), preparationDraft(input));
  }

  @Post('classroom/preparations/:preparationId/assignment')
  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  async assignPreparation(@Req() req: Request, @Param('workspaceId') workspace: string,
    @Param('preparationId') id: string, @Body() input: unknown) {
    return this.preparations.copyToClass(await this.actor(req, workspace, true), classroomId(id), preparationAssignment(input));
  }

  @Get('classes')
  @Header('Cache-Control', 'no-store')
  async list(@Req() req: Request, @Param('workspaceId') workspace: string, @Query() query: Record<string, unknown>) {
    const { archived, ...page } = query;
    if (archived !== undefined && archived !== 'true') throw classroomUnavailable();
    return this.classrooms.list(await this.actor(req, workspace), classroomPage(page), archived === 'true');
  }

  @Get('classes/file-assignments')
  @Header('Cache-Control', 'private, no-store')
  async fileAssignments(@Req() req: Request, @Param('workspaceId') workspace: string, @Query() query: Record<string, unknown>) {
    const { file, ...page } = query;
    return this.classrooms.fileAssignments(await this.actor(req, workspace), classroomId(file), classroomPage(page));
  }

  @Get('classroom/library')
  @Header('Cache-Control', 'no-store')
  async library(@Req() req: Request, @Param('workspaceId') workspace: string, @Query() query: Record<string, unknown>) {
    return this.curriculum.browse(await this.actor(req, workspace), classroomCurriculumQuery(query));
  }

  @Get('classroom/insights')
  @Header('Cache-Control', 'no-store')
  async insights(@Req() req: Request, @Param('workspaceId') workspace: string, @Query() query: Record<string, unknown>) {
    return this.teaching.insights(await this.actor(req, workspace), classroomPage(query));
  }

  @Get('learners')
  @Header('Cache-Control', 'no-store')
  async learners(@Req() req: Request, @Param('workspaceId') workspace: string, @Query() query: Record<string, unknown>) {
    return this.teaching.learners(await this.actor(req, workspace), learnerDirectoryQuery(query));
  }

  @Get('classes/:classId/announcements')
  @Header('Cache-Control', 'no-store')
  async announcements(@Req() req: Request, @Param('workspaceId') workspace: string,
    @Param('classId') classId: string, @Query() query: Record<string, unknown>) {
    return this.teaching.announcements(await this.actor(req, workspace), classroomId(classId), classroomPage(query));
  }

  @Post('classes/:classId/announcements')
  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  async post(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('classId') classId: string, @Body() input: unknown) {
    return this.teaching.post(await this.actor(req, workspace, true), classroomId(classId), newAnnouncement(input));
  }

  @Post('classes/:classId/announcements/:postId')
  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  async changePost(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('classId') classId: string,
    @Param('postId') id: string, @Body() input: unknown) {
    return this.teaching.changePost(await this.actor(req, workspace, true), classroomId(classId), classroomId(id), changeAnnouncement(input));
  }

  @Get('classroom/comments')
  @Header('Cache-Control', 'no-store')
  async comments(@Req() req: Request, @Param('workspaceId') workspace: string) {
    return this.teaching.comments(await this.actor(req, workspace));
  }

  @Post('classroom/comments')
  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  async saveComments(@Req() req: Request, @Param('workspaceId') workspace: string, @Body() input: unknown) {
    return this.teaching.saveComments(await this.actor(req, workspace, true), teacherComments(input));
  }

  @Get('classes/:classId/review-queue')
  @Header('Cache-Control', 'no-store')
  async reviewQueue(@Req() req: Request, @Param('workspaceId') workspace: string,
    @Param('classId') id: string, @Query() query: Record<string, unknown>) {
    return this.teaching.reviewQueue(await this.actor(req, workspace), classroomId(id), reviewQueueQuery(query));
  }

  @Get('classes/:classId/library')
  @Header('Cache-Control', 'no-store')
  async classLibrary(@Req() req: Request, @Param('workspaceId') workspace: string,
    @Param('classId') id: string, @Query() query: Record<string, unknown>) {
    return this.curriculum.resources(await this.actor(req, workspace), classroomId(id), classroomPage(query));
  }

  @Post('classes')
  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  async create(@Req() req: Request, @Param('workspaceId') workspace: string, @Body() input: unknown) {
    return this.classrooms.create(await this.actor(req, workspace, true), createClassroom(input));
  }

  @Post('classes/:classId/studio')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  async studio(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('classId') id: string, @Body() body: unknown) {
    return this.classrooms.studio(await this.actor(req, workspace, true),classroomId(id),body);
  }

  @Post('classes/:classId/manage')
  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  async manage(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('classId') id: string, @Body() input: unknown) {
    return this.classrooms.manage(await this.actor(req, workspace, true), classroomId(id), manageClassroom(input));
  }

  @Post('classes/:classId/cover')
  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  async updateCover(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('classId') id: string, @Body() input: unknown) {
    return this.classrooms.updateCover(await this.actor(req, workspace, true), classroomId(id), classroomCover(input));
  }

  @Post('classes/:classId/code')
  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  async changeCode(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('classId') id: string, @Body() input: unknown) {
    return this.classrooms.changeCode(await this.actor(req, workspace, true), classroomId(id), classroomCodeChange(input));
  }

  @Post('classes/join')
  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  async join(@Req() req: Request, @Param('workspaceId') workspace: string, @Body() input: unknown) {
    return this.classrooms.join(await this.actor(req, workspace, true), joinClassroom(input));
  }

  @Get('classes/:classId')
  @Header('Cache-Control', 'no-store')
  async detail(@Req() req: Request, @Param('workspaceId') workspace: string,
    @Param('classId') id: string, @Query() query: Record<string, unknown>) {
    return this.classrooms.detail(await this.actor(req, workspace), classroomId(id), classroomPage(query));
  }

  @Get('classes/:classId/roster')
  @Header('Cache-Control', 'no-store')
  async roster(@Req() req: Request, @Param('workspaceId') workspace: string,
    @Param('classId') id: string, @Query() query: Record<string, unknown>) {
    const { file, ...page } = query;
    return this.classrooms.roster(await this.actor(req, workspace), classroomId(id), classroomPage(page),
      file === undefined ? undefined : classroomId(file));
  }

  @Get('classes/:classId/join-requests')
  @Header('Cache-Control', 'no-store')
  async joinRequests(@Req() req: Request, @Param('workspaceId') workspace: string,
    @Param('classId') id: string, @Query() query: Record<string, unknown>) {
    return this.classrooms.joinRequests(await this.actor(req, workspace), classroomId(id), classroomPage(query));
  }

  @Post('classes/:classId/join-requests')
  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  async approveJoinRequests(@Req() req: Request, @Param('workspaceId') workspace: string,
    @Param('classId') id: string, @Body() input: unknown) {
    return this.classrooms.approveJoinRequests(await this.actor(req, workspace, true), classroomId(id), joinApproval(input));
  }

  @Post('classes/:classId/roster/:enrollmentId/revoke')
  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  async revoke(@Req() req: Request, @Param('workspaceId') workspace: string,
    @Param('classId') id: string, @Param('enrollmentId') entry: string, @Body() input: unknown) {
    return this.classrooms.revoke(await this.actor(req, workspace, true), classroomId(id), classroomId(entry), classroomReceipt(input));
  }

  @Get('classes/:classId/gradebook')
  @Header('Cache-Control', 'no-store')
  async gradebook(@Req() req: Request, @Param('workspaceId') workspace: string,
    @Param('classId') id: string, @Query() query: Record<string, unknown>) {
    return this.gradebooks.read(await this.actor(req, workspace), classroomId(id), gradebookQuery(query));
  }

  @Post('classes/:classId/gradebook/preferences')
  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  async saveGradebook(@Req() req: Request, @Param('workspaceId') workspace: string,
    @Param('classId') id: string, @Body() input: unknown) {
    return this.gradebooks.save(await this.actor(req, workspace, true), classroomId(id), gradebookPreference(input));
  }

  @Post('classes/:classId/assignments')
  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  async createAssignment(@Req() req: Request, @Param('workspaceId') workspace: string,
    @Param('classId') id: string, @Body() input: unknown) {
    return this.classrooms.createAssignment(await this.actor(req, workspace, true), classroomId(id), assignmentDraft(input, true));
  }

  @Get('assignments/:assignmentId')
  @Header('Cache-Control', 'no-store')
  async assignment(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('assignmentId') id: string) {
    return this.classrooms.assignment(await this.actor(req, workspace), classroomId(id));
  }

  @Get('assignments/:assignmentId/outstanding')
  @Header('Cache-Control', 'no-store')
  async outstanding(@Req() req: Request, @Param('workspaceId') workspace: string,
    @Param('assignmentId') id: string, @Query() query: Record<string, unknown>) {
    return this.gradebooks.outstanding(await this.actor(req, workspace), classroomId(id), classroomPage(query));
  }

  @Post('assignments/:assignmentId/outstanding')
  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  async markOutstanding(@Req() req: Request, @Param('workspaceId') workspace: string,
    @Param('assignmentId') id: string, @Body() input: unknown) {
    return this.gradebooks.mark(await this.actor(req, workspace, true), classroomId(id), workMark(input));
  }

  @Post('assignments/:assignmentId/draft')
  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  async draftAssignment(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('assignmentId') id: string, @Body() input: unknown) {
    return this.classrooms.saveAssignment(await this.actor(req, workspace, true), classroomId(id), assignmentDraft(input));
  }

  @Post('assignments/:assignmentId/publish')
  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  async publish(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('assignmentId') id: string, @Body() input: unknown) {
    return this.classrooms.publish(await this.actor(req, workspace, true), classroomId(id), assignmentPublish(input));
  }

  @Post('assignments/:assignmentId/lifecycle')
  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  async assignmentLifecycle(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('assignmentId') id: string, @Body() input: unknown) {
    return this.classrooms.assignmentLifecycle(await this.actor(req, workspace, true), classroomId(id), assignmentLifecycle(input));
  }

  @Post('assignments/:assignmentId/submissions')
  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  async startSubmission(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('assignmentId') id: string, @Body() input: unknown) {
    return this.classwork.start(await this.actor(req, workspace, true), classroomId(id), classroomReceipt(input));
  }

  @Get('submissions/:submissionId')
  @Header('Cache-Control', 'no-store')
  async submission(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('submissionId') id: string,
    @Query('beforeVersion') beforeVersion?: unknown) {
    return this.classwork.read(await this.actor(req, workspace), classroomId(id), classroomVersion(beforeVersion));
  }

  @Get('submissions/:submissionId/history')
  @Header('Cache-Control', 'no-store')
  async submissionHistory(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('submissionId') id: string,
    @Query() query: Record<string, unknown>) {
    return this.classwork.history(await this.actor(req, workspace), classroomId(id), submissionHistoryQuery(query));
  }

  @Get('submissions/:submissionId/study')
  @Header('Cache-Control', 'no-store')
  async study(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('submissionId') id: string,
    @Query() query: Record<string, unknown>) {
    return this.studies.read(await this.actor(req, workspace), classroomId(id), classroomStudyVersion(query));
  }

  @Post('submissions/:submissionId/study')
  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  async saveStudy(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('submissionId') id: string, @Body() input: unknown) {
    return this.studies.save(await this.actor(req, workspace, true), classroomId(id), studyPosition(input));
  }

  @Post('submissions/:submissionId/study/attempts')
  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  async answerStudy(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('submissionId') id: string, @Body() input: unknown) {
    return this.studies.answer(await this.actor(req, workspace, true), classroomId(id), studyAttempt(input));
  }

  @Post('submissions/:submissionId/study/guide')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async openStudyGuide(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('submissionId') id: string,
    @Body() input: unknown) {
    const actor = await this.actor(req, workspace, true);
    if (this.config.get('DATA_GUIDE_ENABLED') !== 'true') throw classroomUnavailable();
    return this.guide.openClasswork(actor, classroomId(id), studyGuide(input));
  }

  @Post('submissions/:submissionId/study/retry')
  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  async retryStudy(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('submissionId') id: string, @Body() input: unknown) {
    return this.studies.answer(await this.actor(req, workspace, true), classroomId(id), studyAttempt(input), true);
  }

  @Post('submissions/:submissionId/draft')
  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  async draftSubmission(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('submissionId') id: string, @Body() input: unknown) {
    return this.classwork.save(await this.actor(req, workspace, true), classroomId(id), workDraft(input));
  }

  @Post('submissions/:submissionId/adopt')
  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  async adopt(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('submissionId') id: string, @Body() input: unknown) {
    return this.classwork.adopt(await this.actor(req, workspace, true), classroomId(id), assignmentPublish(input));
  }

  @Post('submissions/:submissionId/revisions')
  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  async submit(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('submissionId') id: string, @Body() input: unknown) {
    return this.classwork.submit(await this.actor(req, workspace, true), classroomId(id), assignmentPublish(input));
  }

  @Post('submissions/:submissionId/reviews')
  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  async draftReview(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('submissionId') id: string, @Body() input: unknown) {
    return this.classwork.saveReview(await this.actor(req, workspace, true), classroomId(id), reviewDraft(input));
  }

  @Post('submissions/:submissionId/return')
  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  async returnWork(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('submissionId') id: string, @Body() input: unknown) {
    return this.classwork.releaseReview(await this.actor(req, workspace, true), classroomId(id), 'returned', releaseReview(input));
  }

  @Post('submissions/:submissionId/finalize')
  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  async finalize(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('submissionId') id: string, @Body() input: unknown) {
    return this.classwork.releaseReview(await this.actor(req, workspace, true), classroomId(id), 'graded', releaseReview(input));
  }
}
