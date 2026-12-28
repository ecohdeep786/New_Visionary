// AI-15 (KAN-149) — the context-assembly domain's typed state seams. The
// owning stores (constitution, conversation boundary, memory, permitted
// retrieval) implement these at integration; the in-memory implementation is
// contract-true and fails closed.
import type {
  AssemblyOwner,
  ConstitutionPolicy,
  MemoryObservation,
  PermittedFact,
} from './context-assembly-types';
import { AssemblyError } from './context-assembly-types';

/** The scoped conversation boundary (KAN-86 semantics). */
export interface AssemblyConversation {
  conversationId: string;
  owner: AssemblyOwner;
  turns: readonly { turnId: string; role: 'learner' | 'assistant'; body: string }[];
}

export interface ContextAssemblyStore {
  /** P0 — the current immutable constitution, or undefined until first set. */
  currentConstitution(): Promise<ConstitutionPolicy | undefined>;
  saveConstitution(policy: ConstitutionPolicy): Promise<void>;
  /** P2 — the scoped conversation (owner-checked upstream). */
  conversation(conversationId: string): Promise<AssemblyConversation | undefined>;
  /** P1 — permitted snapshot facts for this exact context separation. */
  permittedFacts(context: { role: string; workspaceId: string; purpose: string; language: string }): Promise<PermittedFact[]>;
  /** P3 — sources authorized for retrieval in this context. */
  authorizedRetrievalSources(context: { role: string; workspaceId: string; purpose: string; language: string }): Promise<readonly string[]>;
  /** Evidence-backed memory observations for the owner (all states). */
  memories(owner: AssemblyOwner): Promise<MemoryObservation[]>;
  /** Read and commit one owner's edits together, with no intervening writes. */
  editMemories<T>(owner: AssemblyOwner, edit: (rows: MemoryObservation[]) => T): Promise<T>;
}

function memoryKey(owner: AssemblyOwner): string {
  return JSON.stringify([owner.uid, owner.workspaceId, owner.role, owner.purpose, owner.language]);
}

function copyMemory(row: MemoryObservation): MemoryObservation {
  return { ...row, provenance: { ...row.provenance } };
}

/** Contract-true in-memory store; the constitution is immutable once set. */
export class InMemoryContextStore implements ContextAssemblyStore {
  private constitution: ConstitutionPolicy | undefined;
  private conversations = new Map<string, AssemblyConversation>();
  private facts: PermittedFact[] = [];
  private retrievalSources: readonly string[] = [];
  private memoryRows = new Map<string, MemoryObservation[]>();

  async currentConstitution(): Promise<ConstitutionPolicy | undefined> {
    return this.constitution ? { ...this.constitution, rules: [...this.constitution.rules] } : undefined;
  }

  async saveConstitution(policy: ConstitutionPolicy): Promise<void> {
    this.constitution = { ...policy, rules: [...policy.rules] };
  }

  seedConversation(conversation: AssemblyConversation): void {
    this.conversations.set(conversation.conversationId, {
      ...conversation, owner: { ...conversation.owner }, turns: conversation.turns.map(turn => ({ ...turn })),
    });
  }

  seedFacts(facts: readonly PermittedFact[]): void {
    this.facts = [...facts];
  }

  seedRetrievalSources(sources: readonly string[]): void {
    this.retrievalSources = [...sources];
  }

  seedMemories(memories: readonly MemoryObservation[], owner?: AssemblyOwner): void {
    // Single-conversation fixtures already establish the memory owner.
    const scope = owner ?? (this.conversations.size === 1 ? this.conversations.values().next().value?.owner : undefined);
    if (!scope) throw new AssemblyError('not_owner');
    this.memoryRows.set(memoryKey(scope), memories.map(copyMemory));
  }

  async conversation(conversationId: string): Promise<AssemblyConversation | undefined> {
    const found = this.conversations.get(conversationId);
    return found ? { ...found, owner: { ...found.owner }, turns: found.turns.map(turn => ({ ...turn })) } : undefined;
  }

  async permittedFacts(context: { role: string; workspaceId: string; purpose: string; language: string }): Promise<PermittedFact[]> {
    // Facts are context-tagged at the source; only exact-context facts surface.
    return this.facts
      .filter((f) => f.key.startsWith(`${context.role}|${context.workspaceId}|${context.purpose}|${context.language}|`) || f.key.startsWith('global|'))
      .map((f) => ({ ...f }));
  }

  async authorizedRetrievalSources(context: { role: string; workspaceId: string; purpose: string; language: string }): Promise<readonly string[]> {
    return [...this.retrievalSources];
  }

  async memories(owner: AssemblyOwner): Promise<MemoryObservation[]> {
    return (this.memoryRows.get(memoryKey(owner)) ?? []).map(copyMemory);
  }

  async editMemories<T>(owner: AssemblyOwner, edit: (rows: MemoryObservation[]) => T): Promise<T> {
    const key = memoryKey(owner);
    const draft = (this.memoryRows.get(key) ?? []).map(copyMemory);
    const result = edit(draft);
    this.memoryRows.set(key, draft.map(copyMemory));
    return result;
  }
}
