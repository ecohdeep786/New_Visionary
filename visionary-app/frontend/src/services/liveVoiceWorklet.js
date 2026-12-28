const packetSamples = 320;
const targetRate = 16_000;

class LiveVoiceCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.phase = 0;
    this.total = 0;
    this.count = 0;
    this.offset = 0;
    this.packet = new DataView(new ArrayBuffer(packetSamples * 2));
  }

  process(inputs) {
    const channel = inputs[0]?.[0];
    if (!channel) return true;
    for (const sample of channel) {
      this.total += sample;
      this.count++;
      this.phase += targetRate;
      if (this.phase < sampleRate) continue;
      this.phase -= sampleRate;
      const amplitude = Math.max(-1, Math.min(1, this.total / this.count));
      this.packet.setInt16(this.offset * 2, Math.round(amplitude * (amplitude < 0 ? 32768 : 32767)), true);
      this.total = 0;
      this.count = 0;
      this.offset++;
      if (this.offset === packetSamples) {
        const { buffer } = this.packet;
        this.port.postMessage(buffer, [buffer]);
        this.packet = new DataView(new ArrayBuffer(packetSamples * 2));
        this.offset = 0;
      }
    }
    return true;
  }
}

registerProcessor('visionary-live-voice', LiveVoiceCapture);
