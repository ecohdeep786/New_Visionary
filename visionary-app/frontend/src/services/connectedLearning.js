import { createAuthTransport } from '../api/firebase/authTransport.js';

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const requestLearning = createAuthTransport({ basePath: '/api/account/learning' });
const validTime = value => typeof value === 'string' && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
const curriculumReference = /^[A-Za-z0-9_:.~-]{1,600}$/;
const editionReference = /^[a-f0-9]{64}$/;
const displayText = value => typeof value === 'string' && value.length <= 240 && value.trim().length > 0;

const accountGuard = (uid, currentAccount) => () => {
  if (!uid || currentAccount() !== uid) throw Object.assign(new Error('Account changed.'), { status: 401 });
};

// Only the server can mark a review due. Wake the current view for a new
// read, leaving hidden tabs to their normal refetch on return.
export function watchPracticeReview(pages, refresh) {
  let next = Infinity;
  for (const page of pages) for (const track of page.tracks) {
    if (track.state === 'completed') next = Math.min(next, Date.parse(track.dueAt));
  }
  if (!Number.isFinite(next)) return;
  const delay = next - Date.now();
  // A fast client clock must not create a loop, or overflow a browser timer.
  const timer = setTimeout(() => {
    if (document.visibilityState === 'visible') refresh();
  }, delay > 0 ? Math.min(delay, 2147483647) : 30000);
  return () => clearTimeout(timer);
}

export async function listPracticeQueue(uid, { workspaceId, after, signal, currentAccount, request = requestLearning }) {
  const guard = accountGuard(uid, currentAccount);
  guard();
  const params = new URLSearchParams({ workspaceId });
  if (after) params.set('after', after);
  const page = await request('/practice?' + params, { accountId: uid, beforeSend: guard, signal });
  guard();
  const invalid = () => new Error('The server returned an invalid practice queue.');
  if (page?.version !== 1 || page.uid !== uid || page.workspaceId !== workspaceId ||
      !Array.isArray(page.items) || page.items.length > 20) throw invalid();
  const distinct = new Set();
  const items = page.items.map(item => {
    if (!item || typeof item.sessionId !== 'string' || !uuid.test(item.sessionId) || distinct.has(item.sessionId) ||
        typeof item.concept !== 'string' || !item.concept || typeof item.updatedAt !== 'string' ||
        !Number.isFinite(Date.parse(item.updatedAt)) || !['check_passed', 'review_suggested'].includes(item.phase) ||
        item.title !== undefined && (typeof item.title !== 'string' || !item.title.trim() || item.title.length > 240)) throw invalid();
    const { practice } = item;
    if (practice !== undefined && (!/^published-topic:[a-f0-9]{64}$/.test(item.concept) || !item.title || !practice ||
        typeof practice.subject !== 'string' || !practice.subject.trim() || practice.subject.length > 240 ||
        !Number.isInteger(practice.total) || practice.total < 1 || practice.total > 8 ||
        !Number.isInteger(practice.round) || practice.round < 0 ||
        (practice.reviewDueAt === undefined ? practice.round >= practice.total : practice.round !== practice.total || !validTime(practice.reviewDueAt)))) throw invalid();
    distinct.add(item.sessionId);
    return { id: item.sessionId, concept: item.concept, updatedAt: item.updatedAt, phase: item.phase, status: 'active',
      ...(item.title && { title: item.title }),
      ...(practice && { practice: { subject: practice.subject, round: practice.round, total: practice.total,
        ...(practice.reviewDueAt && { reviewDueAt: practice.reviewDueAt }) } }) };
  });
  const last = items.at(-1);
  const skipped = [page.archivedScanned, page.completedScanned].map(value => value === undefined ? 0 : value);
  if (skipped.some(value => !Number.isSafeInteger(value) || value < 0)) throw invalid();
  const omitted = skipped[0] + skipped[1];
  const scanned = items.length + omitted;
  if (scanned > 20) throw invalid();
  if (page.nextCursor !== null) {
    const [time, id, extra] = typeof page.nextCursor === 'string' ? page.nextCursor.split('~') : [];
    const timestamp = Date.parse(time);
    if (scanned !== 20 || !uuid.test(id ?? '') || extra !== undefined || !Number.isFinite(timestamp) ||
        new Date(timestamp).toISOString() !== time || (after && page.nextCursor >= after)) throw invalid();
    const lastItem = last ? last.updatedAt + '~' + last.id : null;
    if (!omitted ? page.nextCursor !== lastItem : lastItem && page.nextCursor > lastItem) throw invalid();
  }
  const current = page.currentPractice;
  const currentUnavailable = page.currentPracticeUnavailable;
  if (currentUnavailable !== undefined && (currentUnavailable !== true || after || current !== undefined)) throw invalid();
  if (current !== undefined && (after || !current || typeof current.sessionId !== 'string' || !uuid.test(current.sessionId) ||
      !['fractions', 'cube'].includes(current.example) || current.total !== 2 ||
      !Number.isInteger(current.round) || current.round < 0 || current.round >= current.total)) throw invalid();
  return { items, nextCursor: page.nextCursor, currentPracticeUnavailable: currentUnavailable, currentPractice: current && {
    id: current.sessionId, example: current.example, round: current.round, total: current.total,
  } };
}

export async function listPracticeTracks(uid, { workspaceId, after, signal, currentAccount, request = requestLearning }) {
  const guard = accountGuard(uid, currentAccount);
  guard();
  const params = new URLSearchParams({ workspaceId });
  if (after) params.set('after', after);
  const page = await request('/practice/tracks?' + params, { accountId: uid, beforeSend: guard, signal });
  guard();
  const invalid = () => Object.assign(new Error('Your practice tracks could not be confirmed.'), { status: 503 });
  if (page?.version !== 1 || page.uid !== uid || page.workspaceId !== workspaceId || !Array.isArray(page.tracks) ||
      page.tracks.length > 20 || (page.edition === null ? page.tracks.length > 0 || after : !editionReference.test(page.edition ?? '')) ||
      after && !after.startsWith(page.edition + ':')) throw invalid();
  const seen = new Set();
  const tracks = page.tracks.map(track => {
    const { topicId, title, subject, subjectId, total, state, sessionId, round, evidence, dueAt } = track ?? {};
    const complete = state === 'completed' || state === 'needs_review';
    if (typeof topicId !== 'string' || !curriculumReference.test(topicId) || seen.has(topicId) ||
        !displayText(title) || !displayText(subject) || typeof subjectId !== 'string' || !curriculumReference.test(subjectId) ||
        !Number.isInteger(total) || total < 1 || total > 8 || !['not_started', 'in_progress', 'needs_review', 'completed'].includes(state) ||
        (sessionId === undefined ? state !== 'not_started' || round !== undefined : !uuid.test(sessionId) ||
          !Number.isInteger(round) || round < 0 || (complete ? round !== total : round >= total)) ||
        (complete ? !validTime(dueAt) : dueAt !== undefined) || !Array.isArray(evidence) || evidence.length > total * 2 ||
        (complete && evidence.length < total) || (state === 'not_started' && evidence.length > 0) ||
        evidence.some(row => !row || Object.keys(row).length !== 3 || !/^[a-z0-9][a-z0-9-]{0,79}$/.test(row.questionId) ||
          typeof row.passed !== 'boolean' || !validTime(row.assessedAt))) throw invalid();
    seen.add(topicId);
    return { topicId, title, subject, subjectId, total, state, sessionId, round, evidence, dueAt };
  });
  if (page.nextCursor !== null && (tracks.length !== 20 || page.nextCursor !== page.edition + ':' + tracks.at(-1).topicId ||
      page.nextCursor === after)) throw invalid();
  return { edition: page.edition, tracks, nextCursor: page.nextCursor };
}

export async function listRecentLearning(uid, { workspaceId, after, signal, currentAccount, request = requestLearning }) {
  const guard = accountGuard(uid, currentAccount);
  guard();
  if (!/^[A-Za-z0-9:._-]{1,128}$/.test(workspaceId || '') || (after != null && (typeof after !== 'string' ||
      after.length !== 61 || after[24] !== '~' || !validTime(after.slice(0, 24)) || !uuid.test(after.slice(25))))) {
    throw Error('Invalid learning request.');
  }
  const params = new URLSearchParams({ workspaceId });
  if (after) params.set('after', after);
  const page = await request('/history?' + params, { accountId: uid, signal, beforeSend: guard });
  guard();
  const invalid = () => Error('The server returned an invalid learning history.');
  if (page?.version !== 1 || page.uid !== uid || page.workspaceId !== workspaceId || !Array.isArray(page.items) || page.items.length > 20) throw invalid();
  let previous = after;
  const seen = new Set();
  const items = page.items.map(row => {
    if (!row || typeof row.sessionId !== 'string' || !uuid.test(row.sessionId) || seen.has(row.sessionId) || !validTime(row.updatedAt) ||
        typeof row.concept !== 'string' || !row.concept.trim() || row.concept.length > 256 ||
        (row.title !== undefined && (typeof row.title !== 'string' || !row.title.trim() || row.title.length > 240)) ||
        !['active', 'cancelled', 'completed'].includes(row.status) || !['explain', 'check', 'check_passed', 'review_suggested'].includes(row.phase) ||
        row.status === 'completed' && (row.concept !== 'device-transfer:' + row.sessionId || !row.title || row.phase !== 'explain') ||
        (row.archivedExample !== undefined && row.archivedExample !== true)) throw invalid();
    const cursor = row.updatedAt + '~' + row.sessionId;
    if (previous && cursor >= previous) throw invalid();
    previous = cursor;
    seen.add(row.sessionId);
    return { id: row.sessionId, concept: row.concept, updatedAt: row.updatedAt, status: row.status, phase: row.phase,
      ...(row.title !== undefined ? { title: row.title } : {}),
      ...(row.archivedExample ? { archivedExample: true } : {}) };
  });
  if (page.nextCursor !== null && (items.length !== 20 || page.nextCursor !== previous)) throw invalid();
  return { items, nextCursor: page.nextCursor };
}

export async function listSavedLearning(uid, { after, workspaceId, request = requestLearning } = {}) {
  if (!uid || typeof workspaceId !== 'string' || !/^[A-Za-z0-9:._-]{1,128}$/.test(workspaceId) || (after != null && !uuid.test(after))) throw Error('Invalid learning request.');
  const params = new URLSearchParams({ limit: '20', workspaceId });
  if (after) params.set('after', after);
  const page = await request('/sessions?' + params, { accountId: uid });
  if (page?.version !== 1 || page.uid !== uid || !Array.isArray(page.items) || page.items.length > 20 ||
      !(page.nextCursor === null || (page.nextCursor !== after && uuid.test(page.nextCursor) && page.nextCursor === page.items.at(-1)?.sessionId)) ||
      new Set(page.items.map(item => item?.sessionId)).size !== page.items.length ||
      page.items.some(item => item?.uid !== uid || item.workspaceId !== workspaceId || !uuid.test(item.sessionId) ||
        typeof item.concept?.conceptId !== 'string' || !item.concept.conceptId ||
        !['active', 'cancelled', 'completed'].includes(item.status) || !Number.isFinite(Date.parse(item.updatedAt)))) {
    throw Error('The server returned an invalid learning history.');
  }
  return { nextCursor: page.nextCursor, items: page.items.map(item => ({
    id: item.sessionId, concept: item.concept.conceptId, updatedAt: item.updatedAt,
    status: item.status, phase: ['check_passed', 'review_suggested'].includes(item.phase) ? item.phase : '',
    ...(item.archivedExample === true ? { archivedExample: true } : {}),
  })) };
}

export function createLearningClosure(getAccountId, request = requestLearning) {
  async function call(uid, path, options) {
    const check = () => {
      if (!uid || getAccountId() !== uid) throw Object.assign(new Error('Account changed.'), { status: 401 });
    };
    check();
    const value = await request(path, { ...options, accountId: uid, beforeSend: check });
    check();
    return value;
  }

  function pathFor(id) {
    if (typeof id !== 'string' || !uuid.test(id)) throw new Error('Invalid learning session.');
    return '/sessions/' + id;
  }

  return {
    async source(uid, id, workspaceId) {
      const record = await call(uid, pathFor(id));
      if (record?.version !== 1 || record.uid !== uid || record.sessionId !== id || record.workspaceId !== workspaceId) {
        throw Object.assign(new Error('This session is unavailable in this workspace.'), { status: 403 });
      }
      const fields = ['conceptId', 'provider', 'sourceId', 'sourceVersion'];
      if (!fields.every(key => typeof record.concept?.[key] === 'string' && record.concept[key].trim() && record.concept[key].length <= 256)) {
        throw new Error('The saved source could not be verified.');
      }
      const { conceptId, provider, sourceId, sourceVersion } = record.concept;
      return { conceptId, provider, sourceId, sourceVersion };
    },

    async read(uid, id) {
      const value = await call(uid, pathFor(id));
      const reference = text => typeof text === 'string' && text.length > 0 && text.length <= 256;
      if (value?.version !== 1 || value.uid !== uid || value.sessionId !== id ||
        !['active', 'cancelled', 'completed'].includes(value.status) || !Number.isSafeInteger(value.revision) || value.revision < 0 ||
        !reference(value.workspaceId) || !reference(value.concept?.sourceVersion) || !reference(value.concept?.criteriaVersion)) {
        throw new Error('The current learning session could not be confirmed.');
      }
      return {
        status: value.status, expectedRevision: value.revision, workspaceId: value.workspaceId,
        sourceVersion: value.concept.sourceVersion, criteriaVersion: value.concept.criteriaVersion,
      };
    },

    async close(uid, id, revision, commandId) {
      const { expectedRevision, workspaceId, sourceVersion, criteriaVersion } = revision;
      const value = await call(uid, pathFor(id) + '/cancel', {
        method: 'POST', body: { version: 1, commandId, expectedRevision, workspaceId, sourceVersion, criteriaVersion },
      });
      if (value?.version !== 1 || value.uid !== uid || value.sessionId !== id || value.status !== 'cancelled' ||
        value.revision !== expectedRevision || value.workspaceId !== workspaceId ||
        value.concept?.sourceVersion !== sourceVersion || value.concept?.criteriaVersion !== criteriaVersion) {
        throw new Error('The server did not confirm this session was closed.');
      }
    },
  };
}
