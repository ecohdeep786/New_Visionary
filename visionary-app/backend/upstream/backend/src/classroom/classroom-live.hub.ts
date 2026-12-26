import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocket, WebSocketServer } from 'ws';
import { liveFrameCounts } from './classroom-live.models';

export const classroomLiveProtocol = 'visionary-classroom-3d-v1';
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const recheckMs = 12_000, authorizationTimeoutMs = 8_000, reconnectMs = 12_000;
type Authorize = (accountId: string) => Promise<'teacher' | 'learner'>;
type Scene = { model: string; frame: number; yaw: number; pitch: number; zoom: number };
type Peer = { ws: WebSocket; uid: string; role: 'teacher' | 'learner' };
type Lesson = { id: string; owner: string; controller?: Peer; scene: Scene; expiry?: NodeJS.Timeout };
type Room = { id: string; revision: number; peers: Set<Peer>; lesson?: Lesson };

function exact(value: unknown, keys: string): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).sort().join(',') === keys;
}

function within(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
}

// Only authored, public scene parameters are allowed on this channel. It never
// carries student identities, questions, text, attachments or private progress.
function scene(value: unknown): value is Scene {
  if (!exact(value, 'frame,model,pitch,yaw,zoom')) return false;
  const { model, frame, pitch, yaw, zoom } = value;
  return typeof model === 'string' && Object.hasOwn(liveFrameCounts, model) &&
    within(frame, 0, liveFrameCounts[model] - 1) && Number.isInteger(frame) &&
    within(yaw, -Math.PI, Math.PI) && within(pitch, -1.42, 1.42) && within(zoom, .69, 2.2);
}

function snapshot(room: Room, peer: Peer) {
  const { ws } = peer;
  if (ws.readyState !== WebSocket.OPEN) return;
  // Never let an offline device accumulate a replay of stale camera movements.
  if (ws.bufferedAmount > 32_768) return ws.terminate();
  const { revision, lesson } = room;
  ws.send(JSON.stringify({
    type: 'room', sessionId: lesson?.id ?? null, revision,
    scene: lesson?.scene ?? null, controlling: lesson?.controller === peer,
  }));
}

function publish(room: Room) {
  room.revision++;
  for (const peer of room.peers) snapshot(room, peer);
}

// One hub per server process. A class ID comes from the validated route, never
// from a frame. The transport revalidates the same session and class on renewal.
export class ClassroomLiveHub {
  private readonly server = new WebSocketServer({ noServer: true, maxPayload: 1_024, perMessageDeflate: false });
  private readonly rooms = new Map<string, Room>();
  private stopping = false;

  accept(request: IncomingMessage, socket: Duplex, head: Buffer, classId: string, authorize: Authorize) {
    if (this.stopping || this.server.clients.size >= 1_024 || head.length > 2_048 || !uuid.test(classId)
      || request.headers['sec-websocket-protocol'] !== classroomLiveProtocol) {
      socket.destroy();
      return;
    }
    this.server.handleUpgrade(request, socket, head, ws => this.connect(ws, classId, authorize));
  }

  private connect(ws: WebSocket, classId: string, authorize: Authorize) {
    let uid: string, peer: Peer, room: Room, closed = false, waitingForPong = false;
    let credits = 25, last = performance.now();
    let alarm = setTimeout(() => reject(1008), 5_000);
    const ping = setInterval(() => {
      if (ws.readyState !== WebSocket.OPEN) return;
      if (waitingForPong) return ws.terminate();
      waitingForPong = true;
      ws.ping();
    }, 4_000);
    const detach = (denied: boolean) => {
      if (closed) return;
      closed = true;
      clearTimeout(alarm);
      clearInterval(ping);
      if (peer) this.leave(room, peer, denied);
    };
    const reject = (code: number) => {
      detach(code === 1008);
      if (ws.readyState === WebSocket.OPEN) ws.close(code, 'Classroom unavailable');
    };
    const verify = async () => {
      clearTimeout(alarm);
      alarm = setTimeout(() => reject(1013), authorizationTimeoutMs);
      try {
        const role = await authorize(uid);
        if (closed || this.stopping || ws.readyState !== WebSocket.OPEN) return;
        if ((role !== 'teacher' && role !== 'learner') || (peer && peer.role !== role)) return reject(1008);
        if (!peer) {
          room = this.rooms.get(classId);
          if (!room) {
            if (this.rooms.size >= 1_024) return reject(1013);
            room = { id: classId, revision: 0, peers: new Set() };
            this.rooms.set(classId, room);
          }
          if (room.peers.size >= 256 || [...room.peers].filter(p => p.uid === uid).length >= 6) return reject(1013);
          peer = { ws, uid, role };
          room.peers.add(peer);
        }
        clearTimeout(alarm);
        alarm = setTimeout(verify, recheckMs);
        snapshot(room, peer);
      } catch (error) {
        const status = error?.status ?? error?.getStatus?.();
        reject(status === 429 || status >= 500 ? 1013 : 1008);
      }
    };
    ws.on('pong', () => { waitingForPong = false; });
    ws.on('error', () => { detach(false); ws.terminate(); });
    ws.on('close', () => detach(false));
    ws.on('message', (data, binary) => {
      if (closed || this.stopping) return;
      // Permit a short burst for network jitter at 20 camera samples per second.
      const now = performance.now();
      credits = Math.min(25, credits + (now - last) / 40) - 1;
      last = now;
      if (binary || credits < 0) return reject(1008);
      let message: unknown;
      try { message = JSON.parse(data.toString()); } catch { return reject(1008); }
      if (!uid) {
        if (!exact(message, 'accountId,type') || message.type !== 'hello' || typeof message.accountId !== 'string'
          || !/^[a-zA-Z0-9_-]{1,128}$/.test(message.accountId) || /^__.*__$/.test(message.accountId)) return reject(1008);
        uid = message.accountId;
        void verify();
        return;
      }
      if (peer?.role !== 'teacher' || !this.command(room, peer, message)) reject(1008);
    });
  }

  private command(room: Room, peer: Peer, message: unknown) {
    const { lesson } = room;
    if (exact(message, 'scene,type') && message.type === 'start' && scene(message.scene)) {
      if (lesson) snapshot(room, peer);
      else {
        room.lesson = { id: randomUUID(), owner: peer.uid, controller: peer, scene: message.scene };
        publish(room);
      }
      return true;
    }
    if (!(exact(message, 'scene,sessionId,type') && message.type === 'move' && scene(message.scene))
      && !(exact(message, 'sessionId,type') && (message.type === 'end' || message.type === 'resume'))) return false;
    if (typeof message.sessionId !== 'string' || !uuid.test(message.sessionId)) return false;
    // Session IDs fence stale messages after a lesson ends. Only the original
    // teacher can resume and only one connection may control the camera.
    if (!lesson || lesson.id !== message.sessionId || lesson.owner !== peer.uid) {
      snapshot(room, peer);
    } else if (message.type === 'end') {
      this.end(room);
    } else if (message.type === 'resume' && !lesson.controller) {
      clearTimeout(lesson.expiry);
      lesson.controller = peer;
      publish(room);
    } else if (message.type === 'move' && lesson.controller === peer && scene(message.scene) &&
        message.scene.model === lesson.scene.model) {
      lesson.scene = message.scene;
      publish(room);
    } else snapshot(room, peer);
    return true;
  }

  private leave(room: Room, peer: Peer, denied: boolean) {
    room.peers.delete(peer);
    const { lesson } = room;
    if (lesson?.controller === peer) {
      if (denied || this.stopping) return this.end(room);
      lesson.controller = undefined;
      lesson.expiry = setTimeout(() => {
        if (room.lesson === lesson && !lesson.controller) this.end(room);
      }, reconnectMs);
      publish(room);
    }
    if (!room.peers.size && !room.lesson) this.rooms.delete(room.id);
  }

  private end(room: Room) {
    clearTimeout(room.lesson?.expiry);
    room.lesson = undefined;
    if (!this.stopping) publish(room);
    if (!room.peers.size) this.rooms.delete(room.id);
  }

  stop() {
    if (this.stopping) return;
    this.stopping = true;
    for (const room of this.rooms.values()) clearTimeout(room.lesson?.expiry);
    this.rooms.clear();
    for (const ws of this.server.clients) ws.close(1001, 'Server stopping');
    this.server.close();
  }
}
