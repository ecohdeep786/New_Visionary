import type { Prisma } from '@prisma/client';
import type { PublicationRecord } from './publication-types';

type Tx = Prisma.TransactionClient;
type Kind = 'stage' | 'board' | 'grade' | 'source' | 'subject' | 'book' | 'chapter' | 'topic';
type Entry = { id: string; parentId: string | null; kind: Kind; title: string; contentId: string; position?: number };
type Grant = {
  publicationId: string; digest: string; workspaceId: string; rightsRef: string;
  roles: readonly ('OWNER' | 'ADMIN' | 'MEMBER' | 'GUEST')[]; expiresAt: Date | null;
};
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
export async function grantLibraryEdition(tx: Tx, publisherUid: string, grant: Grant, entries: readonly Entry[]) {
  const pub = await ownedPublication(tx, grant.publicationId, publisherUid);
  if (pub.state !== 'released' || !pub.pointer || pub.pointer.targetDigest !== grant.digest ||
      (pub.workspaceId !== null && pub.workspaceId !== grant.workspaceId)) throw Error('A current release for this workspace is required.');
  const nodes = new Map(entries.map(e => [e.id,e]));
  const book = nodes.get(pub.nodeKey);
  if (!book || book.kind !== 'book' || book.contentId !== book.id || entries.length !== nodes.size ||
      entries.filter(e => e.kind === 'stage').length !== 1 || entries.filter(e => e.kind === 'book').length !== 1) throw Error('Invalid edition navigation.');
  for (const entry of entries) {
    const parent = entry.parentId === null ? null : nodes.get(entry.parentId);
    if (entry.kind === 'stage' ? entry.parentId !== null : !parent || !parents[entry.kind]?.includes(parent.kind)) throw Error('Invalid edition parent.');
  }
  const nextPosition = new Map<string | null, number>();
  const manifest = entries.map(entry => {
    const position = entry.position ?? nextPosition.get(entry.parentId) ?? 0;
    if (!Number.isInteger(position) || position < 0 || position > 2147483647) throw Error('Invalid reading order.');
    nextPosition.set(entry.parentId, position + 1);
    return { id:entry.id, parent_id:entry.parentId, kind:entry.kind, title:entry.title, content_id:entry.contentId, position };
  });
  const [state] = await tx.$queryRawUnsafe<{ installed: boolean; matches: boolean }[]>(`
    WITH supplied AS (SELECT * FROM jsonb_to_recordset($3::jsonb) AS e(id text,parent_id text,kind text,title text,content_id text,position integer)),
    stored AS (SELECT id,parent_id,kind,title,content_id,position FROM library_entries WHERE publication_id=$1 AND digest=$2)
    SELECT EXISTS(SELECT 1 FROM stored) AS installed,
      NOT EXISTS((SELECT * FROM supplied EXCEPT SELECT * FROM stored) UNION ALL (SELECT * FROM stored EXCEPT SELECT * FROM supplied)) AS matches`,
    pub.publicationId, grant.digest, JSON.stringify(manifest));
  if (state.installed && !state.matches) throw Error('Navigation changed. Review a new release.');
  if (!state.installed) await tx.$executeRawUnsafe(`INSERT INTO library_entries(publication_id,digest,id,parent_id,kind,title,content_id,position)
    SELECT $1,$2,id,parent_id,kind,title,content_id,position FROM jsonb_to_recordset($3::jsonb)
      AS e(id text,parent_id text,kind text,title text,content_id text,position integer)`, pub.publicationId, grant.digest, JSON.stringify(manifest));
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
