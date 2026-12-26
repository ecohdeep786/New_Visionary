import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import cookieParser = require('cookie-parser');
import type { Request, Response } from 'express';
import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import { ProductRequestAuthority } from '../auth/firebase-product/request-authority';
import { classroomActor, classroomId, classroomUnavailable, classroomWorkspace } from './classroom-contract';
import { ClassroomDatabase } from './classroom-database';
import { ClassroomLiveHub, classroomLiveProtocol } from './classroom-live.hub';
import { scopedClassroom } from './classroom-scope';

export const classroomLivePath = /^\/api\/workspaces\/([^/?#]+)\/classes\/([^/?#]+)\/live-3d$/;
const cookies = cookieParser();

@Injectable()
export class ClassroomLiveSocket extends ProductRequestAuthority implements OnModuleDestroy {
  private readonly hub = new ClassroomLiveHub();
  private server?: Server;
  private stopping = false;

  constructor(accounts: FirebaseProductService, config: ConfigService, private readonly classes: ClassroomDatabase) {
    super(accounts, config);
  }

  attach(server: Server) {
    if (this.server || this.stopping) throw Error('Classroom socket is already bound or stopped.');
    this.server = server;
    server.on('upgrade', this.upgrade);
  }

  stop() {
    if (this.stopping) return;
    this.stopping = true;
    this.hub.stop();
  }

  onModuleDestroy() {
    this.stop();
    this.server?.off('upgrade', this.upgrade);
  }

  private readonly upgrade = (request: IncomingMessage, socket: Duplex, head: Buffer) => {
    const route = classroomLivePath.exec(request.url ?? '');
    if (!route) return;
    try {
      const settings = this.settings();
      if (this.stopping || this.config.get('DATA_CLASSROOM_ENABLED') !== 'true' ||
          request.method !== 'GET' || request.headers.origin !== settings.origin ||
          request.headers['sec-websocket-protocol'] !== classroomLiveProtocol || head.length > 4096) {
        socket.destroy();
        return;
      }
      const workspace = classroomWorkspace(decodeURIComponent(route[1]));
      const id = classroomId(route[2]);
      if (encodeURIComponent(workspace) !== route[1]) throw classroomUnavailable();
      const req = request as Request;
      cookies(req, {} as Response, error => {
        if (error || !req.cookies?.[settings.session] || !req.cookies?.[settings.device]) {
          socket.destroy();
          return;
        }
        // Revalidate the original device and current class relationship before
        // admitting the socket and again on every renewal, without touching idle time.
        let sessionId: string | undefined;
        this.hub.accept(request, socket, head, id, async accountId => {
          if (this.stopping || this.config.get('DATA_CLASSROOM_ENABLED') !== 'true') throw classroomUnavailable();
          const current = await this.current(req, false);
          if (current.uid !== accountId || !current.sessionId || (sessionId && current.sessionId !== sessionId)) {
            throw classroomUnavailable();
          }
          if (!sessionId) await this.service.rateLimit('classroom-live-open', current.uid, 30);
          const actor = classroomActor(current.uid, workspace, await this.service.me(current.uid));
          if (!actor) throw classroomUnavailable();
          await this.classes.transaction(tx => scopedClassroom(tx, actor, id, false));
          sessionId = current.sessionId;
          return actor.role;
        });
      });
    } catch {
      socket.destroy();
    }
  };
}
