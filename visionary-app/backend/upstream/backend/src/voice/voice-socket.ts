import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import cookieParser = require('cookie-parser');
import { randomUUID } from 'node:crypto';
import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import type { Request, Response } from 'express';
import { WebSocketServer } from 'ws';
import { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import { ProductRequestAuthority } from '../auth/firebase-product/request-authority';
import { modelProfile } from '../guide/model-profile';
import { LiveVoice } from './live-voice';
import { voiceProtocol, voiceSampleRate, voiceTarget, voiceWorkspace } from './voice.contract';
import { VoiceIntelligence } from './voice-intelligence';
import { VoiceState } from './voice-state';
import { VoiceTopics } from './voice-topics';

const voiceUpgradePath = /^\/api\/workspaces\/([^/?#]+)\/voice\/sessions\/([^/?#]+)$/;
const ticketPattern = /^ticket\.([A-Za-z0-9_-]{43})$/;
const parseCookies = cookieParser();

@Injectable()
export class VoiceSocket extends ProductRequestAuthority implements OnModuleDestroy {
  private readonly connections = new Set<LiveVoice>();
  private readonly sockets = new WebSocketServer({ noServer: true, maxPayload: 1400, perMessageDeflate: false,
    handleProtocols: protocols => protocols.has(voiceProtocol) ? voiceProtocol : false });
  private server?: Server;
  private admitting = 0;
  private stopping = false;

  constructor(accounts: FirebaseProductService, config: ConfigService, private readonly state: VoiceState,
    private readonly topics: VoiceTopics, private readonly intelligence: VoiceIntelligence) {
    super(accounts, config);
  }

  attach(server: Server) {
    if (this.server) throw Error('Voice server already bound.');
    this.server = server;
    server.on('upgrade', this.upgrade);
  }

  stop() {
    this.stopping = true;
    for (const voice of this.connections) voice.close(1001);
  }

  onModuleDestroy() {
    this.stop();
    this.server?.off('upgrade', this.upgrade);
    this.sockets.close();
  }

  private readonly upgrade = (request: IncomingMessage, socket: Duplex, head: Buffer) => {
    const path = voiceUpgradePath.exec(request.url ?? '');
    const protocols = typeof request.headers['sec-websocket-protocol'] === 'string'
      ? request.headers['sec-websocket-protocol'].split(',').map(item => item.trim()) : [];
    const token = protocols.length === 2 && protocols[0] === voiceProtocol && ticketPattern.exec(protocols[1]);
    if (!path) return;
    if (!token || !this.intelligence.enabled || this.stopping || this.connections.size + this.admitting >= 16 ||
        head.length > 1400 || request.headers.origin !== this.settings().origin) {
      socket.destroy();
      return;
    }
    this.admitting++;
    socket.pause();
    const expiry = setTimeout(() => socket.destroy(), 8000);
    const preventCrash = () => socket.destroy();
    socket.once('error', preventCrash);
    void this.accept(request, socket, head, path, token[1]).catch(() => socket.destroy())
      .finally(() => {
        clearTimeout(expiry);
        socket.off('error', preventCrash);
        this.admitting--;
      });
  };

  private async accept(incoming: IncomingMessage, socket: Duplex, head: Buffer, path: RegExpExecArray, ticket: string) {
    const req = incoming as Request;
    await new Promise<void>((resolve, reject) =>
      parseCookies(req, {} as Response, error => error ? reject(error) : resolve()));
    const identity = await this.current(req, false);
    const actor = { uid: identity.uid, workspaceId: voiceWorkspace(decodeURIComponent(path[1])) };
    const target = voiceTarget(decodeURIComponent(path[2]));
    await this.service.rateLimit('voice-open', actor.uid, 12);
    const sourceRevision = await this.topics.source(actor, target);
    const profile = modelProfile(await this.service.me(actor.uid));
    await this.topics.requireReady(target, this.intelligence);
    if (socket.destroyed || this.stopping) {
      socket.destroy();
      return;
    }
    const granted = await this.state.join(actor, target, sourceRevision, identity.sessionId, ticket);
    if (socket.destroyed || this.stopping) {
      await this.state.leave(granted);
      socket.destroy();
      return;
    }
    let accepted = false;
    try {
      this.sockets.handleUpgrade(incoming, socket, head, ws => {
        accepted = true;
        const live = new LiveVoice(ws, granted, { version: 1, requestId: randomUUID(), ...actor, ...profile, sourceRevision,
          target: { kind: target.kind, id: target.id }, audio: { encoding: 'pcm_s16le', sampleRate: voiceSampleRate, channels: 1 }, retention: 'none' },
          this.intelligence, this.state, this.topics, async () => {
            const refreshed = await this.current(req, false);
            if (refreshed.uid !== actor.uid || refreshed.sessionId !== identity.sessionId ||
                await this.topics.source(actor, target) !== sourceRevision) throw Error('Voice admission changed.');
          });
        this.connections.add(live);
        ws.once('close', () => this.connections.delete(live));
        void live.run();
        socket.resume();
      });
    } finally {
      if (!accepted) await this.state.leave(granted);
    }
  }
}
