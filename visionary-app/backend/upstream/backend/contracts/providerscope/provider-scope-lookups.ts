// AI-02 (KAN-84) — the provider-scope gate's typed state seams. The owning
// store (reviewed provider contracts) implements this at integration; the
// in-memory implementation is contract-true and fails closed.
import type { ProviderCaller, ProviderContract, ProviderPurpose } from './provider-scope-types';
import { ProviderScopeError } from './provider-scope-types';

export interface ProviderContractStore {
  /** Resolve caller authority and both provider decisions from the same current snapshot. */
  decisions(caller: ProviderCaller, purpose: ProviderPurpose, providers: string[]): Promise<ProviderContract[]>;
}

/** Contract-true in-memory store; revoked/expired contracts prove nothing. */
export class InMemoryProviderContractStore implements ProviderContractStore {
  private contracts: ProviderContract[] = [];
  private callers = new Set<string>();

  allowCaller(caller: ProviderCaller, purpose: ProviderPurpose) {
    this.callers.add(JSON.stringify([caller.uid, caller.workspaceId, purpose]));
  }

  setContract(contract: ProviderContract): void {
    this.contracts = [...this.contracts.filter((c) => !(c.provider === contract.provider && c.purpose === contract.purpose && c.version === contract.version)), structuredClone(contract)];
  }

  async decisions(caller: ProviderCaller, purpose: ProviderPurpose, providers: string[]): Promise<ProviderContract[]> {
    if (!caller.uid?.trim() || !caller.workspaceId?.trim() ||
        !this.callers.has(JSON.stringify([caller.uid, caller.workspaceId, purpose]))) {
      throw new ProviderScopeError('not_owner');
    }
    return providers.map(provider => {
      const latest = this.contracts.filter(c => c.provider === provider && c.purpose === purpose)
        .sort((a, b) => b.version - a.version)[0];
      if (latest?.status !== 'active') throw new ProviderScopeError('contract_not_active');
      return structuredClone(latest);
    });
  }
}
