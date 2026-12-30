import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { WebSocket } from 'ws';
import { CloudRunIntelligenceClient, cloudRunHeaders, modelServiceOrigin, withinDeadline } from '../guide/cloud-run-intelligence-client';
import { modelCapability } from '../guide/ask-adapter.contract';
import { voiceModelContext, voiceModelProtocol, type VoiceModelContext } from './voice.contract';

export function liveVoiceEnabled(config: ConfigService) {
  return config.get('DATA_LIVE_VOICE_ENABLED') === 'true';
}

type VoiceReadiness = { state: 'ready'; adapterVersion: string } |
  { state: 'awaiting_model_runtime' | 'degraded'; adapterVersion: null };

@Injectable()
export class VoiceIntelligence {
  readonly enabled: boolean;
  private readonly origin?: string;
  private readonly client?: CloudRunIntelligenceClient;
  private readonly headers = cloudRunHeaders();
  private probe?: { expiresAt: number; status: Promise<VoiceReadiness> };

  constructor(config: ConfigService) {
    this.enabled = liveVoiceEnabled(config);
    if (this.enabled) {
      try {
        this.origin = modelServiceOrigin(config.get('VOICE_MODEL_ORIGIN', ''));
        this.client = new CloudRunIntelligenceClient(this.origin, this.headers);
      } catch { /* The text flow stays available with the voice runtime disconnected. */ }
    }
  }

  async status(refresh = false): Promise<VoiceReadiness> {
    if (!this.enabled) return { state: 'awaiting_model_runtime', adapterVersion: null };
    if (!this.client) return { state: 'degraded', adapterVersion: null };
    if (refresh || !this.probe || this.probe.expiresAt <= Date.now()) {
      const status = this.client.exchange('/ml/capabilities', 1800).then(value => {
        const adapterVersion = modelCapability(value, 'voice');
        return adapterVersion ? { state: 'ready' as const, adapterVersion }
          : { state: 'awaiting_model_runtime' as const, adapterVersion: null };
      }).catch(() => ({ state: 'degraded' as const, adapterVersion: null }));
      this.probe = { expiresAt: Date.now() + 20_000, status };
    }
    return this.probe.status;
  }

  async socket(context: VoiceModelContext, signal: AbortSignal) {
    const opening = voiceModelContext(context);
    const origin = this.origin;
    if (!origin) throw Error('Live voice service is unavailable.');
    const [status, supplied] = await Promise.all([this.status(), withinDeadline(this.headers(origin), signal)]);
    signal.throwIfAborted();
    if (status.state !== 'ready') throw Error('Live voice service is unavailable.');
    const auth = new Headers(supplied).get('Authorization');
    if (!/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(auth ?? '')) throw Error('Live voice service is unavailable.');
    const ws = new WebSocket('wss:' + origin.slice(6) + '/ml/voice', voiceModelProtocol, {
      headers: { Authorization: auth! }, followRedirects: false, handshakeTimeout: 5000, maxPayload: 12_000, perMessageDeflate: false,
    });
    ws.on('error', () => undefined);
    ws.once('open', () => ws.send(JSON.stringify({ kind: 'open', ...opening })));
    return { ws, adapterVersion: status.adapterVersion };
  }
}
