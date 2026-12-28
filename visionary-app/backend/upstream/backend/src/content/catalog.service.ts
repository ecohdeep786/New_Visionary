// Publisher commands and retrieval prerequisites for the curriculum catalog.
import { createHash } from 'node:crypto';
import type { CatalogExpectation, CatalogLineage, ContentNode, ContentKind, RegisterNodeInput, RetrievalSource, SourceApproval, SourceProvenance, SourceVersion, Visibility } from './content-types';
import { catalogExpectation, CONTENT_KINDS, PARENT_OF } from './content-types';
import type { CatalogPatch, CatalogStore, CatalogWriteResult } from './content-store';

export class CatalogError extends Error {
  constructor(
    public readonly code:
      | 'invalid_parent'
      | 'missing_parent'
      | 'already_registered'
      | 'id_claimed'
      | 'legacy_mapping_required'
      | 'source_identity_required'
      | 'invalid_provenance'
      | 'revision_conflict'
      | 'unknown_node'
      | 'unauthorized'
      | 'not_approved'
      | 'source_rejected'
      | 'invalid_approval_transition'
      | 'invalid_metadata_patch'
      | 'identity_immutable',
  ) {
    super(code);
  }
}

/** Approval order enforced (strictly forward-only). */
const APPROVAL_RANK: Record<SourceApproval, number> = {
  pending: 0,
  approved: 1,
  released: 2,
  rejected: 3,
};

function nonempty(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function optionalText(value: unknown): boolean {
  return value == null || nonempty(value);
}

function identityPart(value: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new CatalogError('source_identity_required');
  return value.normalize('NFC');
}

function sameProvenance(a?: SourceProvenance, b?: SourceProvenance): boolean {
  return a?.sourceId === b?.sourceId && a?.sha256 === b?.sha256 && a?.sourceUrl === b?.sourceUrl
    && a?.lastVerifiedOn === b?.lastVerifiedOn;
}

function checkedProvenance(value: SourceProvenance | undefined): SourceProvenance | undefined {
  if (value === undefined) return undefined;
  if (!value || typeof value.sourceUrl !== 'string' || typeof value.sourceId !== 'string' || !value.sourceId.trim() || typeof value.sha256 !== 'string'
    || !/^[a-f0-9]{64}$/.test(value.sha256) || typeof value.lastVerifiedOn !== 'string'
    || !/^\d{4}-\d\d-\d\d$/.test(value.lastVerifiedOn)) throw new CatalogError('invalid_provenance');
  const date = new Date(value.lastVerifiedOn + 'T00:00:00Z');
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value.lastVerifiedOn
    || date.getTime() > Date.now()) throw new CatalogError('invalid_provenance');
  let url: URL;
  try { url = new URL(value.sourceUrl); } catch { throw new CatalogError('invalid_provenance'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new CatalogError('invalid_provenance');
  return { sourceId: value.sourceId, sha256: value.sha256, sourceUrl: value.sourceUrl, lastVerifiedOn: value.lastVerifiedOn };
}

export class CatalogService {
  constructor(private readonly store: CatalogStore,
    private readonly permitsRetrieval?: (sources: readonly RetrievalSource[]) => Promise<boolean>) {}

  /** Publisher keys are case-sensitive and scoped to the edition and parent. */
  static derivePublicId(
    kind: ContentKind,
    parentId: string | null,
    name: string,
    source: Pick<SourceVersion, 'provider' | 'edition'>,
    sourceNodeId?: string,
  ): string {
    // The old encoding is used only to find IDs already issued to unkeyed records.
    const input = sourceNodeId === undefined ? `${kind}|${parentId ?? ''}|${name}|${source.provider}|${source.edition}`
      : JSON.stringify(['publisher-node.v1', kind, parentId, identityPart(source.provider), identityPart(source.edition), identityPart(sourceNodeId)]);
    return `content:${createHash('sha256').update(input, 'utf8').digest('hex')}`;
  }

  /**
   * Register a node — idempotent by stable public ID. Validates the parent
   * (exists, right kind, SAME OWNER), derives the ID, then COMPARE-AND-SETs the
   * row so concurrent duplicates converge to one durable row and a racing
   * different owner is refused instead of overwriting the first registration.
   */
  async register(input: RegisterNodeInput): Promise<ContentNode> {
    if (!CONTENT_KINDS.includes(input.kind)) throw new CatalogError('invalid_parent');
    if (!input.source || ![input.ownerUid, input.name, input.source.version].every(nonempty)) {
      throw new CatalogError('source_identity_required');
    }
    if (input.sourceNodeId !== undefined && !nonempty(input.authoredLanguage)) throw new CatalogError('invalid_metadata_patch');
    if (![input.grade, input.category, input.license].every(optionalText)) throw new CatalogError('invalid_metadata_patch');
    const expectedParentKind = PARENT_OF[input.kind];
    if (input.kind === 'curriculum' && input.parentId !== null) throw new CatalogError('invalid_parent');
    if (input.kind !== 'curriculum') {
      if (!input.parentId) throw new CatalogError('missing_parent');
      const parent = await this.store.byPublicId(input.parentId);
      if (!parent) throw new CatalogError('missing_parent');
      if (parent.kind !== expectedParentKind) throw new CatalogError('invalid_parent');
      // The child inherits the parent's owner: the structural lineage belongs to
      // one owner, so a foreign uid cannot attach content beneath a parent it
      // does not own (private or otherwise).
      if (parent.rights.ownerUid !== input.ownerUid) throw new CatalogError('unauthorized');
    }

    const publicId = CatalogService.derivePublicId(input.kind, input.parentId, input.name, input.source, input.sourceNodeId);
    const keyed = input.sourceNodeId !== undefined;
    const sourceNodeId = input.sourceNodeId === undefined ? undefined : identityPart(input.sourceNodeId);
    const provider = keyed ? identityPart(input.source.provider) : input.source.provider;
    const edition = keyed ? identityPart(input.source.edition) : input.source.edition;
    const provenance = checkedProvenance(input.source.provenance);
    const now = new Date().toISOString();
    const registration = {
      name: input.name,
      ...(provenance && { provenance }),
      version: input.source.version,
      grade: input.grade ?? null,
      category: input.category ?? null,
      authoredLanguage: input.authoredLanguage ?? 'en',
      license: input.license ?? null,
    };
    const node: ContentNode = {
      publicId,
      revision: 1,
      ...(sourceNodeId && { sourceNodeId }),
      registration,
      kind: input.kind,
      name: input.name,
      parentId: input.parentId,
      rights: { ownerUid: input.ownerUid, visibility: 'private', license: input.license ?? null },
      source: { provider, edition, version: input.source.version, ...(provenance && { provenance }), approval: 'pending', approvedAt: null, releasedAt: null },
      publication: 'draft',
      grade: registration.grade,
      category: registration.category,
      authoredLanguage: registration.authoredLanguage,
      createdAt: now,
      updatedAt: now,
      publishedAt: null,
      withdrawnAt: null,
    };
    const result = keyed ? await this.store.insertIfAbsent(node) : { created: false, durable: await this.store.byPublicId(publicId) };
    const durable = result.durable;
    if (!durable) throw new CatalogError(keyed ? 'legacy_mapping_required' : 'source_identity_required');
    if (!result.created) {
      // The durable row already exists for this identity. Fence against it:
      // identical retry → same node; a different owner claiming the same public
      // ID is refused; a same-owner re-registration with a different version is
      // a distinct release attempt and is refused (use updateSourceVersion).
      if (durable.rights.ownerUid !== input.ownerUid) throw new CatalogError('id_claimed');
      if (durable.kind !== input.kind || durable.parentId !== input.parentId || (keyed && durable.sourceNodeId?.normalize('NFC') !== sourceNodeId)
        || (keyed ? durable.source.provider.normalize('NFC') : durable.source.provider) !== provider
        || (keyed ? durable.source.edition.normalize('NFC') : durable.source.edition) !== edition || (!keyed && (durable.registration?.name ?? durable.name) !== input.name)) {
        throw new CatalogError('id_claimed');
      }
      // Legacy records remain readable by ID. Only the owning publisher's
      // creation evidence can establish their original request.
      const original = durable.registration;
      if (!original || (original.name ?? durable.name).normalize('NFC') !== input.name.normalize('NFC')
        || !sameProvenance(original.provenance, provenance) || original.version !== registration.version || original.grade !== registration.grade
        || original.category !== registration.category || original.authoredLanguage !== registration.authoredLanguage
        || original.license !== registration.license) {
        throw new CatalogError('already_registered');
      }
      return durable;
    }
    return durable;
  }

  /** A change to reviewed metadata, including a keyed title, requires a fresh review. */
  async updateMetadata(publicId: string, ownerUid: string, patch: CatalogPatch, expected: CatalogExpectation): Promise<ContentNode> {
    const cur = await this.reviewedRecord(publicId, ownerUid, expected);

    if (!patch || typeof patch !== 'object' || ![patch.grade, patch.category].every(optionalText)
      || (patch.authoredLanguage !== undefined && !nonempty(patch.authoredLanguage))) throw new CatalogError('invalid_metadata_patch');
    for (const k of Object.keys(patch)) {
      if (k !== 'grade' && k !== 'category' && k !== 'authoredLanguage' && k !== 'rights' && !(k === 'name' && cur.sourceNodeId)) {
        throw new CatalogError('invalid_metadata_patch');
      }
    }
    if (patch.rights !== undefined) {
      const r = patch.rights;
      if (!r || typeof r !== 'object' || !optionalText(r.license)) throw new CatalogError('invalid_metadata_patch');
      if ('ownerUid' in r && r.ownerUid !== cur.rights.ownerUid) throw new CatalogError('invalid_metadata_patch');
      if ('visibility' in r && r.visibility !== cur.rights.visibility) throw new CatalogError('invalid_metadata_patch');
    }

    const now = new Date().toISOString();
    const storePatch: CatalogPatch = { updatedAt: now };
    let changesContent = false;
    if (patch.name !== undefined) {
      if (typeof patch.name !== 'string' || !patch.name.trim()) throw new CatalogError('invalid_metadata_patch');
      storePatch.name = patch.name;
      changesContent = patch.name !== cur.name;
    }
    if (patch.grade !== undefined) { storePatch.grade = patch.grade; changesContent = changesContent || patch.grade !== cur.grade; }
    if (patch.category !== undefined) { storePatch.category = patch.category; changesContent = changesContent || patch.category !== cur.category; }
    if (patch.authoredLanguage !== undefined) { storePatch.authoredLanguage = patch.authoredLanguage; changesContent = changesContent || patch.authoredLanguage !== cur.authoredLanguage; }
    if (patch.rights !== undefined && patch.rights.license !== undefined) {
      storePatch.rights = { ...cur.rights, license: patch.rights.license };
      changesContent = changesContent || patch.rights.license !== cur.rights.license;
    }

    // A content-affecting edit on an already approved/released pointer forces
    // re-review: nothing changes on a released record without a fresh approval.
    if (!changesContent) return cur;
    if (cur.source.approval === 'approved' || cur.source.approval === 'released') {
      storePatch.source = { ...cur.source, approval: 'pending', approvedAt: null, releasedAt: null };
    }
    const res = await this.store.updateIfCurrent(cur, storePatch);
    if (!res.ok) throw this.fromWriteResult(res);
    return res.node;
  }

  /** Owner-only visibility scoping (e.g. the `school` bucket). Serving is still gated by eligibility. */
  async setVisibility(publicId: string, ownerUid: string, visibility: Visibility, expected: CatalogExpectation): Promise<ContentNode> {
    const cur = await this.reviewedRecord(publicId, ownerUid, expected);
    if (!['private', 'school', 'public'].includes(visibility)) throw new CatalogError('invalid_metadata_patch');
    if (visibility === cur.rights.visibility) return cur;
    const res = await this.store.updateIfCurrent(cur, {
      rights: { ...cur.rights, visibility },
      updatedAt: new Date().toISOString(),
    });
    if (!res.ok) throw this.fromWriteResult(res);
    return res.node;
  }

  /**
   * Advance the source VERSION of a node while keeping the stable public ID.
   * provider/edition are part of the immutable identity — changing them would
   * require a different node (refused). A new version is a fresh release
   * candidate: approval resets to pending so nothing is re-released without a
   * re-review. Re-setting the current version is an idempotent no-op.
   */
  async updateSourceVersion(publicId: string, ownerUid: string, source: RegisterNodeInput['source'], expected: CatalogExpectation): Promise<ContentNode> {
    const cur = await this.reviewedRecord(publicId, ownerUid, expected);
    if (!source || !nonempty(source.version)) throw new CatalogError('source_identity_required');
    const provider = cur.sourceNodeId ? identityPart(source.provider) : source.provider;
    const edition = cur.sourceNodeId ? identityPart(source.edition) : source.edition;
    const storedProvider = cur.sourceNodeId ? cur.source.provider.normalize('NFC') : cur.source.provider;
    const storedEdition = cur.sourceNodeId ? cur.source.edition.normalize('NFC') : cur.source.edition;
    if (provider !== storedProvider || edition !== storedEdition) {
      throw new CatalogError('identity_immutable');
    }
    const provenance = checkedProvenance(source.provenance);
    if (source.version === cur.source.version) {
      if (!provenance || sameProvenance(provenance, cur.source.provenance)) return cur;
      if (cur.source.approval === 'rejected') throw new CatalogError('source_rejected');
      if (cur.source.provenance && (provenance.sourceId !== cur.source.provenance.sourceId || provenance.sha256 !== cur.source.provenance.sha256)) {
        throw new CatalogError('invalid_provenance');
      }
    }
    const res = await this.store.updateIfCurrent(cur, {
      source: { provider, edition, version: source.version, provenance, approval: 'pending', approvedAt: null, releasedAt: null },
      updatedAt: new Date().toISOString(),
    });
    if (!res.ok) throw this.fromWriteResult(res);
    return res.node;
  }

  /** Forward-only, strictly step-wise source approval: pending → approved → released. */
  async approveSource(publicId: string, ownerUid: string, next: 'approved' | 'released', expected: CatalogExpectation): Promise<ContentNode> {
    const cur = await this.reviewedRecord(publicId, ownerUid, expected);
    if (next !== 'approved' && next !== 'released') throw new CatalogError('invalid_approval_transition');
    const from = cur.source.approval;
    if (from === 'rejected') throw new CatalogError('source_rejected');
    // Strictly step-wise: you cannot jump pending → released or downgrade.
    if (next === cur.source.approval || APPROVAL_RANK[next] !== APPROVAL_RANK[from] + 1) throw new CatalogError('invalid_approval_transition');
    const now = new Date().toISOString();
    const source: SourceVersion = {
      ...cur.source,
      approval: next,
      approvedAt: next === 'approved' ? now : cur.source.approvedAt ?? now,
      releasedAt: next === 'released' ? now : cur.source.releasedAt,
    };
    const res = await this.store.updateIfCurrent(cur, { source, updatedAt: now });
    if (!res.ok) throw this.fromWriteResult(res);
    return res.node;
  }

  /** Owner-only resolve/reject of a source version (terminal unless a new version replaces it). */
  async rejectSource(publicId: string, ownerUid: string, expected: CatalogExpectation): Promise<ContentNode> {
    const cur = await this.reviewedRecord(publicId, ownerUid, expected);
    if (cur.source.approval === 'rejected') throw new CatalogError('invalid_approval_transition');
    const res = await this.store.updateIfCurrent(cur, {
      source: { ...cur.source, approval: 'rejected' },
      updatedAt: new Date().toISOString(),
    });
    if (!res.ok) throw this.fromWriteResult(res);
    return res.node;
  }

  /** Owner-only publish — requires a released source; records publishedAt (first publish preserved). */
  async publish(publicId: string, ownerUid: string, expected: CatalogExpectation): Promise<ContentNode> {
    const cur = await this.reviewedRecord(publicId, ownerUid, expected);
    if (cur.source.approval !== 'released') {
      throw new CatalogError(cur.source.approval === 'rejected' ? 'source_rejected' : 'not_approved');
    }
    if (cur.publication === 'published' && cur.rights.visibility === 'public' && !cur.withdrawnAt) return cur;
    const now = new Date().toISOString();
    const res = await this.store.updateIfCurrent(cur, {
      rights: { ...cur.rights, visibility: 'public' },
      publication: 'published',
      publishedAt: cur.publishedAt ?? now,
      withdrawnAt: null,
      updatedAt: now,
    });
    if (!res.ok) throw this.fromWriteResult(res);
    return res.node;
  }

  /** Owner-only withdraw: node becomes private and ineligible immediately. */
  async withdraw(publicId: string, ownerUid: string, expected: CatalogExpectation): Promise<ContentNode> {
    const cur = await this.reviewedRecord(publicId, ownerUid, expected);
    const res = await this.store.updateIfCurrent(cur, {
      rights: { ...cur.rights, visibility: 'private' },
      publication: 'withdrawn',
      withdrawnAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    if (!res.ok) throw this.fromWriteResult(res);
    return res.node;
  }

  /** Lineage chain from a node up to its curriculum. */
  async lineage(publicId: string, released?: CatalogLineage): Promise<ContentNode[]> {
    const chain: ContentNode[] = [];
    let index = (released?.length ?? 0) - 1;
    const read = (id: string) => {
      if (!released) return this.store.byPublicId(id);
      const ref = released[index--];
      if (!ref || ref.publicId !== id) throw new CatalogError('revision_conflict');
      return this.store.byPublishedRevision(id, ref.revision);
    };
    let cursor = await read(publicId);
    if (!cursor) throw new CatalogError('unknown_node');
    if (cursor.publicId !== publicId) throw new CatalogError('invalid_parent');
    for (;;) {
      chain.unshift(cursor);
      if (cursor.kind === 'curriculum' && cursor.parentId === null) {
        if (released && index !== -1) throw new CatalogError('invalid_parent');
        return chain;
      }
      const expectedKind = PARENT_OF[cursor.kind];
      if (!expectedKind || !cursor.parentId) throw new CatalogError('invalid_parent');
      const parent: ContentNode | null = await read(cursor.parentId);
      if (!parent || parent.publicId !== cursor.parentId || parent.kind !== expectedKind || parent.rights.ownerUid !== cursor.rights.ownerUid) {
        throw new CatalogError('invalid_parent');
      }
      cursor = parent;
    }
  }

  /** Check current release and retrieval rights for the complete lineage before serving. */
  async eligibleForRetrieval(publicId: string, released?: CatalogLineage): Promise<{ ok: boolean; reason: string }> {
    let chain: ContentNode[];
    try {
      chain = await this.lineage(publicId, released);
    } catch (error) {
      return { ok: false, reason: error instanceof CatalogError ? error.code : 'catalog_unavailable' };
    }
    for (const node of chain) {
      if (node.publication !== 'published') return { ok: false, reason: `not_published:${node.kind}` };
      if (node.rights.visibility !== 'public') return { ok: false, reason: `not_public:${node.kind}` };
      if (node.source.approval !== 'released') {
        return { ok: false, reason: node.source.approval === 'rejected' ? `source_rejected:${node.kind}` : `source_not_approved:${node.kind}` };
      }
    }
    if (!this.permitsRetrieval) return { ok: false, reason: 'rights_unavailable' };
    const sources: RetrievalSource[] = [];
    const today = new Date();
    const cutoff = new Date(Date.UTC(today.getUTCFullYear() - 1, today.getUTCMonth(), 1));
    const lastDay = new Date(Date.UTC(cutoff.getUTCFullYear(), cutoff.getUTCMonth() + 1, 0)).getUTCDate();
    cutoff.setUTCDate(Math.min(today.getUTCDate(), lastDay));
    for (const node of chain) {
      const { provider, edition, version, provenance } = node.source;
      const { license } = node.rights;
      if (!node.sourceNodeId || !provenance || !nonempty(license) || !nonempty(node.authoredLanguage) || ![provider, edition, version].every(nonempty)) {
        return { ok: false, reason: 'source_evidence_missing' };
      }
      try { checkedProvenance(provenance); } catch { return { ok: false, reason: 'invalid_provenance' }; }
      if (provenance.lastVerifiedOn < cutoff.toISOString().slice(0, 10)) return { ok: false, reason: 'source_review_expired' };
      sources.push({ ...provenance, provider, edition, version, language: node.authoredLanguage, license });
    }
    try {
      if (await this.permitsRetrieval(sources) !== true) return { ok: false, reason: 'retrieval_unapproved' };
      const available = released ? await this.store.stillPublished(chain) : await this.store.stillCurrent(chain);
      if (!available) return { ok: false, reason: 'revision_conflict' };
      return { ok: true, reason: 'ok' };
    } catch {
      return { ok: false, reason: 'authority_unavailable' };
    }
  }

  /** Durable inventory per kind (e.g. catalog refetch). */
  async byKind(kind: ContentKind): Promise<ContentNode[]> {
    return this.store.byKind(kind);
  }

  /** Children of a node (stable tree traversal by public IDs). */
  async children(parentId: string): Promise<ContentNode[]> {
    return this.store.byParent(parentId);
  }

  private async reviewedRecord(publicId: string, ownerUid: string, expected: CatalogExpectation): Promise<ContentNode> {
    const node = await this.store.byPublicId(publicId);
    if (!node) throw new CatalogError('unknown_node');
    if (node.rights.ownerUid !== ownerUid) throw new CatalogError('unauthorized');
    const current = catalogExpectation(node);
    if (!expected || current.publicId !== expected.publicId || current.revision !== expected.revision
      || current.version !== expected.version || current.sha256 !== expected.sha256) throw new CatalogError('revision_conflict');
    return node;
  }

  private fromWriteResult(r: CatalogWriteResult): CatalogError {
    if ('reason' in r && r.reason === 'unauthorized') return new CatalogError('unauthorized');
    if ('reason' in r && r.reason === 'not_found') return new CatalogError('unknown_node');
    if ('reason' in r && r.reason === 'revision_conflict') return new CatalogError('revision_conflict');
    return new CatalogError('invalid_parent');
  }
}
