import { HttpException, BadRequestException, Res, ServiceUnavailableException, Body, Controller, Get, Header, HttpCode, NotFoundException, Param, Post, Query, Req } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import { agentProvider, buildOutputTokens, runStudentAgent, validAgentInput } from './student-agent';
import { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import { ProductRequestAuthority } from '../auth/firebase-product/request-authority';
import { readProjectPart } from '../projects/read-project-part';
import { guideClipReview, guideClipsEnabled, guideClipUpload } from './guide-clip.contract';
import { archiveInput, cancelTurnInput, createConversation, draftInput, guideId, guideTitleInput, guideViewInput, guideWorkspace, historyQuery, sequenceQuery, turnInput } from './guide.contract';
import { BillingService } from '../billing/billing.service';
import { GuideService } from './guide.service';
import { guideAskEnabled, IntelligenceGateway } from './intelligence-gateway';

@Controller('workspaces/:workspaceId/guide')
export class GuideController extends ProductRequestAuthority {
  constructor(accounts: FirebaseProductService, config: ConfigService, private readonly guide: GuideService,
    private readonly intelligence: IntelligenceGateway, private readonly billing: BillingService) { super(accounts, config); }

  private async actor(req: Request, workspaceId: string, operation: string, limit: number, write = false) {
    if (write) this.csrf(req);
    const { uid } = await this.commandAccount(req, write);
    if (this.config.get('DATA_GUIDE_ENABLED') !== 'true') {
      throw new NotFoundException({ code: 'guide_disabled', message: 'Ask conversations aren’t available in this workspace.' });
    }
    await this.service.rateLimit('guide-' + operation, uid, limit);
    return { uid, workspaceId: guideWorkspace(workspaceId) };
  }

  // Static, credential-free transport for the opaque preview. A child document
  // served here can run local scripts without weakening the application CSP.
  @Get('sandbox')
  sandbox(@Res() res: Response) {
    res.set({
      'Content-Type':'text/html; charset=utf-8','X-Frame-Options':'SAMEORIGIN',
      'Content-Security-Policy':"sandbox allow-scripts; frame-ancestors 'self'; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; form-action 'none'; base-uri 'none'",
      'Referrer-Policy':'no-referrer','Cache-Control':'no-store',
    });
    res.send(`<!doctype html><meta charset="utf-8"><script>
      addEventListener('message',function start(event){
        if(parent===window || event.source!==parent || event.origin!==new URL(location.href).origin ||
           typeof event.data!=='string' || !event.ports[0])return;
        removeEventListener('message',start);
        document.open();window.previewChannel=event.ports[0];document.write(event.data);document.close();
      });
    </script>`);
  }

  @Get('lesson-history')
  @Header('Cache-Control','private, no-store')
  async teacherHistory(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Query() query: unknown) {
    return this.guide.teacherHistory(await this.actor(req,workspaceId,'lesson-history',80),query);
  }

  @Post('lesson-history')
  @HttpCode(200)
  @Header('Cache-Control','private, no-store')
  async saveTeacherLesson(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Body() body: unknown) {
    return this.guide.saveTeacherLesson(await this.actor(req,workspaceId,'lesson-save',60,true),body);
  }

  @Post('agent')
  async agent(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Body() body: unknown,
    @Res() res: Response) {
    const actor = await this.actor(req, workspaceId, 'agent', 6, true);
    if (!validAgentInput(body)) throw new BadRequestException('Invalid conversation.');
    const role = await this.guide.requireAgentOwner(actor);
    const controller = new AbortController();
    const stop = () => controller.abort();
    res.once('close',stop);
    const timer = setTimeout(stop,90000);
    try {
      const provider = agentProvider(this.config.get('VISIONARY_LIVE_ENDPOINT'),this.config.get('VISIONARY_LIVE_MODEL'));
      // The deployed runtime uses a mounted secret. It never reads worktree credentials.
      const key = this.config.get<string>(provider.defaultProvider ? 'VISIONARY_KIMI_API_KEY' : 'VISIONARY_LIVE_API_KEY')?.trim();
      if (!key) throw new ServiceUnavailableException({code:'model_unconfigured'});
      const tier = await this.billing.studentReplyTier(actor.uid);
      controller.signal.throwIfAborted();
      const slot = await this.service.reserveAgentReply(actor.uid, tier);
      if (!slot.allowed) {
        res.setHeader('Retry-After', String(slot.retryAfter));
        throw new HttpException({ code: slot.period === 'daily' ? 'agent_daily_limit' : 'agent_minute_limit' }, 429);
      }
      controller.signal.throwIfAborted();
      const events: object[] = [];
      res.status(200).set({'Content-Type':'application/x-ndjson','Cache-Control':'private, no-store','X-Accel-Buffering':'no'});
      await runStudentAgent(body,{role,key,provider,maxTokens:body.mode === 'build' ? buildOutputTokens : body.mode === 'live' ? 1024 : 2048,
        signal:controller.signal,emit(event) {
          if ('tool' in event) events.push(event);
          else res.write(JSON.stringify(event)+'\n');
        }});
      await this.commandAccount(req, false);
      if (await this.guide.requireAgentOwner(actor) !== role) throw new ServiceUnavailableException();
      controller.signal.throwIfAborted();
      for (const event of events) res.write(JSON.stringify(event)+'\n');
      res.end('{"done":true}\n');
    } catch (error) {
      if (res.destroyed) return;
      if (res.headersSent) res.end('{"error":true}\n');
      else if (error instanceof ServiceUnavailableException || error instanceof HttpException && error.getStatus() === 429) throw error;
      else throw new ServiceUnavailableException({code:'agent_unavailable'});
    } finally {
      clearTimeout(timer);
      res.off('close',stop);
    }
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
