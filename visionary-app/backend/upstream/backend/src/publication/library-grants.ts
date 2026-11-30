import type { Prisma } from '@prisma/client';
import type { PublicationRecord } from './publication-types';
import type { ContentNode } from '../content/content-types';
import { sqlPublicationAuthority, type LibraryGrant, type LibrarySourceOwners } from './sql-publication-authority';
import { syncLibraryNavigation } from './library-navigation';
import { isDeepStrictEqual } from 'node:util';

type Tx = Prisma.TransactionClient;
type Kind = 'stage' | 'board' | 'grade' | 'source' | 'subject' | 'book' | 'chapter' | 'topic';
type Entry = { id: string; parentId: string | null; kind: Kind; title: string; contentId: string; contentRevision: number; position?: number };
const parents: Record<Kind, readonly Kind[]> = {
  stage: [], board: ['stage'], grade: ['board'], source: ['board','grade'], subject: ['source'],
  book: ['subject'], chapter: ['book'], topic: ['chapter'],
};

async function ownedPublication(tx: Tx, id: string, publisherUid: string) {
  const [row] = await tx.$queryRawUnsafe<{record: PublicationRecord}[]>('SELECT record FROM library_publications WHERE id=$1 FOR UPDATE',id);
  if (!publisherUid || !row || row.record.ownerUid !== publisherUid) throw Error('Publication owner required.');
  return row.record;
}

// Called by trusted publisher tooling in withLibraryPublisher's transaction.
// A licensed workspace can only receive the complete, immutable navigation
// supplied for this release. Repeating enrollment never restores a revoked grant.
export async function grantLibraryEdition(tx: Tx, publisherUid: string, owners: LibrarySourceOwners, grant: LibraryGrant, entries: readonly Entry[]) {
  const pub = await ownedPublication(tx, grant.publicationId, publisherUid);
  const [head] = await tx.$queryRaw<{publication_id:string; revision:bigint}[]>`SELECT publication_id,revision FROM library_publication_heads WHERE node_key=${pub.nodeKey}`;
  if (pub.state !== 'released' || !pub.pointer || !pub.evidence || head?.publication_id !== pub.publicationId ||
      Number(head.revision) !== pub.pointer.revision || pub.pointer.targetDigest !== grant.digest ||
      (pub.workspaceId !== null && pub.workspaceId !== grant.workspaceId)) throw Error('A current release for this workspace is required.');
  if (await owners.permitsWorkspaceGrant(publisherUid, grant) !== true) throw Error('Verified workspace distribution rights are required.');
  const {catalog: sourceCatalog, authority} = sqlPublicationAuthority(tx, owners);
  if (!isDeepStrictEqual(await authority.evidence(pub,true,pub.evidence.catalogLineage),pub.evidence) ||
      !(await sourceCatalog.eligibleForRetrieval(pub.nodeKey,pub.evidence.catalogLineage)).ok) throw Error('A verified release is required.');
  const nodes = new Map(entries.map(e => [e.id,e]));
  const book = nodes.get(pub.nodeKey);
  if (!book || book.kind !== 'book' || book.contentId !== book.id || entries.length !== nodes.size ||
      entries.filter(e => e.kind === 'stage').length !== 1 || entries.filter(e => e.kind === 'book').length !== 1) throw Error('Invalid edition navigation.');
  for (const entry of entries) {
    const parent = entry.parentId === null ? null : nodes.get(entry.parentId);
    if (entry.kind === 'stage' ? entry.parentId !== null : !parent || !parents[entry.kind]?.includes(parent.kind)) throw Error('Invalid edition parent.');
  }
  const prefixes = entries.filter(entry=>!['book','chapter','topic'].includes(entry.kind));
  const navigation = await syncLibraryNavigation(tx,owners,grant.workspaceId,prefixes.map(entry=>entry.id));
  for (const entry of prefixes) {
    const approved = navigation.get(entry.id);
    if (!approved?.available || approved.kind!==entry.kind || approved.parentId!==entry.parentId) throw Error('This curriculum path is unavailable.');
  }
  const nextPosition = new Map<string | null, number>();
  const manifest = entries.map(entry => {
    const position = entry.position ?? nextPosition.get(entry.parentId) ?? 0;
    if (!Number.isInteger(position) || position < 0 || position > 2147483647) throw Error('Invalid reading order.');
    nextPosition.set(entry.parentId, position + 1);
    if (!Number.isSafeInteger(entry.contentRevision) || entry.contentRevision < 0) throw Error('A reviewed content revision is required.');
    return { id:entry.id, parent_id:entry.parentId, kind:entry.kind, title:entry.title, content_id:entry.contentId, content_revision:entry.contentRevision, position };
  });
  const pinned = await tx.$queryRaw<{id:string;record:ContentNode|null}[]>`WITH pins AS
    (SELECT DISTINCT content_id,content_revision FROM jsonb_to_recordset(${JSON.stringify(manifest)}::jsonb) AS p(content_id text,content_revision int))
    SELECT n.id,CASE WHEN coalesce((n.record->>'revision')::int,0)=pins.content_revision THEN n.record ELSE a.record END AS record
    FROM pins JOIN library_content_nodes n ON n.id=pins.content_id LEFT JOIN library_catalog_releases a
      ON a.content_id=n.id AND a.revision=pins.content_revision
    WHERE n.record->>'publication'='published' AND n.record#>>'{rights,visibility}'='public'`;
  const catalog = new Map(pinned.map(row => [row.id,row.record]));
  const bookNode = catalog.get(book.id);
  const root = pub.evidence.catalogLineage[0];
  if (!bookNode || bookNode.revision !== pub.evidence.catalogRevision || bookNode.source.provenance?.sourceId !== pub.evidence.admission.binding.source.sourceId
    || bookNode.source.provenance?.sha256 !== pub.evidence.admission.binding.file.digest) throw Error('The reviewed book is unavailable.');
  for (const entry of entries) {
    const node = catalog.get(entry.contentId);
    if (!node || (node.revision ?? 0) !== entry.contentRevision || node.rights.ownerUid !== publisherUid ||
        node.source.approval !== 'released' || node.publication !== 'published' || node.rights.visibility !== 'public') throw Error('The reviewed node is unavailable.');
    if (entry.kind === 'book' || entry.kind === 'chapter' || entry.kind === 'topic') {
      if (entry.kind !== node.kind || entry.title !== node.name || node.parentId !== nodes.get(entry.parentId!)?.contentId ||
          node.source.provider !== pub.source.provider || node.source.edition !== pub.source.edition || node.source.version !== pub.source.version ||
          !isDeepStrictEqual(node.source.provenance,bookNode.source.provenance) || node.authoredLanguage !== bookNode.authoredLanguage ||
          node.rights.license !== bookNode.rights.license) throw Error('The navigation differs from its reviewed original.');
    } else if (!root || node.kind !== 'curriculum' || entry.contentId !== root.publicId || entry.contentRevision !== root.revision) {
      throw Error('The navigation must begin at the reviewed curriculum.');
    }
  }
  const [state] = await tx.$queryRawUnsafe<{ installed: boolean; matches: boolean }[]>(`
    WITH supplied AS (SELECT * FROM jsonb_to_recordset($3::jsonb) AS e(id text,parent_id text,kind text,title text,content_id text,content_revision int,position integer)),
    stored AS (SELECT id,parent_id,kind,title,content_id,content_revision,position FROM library_entries WHERE publication_id=$1 AND digest=$2)
    SELECT EXISTS(SELECT 1 FROM stored) AS installed,
      NOT EXISTS((SELECT * FROM supplied EXCEPT SELECT * FROM stored) UNION ALL (SELECT * FROM stored EXCEPT SELECT * FROM supplied)) AS matches`,
    pub.publicationId, grant.digest, JSON.stringify(manifest));
  if (state.installed && !state.matches) throw Error('Navigation changed. Review a new release.');
  if (!state.installed) await tx.$executeRawUnsafe(`INSERT INTO library_entries(publication_id,digest,id,parent_id,kind,title,content_id,content_revision,position)
    SELECT $1,$2,id,parent_id,kind,title,content_id,content_revision,position FROM jsonb_to_recordset($3::jsonb)
      AS e(id text,parent_id text,kind text,title text,content_id text,content_revision int,position integer)`, pub.publicationId, grant.digest, JSON.stringify(manifest));
  const args = [grant.workspaceId, pub.publicationId, grant.digest, grant.rightsRef, [...new Set(grant.roles)].sort(), grant.expiresAt] as const;
  const inserted = await tx.$executeRawUnsafe('INSERT INTO library_grants(workspace_id,publication_id,digest,rights_ref,roles,expires_at) VALUES ($1,$2,$3,$4,$5::text[],$6) ON CONFLICT DO NOTHING', ...args);
  if (!inserted) {
    const [existing] = await tx.$queryRawUnsafe<{ matches: boolean }[]>(`SELECT revoked_at IS NULL AND rights_ref=$4 AND roles=$5::text[]
      AND expires_at IS NOT DISTINCT FROM $6::timestamptz AS matches FROM library_grants WHERE workspace_id=$1 AND publication_id=$2 AND digest=$3`, ...args);
    if (!existing?.matches) throw Error('The existing rights grant has changed or was revoked.');
  }
}

export async function revokeLibraryGrant(tx: Tx, publisherUid: string, workspaceId: string, publicationId: string, digest: string) {
  await ownedPublication(tx,publicationId,publisherUid);
  await tx.$executeRawUnsafe(`UPDATE library_grants SET revoked_at=statement_timestamp()
    WHERE workspace_id=$1 AND publication_id=$2 AND digest=$3 AND revoked_at IS NULL`, workspaceId,publicationId,digest);
}

// Legacy releases have no verified publication head. Their owner can retire
// an exact revision before sending a fresh edition through the review service.
export async function retireLegacyPublication(tx: Tx, publisherUid: string, publicationId: string, expectedRevision: number) {
  if (!publisherUid.trim() || !Number.isSafeInteger(expectedRevision) || expectedRevision < 0) throw Error('A publisher and revision are required.');
  const [row] = await tx.$queryRaw<{record: Record<string, unknown>}[]>`SELECT record FROM library_publications p
    WHERE id=${publicationId} AND record->>'ownerUid'=${publisherUid} AND record ? 'ingestion' AND NOT (record ? 'evidence')
      AND NOT EXISTS (SELECT 1 FROM library_publication_heads h WHERE h.publication_id=p.id)
      AND NOT EXISTS (SELECT 1 FROM library_publication_commands c WHERE c.publication_id=p.id) FOR UPDATE`;
  if (!row) throw Error('An owned legacy publication is required.');
  const old = row.record;
  if (old.state === 'withdrawn' && old.legacyRetiredFrom === expectedRevision) return;
  if (old.revision !== expectedRevision || !['released','draft','in_review'].includes(String(old.state))) throw Error('Review the current legacy record.');
  const at = new Date().toISOString();
  const next = {...old, state:'withdrawn', revision:expectedRevision+1, pointer:null, review:null, updatedAt:at, legacyRetiredFrom:expectedRevision};
  await tx.$executeRaw`UPDATE library_publications SET record=${JSON.stringify(next)}::jsonb WHERE id=${publicationId}`;
  await tx.$executeRaw`INSERT INTO library_publication_events(publication_id,event) VALUES (${publicationId},
    ${JSON.stringify({type:'withdrawn',actorUid:publisherUid,at,detail:'Legacy record retired for fresh review.',previous:old})}::jsonb)`;
}
