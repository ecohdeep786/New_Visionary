// Storage contract for publisher commands. The in-memory implementation is a test double.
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

export interface CatalogStore {
  /** Blind insert (bounded test seeding); registration uses `insertIfAbsent`. */
  insert(node: ContentNode): Promise<void>;
  /**
   * Atomic compare-and-set by public ID: inserts the node and reports whether
   * it created the row, returning the single durable node for that ID either
   * way. A subsequent registration then fences owner/version against THAT row,
   * so a racing different owner can never overwrite the first registration.
   */
  insertIfAbsent(node: ContentNode): Promise<{ created: boolean; durable: ContentNode }>;
  byPublicId(publicId: string): Promise<ContentNode | null>;
  byKind(kind: ContentKind): Promise<ContentNode[]>;
  byParent(parentId: string): Promise<ContentNode[]>;
  /** Owner-scoped metadata/lifecycle update; identity fields stay immutable. */
  updateIfCurrent(previous: ContentNode, patch: CatalogPatch): Promise<CatalogWriteResult>;
  /** Read all revisions at one instant or in the caller's serializable transaction. */
  stillCurrent(nodes: readonly ContentNode[]): Promise<boolean>;
}

export class InMemoryCatalogStore implements CatalogStore {
  readonly nodes = new Map<string, ContentNode>();

  async insert(node: ContentNode): Promise<void> { this.nodes.set(node.publicId, structuredClone(node)); }

  async insertIfAbsent(node: ContentNode): Promise<{ created: boolean; durable: ContentNode }> {
    // No await between the check and the set: the decision is atomic within this
    // synchronous block, so two concurrent registrations of one identity cannot
    // both "succeed" and silently overwrite each other.
    const existing = this.nodes.get(node.publicId);
    if (existing) return { created: false, durable: structuredClone(existing) };
    this.nodes.set(node.publicId, structuredClone(node));
    return { created: true, durable: node };
  }

  async byPublicId(publicId: string): Promise<ContentNode | null> { return structuredClone(this.nodes.get(publicId) ?? null); }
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
    this.nodes.set(publicId, structuredClone(next));
    return { ok: true, node: next };
  }
}
