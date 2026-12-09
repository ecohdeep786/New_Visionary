import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { WorkspaceRuntimeConnection } from '../overview/workspace-runtime-connection';
import { assertWorkspaceRuntimeIdentity } from '../workspaces/workspace-runtime-identity';

export const intelligenceCapabilities = ['ask', 'tutor', 'voice', 'practice', 'build'] as const;
type Capability = typeof intelligenceCapabilities[number];
type CapabilityState = 'ready' | 'awaiting_model_runtime' | 'degraded';
type Status = { capability: Capability; state: CapabilityState; adapterVersion: string | null };

export function guideAskEnabled(config: ConfigService) {
  return config.get('DATA_GUIDE_ENABLED') === 'true' && config.get('DATA_GUIDE_RUNS_ENABLED') === 'true';
}

// The product boundary is versioned independently of any future model.
// Model activation requires a worker and provider qualified for the capability.
@Injectable()
export class IntelligenceGateway {
  constructor(private readonly config: ConfigService, private readonly connection: WorkspaceRuntimeConnection) {}

  async askStatus(): Promise<Status> {
    const capability = 'ask';
    if (!guideAskEnabled(this.config)) return { capability, state: 'awaiting_model_runtime', adapterVersion: null };
    try {
      const { client, identity } = this.connection.connect();
      const ready = await client.$transaction(async tx => {
        await assertWorkspaceRuntimeIdentity(tx, identity);
        const [worker] = await tx.$queryRaw<{ version: string }[]>`SELECT adapter_version AS version
          FROM guide_ask_worker_health WHERE id AND checked_at > clock_timestamp() - interval '90 seconds'`;
        return worker?.version;
      }, { maxWait: 1000, timeout: 2000 });
      if (ready && /^[a-zA-Z0-9._-]{1,100}$/.test(ready)) return { capability, state: 'ready', adapterVersion: ready };
    } catch {
      // Drafts remain available while the request worker or its database is unavailable.
    }
    return { capability, state: 'degraded', adapterVersion: null };
  }

  async status() {
    const ask = await this.askStatus();
    return { version: 1, capabilities: intelligenceCapabilities.map(capability => capability === 'ask' ? ask
      : { capability, state: 'awaiting_model_runtime' as const, adapterVersion: null }) };
  }

  unavailable(capability: 'ask' | 'voice', state: Exclude<CapabilityState, 'ready'> = 'awaiting_model_runtime'): never {
    throw new ServiceUnavailableException({
      code: state,
      message: capability === 'ask'
        ? 'Guide replies are unavailable while the model runtime is disconnected. Your saved draft is still available.'
        : 'Live voice is unavailable while the voice runtime is disconnected.',
    });
  }
}
