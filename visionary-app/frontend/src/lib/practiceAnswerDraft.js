// Keep the wording the learner saw until they explicitly load the newer saved place.
const promptFor = (question, locale) => typeof question.prompt === 'string'
  ? question.prompt : question.prompt[locale] ?? question.prompt.en;

export function practiceAnswerDraft({ session, practice, resume, publishedLesson }, selection, locale) {
  if (selection === (practice.selection ?? null)) return null;
  const language = publishedLesson?.locale ?? locale;
  return {
    lessonId: session.id, sourceVersion: session.sourceVersion, teachingRevision: session.revision,
    resumeRevision: resume?.revision ?? 0, round: practice.round, selection, locale: language,
    question: { prompt: promptFor(practice.question, language), options: [...practice.question.options] },
  };
}

export function matchesPracticeDraft(draft, { session, practice, resume }) {
  const question = practice?.question;
  return Boolean(question && practice.passed === undefined && draft.round === practice.round &&
    draft.lessonId === session.id && draft.sourceVersion === session.sourceVersion &&
    draft.teachingRevision === session.revision && draft.resumeRevision === (resume?.revision ?? 0) &&
    draft.question.prompt === promptFor(question, draft.locale) &&
    draft.question.options.length === question.options.length &&
    draft.question.options.every((option, index) => option === question.options[index]));
}
