import { createAuthTransport } from '../api/firebase/authTransport.js';

const request = createAuthTransport({ basePath: '/api/account/learning' });
const sessionReference = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const workspaceReference = /^[A-Za-z0-9:._-]{1,128}$/;
export const learningViews = ['explain', 'check', 'practice', 'build', 'review'];
const phases = ['explain', 'check', 'check_passed', 'review_suggested'];
const revision = value => Number.isSafeInteger(value) && value >= 0;
const unconfirmed = () => Object.assign(new Error('Your saved place could not be confirmed.'), { status: 503 });
const boundedText = (value, maximum) => typeof value === 'string' && value.trim() && value.length <= maximum;
export const sameAnswerDraft = (left, right) => left?.checkId === right?.checkId && left?.selection === right?.selection;
export const sameRepresentation = (left, right) => left?.mode === right?.mode && left?.size === right?.size &&
  left?.rotation === right?.rotation && left?.point === right?.point;
const integer = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;
const validRepresentation = value => value && (value.mode === 'model' || value.mode === 'text') &&
  integer(value.size, 1, 8) && integer(value.rotation, 0, 360) &&
  (value.point === undefined || integer(value.point, 0, 16));
const confirmedAssessment = (assessment, phase) =>
  sessionReference.test(assessment?.id ?? '') && boundedText(assessment?.checkId, 256) &&
  ['explain', 'check_passed', 'review_suggested'].includes(phase) && assessment.passed === (phase === 'check_passed');

function confirmedView(value, { accountId, workspaceId, sessionId }) {
  const { session, resume, effectiveStep, question, lastAssessment } = value || {};
  if (value?.version !== 1 || session?.version !== 1 || session.uid !== accountId || session.workspaceId !== workspaceId ||
      session.sessionId !== sessionId || !['active', 'cancelled'].includes(session.status) || !revision(session.revision) ||
      !phases.includes(session.phase) || !learningViews.includes(effectiveStep) ||
      typeof session.concept?.conceptId !== 'string' || !session.concept.conceptId ||
      typeof session.concept.sourceVersion !== 'string' || !session.concept.sourceVersion ||
      typeof session.concept.criteriaVersion !== 'string' || !session.concept.criteriaVersion) throw unconfirmed();
  if (JSON.stringify(value).includes('"answerIndex"')) throw unconfirmed();
  if (resume !== null && (resume?.version !== 1 || !revision(resume.revision) || resume.revision < 1 ||
      !revision(resume.teachingRevision) || resume.teachingRevision > session.revision || !learningViews.includes(resume.step) ||
      resume.position?.anchor !== 'lesson-view' || !Number.isInteger(resume.position.offset) ||
      resume.position.offset < 0 || resume.position.offset > 100_000 || !Number.isFinite(Date.parse(resume.updatedAt)) ||
      resume.teachingRevision === session.revision && resume.step !== effectiveStep)) throw unconfirmed();
  if (question !== undefined && (!question || session.status !== 'active' || session.phase !== 'check' ||
      !boundedText(question.checkId, 256) || !boundedText(question.prompt, 512) ||
      !Array.isArray(question.options) || question.options.length < 2 || question.options.length > 8 ||
      question.options.some(option => !boundedText(option, 256)))) throw unconfirmed();
  const draft = resume?.answerDraft;
  if (draft !== undefined && (!draft || !question || draft.checkId !== question.checkId || !Number.isInteger(draft.selection) ||
      draft.selection < 0 || draft.selection >= question.options.length || resume.teachingRevision !== session.revision)) throw unconfirmed();
  if (lastAssessment !== undefined && (session.status !== 'active' || !confirmedAssessment(lastAssessment, session.phase))) throw unconfirmed();
  const representation = resume?.representation;
  const representationOpen = resume?.position.representationOpen;
  const { authoredExample } = session;
  if (representation !== undefined && !validRepresentation(representation) ||
      representationOpen !== undefined && typeof representationOpen !== 'boolean') throw unconfirmed();
  if (authoredExample !== undefined && !['fractions', 'cube'].includes(authoredExample) ||
      !authoredExample && (representation !== undefined || representationOpen !== undefined) ||
      authoredExample === 'cube' && representation?.point !== undefined ||
      authoredExample === 'fractions' && representation &&
        ((representation.point ?? 0) > 8 || representation.size !== 3 || representation.rotation !== 25)) throw unconfirmed();
  return {
    session: { id: sessionId, concept: session.concept.conceptId, phase: session.phase, revision: session.revision,
      status: session.status, sourceVersion: session.concept.sourceVersion, criteriaVersion: session.concept.criteriaVersion,
      provider: session.concept.provider, sourceId: session.concept.sourceId, authoredExample },
    resume: resume && { revision: resume.revision, teachingRevision: resume.teachingRevision, step: resume.step,
      offset: resume.position.offset, updatedAt: resume.updatedAt,
      ...(representationOpen === undefined ? {} : { representationOpen }),
      ...(representation ? { representation: { mode: representation.mode, size: representation.size, rotation: representation.rotation,
        ...(representation.point === undefined ? {} : { point: representation.point }) } } : {}),
      ...(draft ? { answerDraft: { checkId: draft.checkId, selection: draft.selection } } : {}) },
    effectiveStep,
    ...(question ? { question: { checkId: question.checkId, prompt: question.prompt, options: question.options } } : {}),
    ...(lastAssessment ? { lastAssessment: { id: lastAssessment.id, checkId: lastAssessment.checkId, passed: lastAssessment.passed } } : {}),
  };
}

export function learningResumeClient(scope, currentAccount, transport = request) {
  const { accountId, workspaceId, sessionId } = scope;
  function guard() {
    if (!accountId || currentAccount() !== accountId) {
      throw Object.assign(new Error('The signed-in account changed.'), { status: 401 });
    }
    if (!sessionReference.test(sessionId) || !workspaceReference.test(workspaceId)) {
      throw Object.assign(new Error('This lesson is unavailable.'), { status: 404 });
    }
  }

  async function send(suffix, options) {
    guard();
    const response = await transport('/sessions/' + sessionId + '/resume' + suffix, {
      ...options, accountId, beforeSend: guard,
    });
    guard();
    return response;
  }

  return {
    async read(signal) {
      return confirmedView(await send('?' + new URLSearchParams({ workspaceId }), { signal }), scope);
    },
    async save(command, signal) {
      const reply = confirmedView(await send('/checkpoints', { method: 'POST', body: command, signal }), scope);
      const saved = reply.resume;
      if (!saved || saved.revision !== command.expectedRevision + 1 || saved.teachingRevision !== command.expectedTeachingRevision ||
          saved.step !== command.step || saved.offset !== command.position.offset ||
          command.position.representationOpen !== undefined && saved.representationOpen !== command.position.representationOpen ||
          command.representation !== undefined && !sameRepresentation(saved.representation, command.representation) ||
          command.answerDraft !== undefined && !sameAnswerDraft(saved.answerDraft, command.answerDraft) ||
          reply.session.sourceVersion !== command.sourceVersion || reply.session.criteriaVersion !== command.criteriaVersion) {
        throw unconfirmed();
      }
      return reply;
    },
    async assess(command, signal) {
      const reply = await send('/assessments', { method: 'POST', body: command, signal });
      const result = reply?.receipt;
      if (reply?.version !== 1 || reply.uid !== accountId || reply.workspaceId !== workspaceId || reply.sessionId !== sessionId ||
          reply.status !== 'active' || reply.revision !== command.expectedRevision + 1 ||
          reply.concept?.sourceVersion !== command.sourceVersion || reply.concept?.criteriaVersion !== command.criteriaVersion ||
          !confirmedAssessment(result, reply.phase) || result.id !== command.commandId || result.checkId !== command.checkId ||
          JSON.stringify(reply).includes('"answerIndex"')) throw unconfirmed();
      return { id: result.id, passed: result.passed, revision: reply.revision };
    },
  };
}
