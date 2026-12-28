import type { VoiceModelContext } from '../voice/voice.contract';
import { CloudRunIntelligenceClient } from './cloud-run-intelligence-client';
import { guideClipCapability, guideClipResult } from './guide-clip.contract';

const path = '/ml/voice/transcriptions';

export class GuideClipAdapter {
  private readonly client: CloudRunIntelligenceClient;
  constructor(...args: ConstructorParameters<typeof CloudRunIntelligenceClient>) {
    this.client = new CloudRunIntelligenceClient(...args);
  }

  async capability(signal?: AbortSignal) {
    return guideClipCapability(await this.client.exchange(path, 3500, undefined, signal));
  }

  async transcribe(context: VoiceModelContext, pcm: Buffer, adapterVersion: string, signal?: AbortSignal) {
    return guideClipResult(await this.client.exchange(path, 14_000, {
      key: context.requestId,
      body: { ...context, pcm: pcm.toString('base64') },
    }, signal), context, adapterVersion);
  }
}
