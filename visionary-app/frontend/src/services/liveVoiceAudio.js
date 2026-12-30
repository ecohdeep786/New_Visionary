import captureModule from './liveVoiceWorklet.js?url&no-inline';

const sampleRate = 16_000;
const packetBytes = 640;
const stopTracks = stream => stream?.getTracks().forEach(track => track.stop());

export class LiveVoiceAudio {
  constructor(send, unavailable) {
    this.send = send;
    this.unavailable = unavailable;
    this.context = new AudioContext();
    this.sources = new Set();
    this.captureId = 0;
    this.nextStart = 0;
    this.resume = this.context.resume().catch(() => undefined);
  }

  async preload() {
    this.worklet ??= this.context.audioWorklet.addModule(captureModule);
    await this.worklet;
  }

  async capture() {
    const captureId = ++this.captureId;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: false,
      });
      if (captureId !== this.captureId || this.closed) { stopTracks(stream); return false; }
      this.stream = stream;
      for (const track of stream.getAudioTracks()) track.addEventListener('ended', () => {
        if (this.stream === stream) this.unavailable('microphone');
      }, { once: true });
      await this.preload();
      if (captureId !== this.captureId || this.closed) return false;
      this.input = this.context.createMediaStreamSource(stream);
      this.captureNode = new AudioWorkletNode(this.context, 'visionary-live-voice');
      this.captureNode.port.onmessage = ({ data }) => {
        if (this.stream === stream && data instanceof ArrayBuffer && data.byteLength === packetBytes) this.send(data);
      };
      this.input.connect(this.captureNode);
      this.captureNode.connect(this.context.destination);
      return true;
    } catch (error) {
      // A released press can settle after another press already owns the mic.
      if (captureId !== this.captureId || this.closed) return false;
      this.stopCapture();
      throw error;
    }
  }

  stopCapture() {
    this.captureId++;
    const stream = this.stream;
    this.stream = null;
    stopTracks(stream);
    this.input?.disconnect();
    if (this.captureNode) {
      this.captureNode.port.onmessage = null;
      this.captureNode.port.close();
      this.captureNode.disconnect();
    }
    this.input = null;
    this.captureNode = null;
  }

  // The server reports a position before sending samples. Only a new speaking
  // position may start playback. An interrupt or ack leaves the last position
  // in place so delayed samples and duplicate reports cannot restart it.
  position(turn) {
    if (this.closed) return;
    if (turn?.status !== 'speaking') {
      this.lastPosition = null;
      this.stopPlayback();
      return;
    }
    const { id, segment } = turn;
    if (this.lastPosition?.id === id && segment <= this.lastPosition.segment) return;
    this.stopPlayback();
    this.lastPosition = { id, segment };
    this.playback = { id, segment, ended: false, started: false };
  }

  play(id, segment, pcm) {
    const playback = this.playback;
    if (this.closed || !playback || playback.id !== id || playback.segment !== segment || playback.ended) return;
    if (typeof pcm !== 'string' || !pcm || pcm.length > 8536) return;
    const bytes = Uint8Array.from(atob(pcm), value => value.charCodeAt(0));
    if (!bytes.length || bytes.length > 6400 || bytes.length % 2) throw Error('Invalid voice audio.');
    const data = new DataView(bytes.buffer);
    const audio = this.context.createBuffer(1, bytes.length / 2, sampleRate);
    const samples = audio.getChannelData(0);
    for (let index = 0; index < samples.length; index++) samples[index] = data.getInt16(index * 2, true) / 32768;
    const source = this.context.createBufferSource();
    source.buffer = audio;
    source.connect(this.context.destination);
    const start = Math.max(this.context.currentTime + 0.025, this.nextStart);
    this.nextStart = start + audio.duration;
    this.sources.add(source);
    source.onended = () => {
      if (!this.sources.delete(source) || this.playback !== playback) return;
      source.disconnect();
      this.ack();
    };
    source.start(start);
    playback.started = true;
  }

  finish(id, segment) {
    if (this.playback?.id !== id || this.playback.segment !== segment) return;
    this.playback.ended = true;
    this.ack();
  }

  ack() {
    const playback = this.playback;
    if (playback?.started && playback.ended && !this.sources.size) {
      this.playback = null;
      this.send({ kind: 'ack', id: playback.id, segment: playback.segment });
    }
  }

  stopPlayback() {
    this.playback = null;
    this.nextStart = 0;
    for (const source of this.sources) { source.onended = null; source.stop(); source.disconnect(); }
    this.sources.clear();
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.stopCapture();
    this.stopPlayback();
    void this.context.close().catch(() => undefined);
  }
}
