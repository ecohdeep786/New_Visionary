import type { IngestionAdmission, IngestionDecision } from '../ingestion/ingestion-types';
import type { CatalogLineage } from '../content/content-types';

export type PublicationState = 'draft' | 'in_review' | 'released' | 'withdrawn';
export interface SourceVersionIdentity { provider: string; edition: string; version: string }

/** Publisher and learner identities are supplied by authenticated server handlers. */
export interface PublicationScope {
  nodeKey: string;
  ownerUid: string;
  workspaceId: string | null;
  source: SourceVersionIdentity;
  jobId: string;
}

export interface PublicationEvidence {
  catalogLineage: CatalogLineage;
  catalogRevision: number;
  inputDigest: string;
  evaluationDigest: string;
  admission: IngestionAdmission;
  publicationGrant: IngestionDecision;
}

export interface PublicationPointer {
  nodeKey: string;
  source: SourceVersionIdentity;
  revision: number;
  targetDigest: string;
  releasedAt: string;
}

export interface ReviewApproval { reviewerUid: string; decidedAt: string; note: string }
export type PublicationEventType = 'created' | 'submitted_for_review' | 'review_approved' | 'review_rejected'
  | 'released' | 'superseded' | 'withdrawn' | 'restored';
export interface PublicationEvent {
  seq: number;
  at: string;
  type: PublicationEventType;
  actorUid: string;
  detail: string;
}

export interface PublicationRecord extends PublicationScope {
  publicationId: string;
  state: PublicationState;
  /** Fences all commands for one record, including approval and rejection. */
  revision: number;
  pointer: PublicationPointer | null;
  review: ReviewApproval | null;
  rejection: ReviewApproval | null;
  evidence: PublicationEvidence;
  createdAt: string;
  updatedAt: string;
}

export interface PublicationEventPage { events: readonly PublicationEvent[]; nextCursor: number | null }

/** The revision survives withdrawal, including while publicationId is null. */
export interface PublicationHead { revision: number; publicationId: string | null }
export interface PublicationCommand { commandId: string; expectedRevision: number }
export interface PointerCommand extends PublicationCommand { expectedHeadRevision: number }
