import { BadRequestException, Body, Controller, ForbiddenException, Get, Header, HttpException, NotFoundException, Post, Query, Req, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Request } from 'express';
import { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import { ProductRequestAuthority } from '../auth/firebase-product/request-authority';
import { OverviewPolicyError } from '../overview/overview.service';
import { PersonalCurriculumService } from './personal-curriculum.service';
import { learningId } from './learning.contract';

const reference = /^[A-Za-z0-9_:.~-]{1,180}$/;
const nodeReference = /^[A-Za-z0-9_:.~-]{1,600}$/;

@Controller('account/learning/curriculum')
export class PersonalCurriculumController extends ProductRequestAuthority {
  private readonly pendingQuota = new Map<string, Promise<void>>();

  constructor(accounts: FirebaseProductService, config: ConfigService, private readonly curriculum: PersonalCurriculumService) {
    super(accounts, config);
  }

  private enabled() {
    if (this.config.get('DATA_PERSONAL_CURRICULUM_ENABLED') !== 'true') throw new NotFoundException('Personal curriculum is unavailable.');
  }
  private workspace(raw: Record<string, unknown>, keys: string[]) {
    if (Object.keys(raw).some(key => !keys.includes(key)) || typeof raw.workspaceId !== 'string' || !reference.test(raw.workspaceId)) {
      throw new BadRequestException('Invalid personal curriculum selection.');
    }
    return raw.workspaceId;
  }
  private async run(uid: string, work: () => Promise<any>) {
    // Each read reserves its own quota against the same Firestore document.
    // Queue the reservations for this account while allowing data reads to overlap.
    const reserve = () => this.service.rateLimit('personal-curriculum', uid, 90);
    const previous = this.pendingQuota.get(uid);
    const reservation = previous ? previous.then(reserve, reserve) : reserve();
    this.pendingQuota.set(uid, reservation);
    try { await reservation; }
    finally { if (this.pendingQuota.get(uid) === reservation) this.pendingQuota.delete(uid); }

    try { return await work(); }
    catch (error) {
      if (error instanceof OverviewPolicyError) throw new ForbiddenException('This account is unavailable.');
      if (error instanceof HttpException) throw error;
      throw new ServiceUnavailableException('The personal curriculum is temporarily unavailable. Your saved work is retained.');
    }
  }

  @Get()
  @Header('Cache-Control', 'no-store')
  async overview(@Req() req: Request, @Query() query: Record<string, unknown>) {
    this.enabled();
    const workspaceId = this.workspace(query, ['workspaceId']);
    const { uid } = await this.commandAccount(req, false);
    return this.run(uid, () => this.curriculum.overview(uid, workspaceId));
  }

  @Get('node')
  @Header('Cache-Control', 'no-store')
  async node(@Req() req: Request, @Query() query: Record<string, unknown>) {
    this.enabled();
    const workspaceId = this.workspace(query, ['workspaceId', 'id']);
    if (typeof query.id !== 'string' || !nodeReference.test(query.id)) throw new BadRequestException('Invalid curriculum node.');
    const { uid } = await this.commandAccount(req, false);
    return this.run(uid, () => this.curriculum.node(uid, workspaceId, query.id as string));
  }

  @Post('preparation')
  @Header('Cache-Control', 'no-store')
  async prepare(@Req() req: Request, @Body() body: unknown) {
    this.enabled(); this.csrf(req);
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new BadRequestException('Invalid preparation request.');
    const workspaceId = this.workspace(body as Record<string, unknown>, ['workspaceId']);
    const { uid } = await this.commandAccount(req);
    return this.run(uid, () => this.curriculum.prepare(uid, workspaceId));
  }

  @Get('progress')
  @Header('Cache-Control', 'no-store')
  async progress(@Req() req: Request, @Query() query: Record<string, unknown>) {
    this.enabled();
    const workspaceId = this.workspace(query, ['workspaceId', 'view']);
    if (query.view !== undefined && query.view !== 'recent') throw new BadRequestException('Invalid reading history view.');
    const { uid } = await this.commandAccount(req, false);
    return this.run(uid, () => this.curriculum.progress(uid, workspaceId, query.view === 'recent'));
  }

  @Post('progress')
  @Header('Cache-Control', 'no-store')
  async start(@Req() req: Request, @Body() body: unknown) {
    this.enabled(); this.csrf(req);
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new BadRequestException('Invalid learning place request.');
    const raw = body as Record<string, unknown>;
    if (raw.version !== 1 || typeof raw.nodeId !== 'string' || !nodeReference.test(raw.nodeId)) throw new BadRequestException('Invalid learning place request.');
    const workspaceId = this.workspace(raw, ['version', 'workspaceId', 'nodeId', 'commandId', 'expectedRevision']);
    let command: { commandId: string; expectedRevision: number } | undefined;
    if (raw.commandId !== undefined || raw.expectedRevision !== undefined) {
      if (typeof raw.commandId !== 'string' || !learningId.test(raw.commandId) || typeof raw.expectedRevision !== 'number' ||
          !Number.isSafeInteger(raw.expectedRevision) || raw.expectedRevision < 0 || raw.expectedRevision >= Number.MAX_SAFE_INTEGER) {
        throw new BadRequestException('Use a valid reading place command and revision.');
      }
      command = { commandId: raw.commandId, expectedRevision: raw.expectedRevision };
    }
    const { uid } = await this.commandAccount(req);
    return this.run(uid, () => this.curriculum.start(uid, workspaceId, raw.nodeId as string, command));
  }
}
