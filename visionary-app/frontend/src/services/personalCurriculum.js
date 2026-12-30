import { createAuthTransport } from '../api/firebase/authTransport.js';

const request = createAuthTransport({ basePath: '/api' });
const reference = /^[A-Za-z0-9_:.~-]{1,180}$/;
const nodeReference = /^[A-Za-z0-9_:.~-]{1,600}$/;
const medium = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/;
const digest = /^[a-f0-9]{64}$/;
const kinds = ['subject', 'book', 'chapter', 'topic', 'concept'];
const childLimits = { subject: 50, book: 200, chapter: 500, topic: 1000, concept: 0 };
const invalid = () => new Error('The personal curriculum response could not be verified.');
const unique = rows => new Set(rows.map(row => row.id)).size === rows.length;
const validRevision = value => Number.isSafeInteger(value) && value >= 0;

function text(value, maximum = 2000) { return typeof value === 'string' && value.trim().length > 0 && value.length <= maximum; }
function id(value) { return typeof value === 'string' && nodeReference.test(value); }
function validReadingTrail({ kind, trail, nodeId, title }) {
  return ['chapter', 'topic', 'concept'].includes(kind) && Array.isArray(trail) &&
    trail.length === kinds.indexOf(kind) + 1 && trail.every(item => id(item?.id) && text(item.title)) &&
    unique(trail) && trail.at(-1).id === nodeId && trail.at(-1).title === title;
}
function child(value) {
  if (!value || !id(value.id) || !kinds.includes(value.kind) || !text(value.title) ||
      value.pointNumber !== undefined && !text(value.pointNumber, 40) ||
      value.sourceSection !== undefined && !text(value.sourceSection, 500) ||
      value.childCount !== undefined && (!Number.isSafeInteger(value.childCount) || value.childCount < 0 || value.childCount > 100000)) throw invalid();
  return value;
}
function source(value, releaseMedium) {
  if (!value || !text(value.provider, 120) || !text(value.officialUrl) || !value.officialUrl.startsWith('https://') ||
      !['syllabus', 'textbook', 'exam-notification'].includes(value.kind) || !text(value.version, 200) ||
      !releaseMedium || value.medium !== releaseMedium ||
      !/^\d{4}-\d{2}-\d{2}$/.test(value.verifiedOn) || !digest.test(value.sha256)) throw invalid();
  return value;
}
function selection(value) {
  if (!value || !['school', 'exam', 'higher_ed', 'professional'].includes(value.kind) || !medium.test(value.medium) ||
      value.board !== undefined && !text(value.board, 120) || value.state !== undefined && !text(value.state, 80) ||
      value.classLevel !== undefined && !/^Class (?:[1-9]|1[0-2])$/.test(value.classLevel) ||
      value.exam !== undefined && !text(value.exam, 80) || !Array.isArray(value.subjectInterests) || value.subjectInterests.length > 20 ||
      value.subjectInterests.some(item => !text(item, 100))) throw invalid();
  return value;
}
function release(value) {
  if (!value || !id(value.id) || !text(value.academicYear, 80) || !Number.isSafeInteger(value.revision) || value.revision < 1 ||
      !medium.test(value.medium) || !digest.test(value.manifestDigest)) throw invalid();
  return value;
}
function common(result, accountId, workspaceId) {
  if (!result || result.version !== 1 || result.uid !== accountId || result.workspaceId !== workspaceId ||
      !['ready', 'preparing', 'not_applicable'].includes(result.status)) throw invalid();
  if (result.release !== undefined) release(result.release);
  if (result.selection !== undefined) selection(result.selection);
  if (result.release && result.release.medium !== result.selection?.medium) throw invalid();
  if (result.source !== undefined) source(result.source, result.release?.medium);
  if (result.preparation !== undefined) {
    const value = result.preparation;
    if (!value || !['open', 'ready', 'not_requested'].includes(value.status) ||
        value.status !== 'not_requested' && (typeof value.requestedAt !== 'string' || !Number.isFinite(Date.parse(value.requestedAt)))) throw invalid();
  }
}
function path(suffix) { return `/account/learning/curriculum${suffix}`; }

export function needsReadingSupport(error) {
  return error?.status === 503 && error.code === 'curriculum_place_unconfirmed';
}

// A cold paired dev bridge can stall one outline read and unmount a live
// lesson. Allow one fresh GET inside the existing 20 s transport budget.
// Never reuse an unverified response or retry a server or access decision.
export async function readLessonOutline(transport, url, options, paired =
  import.meta.env?.DEV && globalThis.location?.origin === 'http://student.localhost:5197') {
  if (!paired) return transport(url, options);
  const deadline = performance.now() + 20000;
  const attempt = async milliseconds => {
    options.signal?.throwIfAborted();
    options.beforeSend();
    const timeout = AbortSignal.timeout(milliseconds);
    const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
    return transport(url, { ...options, signal });
  };
  try { return await attempt(12000); }
  catch (error) {
    const remaining = Math.floor(deadline - performance.now());
    if (error?.name !== 'TimeoutError' || error.status || remaining < 1) throw error;
    return attempt(remaining);
  }
}

export function createPersonalCurriculum(getAccountId, transport = request) {
  function options(accountId, signal) {
    const check = () => { if (!accountId || getAccountId() !== accountId) throw Object.assign(invalid(), { status: 401 }); };
    return { check, options: { accountId, signal, beforeSend: check } };
  }
  async function overview(accountId, workspaceId, signal) {
    if (!reference.test(workspaceId || '')) throw invalid();
    const { check, options: opts } = options(accountId, signal);
    check();
    const profile = await transport('/auth/me?passive=1', opts); check();
    if (profile?.id !== accountId) throw Object.assign(invalid(), { status: 401 });
    const result = await transport(`${path( '')}?workspaceId=${encodeURIComponent(workspaceId)}`, opts); check();
    common(result, accountId, workspaceId);
    if (!Array.isArray(result.subjects) || result.subjects.length > 100) throw invalid();
    result.subjects.forEach(item => { child(item); source(item.source, result.release?.medium); if (item.kind !== 'subject' || typeof item.preferred !== 'boolean' ||
        !Number.isSafeInteger(item.bookCount) || item.bookCount < 0 || item.bookCount > 50 ||
        !Number.isSafeInteger(item.chapterCount) || item.chapterCount < 0 || item.chapterCount > 10000) throw invalid(); });
    if (!unique(result.subjects)) throw invalid();
    if (result.status === 'ready' && (!result.release || !result.selection || !result.subjects.length)) throw invalid();
    if (result.status !== 'ready' && result.subjects.length) throw invalid();
    return result;
  }
  async function node(accountId, workspaceId, nodeId, signal) {
    if (!reference.test(workspaceId || '') || !id(nodeId)) throw invalid();
    const { check, options: opts } = options(accountId, signal); check();
    const profile = await readLessonOutline(transport, '/auth/me?passive=1', opts); check();
    if (profile?.id !== accountId) throw Object.assign(invalid(), { status: 401 });
    const params = new URLSearchParams({ workspaceId, id: nodeId });
    const result = await readLessonOutline(transport, `${path( '/node')}?${params}`, opts); check();
    common(result, accountId, workspaceId);
    if (result.status !== 'ready' || !result.release || !result.selection || !result.source ||
        !Array.isArray(result.trail) || !result.trail.length || result.trail.length > 5 || !Array.isArray(result.children) ||
        !Array.isArray(result.prerequisites || [])) throw invalid();
    result.trail.forEach(child); child(result.node); result.children.forEach(child);
    const prerequisites = result.prerequisites || [];
    if (prerequisites.length > 100) throw invalid();
    prerequisites.forEach(child);
    if (result.trail.at(-1).id !== result.node.id || result.trail.at(-1).kind !== result.node.kind || result.node.id !== nodeId ||
        result.trail.length !== kinds.indexOf(result.node.kind) + 1 || result.trail.some((item, index) => item.kind !== kinds[index]) ||
        result.children.length > childLimits[result.node.kind] ||
        result.children.some(item => kinds.indexOf(item.kind) !== kinds.indexOf(result.node.kind) + 1) ||
        !unique(result.trail) || !unique(result.children) || !unique(prerequisites) || prerequisites.some(item => item.kind !== 'concept')) throw invalid();
    return result;
  }
  async function prepare(accountId, workspaceId, signal) {
    if (!reference.test(workspaceId || '')) throw invalid();
    const { check, options: opts } = options(accountId, signal); check();
    const result = await transport(`${path( '/preparation')}`, { ...opts, method: 'POST', body: { workspaceId } }); check();
    common(result, accountId, workspaceId);
    if (!['ready', 'preparing'].includes(result.status) || result.status === 'ready' && (!result.release || !result.selection)) throw invalid();
    return result;
  }
  function place(result, accountId, workspaceId) {
    if (!result || result.version !== 1 || result.uid !== accountId || result.workspaceId !== workspaceId ||
        (result.revision !== undefined && !validRevision(result.revision))) throw invalid();
    const saved = result.progress;
    // No saved place is a complete answer, not an error.
    if (saved === null) return result;
    if (!saved || !id(saved.nodeId) || !text(saved.title) || !validReadingTrail(saved) ||
        typeof saved.startedAt !== 'string' || !Number.isFinite(Date.parse(saved.startedAt)) ||
        typeof saved.updatedAt !== 'string' || !Number.isFinite(Date.parse(saved.updatedAt))) throw invalid();
    return result;
  }
  async function readProgress(accountId, workspaceId, opts, check, includeRecent = false) {
    const params = new URLSearchParams({ workspaceId });
    if (includeRecent) params.set('view', 'recent');
    const result = await transport(path('/progress') + '?' + params, opts);
    check();
    const confirmed = place(result, accountId, workspaceId);
    if (includeRecent) {
      if (!Array.isArray(confirmed.previous) || confirmed.previous.length > 3) throw invalid();
      const ids = new Set(confirmed.progress ? [confirmed.progress.nodeId] : []);
      for (const row of confirmed.previous) {
        // Earlier server versions returned only the reference, title and time.
        if (!row || !id(row.nodeId) || ids.has(row.nodeId) || !text(row.title) ||
            ((row.kind !== undefined || row.trail !== undefined) && !validReadingTrail(row)) ||
            typeof row.updatedAt !== 'string' || !Number.isFinite(Date.parse(row.updatedAt))) throw invalid();
        ids.add(row.nodeId);
      }
    }
    return confirmed;
  }
  async function progress(accountId, workspaceId, signal, { includeRecent = false } = {}) {
    if (!reference.test(workspaceId || '')) throw invalid();
    const { check, options: opts } = options(accountId, signal); check();
    const profile = await transport('/auth/me?passive=1', opts); check();
    if (profile?.id !== accountId) throw Object.assign(invalid(), { status: 401 });
    return readProgress(accountId, workspaceId, opts, check, includeRecent);
  }
  async function start(accountId, workspaceId, nodeId, signal, command) {
    if (!reference.test(workspaceId || '') || !id(nodeId)) throw invalid();
    const { check, options: opts } = options(accountId, signal); check();
    const profile = await transport('/auth/me?passive=1', opts); check();
    if (profile?.id !== accountId) throw Object.assign(invalid(), { status: 401 });
    const edit = command ?? { commandId: crypto.randomUUID(), expectedRevision: (await readProgress(accountId, workspaceId, opts, check)).revision ?? 0 };
    if (!validRevision(edit.expectedRevision)) throw invalid();
    const result = await transport(path('/progress'), { ...opts, method: 'POST', body: { version: 1, workspaceId, nodeId,
      commandId: edit.commandId, expectedRevision: edit.expectedRevision } }); check();
    place(result, accountId, workspaceId);
    if (result.progress?.nodeId !== nodeId || result.commandId !== edit.commandId || !validRevision(result.revision) || result.revision < 1 ||
        (result.revision !== edit.expectedRevision && result.revision !== edit.expectedRevision + 1) ||
        typeof result.replayed !== 'boolean' || typeof result.committedAt !== 'string' || !Number.isFinite(Date.parse(result.committedAt))) throw invalid();
    const confirmed = await readProgress(accountId, workspaceId, opts, check);
    if (confirmed.revision !== result.revision) throw Object.assign(invalid(), { status: 409 });
    if (confirmed.progress?.nodeId !== nodeId ||
        Date.parse(confirmed.progress.updatedAt) < Date.parse(result.progress.updatedAt)) throw invalid();
    return confirmed;
  }
  return { overview, node, prepare, progress, start };
}
