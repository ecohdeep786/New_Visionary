// Browser meeting media helpers: authenticated long-poll room signaling with
// an explicit local-only transport, real WebRTC peer mesh, local
// microphone/camera/screen tracks, speaking detection and browser captions.
// Pure helpers stay import-safe for Node tests.

import {
  isMeetingReaction, meetingAudioConstraints, meetingCaptionError, meetingMediaErrorMessage,
  meetingMediaSupported, meetingScreenShareError, meetingScreenShareSupported, meetingSpeechSupported,
  meetingVideoConstraints,
} from './meetingFormat.js';

const SIGNAL_CHANNEL = 'visionary:meetings:signal:';

export function createMeetingClientId(scope = globalThis) {
  try {
    const uuid = scope?.crypto?.randomUUID?.();
    if (typeof uuid === 'string') return uuid.replace(/-/g, '').slice(0, 24);
  } catch { /* fall through to random id */ }
  return 'client-' + Math.random().toString(36).slice(2, 12) + Date.now().toString(36);
}

export function meetingSignalInitiator(selfId, peerId) {
  return String(selfId || '') > String(peerId || '');
}

export function meetingSignalUrl(workspaceId, meetingId) {
  return '/api/workspaces/' + encodeURIComponent(workspaceId) + '/apps/meetings/' + encodeURIComponent(meetingId) + '/signal';
}

function isPermissionError(error) {
  return ['NotAllowedError', 'PermissionDeniedError', 'SecurityError'].includes(String(error?.name || ''));
}

export function releaseMeetingStream(stream) {
  for (const track of stream?.getTracks?.() || []) {
    try { track.stop(); } catch { /* already stopped */ }
  }
}

function isTerminalSignalError(error) {
  return [401, 403, 404, 405, 409, 410, 501].includes(Number(error?.status));
}

function abortError() {
  try { return new DOMException('Aborted', 'AbortError'); } catch { return Object.assign(Error('Aborted'), { name: 'AbortError' }); }
}

function wait(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(abortError()); return; }
    const timer = setTimeout(() => { signal?.removeEventListener?.('abort', stop); resolve(); }, ms);
    function stop() { clearTimeout(timer); reject(abortError()); }
    signal?.addEventListener?.('abort', stop, { once: true });
  });
}

export class MeetingSignalChannel {
  constructor({ meetingId, clientId, uid, email = '', transport = null, onEvent, onStatus }) {
    this.meetingId = meetingId;
    this.clientId = clientId;
    this.uid = uid;
    this.email = email;
    this.transport = transport;
    this.minPollMs = transport?.computer ? 4000 : 200;
    this.onEvent = onEvent;
    this.onStatus = onStatus;
    this.mode = 'none';
    this.closed = false;
    this.cursor = null;
    this.retry = 300;
    this.controllers = new Set();
    this.broadcast = null;
    this.started = false;
  }

  async start() {
    if (this.started || this.closed) return;
    this.started = true;
    if (!this.transport) { this.startLocal(); return; }
    // A failed authenticated request must never move a room to an
    // unauthenticated BroadcastChannel, even on the same browser.
    this.mode = 'connecting';
    return this.loop();
  }

  controller() {
    const controller = new AbortController();
    this.controllers.add(controller);
    return controller;
  }

  async loop() {
    let failures = 0;
    while (!this.closed && (this.mode === 'connecting' || this.mode === 'room')) {
      const controller = this.controller();
      const startedAt = Date.now();
      try {
        const reply = await this.transport.poll(this.cursor, controller.signal);
        if (this.closed) return;
        failures = 0;
        this.retry = 300;
        if (Number.isSafeInteger(reply.cursor)) this.cursor = reply.cursor;
        const first = this.mode === 'connecting';
        if (first) {
          this.mode = 'room';
          this.onStatus?.('room');
          if (Array.isArray(reply.participants)) this.onEvent?.({ type: 'peers', participants: reply.participants });
        }
        if (Array.isArray(reply.events)) for (const event of reply.events) this.handleServerEvent(event);
        if (first) {
          if (!this.closed) void this.loop();
          return;
        }
        // The server normally waits nine seconds. Rapid event batches or a
        // saturated waiter queue can return immediately and must not spin.
        const remaining = this.minPollMs - (Date.now() - startedAt);
        if (remaining > 0) await wait(remaining, controller.signal);
      } catch (error) {
        if (this.closed || controller.signal.aborted) return;
        if (error?.status === 429 || isTerminalSignalError(error) || ++failures >= 4) {
          this.mode = 'closed';
          this.onStatus?.('closed', error);
          return;
        }
        try { await wait(this.retry, controller.signal); } catch { return; }
        this.retry = Math.min(4000, this.retry * 2);
      } finally {
        this.controllers.delete(controller);
      }
    }
  }

  handleServerEvent(event) {
    if (!event || typeof event !== 'object') return;
    const from = event.from || event.client || '';
    if (!from || from === this.clientId) return;
    const base = { from, uid: event.uid || '', at: event.at || Date.now() };
    if (event.type === 'peer') {
      this.onEvent?.({ type: 'peer', action: event.action === 'left' ? 'left' : 'joined', client: from, uid: base.uid, email: typeof event.email === 'string' ? event.email : '' });
    } else if (event.type === 'signal') {
      this.onEvent?.({ type: 'signal', ...base, data: event.data });
    } else if (event.type === 'reaction') {
      if (isMeetingReaction(event.emoji)) this.onEvent?.({ type: 'reaction', ...base, emoji: event.emoji });
    } else if (event.type === 'caption') {
      if (typeof event.text === 'string' && event.text) {
        this.onEvent?.({ type: 'caption', ...base, text: event.text.slice(0, 280), final: event.final === true, lang: event.lang || 'en-US' });
      }
    } else if (event.type === 'presence') {
      if (event.presence && typeof event.presence === 'object') this.onEvent?.({ type: 'presence', ...base, presence: event.presence });
    } else if (event.type === 'control') {
      this.onEvent?.({ type: 'control', ...base, action: event.action, targetUid: event.targetUid || '' });
    }
  }

  startLocal() {
    const Broadcast = globalThis.BroadcastChannel;
    if (typeof Broadcast !== 'function' || !this.meetingId) {
      this.mode = 'unavailable';
      this.onStatus?.('unavailable');
      return;
    }
    try {
      this.broadcast = new Broadcast(SIGNAL_CHANNEL + this.meetingId);
    } catch {
      this.mode = 'unavailable';
      this.onStatus?.('unavailable');
      return;
    }
    this.mode = 'local';
    this.onStatus?.('local');
    this.broadcast.onmessage = event => this.handleLocalMessage(event?.data);
    this.postLocal({ type: 'probe' });
  }

  postLocal(message) {
    if (!this.broadcast || this.closed) return;
    try { this.broadcast.postMessage({ ...message, client: this.clientId, uid: this.uid, email: this.email }); }
    catch { /* channel closed */ }
  }

  handleLocalMessage(data) {
    if (this.closed || !data || typeof data !== 'object' || data.client === this.clientId) return;
    const from = String(data.client || '');
    if (!/^[A-Za-z0-9_-]{8,64}$/.test(from)) return;
    const base = { from, uid: typeof data.uid === 'string' ? data.uid : '', at: Date.now() };
    if (data.type === 'probe') {
      this.onEvent?.({ type: 'peer', action: 'joined', client: from, uid: base.uid, email: typeof data.email === 'string' ? data.email : '' });
      this.postLocal({ type: 'here', to: from });
    } else if (data.type === 'here') {
      if (data.to !== this.clientId) return;
      this.onEvent?.({ type: 'peer', action: 'joined', client: from, uid: base.uid, email: typeof data.email === 'string' ? data.email : '' });
    } else if (data.type === 'leave') {
      this.onEvent?.({ type: 'peer', action: 'left', client: from, uid: base.uid });
    } else if (data.to && data.to !== this.clientId) {
      return;
    } else if (data.type === 'signal') {
      this.onEvent?.({ type: 'signal', ...base, data: data.data });
    } else if (data.type === 'reaction') {
      if (isMeetingReaction(data.emoji)) this.onEvent?.({ type: 'reaction', ...base, emoji: data.emoji });
    } else if (data.type === 'caption') {
      if (typeof data.text === 'string' && data.text) {
        this.onEvent?.({ type: 'caption', ...base, text: data.text.slice(0, 280), final: data.final === true, lang: data.lang || 'en-US' });
      }
    } else if (data.type === 'presence') {
      if (data.presence && typeof data.presence === 'object') this.onEvent?.({ type: 'presence', ...base, presence: data.presence });
    } else if (data.type === 'control') {
      this.onEvent?.({ type: 'control', ...base, action: data.action, targetUid: data.targetUid || '' });
    }
  }

  async send(type, payload = {}) {
    if (this.closed) return;
    if (this.mode === 'room') {
      try {
        await this.transport.post(type, payload);
      } catch (error) {
        if (!this.closed && error?.status === 429) {
          this.mode = 'closed';
          this.onStatus?.('closed', error);
        }
        throw error;
      }
      return;
    }
    if (this.mode === 'local') {
      this.postLocal({ ...payload, type });
      return;
    }
    throw Object.assign(Error('Meeting signaling is unavailable.'), { code: 'signal_unavailable' });
  }

  close({ notify = true } = {}) {
    if (this.closed) return;
    this.closed = true;
    for (const controller of this.controllers) { try { controller.abort(); } catch { /* already closed */ } }
    this.controllers.clear();
    if (notify && this.mode === 'room' && this.transport) {
      void this.transport.post('leave', {}).catch(() => {});
    } else if (notify && this.mode === 'local' && this.broadcast) {
      this.postLocal({ type: 'leave' });
    }
    try { this.broadcast?.close(); } catch { /* closed */ }
    this.broadcast = null;
    this.mode = 'closed';
  }
}

function emptySnapshot(initialMicOn, initialCameraOn, clientId) {
  return {
    clientId,
    status: 'idle',
    signalMode: 'connecting',
    localStream: null,
    screenStream: null,
    micOn: initialMicOn === true,
    cameraOn: initialCameraOn === true,
    sharing: false,
    audioError: '',
    videoError: '',
    screenError: '',
    selfSpeaking: false,
    micLevel: 0,
    captionsOn: false,
    captionError: '',
    captionsSupported: meetingSpeechSupported(),
    remotes: [],
  };
}

export class MeetingMediaSession {
  constructor({
    meeting, uid, email = '', clientId, settings, initialMicOn, initialCameraOn,
    iceServers = [], createSignalTransport, onChange, onReaction, onCaption, onControl, onNotice, onEmptyCall, onDisconnected,
  }) {
    this.meeting = meeting;
    this.uid = uid;
    this.email = email;
    this.clientId = clientId || createMeetingClientId();
    this.settings = { ...settings };
    this.iceServers = Array.isArray(iceServers) ? iceServers : [];
    this.createSignalTransport = createSignalTransport;
    this.onChange = onChange;
    this.onReaction = onReaction;
    this.onCaption = onCaption;
    this.onControl = onControl;
    this.onNotice = onNotice;
    this.onEmptyCall = onEmptyCall;
    this.onDisconnected = onDisconnected;
    this.localStream = new MediaStream();
    this.screenStream = null;
    this.peers = new Map();
    this.analysers = new Map();
    this.captioner = null;
    this.audioContext = null;
    this.speakingTimer = null;
    this.started = false;
    this.stopped = false;
    this.lastPresence = '';
    this.channel = null;
    this.inputRequests = { audio: 0, video: 0 };
    this.snapshot = emptySnapshot(initialMicOn, initialCameraOn, this.clientId);
    this.snapshot.localStream = this.localStream;
  }

  emit() {
    if (this.stopped) return;
    if (this.captioner && this.captioner.track !== this.captionInput()) this.stopCaptioner();
    this.snapshot.localStream = this.localStream;
    this.snapshot.screenStream = this.screenStream;
    this.snapshot.remotes = [...this.peers.values()].map(entry => ({
      client: entry.client,
      uid: entry.uid || '',
      email: entry.email || '',
      stream: entry.remoteStream,
      connection: entry.pc?.connectionState || 'new',
      presence: {
        muted: Boolean(entry.presence.muted),
        cameraOff: Boolean(entry.presence.cameraOff),
        speaking: Boolean(entry.presence.speaking || entry.analyserSpeaking),
        sharing: Boolean(entry.presence.sharing),
      },
    }));
    try { this.onChange?.({ ...this.snapshot, remotes: [...this.snapshot.remotes] }); }
    catch { /* UI callback must not stop media */ }
  }

  async start() {
    if (this.started || this.stopped) return;
    this.started = true;
    this.speakingTimer = setInterval(() => this.measureSpeaking(), 280);
    this.engine = setInterval(() => this.emptyCallCheck(), 30000);
    this.emit();
    const wantAudio = this.snapshot.micOn;
    const wantVideo = this.snapshot.cameraOn;
    if (wantAudio || wantVideo) await this.acquireMedia({ audio: wantAudio, video: wantVideo });
    else { this.snapshot.status = 'active'; this.emit(); }
    if (this.stopped) return;
    let transport = null;
    try {
      transport = this.createSignalTransport?.(this.clientId) || null;
    } catch { /* unavailable */ }
    if (this.createSignalTransport && !transport) {
      this.disconnect();
      return;
    }
    this.channel = new MeetingSignalChannel({
      meetingId: this.meeting?.id, clientId: this.clientId, uid: this.uid, email: this.email, transport,
      onEvent: event => this.handleSignal(event),
      onStatus: (mode, error) => {
        if (mode === 'closed') { this.disconnect(error); return; }
        this.snapshot.signalMode = mode === 'room' ? 'room' : mode === 'local' ? 'local' : 'unavailable';
        if (mode === 'unavailable') this.notice('Room signaling is unavailable.');
        this.emit();
        if (mode === 'room' || mode === 'local') this.sendPresence();
      },
    });
    void this.channel.start();
  }

  disconnect(error) {
    if (this.stopped) return;
    this.stop();
    this.notice('Room signaling is unavailable.');
    this.onDisconnected?.(error);
  }

  notice(messageKey) {
    try { this.onNotice?.(messageKey); } catch { /* UI callback */ }
  }

  emptyCallCheck() {
    if (!this.settings.leaveEmptyCalls || !this.onEmptyCall) return;
    if (this.peers.size > 0) { this.aloneSince = 0; return; }
    if (!this.aloneSince) { this.aloneSince = Date.now(); return; }
    if (Date.now() - this.aloneSince >= 5 * 60 * 1000) this.onEmptyCall();
  }

  async acquireMedia({ audio, video }) {
    if (!meetingMediaSupported()) {
      this.snapshot.status = 'unavailable';
      const message = 'Camera and microphone aren\'t supported in this browser.';
      if (audio) { this.snapshot.audioError = message; this.snapshot.micOn = false; }
      if (video) { this.snapshot.videoError = message; this.snapshot.cameraOn = false; }
      this.emit();
      return;
    }
    this.snapshot.status = 'requesting';
    if (audio) this.snapshot.audioError = '';
    if (video) this.snapshot.videoError = '';
    this.emit();
    const media = globalThis.navigator.mediaDevices;
    if (audio && video) {
      const micRequest = ++this.inputRequests.audio;
      const cameraRequest = ++this.inputRequests.video;
      try {
        const stream = await media.getUserMedia({
          audio: meetingAudioConstraints(this.settings), video: meetingVideoConstraints(this.settings),
        });
        if (this.stopped) { releaseMeetingStream(stream); return; }
        this.attachLocalStream(stream, {
          audio: micRequest === this.inputRequests.audio,
          video: cameraRequest === this.inputRequests.video,
        });
      } catch (error) {
        if (this.stopped) return;
        if (isPermissionError(error)) {
          const message = meetingMediaErrorMessage(error);
          if (micRequest === this.inputRequests.audio) {
            this.snapshot.audioError = message;
            this.snapshot.micOn = false;
          }
          if (cameraRequest === this.inputRequests.video) {
            this.snapshot.videoError = message;
            this.snapshot.cameraOn = false;
          }
        } else {
          if (micRequest === this.inputRequests.audio) await this.acquireOne('audio');
          if (cameraRequest === this.inputRequests.video) await this.acquireOne('video');
        }
      }
    } else {
      if (audio) await this.acquireOne('audio');
      if (video) await this.acquireOne('video');
    }
    const hasTrack = this.localStream.getTracks().some(track => track.readyState === 'live');
    this.snapshot.status = hasTrack ? 'active' : ((this.snapshot.audioError || this.snapshot.videoError) ? 'blocked' : 'active');
    this.emit();
    if (this.snapshot.audioError || this.snapshot.videoError) this.notice(this.snapshot.audioError || this.snapshot.videoError);
    this.sendPresence();
  }

  async acquireOne(kind) {
    const media = globalThis.navigator?.mediaDevices;
    if (this.stopped || !media?.getUserMedia) return false;
    const request = ++this.inputRequests[kind];
    try {
      const stream = await media.getUserMedia(kind === 'audio'
        ? { audio: meetingAudioConstraints(this.settings) }
        : { video: meetingVideoConstraints(this.settings) });
      if (this.stopped || request !== this.inputRequests[kind]) { releaseMeetingStream(stream); return false; }
      this.attachLocalStream(stream, { audio: kind === 'audio', video: kind === 'video' });
      return true;
    } catch (error) {
      if (this.stopped || request !== this.inputRequests[kind]) return false;
      const message = meetingMediaErrorMessage(error);
      if (kind === 'audio') { this.snapshot.audioError = message; this.snapshot.micOn = false; }
      else { this.snapshot.videoError = message; this.snapshot.cameraOn = false; }
      if (this.snapshot.status !== 'requesting') this.notice(message);
      this.emit();
      return false;
    }
  }

  attachLocalStream(stream, kinds) {
    for (const track of stream.getTracks()) {
      const kind = track.kind === 'audio' ? 'audio' : 'video';
      if (!kinds?.[kind]) { track.stop(); continue; }
      const old = kind === 'audio' ? this.localStream.getAudioTracks() : this.localStream.getVideoTracks();
      for (const existing of old) { existing.stop(); this.localStream.removeTrack(existing); }
      this.localStream.addTrack(track);
      track.enabled = kind === 'audio' || !this.snapshot.sharing;
      if (kind === 'audio') this.snapshot.micOn = true;
      else this.snapshot.cameraOn = true;
      this.replaceSenderTrack(kind);
      track.addEventListener('ended', () => this.handleTrackEnded(kind, track));
      if (kind === 'audio') {
        this.watchCaptionInput(track);
        this.removeAnalyser('self');
        this.ensureAnalyser('self', this.localStream);
      }
    }
    this.emit();
    this.sendPresence();
  }

  replaceSenderTrack(kind) {
    // Resolve the active source at the moment of replacement. Camera changes
    // during a presentation must never override the shared screen.
    const track = kind === 'video' ? this.outgoingVideoTrack() : this.currentAudioTrack();
    const senderKind = kind === 'video' ? 'videoSender' : 'audioSender';
    for (const entry of this.peers.values()) {
      const sender = entry[senderKind];
      if (sender && typeof sender.replaceTrack === 'function') {
        // Existing sendrecv transceivers accept a replacement directly.
        // Sending a new offer from both participants here causes offer glare.
        void sender.replaceTrack(track).catch(() => {
          if (!this.stopped && this.peers.get(entry.client) === entry) this.notice(kind === 'video' && this.snapshot.sharing
            ? 'Screen share could not be started.' : 'Camera or microphone could not be started.');
        });
      } else if (entry.hadRemoteDescription && entry.pc.signalingState === 'stable') {
        void this.renegotiate(entry);
      }
    }
  }

  ensureTransceivers(entry) {
    if (entry.audioTransceiver && entry.videoTransceiver) return;
    try {
      const audioTrack = this.currentAudioTrack();
      const videoTrack = this.outgoingVideoTrack();
      if (!entry.audioTransceiver) {
        entry.audioTransceiver = entry.pc.addTransceiver(audioTrack || 'audio', {
          direction: 'sendrecv', ...(audioTrack && this.localStream ? { streams: [this.localStream] } : {}),
        });
        entry.audioSender = entry.audioTransceiver.sender;
      }
      if (!entry.videoTransceiver) {
        entry.videoTransceiver = entry.pc.addTransceiver(videoTrack || 'video', {
          direction: 'sendrecv', ...(videoTrack && this.localStream ? { streams: [this.localStream] } : {}),
        });
        entry.videoSender = entry.videoTransceiver.sender;
      }
    } catch { /* transceivers unavailable */ }
  }

  async attachOfferTransceivers(entry) {
    for (const transceiver of entry.pc.getTransceivers()) {
      const kind = transceiver.receiver?.track?.kind;
      if (kind !== 'audio' && kind !== 'video') continue;
      const key = kind === 'audio' ? 'audioTransceiver' : 'videoTransceiver';
      const senderKey = kind === 'audio' ? 'audioSender' : 'videoSender';
      if (entry[key]) continue;
      entry[key] = transceiver;
      entry[senderKey] = transceiver.sender;
      try { transceiver.direction = 'sendrecv'; } catch { /* direction fixed */ }
      const track = kind === 'audio' ? this.currentAudioTrack() : this.outgoingVideoTrack();
      if (track) {
        try { transceiver.sender.setStreams?.(this.localStream); } catch { /* streams optional */ }
        try { await transceiver.sender.replaceTrack(track); } catch { /* track unavailable */ }
      }
    }
  }

  async renegotiate(entry) {
    if (entry.makingOffer || this.stopped) return;
    entry.makingOffer = true;
    try {
      this.ensureTransceivers(entry);
      const offer = await entry.pc.createOffer();
      if (entry.pc.signalingState !== 'stable') return;
      await entry.pc.setLocalDescription(offer);
      const description = entry.pc.localDescription;
      await this.channel?.send('signal', {
        to: entry.client,
        data: { description: { type: description.type, sdp: description.sdp } },
      });
    } catch { /* negotiation raced with another update */ }
    finally { entry.makingOffer = false; }
  }

  handleTrackEnded(kind, track) {
    if (this.stopped || !this.localStream.getTracks().includes(track)) return;
    this.localStream.removeTrack(track);
    if (kind === 'audio') {
      this.snapshot.micOn = false;
      this.snapshot.selfSpeaking = false;
      this.snapshot.micLevel = 0;
      this.removeAnalyser('self');
    } else this.snapshot.cameraOn = false;
    this.replaceSenderTrack(kind);
    this.emit();
    this.sendPresence();
  }

  currentAudioTrack() { return this.localStream.getAudioTracks().find(track => track.readyState === 'live') || null; }
  currentVideoTrack() { return this.localStream.getVideoTracks().find(track => track.readyState === 'live') || null; }
  outgoingVideoTrack() {
    if (this.snapshot.sharing) return this.screenStream?.getVideoTracks().find(track => track.readyState === 'live') || null;
    return this.currentVideoTrack();
  }

  async setMicEnabled(enabled) {
    if (this.stopped) return;
    if (!enabled) {
      this.inputRequests.audio++;
      const track = this.currentAudioTrack();
      if (track) track.enabled = false;
      this.snapshot.micOn = false;
      this.snapshot.micLevel = 0;
      this.emit();
      this.sendPresence();
      return;
    }
    const track = this.currentAudioTrack();
    if (track) {
      track.enabled = true;
      this.snapshot.micOn = true;
      this.snapshot.audioError = '';
      this.syncCaptioner();
      this.emit();
      this.sendPresence();
      return;
    }
    await this.acquireOne('audio');
  }

  async toggleMic() { await this.setMicEnabled(!this.snapshot.micOn); }

  async setCameraEnabled(enabled) {
    if (this.stopped) return;
    if (!enabled) {
      this.inputRequests.video++;
      const track = this.currentVideoTrack();
      if (track) track.enabled = false;
      this.snapshot.cameraOn = false;
      this.emit();
      this.sendPresence();
      return;
    }
    const track = this.currentVideoTrack();
    if (track) {
      track.enabled = !this.snapshot.sharing;
      this.snapshot.cameraOn = true;
      this.snapshot.videoError = '';
      this.emit();
      this.sendPresence();
      return;
    }
    await this.acquireOne('video');
  }

  async toggleCamera() { await this.setCameraEnabled(!this.snapshot.cameraOn); }

  async startScreenShare(surface = 'monitor') {
    if (this.stopped) return false;
    if (this.snapshot.sharing) return true;
    if (!meetingScreenShareSupported()) {
      this.snapshot.screenError = 'Screen sharing isn\'t available in this browser.';
      this.emit();
      this.notice(this.snapshot.screenError);
      return false;
    }
    try {
      const stream = await globalThis.navigator.mediaDevices.getDisplayMedia({
        video: surface ? { displaySurface: surface } : true, audio: false,
      });
      if (this.stopped || this.screenStream) { releaseMeetingStream(stream); return false; }
      const track = stream.getVideoTracks()[0];
      if (track?.readyState !== 'live') { releaseMeetingStream(stream); throw Object.assign(Error('No display track.'), { name: 'NotFoundError' }); }
      // Pause the camera before attempting replaceTrack. Even if a sender
      // rejects the replacement, the old camera cannot continue publishing.
      const camera = this.currentVideoTrack();
      if (camera) camera.enabled = false;
      this.screenStream = stream;
      this.snapshot.screenStream = stream;
      this.snapshot.sharing = true;
      this.snapshot.screenError = '';
      this.replaceSenderTrack('video');
      track.addEventListener('ended', () => { if (this.screenStream === stream) void this.stopScreenShare(); });
      this.emit();
      this.sendPresence();
      return true;
    } catch (error) {
      this.snapshot.screenError = meetingScreenShareError(error);
      this.emit();
      this.notice(this.snapshot.screenError);
      return false;
    }
  }

  async stopScreenShare() {
    if (!this.snapshot.sharing) return;
    const stream = this.screenStream;
    this.screenStream = null;
    this.snapshot.screenStream = null;
    this.snapshot.sharing = false;
    for (const track of stream?.getTracks?.() || []) { try { track.stop(); } catch { /* stopped */ } }
    const cameraTrack = this.currentVideoTrack();
    if (cameraTrack) cameraTrack.enabled = Boolean(this.snapshot.cameraOn);
    this.replaceSenderTrack('video');
    this.emit();
    this.sendPresence();
  }

  async switchDevice(kind, deviceId) {
    if (this.stopped || !globalThis.navigator?.mediaDevices?.getUserMedia) return;
    const value = typeof deviceId === 'string' ? deviceId : '';
    const wasAudioOn = this.snapshot.micOn;
    const wasVideoOn = this.snapshot.cameraOn;
    this.settings = kind === 'audioinput'
      ? { ...this.settings, microphoneId: value }
      : { ...this.settings, cameraId: value };
    const targetKind = kind === 'audioinput' ? 'audio' : 'video';
    const request = ++this.inputRequests[targetKind];
    if (!(targetKind === 'audio' ? wasAudioOn : wasVideoOn)) {
      // Selecting a device while muted sets a preference, never a capture request.
      const old = targetKind === 'audio' ? this.currentAudioTrack() : this.currentVideoTrack();
      if (old) {
        old.stop();
        this.localStream.removeTrack(old);
        if (targetKind === 'audio') this.removeAnalyser('self');
        this.replaceSenderTrack(targetKind);
      }
      return;
    }
    try {
      const constraints = kind === 'audioinput'
        ? { audio: meetingAudioConstraints(this.settings, value) }
        : { video: meetingVideoConstraints(this.settings, value) };
      const stream = await globalThis.navigator.mediaDevices.getUserMedia(constraints);
      const track = kind === 'audioinput' ? stream.getAudioTracks()[0] : stream.getVideoTracks()[0];
      if (this.stopped || !track || request !== this.inputRequests[targetKind]) { releaseMeetingStream(stream); return; }
      const old = targetKind === 'audio' ? this.localStream.getAudioTracks() : this.localStream.getVideoTracks();
      for (const existing of old) { existing.stop(); this.localStream.removeTrack(existing); }
      this.localStream.addTrack(track);
      track.enabled = targetKind === 'audio' ? wasAudioOn : wasVideoOn && !this.snapshot.sharing;
      this.replaceSenderTrack(targetKind);
      track.addEventListener('ended', () => this.handleTrackEnded(targetKind, track));
      if (targetKind === 'audio') {
        this.snapshot.micOn = wasAudioOn;
        this.snapshot.audioError = '';
        this.watchCaptionInput(track);
        this.removeAnalyser('self');
        this.ensureAnalyser('self', this.localStream);
      } else {
        this.snapshot.cameraOn = wasVideoOn;
        this.snapshot.videoError = '';
      }
      this.emit();
      this.sendPresence();
    } catch (error) {
      if (this.stopped || request !== this.inputRequests[targetKind]) return;
      const message = meetingMediaErrorMessage(error);
      if (kind === 'audioinput') this.snapshot.audioError = message;
      else this.snapshot.videoError = message;
      this.emit();
      this.notice(message);
    }
  }

  async setResolution(resolution) {
    this.settings = { ...this.settings, sendResolution: resolution };
    if (this.stopped) return;
    const existing = this.currentVideoTrack();
    if (!existing || !this.snapshot.cameraOn) return;
    const request = ++this.inputRequests.video;
    const wasOn = this.snapshot.cameraOn;
    try {
      const stream = await globalThis.navigator.mediaDevices.getUserMedia({
        video: meetingVideoConstraints(this.settings),
      });
      const track = stream.getVideoTracks()[0];
      if (this.stopped || !track || request !== this.inputRequests.video) { releaseMeetingStream(stream); return; }
      for (const old of this.localStream.getVideoTracks()) { old.stop(); this.localStream.removeTrack(old); }
      this.localStream.addTrack(track);
      track.enabled = wasOn && !this.snapshot.sharing;
      this.replaceSenderTrack('video');
      track.addEventListener('ended', () => this.handleTrackEnded('video', track));
      this.snapshot.cameraOn = wasOn;
      this.snapshot.videoError = '';
      this.emit();
      this.sendPresence();
    } catch (error) {
      if (this.stopped || request !== this.inputRequests.video) return;
      const message = meetingMediaErrorMessage(error);
      this.snapshot.videoError = message;
      this.emit();
      this.notice(message);
    }
  }

  setCaptions(enabled, language) {
    if (this.stopped) return false;
    const lang = language || this.settings.captionsLanguage || 'en-US';
    this.settings = { ...this.settings, captionsLanguage: lang };
    this.snapshot.captionError = '';
    if (!enabled) {
      this.stopCaptioner();
      this.snapshot.captionsOn = false;
      this.emit();
      return false;
    }
    if (!meetingSpeechSupported()) {
      this.stopCaptioner();
      this.snapshot.captionsOn = false;
      this.snapshot.captionError = 'Captions aren\'t available in this browser.';
      this.emit();
      this.notice(this.snapshot.captionError);
      return false;
    }
    this.snapshot.captionsOn = true;
    this.syncCaptioner();
    this.emit();
    return this.snapshot.captionsOn;
  }

  // Reading the room's captions must never open a microphone. Recognition
  // follows the live input selected by the call, including hardware mute.
  captionInput() {
    if (this.stopped || !this.snapshot.captionsOn || !this.snapshot.micOn) return null;
    const track = this.currentAudioTrack();
    return track?.enabled && !track.muted ? track : null;
  }

  watchCaptionInput(track) {
    const changed = () => {
      if (this.stopped || track !== this.currentAudioTrack()) return;
      this.syncCaptioner();
      this.emit();
    };
    track.addEventListener('mute', changed);
    track.addEventListener('unmute', changed);
    this.syncCaptioner();
  }

  syncCaptioner() {
    const track = this.captionInput();
    const lang = this.settings.captionsLanguage || 'en-US';
    if (track && this.captioner?.track === track && this.captioner.lang === lang) return;
    this.stopCaptioner();
    if (!track) return;
    const Recognition = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;
    let recognition;
    try { recognition = new Recognition(); }
    catch {
      this.snapshot.captionsOn = false;
      this.snapshot.captionError = 'Captions aren\'t available in this browser.';
      this.notice(this.snapshot.captionError);
      return;
    }
    const entry = { recognition, track, lang, restart: null };
    this.captioner = entry;
    const current = () => this.captioner === entry && this.captionInput() === track;
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = lang;
    recognition.onresult = event => {
      if (!current()) return;
      let interim = '';
      let final = '';
      for (let index = event.resultIndex || 0; index < event.results.length; index += 1) {
        const result = event.results[index];
        const text = result?.[0]?.transcript || '';
        if (result?.isFinal) final += text; else interim += text;
      }
      const text = (final || interim).trim();
      if (!text) return;
      const isFinal = Boolean(final);
      try { this.onCaption?.({ client: this.clientId, uid: this.uid, self: true, text, final: isFinal, lang, at: Date.now() }); }
      catch { /* UI callback */ }
      if (isFinal && current()) void this.channel?.send('caption', { text, final: true, lang }).catch(() => {});
    };
    recognition.onerror = event => {
      if (!current()) return;
      const code = String(event?.error || '');
      if (code === 'no-speech' || code === 'aborted') return;
      const message = meetingCaptionError(code);
      this.snapshot.captionError = message;
      if (code === 'not-allowed' || code === 'service-not-allowed' || code === 'language-not-supported') {
        this.stopCaptioner();
        this.snapshot.captionsOn = false;
        this.notice(message);
        this.emit();
      }
    };
    recognition.onend = () => {
      if (!current() || entry.restart !== null) return;
      entry.restart = setTimeout(() => {
        entry.restart = null;
        if (!current()) return;
        try { recognition.start(track); } catch { /* already starting */ }
      }, 250);
    };
    try { recognition.start(track); }
    catch {
      this.stopCaptioner();
      this.snapshot.captionsOn = false;
      this.snapshot.captionError = 'Captions aren\'t available in this browser.';
      this.notice(this.snapshot.captionError);
    }
  }

  stopCaptioner() {
    const entry = this.captioner;
    this.captioner = null;
    if (!entry) return;
    if (entry.restart !== null) clearTimeout(entry.restart);
    try { entry.recognition.onend = null; } catch { /* ignore */ }
    try { entry.recognition.onresult = null; } catch { /* ignore */ }
    try { entry.recognition.onerror = null; } catch { /* ignore */ }
    try {
      if (typeof entry.recognition.abort === 'function') entry.recognition.abort();
      else entry.recognition.stop();
    } catch { /* already ended */ }
  }

  async sendReaction(emoji) {
    if (!isMeetingReaction(emoji)) return false;
    try { await this.channel?.send('reaction', { emoji }); return true; }
    catch (error) {
      if (error?.code === 'signal_unavailable') this.notice('Room signaling is unavailable.');
      return false;
    }
  }

  async sendControl(action, targetUid = '') {
    try {
      await this.channel?.send('control', action === 'mute' ? { action, targetUid } : { action });
      return true;
    } catch (error) {
      this.notice(error?.message || 'Room signaling is unavailable.');
      return false;
    }
  }

  sendPresence() {
    if (this.stopped || !['room', 'local'].includes(this.channel?.mode)) return;
    const presence = {
      muted: !this.snapshot.micOn, cameraOff: !this.snapshot.cameraOn,
      // Remote devices measure the incoming audio directly. Do not spend
      // account-verification calls on transient speaking changes locally.
      speaking: !this.channel.transport?.computer && Boolean(this.snapshot.selfSpeaking), sharing: Boolean(this.snapshot.sharing),
    };
    const key = JSON.stringify(presence);
    if (key === this.lastPresence) return;
    this.lastPresence = key;
    void this.channel.send('presence', { presence }).catch(() => {});
  }

  handleSignal(event) {
    if (this.stopped || !event) return;
    if (event.type === 'peers') {
      for (const peer of event.participants || []) {
        if (!peer?.client || peer.client === this.clientId) continue;
        this.addPeer(peer.client, { uid: peer.uid, email: peer.email });
        this.updatePeerPresence(peer.client, peer);
        if (meetingSignalInitiator(this.clientId, peer.client)) void this.initiateOffer(peer.client);
      }
      return;
    }
    if (event.type === 'peer') {
      if (!event.client || event.client === this.clientId) return;
      if (event.action === 'left') { this.removePeer(event.client); return; }
      this.addPeer(event.client, { uid: event.uid, email: event.email });
      if (meetingSignalInitiator(this.clientId, event.client)) void this.initiateOffer(event.client);
      return;
    }
    if (event.type === 'presence') {
      if (event.from && event.from !== this.clientId) this.updatePeerPresence(event.from, { ...event.presence, uid: event.uid });
      return;
    }
    if (event.type === 'signal') {
      if (!event.from || event.from === this.clientId) return;
      void this.handlePeerSignal(event.from, event.uid, event.data);
      return;
    }
    if (event.type === 'reaction') {
      try { this.onReaction?.({ id: createMeetingClientId() + '-' + Date.now(), emoji: event.emoji, uid: event.uid, client: event.from, self: false, at: Date.now() }); }
      catch { /* UI callback */ }
      return;
    }
    if (event.type === 'caption') {
      try { this.onCaption?.({ client: event.from, uid: event.uid, self: false, text: event.text, final: event.final, lang: event.lang, at: Date.now() }); }
      catch { /* UI callback */ }
      return;
    }
    if (event.type === 'control') {
      if (event.action === 'mute' && event.targetUid === this.uid) {
        void this.setMicEnabled(false);
        try { this.onControl?.({ action: 'mute', from: event.uid, self: true }); } catch { /* UI callback */ }
      } else if (event.action === 'mute-all' && event.uid !== this.uid) {
        void this.setMicEnabled(false);
        try { this.onControl?.({ action: 'mute-all', from: event.uid }); } catch { /* UI callback */ }
      }
    }
  }

  addPeer(client, info = {}) {
    let entry = this.peers.get(client);
    if (entry) {
      if (info.uid) entry.uid = info.uid;
      if (info.email) entry.email = info.email;
      return entry;
    }
    const PC = globalThis.RTCPeerConnection;
    if (typeof PC !== 'function') return null;
    let pc;
    try { pc = new PC({ iceServers: this.iceServers || [] }); }
    catch { return null; }
    entry = {
      client, uid: info.uid || '', email: info.email || '', pc,
      remoteStream: new MediaStream(), audioTransceiver: null, videoTransceiver: null,
      audioSender: null, videoSender: null, pendingCandidates: [], hadRemoteDescription: false,
      makingOffer: false, presence: { muted: false, cameraOff: false, speaking: false, sharing: false },
      analyserSpeaking: false, lastPresenceJson: '',
    };
    pc.onicecandidate = event => {
      if (!event.candidate) return;
      void this.channel?.send('signal', {
        to: client,
        data: { candidate: { candidate: event.candidate.candidate, sdpMid: event.candidate.sdpMid, sdpMLineIndex: event.candidate.sdpMLineIndex, usernameFragment: event.candidate.usernameFragment || null } },
      }).catch(() => {});
    };
    pc.ontrack = event => {
      const stream = event.streams?.[0];
      if (stream) {
        entry.remoteStream = stream;
      } else {
        entry.remoteStream.addTrack(event.track);
      }
      event.track.addEventListener('ended', () => this.emit());
      event.track.addEventListener('mute', () => this.emit());
      event.track.addEventListener('unmute', () => this.emit());
      if (event.track.kind === 'audio') this.ensureAnalyser(client, entry.remoteStream);
      this.emit();
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        this.removeAnalyser(client);
      }
      this.emit();
    };
    this.peers.set(client, entry);
    this.emit();
    return entry;
  }

  removePeer(client) {
    const entry = this.peers.get(client);
    if (!entry) return;
    this.peers.delete(client);
    this.removeAnalyser(client);
    try { entry.pc.onicecandidate = null; entry.pc.ontrack = null; entry.pc.onconnectionstatechange = null; entry.pc.close(); } catch { /* closed */ }
    this.emit();
  }

  updatePeerPresence(client, patch) {
    let entry = this.peers.get(client);
    if (!entry) entry = this.addPeer(client, { uid: patch.uid || '' });
    if (!entry) return;
    const next = { ...entry.presence };
    for (const key of ['muted', 'cameraOff', 'speaking', 'sharing']) {
      if (typeof patch?.[key] === 'boolean') next[key] = patch[key];
    }
    entry.presence = next;
    const serialized = JSON.stringify(entry.presence);
    if (serialized !== entry.lastPresenceJson) {
      entry.lastPresenceJson = serialized;
      this.emit();
    }
  }

  async initiateOffer(client) {
    const entry = this.peers.get(client);
    if (!entry || entry.makingOffer || this.stopped) return;
    if (entry.pc.signalingState !== 'stable') return;
    if (entry.offerSent) return;
    entry.offerSent = true;
    entry.makingOffer = true;
    try {
      this.ensureTransceivers(entry);
      const offer = await entry.pc.createOffer();
      await entry.pc.setLocalDescription(offer);
      const description = entry.pc.localDescription;
      await this.channel?.send('signal', {
        to: client,
        data: { description: { type: description.type, sdp: description.sdp } },
      });
    } catch {
      entry.offerSent = false;
    } finally {
      entry.makingOffer = false;
    }
  }

  async handlePeerSignal(client, uid, data) {
    if (!data || typeof data !== 'object') return;
    const entry = this.addPeer(client, { uid });
    if (!entry) return;
    const pc = entry.pc;
    try {
      if (data.description && (data.description.type === 'offer' || data.description.type === 'answer')) {
        const description = { type: data.description.type, sdp: data.description.sdp };
        if (description.type === 'offer') {
          if (pc.signalingState !== 'stable' && pc.signalingState !== 'have-remote-offer') return;
          await pc.setRemoteDescription(description);
          entry.hadRemoteDescription = true;
          await this.attachOfferTransceivers(entry);
          await this.flushCandidates(entry);
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          const local = pc.localDescription;
          await this.channel?.send('signal', {
            to: client,
            data: { description: { type: local.type, sdp: local.sdp } },
          });
        } else if (description.type === 'answer') {
          if (pc.signalingState !== 'have-local-offer') return;
          await pc.setRemoteDescription(description);
          entry.hadRemoteDescription = true;
          await this.flushCandidates(entry);
        }
      } else if (data.candidate) {
        const candidate = {
          candidate: typeof data.candidate.candidate === 'string' ? data.candidate.candidate : '',
          sdpMid: data.candidate.sdpMid ?? null,
          sdpMLineIndex: data.candidate.sdpMLineIndex ?? null,
          usernameFragment: data.candidate.usernameFragment ?? null,
        };
        if (entry.hadRemoteDescription) {
          try { await pc.addIceCandidate(candidate); } catch { /* stale candidate */ }
        } else {
          entry.pendingCandidates.push(candidate);
        }
      }
    } catch { /* negotiation state changed */ }
  }

  async flushCandidates(entry) {
    const list = entry.pendingCandidates.splice(0);
    for (const candidate of list) {
      try { await entry.pc.addIceCandidate(candidate); } catch { /* stale candidate */ }
    }
  }

  ensureAnalyser(key, stream) {
    if (this.analysers.has(key)) return;
    const audioTrack = stream?.getAudioTracks?.().find(track => track.readyState === 'live');
    if (!audioTrack) return;
    const Ctx = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (typeof Ctx !== 'function') return;
    try {
      if (!this.audioContext) this.audioContext = new Ctx();
      if (this.audioContext.state === 'suspended') void this.audioContext.resume().catch(() => {});
      const source = this.audioContext.createMediaStreamSource(stream);
      const analyser = this.audioContext.createAnalyser();
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0.4;
      source.connect(analyser);
      this.analysers.set(key, { source, analyser, data: new Float32Array(analyser.fftSize), speaking: false, quiet: 0 });
    } catch { /* audio analysis unavailable */ }
  }

  removeAnalyser(key) {
    const entry = this.analysers.get(key);
    if (!entry) return;
    this.analysers.delete(key);
    try { entry.source.disconnect(); } catch { /* disconnected */ }
  }

  measureSpeaking() {
    if (this.stopped) return;
    let selfChanged = false;
    for (const [key, entry] of this.analysers) {
      try {
        entry.analyser.getFloatTimeDomainData(entry.data);
        let sum = 0;
        for (let index = 0; index < entry.data.length; index += 1) sum += entry.data[index] * entry.data[index];
        const rms = Math.sqrt(sum / entry.data.length);
        const next = rms > 0.028 ? true : (rms < 0.012 ? false : entry.speaking);
        if (key === 'self') {
          const level = this.snapshot.micOn ? Math.min(1, rms * 14) : 0;
          if (Math.abs(level - (this.snapshot.micLevel || 0)) > 0.06) {
            this.snapshot.micLevel = level;
            selfChanged = true;
          }
        }
        if (next !== entry.speaking) {
          entry.speaking = next;
          if (key === 'self') { this.snapshot.selfSpeaking = next; selfChanged = true; }
          else {
            const peer = this.peers.get(key);
            if (peer) { peer.analyserSpeaking = next; this.emit(); }
          }
        }
      } catch { /* analyser closed */ }
    }
    if (selfChanged) { this.emit(); this.sendPresence(); }
  }

  stop(options) {
    if (this.stopped) return;
    this.stopped = true;
    try { this.channel?.close(options); } catch { /* closed */ }
    this.stopCaptioner();
    if (this.speakingTimer) clearInterval(this.speakingTimer);
    if (this.engine) clearInterval(this.engine);
    this.speakingTimer = null;
    this.engine = null;
    releaseMeetingStream(this.localStream);
    releaseMeetingStream(this.screenStream);
    for (const track of this.localStream.getTracks()) this.localStream.removeTrack(track);
    this.screenStream = null;
    this.snapshot.screenStream = null;
    for (const entry of this.peers.values()) {
      try { entry.pc.onicecandidate = null; entry.pc.ontrack = null; entry.pc.onconnectionstatechange = null; entry.pc.close(); } catch { /* closed */ }
    }
    this.peers.clear();
    this.analysers.clear();
    try { void this.audioContext?.close?.(); } catch { /* closed */ }
    this.audioContext = null;
    this.snapshot.status = 'idle';
    this.snapshot.captionsOn = false;
    this.snapshot.micOn = false;
    this.snapshot.cameraOn = false;
    this.snapshot.sharing = false;
    this.snapshot.micLevel = 0;
    this.snapshot.remotes = [];
  }
}

export function createMeetingChime() {
  let context = null;
  return {
    play() {
      const Ctx = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (typeof Ctx !== 'function') return;
      try {
        if (!context) context = new Ctx();
        if (context.state === 'suspended') void context.resume().catch(() => {});
        const now = context.currentTime;
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        oscillator.type = 'sine';
        oscillator.frequency.setValueAtTime(660, now);
        oscillator.frequency.exponentialRampToValueAtTime(880, now + 0.12);
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.exponentialRampToValueAtTime(0.06, now + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
        oscillator.connect(gain);
        gain.connect(context.destination);
        oscillator.start(now);
        oscillator.stop(now + 0.3);
      } catch { /* sound unavailable */ }
    },
    close() {
      try { void context?.close?.(); } catch { /* closed */ }
      context = null;
    },
  };
}
