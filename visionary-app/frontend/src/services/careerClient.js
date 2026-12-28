import { createAuthTransport } from '../api/firebase/authTransport.js';
import { guideClient } from './guideClient.js';

const request = createAuthTransport({ basePath: '/api' });
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const project = /^prj_[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const hex = /^[a-f0-9]{64}$/;
const date = value => typeof value === 'string' && Number.isFinite(Date.parse(value));
const savedTime = value => date(value) && new Date(value).toISOString() === value;
const revision = (value, minimum = 1) => Number.isSafeInteger(value) && value >= minimum && value <= 2147483647;
const text = (value, limit, min = 0) => typeof value === 'string' && value.length >= min && value.length <= limit;
const unconfirmed = () => Object.assign(Error('Your career record could not be confirmed.'), { status: 503 });
const unavailable = () => Object.assign(Error('This career record is unavailable.'), { status: 404 });
const validId = id => {
  if (typeof id !== 'string' || !uuid.test(id)) throw unavailable();
  return id;
};
const validProject = id => typeof id === 'string' && project.test(id);
const validPin = value => validProject(value?.projectId) && revision(value.revision);
const catalogueNode = value => typeof value === 'string' && /^[a-zA-Z0-9_:.~-]{1,600}$/.test(value);
const catalogueEdition = value => typeof value === 'string' && hex.test(value);
const trackPin = value => catalogueNode(value?.id) && catalogueEdition(value.edition) &&
  text(value.category, 200, 1) && text(value.subcategory, 500, 1) && text(value.title, 500, 1);
const wire = params => new URLSearchParams(Object.entries(params).filter(([, value]) => value !== undefined && value !== null && value !== ''));
const withQuery = (path, params) => {
  const query = wire(params);
  return path + (query.size ? '?' + query : '');
};
export const careerSteps = ['direction', 'evidence', 'review', 'portfolio'];
export const careerURL = (id, step, path = '/dashboard/career') => withQuery(path, { goal: id, step });
export const careerDirectionURL = (path, direction, directionAfter) => withQuery(path, { direction, directionAfter });
export const portfolioURL = id => '/dashboard/portfolio/' + validId(id);
export const careerScope = (uid, workspaceId, teaching = false) => ['account', uid, teaching ? 'teacher-growth' : 'career', workspaceId];
export const careerKey = (uid, workspaceId, goal, step, page, teaching = false, direction = null, directionAfter = null) =>
  [...careerScope(uid, workspaceId, teaching), goal, step, page, ...(direction || directionAfter ? ['earlier', direction, directionAfter] : [])];
export const portfolioKey = (uid, id) => ['account', uid, 'portfolio', id];
export const careerAccessLost = failure => [400, 401, 403, 404, 409].includes(failure?.status);
export const careerSelection = search => {
  const step = search.get('step');
  return { goal: search.get('goal'), step: careerSteps.includes(step) ? step : null, page: search.get('after'),
    direction: search.get('direction'), directionAfter: search.get('directionAfter') };
};
const knownId = value => typeof value === 'string' && uuid.test(value);
const optionalId = value => value === null || knownId(value);
const source = value => value?.kind === 'project' ? validProject(value.id) && revision(value.revision)
  : value?.kind === 'lesson' && knownId(value.id);
const counter = value => date(value?.updatedAt) && knownId(value.id) && text(value.title, 180, 1) &&
  text(value.category, 100, 1) && text(value.skill, 160, 1) && careerSteps.includes(value.step);
const goal = value => knownId(value?.id) && revision(value.revision) && date(value.updatedAt) &&
  counter({ ...value.data, id: value.id, updatedAt: value.updatedAt }) &&
  text(value.data.outcome, 6000) && text(value.data.evidence?.note, 6000) &&
  (value.data.evidence.source === null || source(value.data.evidence.source)) &&
  (value.data.portfolio === null || validPin(value.data.portfolio)) && text(value.data.recipient, 254) &&
  (value.data.track == null || trackPin(value.data.track));
const earlierText = value => date(value?.savedAt) && text(value.title, 160) && text(value.outcome, 6000) &&
  (value.conceptId === undefined || text(value.conceptId, 256, 1));
const directionView = value => knownId(value?.id) && revision(value.revision) && date(value.updatedAt) &&
  (value.goalId === null || value.goalId === value.id) &&
  text(value.original?.id, 180, 1) && earlierText(value.original.draft) && (value.original.base === null || earlierText(value.original.base)) &&
  text(value.data?.title, 180) && text(value.data.outcome, 6000) && text(value.data.category, 100) &&
  text(value.data.skill, 160) && (value.data.track == null || trackPin(value.data.track));
const directionPage = value => Array.isArray(value?.items) && value.items.length <= 20 &&
  value.items.every(item => knownId(item?.id) && text(item.title, 180) && date(item.updatedAt)) &&
  optionalId(value.next) && (value.selected === null || directionView(value.selected));
const evidence = value => knownId(value?.id) && ['project','lesson'].includes(value.kind) &&
  (value.kind === 'project' ? validProject(value.sourceId) && revision(Number(value.sourceRevision)) : knownId(value.sourceId)) &&
  text(value.sourceRevision, 256, 1) && text(value.title, 300, 1) && text(value.note, 6000) && date(value.createdAt);
const share = value => knownId(value?.id) && validPin(value) && text(value.title, 180, 1) &&
  date(value.createdAt) && (value.revokedAt === null || date(value.revokedAt));
function ownerShare({ id, projectId, revision, title, createdAt, revokedAt, recipientName, recipientUid }) {
  const name = !revokedAt && text(recipientName, 120, 1) ? recipientName.trim() : '';
  return { id, projectId, revision, title, createdAt, revokedAt,
    recipientName: name && name !== recipientUid && !/[@\p{Cc}\p{Bidi_Control}]/u.test(name) ? name : null };
}
const snapshot = value => text(value?.title, 180, 1) && text(value.body, 65536) && date(value.savedAt) &&
  Array.isArray(value.files) && value.files.length <= 64 && value.files.every(file =>
    text(file?.path, 220, 1) && text(file.text, 8192)) && new Set(value.files.map(file => file.path)).size === value.files.length;
const checkedPin = value => validPin(value) && typeof value.digest === 'string' && hex.test(value.digest) && snapshot(value.snapshot);

function accountTransport(uid, currentAccount, transport) {
  const guard = () => { if (!uid || currentAccount() !== uid) throw unavailable(); };
  return async (path, signal, body) => {
    guard();
    const reply = await transport(path, { accountId: uid, signal, beforeSend: guard, ...(body !== undefined && { method: 'POST', body }) });
    signal?.throwIfAborted();
    guard();
    if (reply?.version !== 1 || reply.uid !== uid) throw unconfirmed();
    return reply;
  };
}

export function careerClient(uid, workspaceId, currentAccount, transport = request, teaching = false) {
  const send = accountTransport(uid, currentAccount, transport);
  const base = '/workspaces/' + encodeURIComponent(workspaceId) + '/career';
  async function scoped(path, signal, body) {
    const goalKind = teaching ? 'teaching' : undefined;
    const result = await send(base + path, signal, body && goalKind ? { ...body, goalKind } : body);
    if (result.workspaceId !== workspaceId || result.goalKind !== goalKind) throw unconfirmed();
    return result;
  }
  async function save(path, body, id, signal) {
    const result = await scoped(path, signal, { version: 1, ...body });
    if (!knownId(result.id) || result.commandId !== body.commandId || (id !== undefined && result.id !== id) ||
        (body.expectedRevision !== undefined
          ? result.revision !== body.expectedRevision + 1 : result.revision !== undefined)) throw unconfirmed();
    return result;
  }
  const goalPath = id => '/goals/' + validId(id);
  async function page(path, id, check, signal) {
    const reply = await scoped(path, signal);
    if (reply.goalId !== id || !Array.isArray(reply.items) || reply.items.length > 20 ||
        !reply.items.every(check) || !optionalId(reply.next)) throw unconfirmed();
    return reply;
  }
  return {
    async goals(id, after, signal, { direction, directionAfter } = {}) {
      if (id != null) validId(id);
      if (direction != null) validId(direction);
      if (directionAfter != null) validId(directionAfter);
      const reply = await scoped(withQuery('/goals', { goal: id, after, direction, directionAfter }), signal);
      if (typeof reply.personal !== 'boolean' || (reply.mentoring !== undefined && typeof reply.mentoring !== 'boolean') || !Array.isArray(reply.items) || reply.items.length > 20 ||
          !reply.items.every(counter) || !optionalId(reply.next) || (reply.selected !== null && !goal(reply.selected)) ||
          (id && reply.selected?.id !== id) || (reply.trackCatalogue !== undefined && reply.trackCatalogue !== true) ||
          reply.directions != null && (!reply.personal || !directionPage(reply.directions)) ||
          direction && reply.directions?.selected?.id !== direction || directionAfter && !reply.directions) throw unconfirmed();
      return reply;
    },
    async tracks({ edition = null, categoryId = null, subcategoryId = null } = {}, signal) {
      const result = await scoped(withQuery('/tracks', { edition, categoryId, subcategoryId }), signal);
      const check = subcategoryId
        ? item => trackPin(item) && item.edition === result.edition
        : item => catalogueNode(item?.id) && text(item.name, categoryId ? 500 : 200, 1);
      if (result.categoryId !== categoryId || result.subcategoryId !== subcategoryId ||
          (edition ? result.edition !== edition : result.edition !== null && !catalogueEdition(result.edition)) ||
          !Array.isArray(result.items) || result.items.length > (subcategoryId ? 200 : categoryId ? 50 : 100) ||
          (result.edition === null && result.items.length) || !result.items.every(check)) throw unconfirmed();
      return result;
    },
    saveGoal: (command, signal) => save('/goals', command, command.id, signal),
    saveDirection: (id, command, signal) => save('/directions/' + validId(id), command, id, signal),
    createGoalFromDirection: (id, command, signal) => save('/directions/' + validId(id) + '/goal', command, id, signal),
    async openMentoring(goalId, command, signal) {
      const reply = await scoped(goalPath(goalId) + '/mentoring', signal, { version: 1, ...command });
      if (!knownId(reply.id) || reply.commandId !== command.commandId) throw unconfirmed();
      const guide = guideClient(uid, workspaceId, currentAccount, (path, options) => transport('/workspaces' + path, options));
      const confirmed = await guide.detail(reply.id, signal);
      if (confirmed.context?.kind !== 'career' || confirmed.context.id !== goalId) throw unconfirmed();
      if (confirmed.conversation.archivedAt || confirmed.context.state !== 'ready') {
        throw Object.assign(Error('Open the current saved goal to continue.'), { status: 409 });
      }
      return confirmed.conversation.id;
    },
    evidence: (id, after, signal) => page(withQuery(goalPath(id) + '/evidence', { after }), id, evidence, signal),
    addEvidence: (id, command, signal) => save(goalPath(id) + '/evidence', command, undefined, signal),
    async review(id, signal) {
      const reply = await scoped(withQuery('/self-reviews', { goal: validId(id) }), signal);
      if (reply.goalId !== id || !revision(reply.draft?.revision, 0) || !text(reply.draft.body, 12000) ||
          (reply.draft.revision === 0 ? reply.draft.updatedAt !== null : !date(reply.draft.updatedAt))) throw unconfirmed();
      const { revision: number, body, updatedAt } = reply.draft;
      if (teaching || reply.canSaveVersions !== true) return { revision: number, body, updatedAt };
      const latest = reply.latestVersionRevision;
      if (latest !== null && (!revision(latest) || latest > number)) throw unconfirmed();
      return { revision: number, body, updatedAt, canSaveVersions: true, latestVersionRevision: latest };
    },
    saveReview: (command, signal) => save('/self-reviews', command, command.goalId, signal),
    async saveReviewVersion(id, expectedRevision, signal) {
      if (teaching || !revision(expectedRevision)) throw unavailable();
      const reply = await scoped('/self-reviews/versions', signal, { version: 1, goalId: validId(id), expectedRevision });
      if (reply.goalId !== id || reply.revision !== expectedRevision || !savedTime(reply.savedAt)) throw unconfirmed();
      return { revision: reply.revision, savedAt: reply.savedAt };
    },
    async reviewVersions(id, before = null, signal) {
      if (teaching || (before !== null && !revision(before))) throw unavailable();
      const reply = await scoped(withQuery('/self-reviews/versions', { goal: validId(id), before }), signal);
      if (reply.goalId !== id || !Array.isArray(reply.items) || reply.items.length > 10) throw unconfirmed();
      let upper = before ?? Infinity;
      const items = reply.items.map(row => {
        if (!revision(row?.revision) || row.revision >= upper || !text(row.body, 12000) || !row.body.trim() ||
            !savedTime(row.savedAt)) throw unconfirmed();
        upper = row.revision;
        return { revision: row.revision, body: row.body, savedAt: row.savedAt };
      });
      if (reply.next !== null && (!revision(reply.next, 2) || reply.next !== items.at(-1)?.revision)) throw unconfirmed();
      return { items, next: reply.next };
    },
    async sources(cursors, signal) {
      const reply = await scoped(withQuery('/sources', cursors), signal);
      if (!Array.isArray(reply.projects) || reply.projects.length > 20 || reply.projects.some(item =>
        !validProject(item?.id) || !text(item.title, 180, 1) || !revision(item.revision, 0)) ||
        !Array.isArray(reply.lessons) || reply.lessons.length > 20 || reply.lessons.some(item =>
          !knownId(item?.id) || !text(item.title, 300, 1)) ||
        (reply.nextProject !== null && !validProject(reply.nextProject)) || !optionalId(reply.nextLesson)) throw unconfirmed();
      return reply;
    },
    async revisions(projectId, after, signal) {
      if (!validProject(projectId)) throw unavailable();
      const reply = await scoped(withQuery('/sources/revisions', { project: projectId, after }), signal);
      if (reply.projectId !== projectId || !text(reply.title, 180, 1) || !Array.isArray(reply.items) || reply.items.length > 20 ||
          !reply.items.every(item => revision(item?.revision) && date(item?.savedAt)) ||
          (reply.next !== null && !revision(reply.next))) throw unconfirmed();
      return reply;
    },
    async preview(pin, signal) {
      if (!validPin(pin)) throw unavailable();
      const reply = await scoped(withQuery('/portfolio/preview', { project: pin.projectId, revision: pin.revision }), signal);
      if (!checkedPin(reply) || reply.projectId !== pin.projectId || reply.revision !== pin.revision) throw unconfirmed();
      return reply;
    },
    async shares(id, after, signal) {
      const path = withQuery('/portfolio/shares', { goal: validId(id), after });
      const result = await page(path, id, share, signal);
      return { ...result, items: result.items.map(ownerShare) };
    },
    share: (command, signal) => save('/portfolio/shares', command, undefined, signal),
    revoke: (id, command, signal) => save('/portfolio/shares/' + validId(id) + '/revoke', command, id, signal),
  };
}

export async function readPortfolio(uid, id, currentAccount, transport = request, signal) {
  const result = await accountTransport(uid, currentAccount, transport)('/portfolio/shares/' + validId(id), signal);
  if (result.id !== id || !checkedPin(result)) throw unconfirmed();
  return result;
}

export async function loadCareerPage(client, selection, signal) {
  const { direction, directionAfter } = selection;
  const goals = await client.goals(selection.goal, selection.page, signal, { direction, directionAfter });
  const catalogue = goals.trackCatalogue ? await client.tracks({}, signal).catch(() => {
    signal?.throwIfAborted();
    return null;
  }) : undefined;
  const current = goals.selected;
  if (!current || direction) return { goals, catalogue, step: 'direction' };
  const step = selection.step ?? current.data.step;
  let panel = null;
  if (step === 'evidence') {
    const [history, sources] = await Promise.all([client.evidence(current.id, null, signal), client.sources({}, signal)]);
    panel = { history, sources };
  }
  if (step === 'review') panel = { draft: await client.review(current.id, signal) };
  if (step === 'portfolio') {
    const [shares, sources] = await Promise.all([client.shares(current.id, null, signal), client.sources({}, signal)]);
    panel = { shares, sources };
  }
  return { goals, catalogue, step, panel };
}
