import { BadRequestException, HttpException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';

import { editionVerifier, verifyLibraryRole, type Candidate } from './library-access';
import type { LibrarySourceOwners } from '../publication/sql-publication-authority';
import { readTopicReading, type TopicReadingPage } from './topic-reading';

type Query = { workspaceId: string; locale: string; limit: number; node: string | null; after: string | null; edition: string | null; readingAfter: string | null };
type Publication = { sourceId: string; revision: string; provider: string; edition: string; version: string; language: string };
type Entry = { id: string; kind: string; title: string };
type Proof = {
  entry: Entry; trail: Entry[]; publication: Publication | null; self: boolean;
  grant: Omit<Candidate,'expiresAt'> & {expiresAt: string | null};
  groupCursor: string; proofCursor: string; laterChild: boolean;
};
type Row = {proofs: Proof[]; cursorValid: boolean};
const proofBudget = 8;
const continuation = /^[pn]![a-f0-9]{64}$/;
const reference = /^[A-Za-z0-9_:.~-]{1,180}$/;

export function libraryQuery(raw: Record<string, unknown>): Query {
  const { workspaceId, locale, node, after, edition, readingAfter, limit = '30' } = raw;
  const optional = (value: unknown) => value === undefined || typeof value === 'string' && reference.test(value);
  if (Object.keys(raw).some(key => !['workspaceId','locale','node','after','edition','limit','readingAfter'].includes(key)) ||
      readingAfter !== undefined && (!node || !edition || after !== undefined || typeof readingAfter !== 'string' || !/^[0-9a-f]{64}\.[0-9a-f]{64}$/.test(readingAfter)) ||
      typeof workspaceId !== 'string' || !reference.test(workspaceId) || typeof locale !== 'string' || !['en','hi','bn'].includes(locale) ||
      typeof limit !== 'string' || !/^(?:[1-9]|[12][0-9]|30)$/.test(limit) || !optional(node) || !(optional(after) || typeof after === 'string' && continuation.test(after)) ||
      edition !== undefined && (typeof edition !== 'string' || !/^[0-9a-f]{64}$/.test(edition))) throw new BadRequestException('Invalid library selection.');
  return { workspaceId, locale, limit: Number(limit), node: node as string ?? null, after: after as string ?? null, edition: edition as string ?? null, readingAfter: readingAfter as string ?? null };
}

// Begin with current workspace grants and release pointers, then walk only
// entries in that exact edition. A prefix is visible only if it leads to an
// eligible book. Losing an ancestor removes every affected descendant.
const pageSql = `
WITH RECURSIVE releases AS (
  SELECT p.id, g.digest, p.record->>'ownerUid' AS owner, p.record->>'nodeKey' AS book,
    p.record->'source' AS source, p.record#>>'{pointer,releasedAt}' AS released_at,
    p.record#>>'{evidence,admission,binding,source,sourceId}' AS source_id,
    p.record#>>'{evidence,admission,binding,file,digest}' AS original_digest,
    p.record#>>'{evidence,admission,binding,source,language}' AS original_language,
    jsonb_build_object('publicationId',p.id,'digest',g.digest,'workspaceId',g.workspace_id,'rightsRef',g.rights_ref,
      'roles',g.roles,'expiresAt',g.expires_at,'ownerUid',h.owner_uid,'nodeKey',h.node_key) AS license_grant,
    p.record#>'{evidence,catalogLineage,0}' AS root, p.record#>'{evidence,catalogRevision}' AS book_revision
  FROM library_grants g JOIN library_publications p ON p.id=g.publication_id
    JOIN library_publication_heads h ON h.publication_id=p.id
  WHERE g.workspace_id=$1 AND $2=ANY(g.roles) AND g.revoked_at IS NULL
    AND (g.expires_at IS NULL OR g.expires_at>clock_timestamp())
    AND h.owner_uid=p.record->>'ownerUid' AND h.node_key=p.record->>'nodeKey' AND p.record ? 'workspaceId'
    AND h.workspace_id IS NOT DISTINCT FROM (p.record->>'workspaceId') AND (h.workspace_id IS NULL OR h.workspace_id=g.workspace_id)
    AND ($3::text IS NULL OR EXISTS(SELECT 1 FROM library_entries x WHERE x.publication_id=p.id AND x.digest=g.digest AND x.id=$3))
    AND p.record->>'state'='released' AND p.record#>>'{pointer,targetDigest}'=g.digest
), facts AS (
  SELECT e.id,e.parent_id,e.publication_id,e.digest,e.content_id,e.kind,
    CASE WHEN nav.id IS NULL THEN e.title ELSE nav.title END AS title,
    CASE WHEN nav.id IS NULL THEN e.position ELSE nav.position END AS position, r.book, r.source, r.source_id, n.record->>'kind' AS content_kind, n.record->>'parentId' AS content_parent,
    n.record->>'authoredLanguage' AS language
  FROM releases r JOIN library_entries e ON e.publication_id=r.id AND e.digest=r.digest
    LEFT JOIN library_navigation nav ON nav.workspace_id=$1 AND nav.id=e.id AND e.kind IN ('stage','board','grade','source','subject')
    JOIN library_content_nodes live ON live.id=e.content_id
    LEFT JOIN library_catalog_releases a ON a.content_id=live.id AND a.revision=e.content_revision
    CROSS JOIN LATERAL (SELECT CASE WHEN coalesce((live.record->>'revision')::int,0)=e.content_revision
      THEN live.record ELSE a.record END AS record) n
  WHERE live.record->>'publication'='published' AND live.record#>>'{rights,visibility}'='public'
    AND ($3::text IS NOT NULL OR e.kind NOT IN ('chapter','topic'))
    AND n.record->>'publication'='published' AND n.record#>>'{rights,visibility}'='public'
    AND n.record#>>'{rights,ownerUid}'=r.owner AND length(trim(n.record#>>'{rights,license}'))>0
    AND n.record#>>'{source,approval}'='released' AND n.record#>>'{source,releasedAt}' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}[.][0-9]{3}Z$'
    AND n.record#>>'{source,releasedAt}' <= r.released_at AND e.content_revision IS NOT NULL
    AND CASE WHEN e.kind IN ('book','chapter','topic') THEN
      n.record->>'kind'=e.kind AND n.record->>'name'=e.title AND n.record->>'publicId'=e.content_id
      AND (e.kind<>'book' OR (e.content_id=r.book AND to_jsonb(e.content_revision)=r.book_revision))
      AND n.record->>'authoredLanguage'=r.original_language AND n.record#>>'{source,provenance,sourceId}'=r.source_id
      AND n.record#>>'{source,provenance,sha256}'=r.original_digest
      AND n.record#>>'{source,provider}'=r.source->>'provider'
      AND n.record#>>'{source,edition}'=r.source->>'edition'
      AND n.record#>>'{source,version}'=r.source->>'version'
      ELSE nav.available AND nav.kind=e.kind AND nav.parent_id IS NOT DISTINCT FROM e.parent_id
        AND n.record->>'kind'='curriculum' AND n.record->>'parentId' IS NULL
        AND r.root->>'publicId'=e.content_id AND r.root->'revision'=to_jsonb(e.content_revision) END
), tree AS (
  SELECT f.*, ARRAY[f.id] AS ids, jsonb_build_array(jsonb_build_object('id',f.id,'kind',f.kind,'title',f.title)) AS trail,
    NULL::jsonb AS pub
  FROM facts f WHERE f.kind='stage' AND f.parent_id IS NULL
  UNION ALL
  SELECT f.*, t.ids||f.id, t.trail||jsonb_build_array(jsonb_build_object('id',f.id,'kind',f.kind,'title',f.title)),
    CASE WHEN f.kind='book' THEN jsonb_build_object('sourceId',f.source_id,'provider',f.source->>'provider',
      'edition',f.source->>'edition','version',f.source->>'version','language',f.language,'revision',f.digest) ELSE t.pub END
  FROM tree t JOIN facts f ON f.publication_id=t.publication_id AND f.digest=t.digest AND f.parent_id=t.id
  WHERE CASE f.kind
    WHEN 'board' THEN t.kind='stage' AND f.content_id=t.content_id
    WHEN 'grade' THEN t.kind='board' AND f.content_id=t.content_id
    WHEN 'source' THEN t.kind IN ('board','grade') AND f.content_id=t.content_id
    WHEN 'subject' THEN t.kind='source' AND f.content_id=t.content_id
    WHEN 'book' THEN t.kind='subject' AND f.id=f.book AND f.content_parent=t.content_id
      AND length(f.language)<=35 AND f.language ~ '^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$'
      AND length(trim(f.source->>'provider')) BETWEEN 1 AND 256 AND length(trim(f.source->>'edition')) BETWEEN 1 AND 256
    WHEN 'chapter' THEN t.kind='book' AND f.content_parent=t.content_id AND f.language=t.pub->>'language'
    WHEN 'topic' THEN t.kind='chapter' AND f.content_parent=t.content_id AND f.language=t.pub->>'language'
    ELSE false END
), candidates AS (
  SELECT t.* FROM tree t WHERE (t.id=$3 OR t.parent_id IS NOT DISTINCT FROM $3::text) AND
    (t.pub IS NOT NULL OR EXISTS(SELECT 1 FROM tree b WHERE b.publication_id=t.publication_id AND b.kind='book' AND t.id=ANY(b.ids)))
), slots AS (
  SELECT id, min(position) AS position FROM candidates GROUP BY id
  HAVING count(DISTINCT trail)=1 AND count(DISTINCT coalesce(pub,'null'::jsonb))=1
), ranked AS (
  SELECT c.*, (c.id IS NOT DISTINCT FROM $3::text) AS self, r.license_grant,
    dense_rank() OVER(ORDER BY (c.id IS NOT DISTINCT FROM $3::text),s.position,c.title COLLATE "C",c.id COLLATE "C") AS slot,
    jsonb_build_array($6::text,$1::text,$2::text,$3::text,$7::text,$8::text,c.id,c.trail,s.position) AS scope
  FROM slots s JOIN candidates c USING(id) JOIN releases r ON r.id=c.publication_id AND r.digest=c.digest
), cursors AS (
  SELECT r.*, 'n!'||encode(sha256(convert_to(scope::text,'UTF8')),'hex') AS group_cursor,
    'p!'||encode(sha256(convert_to((scope||jsonb_build_array(publication_id,digest))::text,'UTF8')),'hex') AS proof_cursor,
    coalesce(slot < max(slot) FILTER (WHERE NOT self) OVER(),false) AS later_child
  FROM ranked r
), anchor AS (
  SELECT slot, CASE WHEN proof_cursor=$4 THEN publication_id END AS inside
  FROM cursors WHERE $4::text IS NOT NULL AND ($4=proof_cursor OR $4=group_cursor OR ($4=id AND NOT self)) LIMIT 1
), page AS (
  SELECT * FROM cursors c WHERE $4::text IS NULL OR EXISTS
    (SELECT 1 FROM anchor a WHERE c.slot>a.slot OR (a.inside IS NOT NULL AND c.slot=a.slot AND c.publication_id COLLATE "C">a.inside COLLATE "C"))
  ORDER BY slot,publication_id COLLATE "C" LIMIT $5
)
SELECT ($4::text IS NULL OR EXISTS(SELECT 1 FROM anchor)) AS "cursorValid",
  coalesce(jsonb_agg(jsonb_build_object('entry',jsonb_build_object('id',id,'title',title,'kind',kind),
    'trail',trail,'publication',pub,'self',self,'grant',license_grant,'groupCursor',group_cursor,'proofCursor',proof_cursor,
    'laterChild',later_child) ORDER BY slot,publication_id COLLATE "C"),'[]'::jsonb) AS proofs FROM page`;

export async function readLibrary(tx: Prisma.TransactionClient, uid: string, role: string, q: Query, owners?: LibrarySourceOwners) {
  await verifyLibraryRole(tx);
  const [row] = await tx.$queryRawUnsafe<Row[]>(pageSql,q.workspaceId,role,q.node,q.after,proofBudget + 1,uid,q.edition,q.locale);
  if (!row.cursorValid) throw new NotFoundException('This library selection is unavailable.');
  const permitted = editionVerifier(tx,uid,owners);
  const items: (Entry & {publication?: Publication})[] = [];
  let trail: Entry[] = [], publication: Publication | null = null;
  let nextCursor: string | null = null;
  let acceptedGroup: string | null = null;
  let validUntil = Infinity;
  let reading: TopicReadingPage | undefined;
  for (const [i,proof] of row.proofs.slice(0,proofBudget).entries()) {
    // A single eligible edition proves a shared navigation row. A group
    // cursor advances past all its other editions without authorizing them.
    if (proof.self && trail.length) { nextCursor = null; break; }
    if (acceptedGroup === proof.groupCursor) continue;
    const {expiresAt,...grant} = proof.grant;
    const expiry = expiresAt ? new Date(expiresAt) : null;
    if (!await permitted({...grant,expiresAt:expiry})) {
      nextCursor = i+1 < row.proofs.length ? proof.proofCursor : null;
      continue;
    }
    if (expiry) validUntil = Math.min(validUntil,expiry.getTime());
    trail = proof.self ? proof.trail : proof.trail.slice(0,-1);
    const book = trail.find(entry=>entry.kind==='book');
    publication = book ? proof.publication : null;
    const pin = publication ? createHash('sha256').update(JSON.stringify([book!.id,publication.sourceId,publication.revision,
      publication.provider,publication.edition,publication.language])).digest('hex') : null;
    if (q.edition !== pin) throw new HttpException('The selected edition has changed.',412);
    if (proof.self) {
      if (proof.entry.kind === 'topic') {
        reading = await readTopicReading(tx,owners!,uid,q.workspaceId,q.locale,grant.publicationId,grant.digest,trail,q.readingAfter);
        if (reading.passage && !await editionVerifier(tx,uid,owners)({...grant,expiresAt:expiry})) {
          throw new NotFoundException('This reading is unavailable.');
        }
      }
      nextCursor = null;
      break;
    }
    items.push(proof.entry.kind==='book' && proof.publication ? {...proof.entry,publication:proof.publication} : proof.entry);
    acceptedGroup = proof.groupCursor;
    nextCursor = proof.laterChild ? proof.groupCursor : null;
    if (!nextCursor || items.length === q.limit) break;
  }
  if (Date.now() >= validUntil) throw new ServiceUnavailableException('Edition permissions have changed.');
  if (q.readingAfter && !reading) throw new NotFoundException('This reading is unavailable.');
  if (q.node && !trail.length && !nextCursor) throw new NotFoundException('This library selection is unavailable.');
  if (!q.node && q.edition !== null) throw new HttpException('The selected edition has changed.',412);
  return {version:1,uid,workspaceId:q.workspaceId,locale:q.locale,node:q.node,after:q.after,
    checking:!items.length && !!nextCursor,trail,items,publication,nextCursor,...(reading ? {reading} : {})};
}
