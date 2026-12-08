import { Body, Controller, Get, Header, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import { ProductRequestAuthority } from '../auth/firebase-product/request-authority';
import { assignmentDraft, assignmentPublish, classroomId, classroomPage, classroomReceipt, classroomUnavailable,
  classroomWorkspace, createClassroom, joinClassroom, releaseReview, reviewDraft, workDraft, type ClassroomActor } from './classroom-contract';
import { ClassroomService } from './classroom.service';
import { ClassworkService } from './classwork.service';

@Controller('workspaces/:workspaceId')
export class ClassroomController extends ProductRequestAuthority {
  constructor(accounts: FirebaseProductService, config: ConfigService, private readonly classrooms: ClassroomService,
    private readonly classwork: ClassworkService) { super(accounts, config); }

  private async actor(req: Request, workspace: string, write = false): Promise<ClassroomActor> {
    if (write) this.csrf(req);
    const { uid } = await this.commandAccount(req, write);
    if (this.config.get('DATA_CLASSROOM_ENABLED') !== 'true') throw classroomUnavailable();
    const active = await this.service.me(uid);
    if (!active.onboarding_complete || active.age_band !== 'adult') throw classroomUnavailable();
    const role = active.identity === 'teacher' ? 'teacher'
      : active.identity === 'student' || active.identity === 'professional' ? 'learner' : null;
    if (!role) throw classroomUnavailable();
    await this.service.rateLimit(write ? 'classroom-write' : 'classroom-read', uid, write ? 60 : 120);
    const name = typeof active.full_name === 'string' ?
      Array.from(active.full_name.replace(/[\x00-\x1f\x7f\p{Surrogate}]/gu, '').trim()).slice(0, 100).join('') : '';
    return { uid, workspaceId: classroomWorkspace(workspace), role, name: name || 'Learner' };
  }

  @Get('classes')
  @Header('Cache-Control', 'no-store')
  async list(@Req() req: Request, @Param('workspaceId') workspace: string, @Query() query: Record<string, unknown>) {
    return this.classrooms.list(await this.actor(req, workspace), classroomPage(query));
  }

  @Post('classes')
  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  async create(@Req() req: Request, @Param('workspaceId') workspace: string, @Body() input: unknown) {
    return this.classrooms.create(await this.actor(req, workspace, true), createClassroom(input));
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
    return this.classrooms.roster(await this.actor(req, workspace), classroomId(id), classroomPage(query));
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
    return this.classwork.gradebook(await this.actor(req, workspace), classroomId(id), classroomPage(query));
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

  @Post('assignments/:assignmentId/submissions')
  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  async startSubmission(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('assignmentId') id: string, @Body() input: unknown) {
    return this.classwork.start(await this.actor(req, workspace, true), classroomId(id), classroomReceipt(input));
  }

  @Get('submissions/:submissionId')
  @Header('Cache-Control', 'no-store')
  async submission(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('submissionId') id: string) {
    return this.classwork.read(await this.actor(req, workspace), classroomId(id));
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
