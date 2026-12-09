import { Body, Controller, Get, Header, HttpCode, Param, Post, Req } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import { ProductRequestAuthority } from '../auth/firebase-product/request-authority';
import { voiceConnectCommand, voiceModeCommand, voicePolicy, voiceTarget, voiceWorkspace } from './voice.contract';
import { VoiceIntelligence } from './voice-intelligence';
import { VoiceState } from './voice-state';
import { VoiceTopics } from './voice-topics';

@Controller('workspaces/:workspaceId/voice')
export class VoiceController extends ProductRequestAuthority {
  constructor(accounts: FirebaseProductService, config: ConfigService, private readonly state: VoiceState,
    private readonly topics: VoiceTopics, private readonly intelligence: VoiceIntelligence) { super(accounts, config); }

  @Get('sessions/:sessionId')
  @Header('Cache-Control', 'no-store')
  async read(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Param('sessionId') id: string) {
    const target = voiceTarget(id);
    const { uid } = await this.commandAccount(req, false);
    const actor = { uid, workspaceId: voiceWorkspace(workspaceId) };
    await this.service.rateLimit('voice-read', uid, 90);
    const sourceRevision = await this.topics.source(actor, target);
    const saved = await this.state.read(actor, target, sourceRevision);
    const availability = await this.intelligence.status();
    const downstream = availability.state === 'ready' ? await this.topics.runtime(target) : null;
    const ready = availability.state === 'ready' && downstream?.state === 'ready';
    return { version: 1, ...actor, sessionId: target.sessionId, policy: voicePolicy, ...saved,
      runtime: ready ? 'ready' : availability.state === 'degraded' || downstream?.state === 'degraded' ? 'degraded' : 'awaiting_model_runtime' };
  }

  @Post('sessions/:sessionId/mode')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async mode(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Param('sessionId') id: string, @Body() body: unknown) {
    this.csrf(req);
    const target = voiceTarget(id);
    const command = voiceModeCommand(body);
    const { uid } = await this.commandAccount(req);
    const actor = { uid, workspaceId: voiceWorkspace(workspaceId) };
    await this.service.rateLimit('voice-mode', uid, 30);
    await this.topics.source(actor, target);
    return { version: 1, ...actor, sessionId: target.sessionId, preference: await this.state.setMode(actor, target, command) };
  }

  @Post('sessions/:sessionId/connect')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async connect(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Param('sessionId') id: string, @Body() body: unknown) {
    this.csrf(req);
    const target = voiceTarget(id);
    voiceConnectCommand(body);
    const { uid, sessionId: device } = await this.commandAccount(req);
    const actor = { uid, workspaceId: voiceWorkspace(workspaceId) };
    await this.service.rateLimit('voice-connect', uid, 12);
    const source = await this.topics.source(actor, target);
    return { version: 1, ...actor, sessionId: target.sessionId, ...await this.state.issue(actor, target, source, device) };
  }
}
