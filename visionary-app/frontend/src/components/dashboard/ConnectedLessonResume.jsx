import { WorkspaceSkeleton } from '@/components/ui/WorkspaceFeedback';
import { examplePath } from '@/lib/curriculumLinks';
import { lessonCopy } from '@/lib/visualLesson';
import { exampleFor } from '@/lib/chapterExamples';
import { studyArt } from '@/lib/studyArt';
import { useCallback, useEffect, useRef, useState } from 'react';
import { onlineManager, useIsRestoring, useQueryClient } from '@tanstack/react-query';
import { useBlocker } from 'react-router-dom';
import { ArrowLeft, ArrowRight, ArrowUpRight, Bookmark, BookOpen, ChevronDown, CloudOff, RotateCcw } from 'lucide-react';
import { lessonAccessLost, useLearningIntelligence, useLearningResume } from '@/hooks/useLearningResume';
import { useLessonTutor } from '@/hooks/useLessonTutor';
import { useAuth } from '@/lib/AuthContext';
import { useWorkspace } from '@/hooks/useWorkspace';
import { connectedSurfaceCopy } from '@/lib/connectedSurfaceCopy';
import { learningCatalogueCopy } from '@/lib/learningCatalogueCopy';
import { connectedReadState } from '@/lib/connectedReadState';
import { deviceTransferCopy } from '@/lib/deviceTransferCopy';
import { dateLocale } from '@/lib/datetime';
import { matchesPracticeDraft, practiceAnswerDraft } from '@/lib/practiceAnswerDraft';
import { conceptLabel, lessonStepLabel, phaseDescription, phaseKey } from '@/lib/learningSessionPresentation';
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
import './personal-curriculum.css';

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
    <h3 id="practice-hint-title" className="font-medium">{t('Guided hints')}</h3>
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
  if (!question) return <div className="v-practice-question">
    <p role="status">{t(sourceLocale ? 'Practice complete.' : 'Example practice complete.')}</p>{summary}
    {review?.due ? <ProductAction variant="primary" disabled={disabled} onClick={() => onAction({ kind: 'review', round })}>
      {t('Start review')}
    </ProductAction> : review && <p className="v-muted text-sm">{t('Next review on {date}', {
      date: new Intl.DateTimeFormat(dateLocale(locale), { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(review.dueAt)),
    })}</p>}
  </div>;
  const checked = typeof passed === 'boolean';
  const prompt = sourceLocale ? question.prompt : question.prompt[locale] ?? question.prompt.en;
  return <div className="v-practice-question">
    <p className="v-muted text-sm">{t('Question {number} of {total}', { number: round + 1, total })}</p>
    {summary}
    <fieldset data-lesson-anchor="lesson-question" className="min-w-0" disabled={disabled || checked}>
      <legend className="break-words font-medium" lang={sourceLocale}>{prompt}</legend>
      {question.options.map((option, index) => <label key={option} className="v-study-choice">
        <input type="radio" name="lesson-practice-choice" checked={selection === index} onChange={() => onSelect(index)} />
        <span className="min-w-0 break-words" lang={sourceLocale}>{option}</span>
      </label>)}
    </fieldset>
    {sourceLocale && (!checked || guidance?.steps.length > 0) && <PracticeHints guidance={guidance} sourceLocale={sourceLocale}
      disabled={disabled} runtime={runtime} notice={notice} t={t} onReveal={() => onAction({ kind: 'hint', round })} />}
    {checked ? <>
      <div className="v-practice-answer">
        <p className="font-medium" role="status">{t(passed ? 'Correct. Your answer is saved.' : 'That answer was incorrect. Your answer is saved.')}</p>
        <p className="v-muted break-words" lang={sourceLocale}>{sourceLocale ? explanation : explanation[locale] ?? explanation.en}</p>
      </div>
      <ProductAction variant="primary" disabled={disabled} onClick={() => onAction({ kind: 'next', round })}>
        {t(round + 1 === total ? 'Finish practice' : 'Next question')}
      </ProductAction>
    </> : <div className="v-practice-check">
      <ProductAction variant="primary" disabled={disabled || selection === null}
        onClick={() => onAction({ kind: 'submit', round, selection })}>{t('Check practice answer')}</ProductAction>
      {selection !== null && <ProductAction variant="quiet" disabled={disabled} onClick={() => onSelect(null)}>{t('Clear selection')}</ProductAction>}
    </div>}
  </div>;
}

function splitLessonTitle(title) {
  if (!title || title.length < 64) return [title];
  const colon = title.indexOf(': ');
  if (colon < 8 || title.length - colon < 36) return [title];
  return [title.slice(0, colon + 1), title.slice(colon + 2)];
}

function PublishedStudySource({ lesson, locale, t }) {
  const { source, concepts, study } = lesson;
  const verifiedOn = new Intl.DateTimeFormat(dateLocale(locale), { dateStyle: 'medium', timeZone: 'UTC' })
    .format(new Date(source.verifiedOn + 'T00:00:00Z'));
  return <div className="v-study-source">
    {!study && <p className="v-reading">{t('Use the official source for this topic. There are no published questions yet.')}</p>}
    {study && <div className="v-reading space-y-3" lang={lesson.locale}>
      {study.explanation.map((paragraph, index) => <p key={index} className="break-words"
        data-lesson-anchor={index < 64 ? 'source-paragraph-' + index : undefined}>{paragraph}</p>)}
    </div>}
    <div className="v-lesson-citation" data-lesson-anchor="source-reference">
      <div className="v-lesson-provider">
        <h3 className="v-study-source-title">{t('Published source')}</h3>
        <p className="v-study-source-name" lang={lesson.locale}>{source.provider} · {source.version}</p>
        {study && <p className="v-study-source-section" lang={lesson.locale}>{study.sourceSection}</p>}
        <p className="v-study-source-meta">{t('Source verified on {date}', { date: verifiedOn })}</p>
      </div>
      <ProductAction variant={study ? 'secondary' : 'primary'} href={source.officialUrl} target="_blank" rel="noopener noreferrer">
        {t('Read official source')}<span className="sr-only"> {t('Opens in a new tab')}</span><ArrowUpRight size={16} className="shrink-0" strokeWidth={1.75} aria-hidden="true" />
      </ProductAction>
    </div>
    {concepts.length > 0 && <div className="v-study-concepts" data-lesson-anchor="source-concepts">
      <h3 className="v-study-source-title">{t('Published concepts')}</h3>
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

function EarlierLessonAnswers({ earlier, locale, question, selection, headingLevel = 3 }) {
  const attempts = earlier.earlierAttempts ?? [];
  const lastChoice = question && selection !== undefined && !attempts.some(attempt =>
    attempt.question.id === question.checkId && attempt.question.prompt === question.prompt && attempt.selection === selection);
  if (!attempts.length && !lastChoice) return null;
  const Heading = `h${headingLevel}`;
  const t = (key) => deviceTransferCopy(locale, key);
  const date = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' });
  return <section className="mt-5" aria-labelledby="earlier-lesson-answers">
    <Heading id="earlier-lesson-answers" className="font-medium">{t('Earlier answers')}</Heading>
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
  return <ProductPanel className="v-study-workspace v-study-completed" aria-labelledby="completed-lesson-title">
    <p className="v-study-eyebrow">{t('Earlier completed lesson')}</p>
    <h1 id="completed-lesson-title" className="v-study-title" lang={imported.locale}>{imported.title}</h1>
    <time className="mt-2 block v-muted" dateTime={imported.savedAt}>{date.format(new Date(imported.savedAt))}</time>
    {imported.source && <p className="v-study-trail">{t('Earlier source')} · {imported.source.provider}</p>}
    {imported.explanation && <p className="v-reading mt-4 whitespace-pre-wrap break-words" lang={imported.locale}>{imported.explanation}</p>}
    <EarlierLessonAnswers earlier={imported} locale={locale} question={question} selection={resume?.answerDraft?.selection} headingLevel={2} />
    <div className="v-study-links">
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
  const resultScrollTop = useRef(null);
  const focusResult = useCallback(() => {
    const heading = resultHeading.current;
    const main = heading?.closest('main');
    if (!main) return;
    // Announcing the result can bring it into view. That movement is not a
    // reading edit and must not supersede a second device's answer revision.
    heading.focus({ preventScroll: true });
    heading.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    resultScrollTop.current = main.scrollTop;
  }, []);
  const doubtHeading = useRef(null);
  const wasPaused = useRef(false);
  const autoTutor = useRef(false);
  const focusPractice = useRef(false);
  const restored = useRef(-1);
  const conflict = useRef(null);

  useEffect(() => () => write.current?.abort(), []);
  useEffect(() => { if (assessmentState === 'confirmed') focusResult(); }, [assessmentState, focusResult]);
  useEffect(() => {
    if (saveState === 'saved' && focusPractice.current) {
      focusPractice.current = false;
      focusResult();
    }
  }, [saveState, focusResult]);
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
  const published = data?.publishedLesson;
  const example = storedSession?.authoredExample && storedSession.sourceId === 'sample:math' && storedSession.provider === 'Visionary authored samples'
    ? sample(locale).concepts.find(concept => concept.id === storedSession.concept &&
        concept.id === 'sample:' + storedSession.authoredExample + ':concept' &&
        concept.provenance.version === storedSession.sourceVersion && concept.provenance.version === storedSession.criteriaVersion)
    : null;
  const practice = (example || published?.study) && !closed ? data.practice : undefined;
  const editingPractice = Boolean(practice && practiceChoice && matchesPracticeDraft(practiceChoice, data));
  const replacedPractice = data && practiceChoice && !editingPractice ? practiceChoice : null;
  const replacedChoice = data && choice && !editedChoice ? choice : replacedPractice;
  const positionConflict = (!closed && saveState === 'conflict') ||
    Boolean(replacedChoice && saveState !== 'saving' && assessmentState !== 'sending');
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
      if (resultScrollTop.current === main.scrollTop) {
        lastReading.current = measureLessonPosition(region, stage);
        return;
      }
      resultScrollTop.current = null;
      timer = window.setTimeout(() => {
        if (repositioning.current || resultScrollTop.current === main.scrollTop) return;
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

  const retry = <ProductAction variant="primary" disabled={offline} busy={read.isFetching && !read.isPaused} onClick={refresh}>{t('Try again')}</ProductAction>;
  const topicRoute = published && '/dashboard/learn?' + new URLSearchParams({ node: published.topicId });
  const backLabel = t(topicRoute ? 'Back to topic' : 'Back to Learn');
  const back = <ProductAction to={topicRoute || '/dashboard/learn'}>{backLabel}</ProductAction>;
  const backQuiet = <ProductAction variant="quiet" className="v-study-back" to={topicRoute || '/dashboard/learn'}>
    <ArrowLeft size={16} className="shrink-0" strokeWidth={1.75} aria-hidden="true" />{backLabel}
  </ProductAction>;

  if (read.error?.code === 'curriculum_source_changed' || saveState === 'edition' || tutor.status === 'edition') return <ProductPanel
      className="v-study-workspace v-study-state-panel" aria-labelledby="resume-edition-title">
    <ProductState icon={BookOpen} headingLevel={1} titleId="resume-edition-title" title={t('This lesson uses an earlier edition')}
      description={t('Your saved position is retained. Open the current published topic to continue.')} live="alert" actions={back} />
  </ProductPanel>;

  if (lessonAccessLost(read.error) || saveState === 'unavailable' || tutor.status === 'unavailable') return <ProductPanel
      className="v-study-workspace v-study-state-panel" aria-labelledby="resume-missing-title">
    <ProductState icon={BookOpen} headingLevel={1} titleId="resume-missing-title" title={t('Can’t open this lesson')}
      description={t('Choose another lesson in Learn.')} actions={back} />
  </ProductPanel>;

  if (state === 'pending') return <ProductPanel className="v-study-workspace v-study-state-panel" role="status" aria-busy="true"
      aria-labelledby="resume-loading-title">
    <h1 id="resume-loading-title" className="v-study-state-title">{t('Lesson')}</h1>
    <WorkspaceSkeleton label={t('Checking your saved position…')} variant="compact" rows={3} />
  </ProductPanel>;

  if (!data) return <ProductPanel className="v-study-workspace v-study-state-panel" aria-labelledby="resume-error-title">
    <ProductState icon={state === 'paused-empty' ? CloudOff : RotateCcw} headingLevel={1} titleId="resume-error-title"
      title={t(state === 'paused-empty' ? 'You’re offline' : 'Lesson didn’t load')} live={state === 'paused-empty' ? 'status' : 'alert'}
      description={t(state === 'paused-empty' ? 'Reconnect to open your saved study.' : 'Check your connection and try again.')}
      actions={<>{retry}{backQuiet}</>}>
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
  // A source-only topic has a reading and workspace links, but no assessment.
  // Always retain a saved or selected step, including during a revision change.
  const views = lessonViews.filter(item => {
    if (item.id === displayedStep || item.id === data.effectiveStep) return true;
    if (item.id === 'check') return Boolean(question || published?.study || example || lastAssessment);
    if (item.id === 'review') return Boolean(!published || published.study || lastAssessment);
    return true;
  });
  const stepNumber = views.findIndex(item => item.id === displayedStep) + 1;
  const view = views[stepNumber - 1];
  const stepLabel = t('Step {number} of {total}', { number: stepNumber, total: views.length });
  const stepsLocked = stale || editsLocked || tutor.dirty || tutor.locked;
  const questionVisible = question && (view.id === 'check' || imported && view.id === 'practice');
  const practiceStep = view.id === 'practice' ? practice : undefined;
  const checkStatus = session.phase === 'explain' ? 'Preparing your check…' : phaseDescription(session.phase, session.status);
  const practiceSelection = editingPractice ? practiceChoice.selection : practice?.selection ?? null;
  const editedPractice = editingPractice && practiceSelection !== (practice.selection ?? null);
  // A save can conflict before the next read reveals whether the question changed.
  const conflictChoice = replacedChoice ?? (editedChoice && answer !== savedAnswer ? choice : editedPractice ? practiceChoice : null);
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
  const sessionTitle = published?.title ?? earlier?.title ?? example?.title ?? conceptLabel(session.concept);
  const [titleMain, titleDeck] = splitLessonTitle(sessionTitle);

  return <ProductPanel ref={panel} variant="plain" className="v-study-workspace v-study-lesson" aria-labelledby="resume-session-title">
    {(!closed || replacedChoice) && <SaveLessonEdits dirty={Boolean(replacedChoice) || !doubtOpen && dirty || tutor.dirty}
      state={positionConflict ? 'conflict' : tutor.saving || tutor.dirty ? tutor.status : saveState}
      ready={!closed && !restoring && !stale && !assessmentPending && !tutor.overLimit}
      save={() => tutor.dirty ? tutor.save() : savePosition()} />}
    <header data-lesson-anchor="lesson-heading" className="v-study-head">
      <div className="v-study-topline">
        {backQuiet}
        {published && !closed && !doubtOpen && <ProductAction className="v-study-doubt"
          disabled={stale || editsLocked || dirty || tutor.dirty || tutor.locked} onClick={openDoubt}>
          {t('Ask a doubt')}
        </ProductAction>}
      </div>
      <p className="v-study-eyebrow">
        <span>{example ? learningCatalogueCopy(locale)('Visionary example')
          : earlier ? deviceTransferCopy(locale, imported ? 'Imported lesson draft' : 'Restored lesson draft')
            : t('Lesson')}</span>
        {published && <span className="v-study-phase" data-phase={closed ? 'closed' : session.phase}>
          {t(phaseKey(session.phase, session.status))}
        </span>}
      </p>
      <h1 id="resume-session-title" className="v-study-title" lang={published?.locale ?? earlier?.locale}>
        <span className="v-study-title-main">{titleMain}</span>
        {titleDeck && <span className="v-study-title-deck">{titleDeck}</span>}
      </h1>
      {published && published.trail.length > 0 && <ol className="v-study-trail" aria-label={t('Lesson context')}>
        {published.trail.map((part, index) => <li key={index} lang={published.locale}>{part}</li>)}
      </ol>}
      {(imported && !closed || closed || session.phase === 'review_suggested' || lastAssessment?.passed === false || !published && session.phase === 'check_passed') &&
        <p className="v-study-status" role="status">{imported && !closed
          ? deviceTransferCopy(locale, 'Your earlier draft is saved to your account. This lesson has no verified assessment.')
          : t(lastAssessment?.passed === false ? 'That choice did not pass the check.' : phaseDescription(session.phase, session.status))}</p>}
    </header>

    {stale && <p className="v-notice mt-4" role="status">{t(offline
      ? 'You are offline. Reconnect to save changes to this lesson.'
      : state === 'reconnecting' ? 'Checking your saved position…'
        : 'You are viewing the last confirmed position. Reconnect or retry before saving.')}</p>}

    {!doubtOpen && published && <progress className="lesson-position" aria-label={t('Lesson view')}
      aria-valuetext={stepLabel} value={stepNumber} max={views.length} />}
    {!doubtOpen && <div className="v-study-steps" role="group" aria-label={t('Lesson view')}>
      {views.map((item, index) => <ProductAction key={item.id} variant="quiet"
        aria-pressed={item.id === view.id} aria-controls="lesson-view"
        disabled={stepsLocked} onClick={() => select(item.id)}>
        <span className="v-study-step-index" aria-hidden="true">{index + 1}</span>
        <span className="v-study-step-label">{t(lessonStepLabel[item.id])}</span>
      </ProductAction>)}
    </div>}
    {doubtOpen && <LessonDoubt tutor={tutor} heading={doubtHeading} disabled={stale || restoring} t={t} />}
    {!doubtOpen && <section id="lesson-view" ref={anchor} data-lesson-anchor="lesson-view" aria-labelledby="resume-view-title" className="v-lesson-reading-pane">
      <div className="v-lesson-stage">
        <h2 id="resume-view-title" aria-labelledby="lesson-stage-name" aria-describedby="lesson-step-position" data-type="section" ref={resultHeading} tabIndex={-1} className="v-study-stage-title">
          <span id="lesson-step-position" className="v-lesson-counter">{stepLabel}</span>
          <span id="lesson-stage-name" className="v-lesson-stage-name">{t(lessonStepLabel[view.id])}</span>
        </h2>
        <div className="v-lesson-picker">
          <select aria-label={t('Lesson steps')} aria-controls="lesson-view" value={view.id}
            disabled={stepsLocked} onChange={event => select(event.target.value)}>
            {views.map(item => <option key={item.id} value={item.id}>{t(lessonStepLabel[item.id])}</option>)}
          </select>
          <ChevronDown className="shrink-0" size={16} strokeWidth={1.75} aria-hidden="true" />
        </div>
      </div>
      {imported?.stage === 'practice' && view.id === 'practice' && <p className="v-muted mt-2">
        {deviceTransferCopy(locale, 'Practice round {round}', { round: imported.practiceRound + 1 })}
      </p>}
      {questionVisible ? <fieldset data-lesson-anchor="lesson-question" className="mt-3 min-w-0" disabled={closed || stale || editsLocked}>
        <legend className="font-medium break-words" lang={published?.locale}>{question.prompt}</legend>
        {question.options.map((option, index) => <label key={index} className="v-study-choice">
          <input type="radio" name={`check-${session.id}`} checked={answer === index} onChange={() => selectAnswer(index)} />
          <span className="min-w-0 break-words" lang={published?.locale}>{option}</span>
        </label>)}
        {!imported && <p className="v-muted mt-2 text-sm">{t('Your choice is saved as a draft until you submit it.')}</p>}
        {answer !== null && <ProductAction variant="quiet" onClick={() => selectAnswer(null)}
          disabled={stale || editsLocked}>{t('Clear selection')}</ProductAction>}
      </fieldset> : practiceStep ? <LessonPractice practice={practice} selection={practiceSelection} locale={locale} t={t}
        runtime={practiceRuntime} notice={hintFailure === practice.round}
        sourceLocale={published?.locale}
        disabled={stale || editsLocked} onSelect={selection => {
          beginEdit();
          setPracticeChoice(practiceAnswerDraft(data, selection, locale));
        }} onAction={savePosition} />
        : view.id === 'practice' && earlierPractice ? <div className="mt-3" lang={attachment.locale}>
          <p className="text-sm font-medium">{deviceTransferCopy(locale, 'Earlier practice draft')}</p>
          <p className="mt-2 break-words">{earlierPractice.question.prompt}</p>
          {earlierPractice.selection !== undefined && <p className="v-muted mt-1 break-words">
            {earlierPractice.question.options[earlierPractice.selection]}
          </p>}
        </div> : view.id === 'explain' && earlier?.explanation ? <div className="mt-3">
          <p className="text-sm font-medium">{deviceTransferCopy(locale, 'Saved explanation')}</p>
          <p className="v-reading mt-2 whitespace-pre-wrap break-words" lang={earlier.locale}>{earlier.explanation}</p>
        </div> : view.id === 'explain' && published ? <div className="mt-3 space-y-4">
          {!closed && !stale && exampleFor(published.title, studyArt({ subject: published.trail[0] })) &&
            <ProductAction variant="quiet" to={examplePath('learn',published.topicId)} disabled={editsLocked || dirty || tutor.dirty}>
              {lessonCopy(locale)('Explore in 3D')}<ArrowRight size={17} aria-hidden="true"/>
            </ProductAction>}
          {tutor.state?.explanation?.status !== 'ready' && <PublishedStudySource lesson={published} locale={locale} t={t} />}
          <div data-lesson-anchor="lesson-tutor">
            <LiveLessonTutor tutor={tutor} disabled={stale || editsLocked || dirty || closed} t={t} />
          </div>
          {tutor.state?.explanation?.status === 'ready' && <details data-lesson-anchor="lesson-source" open={disclosure === 'source-reading'}
            onToggle={event => toggleReadingPanel(event, 'source-reading')} className="v-study-source-disclosure">
            <summary className="v-study-disclosure">{t('Source and reading')}</summary>
            <PublishedStudySource lesson={published} locale={locale} t={t} />
          </details>}
        </div>
          : view.id === 'build' && published && !closed ? null
          : <p className={view.id === 'explain' ? 'v-reading mt-3' : 'v-study-fallback mt-3'}>{view.id === 'explain' && example ? example.explanation
            : t(published?.study && !closed && view.id === 'check' ? checkStatus
              : published?.study && !closed && view.id === 'practice' ? 'Finish the lesson check to open these practice questions.'
                : view.description)}</p>}
      {lastAssessment?.feedback && ['explain', 'review'].includes(view.id) &&
        <p className="v-study-feedback" lang={published?.locale}>{lastAssessment.feedback}</p>}
      {earlier && data.resume?.representation && <details data-lesson-anchor="lesson-model" open={disclosure === 'saved-model'}
          onToggle={event => toggleReadingPanel(event, 'saved-model')} className="mt-4">
        <summary className="v-study-disclosure">{deviceTransferCopy(locale, 'Saved model settings')}</summary>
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
          {t('Concept representation')}<ChevronDown size={16} strokeWidth={1.75} aria-hidden="true" className={representationOpen ? 'shrink-0 rotate-180' : 'shrink-0'} />
        </ProductAction>
        <div id="resume-representation" className="mt-3" hidden={!representationOpen}>
          {representationOpen && <LearningRepresentation accountSave descriptors={example.representations} contentLocale={example.locale}
            value={representation} disabled={stale || editsLocked}
            onChange={patch => { beginEdit(); setRepresentationEdits(previous => ({ ...previous, ...patch })); }} />}
        </div>
      </div>}
      {earlier?.earlierAttempts && <EarlierLessonAnswers earlier={earlier} locale={locale} />}
      <div data-lesson-anchor="lesson-links" className="v-study-links">
        {view.id === 'explain' && !closed && !imported && (question || published?.study && session.phase === 'explain') &&
          <ProductAction variant="primary" disabled={stepsLocked} onClick={() => {
            select('check');
            focusResult();
          }}>{t('Go to check')}<ArrowRight size={16} className="shrink-0" strokeWidth={1.75} aria-hidden="true" /></ProductAction>}
        {!stale && data.classroom && <EarlierLessonClassroom classroom={data.classroom} locale={locale} />}
        {published && view.id === 'build' && !closed
          ? <ProductAction variant="primary" to={'/dashboard/build?' + new URLSearchParams({ learning: session.id })}>
            {t('Apply this topic in a project')}<ArrowRight size={16} className="shrink-0" strokeWidth={1.75} aria-hidden="true" />
          </ProductAction>
          : view.to && !(published && view.id === 'explain') && !practiceStep?.question && <ProductAction to={view.to}>{t(view.action)}<ArrowRight size={16} className="shrink-0" strokeWidth={1.75} aria-hidden="true" /></ProductAction>}
        {!(published && !closed) && <ProductAction variant="quiet" to={'/dashboard/ask?learning=' + encodeURIComponent(session.id)}>{t('Ask about this lesson')}</ProductAction>}
      </div>
      <TutorSaveNotice tutor={tutor} disabled={stale || restoring} t={t} />
    </section>}

    {published && !closed && !doubtOpen && <div className="v-study-voice"><LiveVoiceControls uid={scope.accountId} workspaceId={workspaceId}
      sessionId={'lesson-' + session.id} locale={locale} enabled={!stale && !restoring}
      onTurn={() => { void read.refetch(); }} /></div>}

    {positionConflict && !rechecking && (!doubtOpen || replacedChoice) ? <div className="v-notice mt-4" tabIndex={-1} ref={conflict}>
      <p role="alert">{t(replacedPractice ? 'Practice changed. You can copy your answer before loading your saved place.'
        : replacedChoice ? 'The saved check changed. You can copy your draft before loading your saved place.'
        : 'This lesson changed on another device. Your selected view is still here.')}</p>
      {conflictChoice && <div role="group" aria-labelledby="lesson-unsaved-answer" className="mt-3 space-y-1 text-sm">
        <p id="lesson-unsaved-answer" className="font-medium">{t('Your unsaved answer')}</p>
        <p className="select-text break-words" lang={conflictChoice.locale}>{conflictChoice.question.prompt}</p>
        <p className="select-text break-words" lang={conflictChoice.selection === null ? undefined : conflictChoice.locale}>
          {conflictChoice.selection === null ? t('Selection cleared') : conflictChoice.question.options[conflictChoice.selection]}
        </p>
      </div>}
      <div className="mt-3 flex flex-wrap gap-2">
        <ProductAction disabled={offline || read.isPaused} busy={read.isFetching && !read.isPaused}
          onClick={() => resolveConflict(false)}>{t('Load saved place')}</ProductAction>
        {!replacedChoice && <ProductAction disabled={offline || rechecking || read.isFetching || read.isPaused}
          onClick={() => resolveConflict(true)}>{t('Keep this view')}</ProductAction>}
      </div>
    </div> : !doubtOpen && <footer data-lesson-anchor="lesson-actions" className="v-study-actions">
      {!closed && <ProductAction variant={saveState === 'retry' || imported ? 'primary' : 'quiet'}
        disabled={restoring || stale || assessmentPending || tutor.dirty || tutor.locked} busy={saving} onClick={() => savePosition()}>
        <Bookmark size={16} className="shrink-0" strokeWidth={1.75} aria-hidden="true" />
        <LessonSaveText text={saveLabel} labels={[t('Save my place'), t('Retry saving position'), t('Retry practice action')]} />
      </ProductAction>}
      {!closed && !imported && (assessmentPending || question && view.id === 'check') &&
        <ProductAction variant="primary" busy={assessing}
          disabled={restoring || stale || saving || tutor.dirty || tutor.locked || saveState === 'retry' || !assessmentPending && answer === null} onClick={submitAnswer}>
          {t(assessmentState === 'retry' ? 'Retry submission' : 'Submit answer')}
        </ProductAction>}
      {!closed && assessmentState === 'retry' && <p className="v-muted v-study-action-alert" role="alert">{t('Your submission could not be confirmed. Retry to check its result.')}</p>}
      {!stale && !closed && <LessonSaveText className="v-study-save-status" role="status"
        text={saveText} labels={[savingText, savedText, unconfirmedText]} />}
      {stale && retry}
    </footer>}
  </ProductPanel>;
}
