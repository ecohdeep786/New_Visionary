// PRIV-06 (KAN-115) — the negative-authorization gate's typed state seams.
// The owning stores (links, search index, telemetry, procedures) implement
// these at integration; the in-memory implementation is contract-true.
import type { PrivacyActor, SignedLink } from './negative-auth-types';

/** A search result the caller may or may not see. */
export interface SearchHit {
  resultId: string;
  ownerUid: string;
  workspaceId?: string;
  recipientUid?: string;
  visibility: 'private' | 'shared_with_caller' | 'public';
  snippet: string;
}

export interface NegativeAuthStore {
  signedLink(token: string): Promise<SignedLink | undefined>;
  searchHits(): Promise<SearchHit[]>;
  /** Re-read candidates under the current grants in one scoped lookup before returning snippets. */
  visibleHits(actor: PrivacyActor, candidateIds: readonly string[]): Promise<SearchHit[]>;
  procedures(): Promise<{ procedureId: string; kind: string; cadenceDays: number; steps: readonly string[] }[]>;
}

/** Contract-true in-memory store; links, hits and procedures are seeded. */
export class InMemoryNegativeAuthStore implements NegativeAuthStore {
  private links = new Map<string, SignedLink>();
  private hits: SearchHit[] = [];
  private procs: { procedureId: string; kind: string; cadenceDays: number; steps: readonly string[] }[] = [];

  seedLink(link: SignedLink): void {
    this.links.set(link.token, { ...link });
  }

  seedSearchHits(hits: readonly SearchHit[]): void {
    this.hits = hits.map((h) => ({ ...h }));
  }

  seedProcedures(procs: readonly { procedureId: string; kind: string; cadenceDays: number; steps: readonly string[] }[]): void {
    this.procs = procs.map((p) => ({ ...p, steps: [...p.steps] }));
  }

  async signedLink(token: string): Promise<SignedLink | undefined> {
    const found = this.links.get(token);
    return found ? { ...found } : undefined;
  }

  async searchHits(): Promise<SearchHit[]> {
    return this.hits.map((h) => ({ ...h }));
  }

  async visibleHits(actor: PrivacyActor, candidateIds: readonly string[]): Promise<SearchHit[]> {
    const ids = new Set(candidateIds);
    return this.hits.filter(hit => {
      if (!ids.has(hit.resultId)) return false;
      if (hit.visibility === 'public') return true;
      if (!actor.uid?.trim() || !actor.workspaceId?.trim() || hit.workspaceId !== actor.workspaceId) return false;
      if (hit.visibility === 'shared_with_caller') return hit.recipientUid === actor.uid;
      return hit.visibility === 'private' && hit.ownerUid === actor.uid;
    }).map(hit => ({ ...hit }));
  }

  async procedures() {
    return this.procs.map((p) => ({ ...p, steps: [...p.steps] }));
  }
}
