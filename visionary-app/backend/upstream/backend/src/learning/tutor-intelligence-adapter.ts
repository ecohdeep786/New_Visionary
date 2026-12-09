import { CloudRunIntelligenceClient } from '../guide/cloud-run-intelligence-client';
import { modelCapability } from '../guide/ask-adapter.contract';
import { tutorInput, tutorResult, type TutorInput } from './tutor.contract';

export class TutorIntelligenceAdapter {
  private readonly client: CloudRunIntelligenceClient;
  constructor(...args: ConstructorParameters<typeof CloudRunIntelligenceClient>) {
    this.client = new CloudRunIntelligenceClient(...args);
  }

  async capability(signal?: AbortSignal) {
    return modelCapability(await this.client.exchange('/ml/capabilities', 4000, undefined, signal), 'tutor');
  }

  async explain(input: TutorInput, adapterVersion: string, signal?: AbortSignal) {
    const request = tutorInput(input);
    const reply = await this.client.exchange('/ml/tutor', 25000, { key: request.requestId, body: request }, signal);
    return tutorResult(reply, request, adapterVersion);
  }
}
