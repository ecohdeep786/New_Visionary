// AI-02 (KAN-84) — the provider-request scope gate.
//
// Core responsibilities (server-owned; minimized; fail closed):
//   1. authorize: run a request only against the ACTIVE reviewed contract for
//      the provider+purpose; revoked/expired/unknown contracts refuse.
//   2. minimize: only contract-permitted fields are forwarded — a request that
//      needs a non-permitted field is refused, never silently widened, and the
//      minimized output carries the contract version + region + retention.
//   3. tools: only contract-permitted tools are allowed.
//   4. fallback: switching provider/region requires an EXPLICIT pre-approved
//      fallback entry in the contract; unapproved fallbacks refuse.
import type {
  MinimizedRequest,
  ProviderContract,
  ProviderRequest,
  ProviderScopeError as ProviderScopeErrorType,
} from './provider-scope-types';
import { ProviderScopeError } from './provider-scope-types';
import type { ProviderContractStore } from './provider-scope-lookups';

const identifier = (value: unknown) => typeof value === 'string' && value.trim().length > 0;
const identifiers = (values: unknown) => Array.isArray(values) && values.every(identifier);

export class ProviderScopeGate {
  constructor(private readonly store: ProviderContractStore) {}

  /** Authorize + minimize one provider request (primary provider). */
  async authorize(provider: string, request: ProviderRequest): Promise<MinimizedRequest> {
    const input = this.snapshot(request);
    const [contract] = await this.store.decisions(input.caller, input.purpose, [provider]);
    return this.bind(provider, contract, input);
  }

  /** Fall back to another provider/region — ONLY if pre-approved. */
  async authorizeFallback(primary: string, fallbackProvider: string, request: ProviderRequest): Promise<MinimizedRequest> {
    const input = this.snapshot(request);
    const [contract, fallbackContract] = await this.store.decisions(input.caller, input.purpose, [primary, fallbackProvider]);
    this.bind(primary, contract, input);
    const result = this.bind(fallbackProvider, fallbackContract, input);
    const approved = contract.approvedFallbacks.some((f) => f.provider === fallbackContract.provider && f.region === fallbackContract.region);
    if (!approved) throw new ProviderScopeError('fallback_not_approved');
    return result;
  }

  private snapshot(request: ProviderRequest): ProviderRequest {
    if (!request.fields || typeof request.fields !== 'object' || Array.isArray(request.fields)) {
      throw new ProviderScopeError('field_not_permitted');
    }
    const fields = { ...request.fields };
    // This contract authorizes individual flat fields. Structured data needs an explicit schema.
    if (Object.values(fields).some(value => value !== null && typeof value !== 'string' &&
      typeof value !== 'boolean' && !Number.isFinite(value))) throw new ProviderScopeError('field_not_permitted');
    return { caller: { ...request.caller }, purpose: request.purpose, tool: request.tool, fields };
  }

  private bind(provider: string, contract: ProviderContract, request: ProviderRequest): MinimizedRequest {
    if (contract?.status !== 'active' || !identifier(provider) || contract.provider !== provider ||
      contract.purpose !== request.purpose || !['teaching', 'evaluation', 'transcription', 'summarization'].includes(contract.purpose) ||
      !identifier(contract.contractId) || !identifier(contract.region) || !Number.isSafeInteger(contract.version) || contract.version < 1 ||
      !identifiers(contract.permittedTools) || !identifiers(contract.permittedFields) ||
      !Array.isArray(contract.approvedFallbacks) || !contract.approvedFallbacks.every(entry =>
        identifier(entry?.provider) && identifier(entry?.region)) ||
      !['none', 'session', 'days30', 'contractual'].includes(contract.retention)) throw new ProviderScopeError('contract_not_active');
    if (!contract.permittedTools.includes(request.tool)) throw new ProviderScopeError('tool_not_permitted');

    // Fail closed: a request that NEEDS a non-permitted field is refused —
    // never silently widened, never silently dropped-and-sent-anyway.
    const requestedKeys = Object.keys(request.fields);
    const notPermitted = requestedKeys.filter((k) => !contract.permittedFields.includes(k));
    if (notPermitted.length > 0) throw new ProviderScopeError('field_not_permitted');

    return Object.freeze({
      provider: contract.provider,
      contractVersion: contract.version,
      region: contract.region,
      retention: contract.retention,
      tool: request.tool,
      fields: Object.freeze(Object.fromEntries(requestedKeys.map(key => [key, request.fields[key]]))),
    });
  }
}

export type { ProviderScopeErrorType };
