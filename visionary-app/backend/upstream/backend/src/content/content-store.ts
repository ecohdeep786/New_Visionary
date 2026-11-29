// Storage contract for publisher commands. The in-memory implementation is a test double.
import { isDeepStrictEqual } from 'node:util';
import type { ContentNode, ContentKind } from './content-types';

export type CatalogWriteResult =
  | { ok: true; node: ContentNode }
  | { ok: false; reason: 'not_found' | 'unauthorized' | 'revision_conflict' };

/** Changes supported by the service's metadata and lifecycle commands. */
export type CatalogPatch = Partial<
  Pick<
    ContentNode,
    | 'name'
    | 'grade'
    | 'category'
    | 'authoredLanguage'
    | 'rights'
    | 'source'
    | 'publication'
    | 'publishedAt'
    | 'withdrawnAt'
    | 'updatedAt'
  >
>;

export function applyCatalogPatch(cur: ContentNode, patch: CatalogPatch): ContentNode {
  // Preserve identity and the original creation receipt across all writes.
  const next = { ...cur, ...patch } as ContentNode;
  next.publicId = cur.publicId;
  next.kind = cur.kind;
  next.parentId = cur.parentId;
  next.name = cur.sourceNodeId ? patch.name ?? cur.name : cur.name;
  next.sourceNodeId = cur.sourceNodeId;
  next.revision = (cur.revision ?? 0) + 1;
  next.rights = { ...cur.rights, ...(patch.rights ?? {}), ownerUid: cur.rights.ownerUid };
  next.source = { ...cur.source, ...(patch.source ?? {}), provider: cur.source.provider, edition: cur.source.edition };
  next.registration = cur.registration;
  return next;
}

/** A restaged version may keep a learner's existing pin only for the same reviewed metadata and original. */
export function retainsOriginal(archived: ContentNode, staged: ContentNode): boolean {
  return staged.source.approval !== 'rejected' && archived.name === staged.name && archived.grade === staged.grade &&
    archived.category === staged.category && archived.authoredLanguage === staged.authoredLanguage &&
    archived.rights.license === staged.rights.license && !!archived.source.provenance &&
    isDeepStrictEqual(archived.source.provenance,staged.source.provenance);
}

export interface CatalogStore {
  /**
   * Resolve the edition-scoped publisher key to its issued ID, then create if absent,
   * in one atomic operation. Return a null durable row when legacy mappings are unresolved.
   */
  insertIfAbsent(node: ContentNode): Promise<{ created: boolean; durable: ContentNode | null }>;
  byPublicId(publicId: string): Promise<ContentNode | null>;
  /** Exact issued release, retained across version staging. Visibility restriction and withdrawal revoke retained releases. */
  byPublishedRevision(publicId: string, revision: number): Promise<ContentNode | null>;
  stillPublished(nodes: readonly ContentNode[]): Promise<boolean>;
  byKind(kind: ContentKind): Promise<ContentNode[]>;
  byParent(parentId: string): Promise<ContentNode[]>;
  /** Owner-scoped metadata/lifecycle update; identity fields stay immutable. */
  updateIfCurrent(previous: ContentNode, patch: CatalogPatch): Promise<CatalogWriteResult>;
  /** Read all revisions at one instant or in the caller's serializable transaction. */
  stillCurrent(nodes: readonly ContentNode[]): Promise<boolean>;
}

export class InMemoryCatalogStore implements CatalogStore {
  readonly nodes = new Map<string, ContentNode>();
  private readonly released = new Map<string, Map<number, ContentNode>>();

  async insert(node: ContentNode): Promise<void> { this.nodes.set(node.publicId, structuredClone(node)); }

  async insertIfAbsent(node: ContentNode): Promise<{ created: boolean; durable: ContentNode | null }> {
    // A reviewed legacy mapping may point to an ID originally issued from a title.
    // Resolve the key under the same atomic boundary as insertion.
    const scope = [...this.nodes.values()].filter(row => row.kind === node.kind && row.parentId === node.parentId
      && row.source.provider.normalize('NFC') === node.source.provider
      && row.source.edition.normalize('NFC') === node.source.edition);
    const mapped = scope.filter(row => row.sourceNodeId?.normalize('NFC') === node.sourceNodeId);
    if (mapped.length > 1) return { created: false, durable: null };
    if (mapped.length === 1) return { created: false, durable: structuredClone(mapped[0]) };
    if (scope.some(row => !row.sourceNodeId)) return { created: false, durable: null };
    const existing = this.nodes.get(node.publicId);
    if (existing) return { created: false, durable: structuredClone(existing) };
    this.nodes.set(node.publicId, structuredClone(node));
    return { created: true, durable: node };
  }

  async byPublicId(publicId: string): Promise<ContentNode | null> { return structuredClone(this.nodes.get(publicId) ?? null); }
  private publishedRevision(publicId: string, revision: number): ContentNode | null {
    const node = this.nodes.get(publicId);
    if (!node || node.publication !== 'published' || node.rights.visibility !== 'public') return null;
    if ((node.revision ?? 0) === revision) return node.source.approval === 'released' ? node : null;
    return this.released.get(publicId)?.get(revision) ?? null;
  }
  async byPublishedRevision(publicId: string, revision: number): Promise<ContentNode | null> {
    return structuredClone(this.publishedRevision(publicId, revision));
  }
  async stillPublished(nodes: readonly ContentNode[]): Promise<boolean> {
    return nodes.every(node => this.publishedRevision(node.publicId, node.revision ?? 0) !== null);
  }
  async byKind(kind: ContentKind): Promise<ContentNode[]> {
    return structuredClone([...this.nodes.values()].filter((n) => n.kind === kind));
  }
  async byParent(parentId: string): Promise<ContentNode[]> {
    return structuredClone([...this.nodes.values()].filter((n) => n.parentId === parentId));
  }
  async stillCurrent(nodes: readonly ContentNode[]): Promise<boolean> {
    return nodes.every(node => {
      const current = this.nodes.get(node.publicId);
      return current !== undefined && (current.revision ?? 0) === (node.revision ?? 0);
    });
  }

  async updateIfCurrent(previous: ContentNode, patch: CatalogPatch): Promise<CatalogWriteResult> {
    const { publicId } = previous;
    const cur = this.nodes.get(publicId);
    if (!cur) return { ok: false, reason: 'not_found' };
    if (cur.rights.ownerUid !== previous.rights.ownerUid) return { ok: false, reason: 'unauthorized' };
    if ((cur.revision ?? 0) !== (previous.revision ?? 0)) return { ok: false, reason: 'revision_conflict' };
    const next = applyCatalogPatch(cur, patch);
    if (next.rights.visibility !== 'public' || next.publication === 'withdrawn' || next.rights.license !== cur.rights.license) {
      this.released.delete(publicId);
    } else {
      const archive = this.released.get(publicId) ?? new Map<number, ContentNode>();
      for (const [revision, row] of archive) if (row.source.version === next.source.version && !retainsOriginal(row,next)) archive.delete(revision);
      if (cur.source.version !== next.source.version && cur.publication === 'published' && cur.rights.visibility === 'public' && cur.source.approval === 'released') {
        archive.set(cur.revision ?? 0, structuredClone(cur));
      }
      this.released.set(publicId, archive);
    }
    this.nodes.set(publicId, structuredClone(next));
    return { ok: true, node: next };
  }
}
