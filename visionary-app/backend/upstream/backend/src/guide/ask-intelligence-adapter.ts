import { CloudRunIntelligenceClient, modelServiceOrigin } from './cloud-run-intelligence-client';
import { askCapability, askInput, askResult, type AskInput } from './ask-adapter.contract';

export const guideModelOrigin = modelServiceOrigin;

export class AskIntelligenceAdapter {
  private readonly client: CloudRunIntelligenceClient;
  constructor(...args: ConstructorParameters<typeof CloudRunIntelligenceClient>) {
    this.client = new CloudRunIntelligenceClient(...args);
  }

  async capability(signal?: AbortSignal) {
    return askCapability(await this.client.exchange('/ml/capabilities', 4000, undefined, signal));
  }

  async reply(input: AskInput, adapterVersion: string, signal?: AbortSignal) {
    const verified = askInput(input);
    return askResult(await this.client.exchange('/ml/ask', 25000, { key: verified.runId, body: verified }, signal), verified, adapterVersion);
  }
}
