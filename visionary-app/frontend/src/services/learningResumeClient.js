import { createAuthTransport } from '../api/firebase/authTransport.js';
import { confirmedTutor, intelligenceStatus } from './lessonTutorClient.js';
import { sameReadingAnchor, validReadingAnchor } from '../lib/lessonReadingPosition.js';

const request = createAuthTransport({ basePath: '/api/account/learning' });
const systemRequest = createAuthTransport({ basePath: '/api/system' });
const sessionReference = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const workspaceReference = /^[A-Za-z0-9:._-]{1,128}$/;
const topicReference = /^[A-Za-z0-9_:.~-]{1,600}$/;
const sha256 = /^[a-f0-9]{64}$/;
const maxPracticeQuestions = 8;
export const learningViews = ['explain', 'check', 'practice', 'build', 'review'];
const phases = ['explain', 'check', 'check_passed', 'review_suggested'];
const revision = value => Number.isSafeInteger(value) && value >= 0;
const unconfirmed = () => Object.assign(new Error('Your saved place could not be confirmed.'), { status: 503 });
const boundedText = (value, maximum) => typeof value === 'string' && value.trim() && value.length <= maximum;
const translatedText = value => value && ['en', 'hi', 'bn'].every(locale => boundedText(value[locale], 512)) &&
  Object.keys(value).length === 3;
export const sameAnswerDraft = (left, right) => left?.checkId === right?.checkId && left?.selection === right?.selection;
export const sameRepresentation = (left, right) => left?.mode === right?.mode && left?.size === right?.size &&
  left?.rotation === right?.rotation && left?.point === right?.point;
export const samePracticeProgress = (left, right) => (left?.round ?? 0) === (right?.round ?? 0) &&
  left?.selection === right?.selection && left?.passed === right?.passed;
const integer = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;
const validRepresentation = value => value && (value.mode === 'model' || value.mode === 'text') &&
  integer(value.size, 1, 8) && integer(value.rotation, 0, 360) &&
  (value.point === undefined || integer(value.point, 0, 16));
const confirmedAssessment = (assessment, phase) =>
  sessionReference.test(assessment?.id ?? '') && boundedText(assessment?.checkId, 256) &&
  ['explain', 'check_passed', 'review_suggested'].includes(phase) && assessment.passed === (phase === 'check_passed');

function confirmedPublishedLesson(material, session) {
  const pin = session.publishedTopic;
  if (material === undefined && pin === undefined) return undefined;
  const { source, trail, concepts, locale, study } = material ?? {};
  const reference = material?.pin;
  const texts = (list, limit) => Array.isArray(list) && list.length <= limit && list.every(value => boundedText(value, 240));
  let official;
  try { official = new URL(source?.officialUrl); } catch { throw unconfirmed(); }
  if (!pin || !reference || typeof pin.topicId !== 'string' || !topicReference.test(pin.topicId) ||
      !boundedText(pin.title, 240) || session.title !== pin.title || !sha256.test(pin.digest ?? '') ||
      !boundedText(pin.releaseId, 180) || reference.topicId !== pin.topicId || reference.releaseId !== pin.releaseId ||
      reference.title !== pin.title || reference.digest !== pin.digest ||
      session.concept.sourceId !== pin.releaseId || session.concept.sourceVersion !== pin.digest ||
      session.concept.criteriaVersion !== 'published-study-v1' || session.concept.conceptId !== 'published-topic:' + pin.digest ||
      official.protocol !== 'https:' || official.username || official.password || official.href.length > 2048 ||
      session.concept.provider !== source.provider || !boundedText(source.provider, 120) || !boundedText(source.version, 160) ||
      typeof source.verifiedOn !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(source.verifiedOn) ||
      !sha256.test(material.edition ?? '') || !/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(locale ?? '') ||
      !texts(trail, 3) || trail.length !== 3 || !texts(concepts, 12)) throw unconfirmed();
  if (study !== undefined && (!study || Object.keys(study).length !== 3 || !boundedText(study.sourceSection, 300) ||
      !Array.isArray(study.explanation) || !integer(study.explanation.length, 1, 8) ||
      !study.explanation.every(paragraph => boundedText(paragraph, 1000)) ||
      !integer(study.practiceTotal, 1, maxPracticeQuestions))) throw unconfirmed();
  return { topicId: pin.topicId, title: pin.title, locale, trail, concepts,
    ...(study && { study: { sourceSection: study.sourceSection, explanation: study.explanation, practiceTotal: study.practiceTotal } }),
    source: { provider: source.provider, officialUrl: official.href, version: source.version, verifiedOn: source.verifiedOn } };
}

function confirmedPractice(practice, retained, authoredExample, publishedTotal, { status, phase }, evidence) {
  const published = publishedTotal !== undefined;
  const eligible = status === 'active' && (Boolean(authoredExample) || published && ['check_passed', 'review_suggested'].includes(phase));
  if (practice === undefined) {
    if (evidence !== undefined || status === 'active' && (retained !== undefined || published && eligible)) throw unconfirmed();
    return undefined;
  }
  if (!eligible || !practice || practice.total !== (published ? publishedTotal : 2) ||
      !integer(practice.round, 0, practice.total) ||
      Object.keys(practice).some(key => !['round', 'total', 'selection', 'passed', 'question', 'explanation', 'guidance'].includes(key)) ||
      !samePracticeProgress(practice, retained ?? { round: 0 })) throw unconfirmed();
  const { round, total, selection, passed, question, explanation, guidance } = practice;
  if (passed === undefined ? explanation !== undefined : published ? !boundedText(explanation, 1000) : !translatedText(explanation)) throw unconfirmed();
  if (round === total ? question !== null || selection !== undefined || passed !== undefined
    : !question || !(published ? boundedText(question.prompt, 512) : translatedText(question.prompt)) || Object.keys(question).length !== 2 ||
      !Array.isArray(question.options) || !integer(question.options.length, published ? 2 : 3, published ? 8 : 3) ||
      question.options.some(option => !boundedText(option, 256)) ||
      (selection !== undefined && !integer(selection, 0, question.options.length - 1)) ||
      (passed !== undefined && (typeof passed !== 'boolean' || selection === undefined))) throw unconfirmed();
  if (guidance !== undefined && (!published || !question || !guidance || Object.keys(guidance).length !== 2 ||
      !Array.isArray(guidance.steps) || guidance.steps.length > 3 || !guidance.steps.every(step => boundedText(step, 360)) ||
      typeof guidance.more !== 'boolean' || guidance.more && (passed !== undefined || guidance.steps.length === 3))) throw unconfirmed();
  if (evidence !== undefined && (!published || !Array.isArray(evidence) || evidence.length !== round + Number(passed !== undefined) ||
      evidence.some(row => !row || Object.keys(row).length !== 3 || !/^[a-z0-9][a-z0-9-]{0,79}$/.test(row.questionId) ||
        typeof row.passed !== 'boolean' || typeof row.assessedAt !== 'string' || !Number.isFinite(Date.parse(row.assessedAt))) ||
      new Set(evidence.map(row => row.questionId)).size !== evidence.length ||
      passed !== undefined && evidence.at(-1)?.passed !== passed)) throw unconfirmed();
  return { round, total, selection, passed, question, explanation, ...(guidance && { guidance }), ...(evidence && { evidence }) };
}

function validEarlierQuestion(question) {
  return boundedText(question?.id, 180) && boundedText(question?.prompt, 512) &&
    Array.isArray(question?.options) && question.options.length >= 2 && question.options.length <= 8 &&
    question.options.every(option => boundedText(option, 240));
}

function validEarlierAttempts(attempts) {
  return Array.isArray(attempts) && attempts.length > 0 && attempts.length <= 100 && attempts.every(attempt =>
    ['check', 'practice'].includes(attempt?.kind) && Number.isFinite(Date.parse(attempt.at)) &&
    (attempt.locale === undefined || ['en', 'hi', 'bn'].includes(attempt.locale)) &&
    validEarlierQuestion(attempt.question) && integer(attempt.selection, 0, attempt.question.options.length - 1));
}

function confirmedView(value, { accountId, workspaceId, sessionId }) {
  const { session, resume, effectiveStep, question, lastAssessment, imported, attachment, classroom } = value || {};
  if (value?.version !== 1 || session?.version !== 1 || session.uid !== accountId || session.workspaceId !== workspaceId ||
      session.sessionId !== sessionId || !['active', 'cancelled', 'completed'].includes(session.status) || !revision(session.revision) ||
      !phases.includes(session.phase) || !learningViews.includes(effectiveStep) ||
      typeof session.concept?.conceptId !== 'string' || !session.concept.conceptId ||
      typeof session.concept.sourceVersion !== 'string' || !session.concept.sourceVersion ||
      typeof session.concept.criteriaVersion !== 'string' || !session.concept.criteriaVersion) throw unconfirmed();
  if (JSON.stringify(value).includes('"answerIndex"')) throw unconfirmed();
  if ((session.status === 'completed') !== (imported?.stage === 'completed')) throw unconfirmed();
  if (resume !== null && (resume?.version !== 1 || !revision(resume.revision) || resume.revision < 1 ||
      !revision(resume.teachingRevision) || resume.teachingRevision > session.revision || !learningViews.includes(resume.step) ||
      resume.position?.anchor !== 'lesson-view' || !Number.isInteger(resume.position.offset) ||
      resume.position.offset < 0 || resume.position.offset > 100_000 || !Number.isFinite(Date.parse(resume.updatedAt)) ||
      resume.teachingRevision === session.revision && resume.step !== effectiveStep)) throw unconfirmed();
  if (imported !== undefined && (!imported || !/^sha256:[a-f0-9]{64}$/.test(imported.fingerprint) ||
      !boundedText(imported.title, 160) || session.title !== imported.title || session.phase !== 'explain' || session.revision !== 0 ||
      session.concept.conceptId !== 'device-transfer:' + sessionId || session.concept.sourceVersion !== 'device-transfer-v1' ||
      session.concept.criteriaVersion !== 'unassessed' || session.authoredExample || lastAssessment || !resume ||
      !['explain', 'check', 'practice', 'build', 'completed'].includes(imported.stage) ||
      !['en', 'hi', 'bn'].includes(imported.locale) || !integer(imported.practiceRound, 0, 99) ||
      !Number.isFinite(Date.parse(imported.savedAt)) || (imported.explanation !== undefined && !boundedText(imported.explanation, 1800)) ||
      (imported.source !== undefined && (!boundedText(imported.source?.provider, 160) || !boundedText(imported.source?.sourceId, 256) ||
        !boundedText(imported.source?.version, 160))))) throw unconfirmed();
  const earlierAttempts = (imported ?? attachment)?.earlierAttempts;
  if (earlierAttempts !== undefined && !validEarlierAttempts(earlierAttempts)) throw unconfirmed();
  if (classroom !== undefined && (!(imported || attachment) || typeof classroom?.id !== 'string' ||
      !sessionReference.test(classroom.id) || !boundedText(classroom.name, 100))) throw unconfirmed();
  if (imported?.originalSessionId !== undefined && (session.status !== 'completed' ||
      typeof imported.originalSessionId !== 'string' || !sessionReference.test(imported.originalSessionId) ||
      imported.originalSessionId === sessionId)) throw unconfirmed();
  if (attachment !== undefined && (!attachment || imported || !resume || !/^sha256:[a-f0-9]{64}$/.test(attachment.fingerprint) ||
      !boundedText(attachment.title, 160) || session.title !== attachment.title || !['en', 'hi', 'bn'].includes(attachment.locale) ||
      !Number.isFinite(Date.parse(attachment.savedAt)) ||
      attachment.explanation !== undefined && !boundedText(attachment.explanation, 1800))) throw unconfirmed();
  const practiceDraft = attachment?.practiceDraft;
  if (practiceDraft !== undefined && (!practiceDraft || !validEarlierQuestion(practiceDraft.question) ||
      practiceDraft.selection !== undefined && !integer(practiceDraft.selection, 0, practiceDraft.question.options.length - 1))) throw unconfirmed();
  if (question !== undefined && (!question || !imported && (session.status !== 'active' || session.phase !== 'check') ||
      !boundedText(question.checkId, 256) || !boundedText(question.prompt, 512) ||
      !Array.isArray(question.options) || question.options.length < 2 || question.options.length > 8 ||
      question.options.some(option => !boundedText(option, 256)))) throw unconfirmed();
  const draft = resume?.answerDraft;
  if (draft !== undefined && (!draft || !question || draft.checkId !== question.checkId || !Number.isInteger(draft.selection) ||
      draft.selection < 0 || draft.selection >= question.options.length || resume.teachingRevision !== session.revision)) throw unconfirmed();
  if (lastAssessment !== undefined && (session.status !== 'active' || !confirmedAssessment(lastAssessment, session.phase))) throw unconfirmed();
  const representation = resume?.representation;
  const representationOpen = resume?.position.representationOpen;
  const readingAnchor = resume?.position.readingAnchor;
  const disclosure = resume?.position.disclosure;
  const { authoredExample } = session;
  if (representation !== undefined && !validRepresentation(representation) ||
      representationOpen !== undefined && typeof representationOpen !== 'boolean') throw unconfirmed();
  if (authoredExample !== undefined && !['fractions', 'cube'].includes(authoredExample) ||
      !authoredExample && !imported && !attachment && (representation !== undefined || representationOpen !== undefined) ||
      authoredExample === 'cube' && representation?.point !== undefined ||
      authoredExample === 'fractions' && representation &&
        ((representation.point ?? 0) > 8 || representation.size !== 3 || representation.rotation !== 25)) throw unconfirmed();
  const publishedLesson = confirmedPublishedLesson(value.publishedLesson, session);
  if (readingAnchor !== undefined && !validReadingAnchor(readingAnchor) ||
      disclosure !== undefined && disclosure !== null &&
      !(disclosure === 'source-reading' && publishedLesson ||
        disclosure === 'saved-model' && (imported || attachment) && representation)) throw unconfirmed();
  const tutor = confirmedTutor(value.tutor, publishedLesson, session);
  const practice = confirmedPractice(value.practice, resume?.practice, authoredExample, publishedLesson?.study?.practiceTotal, session, value.practiceEvidence);
  const review = value.practiceReview;
  if (review !== undefined && (!publishedLesson || practice?.question !== null || !review || Object.keys(review).length !== 2 ||
      typeof review.due !== 'boolean' || typeof review.dueAt !== 'string' || !Number.isFinite(Date.parse(review.dueAt)))) throw unconfirmed();
  if (publishedLesson && session.phase === 'check' && session.status === 'active' &&
      (!publishedLesson.study || !question || question.checkId !== session.check?.checkId ||
        question.options.length !== session.check?.optionCount)) throw unconfirmed();
  if (lastAssessment?.feedback !== undefined && (!publishedLesson?.study || !boundedText(lastAssessment.feedback, 1000))) throw unconfirmed();
  return {
    session: { id: sessionId, concept: session.concept.conceptId, phase: session.phase, revision: session.revision,
      status: session.status, sourceVersion: session.concept.sourceVersion, criteriaVersion: session.concept.criteriaVersion,
      provider: session.concept.provider, sourceId: session.concept.sourceId, authoredExample },
    resume: resume && { revision: resume.revision, teachingRevision: resume.teachingRevision, step: resume.step,
      offset: resume.position.offset, updatedAt: resume.updatedAt,
      ...(representationOpen === undefined ? {} : { representationOpen }),
      ...(readingAnchor && { readingAnchor: { target: readingAnchor.target, progress: readingAnchor.progress } }),
      ...(disclosure === undefined ? {} : { disclosure }),
      ...(representation ? { representation: { mode: representation.mode, size: representation.size, rotation: representation.rotation,
        ...(representation.point === undefined ? {} : { point: representation.point }) } } : {}),
      ...(draft ? { answerDraft: { checkId: draft.checkId, selection: draft.selection } } : {}) },
    effectiveStep,
    ...(imported ? { imported: { fingerprint: imported.fingerprint, title: imported.title, stage: imported.stage,
      locale: imported.locale, practiceRound: imported.practiceRound, savedAt: imported.savedAt,
      explanation: imported.explanation, source: imported.source && { provider: imported.source.provider,
        sourceId: imported.source.sourceId, version: imported.source.version },
      ...(imported.originalSessionId && { originalSessionId: imported.originalSessionId }),
      ...(imported.earlierAttempts && { earlierAttempts: imported.earlierAttempts }) } } : {}),
    ...(attachment ? { attachment: { fingerprint: attachment.fingerprint, title: attachment.title,
      locale: attachment.locale, savedAt: attachment.savedAt, ...(attachment.explanation && { explanation: attachment.explanation }),
      ...(practiceDraft && { practiceDraft }), ...(attachment.earlierAttempts && { earlierAttempts: attachment.earlierAttempts }) } } : {}),
    ...(classroom && { classroom: { id: classroom.id, name: classroom.name } }),
    ...(practice ? { practice: { ...practice, ...(review && { review }) } } : {}),
    ...(publishedLesson ? { publishedLesson } : {}),
    ...(tutor ? { tutor } : {}),
    ...(question ? { question: { checkId: question.checkId, prompt: question.prompt, options: question.options } } : {}),
    ...(lastAssessment ? { lastAssessment: { id: lastAssessment.id, checkId: lastAssessment.checkId, passed: lastAssessment.passed,
      ...(lastAssessment.feedback && { feedback: lastAssessment.feedback }) } } : {}),
  };
}

export async function readLearningIntelligence(accountId, currentAccount, signal, transport = systemRequest) {
  const guard = () => {
    if (!accountId || currentAccount() !== accountId) throw Object.assign(new Error('The signed-in account changed.'), { status: 401 });
  };
  guard();
  const response = await transport('/intelligence/status', { accountId, signal, beforeSend: guard });
  guard();
  return intelligenceStatus(response);
}

export const publishedStudyPositionKey = (accountId, workspaceId, topicId, edition) =>
  ['account', accountId, 'published-study-position', workspaceId, topicId, edition];

function confirmedStudyStatus(value) {
  if (!learningViews.includes(value?.step) || ![null, 'finished', 'review_due'].includes(value.practice)) throw unconfirmed();
  return { step: value.step, practice: value.practice };
}

export function chapterStudyPage(children, afterTopic) {
  const pageSize = 20;
  const found = children.findIndex(item => item.id === afterTopic);
  const start = found >= 0 && found < children.length - 1 ? found + 1 : 0;
  return {
    items: children.slice(start, start + pageSize),
    afterTopic: start ? children[start - 1].id : null,
    previous: start ? children[start - pageSize - 1]?.id ?? null : undefined,
    next: start + pageSize < children.length ? children[start + pageSize - 1].id : null,
  };
}

export const chapterStudyPositionsKey = (accountId, workspaceId, chapterId, edition, afterTopic) =>
  ['account', accountId, 'chapter-study-positions', workspaceId, chapterId, edition, afterTopic];

export async function readChapterStudyPositions({ accountId, workspaceId, chapterId, edition, afterTopic }, currentAccount, signal, transport = request) {
  const guard = () => {
    if (!accountId || currentAccount() !== accountId) throw Object.assign(new Error('The signed-in account changed.'), { status: 401 });
  };
  guard();
  if (!workspaceReference.test(workspaceId) || !topicReference.test(chapterId) || !sha256.test(edition) ||
      afterTopic !== null && !topicReference.test(afterTopic)) throw unconfirmed();
  const params = new URLSearchParams({ workspaceId, chapterId, edition });
  if (afterTopic) params.set('afterTopic', afterTopic);
  const reply = await transport('/sessions/published/chapter-positions?' + params, { signal, accountId, beforeSend: guard });
  signal?.throwIfAborted();
  guard();
  if (reply?.version !== 1 || reply.uid !== accountId || reply.workspaceId !== workspaceId || reply.chapterId !== chapterId ||
      reply.edition !== edition || reply.afterTopic !== afterTopic || !Array.isArray(reply.topics) || reply.topics.length > 20 ||
      reply.nextAfter !== null && (!topicReference.test(reply.nextAfter) || reply.nextAfter !== reply.topics.at(-1)?.topicId)) throw unconfirmed();
  const seen = new Set();
  const topics = reply.topics.map(item => {
    const id = item?.topicId;
    if (typeof id !== 'string' || !topicReference.test(id) || id === afterTopic || seen.has(id)) throw unconfirmed();
    seen.add(id);
    return { topicId: id, saved: item.saved === null ? null : confirmedStudyStatus(item.saved) };
  });
  return { topics, nextAfter: reply.nextAfter };
}

export async function readPublishedStudyPosition({ accountId, workspaceId, topicId, edition }, currentAccount, signal, transport = request) {
  const guard = () => {
    if (!accountId || currentAccount() !== accountId) throw Object.assign(new Error('The signed-in account changed.'), { status: 401 });
  };
  guard();
  if (!workspaceReference.test(workspaceId) || !topicReference.test(topicId) || !sha256.test(edition)) throw unconfirmed();
  const params = new URLSearchParams({ workspaceId, topicId, edition });
  const reply = await transport('/sessions/published/position?' + params, { signal, accountId, beforeSend: guard });
  signal?.throwIfAborted();
  guard();
  if (reply?.version !== 1 || reply.uid !== accountId || reply.workspaceId !== workspaceId ||
      reply.topicId !== topicId || reply.edition !== edition) throw unconfirmed();
  const saved = reply.saved;
  if (saved === null) return { saved };
  if (typeof saved?.sessionId !== 'string' || !sessionReference.test(saved.sessionId)) throw unconfirmed();
  return { saved: { sessionId: saved.sessionId, ...confirmedStudyStatus(saved) } };
}

export async function openPublishedStudy({ accountId, workspaceId, topicId, edition, commandId }, currentAccount, signal, transport = request) {
  const guard = () => {
    if (!accountId || currentAccount() !== accountId) throw Object.assign(new Error('The signed-in account changed.'), { status: 401 });
  };
  guard();
  if (!workspaceReference.test(workspaceId) || !topicReference.test(topicId) || !sha256.test(edition) ||
      !sessionReference.test(commandId)) throw unconfirmed();
  const reply = await transport('/sessions/published', { method: 'POST', body: { version: 1, commandId, workspaceId, topicId, edition },
    signal, accountId, beforeSend: guard });
  guard();
  if (reply?.version !== 1 || reply.uid !== accountId || reply.workspaceId !== workspaceId || reply.status !== 'active' ||
      typeof reply.sessionId !== 'string' || !sessionReference.test(reply.sessionId) ||
      reply.publishedTopic?.topicId !== topicId || reply.concept?.sourceVersion !== reply.publishedTopic?.digest) throw unconfirmed();
  return reply.sessionId;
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
    async save(command, signal, guidance) {
      let response;
      if (guidance) {
        guard();
        if (!topicReference.test(guidance.topicId) || !['next', 'hint'].includes(guidance.operation)) throw unconfirmed();
        response = await transport('/practice/' + encodeURIComponent(guidance.topicId) + '/' + guidance.operation,
          { method: 'POST', body: { sessionId, checkpoint: command }, signal, accountId, beforeSend: guard });
        guard();
      } else {
        response = await send('/checkpoints', { method: 'POST', body: command, signal });
      }
      const reply = confirmedView(response, scope);
      if (guidance && (reply.publishedLesson?.topicId !== guidance.topicId ||
          guidance.operation === 'hint' && !reply.practice?.guidance?.steps.length)) throw unconfirmed();
      const saved = reply.resume;
      const openedCheck = Boolean(reply.publishedLesson?.study && command.step === 'check' && reply.question &&
        reply.session.revision === command.expectedTeachingRevision + 1);
      const teachingRevision = command.expectedTeachingRevision + Number(openedCheck);
      if (!saved || saved.revision !== command.expectedRevision + 1 || saved.teachingRevision !== teachingRevision ||
          reply.session.revision !== teachingRevision ||
          saved.step !== command.step || saved.offset !== command.position.offset ||
          !sameReadingAnchor(saved.readingAnchor, command.position.readingAnchor) ||
          command.position.disclosure !== undefined && saved.disclosure !== command.position.disclosure ||
          command.position.representationOpen !== undefined && saved.representationOpen !== command.position.representationOpen ||
          command.representation !== undefined && !sameRepresentation(saved.representation, command.representation) ||
          command.answerDraft !== undefined && !sameAnswerDraft(saved.answerDraft, command.answerDraft) ||
          reply.session.sourceVersion !== command.sourceVersion || reply.session.criteriaVersion !== command.criteriaVersion) {
        throw unconfirmed();
      }
      const practice = command.practice;
      if (practice) {
        const next = reply.practice;
        if (!next || (practice.kind === 'review' ? next.round !== 0 || next.selection !== undefined || next.passed !== undefined || next.review
          : practice.kind === 'next' ? next.round !== practice.round + 1 || next.selection !== undefined
          : next.round !== practice.round || next.selection !== (practice.selection ?? undefined) ||
            (practice.kind === 'submit') !== (typeof next.passed === 'boolean'))) throw unconfirmed();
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
    async tutor(command, signal) {
      guard();
      const kind = command.action.kind;
      const endpoint = kind === 'start' ? 'step-stream' : kind === 'position' ? 'tutor/position' : 'doubt';
      const reply = await transport('/sessions/' + sessionId + '/' + endpoint, {
        method: 'POST', body: command, accountId, signal, beforeSend: guard,
      });
      guard();
      if (reply?.version !== 1 || reply.uid !== accountId || reply.workspaceId !== workspaceId || reply.sessionId !== sessionId ||
          reply.commandId !== command.commandId || reply.revision !== command.expectedRevision + 1) throw unconfirmed();
      return reply.revision;
    },
  };
}
