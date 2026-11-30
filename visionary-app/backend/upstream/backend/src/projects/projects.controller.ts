import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Header,
  HttpException,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Request } from 'express';
import { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import { ProductRequestAuthority } from '../auth/firebase-product/request-authority';
import { ProductProjects } from './product-projects';
import { PrivateProjectService } from './project-service';
import {
  activeProjectAccount,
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
  constructor(
    accounts: FirebaseProductService,
    config: ConfigService,
    private readonly projects: ProductProjects,
  ) {
    super(accounts, config);
  }
  private async access<T>(
    req: Request,
    workspaceId: string,
    write: boolean,
    perform: (store: PrivateProjectService, owner: ProjectOwner) => Promise<T>,
  ) {
    if (write) this.csrf(req);
    const { uid } = await this.commandAccount(req, write);
    if (this.config.get('DATA_BUILD_PROJECTS_ENABLED') !== 'true')
      throw new NotFoundException('Projects unavailable.');
    if (!/^[a-zA-Z0-9_:~-]{1,160}$/.test(workspaceId)) throw new BadRequestException('Invalid workspace.');
    if (!activeProjectAccount(await this.service.me(uid)))
      throw new NotFoundException('Projects unavailable.');
    await this.service.rateLimit(write ? 'project-command' : 'project-read', uid, write ? 45 : 120);
    try {
      return await perform(await this.projects.open(), { uid, workspaceId });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      if (error instanceof ProjectError) {
        if (error.code === 'invalid_project') throw new BadRequestException('Invalid project command.');
        if (error.code === 'unknown_revision' || error.code === 'unavailable')
          throw new NotFoundException('Project unavailable.');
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
      const v = body(input, ['commandId', 'title']);
      return s.createProject(o, value(v.title), value(v.commandId));
    });
  }
  @Get(':id')
  @Header('Cache-Control', 'no-store')
  getProject(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('id') id: string) {
    return this.access(req, workspace, false, (s, o) => s.current(id, o));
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
      return { items: rows.slice(0, 30), next: rows.length > 30 ? rows[29].revisionNo : null };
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
      const v = body(input, ['commandId', 'baseRevision', 'draft']);
      return receipt(
        await s.saveDraft({
          owner: o,
          projectId: id,
          saveId: value(v.commandId),
          expectedBaseRevision: integer(v.baseRevision),
          payload: draft(v.draft),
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
