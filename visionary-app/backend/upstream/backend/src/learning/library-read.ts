import { BadRequestException, HttpException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';

type Query = { workspaceId: string; locale: string; limit: number; node: string | null; after: string | null; edition: string | null };
type Publication = { sourceId: string; revision: string; provider: string; edition: string; language: string };
type Entry = { id: string; kind: string; title: string };
type Row = { trail: Entry[] | null; publication: Publication | null; items: (Entry & { publication?: Publication })[]; cursorValid: boolean };
const reference = /^[A-Za-z0-9_:.~-]{1,180}$/;

export function libraryQuery(raw: Record<string, unknown>): Query {
  const { workspaceId, locale, node, after, edition, limit = '30' } = raw;
  const optional = (value: unknown) => value === undefined || typeof value === 'string' && reference.test(value);
  if (Object.keys(raw).some(key => !['workspaceId','locale','node','after','edition','limit'].includes(key)) ||
      typeof workspaceId !== 'string' || !reference.test(workspaceId) || typeof locale !== 'string' || !['en','hi','bn'].includes(locale) ||
      typeof limit !== 'string' || !/^(?:[1-9]|[12][0-9]|30)$/.test(limit) || !optional(node) || !optional(after) ||
      edition !== undefined && (typeof edition !== 'string' || !/^[0-9a-f]{64}$/.test(edition))) throw new BadRequestException('Invalid library selection.');
  return { workspaceId, locale, limit: Number(limit), node: node as string ?? null, after: after as string ?? null, edition: edition as string ?? null };
}

// Begin with current workspace grants and release pointers, then walk only
// entries in that exact edition. A prefix is visible only if it leads to an
// eligible book. Losing an ancestor removes every affected descendant.
const pageSql = `
WITH RECURSIVE releases AS (
  SELECT p.id, g.digest, p.record->>'ownerUid' AS owner, p.record->>'nodeKey' AS book,
    p.record->'source' AS source, p.record#>>'{pointer,releasedAt}' AS released_at
  FROM library_grants g JOIN library_publications p ON p.id=g.publication_id
  WHERE g.workspace_id=$1 AND $2=ANY(g.roles) AND g.revoked_at IS NULL
    AND (g.expires_at IS NULL OR g.expires_at > statement_timestamp())
    AND p.record ? 'workspaceId' AND (p.record->>'workspaceId' IS NULL OR p.record->>'workspaceId'=$1)
    AND p.record->>'state'='released' AND p.record#>>'{pointer,targetDigest}'=g.digest
    AND p.record#>>'{pointer,nodeKey}'=p.record->>'nodeKey'
    AND p.record#>'{pointer,source}'=p.record->'source'
    AND p.record#>'{pointer,revision}'=p.record->'revision'
    AND (p.record->>'revision') ~ '^[1-9][0-9]*$'
    AND p.record#>>'{pointer,releasedAt}' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}[.][0-9]{3}Z$'
    AND length(trim(p.record#>>'{review,reviewerUid}'))>0
    AND p.record#>>'{review,reviewerUid}'<>p.record->>'ownerUid'
    AND p.record#>>'{review,decidedAt}' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}[.][0-9]{3}Z$'
    AND p.record#>>'{review,decidedAt}' <= p.record#>>'{pointer,releasedAt}' AND p.record->>'rejection' IS NULL
    AND g.digest = encode(sha256(convert_to(
      '{"nodeKey":'||to_json(p.record->>'nodeKey')::text||
      ',"source":{"provider":'||to_json(p.record#>>'{source,provider}')::text||
      ',"edition":'||to_json(p.record#>>'{source,edition}')::text||
      ',"version":'||to_json(p.record#>>'{source,version}')::text||
      '},"revision":'||(p.record->>'revision')||
      ',"ingestion":'||to_json(p.record#>>'{ingestion,inputDigest}')::text||'}', 'UTF8')), 'hex')
    AND p.record#>'{ingestion,evaluationPassed}'='true'::jsonb
    AND length(trim(p.record#>>'{ingestion,jobId}'))>0 AND length(trim(p.record#>>'{ingestion,inputDigest}'))>0
), facts AS (
  SELECT e.*, r.book, r.source, n.record->>'kind' AS content_kind, n.record->>'parentId' AS content_parent,
    n.record->>'authoredLanguage' AS language
  FROM releases r JOIN library_entries e ON e.publication_id=r.id AND e.digest=r.digest
    JOIN library_content_nodes n ON n.id=e.content_id
  WHERE n.record->>'publication'='published' AND n.record#>>'{rights,visibility}'='public'
    AND n.record#>>'{rights,ownerUid}'=r.owner AND length(trim(n.record#>>'{rights,license}'))>0
    AND n.record#>>'{source,approval}'='released' AND n.record#>>'{source,releasedAt}' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}[.][0-9]{3}Z$'
    AND n.record#>>'{source,releasedAt}' <= r.released_at
    AND CASE WHEN e.kind IN ('book','chapter','topic') THEN
      n.record->>'kind'=e.kind AND n.record->>'name'=e.title
      AND n.record#>>'{source,provider}'=r.source->>'provider'
      AND n.record#>>'{source,edition}'=r.source->>'edition'
      AND n.record#>>'{source,version}'=r.source->>'version'
      ELSE n.record->>'kind'='curriculum' AND n.record->>'parentId' IS NULL END
), tree AS (
  SELECT f.*, ARRAY[f.id] AS ids, jsonb_build_array(jsonb_build_object('id',f.id,'kind',f.kind,'title',f.title)) AS trail,
    NULL::jsonb AS pub
  FROM facts f WHERE f.kind='stage' AND f.parent_id IS NULL
  UNION ALL
  SELECT f.*, t.ids||f.id, t.trail||jsonb_build_array(jsonb_build_object('id',f.id,'kind',f.kind,'title',f.title)),
    CASE WHEN f.kind='book' THEN jsonb_build_object('sourceId',f.book,'provider',f.source->>'provider',
      'edition',f.source->>'edition','language',f.language,'revision',f.digest) ELSE t.pub END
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
), visible AS (
  SELECT t.id,t.kind,t.title,t.parent_id,t.trail,t.pub,min(t.position) AS position
  FROM tree t WHERE t.pub IS NOT NULL OR EXISTS (
    SELECT 1 FROM tree b WHERE b.kind='book' AND b.publication_id=t.publication_id AND t.id=ANY(b.ids)
  ) GROUP BY t.id,t.kind,t.title,t.parent_id,t.trail,t.pub
), unique_nodes AS (
  SELECT v.* FROM visible v WHERE NOT EXISTS (SELECT 1 FROM visible x WHERE x.id=v.id AND (x.trail<>v.trail OR x.pub IS DISTINCT FROM v.pub))
), children AS (
  SELECT id,position,title, jsonb_build_object('id',id,'title',title,'kind',kind) ||
    CASE WHEN kind='book' THEN jsonb_build_object('publication',pub) ELSE '{}'::jsonb END AS item
  FROM unique_nodes WHERE parent_id IS NOT DISTINCT FROM $3::text
), page AS (
  SELECT c.* FROM children c WHERE $4::text IS NULL OR (c.position,c.title COLLATE "C",c.id COLLATE "C") >
    (SELECT a.position,a.title COLLATE "C",a.id COLLATE "C" FROM children a WHERE a.id=$4)
  ORDER BY c.position,c.title COLLATE "C",c.id COLLATE "C" LIMIT $5
)
SELECT (SELECT trail FROM unique_nodes WHERE id=$3) AS trail, (SELECT pub FROM unique_nodes WHERE id=$3) AS publication,
  COALESCE((SELECT jsonb_agg(item ORDER BY position,title COLLATE "C",id COLLATE "C") FROM page),'[]'::jsonb) AS items,
  ($4::text IS NULL OR EXISTS(SELECT 1 FROM children WHERE id=$4)) AS "cursorValid"`;

export async function readLibrary(tx: Prisma.TransactionClient, uid: string, role: string, q: Query) {
  const [access] = await tx.$queryRawUnsafe<{ allowed: boolean }[]>(`
    SELECT bool_and(has_table_privilege(current_user, oid, 'SELECT') AND
      NOT EXISTS (SELECT 1 FROM pg_roles r WHERE pg_has_role(current_user,r.oid,'MEMBER') AND
        (has_table_privilege(r.oid, pg_class.oid, 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
         OR has_any_column_privilege(r.oid, pg_class.oid, 'INSERT,UPDATE,REFERENCES')))) AND count(*)=4 AS allowed
    FROM pg_class WHERE relnamespace=current_schema()::regnamespace AND relkind='r'
      AND relname IN ('library_content_nodes','library_publications','library_entries','library_grants')`);
  if (!access?.allowed) throw new ServiceUnavailableException('The library is unavailable.');
  const [row] = await tx.$queryRawUnsafe<Row[]>(pageSql, q.workspaceId, role, q.node, q.after, q.limit + 1);
  if (q.node && !row.trail || !row.cursorValid) throw new NotFoundException('This library selection is unavailable.');
  const pub = row.publication;
  const bookId = row.trail?.find(entry => entry.kind === 'book')?.id;
  const pin = pub ? createHash('sha256').update(JSON.stringify([bookId, pub.sourceId, pub.revision, pub.provider, pub.edition, pub.language])).digest('hex') : null;
  if (q.edition !== pin) throw new HttpException('The selected edition has changed.', 412);
  const items = row.items.slice(0, q.limit);
  return { version: 1, uid, workspaceId: q.workspaceId, locale: q.locale, node: q.node, after: q.after, trail: row.trail ?? [], items,
    publication: pub, nextCursor: row.items.length > q.limit ? items[items.length-1].id : null };
}
