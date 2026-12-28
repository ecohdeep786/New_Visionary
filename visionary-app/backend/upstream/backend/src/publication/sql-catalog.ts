import type { Prisma } from '@prisma/client';
import type { CatalogPatch, CatalogStore, CatalogWriteResult } from '../content/content-store';
import { applyCatalogPatch, retainsOriginal } from '../content/content-store';
import type { ContentKind, ContentNode } from '../content/content-types';

type Stored = { record: ContentNode };

export class SqlCatalog implements CatalogStore {
  constructor(private readonly tx: Prisma.TransactionClient) {}

  async byPublicId(id: string) {
    const [row] = await this.tx.$queryRaw<Stored[]>`SELECT record FROM library_content_nodes WHERE id=${id}`;
    return row?.record ?? null;
  }
  async byKind(kind: ContentKind) {
    const rows = await this.tx.$queryRaw<Stored[]>`SELECT record FROM library_content_nodes WHERE record->>'kind'=${kind} ORDER BY id`;
    return rows.map(row => row.record);
  }
  async byParent(id: string) {
    const rows = await this.tx.$queryRaw<Stored[]>`SELECT record FROM library_content_nodes WHERE record->>'parentId'=${id} ORDER BY id`;
    return rows.map(row => row.record);
  }

  async insertIfAbsent(node: ContentNode) {
    const scope = await this.tx.$queryRaw<Stored[]>`SELECT record FROM library_content_nodes
      WHERE record->>'kind'=${node.kind} AND record->>'parentId' IS NOT DISTINCT FROM ${node.parentId}::text
        AND normalize(record#>>'{source,provider}', NFC)=${node.source.provider.normalize('NFC')}
        AND normalize(record#>>'{source,edition}', NFC)=${node.source.edition.normalize('NFC')}
        AND (NULLIF(record->>'sourceNodeId','') IS NULL OR normalize(record->>'sourceNodeId', NFC)=${node.sourceNodeId})`;
    const mapped = scope.filter(row => row.record.sourceNodeId?.normalize('NFC') === node.sourceNodeId);
    if (mapped.length || scope.length) return { created: false, durable: mapped.length === 1 ? mapped[0].record : null };
    const inserted = await this.tx.$executeRaw`INSERT INTO library_content_nodes(id,record)
      VALUES (${node.publicId},${JSON.stringify(node)}::jsonb) ON CONFLICT(id) DO NOTHING`;
    return { created: inserted === 1, durable: inserted ? node : await this.byPublicId(node.publicId) };
  }

  async byPublishedRevision(id: string, revision: number) {
    const [row] = await this.tx.$queryRaw<Stored[]>`SELECT CASE WHEN coalesce((n.record->>'revision')::int,0)=${revision}
      THEN CASE WHEN n.record#>>'{source,approval}'='released' THEN n.record END ELSE archived.record END AS record
      FROM library_content_nodes n LEFT JOIN library_catalog_releases archived ON archived.content_id=n.id AND archived.revision=${revision}
      WHERE n.id=${id} AND n.record->>'publication'='published' AND n.record#>>'{rights,visibility}'='public'`;
    return row?.record ?? null;
  }
  async stillPublished(nodes: readonly ContentNode[]) {
    for (const n of nodes) if (!await this.byPublishedRevision(n.publicId, n.revision ?? 0)) return false;
    return true;
  }
  async stillCurrent(nodes: readonly ContentNode[]) {
    for (const node of nodes) {
      const current = await this.byPublicId(node.publicId);
      if (!current || (current.revision ?? 0) !== (node.revision ?? 0)) return false;
    }
    return true;
  }

  async updateIfCurrent(previous: ContentNode, patch: CatalogPatch): Promise<CatalogWriteResult> {
    const id = previous.publicId;
    const [row] = await this.tx.$queryRaw<Stored[]>`SELECT record FROM library_content_nodes WHERE id=${id} FOR UPDATE`;
    if (!row) return { ok: false, reason: 'not_found' };
    const old = row.record;
    if (old.rights.ownerUid !== previous.rights.ownerUid) return { ok: false, reason: 'unauthorized' };
    if ((old.revision ?? 0) !== (previous.revision ?? 0)) return { ok: false, reason: 'revision_conflict' };
    const next = applyCatalogPatch(old, patch);
    if (next.rights.visibility !== 'public' || next.publication === 'withdrawn' || next.rights.license !== old.rights.license) {
      await this.tx.$executeRaw`DELETE FROM library_catalog_releases WHERE content_id=${id}`;
    } else {
      const retained = await this.tx.$queryRaw<Stored[]>`SELECT record FROM library_catalog_releases
        WHERE content_id=${id} AND record#>>'{source,version}'=${next.source.version}`;
      for (const {record} of retained) {
        if (!retainsOriginal(record,next)) await this.tx.$executeRaw`DELETE FROM library_catalog_releases
          WHERE content_id=${id} AND revision=${record.revision ?? 0}`;
      }
      if (next.source.version !== old.source.version && old.publication === 'published' && old.rights.visibility === 'public' && old.source.approval === 'released') {
        await this.tx.$executeRaw`INSERT INTO library_catalog_releases(content_id,revision,record)
          VALUES (${id},${old.revision ?? 0},${JSON.stringify(old)}::jsonb)`;
      }
    }
    await this.tx.$executeRaw`UPDATE library_content_nodes SET record=${JSON.stringify(next)}::jsonb WHERE id=${id}`;
    return { ok: true, node: next };
  }
}
