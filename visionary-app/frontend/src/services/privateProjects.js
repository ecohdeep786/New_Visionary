import { readSavedFile } from './readSavedFile.js';
import { privateProjectUploads } from './privateProjectUploads.js';
import { projectPositionClient } from './projectPositionClient.js';
import { projectSourceClient } from './projectSourceClient.js';
import { projectRunClient } from './projectRunClient.js';
import { projectDeploymentClient } from './projectDeploymentClient.js';
import { projectAppClient } from './projectAppClient.js';
import { projectCopilotClient } from './projectCopilotClient.js';
import { createAuthTransport } from '../api/firebase/authTransport.js';

const transport = createAuthTransport({ basePath: '/api' });
const projectId = (id) =>
  typeof id === 'string' && /^prj_[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id);
const lessonSession = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const lessonRevision = /^[a-f0-9]{64}$/;
export const projectReviewCriteria = Object.freeze([
  'Define the idea and success criteria', 'Create and check your artifact', 'Reflect on evidence and limitations',
]);
function confirmedReview({ review, milestones, status }) {
  if (review === undefined) return true;
  return review?.version === 1 && review.kind === 'self-review' && Object.keys(review).length === 3 &&
    Array.isArray(review.criteria) && review.criteria.length === projectReviewCriteria.length &&
    review.criteria.every((label, i) => label === projectReviewCriteria[i]) &&
    (status !== 'completed' || milestones.every(Boolean));
}
function confirmedBrief(origin) {
  const brief = origin.brief;
  return brief === undefined || Boolean(brief && Object.keys(brief).length === 5 &&
    brief.objective === origin.title && brief.criteriaVersion === 'published-study-v1' &&
    brief.rubric === 'apply-review-v1' && Number.isInteger(brief.practiceCount) &&
    brief.practiceCount >= 1 && brief.practiceCount <= 8 &&
    typeof brief.evidenceDigest === 'string' && lessonRevision.test(brief.evidenceDigest));
}
export function privateProjects(scope, currentAccount, active, request = transport, initialFeatures) {
  const { personId, workspaceId } = scope;
  function guard() {
    if (!active() || !personId || !workspaceId || currentAccount() !== personId)
      throw Object.assign(new Error('The workspace changed.'), { status: 409 });
  }
  let uploadsEnabled = false;
  let revisionFilesEnabled = false;
  let downloadPolicy = null;
  let downloadEpoch = 0;
  let featureRead = 0;
  let continuityEnabled = false;
  let draftOnly = false;
  let sourceEditorEnabled = false;
  let runsEnabled = false;
  let deploymentsEnabled = false;
  let copilotEnabled = false;
  function policyFor(features) {
    const policy = features?.private_project_download_policy;
    return features?.private_project_uploads === true && features.private_projects === true && features.private_project_downloads === true &&
      typeof policy === 'string' && /^[A-Za-z0-9._:-]{1,64}$/.test(policy) ? policy : null;
  }
  function updatePolicy(nextPolicy) {
    // Restoring a grant cannot revive an earlier download confirmation.
    if (nextPolicy !== downloadPolicy) downloadEpoch++;
    downloadPolicy = nextPolicy;
  }
  function applyFeatures(features) {
    // Choose the command shape from the signed-in account's capabilities,
    // never by retrying a rejected write with fewer fields.
    draftOnly = features?.private_projects === true && !Object.hasOwn(features, 'private_project_review_version');
    uploadsEnabled = features?.private_project_uploads === true;
    updatePolicy(policyFor(features));
    revisionFilesEnabled = uploadsEnabled && features.private_project_revision_files === true;
    continuityEnabled = features?.private_project_continuity === true;
    sourceEditorEnabled = features?.private_project_source_editor === true;
    runsEnabled = sourceEditorEnabled && features.private_project_runs === true;
    deploymentsEnabled = runsEnabled && features.private_project_deployments === true;
    copilotEnabled = sourceEditorEnabled && features.private_project_copilot === true;
    return features?.private_projects === true;
  }
  applyFeatures(initialFeatures);
  async function scopedRequest(path, options, check = guard) {
    check();
    const reply = await request(path, {
      ...options,
      accountId: personId,
      beforeSend: check,
    });
    check();
    return reply;
  }
  async function readFeatures(signal) {
    const profile = await scopedRequest('/auth/me?passive=1&projectFeatures=1', { method: 'GET', signal });
    if (profile?.id !== personId) throw Error('Unverified account.');
    const features = profile.workspace_features;
    if (features?.private_projects === true && Object.hasOwn(features, 'private_project_review_version')
        && features.private_project_review_version !== 1) throw Error('Unsupported project review version.');
    return features;
  }
  const send = (path, body) => scopedRequest(path, {method: body ? 'POST' : 'GET', body});
  const root = '/workspaces/' + encodeURIComponent(workspaceId) + '/projects';
  const position = projectPositionClient(workspaceId, personId, scopedRequest);
  const path = (id) => {
    if (!projectId(id)) throw Error('Invalid project.');
    return root + '/' + id;
  };
  const sources = projectSourceClient(personId, workspaceId, path, scopedRequest);
  const runs = projectRunClient(personId, workspaceId, path, scopedRequest);
  const deployments = projectDeploymentClient(personId, workspaceId, path, scopedRequest);
  const apps = projectAppClient(personId, workspaceId, path, scopedRequest);
  const copilot = projectCopilotClient(personId, workspaceId, path, scopedRequest);
  function owned(p) {
    if (
      !projectId(p?.projectId) ||
      p.owner?.uid !== personId ||
      p.owner?.workspaceId !== workspaceId ||
      typeof p.title !== 'string' ||
      !['draft', 'in-progress', 'completed'].includes(p.status) ||
      !Number.isSafeInteger(p.currentRevision) ||
      p.currentRevision < 0
    )
      throw Error('Unverified project.');
    const origin = p.learningOrigin;
    if (origin !== undefined && (!origin || typeof origin.sessionId !== 'string' || !lessonSession.test(origin.sessionId) ||
        typeof origin.sourceRevision !== 'string' || !lessonRevision.test(origin.sourceRevision) ||
        typeof origin.title !== 'string' || !origin.title.trim() || origin.title.length > 240 ||
        Object.keys(origin).some(key => !['title', 'sourceRevision', 'sessionId', 'brief'].includes(key)) || !confirmedBrief(origin)))
      throw Error('Unverified project lesson.');
    return p;
  }
  function verifiedFiles(revision) {
    const files = revision?.files;
    if (files === undefined) return revision?.manifest?.filesDigest === undefined;
    if (!Array.isArray(files) || !files.length || files.length > 100 ||
      !/^[a-f0-9]{64}$/.test(revision.manifest?.filesDigest ?? '')) return false;
    return new Set(files.map(f => f?.uploadId)).size === files.length && files.every(f =>
      /^file_[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(f?.uploadId ?? '') &&
      typeof f.name === 'string' && f.name.length > 0 && f.name.length <= 180 &&
      /^[a-f0-9]{64}$/.test(f.digest ?? '') && typeof f.type === 'string' &&
      Number.isSafeInteger(f.size) && f.size > 0 && f.size <= 25 * 1024 * 1024 &&
      typeof f.storageGeneration === 'string' && /^[1-9][0-9]{0,18}$/.test(f.storageGeneration) &&
      Number.isSafeInteger(f.generation) && f.generation > 0 && typeof f.objectId === 'string');
  }
  function revision(r, id, allowEarlierText = false) {
    if (
      !verifiedFiles(r) ||
      r?.projectId !== id ||
      r.savedBy?.uid !== personId ||
      r.savedBy?.workspaceId !== workspaceId ||
      !Number.isSafeInteger(r.revisionNo) ||
      r.revisionNo < 1 ||
      !/^[a-f0-9]{64}$/.test(r.manifest?.contentDigest ?? '') ||
      (r.manifest.sourceFilesDigest !== undefined && !/^[a-f0-9]{64}$/.test(r.manifest.sourceFilesDigest)) ||
      typeof r.payload?.body !== 'string'
    ) throw Error('Unverified project revision.');
    if (r.payload.deviceTextOnly === true) {
      const { deviceSavedAt } = r.payload;
      if (!allowEarlierText || r.files || r.manifest.sourceFilesDigest !== undefined || r.manifest.restoredFrom !== null ||
          typeof deviceSavedAt !== 'string' || deviceSavedAt.length !== 24 || !Number.isFinite(Date.parse(deviceSavedAt)) ||
          new Date(deviceSavedAt).toISOString() !== deviceSavedAt) throw Error('Unverified earlier project text.');
      return r;
    }
    if (typeof r.payload?.title !== 'string' ||
      !Array.isArray(r.payload?.milestones) ||
      r.payload.milestones.length !== 3 ||
      !r.payload.milestones.every((x) => typeof x === 'boolean') ||
      !confirmedReview(r.payload) ||
      !['draft', 'in-progress', 'completed'].includes(r.payload.status)
    )
      throw Error('Unverified project revision.');
    return r;
  }
  async function write(id, suffix, command) {
    if (new TextEncoder().encode(JSON.stringify(command)).length > 24 * 1024)
      throw Object.assign(new Error('The document exceeds the request limit.'), { status: 413 });
    const fromRevision = command.fromRevision;
    const r = await send(path(id) + suffix, command);
    if (
      r?.projectId !== id ||
      !['committed', 'duplicate'].includes(r.outcome) ||
      r.revisionNo !== command.baseRevision + 1 ||
      !/^[a-f0-9]{64}$/.test(r.manifest?.contentDigest ?? '') ||
      (suffix === '/restore' && (!Number.isSafeInteger(fromRevision) || fromRevision < 1 ||
        r.manifest.restoredFrom !== fromRevision)) ||
      (command.sourceDraft && r.manifest.sourceFilesDigest !== command.sourceDraft.digest)
    )
      throw Error('Unverified save receipt.');
    return r;
  }
  return {
    get position() { return continuityEnabled ? position : null; },
    get sources() { return sourceEditorEnabled ? sources : null; },
    get runs() { return runsEnabled ? runs : null; },
    get deployments() { return deploymentsEnabled ? deployments : null; },
    apps,
    get copilot() { return copilotEnabled ? copilot : null; },
    files: privateProjectUploads(path, scopedRequest),
    get downloadsEnabled() { return downloadPolicy !== null; },
    async downloadFile(id, version, file, signal, confirmDownload) {
      guard();
      const policy = downloadPolicy;
      const confirmationEpoch = downloadEpoch;
      if (!policy || typeof confirmDownload !== 'function' || !Number.isSafeInteger(version) || version < 1 ||
          !/^file_[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(file?.uploadId ?? ''))
        throw Error('File unavailable.');
      const url = path(id) + '/revisions/' + version + '/files/' + file.uploadId;
      signal?.throwIfAborted();
      if (confirmDownload({ name: file.name, version }) !== true) return null;
      function checkPermission() {
        guard();
        signal?.throwIfAborted();
        if (confirmationEpoch !== downloadEpoch)
          throw Object.assign(Error('Download permission changed.'), { code: 'download_permission', status: 403 });
      }
      const saved = await scopedRequest(url, {
        method: 'POST', body: { confirmed: true, policy, confirmationId: crypto.randomUUID() },
        signal, readResponse: (response, activeSignal) => readSavedFile(response, file, activeSignal),
      }, checkPermission);
      // The gateway checks the file and consumes the one-time receipt. The
      // transfer and digest check can outlast the server's download policy.
      // Recheck passively before exposing bytes to the browser save action.
      const latest = policyFor(await readFeatures(signal));
      checkPermission();
      if (latest !== policy) {
        // A delayed feature refresh must not restore the previous policy.
        featureRead++;
        updatePolicy(latest);
      }
      checkPermission();
      return saved;
    },
    get revisionFilesEnabled() { return revisionFilesEnabled; },
    get draftOnly() { return draftOnly; },
    get filesEnabled() { return uploadsEnabled; },
    async available() {
      const read = ++featureRead;
      const features = await readFeatures();
      if (read !== featureRead) throw Object.assign(Error('Project access changed.'), { status: 409 });
      return applyFeatures(features);
    },
    async list({ search = '', status = 'all', after = null } = {}) {
      const q = new URLSearchParams({ search, status });
      if (after) q.set('after', after);
      const reply = await send(root + '?' + q);
      if (
        !Array.isArray(reply?.items) ||
        reply.items.length > 30 ||
        !(reply.next === null || projectId(reply.next))
      )
        throw Error('Unverified project list.');
      return { items: reply.items.map(owned), next: reply.next };
    },
    async create(commandId, title, lesson) {
      const project = owned(await send(root, { commandId, title, ...(lesson && { lesson }) }));
      if (project.learningOrigin?.sessionId !== lesson?.sessionId || project.learningOrigin?.sourceRevision !== lesson?.sourceRevision)
        throw Error('Unverified project lesson.');
      return project;
    },
    async current(id) {
      const reply = await send(path(id));
      const project = owned(reply.project);
      if (
        project.projectId !== id ||
        (project.currentRevision === 0
          ? reply.head !== null
          : reply.head?.revisionNo !== project.currentRevision)
      )
        throw Error('Unverified project head.');
      return { project, head: reply.head ? revision(reply.head, id) : null };
    },
    async history(id, after = 0, signal) {
      const reply = await scopedRequest(path(id) + '/revisions?after=' + after, { signal });
      if (
        !Array.isArray(reply?.items) ||
        reply.items.length > 30 ||
        !(reply.next === null || Number.isSafeInteger(reply.next))
      )
        throw Error('Unverified project history.');
      return { items: reply.items.map((r) => revision(r, id, true)), next: reply.next };
    },
    save: (id, command) => write(id, '/revisions', command),
    restore: (id, command) => write(id, '/restore', command),
  };
}
