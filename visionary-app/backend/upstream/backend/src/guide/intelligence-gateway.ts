import { Injectable, Optional, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { WorkspaceRuntimeConnection } from '../overview/workspace-runtime-connection';
import { assertWorkspaceRuntimeIdentity } from '../workspaces/workspace-runtime-identity';
import { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import { tutorVersion } from '../learning/tutor.contract';
import { tutorWorkerHealthPath } from '../learning/tutor-state';
import { PracticeIntelligence } from '../learning/practice-guidance';
import { VoiceIntelligence } from '../voice/voice-intelligence';
import { ProductProjects } from '../projects/product-projects';
import { buildCopilotEnabled } from '../projects/build-copilot.contract';

export const intelligenceCapabilities = ['ask', 'tutor', 'voice', 'practice', 'build'] as const;
type Capability = typeof intelligenceCapabilities[number];
type CapabilityState = 'ready' | 'awaiting_model_runtime' | 'degraded';
type Status = { capability: Capability; state: CapabilityState; adapterVersion: string | null };

export function guideAskEnabled(config: ConfigService) {
  return config.get('DATA_GUIDE_ENABLED') === 'true' && config.get('DATA_GUIDE_RUNS_ENABLED') === 'true';
}

export function lessonTutorEnabled(config: ConfigService) {
  return config.get('DATA_PERSONAL_CURRICULUM_ENABLED') === 'true' && config.get('DATA_LESSON_TUTOR_ENABLED') === 'true';
}

// The product boundary is versioned independently of any future model.
// Model activation requires a worker and provider qualified for the capability.
@Injectable()
export class IntelligenceGateway {
  constructor(private readonly config: ConfigService, private readonly connection: WorkspaceRuntimeConnection,
    @Optional() private readonly accounts?: FirebaseProductService, @Optional() private readonly practice?: PracticeIntelligence,
    @Optional() private readonly voice?: VoiceIntelligence, @Optional() private readonly projects?: ProductProjects) {}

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
    const [ask, tutor, practice, voice, build] = await Promise.all([
      this.askStatus(), this.tutorStatus(), this.practice?.status(), this.voice?.status(), this.buildStatus(),
    ]);
    return { version: 1, capabilities: intelligenceCapabilities.map(capability => {
      if (capability === 'ask') return ask;
      if (capability === 'tutor') return tutor;
      if (capability === 'practice' && practice) return { capability, ...practice };
      if (capability === 'voice' && voice) return { capability, ...voice };
      if (capability === 'build') return build;
      return { capability, state: 'awaiting_model_runtime' as const, adapterVersion: null };
    }) };
  }

  private async buildStatus(): Promise<Status> {
    const capability = 'build';
    if (!buildCopilotEnabled(this.config) || !this.projects) return { capability, state: 'awaiting_model_runtime', adapterVersion: null };
    try {
      const version = await this.projects.copilotVersion();
      if (version) return { capability, state: 'ready', adapterVersion: version };
      return { capability, state: 'awaiting_model_runtime', adapterVersion: null };
    } catch { return { capability, state: 'degraded', adapterVersion: null }; }
  }

  async tutorStatus(): Promise<Status> {
    const capability = 'tutor';
    if (!lessonTutorEnabled(this.config)) return { capability, state: 'awaiting_model_runtime', adapterVersion: null };
    try {
      const saved = (await this.accounts?.getDatabase().doc(tutorWorkerHealthPath).get())?.data();
      const now = Date.now();
      if (typeof saved?.adapterVersion === 'string' && tutorVersion.test(saved.adapterVersion) &&
          Number.isSafeInteger(saved.checkedAt) && saved.checkedAt <= now + 5000 && saved.checkedAt > now - 90_000) {
        return { capability, state: 'ready', adapterVersion: saved.adapterVersion };
      }
    } catch {
      // Saved scenes stay available while the worker or its model is disconnected.
    }
    return { capability, state: 'degraded', adapterVersion: null };
  }

  unavailable(capability: 'ask' | 'voice' | 'tutor', state: Exclude<CapabilityState, 'ready'> = 'awaiting_model_runtime'): never {
    const messages = {
      ask: 'Guide replies are unavailable while the model runtime is disconnected. Your saved draft is still available.',
      voice: 'Live voice is unavailable while the voice runtime is disconnected.',
      tutor: 'Live teaching is unavailable while the tutor runtime is disconnected. Your saved lesson is still available.',
    };
    throw new ServiceUnavailableException({
      code: state,
      message: messages[capability],
    });
  }
}
