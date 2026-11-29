import type { Prisma, PrismaClient } from '@prisma/client';
import { CatalogService } from '../content/catalog.service';
import type { CatalogPatch, CatalogStore, CatalogWriteResult } from '../content/content-store';
import type { ContentKind, ContentNode } from '../content/content-types';
import { PublicationService } from '../publication/publication.service';
import { PublicationError } from '../publication/publication-errors';
import type { PublicationStore } from '../publication/publication-store';
import type { PublicationEvent, PublicationRecord } from '../publication/publication-types';

type Tx = Prisma.TransactionClient;
type Stored<T> = { record: T };

// The publisher owns a separate SQL identity. No publisher object is
// constructed by the HTTP module. Keep the entire upstream command, including
// its read/transition and audit append, in the caller's serializable transaction.
class SqlCatalog implements CatalogStore {
  constructor(private readonly tx: Tx) {}
  private async records(where: string, value: string) {
    const rows = await this.tx.$queryRawUnsafe<Stored<ContentNode>[]>('SELECT record FROM library_content_nodes WHERE '+where+' ORDER BY id', value);
    return rows.map(row => row.record);
  }
  async byPublicId(id: string) { return (await this.records('id=$1', id))[0] ?? null; }
  byKind(kind: ContentKind) { return this.records("record->>'kind'=$1", kind); }
  byParent(id: string) { return this.records("record->>'parentId'=$1", id); }
  async insert(node: ContentNode) {
    await this.tx.$executeRawUnsafe('INSERT INTO library_content_nodes(id,record) VALUES ($1,$2::jsonb)', node.publicId, JSON.stringify(node));
  }
  async insertIfAbsent(node: ContentNode) {
    const count = await this.tx.$executeRawUnsafe('INSERT INTO library_content_nodes(id,record) VALUES ($1,$2::jsonb) ON CONFLICT (id) DO NOTHING', node.publicId, JSON.stringify(node));
    const durable = await this.byPublicId(node.publicId);
    if (!durable) throw new Error('Retry the concurrent catalog command.');
    return { created: count === 1, durable };
  }
  async update(id: string, owner: string, patch: CatalogPatch): Promise<CatalogWriteResult> {
    const current = await this.byPublicId(id);
    if (!current) return { ok: false, reason: 'not_found' };
    if (current.rights.ownerUid !== owner) return { ok: false, reason: 'unauthorized' };
    const node = { ...current, ...patch, publicId: id, name: current.name, kind: current.kind, parentId: current.parentId,
      rights: { ...current.rights, ...patch.rights, ownerUid: owner },
      source: { ...current.source, ...patch.source, provider: current.source.provider, edition: current.source.edition } };
    await this.tx.$executeRawUnsafe('UPDATE library_content_nodes SET record=$2::jsonb WHERE id=$1', id, JSON.stringify(node));
    return { ok: true, node };
  }
}

class SqlPublication implements PublicationStore {
  constructor(private readonly tx: Tx) {}
  async createPublication(record: PublicationRecord) {
    const changed = await this.tx.$executeRawUnsafe('INSERT INTO library_publications(id,record) VALUES ($1,$2::jsonb) ON CONFLICT DO NOTHING', record.publicationId, JSON.stringify(record));
    if (!changed) throw new PublicationError('DUPLICATE_PUBLICATION','This source version already has an active publication.');
  }
  private async one(where: string, ...values: string[]) {
    const rows = await this.tx.$queryRawUnsafe<Stored<PublicationRecord>[]>('SELECT record FROM library_publications WHERE '+where+' LIMIT 1', ...values);
    return rows[0]?.record ?? null;
  }
  getPublication(id: string) { return this.one('id=$1', id); }
  getPublicationByNode(id: string, version: string) {
    return this.one("record->>'nodeKey'=$1 AND record#>>'{source,version}'=$2 ORDER BY (record->>'state'='withdrawn'),record->>'createdAt' DESC,id", id, version);
  }
  getPointer(id: string) { return this.one("record->>'nodeKey'=$1 AND record->>'state'='released'", id); }
  async swapPointer(id: string, expected: number, swap: (record: PublicationRecord) => PublicationRecord) {
    const record = await this.getPublication(id);
    if (!record) throw new PublicationError('PUBLICATION_NOT_FOUND',id);
    if (record.revision !== expected) throw new PublicationError('CONCURRENT_REVISION_CONFLICT','Read the current publication before retrying.');
    const next = swap(record);
    const updated = await this.tx.$executeRawUnsafe('UPDATE library_publications SET record=$2::jsonb WHERE id=$1 AND record=$3::jsonb', id, JSON.stringify(next), JSON.stringify(record));
    if (!updated) throw new PublicationError('CONCURRENT_REVISION_CONFLICT','The publication changed.');
    return next;
  }
  async appendEvent(id: string, event: Omit<PublicationEvent,'seq'>) {
    const [row] = await this.tx.$queryRawUnsafe<{ seq: bigint }[]>('INSERT INTO library_publication_events(publication_id,event) VALUES ($1,$2::jsonb) RETURNING seq', id, JSON.stringify(event));
    return { ...event, seq: Number(row.seq) };
  }
  async listEvents(id: string, cursor = 0, limit = 50) {
    const size = Math.min(100, Math.max(1, limit));
    const rows = await this.tx.$queryRawUnsafe<{seq: bigint; event: Omit<PublicationEvent,'seq'>}[]>('SELECT seq,event FROM library_publication_events WHERE publication_id=$1 AND seq>$2 ORDER BY seq LIMIT $3', id, cursor, size+1);
    const events = rows.slice(0,size).map(row => ({ ...row.event, seq: Number(row.seq) }));
    return { events, nextCursor: rows.length > size ? events[events.length-1].seq : null };
  }
}

export function withLibraryPublisher<T>(db: PrismaClient, command: (catalog: CatalogService, publications: PublicationService, tx: Tx) => Promise<T>) {
  return db.$transaction(tx => command(new CatalogService(new SqlCatalog(tx)), new PublicationService(new SqlPublication(tx)), tx),
    { isolationLevel: 'Serializable', maxWait: 3000, timeout: 10000 });
}
