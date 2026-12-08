import { validRunId } from './projectRunClient.js';

const workspacePattern = /^[A-Za-z0-9_:~-]{1,160}$/;
const projectPattern = /^prj_[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const digest = /^[a-f0-9]{64}$/;
const encoder = new TextEncoder();
const unconfirmed = () => Object.assign(new Error('The deployment could not be confirmed.'), { status: 503 });
const unavailable = () => Object.assign(new Error('Deployment unavailable.'), { status: 404 });
const time = value => typeof value === 'string' && Number.isFinite(Date.parse(value));
const ordinal = value => Number.isSafeInteger(value) && value > 0 && value <= 2147483647;
const optionalId = id => id === null || validRunId(id);

export function deploymentAddress(params) {
  const workspaceId = params.get('workspace');
  const projectId = params.get('project');
  const deploymentId = params.get('deployment');
  return workspacePattern.test(workspaceId ?? '') && projectPattern.test(projectId ?? '') && optionalId(deploymentId)
    ? { workspaceId, projectId, deploymentId } : null;
}

function address(workspaceId, projectId, deploymentId) {
  return '/dashboard/build/release?' + new URLSearchParams({
    workspace: workspaceId, project: projectId, ...(deploymentId && { deployment: deploymentId }),
  });
}

function pinned(value) {
  return validRunId(value?.runId) && ordinal(value.projectRevision) && typeof value.title === 'string' &&
    value.title.trim().length > 0 && value.title.length <= 180 &&
    [value.sourceDigest, value.contentDigest, value.artifactDigest].every(hash => typeof hash === 'string' && digest.test(hash));
}

function structurallyValidHtml(html) {
  return typeof html === 'string' && html.length > 0 && encoder.encode(html).length <= 32768;
}

async function verifyHtml(html, checksum) {
  if (!structurallyValidHtml(html)) throw unconfirmed();
  const result = await globalThis.crypto.subtle.digest('SHA-256', encoder.encode(html));
  const value = Array.from(new Uint8Array(result), byte => byte.toString(16).padStart(2, '0')).join('');
  if (value !== checksum) throw unconfirmed();
}

export function projectDeploymentClient(uid, workspaceId, projectPath, request) {
  const base = id => projectPath(id) + '/deployments';
  const owned = (value, id) => value?.version === 1 && value.uid === uid && value.workspaceId === workspaceId && value.projectId === id;
  function isRelease(value, projectId) {
    return pinned(value) && validRunId(value.deploymentId) && validRunId(value.reviewId) && ordinal(value.ordinal) &&
      time(value.reviewedAt) && time(value.deployedAt) && optionalId(value.rollbackOf) &&
      value.url === address(workspaceId, projectId, value.deploymentId);
  }
  async function verifyReview(body, projectId, reviewId) {
    const review = body?.review;
    if (!owned(body, projectId) || !pinned(review) || review.reviewId !== reviewId || !validRunId(reviewId) ||
        !['ready', 'stale', 'expired', 'deployed'].includes(review.state) ||
        !optionalId(review.rollbackOf) || !optionalId(review.expectedDeploymentId) ||
        !time(review.reviewedAt) || !time(review.expiresAt) ||
        (review.state === 'deployed' ? !validRunId(review.deployedId) : review.deployedId !== null)) throw unconfirmed();
    if (review.state === 'ready') await verifyHtml(body.artifactHtml, review.artifactDigest);
    else if (body.artifactHtml !== null) throw unconfirmed();
    return { review, artifactHtml: body.artifactHtml };
  }
  return {
    async list(id, before = null, signal) {
      if (before !== null && !ordinal(before)) throw unavailable();
      const reply = await request(base(id) + (before === null ? '' : '?before=' + String(before)), { signal });
      if (!owned(reply, id) || !optionalId(reply.activeId) || !optionalId(reply.pendingReviewId) ||
          reply.activeUrl !== (reply.activeId ? address(workspaceId, id) : null) ||
          !Array.isArray(reply.items) || reply.items.length > 10 ||
          reply.items.some((item, index, rows) => !isRelease(item, id) ||
            (before !== null && item.ordinal >= before) || (index > 0 && rows[index - 1].ordinal <= item.ordinal)) ||
          (reply.nextBefore !== null && (reply.items.length !== 10 || reply.nextBefore !== reply.items.at(-1).ordinal)) ||
          (before === null && (reply.items[0]?.deploymentId ?? null) !== reply.activeId)) throw unconfirmed();
      return { items: reply.items, activeId: reply.activeId, activeUrl: reply.activeUrl,
        pendingReviewId: reply.pendingReviewId, nextBefore: reply.nextBefore };
    },
    async read(id, deploymentId, signal) {
      if (!optionalId(deploymentId)) throw unavailable();
      const reply = await request(base(id) + '/' + (deploymentId ?? 'current'), { signal });
      if (!owned(reply, id) || !isRelease(reply.deployment, id) || typeof reply.active !== 'boolean' ||
          (deploymentId === null ? !reply.active : reply.deployment.deploymentId !== deploymentId)) throw unconfirmed();
      await verifyHtml(reply.artifactHtml, reply.deployment.artifactDigest);
      return { deployment: reply.deployment, artifactHtml: reply.artifactHtml, active: reply.active };
    },
    async review(id, reviewId, signal) {
      if (!validRunId(reviewId)) throw unavailable();
      return verifyReview(await request(base(id) + '/reviews/' + reviewId, { signal }), id, reviewId);
    },
    async prepare(id, command) {
      const reply = await request(base(id) + '/reviews', { method: 'POST', body: { version: 1, ...command } });
      const view = await verifyReview(reply, id, command.reviewId);
      if (command.action === 'rollback' ? view.review.rollbackOf !== command.deploymentId
        : view.review.rollbackOf !== null || view.review.runId !== command.runId) throw unconfirmed();
      return view;
    },
    async confirm(id, command, review) {
      const reply = await request(base(id), { method: 'POST', body: { version: 1, ...command, confirmed: true } });
      const item = reply?.deployment;
      if (!owned(reply, id) || !isRelease(item, id) || item.deploymentId !== command.deploymentId ||
          item.reviewId !== review.reviewId || item.projectRevision !== review.projectRevision || item.runId !== review.runId ||
          item.rollbackOf !== review.rollbackOf || item.title !== review.title ||
          item.artifactDigest !== review.artifactDigest || item.sourceDigest !== review.sourceDigest ||
          item.contentDigest !== review.contentDigest) throw unconfirmed();
      return item;
    },
  };
}

export async function readProjectRelease(client, location, signal) {
  if (!location || !await client.available() || !client.deployments) throw unavailable();
  return client.deployments.read(location.projectId, location.deploymentId, signal);
}
