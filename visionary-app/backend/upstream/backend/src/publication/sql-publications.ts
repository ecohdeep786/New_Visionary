import type { Prisma } from '@prisma/client';
import { PublicationError } from './publication-errors';
import type { OperationKey, PublicationStore, PublicationWrite } from './publication-store';
import type { PublicationEvent, PublicationRecord } from './publication-types';

type Tx = Prisma.TransactionClient;
type Stored = { record: PublicationRecord };
type Head = { revision: bigint; publication_id: string | null; owner_uid: string; workspace_id: string | null };
function conflict(): never { throw new PublicationError('CONCURRENT_REVISION_CONFLICT', 'Read the current edition before retrying.'); }

export class SqlPublicationReader {
  constructor(protected readonly tx: Tx) {}
  async getPublication(id: string) {
    const [row] = await this.tx.$queryRaw<Stored[]>`SELECT record FROM library_publications WHERE id=${id}`;
    return row?.record ?? null;
  }
  async getHead(id: string) {
    const [row] = await this.tx.$queryRaw<Head[]>`SELECT revision,publication_id FROM library_publication_heads WHERE node_key=${id}`;
    return { revision: Number(row?.revision ?? 0), publicationId: row?.publication_id ?? null };
  }
}

export class SqlPublications extends SqlPublicationReader implements PublicationStore {
  async replay(key: OperationKey) {
    const [row] = await this.tx.$queryRaw<{payload_digest: string; response: PublicationRecord}[]>`
      SELECT payload_digest,response FROM library_publication_commands WHERE actor_uid=${key.actorUid} AND command_id=${key.commandId}`;
    if (!row) return null;
    if (row.payload_digest !== key.digest) conflict();
    return row.response;
  }

  async commit({key, next, expectedRevision, event, head}: PublicationWrite) {
    const replay = await this.replay(key);
    if (replay) return replay;
    await this.tx.$executeRaw`INSERT INTO library_publication_heads(node_key,owner_uid,workspace_id,revision)
      VALUES (${next.nodeKey},${next.ownerUid},${next.workspaceId},0) ON CONFLICT(node_key) DO NOTHING`;
    const [current] = await this.tx.$queryRaw<Head[]>`SELECT owner_uid,workspace_id,revision,publication_id
      FROM library_publication_heads WHERE node_key=${next.nodeKey} FOR UPDATE`;
    if (!current) conflict();
    if (current.owner_uid !== next.ownerUid || current.workspace_id !== next.workspaceId) {
      throw new PublicationError('AUTHORITY_DENIED', 'The node belongs to another publisher or workspace.');
    }
    const generation = Number(current.revision);
    const old = await this.getPublication(next.publicationId);
    if ((old?.revision ?? null) !== expectedRevision || next.revision !== (expectedRevision ?? -1) + 1) conflict();
    if (head && head.expectedRevision !== generation) conflict();
    if (head?.action === 'withdraw' && current.publication_id !== next.publicationId) conflict();
    if (head?.action === 'replace') {
      if (next.pointer?.revision !== generation + 1) conflict();
      if (current.publication_id && current.publication_id !== next.publicationId) {
        const previous = await this.getPublication(current.publication_id);
        if (!previous || previous.state !== 'released' || previous.nodeKey !== next.nodeKey || previous.pointer?.revision !== generation) conflict();
        await this.update({ ...previous, state: 'withdrawn', pointer: null, review: null,
          revision: previous.revision + 1, updatedAt: event.at }, previous.revision);
        await this.appendEvent(previous.publicationId, { ...event, type: 'superseded', detail: next.publicationId });
      }
    }
    if (old) await this.update(next, old.revision);
    else {
      const created = await this.tx.$executeRaw`INSERT INTO library_publications(id,record)
        VALUES (${next.publicationId},${JSON.stringify(next)}::jsonb) ON CONFLICT DO NOTHING`;
      if (!created) throw new PublicationError('DUPLICATE_PUBLICATION','An active edition already exists.');
    }
    if (head) await this.tx.$executeRaw`UPDATE library_publication_heads SET revision=${generation + 1},
      publication_id=${head.action === 'replace' ? next.publicationId : null} WHERE node_key=${next.nodeKey}`;
    await this.appendEvent(next.publicationId, event);
    const inserted = await this.tx.$executeRaw`INSERT INTO library_publication_commands(actor_uid,command_id,payload_digest,publication_id,response)
      VALUES (${key.actorUid},${key.commandId},${key.digest},${next.publicationId},${JSON.stringify(next)}::jsonb)
      ON CONFLICT(actor_uid,command_id) DO NOTHING`;
    if (!inserted) conflict();
    return next;
  }

  private async update(next: PublicationRecord, revision: number) {
    const changed = await this.tx.$executeRaw`UPDATE library_publications SET record=${JSON.stringify(next)}::jsonb
      WHERE id=${next.publicationId} AND (record->>'revision')::bigint=${revision}`;
    if (changed !== 1) conflict();
  }
  private async appendEvent(id: string, event: Omit<PublicationEvent,'seq'>) {
    await this.tx.$executeRaw`INSERT INTO library_publication_events(publication_id,event) VALUES (${id},${JSON.stringify(event)}::jsonb)`;
  }
  async listEvents(id: string, cursor = 0, limit = 50) {
    const size = Number.isSafeInteger(limit) ? Math.min(250,Math.max(1,limit)) : 50;
    const after = Number.isSafeInteger(cursor) ? Math.max(0,cursor) : 0;
    const rows = await this.tx.$queryRaw<{seq:bigint; event:Omit<PublicationEvent,'seq'>}[]>`
      SELECT seq,event FROM library_publication_events WHERE publication_id=${id} AND seq>${after} ORDER BY seq LIMIT ${size + 1}`;
    const events = rows.slice(0,size).map(r => ({ ...r.event, seq: Number(r.seq) }));
    return { events, nextCursor: rows.length > size ? events[events.length-1].seq : null };
  }
}
