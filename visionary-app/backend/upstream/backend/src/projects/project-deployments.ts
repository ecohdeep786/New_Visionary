import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { contentDigest } from './project-lookups';
import { ProjectError, type ProjectOwner } from './project-types';

type Tx = Prisma.TransactionClient;
type Scope = ProjectOwner & { projectId: string; headRevision: number };
type Prepare = { reviewId: string } & (
  { action: 'publish'; runId: string } | { action: 'rollback'; deploymentId: string }
);
type Confirm = { deploymentId: string; reviewId: string; artifactDigest: string };
type Pinned = {
  run_id: string; revision_no: number; revision_title: string; source_digest: string;
  content_digest: string; artifact_digest: string;
};
type Candidate = Pinned & { artifact_html: string };
type Review = Pinned & {
  review_id: string; head_revision: number; expected_deployment_id: string | null; rollback_of: string | null;
  reviewed_at: Date; expires_at: Date; expired: boolean; deployed_id: string | null;
};
type Release = Pinned & {
  deployment_id: string; review_id: string; ordinal: number; rollback_of: string | null;
  reviewed_at: Date; deployed_at: Date; artifact_html?: string;
};
type Active = { deployment_id: string; ordinal: number } | null;

const invalid = () => new BadRequestException('Invalid Build deployment request.');
const conflict = (code: string, message: string) => new ConflictException({ code, message });
const stale = () => conflict('deployment_review_stale', 'The project or its active deployment changed. Review the release again.');
const missing = () => new NotFoundException('Build deployment unavailable.');
const digest = /^[a-f0-9]{64}$/;
const releaseFields = Prisma.sql`d.deployment_id,d.review_id,d.ordinal,d.deployed_at,
  r.run_id,r.revision_no,r.revision_title,r.source_digest,r.content_digest,r.artifact_digest,r.rollback_of,r.reviewed_at`;

export function deploymentId(value: unknown) {
  if (typeof value !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value)) throw invalid();
  return value;
}

function input(value: unknown, fields: string[]) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== fields.length ||
      !fields.every(field => Object.prototype.hasOwnProperty.call(value, field))) throw invalid();
  const record = value as Record<string, unknown>;
  if (record.version !== 1) throw invalid();
  return record;
}

export function prepareDeployment(inputValue: unknown): Prepare {
  const action = (inputValue as { action?: unknown } | null)?.action;
  if (action !== 'publish' && action !== 'rollback') throw invalid();
  const command = input(inputValue, ['version', 'reviewId', 'action', action === 'publish' ? 'runId' : 'deploymentId']);
  const reviewId = deploymentId(command.reviewId);
  return action === 'publish' ? { action, reviewId, runId: deploymentId(command.runId) }
    : { action, reviewId, deploymentId: deploymentId(command.deploymentId) };
}

export function confirmDeployment(inputValue: unknown): Confirm {
  const command = input(inputValue, ['version', 'deploymentId', 'reviewId', 'artifactDigest', 'confirmed']);
  if (command.confirmed !== true || typeof command.artifactDigest !== 'string' || !digest.test(command.artifactDigest)) throw invalid();
  return { deploymentId: deploymentId(command.deploymentId), reviewId: deploymentId(command.reviewId), artifactDigest: command.artifactDigest };
}

export function deploymentCursor(query: Record<string, unknown>) {
  const { before } = query;
  if (Object.keys(query).some(key => key !== 'before') ||
    (before !== undefined && (typeof before !== 'string' || !/^[1-9]\d{0,9}$/.test(before) || Number(before) > 2147483647))) throw invalid();
  return before === undefined ? null : Number(before);
}

function scopeView(scope: Scope) {
  return { version: 1, uid: scope.uid, workspaceId: scope.workspaceId, projectId: scope.projectId };
}

function releaseUrl(scope: Scope, id?: string) {
  return '/dashboard/build/release?' + new URLSearchParams({
    workspace: scope.workspaceId, project: scope.projectId, ...(id && { deployment: id }),
  });
}

function pinView(row: Pinned) {
  return {
    runId: row.run_id, projectRevision: row.revision_no, title: row.revision_title, sourceDigest: row.source_digest,
    contentDigest: row.content_digest, artifactDigest: row.artifact_digest,
  };
}

function releaseView(scope: Scope, row: Release) {
  return {
    ...pinView(row), deploymentId: row.deployment_id, reviewId: row.review_id, ordinal: row.ordinal,
    rollbackOf: row.rollback_of, reviewedAt: row.reviewed_at.toISOString(), deployedAt: row.deployed_at.toISOString(),
    url: releaseUrl(scope, row.deployment_id),
  };
}

function usable(scope: Scope, row: Review, active: Active) {
  return row.head_revision === scope.headRevision && row.expected_deployment_id === (active?.deployment_id ?? null);
}

function verifiedArtifact(html: string | undefined, checksum: string) {
  if (!html || Buffer.byteLength(html) > 32768 || contentDigest(html) !== checksum) throw new ProjectError('integrity');
  return html;
}

async function latest(tx: Tx, scope: Scope): Promise<Active> {
  const [active] = await tx.$queryRaw<NonNullable<Active>[]>`SELECT deployment_id,ordinal FROM build_deployments
    WHERE project_id=${scope.projectId} ORDER BY ordinal DESC LIMIT 1`;
  return active ?? null;
}

async function findRelease(tx: Tx, scope: Scope, id: string, includeArtifact = false) {
  const [row] = await tx.$queryRaw<Release[]>`SELECT ${releaseFields}
    ${includeArtifact ? Prisma.sql`, d.artifact_html` : Prisma.empty}
    FROM build_deployments d JOIN build_deployment_reviews r USING(project_id,review_id)
    WHERE d.project_id=${scope.projectId} AND d.deployment_id=${id}::uuid`;
  return row;
}

async function findReview(tx: Tx, scope: Scope, id: string) {
  const [row] = await tx.$queryRaw<Review[]>`SELECT r.*, r.expires_at <= clock_timestamp() AS expired, d.deployment_id AS deployed_id
    FROM build_deployment_reviews r LEFT JOIN build_deployments d USING(project_id,review_id)
    WHERE r.project_id=${scope.projectId} AND r.review_id=${id}::uuid`;
  return row;
}

async function candidateFromRun(tx: Tx, scope: Scope, id: string): Promise<Candidate> {
  const [row] = await tx.$queryRaw<(Omit<Candidate, 'revision_title' | 'artifact_digest'> & { payload_text: string })[]>`
    SELECT r.run_id,r.revision_no,r.source_digest,r.content_digest,r.preview_html AS artifact_html,v.payload_text
    FROM build_runs r JOIN build_revisions v USING(project_id,revision_no)
    WHERE r.project_id=${scope.projectId} AND r.run_id=${id}::uuid
      AND r.status='succeeded' AND r.result_code='ok' AND r.preview_html IS NOT NULL
      AND v.content_digest=r.content_digest AND v.files_digest IS NULL`;
  if (!row) throw conflict('deployment_artifact_unavailable', 'Run the saved revision with a publishable HTML preview first.');
  if (contentDigest(row.payload_text) !== row.content_digest) throw new ProjectError('integrity');
  const { title } = JSON.parse(row.payload_text);
  if (typeof title !== 'string' || title.length < 1 || title.length > 180) throw new ProjectError('integrity');
  return { ...row, revision_title: title, artifact_digest: contentDigest(row.artifact_html) };
}

async function candidateFromRelease(tx: Tx, scope: Scope, id: string): Promise<Candidate> {
  const row = await findRelease(tx, scope, id, true);
  if (!row) throw missing();
  return { ...row, artifact_html: verifiedArtifact(row.artifact_html, row.artifact_digest) };
}

function sameArtifact(review: Review, candidate: Candidate) {
  return review.run_id === candidate.run_id && review.revision_no === candidate.revision_no &&
    review.revision_title === candidate.revision_title && review.source_digest === candidate.source_digest &&
    review.content_digest === candidate.content_digest && review.artifact_digest === candidate.artifact_digest;
}

/** The caller holds current account, membership and private project authority for the entire transaction. */
export class ProjectDeployments {
  async list(tx: Tx, scope: Scope, before: number | null) {
    const active = await latest(tx, scope);
    const rows = await tx.$queryRaw<Release[]>`SELECT ${releaseFields}
      FROM build_deployments d JOIN build_deployment_reviews r USING(project_id,review_id)
      WHERE d.project_id=${scope.projectId} ${before === null ? Prisma.empty : Prisma.sql`AND d.ordinal<${before}`}
      ORDER BY d.ordinal DESC LIMIT 11`;
    const [pending] = before === null ? await tx.$queryRaw<{ review_id: string }[]>`
      SELECT r.review_id FROM build_deployment_reviews r LEFT JOIN build_deployments d USING(project_id,review_id)
      WHERE r.project_id=${scope.projectId} AND r.head_revision=${scope.headRevision} AND r.expires_at>clock_timestamp()
        AND r.expected_deployment_id IS NOT DISTINCT FROM ${active?.deployment_id ?? null}::uuid AND d.deployment_id IS NULL
      ORDER BY r.reviewed_at DESC, r.review_id DESC LIMIT 1` : [];
    return { ...scopeView(scope), activeId: active?.deployment_id ?? null, activeUrl: active ? releaseUrl(scope) : null,
      pendingReviewId: pending?.review_id ?? null, items: rows.slice(0, 10).map(row => releaseView(scope, row)),
      nextBefore: rows.length > 10 ? rows[9].ordinal : null };
  }

  async read(tx: Tx, scope: Scope, id: string | null) {
    const active = await latest(tx, scope);
    const selected = id ?? active?.deployment_id;
    if (!selected) throw missing();
    const row = await findRelease(tx, scope, selected, true);
    if (!row) throw missing();
    return { ...scopeView(scope), active: row.deployment_id === active?.deployment_id, deployment: releaseView(scope, row),
      artifactHtml: verifiedArtifact(row.artifact_html, row.artifact_digest) };
  }

  async prepare(tx: Tx, scope: Scope, command: Prepare) {
    const previous = await findReview(tx, scope, command.reviewId);
    if (previous) {
      const matches = command.action === 'publish' ? !previous.rollback_of && previous.run_id === command.runId
        : previous.rollback_of === command.deploymentId;
      if (!matches) throw new ProjectError('command_conflict');
      return this.review(tx, scope, previous.review_id);
    }
    const active = await latest(tx, scope);
    const rollbackOf = command.action === 'rollback' ? command.deploymentId : null;
    if (rollbackOf && (!active || active.deployment_id === rollbackOf))
      throw conflict('deployment_current', 'Choose an earlier deployment to restore.');
    const candidate = command.action === 'publish' ? await candidateFromRun(tx, scope, command.runId)
      : await candidateFromRelease(tx, scope, command.deploymentId);
    if (!rollbackOf && candidate.revision_no !== scope.headRevision) throw stale();
    await tx.$executeRaw`INSERT INTO build_deployment_reviews
      (project_id,review_id,run_id,revision_no,head_revision,revision_title,source_digest,content_digest,artifact_digest,expected_deployment_id,rollback_of)
      VALUES (${scope.projectId},${command.reviewId}::uuid,${candidate.run_id}::uuid,${candidate.revision_no},${scope.headRevision},
        ${candidate.revision_title},${candidate.source_digest},${candidate.content_digest},${candidate.artifact_digest},
        ${active?.deployment_id ?? null}::uuid,${rollbackOf}::uuid)`;
    return this.review(tx, scope, command.reviewId);
  }

  async review(tx: Tx, scope: Scope, id: string) {
    const row = await findReview(tx, scope, id);
    if (!row) throw missing();
    const active = await latest(tx, scope);
    const state = row.deployed_id ? 'deployed' : row.expired ? 'expired' : usable(scope, row, active) ? 'ready' : 'stale';
    let artifactHtml = null;
    if (state === 'ready') {
      const candidate = row.rollback_of ? await candidateFromRelease(tx, scope, row.rollback_of)
        : await candidateFromRun(tx, scope, row.run_id);
      if (!sameArtifact(row, candidate)) throw stale();
      artifactHtml = verifiedArtifact(candidate.artifact_html, row.artifact_digest);
    }
    return { ...scopeView(scope), review: { ...pinView(row), reviewId: row.review_id, state,
      rollbackOf: row.rollback_of, expectedDeploymentId: row.expected_deployment_id,
      reviewedAt: row.reviewed_at.toISOString(), expiresAt: row.expires_at.toISOString(), deployedId: row.deployed_id }, artifactHtml };
  }

  async confirm(tx: Tx, scope: Scope, command: Confirm) {
    const existing = await findRelease(tx, scope, command.deploymentId);
    if (existing) {
      if (existing.review_id !== command.reviewId || existing.artifact_digest !== command.artifactDigest)
        throw new ProjectError('command_conflict');
      return { ...scopeView(scope), deployment: releaseView(scope, existing) };
    }
    const review = await findReview(tx, scope, command.reviewId);
    if (!review) throw missing();
    if (review.deployed_id) throw conflict('deployment_review_consumed', 'This review already produced a deployment.');
    if (review.expired) throw conflict('deployment_review_expired', 'This review expired. Review the release again.');
    const active = await latest(tx, scope);
    if (review.artifact_digest !== command.artifactDigest || !usable(scope, review, active)) throw stale();
    const candidate = review.rollback_of ? await candidateFromRelease(tx, scope, review.rollback_of)
      : await candidateFromRun(tx, scope, review.run_id);
    if (!sameArtifact(review, candidate)) throw stale();
    const html = verifiedArtifact(candidate.artifact_html, review.artifact_digest);
    const inserted = await tx.$executeRaw`INSERT INTO build_deployments(project_id,deployment_id,review_id,ordinal,artifact_html)
      SELECT project_id,${command.deploymentId}::uuid,review_id,${(active?.ordinal ?? 0) + 1},${html}
      FROM build_deployment_reviews WHERE project_id=${scope.projectId} AND review_id=${command.reviewId}::uuid
        AND expires_at>clock_timestamp()`;
    if (!inserted) throw conflict('deployment_review_expired', 'This review expired. Review the release again.');
    const saved = await findRelease(tx, scope, command.deploymentId);
    if (!saved) throw new ProjectError('integrity');
    return { ...scopeView(scope), deployment: releaseView(scope, saved) };
  }
}
