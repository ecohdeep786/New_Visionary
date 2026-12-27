import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Header,
  HttpException,
  MethodNotAllowedException,
  NotFoundException,
  Param,
  Put,
  PayloadTooLargeException,
  Post,
  Query,
  Req,
  Res,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Request, Response } from 'express';
import { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import { ProductRequestAuthority } from '../auth/firebase-product/request-authority';
import { FilePolicyError } from '../file/upload.service';
import { learningId } from '../learning/learning.contract';
import { LearningService } from '../learning/learning.service';
import { LearningWorkspaceAccess } from '../learning/learning-workspace-access';
import { PublishedSourceChanged } from '../learning/published-lesson.source';
import { projectHistoryPage } from './project-lookups';
import { projectSourceCommand, projectSourcePin, projectSourceQuery } from './project-source-contract';
import { buildRunCursor, buildRunId, startBuildRun } from './project-runs';
import { buildCopilotEnabled, copilotApplyCommand, copilotPromptCommand, copilotReadQuery, copilotRejectCommand, copilotRunId, copilotSelection,
  copilotStartCommand } from './build-copilot.contract';
import { buildAppCommand, buildAppsEnabled, buildAppTarget } from './project-app.contract';
import { interactiveBuildFrame } from './project-app-frame';
import { confirmDeployment, deploymentCursor, deploymentId, prepareDeployment } from './project-deployments';
import { isConsentVersion } from '../consent/consent-types';
import { SavedFileDelivery } from './saved-file-delivery';
import { readProjectPart } from './read-project-part';
import { ProductProjects } from './product-projects';
import { PrivateProjectService } from './project-service';
import {
  activeProjectAccount,
  UnavailableRevisionFile,
  ProjectError,
  type ProjectOwner,
  type SaveResult,
  type SaveRefusal,
} from './project-types';

function body(input: unknown, fields: string[]): Record<string, unknown> {
  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input) ||
    Object.keys(input).length !== fields.length ||
    !fields.every((k) => Object.prototype.hasOwnProperty.call(input, k))
  )
    throw new BadRequestException('Invalid project command.');
  return input as Record<string, unknown>;
}
function value(input: unknown): string {
  if (typeof input !== 'string') throw new BadRequestException('Invalid project command.');
  return input;
}
function integer(input: unknown): number {
  if (typeof input !== 'number' || !Number.isSafeInteger(input) || input < 0 || input >= 2147483647)
    throw new BadRequestException('Invalid project revision.');
  return input;
}
function draft(input: unknown) {
  const v = body(input, ['title', 'body', 'milestones', 'status']);
  if (
    typeof v.title !== 'string' ||
    !v.title.trim() ||
    v.title.length > 180 ||
    /[\u0000-\u001f\u007f]/u.test(v.title) ||
    typeof v.body !== 'string' ||
    Buffer.byteLength(v.body) > 16384 ||
    !Array.isArray(v.milestones) ||
    v.milestones.length !== 3 ||
    !v.milestones.every((x) => typeof x === 'boolean') ||
    !['draft', 'in-progress', 'completed'].includes(value(v.status))
  )
    throw new BadRequestException('Invalid project draft.');
  return { title: v.title.trim(), body: v.body, milestones: v.milestones, status: v.status };
}
function receipt(result: SaveResult | SaveRefusal) {
  if ('outcome' in result) return result;
  if (result.reason === 'revision_conflict')
    throw new HttpException(
      {
        message: 'The project has a newer revision.',
        code: 'revision_conflict',
        currentRevision: result.currentRevision,
      },
      412,
    );
  throw new NotFoundException('Project unavailable.');
}

@Controller('workspaces/:workspaceId/projects')
export class ProjectsController extends ProductRequestAuthority {
  private readonly delivery = new SavedFileDelivery();
  constructor(
    accounts: FirebaseProductService,
    config: ConfigService,
    private readonly projects: ProductProjects,
    private readonly lessons: LearningService,
    private readonly learningAccess: LearningWorkspaceAccess,
  ) {
    super(accounts, config);
  }
  private async access<T>(
    req: Request,
    workspaceId: string,
    write: boolean,
    perform: (store: PrivateProjectService, owner: ProjectOwner, profile: Awaited<ReturnType<FirebaseProductService['me']>>) => Promise<T>,
    operation?: 'metadata' | 'part' | 'download' | 'copilot' | 'app' | 'app-frame',
  ) {
    if (write) this.csrf(req);
    const app = operation === 'app' || operation === 'app-frame';
    const { uid } = await (operation === 'app-frame' ? this.current(req, false) : this.commandAccount(req, write));
    if (
      this.config.get('DATA_BUILD_PROJECTS_ENABLED') !== 'true' ||
      (operation === 'copilot' && !buildCopilotEnabled(this.config)) ||
      (app && !buildAppsEnabled(this.config)) ||
      (operation && !app && operation !== 'copilot' && this.config.get('DATA_PROJECT_UPLOADS_ENABLED') !== 'true') ||
      (operation === 'download' && (this.config.get('DATA_PROJECT_DOWNLOADS_ENABLED') !== 'true' ||
        !isConsentVersion(this.config.get('DATA_PROJECT_DOWNLOAD_CONSENT_VERSION'))))
    )
      throw new NotFoundException('Projects unavailable.');
    if (!/^[a-zA-Z0-9_:~-]{1,160}$/.test(workspaceId)) throw new BadRequestException('Invalid workspace.');
    const profile = await this.service.me(uid);
    if (!activeProjectAccount(profile))
      throw new NotFoundException('Projects unavailable.');
    if (operation === 'part') await this.service.rateLimit('project-upload-part', uid, 120);
    else if (operation === 'copilot') await this.service.rateLimit(write ? 'project-copilot-command' : 'project-copilot-read', uid, write ? 45 : 120);
    else if (app) await this.service.rateLimit(write ? 'project-app-command' : 'project-app-frame', uid, write ? 45 : 120);
    else await this.service.rateLimit(write ? 'project-command' : 'project-read', uid, write ? 45 : 120);
    try {
      const service = app ? await this.projects.openBuildApps() : operation === 'copilot' ? await this.projects.openCopilot() : operation === 'download' ? await this.projects.openDownloads() :
        operation ? await this.projects.openUploads() : await this.projects.open();
      return await perform(service, { uid, workspaceId }, profile);
    } catch (error) {
      if (error instanceof HttpException) throw error;
      if (error instanceof FilePolicyError) {
        if (error.code === 'not_found' || error.code === 'scope_denied')
          throw new NotFoundException('File unavailable.');
        if (error.code === 'bounds_exceeded')
          throw new PayloadTooLargeException('File exceeds the upload limit.');
        if (error.code === 'size_mismatch' || error.code === 'invalid_intent')
          throw new BadRequestException('Invalid file or part.');
        if (error.code === 'state_conflict' || error.code === 'part_mismatch')
          throw new ConflictException('Check the current upload progress.');
      }
      if (error instanceof ProjectError) {
        if (error.code === 'download_permission') throw new HttpException({
          code: 'download_permission', message: 'Download permission is inactive.'
        }, 403);
        if (error.code === 'file_unavailable') throw new ConflictException({
          code: 'file_unavailable', message: 'A selected file is unavailable.',
          ...(error instanceof UnavailableRevisionFile && { file: error.file }),
        });
        if (error.code === 'invalid_project') throw new BadRequestException('Invalid project command.');
        if (error.code === 'unknown_revision' || error.code === 'source_path_unavailable' || error.code === 'unavailable')
          throw new NotFoundException('Project unavailable.');
        if (error.code === 'draft_conflict')
          throw new ConflictException({ code: error.code, message: 'Your source draft or project revision changed.' });
        if (error.code === 'source_path_conflict')
          throw new ConflictException({ code: error.code, message: 'Another file or folder uses that path.' });
        if (error.code === 'source_file_limit')
          throw new PayloadTooLargeException({ code: error.code, message: 'This source draft has reached its file limit.' });
        if (error.code === 'command_conflict')
          throw new ConflictException({
            message: 'This command was already used for a different edit.',
            code: error.code,
          });
      }
      throw new ServiceUnavailableException('Projects are temporarily unavailable.');
    }
  }
  @Get()
  @Header('Cache-Control', 'no-store')
  list(
    @Req() req: Request,
    @Param('workspaceId') workspace: string,
    @Query('after') after?: string,
    @Query('search') search?: string,
    @Query('status') status?: string,
  ) {
    return this.access(req, workspace, false, (s, o) => s.list(o, after ?? null, 30, search, status));
  }
  @Post()
  @Header('Cache-Control', 'no-store')
  create(@Req() req: Request, @Param('workspaceId') workspace: string, @Body() input: unknown) {
    return this.access(req, workspace, true, (s, o) => {
      const linked = Boolean(input && typeof input === 'object' && Object.hasOwn(input, 'lesson'));
      const v = body(input, linked ? ['commandId', 'title', 'lesson'] : ['commandId', 'title']);
      const [title, key] = [value(v.title), value(v.commandId)];
      if (!linked) return s.createProject(o, title, key);
      const ref = body(v.lesson, ['sessionId', 'sourceRevision']);
      const [sessionId, sourceRevision] = [value(ref.sessionId), value(ref.sourceRevision)];
      if (!learningId.test(sessionId) || !/^[a-f0-9]{64}$/.test(sourceRevision))
        throw new BadRequestException('Choose a published lesson.');
      return this.learningAccess.withOwner(o.uid, o.workspaceId, () => s.createProject(o, title, key, {
        sessionId, sourceRevision, resolveTitle: async () => {
          const { session } = await this.lessons.readResume(o.uid, o.workspaceId, sessionId);
          if (!session.publishedTopic || !session.title || session.status !== 'active')
            throw new NotFoundException('This published lesson is unavailable.');
          if (session.publishedTopic.digest !== sourceRevision) throw new PublishedSourceChanged();
          return session.title as string;
        },
      }));
    });
  }
  @Get(':id')
  @Header('Cache-Control', 'no-store')
  getProject(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('id') id: string) {
    return this.access(req, workspace, false, (s, o) => s.current(id, o));
  }
  @Post(':id/assets/uploads')
  @Header('Cache-Control', 'no-store')
  beginUpload(
    @Req() req: Request,
    @Param('workspaceId') workspace: string,
    @Param('id') id: string,
    @Body() input: unknown,
  ) {
    return this.access(
      req,
      workspace,
      true,
      (s, o) => {
        const v = body(input, ['commandId', 'name', 'declaredType', 'declaredSize', 'expectedDigest']);
        return s.beginUpload(id, o, value(v.commandId), {
          name: value(v.name),
          declaredType: value(v.declaredType),
          declaredSize: integer(v.declaredSize),
          expectedDigest: value(v.expectedDigest),
        });
      },
      'metadata',
    );
  }

  @Get(':id/assets/uploads')
  @Header('Cache-Control', 'no-store')
  listUploads(
    @Req() req: Request,
    @Param('workspaceId') workspace: string,
    @Param('id') id: string,
    @Query('after') after?: string,
  ) {
    return this.access(req, workspace, false, (s, o) => s.listUploads(id, o, after), 'metadata');
  }

  @Get(':id/assets/uploads/:uploadId')
  @Header('Cache-Control', 'no-store')
  uploadProgress(
    @Req() req: Request,
    @Param('workspaceId') workspace: string,
    @Param('id') id: string,
    @Param('uploadId') file: string,
  ) {
    return this.access(req, workspace, false, (s, o) => s.uploadProgress(id, o, file), 'metadata');
  }

  @Put(':id/assets/uploads/:uploadId/parts/:offset')
  @Header('Cache-Control', 'no-store')
  appendUpload(
    @Req() req: Request,
    @Param('workspaceId') workspace: string,
    @Param('id') id: string,
    @Param('uploadId') file: string,
    @Param('offset') position: string,
  ) {
    return this.access(
      req,
      workspace,
      true,
      async (s, o) => {
        if (!/^(0|[1-9][0-9]{0,7})$/.test(position)) throw new BadRequestException('Invalid part offset.');
        const progress = await s.uploadProgress(id, o, file);
        const offset = Number(position);
        if (
          progress.state !== 'uploading' ||
          offset > progress.bytesReceived ||
          offset >= progress.declaredSize ||
          offset % progress.chunkBytes !== 0
        )
          throw new ConflictException('Check the current upload progress.');
        const bytes = await readProjectPart(
          req,
          Math.min(progress.chunkBytes, progress.declaredSize - offset),
        );
        return s.appendUpload(id, o, file, offset, bytes);
      },
      'part',
    );
  }

  @Post(':id/assets/uploads/:uploadId/complete')
  @Header('Cache-Control', 'no-store')
  completeUpload(
    @Req() req: Request,
    @Param('workspaceId') workspace: string,
    @Param('id') id: string,
    @Param('uploadId') file: string,
    @Body() input: unknown,
  ) {
    return this.access(
      req,
      workspace,
      true,
      (s, o) => {
        body(input, []);
        return s.completeUpload(id, o, file);
      },
      'metadata',
    );
  }

  @Post(':id/assets/uploads/:uploadId/cancel')
  @Header('Cache-Control', 'no-store')
  cancelUpload(
    @Req() req: Request,
    @Param('workspaceId') workspace: string,
    @Param('id') id: string,
    @Param('uploadId') file: string,
    @Body() input: unknown,
  ) {
    return this.access(
      req,
      workspace,
      true,
      (s, o) => {
        body(input, []);
        return s.cancelUpload(id, o, file);
      },
      'metadata',
    );
  }

  @Get(':id/revisions/:version/files/:uploadId')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  async downloadFile(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('id') id: string,
    @Param('version') version: string, @Param('uploadId') uploadId: string) {
    // Express routes HEAD to GET by default. A metadata request must never fetch or charge for private bytes.
    if (req.method !== 'GET') {
      req.res?.setHeader('Allow', 'GET');
      throw new MethodNotAllowedException('Use GET to download a file.');
    }
    return this.access(req, workspace, false, async (store, owner) => {
      if (!/^[1-9]\d{0,9}$/.test(version)) throw new BadRequestException('Invalid project revision.');
      if (req.headers['transfer-encoding'] || (req.headers['content-length'] && req.headers['content-length'] !== '0'))
        throw new BadRequestException('A file download has no request body.');
      if (!req.res) throw new ServiceUnavailableException('File unavailable.');
      await this.service.rateLimit('saved-file-download', owner.uid, 20);
      return this.delivery.send(req.res, signal => store.downloadFile(id, owner, Number(version), uploadId, async () => {
        const { uid } = await this.commandAccount(req, false);
        if (uid !== owner.uid || !activeProjectAccount(await this.service.me(uid)))
          throw new NotFoundException('File unavailable.');
      }, signal));
    }, 'download');
  }

  @Get(':id/drafts')
  @Header('Cache-Control', 'no-store')
  getSourceDraft(
    @Req() req: Request,
    @Param('workspaceId') workspace: string,
    @Param('id') id: string,
    @Query() query: Record<string, unknown>,
  ) {
    return this.access(req, workspace, false, (service, owner) => service.sourceDraft(id, owner, projectSourceQuery(query)));
  }

  @Post(':id/drafts')
  @Header('Cache-Control', 'no-store')
  writeSourceDraft(
    @Req() req: Request,
    @Param('workspaceId') workspace: string,
    @Param('id') id: string,
    @Body() input: unknown,
  ) {
    return this.access(req, workspace, true, (service, owner) => service.saveSourceDraft(id, owner, projectSourceCommand(input)));
  }

  @Get(':id/copilot/runs')
  @Header('Cache-Control', 'no-store')
  copilotState(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('id') id: string, @Query() query: Record<string, unknown>) {
    return this.access(req, workspace, false, (store, owner) => store.copilotState(id, owner, copilotSelection(query)), 'copilot');
  }

  @Post(':id/copilot/prompt')
  @Header('Cache-Control', 'no-store')
  saveCopilotPrompt(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('id') id: string, @Body() input: unknown) {
    return this.access(req, workspace, true, (store, owner) => store.saveCopilotPrompt(id, owner, copilotPromptCommand(input)), 'copilot');
  }

  @Post(':id/copilot/runs')
  @Header('Cache-Control', 'no-store')
  startCopilot(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('id') id: string, @Body() input: unknown) {
    return this.access(req, workspace, true, (store, owner, profile) => store.startCopilot(id, owner, copilotStartCommand(input), profile), 'copilot');
  }

  @Get(':id/copilot/runs/:runId')
  @Header('Cache-Control', 'no-store')
  readCopilot(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('id') id: string, @Param('runId') runId: string,
    @Query() query: Record<string, unknown>) {
    return this.access(req, workspace, false, (store, owner) => store.readCopilot(id, owner, copilotRunId(runId), copilotReadQuery(query)), 'copilot');
  }

  @Post(':id/copilot/runs/:runId/cancel')
  @Header('Cache-Control', 'no-store')
  cancelCopilot(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('id') id: string, @Param('runId') runId: string) {
    return this.access(req, workspace, true, (store, owner) => store.cancelCopilot(id, owner, copilotRunId(runId)), 'copilot');
  }

  @Post(':id/copilot/runs/:runId/reject')
  @Header('Cache-Control', 'no-store')
  rejectCopilot(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('id') id: string, @Param('runId') runId: string,
    @Body() input: unknown) {
    return this.access(req, workspace, true, (store, owner) => store.rejectCopilot(id, owner, copilotRunId(runId), copilotRejectCommand(input)), 'copilot');
  }

  @Post(':id/copilot/runs/:runId/apply')
  @Header('Cache-Control', 'no-store')
  applyCopilot(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('id') id: string, @Param('runId') runId: string,
    @Body() input: unknown) {
    return this.access(req, workspace, true, (store, owner) => store.applyCopilot(id, owner, copilotRunId(runId), copilotApplyCommand(input)), 'copilot');
  }

  @Get(':id/runs')
  @Header('Cache-Control', 'no-store')
  listRuns(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('id') id: string) {
    return this.access(req, workspace, false, (service, owner) => service.listRuns(id, owner));
  }

  @Post(':id/runs')
  @Header('Cache-Control', 'no-store')
  startRun(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('id') id: string, @Body() input: unknown) {
    return this.access(req, workspace, true, (service, owner) => service.startRun(id, owner, startBuildRun(input)));
  }

  @Get(':id/runs/:runId')
  @Header('Cache-Control', 'no-store')
  getRun(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('id') id: string, @Param('runId') runId: string) {
    return this.access(req, workspace, false, (service, owner) => service.readRun(id, owner, buildRunId(runId)));
  }

  @Get(':id/runs/:runId/events')
  @Header('Cache-Control', 'no-store')
  getRunEvents(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('id') id: string,
    @Param('runId') runId: string, @Query() query: Record<string, unknown>) {
    return this.access(req, workspace, false, (service, owner) => service.runEvents(id, owner, buildRunId(runId), buildRunCursor(query)));
  }

  @Post(':id/runs/:runId/cancel')
  @Header('Cache-Control', 'no-store')
  cancelRun(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('id') id: string, @Param('runId') runId: string) {
    return this.access(req, workspace, true, (service, owner) => service.cancelRun(id, owner, buildRunId(runId)));
  }

  @Get(':id/interactive/:kind/:targetId/frame')
  @Header('Cache-Control', 'private, no-store')
  async getInteractiveFrame(@Req() req: Request, @Res() res: Response, @Param('workspaceId') workspace: string,
    @Param('id') id: string, @Param('kind') kind: string, @Param('targetId') targetId: string) {
    if (req.get('Sec-Fetch-Dest') !== 'iframe' || req.get('Sec-Fetch-Site') !== 'same-origin') throw new NotFoundException();
    const view = await this.access(req, workspace, false, (store, owner) =>
      store.buildAppFrame(id, owner, buildAppTarget(kind, targetId)), 'app-frame');
    const document = interactiveBuildFrame(view, this.settings().origin);
    res.set({ 'Content-Security-Policy': document.csp, 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'SAMEORIGIN' })
      .type('html').send(document.html);
  }

  @Post(':id/interactive/:kind/:targetId/actions')
  @Header('Cache-Control', 'no-store')
  interactiveAction(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('id') id: string,
    @Param('kind') kind: string, @Param('targetId') targetId: string, @Body() input: unknown) {
    return this.access(req, workspace, true, (store, owner) => store.buildAppAction(id, owner, buildAppTarget(kind, targetId),
      buildAppCommand(input), async () => {
        const current = await this.commandAccount(req, false);
        if (current.uid !== owner.uid || !activeProjectAccount(await this.service.me(owner.uid))) throw new NotFoundException();
      }), 'app');
  }

  @Get(':id/deployments')
  @Header('Cache-Control', 'no-store')
  listDeployments(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('id') id: string,
    @Query() query: Record<string, unknown>) {
    return this.access(req, workspace, false, (service, owner) => service.listDeployments(id, owner, deploymentCursor(query)));
  }

  @Get(':id/deployments/reviews/:reviewId')
  @Header('Cache-Control', 'no-store')
  getDeploymentReview(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('id') id: string,
    @Param('reviewId') reviewId: string) {
    return this.access(req, workspace, false, (service, owner) => service.readDeploymentReview(id, owner, deploymentId(reviewId)));
  }

  @Get(':id/deployments/:deploymentId')
  @Header('Cache-Control', 'no-store')
  getDeployment(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('id') id: string,
    @Param('deploymentId') release: string) {
    return this.access(req, workspace, false, (service, owner) => service.readDeployment(id, owner, release === 'current' ? null : deploymentId(release)));
  }

  @Post(':id/deployments/reviews')
  @Header('Cache-Control', 'no-store')
  prepareDeployment(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('id') id: string, @Body() command: unknown) {
    return this.access(req, workspace, true, (service, owner) => service.prepareDeployment(id, owner, prepareDeployment(command)));
  }

  @Post(':id/deployments')
  @Header('Cache-Control', 'no-store')
  confirmDeployment(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('id') id: string, @Body() command: unknown) {
    return this.access(req, workspace, true, (service, owner) => service.confirmDeployment(id, owner, confirmDeployment(command)));
  }

  @Get(':id/revisions')
  @Header('Cache-Control', 'no-store')
  history(
    @Req() req: Request,
    @Param('workspaceId') workspace: string,
    @Param('id') id: string,
    @Query('after') after?: string,
  ) {
    return this.access(req, workspace, false, async (s, o) => {
      if (after !== undefined && (typeof after !== 'string' || !/^(?:0|[1-9]\d{0,9})$/.test(after)))
        throw new BadRequestException('Invalid history cursor.');
      const rows = await s.history(id, o, Number(after ?? 0), 31);
      if (!Array.isArray(rows)) throw new NotFoundException('Project unavailable.');
      return projectHistoryPage(rows);
    });
  }
  @Post(':id/revisions')
  @Header('Cache-Control', 'no-store')
  save(
    @Req() req: Request,
    @Param('workspaceId') workspace: string,
    @Param('id') id: string,
    @Body() input: unknown,
  ) {
    return this.access(req, workspace, true, async (s, o) => {
      const hasFiles = input !== null && typeof input === 'object' && Object.prototype.hasOwnProperty.call(input, 'fileIds');
      const hasSource = input !== null && typeof input === 'object' && Object.prototype.hasOwnProperty.call(input, 'sourceDraft');
      const v = body(input, ['commandId', 'baseRevision', 'draft', ...(hasFiles ? ['fileIds'] : []), ...(hasSource ? ['sourceDraft'] : [])]);
      if (hasFiles && this.config.get('DATA_PROJECT_REVISION_FILES_ENABLED') !== 'true')
        throw new BadRequestException('File selection unavailable.');
      return receipt(
        await s.saveDraft({
          owner: o,
          projectId: id,
          saveId: value(v.commandId),
          expectedBaseRevision: integer(v.baseRevision),
          payload: draft(v.draft),
          fileIds: v.fileIds,
          sourcePin: hasSource ? projectSourcePin(v.sourceDraft) : undefined,
        }),
      );
    });
  }
  @Post(':id/restore')
  @Header('Cache-Control', 'no-store')
  restore(
    @Req() req: Request,
    @Param('workspaceId') workspace: string,
    @Param('id') id: string,
    @Body() input: unknown,
  ) {
    return this.access(req, workspace, true, async (s, o) => {
      const v = body(input, ['commandId', 'baseRevision', 'fromRevision']);
      return receipt(
        await s.restore({
          owner: o,
          projectId: id,
          saveId: value(v.commandId),
          expectedBaseRevision: integer(v.baseRevision),
          fromRevisionNo: integer(v.fromRevision),
        }),
      );
    });
  }
}
