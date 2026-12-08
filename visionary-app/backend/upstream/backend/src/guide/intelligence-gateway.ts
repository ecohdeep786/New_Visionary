import { Injectable, ServiceUnavailableException } from '@nestjs/common';

export const intelligenceCapabilities = ['ask', 'tutor', 'voice', 'practice', 'build'] as const;
type Capability = typeof intelligenceCapabilities[number];

// The product boundary is versioned independently of any future model.
// Model activation requires a worker and provider qualified for the capability.
@Injectable()
export class IntelligenceGateway {
  statusFor(capability: Capability) {
    return { capability, state: 'awaiting_model_runtime' as const, adapterVersion: null };
  }

  status() { return { version: 1, capabilities: intelligenceCapabilities.map(capability => this.statusFor(capability)) }; }

  unavailable(capability: 'ask' | 'voice'): never {
    throw new ServiceUnavailableException({
      code: this.statusFor(capability).state,
      message: capability === 'ask'
        ? 'Guide replies are unavailable while the model runtime is disconnected. Your saved draft is still available.'
        : 'Live voice is unavailable while the voice runtime is disconnected.',
    });
  }
}
