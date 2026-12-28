import { validRunId } from './projectRunClient.js';
import { validSourcePath, validSourceText, sourceSize, sourceFileLimit } from './projectSourceClient.js';

export const copilotPromptLimit = 4000;
const digest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const revision = (value, min = 0) => Number.isSafeInteger(value) && value >= min && value <= 2147483647;
const time = value => typeof value === 'string' && Number.isFinite(Date.parse(value));
const text = (value, limit) => typeof value === 'string' && sourceSize(value) <= limit && validSourceText(value);
const statuses = ['queued', 'running', 'ready', 'applied', 'failed', 'cancelled'];
const unconfirmed = () => Object.assign(new Error('Build Copilot could not be confirmed.'), { status: 503 });
export const activeCopilotRun = status => status === 'queued' || status === 'running';
export const copilotAddress = value => validRunId(value) ? value : null;

function prompt(value) {
  return text(value?.text, copilotPromptLimit) && revision(value.revision) &&
    (value.revision === 0 ? value.updatedAt === null && value.text === '' : time(value.updatedAt));
}

function summary(run) {
  return validRunId(run?.runId) && statuses.includes(run.status) && revision(run.revision, 1) && revision(run.projectRevision) &&
    (run.dismissed === undefined || (run.dismissed === true && run.status === 'cancelled')) &&
    time(run.createdAt) && time(run.updatedAt);
}

function plan(value) {
  return text(value?.summary, 800) && Array.isArray(value.steps) && value.steps.length >= 1 && value.steps.length <= 8 &&
    value.steps.every(step => text(step?.title, 180) && text(step.detail, 1000));
}

function confirmsRun(value, id = value?.runId) {
  if (!summary(value) || value.runId !== id || !digest(value.sourceDigest) || !text(value.prompt, copilotPromptLimit)) return false;
  const completed = ['ready', 'applied'].includes(value.status);
  const hasPlan = value.plan !== null;
  const changeText = item => item === null || text(item, sourceFileLimit);
  return (completed ? hasPlan && digest(value.proposalDigest) : value.proposalDigest === null) &&
    (value.status === 'applied' ? revision(value.appliedRevision, 1) : value.appliedRevision === null) &&
    (!hasPlan || (!value.dismissed && plan(value.plan))) && Array.isArray(value.changes) && value.changes.length <= 8 &&
    (hasPlan || !value.changes.length) && value.changes.every(change => validSourcePath(change?.path) &&
      change.before !== change.after && changeText(change.before) && changeText(change.after)) &&
    new Set(value.changes.map(change => change.path.toLowerCase())).size === value.changes.length;
}

export function projectCopilotClient(uid, workspaceId, projectPath, send) {
  const root = id => projectPath(id) + '/copilot';
  const owned = (reply, projectId) => reply?.version === 1 && reply.uid === uid && reply.workspaceId === workspaceId && reply.projectId === projectId;
  function runPath(projectId, runId) {
    if (!validRunId(runId)) throw Object.assign(new Error('Invalid Copilot run.'), { status: 404 });
    return root(projectId) + '/runs/' + runId;
  }
  return {
    async state(projectId, runId = null, signal) {
      const path = root(projectId) + '/runs' + (validRunId(runId) ? '?run=' + runId : '');
      const reply = await send(path, { signal });
      const source = reply?.source;
      if (!owned(reply, projectId) || !prompt(reply.prompt) || !digest(source?.digest) ||
          !revision(source.projectRevision) || !revision(source.baseRevision) || !revision(source.draftRevision) ||
          !(reply.adapterVersion === null || /^[a-zA-Z0-9._-]{1,100}$/.test(reply.adapterVersion ?? '')) ||
          !Array.isArray(reply.items) || reply.items.length > 12 || !reply.items.every(summary) ||
          !(reply.run === null ? runId === null : confirmsRun(reply.run, runId ?? reply.run.runId))) throw unconfirmed();
      return { prompt: reply.prompt, source, adapterVersion: reply.adapterVersion, items: reply.items, run: reply.run,
        canDismiss: reply.canDismiss === true };
    },
    async savePrompt(projectId, input) {
      const reply = await send(root(projectId) + '/prompt', { method: 'POST', body: { version: 1, ...input } });
      if (!owned(reply, projectId) || reply.commandId !== input.commandId || !prompt(reply.prompt) ||
          reply.prompt.revision !== input.expectedRevision + 1 || reply.prompt.text !== input.prompt) throw unconfirmed();
      return reply.prompt;
    },
    async start(projectId, input) {
      const reply = await send(root(projectId) + '/runs', { method: 'POST', body: { version: 1, ...input } });
      if (!owned(reply, projectId) || !confirmsRun(reply.run, input.runId) || reply.run.projectRevision !== input.projectRevision ||
          reply.run.sourceDigest !== input.manifestDigest || reply.run.prompt !== input.prompt) throw unconfirmed();
      return reply.run;
    },
    async read(projectId, runId, after, signal) {
      const reply = await send(runPath(projectId, runId) + '?after=' + after, { signal });
      if (!owned(reply, projectId) || reply.runId !== runId || !revision(reply.revision, after) ||
          !(reply.run === null ? reply.revision === after : confirmsRun(reply.run, runId) && reply.run.revision === reply.revision)) throw unconfirmed();
      return reply.run;
    },
    async cancel(projectId, runId) {
      const reply = await send(runPath(projectId, runId) + '/cancel', { method: 'POST' });
      if (!owned(reply, projectId) || !confirmsRun(reply.run, runId) || reply.run.status !== 'cancelled' || reply.run.dismissed) throw unconfirmed();
      return reply.run;
    },
    async reject(projectId, runId, { proposalDigest, revision: reviewed }) {
      if (!digest(proposalDigest) || !revision(reviewed, 1)) throw unconfirmed();
      const reply = await send(runPath(projectId, runId) + '/reject', { method: 'POST', body: { version: 1, proposalDigest } });
      if (!owned(reply, projectId) || reply.runId !== runId || reply.proposalDigest !== proposalDigest ||
          !revision(reply.revision) || reply.revision !== reviewed + 1 || reply.status !== 'cancelled' ||
          reply.dismissed !== true || typeof reply.replayed !== 'boolean' || Object.keys(reply).length !== 10) throw unconfirmed();
      return reply;
    },
    async apply(projectId, runId, input) {
      const reply = await send(runPath(projectId, runId) + '/apply', { method: 'POST', body: { version: 1, ...input } });
      if (!owned(reply, projectId) || reply.runId !== runId || reply.commandId !== input.commandId ||
          reply.proposalDigest !== input.proposalDigest || reply.revision !== input.expectedDraftRevision + 1 ||
          !digest(reply.manifestDigest) || typeof reply.replayed !== 'boolean') throw unconfirmed();
      return reply;
    },
  };
}
