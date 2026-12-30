// AI-06 (KAN-88) — permission-filtered retrieval + pinned versions + output
// validation.
//
// Core responsibilities (server-owned; fail closed):
//   1. filterRetrieval: only ELIGIBLE sources the caller MAY retrieve enter the
//      model context — filtered server-side, before any model call; the
//      filtered-out set is recorded for the audit trail.
//   2. validateOutput: a model output is accepted ONLY when it was generated
//      against the SAME pinned context/prompt/tool versions, its schema is
//      valid (all required fields present), every citation resolves to the
//      permitted (filtered) source set, the locale matches the request, and
//      every action is on the allowed-action list. Any violation refuses.
//   3. The accepted output carries the pinned versions and citations — the
//      audit trail of exactly what was permitted and used.
import type {
  FilteredRetrieval,
  MlCaller,
  MlGateError as MlGateErrorType,
  MlSourceFact,
  ModelOutput,
  PinnedVersions,
  ValidatedOutput,
} from './ml-gate-types';
import { MlGateError } from './ml-gate-types';
import type { MlSourceLookup } from './ml-gate-lookups';

const nonempty = (value: unknown) => typeof value === 'string' && value.trim().length > 0;
const validPins = (pins: PinnedVersions) =>
  nonempty(pins?.contextVersion) && nonempty(pins?.promptVersion) && nonempty(pins?.toolVersion);
const sameVersions = (a: PinnedVersions, b: PinnedVersions) => validPins(a) &&
  a.contextVersion === b?.contextVersion && a.promptVersion === b.promptVersion && a.toolVersion === b.toolVersion;

export class MlOutputGate {
  constructor(
    private readonly store: MlSourceLookup,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Permission-filter retrieval server-side; only permitted sources go out. */
  async filterRetrieval(caller: MlCaller, locale: string, pinned: PinnedVersions): Promise<FilteredRetrieval> {
    if (!nonempty(caller?.uid) || !nonempty(caller?.workspaceId)) throw new MlGateError('citation_not_permitted');
    if (!nonempty(locale)) throw new MlGateError('locale_mismatch');
    if (!validPins(pinned)) throw new MlGateError('version_mismatch');
    const scope = { uid: caller.uid, workspaceId: caller.workspaceId };
    const pins = { ...pinned };
    const candidates = await this.store.candidateSources(locale);
    const versions = new Map<string, string>();
    const seen = new Set<string>();
    const filteredOut: string[] = [];
    for (const source of candidates) {
      const { sourceId, sourceVersion } = source;
      if (!nonempty(sourceId) || seen.has(sourceId)) throw new MlGateError('citation_not_permitted');
      seen.add(sourceId);
      if (source.locale === locale && source.eligible === true && nonempty(sourceVersion) &&
          await this.store.mayRetrieve(scope, sourceId) === true) {
        versions.set(sourceId, sourceVersion);
      } else {
        filteredOut.push(sourceId);
      }
    }
    return { caller: scope, versions: Object.fromEntries(versions), sourceIds: [...versions.keys()].sort(),
      pinned: pins, locale, filteredOut: filteredOut.sort() };
  }

  /**
   * Validate a model output against the pinned request and permitted set.
   * Accepts or throws with the FIRST failing check (fail closed).
   */
  async validateOutput(input: {
    caller: MlCaller;
    request: { pinned: PinnedVersions; locale: string; retrieval: FilteredRetrieval;
      requiredFields: readonly string[]; allowedActions: readonly string[] };
    output: ModelOutput;
  }): Promise<ValidatedOutput> {
    // Capture all inputs before awaiting current publication and permission.
    const { caller, request, output } = structuredClone(input);
    const { retrieval, requiredFields } = request;
    if (!sameVersions(request.pinned, output.pinned) || !sameVersions(request.pinned, retrieval.pinned)) {
      throw new MlGateError('version_mismatch');
    }
    if (!caller || retrieval.caller?.uid !== caller.uid || retrieval.caller?.workspaceId !== caller.workspaceId ||
        !Array.isArray(retrieval.sourceIds) || !retrieval.versions ||
        Object.keys(retrieval.versions).length !== retrieval.sourceIds.length ||
        new Set(retrieval.sourceIds).size !== retrieval.sourceIds.length) {
      throw new MlGateError('citation_not_permitted');
    }
    // The model cannot weaken the request's schema by declaring fewer fields.
    const body = output.body as Record<string, unknown> | null;
    if (!body || typeof body !== 'object' || Array.isArray(body) || !Array.isArray(requiredFields) ||
        !requiredFields.length || requiredFields.some(f => !nonempty(f) || !Object.hasOwn(body, f) || body[f] == null) ||
        !Array.isArray(output.citations) || !Array.isArray(output.actions) || !Array.isArray(request.allowedActions)) {
      throw new MlGateError('schema_invalid');
    }
    if (new Set(output.citations).size !== output.citations.length ||
        (retrieval.sourceIds.length && !output.citations.length)) throw new MlGateError('citation_not_permitted');
    for (const citation of output.citations) {
      if (!request.retrieval.sourceIds.includes(citation)) throw new MlGateError('citation_not_permitted');
    }
    // 4. Locale must match the requested interface locale.
    if (output.locale !== request.locale || retrieval.locale !== request.locale) throw new MlGateError('locale_mismatch');
    // 5. Every action must be on the allowed-action list.
    for (const action of output.actions) {
      if (!nonempty(action) || !request.allowedActions.includes(action)) throw new MlGateError('action_not_allowed');
    }
    // Even an uncited source may have influenced the answer. Newly released
    // sources cannot retroactively authorize a citation in this response.
    const current = await this.filterRetrieval(caller, request.locale, request.pinned);
    for (const id of retrieval.sourceIds) {
      if (!Object.hasOwn(current.versions, id) || !Object.hasOwn(retrieval.versions, id)) throw new MlGateError('citation_not_permitted');
      if (current.versions[id] !== retrieval.versions[id]) throw new MlGateError('version_mismatch');
    }
    return {
      accepted: true,
      pinned: { ...output.pinned },
      citations: [...output.citations],
      actions: [...output.actions],
      validatedAt: this.now().toISOString(),
    };
  }
}

export type { MlGateErrorType };
export type { MlSourceFact };
