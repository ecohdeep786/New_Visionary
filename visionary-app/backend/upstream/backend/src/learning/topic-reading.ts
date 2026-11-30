import { NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { CatalogDtoAdapter, type CatalogNodeFacts } from '../catalogadapter';
import type { PublicationRecord } from '../publication/publication-types';
import { sqlPublicationAuthority, type LibrarySourceOwners } from '../publication/sql-publication-authority';
import { sha256, type ReviewedPassage } from '../publication/topic-readings';

type Entry = { id:string; kind:string; title:string };
type Row = { id:string; position:number; reviewer:string; record:ReviewedPassage };
export type TopicReadingPage = {
  after:string | null; next:string | null;
  passage:{id:string; title:string; text:string; language:string; sourceVersion:string; contentType:string; section:string | null} | null;
};

/** A cursor locates a row only within this account, workspace, interface language and reviewed edition.
 * Every page repeats the full workspace and source checks, including deep links to later passages. */
export async function readTopicReading(tx: Prisma.TransactionClient, owners: LibrarySourceOwners, uid:string,
  workspaceId:string, locale:string, publicationId:string, digest:string, trail:Entry[], after:string | null):Promise<TopicReadingPage> {
  const topicId = trail[trail.length - 1].id;
  const cursor = (id:string) => id + '.' + sha256(JSON.stringify([uid,workspaceId,locale,publicationId,digest,topicId,id]));
  let position = -1;
  const anchor = after?.split('.')[0] ?? '';
  if (after) {
    if (cursor(anchor) !== after) throw new NotFoundException('This reading is unavailable.');
    const [row] = await tx.$queryRaw<{position:number}[]>`SELECT position FROM library_topic_readings
      WHERE publication_id=${publicationId} AND digest=${digest} AND topic_id=${topicId} AND id=${anchor} AND NOT withdrawn`;
    if (!row) throw new NotFoundException('This reading is unavailable.');
    position = row.position;
  }
  const rows = await tx.$queryRaw<Row[]>`SELECT id,position,reviewer_uid AS reviewer,record FROM library_topic_readings
    WHERE publication_id=${publicationId} AND digest=${digest} AND topic_id=${topicId} AND NOT withdrawn
      AND (position,id)>(${position},${anchor}) ORDER BY position,id LIMIT 5`;
  const page:TopicReadingPage = {after,next:null,passage:null};
  if (!rows.length) return page;
  const [pub] = await tx.$queryRaw<{record:PublicationRecord}[]>`SELECT record FROM library_publications WHERE id=${publicationId}`;
  const {catalog} = sqlPublicationAuthority(tx,owners);
  const board = trail.find(entry => entry.kind === 'board');
  const grade = trail.find(entry => entry.kind === 'grade');
  const subject = trail.find(entry => entry.kind === 'subject');
  if (!board || !subject) throw new ServiceUnavailableException('The topic selection could not be verified.');
  for (const [index,row] of rows.slice(0,4).entries()) {
    page.next = index + 1 < rows.length ? cursor(row.id) : null;
    const record = row.record;
    if (row.reviewer === pub.record.ownerUid || await owners.access.reviewerAssigned(row.reviewer,pub.record) !== true) continue;
    const eligibility = await catalog.eligibleForRetrieval(record.conceptId,record.lineage);
    if (['catalog_unavailable','rights_unavailable','authority_unavailable'].includes(eligibility.reason)) {
      throw new ServiceUnavailableException('The passage permissions could not be verified.');
    }
    if (!eligibility.ok) continue;
    const chain = await catalog.lineage(record.conceptId,record.lineage);
    if (chain.length !== 5 || chain[1].publicId !== pub.record.nodeKey || chain[3].publicId !== topicId ||
        sha256(record.text) !== record.textDigest) throw new ServiceUnavailableException('The passage could not be verified.');
    const facts:CatalogNodeFacts[] = chain.map(node => ({
      nodeKey:node.publicId,catalogId:node.publicId,kind:node.kind,title:node.name,parentId:node.parentId,
      board:board.id, classLevel:grade?.id ?? '', subject:subject.id, status:'official',authoredLanguage:node.authoredLanguage,
      releasedLocales:[node.authoredLanguage],sourceRelease:node.source.approval,eligibleForRetrieval:true,
      prerequisiteIds:[], representations:node.kind==='concept' ? [{id:row.id,kind:'text',alternative:record.text}] : [],
      source:{provider:node.source.provider,sourceId:node.source.provenance!.sourceId,version:node.source.version,edition:node.source.edition}
    }));
    const original = pub.record.evidence.admission.binding;
    const concept = CatalogDtoAdapter.conceptInReleasedEdition(facts,original.source.language);
    if (!concept || concept.representations.length !== 1) continue;
    if (await owners.access.reviewerAssigned(row.reviewer,pub.record) !== true) continue;
    page.passage = {id:row.id,title:concept.title,text:concept.representations[0].alternative,
      language:concept.authoredLanguage,sourceVersion:concept.provenance.version,contentType:original.file.contentType,section:record.section};
    break;
  }
  return page;
}
