import { randomUUID } from 'node:crypto';
import { WebSocket, type RawData } from 'ws';
import { voiceConnectionMs, voiceControls, voiceModelEvent, voiceModelReady, voicePacketBytes,
  type VoiceModelContext } from './voice.contract';
import { VoiceIntelligence } from './voice-intelligence';
import { VoiceState, voiceTurnView, type VoiceLease, type VoiceTurn } from './voice-state';
import { VoiceTopics } from './voice-topics';

type Playback = { id: string; segment: number; audioBytes: number; ended: boolean };
const textOf = (message: RawData) => Buffer.isBuffer(message) ? message.toString('utf8')
  : (Array.isArray(message) ? Buffer.concat(message) : Buffer.from(message)).toString('utf8');

export class LiveVoice {
  private readonly abort = new AbortController();
  private model?: WebSocket;
  private turn: VoiceTurn | null = null;
  private playback: Playback | null = null;
  private interrupting: Pick<Playback, 'id' | 'segment'> | null = null;
  private ready = false;
  private talk = false;
  private capturePackets = 0;
  private window = { at: 0, received: 0 };
  private queue = Promise.resolve();
  private queued = 0;
  private polling = false;
  private pulseAt = 0;
  private interval?: ReturnType<typeof setInterval>;
  private answerTimer?: ReturnType<typeof setTimeout>;
  private earlyChecks = 0;
  private deadline?: ReturnType<typeof setTimeout>;
  private unwatch?: () => void;

  constructor(private readonly browser: WebSocket, private readonly lease: VoiceLease, private readonly context: VoiceModelContext,
    private readonly models: VoiceIntelligence, private readonly state: VoiceState, private readonly topics: VoiceTopics,
    private readonly authorized: () => Promise<void>) {}

  async run() {
    this.browser.once('close', () => this.close());
    this.browser.on('error', () => this.close(1011));
    this.deadline = setTimeout(() => this.close(4000), voiceConnectionMs);
    this.unwatch = this.state.watch(this.lease, () => this.close(4001));
    const opening = AbortSignal.any([this.abort.signal, AbortSignal.timeout(8000)]);
    opening.addEventListener('abort', () => { if (!this.ready) this.close(1013); }, { once: true });
    try {
      const { ws, adapterVersion } = await this.models.socket(this.context, opening);
      if (this.abort.signal.aborted) { ws.terminate(); return; }
      this.model = ws;
      ws.on('error', () => this.close(1013));
      ws.once('close', () => this.close(1013));
      ws.on('message', (message, binary) => {
        try {
          if (binary) throw Error();
          const value: unknown = JSON.parse(textOf(message));
          if (!this.ready) {
            voiceModelReady(value, this.context, adapterVersion);
            this.ready = true;
            this.output({ kind: 'ready', mode: this.lease.mode });
            this.interval = setInterval(() => this.tick(), 2300);
            this.enqueue(async () => {
              this.turn = await this.state.update(this.lease, turn => turn);
              this.report();
              await this.advance();
            });
            return;
          }
          this.receiveModel(voiceModelEvent(value));
        } catch { this.close(1008); }
      });
      this.browser.on('message', (message, binary) => {
        try {
          if (!this.ready) return;
          if (binary) this.receiveAudio(message);
          else this.control(voiceControls(JSON.parse(textOf(message))));
        } catch { this.close(1008); }
      });
    } catch { this.close(1013); }
  }

  close(code = 1000) {
    if (this.abort.signal.aborted) return;
    this.abort.abort();
    clearInterval(this.interval);
    clearTimeout(this.answerTimer);
    clearTimeout(this.deadline);
    this.unwatch?.();
    this.model?.terminate();
    if (this.browser.readyState === WebSocket.OPEN) {
      this.browser.close(code);
      const timer = setTimeout(() => this.browser.terminate(), 500);
      timer.unref();
    }
    void this.state.leave(this.lease).catch(() => undefined);
  }

  private output(data: unknown) {
    if (this.browser.readyState !== WebSocket.OPEN) return;
    if (this.browser.bufferedAmount > 180_000) { this.close(1013); return; }
    this.browser.send(JSON.stringify(data));
  }

  private command(data: unknown) {
    if (this.model?.readyState !== WebSocket.OPEN) throw Error();
    this.model.send(JSON.stringify(data));
  }

  private enqueue(change: () => Promise<void>) {
    if (this.queued >= 12) { this.close(1013); return; }
    this.queued++;
    this.queue = this.queue.then(async () => {
      if (!this.abort.signal.aborted) await change();
    }).catch(() => this.close(1013)).finally(() => { this.queued--; });
  }

  private tick() {
    if (this.polling || this.abort.signal.aborted) return;
    this.polling = true;
    this.enqueue(async () => {
      try {
        if (Date.now() >= this.pulseAt) {
          await this.authorized();
          await this.state.heartbeat(this.lease);
          this.pulseAt = Date.now() + 3800;
          this.browser.ping();
        }
        if (!this.answerTimer) await this.advance();
      } finally { this.polling = false; }
    });
  }

  // Avoid waiting for the next 2.3 s heartbeat to play a short reply.
  // Serialize reads with the turn queue, and fall back to the existing
  // cadence after three checks. No additional idle polling or worker sends.
  private checkSoon(turn: VoiceTurn) {
    if (turn.status !== 'thinking' || this.answerTimer || this.abort.signal.aborted) return;
    const delay = [300, 550, 850][this.earlyChecks];
    if (!delay) return;
    this.earlyChecks++;
    this.answerTimer = setTimeout(() => {
      this.enqueue(async () => {
        this.answerTimer = undefined;
        if (this.turn === turn) await this.advance();
      });
    }, delay);
  }

  private report() {
    this.output({ kind: 'position', turn: this.turn && voiceTurnView(this.turn) });
  }

  private async save(change: (current: VoiceTurn | null) => VoiceTurn | null) {
    this.turn = await this.state.update(this.lease, change);
    this.report();
  }

  private receiveAudio(message: RawData) {
    if (!Buffer.isBuffer(message) || message.length !== voicePacketBytes) throw Error();
    if (this.lease.mode === 'push_to_talk' && !this.talk) return;
    const now = Date.now();
    if (now - this.window.at >= 1000) this.window = { at: now, received: 0 };
    this.window.received++;
    if (this.window.received > 85 || !this.model || this.model.readyState !== WebSocket.OPEN ||
        this.model.bufferedAmount > 64_000) throw Error();
    this.capturePackets++;
    this.model.send(message, { binary: true });
  }

  private interrupted(turn: VoiceTurn) {
    return this.interrupting?.id === turn.id && this.interrupting.segment === turn.segment;
  }

  private interrupt() {
    // A position is reported before the next answer lookup finishes. Accept
    // interruption during that gap as well as while samples are playing.
    const turn = this.turn;
    if (turn?.status !== 'speaking' || this.interrupted(turn)) return;
    const target = { id: turn.id, segment: turn.segment };
    this.interrupting = target;
    const track = this.playback;
    this.playback = null;
    this.output({ kind: 'stop_audio' });
    if (track) this.command({ kind: 'interrupt', id: track.id, segment: track.segment });
    this.enqueue(async () => {
      try {
        await this.save(current => current?.id === target.id && current.segment === target.segment &&
          current.status === 'speaking' ? { ...current, status: 'interrupted' } : current);
      } finally {
        if (this.interrupting === target) this.interrupting = null;
      }
    });
  }

  private control(command: ReturnType<typeof voiceControls>) {
    if (command.kind === 'talk') {
      if (this.lease.mode !== 'push_to_talk' || this.talk === command.active) return;
      this.talk = command.active;
      this.command({ kind: 'talk', active: this.talk });
      if (this.talk) this.interrupt();
    } else if (command.kind === 'interrupt') this.interrupt();
    else if (command.kind === 'retry') {
      const requested = this.turn;
      if (requested?.status !== 'failed' && requested?.status !== 'interrupted') return;
      const retryCommandId = requested.input && requested.runFailed ? randomUUID() : requested.retryCommandId;
      this.enqueue(async () => {
        await this.save(turn => {
          if (turn?.id !== requested.id || turn.status !== requested.status || turn.segment !== requested.segment ||
              turn.retryCommandId !== requested.retryCommandId || turn.runFailed !== requested.runFailed) return turn;
          if (!turn.input) return { ...turn, status: 'speaking' };
          return { ...turn, status: 'pending', segment: 0, runFailed: false, ...(retryCommandId && { retryCommandId }) };
        });
        await this.advance();
      });
    } else if (command.kind === 'ack') {
      const playback = this.playback;
      if (!playback?.ended || command.id !== playback.id || command.segment !== playback.segment) return;
      this.playback = null;
      this.enqueue(async () => {
        await this.save(turn => turn?.id === command.id && turn.status === 'speaking' && turn.segment === command.segment
          ? { ...turn, segment: turn.segment + 1 } : turn);
        await this.advance();
      });
    }
  }

  private receiveModel(event: ReturnType<typeof voiceModelEvent>) {
    if (event.kind === 'speech_started') {
      if (this.capturePackets > 0) this.interrupt();
    } else if (event.kind === 'transcript') {
      if (this.capturePackets < 3) return;
      this.capturePackets = 0;
      this.interrupt();
      this.enqueue(async () => {
        if (this.turn?.status === 'pending' || this.turn?.status === 'thinking' || this.turn?.status === 'failed' && this.turn.input) return;
        await this.authorized();
        await this.save(() => ({ id: randomUUID(), status: 'pending', input: event.text, segment: 0, createdAt: Date.now() }));
        await this.advance();
      });
    } else {
      const playback = this.playback;
      if (!playback || playback.id !== event.id || playback.segment !== event.segment || playback.ended) return;
      if (event.kind === 'audio_end') {
        if (playback.audioBytes === 0) { this.close(1013); return; }
        playback.ended = true;
      } else {
        playback.audioBytes += Math.floor(event.pcm.length * 3 / 4);
        if (playback.audioBytes > 3_000_000) { this.close(1013); return; }
      }
      this.output(event);
    }
  }

  private async advance() {
    const turn = this.turn;
    if (!turn || this.playback || this.abort.signal.aborted || this.interrupted(turn)) return;
    if (turn.status === 'pending') {
      try {
        await this.authorized();
        const current = await this.state.update(this.lease, saved => saved);
        if (current?.id !== turn.id || current.status !== 'pending' || current.retryCommandId !== turn.retryCommandId) return;
        await this.topics.send(this.lease, current);
        await this.save(current => current?.id === turn.id ? { ...current, status: 'thinking' } : current);
        this.earlyChecks = 0;
        if (this.turn?.id === turn.id) this.checkSoon(this.turn);
      } catch {
        await this.save(current => current?.id === turn.id ? { ...current, status: 'failed' } : current);
      }
      return;
    }
    if (turn.status !== 'thinking' && turn.status !== 'speaking') return;
    const answer = await this.topics.answer(this.lease, turn.id, turn.segment);
    if (this.abort.signal.aborted || this.interrupted(turn)) return;
    if (answer.status === 'waiting') return this.checkSoon(turn);
    const matches = (current: VoiceTurn | null) => current?.id === turn.id && current.segment === turn.segment &&
      current.status === turn.status;
    if (answer.status === 'failed') {
      await this.save(current => matches(current) ? { ...current, status: 'failed', runFailed: true } : current);
      return;
    }
    const text = answer.segments[turn.segment];
    if (text) {
      await this.authorized();
      if (this.abort.signal.aborted || this.interrupted(turn)) return;
    }
    const status = text ? 'speaking' : 'finished';
    await this.save(current => matches(current) ? { ...current, status, input: null } : current);
    if (text && !this.abort.signal.aborted && !this.interrupted(turn) && this.turn?.id === turn.id &&
        this.turn.segment === turn.segment && this.turn.status === 'speaking') {
      this.playback = { id: turn.id, segment: turn.segment, audioBytes: 0, ended: false };
      this.command({ kind: 'speak', id: turn.id, segment: turn.segment, text });
    }
  }
}
