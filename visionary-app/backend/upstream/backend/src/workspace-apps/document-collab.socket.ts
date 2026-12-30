import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import cookieParser = require('cookie-parser');
import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import type { Request, Response } from 'express';
import { WebSocketServer } from 'ws';
import { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import { ProductRequestAuthority } from '../auth/firebase-product/request-authority';
import { fileId, workspaceId as parseWorkspaceId } from '../workspace-files/workspace-files.contract';
import { WorkspaceAppsAuthority, type Actor } from './workspace-apps.authority';
import { collabProtocol, WorkspaceCollabHub } from './workspace-collab.hub';

const collabUpgradePath = /^\/api\/workspaces\/([^/?#]+)\/apps\/items\/([^/?#]+)\/collab$/;
const ticketPattern = /^ticket\.([A-Za-z0-9_-]{43})$/;
const parseCookies = cookieParser();

type Admission = {
  itemId: string;
  app: string;
  name: string;
  revision: number;
  role: string;
  canEdit: boolean;
  canComment: boolean;
};

@Injectable()
export class DocumentCollabSocket extends ProductRequestAuthority implements OnModuleDestroy {
  private readonly connection: DocumentCollabConnection;
  private server?: Server;
  private admitting = 0;
  private stopping = false;

  constructor(
    accounts: FirebaseProductService,
    config: ConfigService,
    private readonly hub: WorkspaceCollabHub,
    authority: WorkspaceAppsAuthority,
  ) {
    super(accounts, config);
    this.connection = new DocumentCollabConnection(hub, authority);
  }

  attach(server: Server) {
    if (this.server) throw Error('Collaboration server already bound.');
    this.server = server;
    server.on('upgrade', this.upgrade);
  }

  stop() {
    this.stopping = true;
    this.hub.stop();
    this.connection.stop();
  }

  onModuleDestroy() {
    this.stop();
    this.server?.off('upgrade', this.upgrade);
  }

  private readonly upgrade = (request: IncomingMessage, socket: Duplex, head: Buffer) => {
    const path = collabUpgradePath.exec(request.url ?? '');
    if (!path) return;
    const protocols = typeof request.headers['sec-websocket-protocol'] === 'string'
      ? request.headers['sec-websocket-protocol'].split(',').map(item => item.trim()) : [];
    const token = protocols.length === 2 && protocols[0] === collabProtocol && ticketPattern.exec(protocols[1]);
    if (!token || this.stopping || this.admitting >= 16 || head.length > 4096 || request.headers.origin !== this.settings().origin) {
      socket.destroy();
      return;
    }
    this.admitting += 1;
    socket.pause();
    const expiry = setTimeout(() => socket.destroy(), 8000);
    const preventCrash = () => socket.destroy();
    socket.once('error', preventCrash);
    void this.accept(request, socket, head, path, token[1]).catch(() => socket.destroy()).finally(() => {
      clearTimeout(expiry);
      socket.off('error', preventCrash);
      this.admitting -= 1;
    });
  };

  private async accept(incoming: IncomingMessage, socket: Duplex, head: Buffer, path: RegExpExecArray, ticketToken: string) {
    const req = incoming as Request;
    await new Promise<void>((resolve, reject) =>
      parseCookies(req, {} as Response, error => error ? reject(error) : resolve()));
    const identity = await this.current(req, false);
    let workspace: string, itemId: string;
    try {
      workspace = parseWorkspaceId(decodeURIComponent(path[1]));
      itemId = fileId(decodeURIComponent(path[2]));
    } catch { throw Error('Invalid collaboration target.'); }
    const actor: Actor = { uid: identity.uid, workspaceId: workspace };
    await this.service.rateLimit('docs-collab-open', actor.uid, 30);
    const ticket = this.hub.consumeTicket(ticketToken, { uid: actor.uid, workspaceId: workspace, itemId, sessionId: identity.sessionId });
    if (!ticket) throw Error('Collaboration ticket is invalid or expired.');
    await this.connection.open(incoming, socket, head, actor, itemId, ticket.displayName);
  }
}

// Both transports authenticate and consume a session-bound, single-use ticket
// first. Authorization against the current File grant always happens here.
export class DocumentCollabConnection {
  private readonly sockets = new WebSocketServer({
    noServer: true, maxPayload: 4096, perMessageDeflate: false,
    handleProtocols: protocols => protocols.has(collabProtocol) ? collabProtocol : false,
  });
  private stopping = false;

  constructor(private readonly hub: WorkspaceCollabHub, private readonly authority: WorkspaceAppsAuthority) {}

  stop() {
    this.stopping = true;
    for (const ws of this.sockets.clients) ws.close(1001, 'Server shutting down');
    try { this.sockets.close(); } catch { /* noServer sockets have already closed */ }
  }

  private async admission(actor: Actor, itemId: string): Promise<Admission> {
    return this.authority.transaction(async tx => {
      await this.authority.requireWorkspaceRead(tx, actor);
      const { access, doc } = await this.authority.requireNative(tx, actor, itemId);
      const canEdit = (access.role === 'owner' || access.role === 'editor') && !access.item.trashed_at;
      return {
        itemId, app: doc.app, name: access.item.name, revision: access.item.current_revision, role: access.role,
        canEdit, canComment: canEdit || access.role === 'commenter',
      };
    }, 8000);
  }

  async open(incoming: IncomingMessage, socket: Duplex, head: Buffer, actor: Actor,
    itemId: string, displayName: string, renew?: () => Promise<void>) {
    const admission = await this.admission(actor, itemId);
    if (socket.destroyed || this.stopping) { socket.destroy(); return; }

    let accepted = false;
    try {
      this.sockets.handleUpgrade(incoming, socket, head, ws => {
        accepted = true;
        let connectionId = '';
        let lastAuth = Date.now();
        const deliver = (payload: unknown) => {
          if (ws.readyState !== ws.OPEN) return;
          try { ws.send(typeof payload === 'string' ? payload : JSON.stringify(payload)); } catch { /* socket closed */ }
        };
        const close = (code = 1000, reason = '') => {
          try { ws.close(code, reason); } catch { /* already closing */ }
        };
        // A File grant can expire or be revoked while a participant is idle.
        // Check it before delivering changes (including comment contents),
        // preserve publication order, and disconnect a stalled consumer.
        let deliveries = Promise.resolve();
        let waiting = 0;
        const send = (payload: unknown) => {
          if (!payload || typeof payload !== 'object' || !('type' in payload)
              || ['ready', 'sync', 'pong'].includes(String(payload.type))) {
            deliver(payload);
            return;
          }
          if (waiting >= 32) { close(4429, 'Please reconnect.'); return; }
          waiting++;
          deliveries = deliveries.then(async () => {
            if (ws.readyState !== ws.OPEN) return;
            await this.admission(actor, itemId);
            deliver(payload);
          }).catch(() => close(4403, 'Access changed.')).finally(() => { waiting--; });
        };
        const joined = this.hub.join(itemId, { uid: actor.uid, displayName, send, close });
        if (!joined) { ws.close(4429, 'This document has too many active collaborators.'); return; }
        connectionId = joined.connectionId;
        send({
          type: 'ready', protocol: collabProtocol, itemId, app: admission.app, name: admission.name,
          revision: admission.revision, role: admission.role, canEdit: admission.canEdit, canComment: admission.canComment,
          you: joined.participant, participants: joined.participants,
        });
        // Computer storage rechecks its signed-in account even for passive
        // listeners. Closing the socket also stops the renewal loop.
        let renewal: ReturnType<typeof setTimeout> | undefined;
        if (renew) {
          const check = async () => {
            try {
              await renew();
              await this.admission(actor, itemId);
              if (ws.readyState === ws.OPEN) renewal = setTimeout(check, 15_000);
            } catch { close(4403, 'Access changed.'); }
          };
          renewal = setTimeout(check, 15_000);
          ws.once('close', () => clearTimeout(renewal));
        }
        const onMessage = async (data: unknown, isBinary: boolean) => {
          if (isBinary) return;
          let payload: Record<string, any>;
          try { payload = JSON.parse(String(data)); } catch { return; }
          if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return;
          if (payload.type === 'ping') { send({ type: 'pong', t: Date.now() }); return; }
          if (payload.type === 'presence') {
            if (Date.now() - lastAuth > 15_000) {
              await this.admission(actor, itemId);
              lastAuth = Date.now();
            }
            const patch = payload.presence && typeof payload.presence === 'object' && !Array.isArray(payload.presence) ? payload.presence : {};
            this.hub.updatePresence(itemId, connectionId, patch);
            return;
          }
          if (payload.type === 'sync') {
            const fresh = await this.admission(actor, itemId);
            lastAuth = Date.now();
            send({ type: 'sync', itemId, revision: fresh.revision, name: fresh.name });
          }
        };
        ws.on('message', (data, isBinary) => {
          void onMessage(data, isBinary).catch(() => {
            if (ws.readyState === ws.OPEN) ws.close(4403, 'Access changed.');
          });
        });
        ws.on('close', () => { if (connectionId) this.hub.leave(itemId, connectionId); });
        ws.on('error', () => { try { ws.terminate(); } catch { /* already closed */ } });
        socket.resume();
      });
    } finally {
      if (!accepted) socket.destroy();
    }
  }
}
