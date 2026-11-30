import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type { Prisma } from '@prisma/client';
import type { CatalogLineage } from '../content/content-types';
import { interfaceLanguages } from '../catalogadapter/catalog-adapter-types';
import { digestOf } from '../ingestion/ingestion-stages';
import type { PublicationRecord } from './publication-types';
import { sqlPublicationAuthority, type LibrarySourceOwners } from './sql-publication-authority';

type Tx = Prisma.TransactionClient;
export interface PassageReview {
  publicationId: string;
  digest: string;
  topicId: string;
  conceptId: string;
  lineage: CatalogLineage;
  chunkId: string;
  textDigest: string;
  position: number;
}

export interface ReviewedPassage {
  conceptId: string;
  lineage: CatalogLineage;
  chunkId: string;
  textDigest: string;
  text: string;
  start: number;
  end: number;
  page: number | null;
  section: string | null;
}

export const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

/** The authenticated editorial service supplies the reviewer identity. No text is accepted from the command. */
export async function approveTopicPassage(tx: Tx, owners: LibrarySourceOwners, reviewerUid: string, input: PassageReview) {
  if (!reviewerUid?.trim() || !Number.isSafeInteger(input.position) || input.position < 0 || input.position > 2147483647 ||
      !/^[0-9a-f]{64}$/.test(input.textDigest) || input.lineage?.length !== 5) throw Error('A reviewed concept and passage are required.');
  const [row] = await tx.$queryRaw<{record:PublicationRecord; topicRevision:number}[]>`
    SELECT p.record, t.content_revision AS "topicRevision" FROM library_entries t
      JOIN library_entries chapter ON chapter.publication_id=t.publication_id AND chapter.digest=t.digest
        AND chapter.id=t.parent_id AND chapter.kind='chapter' AND chapter.content_id=${input.lineage[2].publicId}
        AND chapter.content_revision=${input.lineage[2].revision}
      JOIN library_publications p ON p.id=t.publication_id
      JOIN library_publication_heads h ON h.publication_id=p.id AND h.node_key=p.record->>'nodeKey'
    WHERE p.id=${input.publicationId} AND t.digest=${input.digest} AND t.id=${input.topicId} AND t.kind='topic'
      AND t.content_id=t.id AND p.record->>'state'='released' AND p.record#>>'{pointer,targetDigest}'=t.digest
      AND h.owner_uid=p.record->>'ownerUid' AND h.workspace_id IS NOT DISTINCT FROM (p.record->>'workspaceId')
      AND to_jsonb(h.revision)=p.record#>'{pointer,revision}' FOR SHARE OF p,h`;
  const pub = row?.record;
  if (!pub?.review || !pub.evidence || reviewerUid === pub.ownerUid ||
      await owners.access.reviewerAssigned(reviewerUid,pub) !== true) throw Error('Independent review of the current edition is required.');
  const {catalog,authority} = sqlPublicationAuthority(tx,owners);
  if (!isDeepStrictEqual(await authority.evidence(pub,false,pub.evidence.catalogLineage),pub.evidence) ||
      !isDeepStrictEqual(input.lineage.slice(0,2),pub.evidence.catalogLineage) ||
      input.lineage[3].publicId !== input.topicId || input.lineage[3].revision !== row.topicRevision ||
      input.lineage[4].publicId !== input.conceptId || !(await catalog.eligibleForRetrieval(input.conceptId,input.lineage)).ok) {
    throw Error('The reviewed concept does not belong to this release.');
  }
  const chain = await catalog.lineage(input.conceptId,input.lineage);
  const original = pub.evidence.admission.binding;
  if (!interfaceLanguages.some(language => language === original.source.language)) throw Error('This source language is unavailable for reading.');
  const book = chain[1];
  if (!book || chain.length !== 5 || !chain.slice(1).every(node =>
      node.rights.ownerUid === pub.ownerUid && node.rights.license === book.rights.license &&
      node.authoredLanguage === original.source.language && node.source.provider === pub.source.provider &&
      node.source.edition === pub.source.edition && node.source.version === pub.source.version &&
      isDeepStrictEqual(node.source.provenance,book.source.provenance))) throw Error('The concept original has changed.');
  const result = await owners.ingestion.getResult(pub.jobId,pub.ownerUid);
  if (!result.evaluation.passed || result.jobId !== pub.jobId || result.inputDigest !== pub.evidence.inputDigest ||
      !isDeepStrictEqual(result.admission,pub.evidence.admission) || !isDeepStrictEqual(result.provenance,original.source) ||
      digestOf({checks:result.evaluation.checks,input:result.inputDigest,chunks:result.chunks}) !== pub.evidence.evaluationDigest) {
    throw Error('The evaluated original is unavailable.');
  }
  const matches = result.chunks.filter(part => part.chunkId === input.chunkId);
  const part = matches[0];
  if (matches.length !== 1 || !isDeepStrictEqual(part.provenance,original.source) || !part.text.trim() ||
      sha256(part.text) !== input.textDigest || !Number.isSafeInteger(part.charStart) || part.charStart < 0 ||
      part.charEnd !== part.charStart + part.text.length ||
      (part.page !== null && (!Number.isSafeInteger(part.page) || part.page < 1))) throw Error('The reviewed passage has changed.');
  const record: ReviewedPassage = { conceptId:input.conceptId, lineage:input.lineage, chunkId:part.chunkId,
    textDigest:input.textDigest, text:part.text, start:part.charStart, end:part.charEnd, page:part.page, section:part.sectionPath };
  const id = sha256(JSON.stringify([pub.publicationId,input.digest,input.topicId,input.conceptId,part.chunkId]));
  if (await owners.access.reviewerAssigned(reviewerUid,pub) !== true) throw Error('The review assignment has ended.');
  const added = await tx.$executeRaw`INSERT INTO library_topic_readings(publication_id,digest,topic_id,id,position,reviewer_uid,record)
    VALUES(${pub.publicationId},${input.digest},${input.topicId},${id},${input.position},${reviewerUid},${JSON.stringify(record)}::jsonb)
    ON CONFLICT DO NOTHING`;
  if (!added) {
    const [prior] = await tx.$queryRaw<{matches:boolean}[]>`SELECT NOT withdrawn AND reviewer_uid=${reviewerUid}
      AND position=${input.position} AND record=${JSON.stringify(record)}::jsonb AS matches FROM library_topic_readings
      WHERE publication_id=${pub.publicationId} AND digest=${input.digest} AND topic_id=${input.topicId} AND id=${id}`;
    if (!prior?.matches) throw Error('The existing passage review has changed. Review a new release.');
  }
  return id;
}

export async function withdrawTopicPassage(tx: Tx, owners: LibrarySourceOwners, reviewerUid: string,
  publicationId: string, digest: string, topicId: string, id: string) {
  const [row] = await tx.$queryRaw<{record:PublicationRecord}[]>`SELECT record FROM library_publications WHERE id=${publicationId} FOR SHARE`;
  if (!row || !reviewerUid || reviewerUid === row.record.ownerUid || await owners.access.reviewerAssigned(reviewerUid,row.record) !== true) {
    throw Error('An assigned reviewer is required.');
  }
  await tx.$executeRaw`UPDATE library_topic_readings SET withdrawn=true
    WHERE publication_id=${publicationId} AND digest=${digest} AND topic_id=${topicId} AND id=${id} AND NOT withdrawn`;
}
