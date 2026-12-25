import { Body, Controller, Get, Header, HttpCode, NotFoundException, Param, Post, Query, Req } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import { ProductRequestAuthority } from '../auth/firebase-product/request-authority';
import { readProjectPart } from '../projects/read-project-part';
import { guideClipReview, guideClipsEnabled, guideClipUpload } from './guide-clip.contract';
import { archiveInput, cancelTurnInput, createConversation, draftInput, guideId, guideTitleInput, guideViewInput, guideWorkspace, historyQuery, sequenceQuery, turnInput } from './guide.contract';
import { GuideService } from './guide.service';
import { guideAskEnabled, IntelligenceGateway } from './intelligence-gateway';

@Controller('workspaces/:workspaceId/guide')
export class GuideController extends ProductRequestAuthority {
  constructor(accounts: FirebaseProductService, config: ConfigService, private readonly guide: GuideService,
    private readonly intelligence: IntelligenceGateway) { super(accounts, config); }

  private async actor(req: Request, workspaceId: string, operation: string, limit: number, write = false) {
    if (write) this.csrf(req);
    const { uid } = await this.commandAccount(req, write);
    if (this.config.get('DATA_GUIDE_ENABLED') !== 'true') {
      throw new NotFoundException({ code: 'guide_disabled', message: 'Ask conversations aren’t available in this workspace.' });
    }
    await this.service.rateLimit('guide-' + operation, uid, limit);
    return { uid, workspaceId: guideWorkspace(workspaceId) };
  }

  @Get('conversations')
  @Header('Cache-Control', 'no-store')
  async list(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Query() query: unknown) {
    const actor = await this.actor(req, workspaceId, 'history', 90);
    const view = await this.guide.list(actor, historyQuery(query));
    return { ...view, intelligence: await this.intelligence.status() };
  }

  @Post('conversations')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async create(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Body() body: unknown) {
    return this.guide.create(await this.actor(req, workspaceId, 'create', 15, true), createConversation(body));
  }

  @Get('conversations/:conversationId')
  @Header('Cache-Control', 'no-store')
  async detail(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Param('conversationId') id: string, @Query() query: unknown) {
    return this.guide.detail(await this.actor(req, workspaceId, 'detail', 120), guideId(id), sequenceQuery(query, 'before'));
  }

  @Post('conversations/:conversationId/draft')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async draft(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Param('conversationId') id: string, @Body() body: unknown) {
    return this.guide.save(await this.actor(req, workspaceId, 'draft', 60, true), guideId(id), draftInput(body));
  }

  @Post('conversations/:conversationId/archive')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async archive(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Param('conversationId') id: string, @Body() body: unknown) {
    return this.guide.archive(await this.actor(req, workspaceId, 'archive', 15, true), guideId(id), archiveInput(body));
  }

  @Post('conversations/:conversationId/title')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async rename(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Param('conversationId') id: string, @Body() body: unknown) {
    return this.guide.rename(await this.actor(req, workspaceId, 'rename', 15, true), guideId(id), guideTitleInput(body));
  }

  @Get('view')
  @Header('Cache-Control', 'no-store')
  async view(@Req() req: Request, @Param('workspaceId') workspaceId: string) {
    return this.guide.readView(await this.actor(req, workspaceId, 'view', 120));
  }

  @Post('view')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async saveView(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Body() body: unknown) {
    return this.guide.saveView(await this.actor(req, workspaceId, 'save-view', 60, true), guideViewInput(body));
  }

  @Post('conversations/:conversationId/turns')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async turn(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Param('conversationId') id: string, @Body() body: unknown) {
    const actor = await this.actor(req, workspaceId, 'turn', 20, true);
    const conversation = guideId(id);
    if (!guideAskEnabled(this.config)) {
      await this.guide.requireWritable(actor, conversation);
      this.intelligence.unavailable('ask');
    }
    return this.guide.submitTurn(actor, conversation, turnInput(body), async () => {
      const status = await this.intelligence.askStatus();
      if (status.state !== 'ready') this.intelligence.unavailable('ask', status.state);
      if (!status.adapterVersion) this.intelligence.unavailable('ask', 'degraded');
      return { adapterVersion: status.adapterVersion, profile: await this.service.me(actor.uid) };
    });
  }

  @Get('runs/:runId/events')
  @Header('Cache-Control', 'no-store')
  async events(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Param('runId') id: string, @Query() query: unknown) {
    return this.guide.events(await this.actor(req, workspaceId, 'run', 120), guideId(id), sequenceQuery(query, 'after'));
  }

  @Post('runs/:runId/cancel')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async cancel(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Param('runId') id: string, @Body() body: unknown) {
    const actor = await this.actor(req, workspaceId, 'cancel', 20, true);
    if (!guideAskEnabled(this.config)) this.intelligence.unavailable('ask');
    return this.guide.cancelRun(actor, guideId(id), cancelTurnInput(body).commandId);
  }

  @Post('transcriptions')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async transcribe(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Query() query: unknown) {
    const actor = await this.actor(req, workspaceId, 'clip-upload', 10, true);
    if (!guideClipsEnabled(this.config)) {
      await this.guide.requireWorkspace(actor);
      this.intelligence.unavailable('voice');
    }
    const upload = guideClipUpload(query);
    const source = await this.guide.voiceContext(actor, upload.conversationId);
    const pcm = await readProjectPart(req, upload.size);
    const { uid } = await this.commandAccount(req, false);
    if (uid !== actor.uid) throw new NotFoundException('Voice clip transcription is unavailable.');
    return this.guide.queueClip(actor, upload, source, pcm, await this.service.me(uid));
  }

  @Post('transcriptions/:clipId/review')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async reviewTranscription(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Param('clipId') id: string,
    @Body() body: unknown) {
    const actor = await this.actor(req, workspaceId, 'clip-review', 30, true);
    if (!guideClipsEnabled(this.config)) this.intelligence.unavailable('voice');
    return this.guide.reviewClip(actor, guideId(id), guideClipReview(body));
  }
}
