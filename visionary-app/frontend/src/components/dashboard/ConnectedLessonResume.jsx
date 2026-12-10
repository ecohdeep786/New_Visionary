import { useEffect, useRef, useState } from 'react';
import { onlineManager, useIsRestoring, useQueryClient } from '@tanstack/react-query';
import { useBlocker } from 'react-router-dom';
import { ArrowRight, Bookmark, BookOpen, ChevronDown, CloudOff, RotateCcw } from 'lucide-react';
import { lessonAccessLost, useLearningIntelligence, useLearningResume } from '@/hooks/useLearningResume';
import { useLessonTutor } from '@/hooks/useLessonTutor';
import { useAuth } from '@/lib/AuthContext';
import { useWorkspace } from '@/hooks/useWorkspace';
import { connectedSurfaceCopy } from '@/lib/connectedSurfaceCopy';
import { learningCatalogueCopy } from '@/lib/learningCatalogueCopy';
import { connectedReadState } from '@/lib/connectedReadState';
import { deviceTransferCopy } from '@/lib/deviceTransferCopy';
import { dateLocale } from '@/lib/datetime';
import { conceptLabel, lessonStepLabel, phaseDescription } from '@/lib/learningSessionPresentation';
import { sample } from '@/lib/authoredExamples';
import { measureLessonPosition, restoreLessonPosition, sameReadingAnchor } from '@/lib/lessonReadingPosition';
import { sameAnswerDraft, samePracticeProgress, sameRepresentation } from '@/services/learningResumeClient';
import { classroomLink } from '@/services/classroomClient';
import LearningRepresentation from '@/components/dashboard/LearningRepresentation';
import { LessonDoubt, LiveLessonTutor, TutorSaveNotice } from '@/components/dashboard/LessonTutor';
import LiveVoiceControls from '@/components/dashboard/LiveVoiceControls';
import ProductAction from '@/components/ui/ProductAction';
import ProductPanel from '@/components/ui/ProductPanel';
import ProductState from '@/components/ui/ProductState';
import RequestReference from '@/components/ui/RequestReference';

const lessonViews = [
  { id: 'explain', description: 'Explore the curriculum while live lesson content is being prepared.', to: '/dashboard/learn', action: 'Browse curriculum' },
  { id: 'check', description: 'New checks open when reviewed questions are available.' },
  { id: 'practice', description: 'Review the practice queue for this workspace.', to: '/dashboard/practice', action: 'Open practice' },
  { id: 'build', description: 'Put what you learn to work in a project.', to: '/dashboard/build', action: 'Open Build' },
  { id: 'review', description: 'Use your saved history to choose what to revisit.', to: '/dashboard/practice', action: 'Open practice' },
];

async function newestLessonRead(cache, queryKey, latest, signal) {
  await cache.cancelQueries({ queryKey, exact: true });
  if (signal.aborted) return null;
  const cachedError = cache.getQueryState(queryKey)?.error;
  if (lessonAccessLost(cachedError)) throw cachedError;
  const cached = cache.getQueryData(queryKey);
  const cachedRevision = cached?.resume?.revision ?? 0;
  const latestRevision = latest.resume?.revision ?? 0;
  const cachedPositionIsNewer = cached?.session.revision === latest.session.revision && latest.session.status === 'active' &&
    (cachedRevision > latestRevision || cachedRevision === latestRevision && (cached.tutor?.revision ?? 0) > (latest.tutor?.revision ?? 0));
  const cacheIsAhead = cached?.session.status === 'cancelled' || cached?.session.revision > latest.session.revision || cachedPositionIsNewer;
  return cacheIsAhead ? cached : latest;
}

function LessonSaveText({ text, labels, className = '', role }) {
  return <span className={'grid ' + className} role={role}>
    {[...new Set(labels)].map(label => <span key={label} aria-hidden="true" data-label={label}
      className="invisible col-start-1 row-start-1 before:content-[attr(data-label)]" />)}
    <span className="col-start-1 row-start-1">{text}</span>
  </span>;
}

function SaveLessonEdits({ dirty, state, ready, save }) {
  const blocker = useBlocker(({ currentLocation, nextLocation }) =>
    (dirty || state === 'saving') && (currentLocation.pathname !== nextLocation.pathname || currentLocation.search !== nextLocation.search));
  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    if (!ready || ['retry', 'conflict', 'unavailable'].includes(state)) blocker.reset();
    else if (!dirty && state !== 'saving') blocker.proceed();
    else if (dirty && state !== 'saving') void save();
  }, [blocker, dirty, ready, save, state]);
  useEffect(() => {
    if (!dirty && state !== 'saving') return;
    const guard = event => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', guard);
    const canSave = dirty && ready && ['idle', 'saved'].includes(state);
    const flush = () => { if (canSave) void save(); };
    const timer = canSave ? window.setTimeout(flush, 450) : undefined;
    const hide = () => { if (document.hidden) flush(); };
    document.addEventListener('visibilitychange', hide);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', hide);
      window.removeEventListener('beforeunload', guard);
    };
  }, [dirty, ready, save, state]);
  return null;
}

function PracticeHints({ guidance, disabled, runtime, notice, onReveal, sourceLocale, t }) {
  if (!guidance) return <p className="v-muted text-sm">{t('Reviewed hints are unavailable for this question.')}</p>;
  const { steps, more } = guidance;
  const canReveal = steps.length > 0 || runtime === 'ready';
  if (!steps.length && !more) return null;
  return <section data-lesson-anchor="lesson-hints" aria-labelledby="practice-hint-title" className="rounded-2xl border border-[var(--v-border)] p-4">
    <h4 id="practice-hint-title" className="font-medium">{t('Guided hints')}</h4>
    {steps.length > 0 && <ol className="mt-2 list-decimal space-y-2 pl-5 text-sm" lang={sourceLocale} aria-live="polite">
      {steps.map(step => <li key={step} className="break-words">{step}</li>)}
    </ol>}
    {more && <>
      <ProductAction className="mt-3" disabled={disabled || !canReveal} onClick={onReveal}>
        {t(steps.length ? 'Show next hint' : 'Show first hint')}
      </ProductAction>
      {!canReveal && <p className="v-muted mt-2 text-sm" role="status">{t(runtime
        ? 'Guided hints are unavailable while the practice runtime is disconnected.'
        : 'Checking guided hint availability…')}</p>}
      {notice && <p className="v-muted mt-2 text-sm" role="alert">{t('The hint could not be checked. Try again when connected.')}</p>}
    </>}
  </section>;
}

function LessonPractice({ practice, selection, disabled, locale, sourceLocale, runtime, notice, t, onSelect, onAction }) {
  const { round, total, question, passed, explanation, guidance, evidence, review } = practice;
  const summary = evidence?.length > 0 && <p className="v-muted text-sm">
    {t('{correct} of {answered} answers correct', { correct: evidence.filter(row => row.passed).length, answered: evidence.length })}
  </p>;
  if (!question) return <div className="mt-3 space-y-2">
    <p role="status">{t(sourceLocale ? 'Practice complete.' : 'Example practice complete.')}</p>{summary}
    {review?.due ? <ProductAction variant="primary" disabled={disabled} onClick={() => onAction({ kind: 'review', round })}>
      {t('Start review')}
    </ProductAction> : review && <p className="v-muted text-sm">{t('Next review on {date}', {
      date: new Intl.DateTimeFormat(dateLocale(locale), { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(review.dueAt)),
    })}</p>}
  </div>;
  const checked = typeof passed === 'boolean';
  const prompt = sourceLocale ? question.prompt : question.prompt[locale] ?? question.prompt.en;
  return <div className="mt-3 space-y-3">
    <p className="v-muted text-sm">{t('Question {number} of {total}', { number: round + 1, total })}</p>
    {summary}
    <fieldset data-lesson-anchor="lesson-question" className="min-w-0" disabled={disabled || checked}>
      <legend className="break-words font-medium" lang={sourceLocale}>{prompt}</legend>
      {question.options.map((option, index) => <label key={option} className="flex min-h-11 items-center gap-3 py-2 text-sm">
        <input type="radio" name="lesson-practice-choice" checked={selection === index} onChange={() => onSelect(index)} />
        <span className="min-w-0 break-words" lang={sourceLocale}>{option}</span>
      </label>)}
    </fieldset>
    {sourceLocale && (!checked || guidance?.steps.length > 0) && <PracticeHints guidance={guidance} sourceLocale={sourceLocale}
      disabled={disabled} runtime={runtime} notice={notice} t={t} onReveal={() => onAction({ kind: 'hint', round })} />}
    {checked ? <>
      <p role="status">{t(passed ? 'Correct. Your answer is saved.' : 'That answer was incorrect. Your answer is saved.')}</p>
      <p className="v-muted break-words" lang={sourceLocale}>{sourceLocale ? explanation : explanation[locale] ?? explanation.en}</p>
      <ProductAction variant="primary" disabled={disabled} onClick={() => onAction({ kind: 'next', round })}>
        {t(round + 1 === total ? 'Finish practice' : 'Next question')}
      </ProductAction>
    </> : <div className="flex flex-wrap gap-2">
      <ProductAction variant="primary" disabled={disabled || selection === null}
        onClick={() => onAction({ kind: 'submit', round, selection })}>{t('Check practice answer')}</ProductAction>
      {selection !== null && <ProductAction variant="quiet" disabled={disabled} onClick={() => onSelect(null)}>{t('Clear selection')}</ProductAction>}
    </div>}
  </div>;
}

function PublishedStudySource({ lesson, locale, t }) {
  const { source, concepts, study } = lesson;
  const verifiedOn = new Intl.DateTimeFormat(dateLocale(locale), { dateStyle: 'medium', timeZone: 'UTC' })
    .format(new Date(source.verifiedOn + 'T00:00:00Z'));
  return <div className="mt-3 space-y-4">
    {study && <div className="space-y-3 leading-relaxed" lang={lesson.locale}>
      {study.explanation.map((paragraph, index) => <p key={index} className="break-words"
        data-lesson-anchor={index < 64 ? 'source-paragraph-' + index : undefined}>{paragraph}</p>)}
    </div>}
    <div data-lesson-anchor="source-reference">
      <p className="font-medium">{t('Published source')}</p>
      <p className="v-muted mt-1 break-words" lang={lesson.locale}>{source.provider} · {source.version}</p>
      {study && <p className="v-muted break-words" lang={lesson.locale}>{study.sourceSection}</p>}
      <p className="v-muted">{t('Source verified on {date}', { date: verifiedOn })}</p>
      <ProductAction className="mt-3" variant="primary" href={source.officialUrl} target="_blank" rel="noopener noreferrer">
        {t('Read official source')}<span className="sr-only"> {t('Opens in a new tab')}</span><ArrowRight size={16} aria-hidden="true" />
      </ProductAction>
    </div>
    {concepts.length > 0 && <div data-lesson-anchor="source-concepts">
      <h4 className="font-medium">{t('Published concepts')}</h4>
      <ul className="mt-2 list-disc space-y-1 pl-5" lang={lesson.locale}>
        {concepts.map((title, index) => <li className="break-words" key={index}>{title}</li>)}
      </ul>
    </div>}
  </div>;
}

export default function ConnectedLessonResume({ locale, sessionId, openPractice = false }) {
  const { account } = useAuth();
  const { ctx, data } = useWorkspace();
  return <LessonPosition key={JSON.stringify([account.id, ctx.workspaceId, sessionId, openPractice])}
    locale={locale} preferText={Boolean(data?.preferences?.lowBandwidth)} openPractice={openPractice}
    scope={{ accountId: account.id, workspaceId: ctx.workspaceId, sessionId }} />;
}

function EarlierLessonAnswers({ earlier, locale, question, selection }) {
  const attempts = earlier.earlierAttempts ?? [];
  const lastChoice = question && selection !== undefined && !attempts.some(attempt =>
    attempt.question.id === question.checkId && attempt.question.prompt === question.prompt && attempt.selection === selection);
  if (!attempts.length && !lastChoice) return null;
  const t = (key) => deviceTransferCopy(locale, key);
  const date = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' });
  return <section className="mt-5" aria-labelledby="earlier-lesson-answers">
    <h3 id="earlier-lesson-answers" className="font-medium">{t('Earlier answers')}</h3>
    <p className="mt-1 v-muted">{t('These choices are saved as private history.')}</p>
    <ul className="mt-2 divide-y">
      {attempts.map((attempt, index) => <li key={index} className="py-3 break-words" lang={attempt.locale ?? earlier.locale}>
        <time className="text-sm v-muted" dateTime={attempt.at}>{date.format(new Date(attempt.at))}</time>
        <p className="font-medium">{attempt.question.prompt}</p>
        <p>{attempt.question.options[attempt.selection]}</p>
      </li>)}
      {lastChoice && <li className="py-3 break-words" lang={earlier.locale}>
        <p className="font-medium">{question.prompt}</p>
        <p>{question.options[selection]}</p>
      </li>}
    </ul>
  </section>;
}

function EarlierLessonClassroom({ classroom, locale }) {
  return <ProductAction variant="quiet" to={classroomLink(classroom.id)}>
    {deviceTransferCopy(locale, 'Open class {name}', { name: classroom.name })}
  </ProductAction>;
}

function CompletedDeviceLesson({ data, locale, fresh }) {
  const { imported, classroom, question, resume } = data;
  const t = (key) => deviceTransferCopy(locale, key);
  const date = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' });
  return <ProductPanel aria-labelledby="completed-lesson-title">
    <p className="text-sm v-muted">{t('Earlier completed lesson')}</p>
    <h2 id="completed-lesson-title" className="mt-1 break-words text-2xl font-medium" lang={imported.locale}>{imported.title}</h2>
    <time className="mt-2 block v-muted" dateTime={imported.savedAt}>{date.format(new Date(imported.savedAt))}</time>
    {imported.source && <p className="mt-2 break-words v-muted">{t('Earlier source')} · {imported.source.provider}</p>}
    {imported.explanation && <p className="mt-4 whitespace-pre-wrap break-words" lang={imported.locale}>{imported.explanation}</p>}
    <EarlierLessonAnswers earlier={imported} locale={locale} question={question} selection={resume?.answerDraft?.selection} />
    <div className="mt-4 flex flex-wrap gap-2">
      <ProductAction to="/dashboard/learn?view=history">{t('Saved learning')}</ProductAction>
      {imported.originalSessionId && <ProductAction to={`/dashboard/learn?session=${imported.originalSessionId}`}>
        {t('Open linked lesson')}
      </ProductAction>}
      {fresh && classroom && <EarlierLessonClassroom classroom={classroom} locale={locale} />}
    </div>
  </ProductPanel>;
}

function LessonPosition({ locale, preferText, scope, openPractice }) {
  const t = connectedSurfaceCopy(locale);
  const cache = useQueryClient();
  const { workspaceId } = scope;
  const { read, client, queryKey, offline, rechecking, refresh } = useLearningResume(scope);
  const restoring = useIsRestoring();
  const readState = connectedReadState(read);
  const state = offline ? read.data ? 'paused-with-data' : 'paused-empty'
    : rechecking && readState === 'ready' ? 'reconnecting' : readState;
  const [selected, setSelected] = useState(null);
  const [practiceEntry, setPracticeEntry] = useState(openPractice);
  const [choice, setChoice] = useState(null);
  const [practiceChoice, setPracticeChoice] = useState(null);
  const [representationEdits, setRepresentationEdits] = useState(null);
  const [openEdit, setOpenEdit] = useState(null);
  const [readingEdit, setReadingEdit] = useState(null);
  const [disclosureEdit, setDisclosureEdit] = useState(undefined);
  const [restoreRevision, setRestoreRevision] = useState(0);
  const [saveState, setSaveState] = useState('idle');
  const [hintFailure, setHintFailure] = useState(null);
  const [assessmentState, setAssessmentState] = useState('idle');
  const pending = useRef(null);
  const editBase = useRef(null);
  const pendingAssessment = useRef(null);
  const write = useRef(null);
  const panel = useRef(null);
  const anchor = useRef(null);
  const lastReading = useRef(null);
  const recordReading = useRef(null);
  const repositioning = useRef(false);
  const resultHeading = useRef(null);
  const doubtHeading = useRef(null);
  const wasPaused = useRef(false);
  const autoTutor = useRef(false);
  const focusPractice = useRef(false);
  const restored = useRef(-1);
  const conflict = useRef(null);

  useEffect(() => () => write.current?.abort(), []);
  useEffect(() => { if (assessmentState === 'confirmed') resultHeading.current?.focus(); }, [assessmentState]);
  useEffect(() => {
    if (saveState === 'saved' && focusPractice.current) {
      focusPractice.current = false;
      resultHeading.current?.focus();
    }
  }, [saveState]);
  const data = read.data;
  const closed = data?.session.status === 'cancelled' || data?.session.status === 'completed';
  const availability = useLearningIntelligence(scope.accountId, Boolean(data?.publishedLesson && !closed));
  const practiceRuntime = availability.isError ? 'degraded' : availability.data?.find(item => item.capability === 'practice')?.state;
  const tutor = useLessonTutor({ scope, data, client, read, cache, queryKey, write, availability,
    newest: (latest, signal) => newestLessonRead(cache, queryKey, latest, signal),
    ready: Boolean(data?.publishedLesson && !closed && state === 'ready' && !restoring) });
  const doubtOpen = Boolean(tutor.state?.doubt?.open);
  const activePosition = data?.resume?.teachingRevision === data?.session.revision ? data?.resume : null;
  const storedSession = data?.session;
  const editedChoice = choice && choice.question.checkId === data?.question?.checkId && choice.teachingRevision === storedSession?.revision;
  const replacedChoice = data && choice && !editedChoice ? choice : null;
  const positionConflict = (!closed && saveState === 'conflict') ||
    Boolean(replacedChoice && saveState !== 'saving' && assessmentState !== 'sending');
  const published = data?.publishedLesson;
  const example = storedSession?.authoredExample && storedSession.sourceId === 'sample:math' && storedSession.provider === 'Visionary authored samples'
    ? sample(locale).concepts.find(concept => concept.id === storedSession.concept &&
        concept.id === 'sample:' + storedSession.authoredExample + ':concept' &&
        concept.provenance.version === storedSession.sourceVersion && concept.provenance.version === storedSession.criteriaVersion)
    : null;
  const practice = (example || published?.study) && !closed ? data.practice : undefined;
  const displayedStep = selected ?? (practiceEntry && practice ? 'practice' : data?.effectiveStep);
  const readingPosition = activePosition?.step === displayedStep ? activePosition : null;

  useEffect(() => { if (positionConflict) conflict.current?.focus(); }, [positionConflict]);

  useEffect(() => {
    if (autoTutor.current || !published || closed || restoring || state !== 'ready' ||
        displayedStep !== 'explain' || doubtOpen || tutor.runtime !== 'ready' || tutor.state?.explanation || editBase.current) return;
    autoTutor.current = true;
    void tutor.save({ kind: 'start' });
  }, [published, closed, restoring, state, displayedStep, doubtOpen, tutor]);

  useEffect(() => {
    if (!closed) return;
    if (assessmentState === 'retry') {
      pendingAssessment.current = null;
      setAssessmentState('idle');
    }
    if (saveState === 'retry' || saveState === 'conflict') {
      pending.current = null;
      setSaveState('idle');
    }
  }, [closed, assessmentState, saveState]);

  useEffect(() => {
    if (doubtOpen) {
      wasPaused.current = true;
      restored.current = -1;
      doubtHeading.current?.focus({ preventScroll: true });
      return;
    }
    if (restored.current === restoreRevision || !anchor.current || state !== 'ready' || restoring ||
        (!readingPosition?.readingAnchor && !readingPosition?.offset && !wasPaused.current && restoreRevision === 0)) return;
    let release;
    repositioning.current = true;
    const frame = requestAnimationFrame(() => {
      restoreLessonPosition(panel.current, anchor.current, readingPosition);
      // A short viewport can clamp the requested scroll. Keep the saved anchor
      // so a later resize can restore the same passage when it fits.
      lastReading.current = readingPosition?.readingAnchor ? readingPosition : measureLessonPosition(panel.current, anchor.current);
      if (wasPaused.current) resultHeading.current?.focus({ preventScroll: true });
      wasPaused.current = false;
      restored.current = restoreRevision;
      release = requestAnimationFrame(() => { repositioning.current = false; });
    });
    return () => {
      cancelAnimationFrame(frame);
      cancelAnimationFrame(release);
      repositioning.current = false;
    };
  }, [readingPosition, state, doubtOpen, restoring, restoreRevision]);

  useEffect(() => {
    const region = panel.current;
    const stage = anchor.current;
    const main = region?.closest('main');
    if (!main || !stage || doubtOpen || closed || restoring || state !== 'ready') return;
    let timer;
    let release;
    let width = main.clientWidth;
    let height = main.clientHeight;
    lastReading.current = measureLessonPosition(region, stage);
    const onScroll = () => {
      if (repositioning.current) return;
      clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (repositioning.current) return;
        const position = measureLessonPosition(region, stage);
        lastReading.current = position;
        recordReading.current?.(position);
      }, 150);
    };
    const resize = new ResizeObserver(() => {
      if (width === main.clientWidth && height === main.clientHeight) return;
      width = main.clientWidth;
      height = main.clientHeight;
      if (repositioning.current || !lastReading.current?.readingAnchor) return;
      repositioning.current = true;
      clearTimeout(timer);
      release = requestAnimationFrame(() => {
        restoreLessonPosition(region, stage, lastReading.current);
        release = requestAnimationFrame(() => { repositioning.current = false; });
      });
    });
    main.addEventListener('scroll', onScroll, { passive: true });
    resize.observe(main);
    return () => {
      clearTimeout(timer);
      if (release !== undefined) {
        cancelAnimationFrame(release);
        repositioning.current = false;
      }
      resize.disconnect();
      main.removeEventListener('scroll', onScroll);
    };
  }, [displayedStep, doubtOpen, closed, restoring, state]);

  const retry = <ProductAction disabled={offline} busy={read.isFetching && !read.isPaused} onClick={refresh}>{t('Try again')}</ProductAction>;
  const topicRoute = published && '/dashboard/learn?' + new URLSearchParams({ node: published.topicId });
  const back = <ProductAction to={topicRoute || '/dashboard/learn'}>{t(topicRoute ? 'Back to topic' : 'Back to Learn')}</ProductAction>;

  if (read.error?.code === 'curriculum_source_changed' || saveState === 'edition' || tutor.status === 'edition') return <ProductPanel aria-labelledby="resume-edition-title">
    <ProductState icon={BookOpen} titleId="resume-edition-title" title={t('This lesson uses an earlier edition')}
      description={t('Your saved position is retained. Open the current published topic to continue.')} live="alert" actions={back} />
  </ProductPanel>;

  if (lessonAccessLost(read.error) || saveState === 'unavailable' || tutor.status === 'unavailable') return <ProductPanel aria-labelledby="resume-missing-title">
    <ProductState icon={BookOpen} titleId="resume-missing-title" title={t('This learning session is unavailable')}
      description={t('Open Learn to start another lesson or browse your curriculum.')} actions={back} />
  </ProductPanel>;

  if (state === 'pending') return <ProductPanel role="status" aria-busy="true">
    <p className="v-muted">{t('Checking your saved position…')}</p>
  </ProductPanel>;

  if (!data) return <ProductPanel aria-labelledby="resume-error-title">
    <ProductState icon={state === 'paused-empty' ? CloudOff : RotateCcw} titleId="resume-error-title"
      title={t('Learning state could not be checked.')} live={state === 'paused-empty' ? 'status' : 'alert'}
      description={t(state === 'paused-empty' ? 'Reconnect to check your saved learning.' : 'Saved learning could not be loaded. Check your connection and retry.')}
      actions={<>{retry}{back}</>}>
      <RequestReference id={read.error?.requestId} locale={locale} />
    </ProductState>
  </ProductPanel>;

  if (data.session.status === 'completed') return <CompletedDeviceLesson data={data} locale={locale} fresh={state === 'ready'} />;

  const { session, question, lastAssessment, imported, attachment } = data;
  const earlier = imported ?? attachment;
  const earlierPractice = attachment?.practiceDraft;
  const stale = state !== 'ready';
  const saving = saveState === 'saving';
  const assessing = assessmentState === 'sending';
  const assessmentPending = !closed && (assessing || assessmentState === 'retry');
  const editsLocked = restoring || saving || assessmentPending || tutor.saving || positionConflict || !closed && saveState === 'retry';
  const savedAnswer = activePosition?.answerDraft?.selection ?? null;
  const answer = editedChoice ? choice.selection : savedAnswer;
  const view = lessonViews.find(item => item.id === displayedStep);
  const questionVisible = question && (view.id === 'check' || imported && view.id === 'practice');
  const practiceStep = view.id === 'practice' ? practice : undefined;
  const checkStatus = session.phase === 'explain' ? 'Preparing your check…' : phaseDescription(session.phase, session.status);
  const editingPractice = practice?.question && practice.passed === undefined && practiceChoice?.round === practice.round;
  const practiceSelection = editingPractice ? practiceChoice.selection : practice?.selection ?? null;
  const editedPractice = editingPractice && practiceSelection !== (practice.selection ?? null);
  const initialPoint = example?.representations[0]?.numberLine?.initial;
  const savedRepresentation = data.resume?.representation ?? { mode: preferText ? 'text' : 'model', size: 3, rotation: 25,
    ...(initialPoint === undefined ? {} : { point: initialPoint }) };
  const representation = { ...savedRepresentation, ...representationEdits };
  const savedOpen = data.resume?.representationOpen ?? false;
  const representationOpen = openEdit ?? savedOpen;
  const editedRepresentation = !sameRepresentation(representation, savedRepresentation);
  const editedDisclosure = representationOpen !== savedOpen;
  const savedDisclosure = data.resume?.disclosure ?? null;
  const disclosure = disclosureEdit === undefined ? savedDisclosure : disclosureEdit;
  const editedReading = readingEdit?.step === displayedStep &&
    !sameReadingAnchor(readingEdit.position.readingAnchor, readingPosition?.readingAnchor);
  const dirty = selected !== null && selected !== data.effectiveStep || editedRepresentation || editedDisclosure || editedPractice ||
    disclosure !== savedDisclosure || editedReading || Boolean(replacedChoice || editedChoice && answer !== savedAnswer);

  recordReading.current = position => {
    if (positionConflict || assessmentPending || tutor.dirty || tutor.locked || !['idle', 'saved', 'saving'].includes(saveState) ||
        !position.readingAnchor || sameReadingAnchor(position.readingAnchor, readingPosition?.readingAnchor)) return;
    if (!saving) beginEdit();
    setReadingEdit({ step: displayedStep, position });
  };

  function beginEdit() {
    editBase.current ??= { expectedRevision: data.resume?.revision ?? 0, expectedTeachingRevision: session.revision };
    setSaveState('idle');
  }

  function toggleReadingPanel(event, key) {
    const open = event.currentTarget.open;
    if (open === (disclosure === key) || stale || closed || restoring) return;
    if (editsLocked || tutor.locked) {
      event.currentTarget.open = disclosure === key;
      return;
    }
    beginEdit();
    setDisclosureEdit(open ? key : null);
  }

  function selectAnswer(selection) {
    beginEdit();
    setChoice(selection === savedAnswer ? null : {
      question, teachingRevision: session.revision, selection, locale: published?.locale ?? imported?.locale,
    });
  }

  function select(id) {
    beginEdit();
    setPracticeEntry(false);
    setSelected(id);
  }

  async function savePosition(action) {
    if (write.current || closed || stale || !onlineManager.isOnline() || doubtOpen || tutor.dirty || positionConflict || assessmentPending) return;
    const wantsHint = action?.kind === 'hint';
    const guidedAction = published && ['hint', 'next', 'review'].includes(action?.kind)
      ? { topicId: published.topicId, operation: wantsHint ? 'hint' : 'next' } : undefined;
    const practiceCommand = wantsHint ? { kind: 'draft', round: action.round, selection: practiceSelection } : action ?? (editedPractice
      ? { kind: 'draft', round: practice.round, selection: practiceSelection } : null);
    const controller = new AbortController();
    write.current = controller;
    const guidance = pending.current ? pending.current.guidance : guidedAction;
    const readingAtSend = pending.current ? pending.current.readingAtSend : readingEdit;
    const command = pending.current?.command ?? {
      version: 1, commandId: crypto.randomUUID(), workspaceId, step: view.id,
      expectedRevision: data.resume?.revision ?? 0, expectedTeachingRevision: session.revision,
      ...editBase.current,
      sourceVersion: session.sourceVersion, criteriaVersion: session.criteriaVersion,
      position: { ...measureLessonPosition(panel.current, anchor.current),
        ...(example && editedDisclosure ? { representationOpen } : {}),
        ...(disclosure === savedDisclosure ? {} : { disclosure }) },
      ...(editedChoice ? { answerDraft: answer === null ? null : { checkId: question.checkId, selection: answer } } : {}),
      ...(example && (!data.resume?.representation || editedRepresentation) ? { representation } : {}),
      ...(practiceCommand ? { practice: practiceCommand } : {}),
    };
    pending.current = { command, guidance, readingAtSend };
    if (guidance?.operation === 'hint') setHintFailure(null);
    setSelected(view.id);
    setSaveState('saving');
    try {
      const committed = await client.save(command, controller.signal, guidance);
      const latest = await client.read(controller.signal);
      const current = await newestLessonRead(cache, queryKey, latest, controller.signal);
      if (!current) return;
      if (current === latest) cache.setQueryData(queryKey, current);
      pending.current = null;
      if (current.session.status === 'cancelled') {
        setSaveState('idle');
      } else if (current.resume?.revision !== committed.resume?.revision || current.resume?.step !== committed.resume?.step ||
          current.resume?.offset !== committed.resume?.offset || current.session.revision !== committed.session.revision ||
          !sameReadingAnchor(current.resume?.readingAnchor, committed.resume?.readingAnchor) ||
          current.resume?.disclosure !== committed.resume?.disclosure ||
          !sameAnswerDraft(current.resume?.answerDraft, committed.resume?.answerDraft) ||
          !sameRepresentation(current.resume?.representation, committed.resume?.representation) ||
          !samePracticeProgress(current.practice, committed.practice) ||
          current.resume?.representationOpen !== committed.resume?.representationOpen ||
          current.session.sourceVersion !== command.sourceVersion || current.session.criteriaVersion !== command.criteriaVersion) {
        setSaveState('conflict');
      } else {
        editBase.current = null;
        setSelected(null);
        setChoice(null);
        if (command.practice) setPracticeChoice(null);
        setRepresentationEdits(null);
        setOpenEdit(null);
        setDisclosureEdit(undefined);
        setReadingEdit(edited => edited === readingAtSend || edited?.step !== view.id ? null : edited);
        focusPractice.current = command.practice && command.practice.kind !== 'draft';
        setSaveState('saved');
        return current;
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error?.code === 'curriculum_source_changed') {
        pending.current = null;
        setSaveState('edition');
      } else if (lessonAccessLost(error)) {
        pending.current = null;
        setSaveState('unavailable');
      } else if (error?.status === 409) {
        pending.current = null;
        setSaveState('conflict');
      } else if (error?.code === 'practice_runtime_unavailable') {
        pending.current = null;
        setHintFailure(command.practice.round);
        setSaveState('idle');
        void availability.refetch();
      } else {
        setSaveState('retry');
      }
    } finally {
      if (write.current === controller) write.current = null;
    }
  }

  async function openDoubt() {
    if (dirty || tutor.dirty || tutor.locked || editsLocked || stale) return;
    const saved = await savePosition();
    if (saved) await tutor.open(saved);
  }

  async function submitAnswer() {
    if (imported) return;
    if (write.current || closed || stale || !onlineManager.isOnline() || doubtOpen || tutor.dirty || positionConflict || saveState === 'retry') return;
    const command = pendingAssessment.current ?? (question && answer !== null ? {
      version: 1, commandId: crypto.randomUUID(), workspaceId, checkId: question.checkId, selection: answer,
      expectedRevision: session.revision, sourceVersion: session.sourceVersion, criteriaVersion: session.criteriaVersion,
      ...(published?.study && { expectedResumeRevision: data.resume?.revision }),
    } : null);
    if (!command) return;
    pendingAssessment.current = command;
    const controller = new AbortController();
    write.current = controller;
    setAssessmentState('sending');
    setSaveState('idle');
    try {
      const confirmed = await client.assess(command, controller.signal);
      const latest = await client.read(controller.signal);
      const current = await newestLessonRead(cache, queryKey, latest, controller.signal);
      if (!current) return;
      if (current.session.revision < confirmed.revision ||
          current.session.status === 'active' && current.session.revision === confirmed.revision &&
            (current.lastAssessment?.id !== confirmed.id || current.lastAssessment.passed !== confirmed.passed)) {
        throw Error('Assessment readback changed.');
      }
      if (current === latest) cache.setQueryData(queryKey, current);
      pendingAssessment.current = null;
      editBase.current = null;
      setSelected(null);
      setChoice(null);
      setPracticeChoice(null);
      setAssessmentState('confirmed');
    } catch (error) {
      if (controller.signal.aborted) return;
      if (lessonAccessLost(error) || [400, 409].includes(error?.status)) {
        pendingAssessment.current = null;
        setAssessmentState('idle');
        if (error?.code === 'curriculum_source_changed') setSaveState('edition');
        else setSaveState(lessonAccessLost(error) ? 'unavailable' : 'conflict');
      } else {
        setAssessmentState('retry');
      }
    } finally {
      if (write.current === controller) write.current = null;
    }
  }

  async function resolveConflict(keepView) {
    const next = await refresh();
    if (!next?.isSuccess) return;
    editBase.current = keepView ? { expectedRevision: next.data.resume?.revision ?? 0, expectedTeachingRevision: next.data.session.revision } : null;
    if (!keepView) {
      pending.current = null;
      pendingAssessment.current = null;
      setAssessmentState('idle');
      setPracticeEntry(false);
      setSelected(null);
      setChoice(null);
      setPracticeChoice(null);
      setRepresentationEdits(null);
      setOpenEdit(null);
      setReadingEdit(null);
      setDisclosureEdit(undefined);
      setRestoreRevision(previous => previous + 1);
    }
    setSaveState('idle');
  }

  const retryPractice = pending.current?.guidance || pending.current?.command.practice && pending.current.command.practice.kind !== 'draft';
  const retryLabel = retryPractice ? 'Retry practice action' : 'Retry saving position';
  const saveLabel = t(saveState === 'retry' ? retryLabel : 'Save my place');
  const savingText = t('Saving…');
  const savedText = t('Saved to your account');
  const unconfirmedText = t('The save could not be confirmed. You can retry without creating another save.');
  const saveText = saving ? savingText : saveState === 'retry' ? unconfirmedText
    : dirty ? savingText : activePosition && view.id === activePosition.step ? savedText : '';

  return <ProductPanel ref={panel} aria-labelledby="resume-session-title">
    {(!closed || replacedChoice) && <SaveLessonEdits dirty={Boolean(replacedChoice) || !doubtOpen && dirty || tutor.dirty}
      state={positionConflict ? 'conflict' : tutor.saving || tutor.dirty ? tutor.status : saveState}
      ready={!closed && !restoring && !stale && !assessmentPending && !tutor.overLimit}
      save={() => tutor.dirty ? tutor.save() : savePosition()} />}
    <div data-lesson-anchor="lesson-heading" className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        {example && <p className="v-muted mb-1 text-sm">{learningCatalogueCopy(locale)('Visionary example')}</p>}
        {earlier && <p className="v-muted mb-1 text-sm">{deviceTransferCopy(locale, imported ? 'Imported lesson draft' : 'Restored lesson draft')}</p>}
        {published && <p className="v-muted mb-1 break-words text-sm" lang={published.locale}>{published.trail.join(' › ')}</p>}
        <h2 id="resume-session-title" className="break-words text-2xl font-medium" lang={published?.locale ?? earlier?.locale}>
          {published?.title ?? earlier?.title ?? example?.title ?? conceptLabel(session.concept)}
        </h2>
        {!(published?.study && practice?.question === null) && <p className="v-muted mt-2" role="status">{imported && !closed
          ? deviceTransferCopy(locale, 'Your earlier draft is saved to your account. This lesson has no verified assessment.')
          : t(closed || session.phase === 'check_passed' || session.phase === 'review_suggested'
          ? phaseDescription(session.phase, session.status)
          : lastAssessment ? 'That choice did not pass the check.'
            : 'Choose the part of this lesson you want to return to.')}</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        {published && !closed && !doubtOpen && <ProductAction variant="secondary"
          disabled={stale || editsLocked || dirty || tutor.dirty || tutor.locked} onClick={openDoubt}>
          {t('Ask a doubt')}
        </ProductAction>}
        {back}
      </div>
    </div>

    {stale && <p className="v-notice mt-4" role="status">{t(offline
      ? 'You are offline. Reconnect to save changes to this lesson.'
      : state === 'reconnecting' ? 'Checking your saved position…'
        : 'You are viewing the last confirmed position. Reconnect or retry before saving.')}</p>}

    {!doubtOpen && <div className="mt-5 flex flex-wrap gap-2" role="group" aria-label={t('Lesson view')}>
      {lessonViews.map(item => <ProductAction key={item.id} variant="quiet" aria-pressed={item.id === view.id}
        disabled={stale || editsLocked || tutor.dirty || tutor.locked}
        className={item.id === view.id ? 'bg-[var(--v-soft)]' : undefined} onClick={() => select(item.id)}>
        {t(lessonStepLabel[item.id])}
      </ProductAction>)}
    </div>}
    {published && !closed && <LiveVoiceControls uid={scope.accountId} workspaceId={workspaceId}
      sessionId={'lesson-' + session.id} locale={locale} enabled={!stale && !restoring}
      onTurn={() => { void read.refetch(); }} />}
    {doubtOpen && <LessonDoubt tutor={tutor} heading={doubtHeading} disabled={stale || restoring} t={t} />}
    {!doubtOpen && <section ref={anchor} data-lesson-anchor="lesson-view" aria-labelledby="resume-view-title" className="mt-5 rounded-2xl bg-[var(--v-soft)] p-4 sm:p-5">
      <h3 id="resume-view-title" ref={resultHeading} tabIndex={-1} className="text-lg font-medium">{t(lessonStepLabel[view.id])}</h3>
      {imported?.stage === 'practice' && view.id === 'practice' && <p className="v-muted mt-2">
        {deviceTransferCopy(locale, 'Practice round {round}', { round: imported.practiceRound + 1 })}
      </p>}
      {questionVisible ? <fieldset data-lesson-anchor="lesson-question" className="mt-3 min-w-0" disabled={closed || stale || editsLocked}>
        <legend className="font-medium break-words" lang={published?.locale}>{question.prompt}</legend>
        {question.options.map((option, index) => <label key={index} className="flex min-h-11 items-center gap-3 py-2 text-sm">
          <input type="radio" name={`check-${session.id}`} checked={answer === index} onChange={() => selectAnswer(index)} />
          <span className="min-w-0 break-words" lang={published?.locale}>{option}</span>
        </label>)}
        {!imported && <p className="v-muted mt-2 text-sm">{t('Your choice is saved as a draft until you submit it.')}</p>}
        {answer !== null && <ProductAction variant="quiet" onClick={() => selectAnswer(null)}
          disabled={stale || editsLocked}>{t('Clear selection')}</ProductAction>}
      </fieldset> : practiceStep ? <LessonPractice practice={practice} selection={practiceSelection} locale={locale} t={t}
        runtime={practiceRuntime} notice={hintFailure === practice.round}
        sourceLocale={published?.locale}
        disabled={stale || editsLocked} onSelect={selection => { beginEdit(); setPracticeChoice({ round: practice.round, selection }); }} onAction={savePosition} />
        : view.id === 'practice' && earlierPractice ? <div className="mt-3" lang={attachment.locale}>
          <p className="text-sm font-medium">{deviceTransferCopy(locale, 'Earlier practice draft')}</p>
          <p className="mt-2 break-words">{earlierPractice.question.prompt}</p>
          {earlierPractice.selection !== undefined && <p className="v-muted mt-1 break-words">
            {earlierPractice.question.options[earlierPractice.selection]}
          </p>}
        </div> : view.id === 'explain' && earlier?.explanation ? <div className="mt-3">
          <p className="text-sm font-medium">{deviceTransferCopy(locale, 'Saved explanation')}</p>
          <p className="mt-2 whitespace-pre-wrap break-words" lang={earlier.locale}>{earlier.explanation}</p>
        </div> : view.id === 'explain' && published ? <div className="mt-3 space-y-4">
          <div data-lesson-anchor="lesson-tutor">
            <LiveLessonTutor tutor={tutor} disabled={stale || editsLocked || dirty || closed} t={t} />
          </div>
          {tutor.state?.explanation?.status === 'ready'
            ? <details data-lesson-anchor="lesson-source" open={disclosure === 'source-reading'}
                onToggle={event => toggleReadingPanel(event, 'source-reading')} className="rounded-xl border border-[var(--v-line)] px-3 py-2">
              <summary className="v-inline-disclosure min-h-11 content-center">{t('Source and reading')}</summary>
              <PublishedStudySource lesson={published} locale={locale} t={t} />
            </details>
            : <PublishedStudySource lesson={published} locale={locale} t={t} />}
        </div>
          : <p className="v-muted mt-2">{view.id === 'explain' && example ? example.explanation
            : t(published?.study && !closed && view.id === 'check' ? checkStatus
              : published?.study && !closed && view.id === 'practice' ? 'Finish the lesson check to open these practice questions.'
                : view.description)}</p>}
      {lastAssessment?.feedback && ['explain', 'practice', 'review'].includes(view.id) &&
        <p className="v-muted mt-3 break-words" lang={published.locale}>{lastAssessment.feedback}</p>}
      {earlier && data.resume?.representation && <details data-lesson-anchor="lesson-model" open={disclosure === 'saved-model'}
          onToggle={event => toggleReadingPanel(event, 'saved-model')} className="mt-4">
        <summary className="v-inline-disclosure min-h-11 content-center">{deviceTransferCopy(locale, 'Saved model settings')}</summary>
        <dl className="mt-2 grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1">
          <dt className="v-muted">{deviceTransferCopy(locale, 'Mode')}</dt><dd>{deviceTransferCopy(locale, representation.mode === 'model' ? 'Model' : 'Text')}</dd>
          <dt className="v-muted">{deviceTransferCopy(locale, 'Size')}</dt><dd>{representation.size}</dd>
          <dt className="v-muted">{deviceTransferCopy(locale, 'Rotation')}</dt><dd>{representation.rotation}°</dd>
          {representation.point !== undefined && <><dt className="v-muted">{deviceTransferCopy(locale, 'Position')}</dt><dd>{representation.point}</dd></>}
        </dl>
      </details>}
      {example && !closed && <div data-lesson-anchor="lesson-model" className="mt-4">
        <ProductAction aria-expanded={representationOpen} aria-controls="resume-representation" disabled={stale || editsLocked}
          onClick={() => { beginEdit(); setOpenEdit(!representationOpen); }}>
          {t('Concept representation')}<ChevronDown size={16} aria-hidden="true" className={representationOpen ? 'rotate-180' : ''} />
        </ProductAction>
        <div id="resume-representation" className="mt-3" hidden={!representationOpen}>
          {representationOpen && <LearningRepresentation accountSave descriptors={example.representations} contentLocale={example.locale}
            value={representation} disabled={stale || editsLocked}
            onChange={patch => { beginEdit(); setRepresentationEdits(previous => ({ ...previous, ...patch })); }} />}
        </div>
      </div>}
      {earlier?.earlierAttempts && <EarlierLessonAnswers earlier={earlier} locale={locale} />}
      <div data-lesson-anchor="lesson-links" className="mt-3 flex flex-wrap gap-2">
        {!stale && data.classroom && <EarlierLessonClassroom classroom={data.classroom} locale={locale} />}
        {published && view.id === 'build' && !closed
          ? <ProductAction variant="quiet" to={'/dashboard/build?' + new URLSearchParams({ learning: session.id })}>
            {t('Apply this topic in a project')}<ArrowRight size={16} aria-hidden="true" />
          </ProductAction>
          : view.to && !(published && view.id === 'explain') && <ProductAction variant="quiet" to={view.to}>{t(view.action)}<ArrowRight size={16} aria-hidden="true" /></ProductAction>}
        <ProductAction variant="quiet" to={'/dashboard/ask?learning=' + encodeURIComponent(session.id)}>{t('Ask about this lesson')}</ProductAction>
      </div>
      <TutorSaveNotice tutor={tutor} disabled={stale || restoring} t={t} />
    </section>}

    {positionConflict && (!doubtOpen || replacedChoice) ? <div className="v-notice mt-4" tabIndex={-1} ref={conflict}>
      <p role="alert">{t(replacedChoice ? 'The saved check changed. You can copy your draft before loading your saved place.'
        : 'This lesson changed on another device. Your selected view is still here.')}</p>
      {replacedChoice && <div role="group" aria-labelledby="lesson-unsaved-answer" className="mt-3 space-y-1 text-sm">
        <p id="lesson-unsaved-answer" className="font-medium">{t('Your unsaved answer')}</p>
        <p className="select-text break-words" lang={replacedChoice.locale}>{replacedChoice.question.prompt}</p>
        <p className="select-text break-words" lang={replacedChoice.selection === null ? undefined : replacedChoice.locale}>
          {replacedChoice.selection === null ? t('Selection cleared') : replacedChoice.question.options[replacedChoice.selection]}
        </p>
      </div>}
      <div className="mt-3 flex flex-wrap gap-2">
        <ProductAction disabled={offline || read.isPaused} busy={read.isFetching && !read.isPaused}
          onClick={() => resolveConflict(false)}>{t('Load saved place')}</ProductAction>
        {!replacedChoice && <ProductAction disabled={offline || rechecking || read.isFetching || read.isPaused}
          onClick={() => resolveConflict(true)}>{t('Keep this view')}</ProductAction>}
      </div>
    </div> : !doubtOpen && <div data-lesson-anchor="lesson-actions" className="mt-4 flex flex-wrap items-center gap-3">
      {!closed && <ProductAction variant={saveState === 'retry' || imported || !(assessmentPending || question && view.id === 'check' || practiceStep?.question) ? 'primary' : 'secondary'}
        disabled={restoring || stale || assessmentPending || tutor.dirty || tutor.locked} busy={saving} onClick={() => savePosition()}>
        <Bookmark size={16} aria-hidden="true" />
        <LessonSaveText text={saveLabel} labels={[t('Save my place'), t('Retry saving position'), t('Retry practice action')]} />
      </ProductAction>}
      {!closed && !imported && (assessmentPending || question && view.id === 'check') &&
        <ProductAction variant="primary" busy={assessing}
          disabled={restoring || stale || saving || tutor.dirty || tutor.locked || saveState === 'retry' || !assessmentPending && answer === null} onClick={submitAnswer}>
          {t(assessmentState === 'retry' ? 'Retry submission' : 'Submit answer')}
        </ProductAction>}
      {!closed && assessmentState === 'retry' && <p className="v-muted" role="alert">{t('Your submission could not be confirmed. Retry to check its result.')}</p>}
      {!stale && !closed && <LessonSaveText className="v-muted min-w-0 basis-full" role="status"
        text={saveText} labels={[savingText, savedText, unconfirmedText]} />}
      {stale && retry}
    </div>}
  </ProductPanel>;
}
