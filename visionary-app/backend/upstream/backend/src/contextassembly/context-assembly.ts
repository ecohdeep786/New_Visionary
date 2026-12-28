// AI-15 (KAN-149) — AIRA P0–P3 context assembly with evidence-backed memory
// observations.
//
// Core responsibilities (server-owned; grounding never bargained away):
//   1. setConstitution (P0): the server constitution is immutable — the first
//      version sets it; a conflicting overwrite of an EXISTING version refuses
//      (`constitution_conflict`); a new version may supersede it. Every
//      assembly stamps the version it ran under.
//   2. assemble (P1–P3): permitted snapshot facts, bounded current-session
//      history (older turns dropped and COUNTED honestly), and authorized
//      retrieval sources — all behind the scoped conversation boundary
//      (owner-checked; wrong owner denied).
//   3. Grounding rule: when a token/latency budget would drop REQUIRED
//      grounding evidence, the assembly ABSTAINS (`groundingStatus:
//      'abstained'`, reason `budget_would_drop_grounding`) — it never ships an
//      ungrounded context. Abstention, not silent truncation.
//   4. Insufficient evidence: fewer observations are returned — the assembler
//      never invents one.
//   5. Provenance/correction/disable: every observation carries provenance;
//      disabled memories are excluded; corrected memories supersede the
//      original (the correction wins, the original is marked superseded);
//      onboarding facts are labeled.
//   6. NO automatic training: the assembly result is read-only context — this
//      service exposes no path that writes learner content into a training set.
import type {
  AssemblyError as AssemblyErrorType,
  AssemblyOwner,
  ContextAssembly,
  ConstitutionPolicy,
  MemoryObservation,
} from './context-assembly-types';
import { AssemblyError } from './context-assembly-types';
import type { ContextAssemblyStore } from './context-assembly-lookups';

export class AiraContextAssembler {
  constructor(
    private readonly store: ContextAssemblyStore,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** P0: set the constitution. Same version must match content; new version supersedes. */
  async setConstitution(policy: ConstitutionPolicy): Promise<void> {
    const current = await this.store.currentConstitution();
    if (current && current.version === policy.version) {
      // Immutability: re-setting an EXISTING version with different rules refuses.
      if (JSON.stringify(current.rules) !== JSON.stringify(policy.rules)) {
        throw new AssemblyError('constitution_conflict');
      }
      return; // idempotent re-set of identical content
    }
    await this.store.saveConstitution(policy);
  }

  /** Correct a memory: the correction supersedes the original observation. */
  async correctMemory(owner: AssemblyOwner, observationId: string, correctedContent: string): Promise<MemoryObservation> {
    return this.store.editMemories(owner, memories => {
      const original = memories.find(m => m.observationId === observationId);
      if (!original || original.disabled || original.supersededBy !== null) throw new AssemblyError('unknown_memory');
      const ids = new Set(memories.map(m => m.observationId));
      const base = `${observationId}_corr`;
      let next = base;
      for (let n = 2; ids.has(next); n++) next = `${base}_${n}`;
      const correction = {
        ...original, observationId: next, content: correctedContent, provenance: { ...original.provenance },
      };
      original.supersededBy = next;
      memories.push(correction);
      return correction;
    });
  }

  /** Disable a memory: excluded from all future assemblies. */
  async disableMemory(owner: AssemblyOwner, observationId: string): Promise<void> {
    return this.store.editMemories(owner, memories => {
      const byId = new Map(memories.map(m => [m.observationId, m]));
      let memory = byId.get(observationId);
      if (!memory) throw new AssemblyError('unknown_memory');
      // A saved reference may predate one or more corrections.
      while (memory) {
        memory.disabled = true;
        byId.delete(memory.observationId);
        memory = memory.supersededBy === null ? undefined : byId.get(memory.supersededBy);
      }
    });
  }

  /**
   * Assemble the AIRA context (P0–P3) behind the scoped conversation boundary.
   * Grounding is never dropped for budget — the assembly abstains instead.
   */
  async assemble(request: {
    owner: AssemblyOwner;
    conversationId: string;
    /** Token budget for the non-grounding (discretionary) portions. */
    budgetTokens: number;
    /** The observation ids carrying REQUIRED factual grounding. */
    requiredGroundingIds: readonly string[];
    /** Approved authored material allowed as grounding fallback. */
    approvedAuthoredFallback: readonly string[];
    maxHistoryTurns: number;
  }): Promise<ContextAssembly> {
    const input = {
      ...request,
      owner: { ...request.owner },
      requiredGroundingIds: [...request.requiredGroundingIds],
      approvedAuthoredFallback: [...request.approvedAuthoredFallback],
    };
    // Scoped conversation boundary: owner-checked (KAN-86 semantics).
    const conversation = await this.store.conversation(input.conversationId);
    if (!conversation) throw new AssemblyError('unknown_conversation');
    const saved = conversation.owner;
    if (saved.uid !== input.owner.uid || saved.workspaceId !== input.owner.workspaceId ||
        saved.role !== input.owner.role || saved.purpose !== input.owner.purpose ||
        saved.language !== input.owner.language) {
      throw new AssemblyError('not_owner');
    }

    const constitution = await this.store.currentConstitution();
    const constitutionVersion = constitution?.version ?? 0;

    // P1: permitted snapshot facts for this exact context separation.
    const snapshot = await this.store.permittedFacts({
      role: input.owner.role,
      workspaceId: input.owner.workspaceId,
      purpose: input.owner.purpose,
      language: input.owner.language,
    });

    // P2: bounded current-session history — older turns dropped and counted.
    const turns = conversation.turns;
    const limit = input.maxHistoryTurns;
    const includedTurns = Number.isSafeInteger(limit) && limit > 0 ? turns.slice(-limit) : [];
    const historyBound = { included: includedTurns.length, dropped: turns.length - includedTurns.length };

    // P3: authorized retrieval sources only.
    const retrievalSources = await this.store.authorizedRetrievalSources({
      role: input.owner.role,
      workspaceId: input.owner.workspaceId,
      purpose: input.owner.purpose,
      language: input.owner.language,
    });

    // Memory observations: disabled excluded, superseded excluded, provenance kept.
    const allMemories = await this.store.memories(input.owner);
    const liveMemories = allMemories.filter((m) => !m.disabled && m.supersededBy === null);

    const abstainReason = input.approvedAuthoredFallback.length > 0 ? null
      : groundingFailure(allMemories, input.requiredGroundingIds, input.budgetTokens, liveMemories.length);

    return {
      conversationId: input.conversationId,
      constitutionVersion,
      snapshot,
      history: includedTurns,
      historyBound,
      retrievalSources,
      observations: abstainReason ? [] : liveMemories,
      groundingStatus: abstainReason ? 'abstained' : 'grounded',
      abstainReason,
      assembledAt: this.now().toISOString(),
    };
  }

}

/** Follow saved IDs to current evidence and count shared replacements once. */
function groundingFailure(
  rows: MemoryObservation[], required: string[], budget: number, liveCount: number,
): ContextAssembly['abstainReason'] {
  if (!liveCount) return 'insufficient_evidence';
  const byId = new Map(rows.map(row => [row.observationId, row]));
  const evidence = new Set<MemoryObservation>();
  for (const id of required) {
    let row = byId.get(id);
    const seen = new Set<string>();
    while (row && !row.disabled && row.supersededBy !== null) {
      if (seen.has(row.observationId)) return 'insufficient_evidence';
      seen.add(row.observationId);
      row = byId.get(row.supersededBy);
    }
    if (!row || row.disabled) return 'insufficient_evidence';
    evidence.add(row);
  }
  const size = [...evidence].reduce((total, row) => total + row.content.length, 0);
  return size > budget ? 'budget_would_drop_grounding' : null;
}

export type { AssemblyErrorType };
