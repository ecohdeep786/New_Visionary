import CourseArtwork from '@/components/ui/CourseArtwork';
import { HomeHeading, HomeCover } from '@/components/dashboard/HomeFeature';
import { homeSubjects } from '@/lib/subjectProgress';
import { useSubjectProgress } from '@/hooks/useSubjectProgress';
import { subjectCopy } from '@/lib/subjectCopy';
import { SubjectProgress } from '@/components/dashboard/SubjectProgress';
import { HomeUpdates, HomeSearch } from '@/components/dashboard/HomeWorkspace';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { onlineManager } from '@tanstack/react-query';
import { ArrowRight, BookOpen, ChevronRight, CircleAlert, ClipboardList, CloudOff, FilePenLine, GraduationCap, History, MessageCircle, Play, SquareTerminal } from 'lucide-react';
import HomeCollection from '@/components/dashboard/HomeCollection';
import LessonArtwork from '@/components/dashboard/LessonArtwork';
import { WorkspaceSkeleton } from '@/components/ui/WorkspaceFeedback';
import SubjectGlyph from '@/components/ui/SubjectGlyph';
import StudyArt from '@/components/ui/StudyArt';
import { HomeClassArtwork, HomeReadingArtwork, HomeSubjectArtwork } from './HomeArtwork';
import HomeFeedback from './HomeFeedback';
import LessonFeature from '@/components/dashboard/LessonFeature';
import ReadingPlaceHelp from '@/components/dashboard/ReadingPlaceHelp';
import { needsReadingSupport } from '@/services/personalCurriculum';
import ProductAction from '@/components/ui/ProductAction';
import ReadRecovery, { RetryRead } from '@/components/dashboard/ReadRecovery';
import { recoveryText } from '@/lib/readRecovery';
import RequestReference from '@/components/ui/RequestReference';
import { AvatarFace } from '@/components/ProfileAvatar';
import { AssignmentDueDate } from '@/components/dashboard/ClassroomAssessment';
import { useClassroomHome } from '@/hooks/useClassroomHome';
import WorkspaceInvite from '@/components/dashboard/WorkspaceInvite';
import { usePracticeQueue } from '@/hooks/usePracticeQueue';
import { useCurriculumOutline, useCurriculumProgress } from '@/hooks/useCurriculumProgress';
import { useConnectedWorkspace } from '@/hooks/ConnectedWorkspaceProvider';
import { useCareerAction } from '@/hooks/useCareerAction';
import { useHomeActivity } from '@/hooks/useHomeActivity';
import { classroomCopy } from '@/lib/classroomCopy';
import { sortByDeadline } from '@/lib/teacherCalendar';
import { connectedSurfaceCopy } from '@/lib/connectedSurfaceCopy';
import { personalCurriculumCopy } from '@/lib/personalCurriculumCopy';
import { homeCopy } from '@/lib/homeCopy';
import { projectCopy } from '@/lib/projectCopy';
import { projectSourceCopy } from '@/lib/projectSourceCopy';
import { workspaceText } from '@/lib/workspaceStrings';
import { guideContinuityCopy } from '@/lib/guideContinuityCopy';
import { primaryWorkspaceCopy } from '@/lib/primaryWorkspaceCopy';
import { lessonDisplayTitle, lessonStepLabel, readingContext } from '@/lib/learningSessionPresentation';
import { learningArtworkProfile } from '@/lib/learningArtwork';
import { dateLocale } from '@/lib/datetime';
import { currentPlanDeferralLabel } from '@/lib/homeEngagement';
import { classroomHomeKinds } from '@/services/continuityClient';
import { activeClasswork, classroomLink } from '@/services/classroomClient';
import { readLessonEvidence } from '@/lib/lessonEvidence';
import { examplePath } from '@/lib/curriculumLinks';
import { studyArt } from '@/lib/studyArt';
import './student-home-continuity.css';

const subscribeOnline = callback => onlineManager.subscribe(callback);
const isOnline = () => onlineManager.isOnline();
const onlineOnServer = () => true;
const unavailable = error => [400, 401, 403, 404, 409, 410].includes(error?.status);
const byDueDate = (left, right) => String(left.dueDate ?? '9999').localeCompare(String(right.dueDate ?? '9999'));
const DAY = 86400000;

const classroomLabel = action => ({
  CLASSWORK: action.step === 'study' ? 'Continue private study' : 'Continue classwork',
  CLASSROOM_PREPARATION: 'Continue preparation',
  TEACHING_PREPARATION: 'Continue preparation',
  CLASSROOM_REVIEW: action.queued ? 'Review submission' : 'Continue review',
  CLASSROOM_ASSIGNMENT: 'View assignment',
}[action.kind]);

/* Saved recency is presentation only; the timestamp always comes from the
   server record. */
function savedRecency(locale, t, updatedAt) {
  if (!updatedAt) return '';
  const then = new Date(updatedAt);
  if (Number.isNaN(then.getTime())) return '';
  const day = date => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const days = Math.round((day(new Date()) - day(then)) / DAY);
  if (days <= 0) return t('Saved today');
  if (days === 1) return t('Saved yesterday');
  return t('Saved {date}', { date: new Intl.DateTimeFormat(dateLocale(locale), { dateStyle: 'medium' }).format(then) });
}

function daysUntil(dueDate) {
  if (!dueDate) return 99;
  const [y, m, d] = String(dueDate).split('-').map(Number);
  if (!y || !m || !d) return 99;
  const now = new Date();
  const start = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((Date.UTC(y, m - 1, d) - start) / DAY);
}

function practiceSummaryFor(practice, t) {
  const count = practice.due.length;
  return practice.hasNextPage
    ? t('At least {count} lessons are ready for review.', { count })
    : t(count === 1 ? '1 lesson is ready for review.' : '{count} lessons are ready for review.', { count });
}

function HomeState({ tone = 'info', message, referenceId, locale, actions }) {
  const Icon = tone === 'offline' ? CloudOff : tone === 'error' ? CircleAlert : BookOpen;
  return <div className="sp-state" data-tone={tone} role={tone === 'error' ? 'alert' : 'status'}>
    <span className="sp-state-icon" aria-hidden="true"><Icon size={20} strokeWidth={1.75} /></span>
    <div className="sp-state-copy">
      <p>{message}</p>
      <RequestReference id={referenceId} locale={locale} />
      {actions && <div className="sp-state-actions">{actions}</div>}
    </div>
  </div>;
}

// The saved curriculum reading is authoritative. A lesson on this device
// can refine its destination only for this account, release and chapter.
function SavedReading({ accountId, workspaceId, edition, reading, subject, position, locale }) {
  const [scene, setScene] = useState(null);
  const { title, nodeId, trail, updatedAt } = reading;
  const chapter = trail[2].title;
  const t = connectedSurfaceCopy(locale);
  const to = '/dashboard/learn?' + new URLSearchParams({ node: nodeId });
  useEffect(() => {
    const saved = readLessonEvidence(accountId, workspaceId, nodeId);
    if (!edition || saved.version !== edition || !saved.model || saved.model === 'reading') return;
    let active = true;
    // Keep the authored lesson catalogue off the initial Home loading path.
    void import('@/lib/chapterExamples').then(({ exampleFor, exampleContent, exampleSettings }) => {
      if (!active || exampleFor(title, studyArt({ subject: subject.title })) !== saved.model) return;
      const teach = saved.locale || locale;
      const total = exampleContent(saved.model, teach).settings.length + 2;
      if (!Number.isInteger(saved.step) || saved.step < 0 || saved.step >= total) return;
      const setting = saved.step ? Math.min(saved.step - 1, total - 3) : exampleSettings(saved.model);
      setScene({ to: examplePath('learn', nodeId, { teach, frame: String(saved.step) }),
        number: saved.step + 1, total, model: saved.model, setting });
    }).catch(() => { /* The confirmed reading remains usable without the scene bundle. */ });
    return () => { active = false; };
  }, [accountId, workspaceId, edition, nodeId, title, subject.title, locale]);
  const location = scene ? t('Step {number} of {total}', scene)
    : position ? subjectCopy(locale)('chapter', position) : savedRecency(locale, t, updatedAt);
  const label = <>
    <span className="sr-only">{t('Continue learning')} · </span>
    <bdi>{subject.title}</bdi>{title !== chapter && <> · <bdi>{title}</bdi></>}{location && <span>{' · ' + location}</span>}
  </>;
  return <LessonFeature id="home-next-step" reading={reading} model={scene?.model} setting={scene?.setting}
    label={label} title={chapter} lang={subject.source?.medium} to={scene?.to || to}>
    {scene && <Play size={16} strokeWidth={1.5} fill="currentColor" aria-hidden="true" />}
    {personalCurriculumCopy(locale)('Continue')}
    {!scene && <ArrowRight size={17} aria-hidden="true" />}
  </LessonFeature>;
}

export default function StudentHome({ account, active, locale, recommendation, setupContext = [] }) {
  const work = useHomeActivity({ personId: account.id, workspaceId: active.id, role: 'student', locale });
  const navigate = useNavigate();
  const { workspaces, selectWorkspace } = useConnectedWorkspace();
  const [switching, setSwitching] = useState(false);
  const [switchError, setSwitchError] = useState(false);
  const [unconfirmedReminder, setUnconfirmedReminder] = useState(null);
  const [reminderSaved, setReminderSaved] = useState(false);
  const deferral = useCareerAction();
  const online = useSyncExternalStore(subscribeOnline, isOnline, onlineOnServer);
  const t = connectedSurfaceCopy(locale);
  const home = homeCopy(locale);
  const classes = classroomCopy(locale);
  const curriculum = personalCurriculumCopy(locale);
  const guide = guideContinuityCopy(locale);
  const project = projectCopy(locale);
  const projectSource = projectSourceCopy(locale);
  const primary = primaryWorkspaceCopy(locale);
  const classScope = { personId: account.id, workspaceId: active.id, role: 'student', locale, detailLimit: 4 };
  const classroom = useClassroomHome(classScope);
  const practice = usePracticeQueue();
  const subjectsQuery = useCurriculumOutline(account.id, active.id);
  const place = useCurriculumProgress(account.id, active.id, true, { includeRecent: true });

  /* ── Continuation object ─────────────────────────────────────────────── */
  const checking = recommendation.isPending && !recommendation.isPaused;
  const action = recommendation.isError || recommendation.isPaused ? null : recommendation.data;
  const firstStep = action?.kind === 'FIRST_STEP';
  const due = action?.kind === 'PRACTICE';
  const lesson = action?.kind === 'LEARN' || due;
  const reading = action?.kind === 'CURRICULUM';
  const studentProject = action?.kind === 'BUILD';
  const ask = action?.kind === 'ASK';
  const isClassroom = classroomHomeKinds.includes(action?.kind);
  const subject = reading && action.subtitle ? action.subtitle.split(' › ')[0] : '';
  const rawTitle = action?.title || '';
  // Break only at a complete equation, never inside a verified title.
  const concept = lesson ? rawTitle.replace(/\s+[a-z]?x(?:²|\^2)\s*[-+]\s*.+?=\s*0(?:\s*\(.+\))?$/iu, '').trim() : rawTitle;
  const displayTitle = (lesson || reading) ? lessonDisplayTitle(concept || rawTitle) : rawTitle;
  const targetWorkspace = action?.targetWorkspaceId;
  const targetName = targetWorkspace && workspaces.find(row => row.id === targetWorkspace)?.name;
  const detail = firstStep ? null
    : reading ? null
      : due ? t('Your lesson is ready for review.')
        : lesson ? t(lessonStepLabel[action.step])
          : studentProject ? (action.step === 'run' ? projectSource('Run logs') : project(action.step === 'history' ? 'Version history' : 'Your working document'))
            : action?.subtitle || null;
  const kicker = !action || firstStep ? ''
    : isClassroom ? (action.dueSoon ? classes('Assignment due soon')
      : action.queued && action.kind === 'CLASSROOM_REVIEW' ? classes('Awaiting review') : classes('Assignments'))
      : studentProject ? t('Project')
        : due ? t('Practice due') : t('In progress');
  const ActivityIcon = studentProject ? (action.step === 'history' ? History : action.step === 'run' ? SquareTerminal : FilePenLine)
    : ask ? MessageCircle : isClassroom ? ClipboardList : BookOpen;
  const meta = action && !firstStep && !action.queued ? savedRecency(locale, t, action.updatedAt) : '';
  const context = action && !firstStep
    ? [reading ? readingContext(action) : detail, targetName ? t('Workspace: {name}', { name: targetName }) : null, meta].filter(Boolean).join(' · ')
    : '';
  const tone = !action || firstStep ? 'neutral'
    : learningArtworkProfile([rawTitle, subject, detail].filter(Boolean).join(' ')).color;
  const primaryLabel = firstStep ? t('Choose a subject') : due ? t('Review lesson')
    : lesson ? t('Continue learning') : studentProject ? t('Continue project')
      : ask ? guide('Continue draft') : reading ? t('Continue reading')
        : isClassroom ? classes(classroomLabel(action)) : t('Continue');
  const planReminders = action && !firstStep ? (action.secondary || []).filter(item => item.reminder) : [];

  function defer(reminder) {
    if (!isOnline() || deferral.pending) return;
    setReminderSaved(false);
    setUnconfirmedReminder(reminder);
    void deferral.run(reminder.day + ':' + reminder.stepKey, async commandId => {
      try {
        await recommendation.deferReminder(reminder, commandId);
        setReminderSaved(true);
        setUnconfirmedReminder(null);
      } catch (error) {
        if ([400, 401, 403, 404, 409].includes(error?.status)) {
          setUnconfirmedReminder(null);
          void recommendation.refetch();
        }
        throw error;
      }
    });
  }
  const deferralDisabled = !online || Boolean(unconfirmedReminder);
  async function openInWorkspace() {
    const from = window.location.href;
    setSwitching(true);
    setSwitchError(false);
    try {
      if (await selectWorkspace(targetWorkspace) && window.location.href === from) navigate(action.route);
      else if (window.location.href === from) setSwitchError(true);
    } finally {
      setSwitching(false);
    }
  }

  /* ── Due next (real due work only) ───────────────────────────────────── */
  const local = !action?.targetWorkspaceId || action.targetWorkspaceId === active.id;
  const heroAssignmentId = local && classroomHomeKinds.includes(action?.kind) ? action?.activityId : null;
  const classDenied = unavailable(classroom.classes.error);
  const classRows = classDenied ? [] : classroom.rows.filter(row => !unavailable(row.error));
  const activityClass = heroAssignmentId && classRows.find(row => action.route.split('?')[0] === classroomLink(row.classId));
  const activeDue = [];
  const feedbackItems = [];
  for (const row of classRows) {
    for (const item of row.assignments ?? []) {
      if (activeClasswork(item)) activeDue.push({ ...item, row });
      else if (item.submissionId && ['graded', 'returned'].includes(item.state)) feedbackItems.push({ ...item, row });
    }
  }
  sortByDeadline(activeDue);
  feedbackItems.sort(byDueDate);
  const tasks = activeDue.filter(item => {
    // A saved submission and an unstarted assignment have different identifiers.
    const currentId = action?.kind === 'CLASSWORK' ? item.submissionId : item.assignmentId;
    return !(heroAssignmentId && currentId === heroAssignmentId);
  });
  const practiceDue = practice.due.length;
  const showPractice = (practiceDue > 0 || practice.hasNextPage) && Boolean(practice.data) && !practice.isError && !practice.isPaused
    && !(local && action?.kind === 'PRACTICE');
  const practiceUnavailable = practice.isError || practice.isPaused || practice.currentPracticeUnavailable;
  const partialDue = classroom.more || (classroom.classes.data?.items?.length ?? 0) > classroom.rows.length
    || classroom.rows.some(row => row.detail?.nextAfter);
  const practiceSummary = practiceDue > 0 ? practiceSummaryFor(practice, t) : null;

  /* ── Today priority ───────────────────────────────────────────────────── */
  // Server data decides what matters now: a class task due within a week, then
  // new teacher feedback, then due practice. Recent drafts remain available as
  // a quiet secondary action instead of becoming the default hero.
  const dueWord = item => {
    if (!item?.dueDate) return t('Next class task');
    const days = daysUntil(item.dueDate);
    if (days < 0) return t('Overdue');
    if (days === 0) return t('Due today');
    if (days === 1) return t('Due tomorrow');
    return t('Due soon');
  };
  const classTask = activeDue.find(item => item.dueDate && daysUntil(item.dueDate) <= 7) || null;
  const feedbackTask = feedbackItems[0] || null;
  const fallbackClassTask = activeDue[0] || null;
  const taskToday = item => item ? {
    kind: 'classwork', row: item.row, title: item.title, dueDate: item.dueDate,
    meta: [item.row.subject, item.row.name, item.state === 'draft' ? classes('Draft saved')
      : item.state === 'returned' ? classes('Returned for revision') : null].filter(Boolean).join(' · '),
    kicker: dueWord(item),
    route: classroomLink(item.row.classId, { assignment: item.assignmentId, submission: item.submissionId }),
    primaryLabel: classes('Open classwork'),
  } : null;
  const feedbackToday = feedbackTask ? {
    kind: 'feedback', row: feedbackTask.row, title: feedbackTask.title,
    meta: [feedbackTask.row.subject, feedbackTask.row.name].filter(Boolean).join(' · '),
    kicker: t('Feedback ready'),
    route: classroomLink(feedbackTask.row.classId, { assignment: feedbackTask.assignmentId, submission: feedbackTask.submissionId }),
    primaryLabel: t('Review feedback'),
  } : null;
  const practiceToday = showPractice && practiceDue > 0 ? {
    kind: 'practice', title: t('Practice due'), meta: practiceSummary,
    kicker: null,
    route: '/dashboard/practice', primaryLabel: t('Open Practice'),
  } : null;
  const todayPriority = recommendation.disabled ? null
    : classTask ? taskToday(classTask) : feedbackToday || practiceToday || taskToday(fallbackClassTask);
  const remainingTasks = todayPriority?.kind === 'classwork'
    ? tasks.filter(item => classroomLink(item.row.classId, { assignment: item.assignmentId, submission: item.submissionId }) !== todayPriority.route)
    : tasks;
  const dueShown = remainingTasks.slice(0, 2);
  const showPracticeRow = showPractice && todayPriority?.kind !== 'practice';
  const dueRows = remainingTasks.length > 0 || showPracticeRow;
  const showDue = Boolean(dueRows || practiceUnavailable || (!recommendation.disabled && partialDue));

  /* ── Your subjects ───────────────────────────────────────────────────── */
  const subjectDenied = unavailable(subjectsQuery.error);
  const subjectData = subjectDenied ? null : subjectsQuery.data;
  const subjectStale = Boolean(subjectData) && (subjectsQuery.isError || subjectsQuery.isPaused) && !subjectDenied;
  const savedPlaces = place.isSuccess && !place.isPaused ? place.data : null;
  const progress = useSubjectProgress(account.id, active.id,
    subjectsQuery.isSuccess && !subjectsQuery.isPaused && subjectData?.release?.manifestDigest, savedPlaces);
  const subjectList = subjectData?.status === 'ready'
    ? [...subjectData.subjects].sort((left, right) => Number(right.preferred) - Number(left.preferred))
    : [];
  const preview = homeSubjects(subjectList, savedPlaces, progress.index);
  const repeatedTitles = new Set(subjectList.filter((item, index) =>
    subjectList.findIndex(row => row.title === item.title) !== index).map(item => item.title));
  const selection = subjectData?.selection;
  const classMatch = /^(?:class-|Class\s+)(\d+)$/i.exec(selection?.classLevel || '');
  const grade = classMatch ? curriculum('Class {number}', { number: classMatch[1] }) : selection?.exam;
  const board = selection?.board || (selection?.exam !== grade ? selection?.exam : '');
  const subjectContext = [...new Set([grade, board, subjectData?.release?.academicYear].filter(Boolean))].join(' · ');

  /* ── Your classes (confirmed memberships only) ───────────────────────── */
  const classFailed = classDenied || (classroom.classes.isError && !classroom.classes.data) ||
    (classroom.rows.length > 0 && !classRows.length);
  const classPaused = classroom.classes.isPaused && !classroom.classes.data;
  const checkingClasses = classroom.classes.isPending && !classPaused;
  const pendingClasses = classroom.classes.isSuccess ? classroom.classes.data.pending ?? [] : [];
  const showInvite = classroom.classes.isSuccess && !classFailed && !classRows.length && !pendingClasses.length && !classroom.paused;
  const showClasses = checkingClasses || classRows.length > 0 || classFailed || classPaused || pendingClasses.length > 0 || showInvite;

  const readingDenied = unavailable(place.error);
  const readingHelp = needsReadingSupport(place.error);
  const recentReadings = readingDenied || readingHelp ? [] : [place.data?.progress, ...(place.data?.previous || [])].filter(Boolean);
  const readingStale = !readingDenied && (place.isError || place.isPaused);
  const current = savedPlaces?.progress;
  const edition = subjectData?.release?.manifestDigest;
  const currentSubject = recommendation.disabled && online && subjectsQuery.isSuccess && !subjectStale &&
    !readingStale && !readingHelp && !readingDenied && current && edition &&
    savedPlaces.uid === account.id && savedPlaces.workspaceId === active.id &&
    subjectData.uid === account.id && subjectData.workspaceId === active.id &&
    current.trail?.[2]?.title && current.trail.at(-1).id === current.nodeId &&
    subjectList.find(item => item.id === current.trail[0].id);
  const featuredNode = currentSubject ? current.nodeId : null;
  const recent = recentReadings.filter(item => item.nodeId !== featuredNode);
  const showRecent = recent.length > 0 || readingStale || readingHelp;

  /* ── Render ──────────────────────────────────────────────────────────── */
  function renderContinue() {
    if (checking) return <section className="sp-continue is-loading" aria-labelledby="home-next-step" aria-busy="true">
      <span className="sp-continue-art is-skeleton" aria-hidden="true" />
      <div className="sp-continue-body">
        <h2 id="home-next-step" className="sr-only">{curriculum('Checking where you left off…')}</h2>
        <span className="sp-lines" aria-hidden="true"><span /><span /><span /><span /></span>
      </div>
    </section>;
    if (!action) return <ReadRecovery title={t('Learning state could not be checked.')}
      error={recommendation.error} offline={!online || recommendation.isPaused} busy={recommendation.isFetching}
      onRetry={() => recommendation.refetch()} alternative={{ to: '/dashboard/learn', label: t('Browse curriculum') }} />;
    if (firstStep) return <section className="sp-start" data-feature="" aria-labelledby="home-next-step">
      <HomeCover><StudyArt activity="library" /></HomeCover>
      <div className="sp-start-body">
        {setupContext?.length > 0 && <p className="sp-start-context">
          {(Array.isArray(setupContext) ? setupContext : [setupContext]).map(part => <span key={part}>{part}</span>)}
        </p>}
        <h2 id="home-next-step" className="sp-start-title">{t('Your curriculum')}</h2>
        <p className="sp-start-text">{t('Explore books and chapters for your class.')}</p>
        <ProductAction variant="primary" to={action.route}>
          <span>{t('Choose a subject')}</span><ArrowRight size={18} strokeWidth={2} aria-hidden="true" />
        </ProductAction>
      </div>
    </section>;
    return <section className="sp-continue" data-color={tone} data-feature="" aria-labelledby="home-next-step">
      <HomeCover>
        {isClassroom ? (activityClass ? <HomeClassArtwork room={activityClass} /> : <StudyArt activity="classes" />)
          : <StudyArt title={rawTitle} subject={subject} featured
            activity={studentProject ? 'build' : ask ? 'ask' : due ? 'practice' : 'library'}>
            <div className="sp-continue-art">
              {reading ? <LessonArtwork title={rawTitle} subject={subject} /> : <LessonArtwork title={rawTitle} />}
            </div>
          </StudyArt>}
      </HomeCover>
      <div className="sp-continue-body">
        <p className="sp-kicker sp-eyebrow"><ActivityIcon size={16} strokeWidth={1.75} aria-hidden="true" /><span>{kicker}</span></p>
        <h2 id="home-next-step" className="sp-continue-title" aria-label={displayTitle !== rawTitle ? rawTitle : undefined}>{displayTitle}</h2>
        {context && <p className="sp-continue-context">{context}</p>}
        {action.dueDate && <div className="sp-continue-due"><AssignmentDueDate dueDate={action.dueDate} locale={locale} t={classes} /></div>}
        {switchError && <p role="alert" className="sp-continue-context">{classes('Your saved workspace could not be opened.')}</p>}
      </div>
        <div className="sp-continue-actions">
          <ProductAction variant="primary" to={targetWorkspace ? undefined : action.route}
            onClick={targetWorkspace ? openInWorkspace : undefined} busy={switching}>
            <span>{primaryLabel}</span><ArrowRight size={18} strokeWidth={2} aria-hidden="true" />
          </ProductAction>
          {action.reminder && <ProductAction variant="quiet" disabled={deferralDisabled}
            onClick={() => defer(action.reminder)}>{currentPlanDeferralLabel(locale)}</ProductAction>}
        </div>
    </section>;
  }

  function renderToday() {
    const continuity = action && !firstStep && action.route !== todayPriority.route;
    return <section className="sp-continue sp-today" data-feature="" data-color={todayPriority.kind === 'practice' ? 'blue' : 'teal'}
      aria-labelledby="home-next-step" aria-label={t('Today')}>
      <HomeCover>
        {todayPriority.row
          ? <CourseArtwork subject={todayPriority.row.subject} title={todayPriority.title} />
          : <StudyArt activity="practice" featured />}
      </HomeCover>
      <div className="sp-continue-body">
        {todayPriority.kicker && <p className="sp-kicker sp-eyebrow"><ClipboardList size={16} strokeWidth={1.75} aria-hidden="true" /><span>{todayPriority.kicker}</span></p>}
        <h2 id="home-next-step" className="sp-continue-title">{todayPriority.title}</h2>
        {todayPriority.meta && <p className="sp-continue-context">{todayPriority.meta}</p>}
        {todayPriority.dueDate && <div className="sp-continue-due"><AssignmentDueDate dueDate={todayPriority.dueDate} locale={locale} t={classes} /></div>}
        {switchError && <p role="alert" className="sp-continue-context">{classes('Your saved workspace could not be opened.')}</p>}
      </div>
      <div className="sp-continue-actions">
        <ProductAction variant="primary" to={todayPriority.route}>
          <span>{todayPriority.primaryLabel}</span><ArrowRight size={18} strokeWidth={2} aria-hidden="true" />
        </ProductAction>
        {continuity && <ProductAction variant="quiet" to={targetWorkspace ? undefined : action.route}
          onClick={targetWorkspace ? openInWorkspace : undefined} busy={switching}>
          {primaryLabel}
        </ProductAction>}
      </div>
    </section>;
  }

  const dueSection = showDue && <section className="sp-section sp-due" aria-labelledby="student-due-title">
      {(dueRows || !recommendation.disabled) && <div className="sp-section-head">
        <h2 id="student-due-title" className="sp-section-title">{classes(dueShown.length && dueShown.every(item => !item.dueDate) && !showPracticeRow ? 'Assignments' : 'Due next')}</h2>
        {(tasks.length > 0 || partialDue) && <Link className="sp-section-link" to="/dashboard/classes">
          {classes('All classes')}<ChevronRight size={16} strokeWidth={1.9} aria-hidden="true" />
        </Link>}
      </div>}
      {(dueShown.length > 0 || showPracticeRow) && <ul className="sp-group">
        {dueShown.map(item => {
          const status = item.state === 'draft' ? classes('Draft saved') : item.state === 'returned' ? classes('Returned for revision') : null;
          const metaText = [item.row.subject, item.row.name, status].filter(Boolean).join(' · ');
          const urgent = daysUntil(item.dueDate) <= 1;
          return <li key={item.assignmentId}>
            <Link className="sp-row" to={classroomLink(item.row.classId, { assignment: item.assignmentId, submission: item.submissionId })}>
              <HomeClassArtwork room={item.row} />
              <span className="sp-row-main">
                <span className="sp-row-title">{item.title}</span>
                {metaText && <span className="sp-row-meta">{metaText}</span>}
              </span>
              {item.dueDate && <span className={'sp-row-due' + (urgent ? ' is-urgent' : '')}>
                <AssignmentDueDate dueDate={item.dueDate} locale={locale} t={classes} />
              </span>}
              <ChevronRight className="sp-row-chevron" size={18} strokeWidth={1.75} aria-hidden="true" />
            </Link>
          </li>;
        })}
        {showPracticeRow && <li>
          <Link className="sp-row" to="/dashboard/practice">
            <span className="sp-row-glyph"><SubjectGlyph glyph="practice" /></span>
            <span className="sp-row-main">
              <span className="sp-row-title">{t(practiceDue > 0 ? 'Practice due' : 'Check earlier lessons')}</span>
              {practiceSummary && <span className="sp-row-meta">{practiceSummary}</span>}
            </span>
            <ChevronRight className="sp-row-chevron" size={18} strokeWidth={1.75} aria-hidden="true" />
          </Link>
        </li>}
      </ul>}
      {partialDue && !recommendation.disabled && <HomeState tone="info" message={classes('Open each class to check for more work.')} locale={locale} />}
      {practiceUnavailable && <ReadRecovery title={t('Your unfinished practice could not be checked.')}
        error={practice.error} offline={!online || practice.isPaused} busy={practice.isFetching}
        onRetry={() => practice.refetch()} alternative={{ to: '/dashboard/learn', label: t('Browse curriculum') }} />}
    </section>;

  return <div className="v-page sp-home" lang={locale}>
    <header className="sp-home-header">
      <HomeHeading locale={locale}>
        <h1 className="sp-home-title">{workspaceText(locale, 'home')}</h1>
      </HomeHeading>
      <HomeSearch work={work} classrooms={classroom.classes.isSuccess && !classroom.paused ? classRows : []}
        subjects={subjectsQuery.isSuccess ? subjectList : []} readings={place.isSuccess ? recentReadings : []} />
    </header>

    {!recommendation.disabled && (todayPriority ? renderToday() : renderContinue())}
    {currentSubject && <SavedReading
      key={JSON.stringify([account.id, active.id, edition, current.nodeId, current.updatedAt, locale])}
      accountId={account.id} workspaceId={active.id} edition={edition} reading={current}
      subject={currentSubject} position={progress.positions?.get(currentSubject.id)} locale={locale} />}

    {reminderSaved && <p role="status" className="v-muted">{home('Removed from today’s plan')}</p>}
    {deferral.notice && <div role="alert" className="sp-state" data-tone="error">
      <span className="sp-state-icon" aria-hidden="true"><CircleAlert size={20} strokeWidth={1.75} /></span>
      <div className="sp-state-copy">
        <p>{deferral.notice}</p>
        <RequestReference id={deferral.requestId} locale={locale} />
        {unconfirmedReminder && <div className="sp-state-actions">
          <ProductAction variant="quiet" disabled={!online} busy={deferral.pending} onClick={() => defer(unconfirmedReminder)}>{t('Try again')}</ProductAction>
        </div>}
      </div>
    </div>}

    {planReminders.length > 0 && <section className="sp-section sp-plan" aria-labelledby="sp-plan-title">
      <div className="sp-section-head"><h2 id="sp-plan-title" className="sp-section-title">{home('Today’s plan')}</h2></div>
      <ul className="sp-group">
        {planReminders.map(item => <li key={item.route} className="sp-row">
          <span className="sp-row-glyph" aria-hidden="true"><BookOpen size={20} strokeWidth={1.75} /></span>
          <div className="sp-row-main">
            <p className="sp-row-title">{item.title}</p>
            <p className="sp-row-meta">{item.subtitle}</p>
          </div>
          <ProductAction variant="quiet" disabled={deferralDisabled}
            aria-label={currentPlanDeferralLabel(locale) + ' · ' + item.title}
            onClick={() => defer(item.reminder)}>{currentPlanDeferralLabel(locale)}</ProductAction>
        </li>)}
      </ul>
    </section>}

    {dueSection}

    <section className="sp-section sp-subjects" aria-labelledby="student-subjects-title">
      <div className="sp-section-head">
        <div className="sp-section-heading">
          <h2 id="student-subjects-title" className="sp-section-title">{t('Your subjects')}</h2>
          {subjectContext && <span className="sr-only" id="home-subject-context">{subjectContext}</span>}
        </div>
        <Link className="sp-section-link" to="/dashboard/learn" title={subjectContext || undefined}
          aria-describedby={subjectContext ? 'home-subject-context' : undefined}>
          {subjectList.length > 1 ? subjectCopy(locale)('all', { max: subjectList.length }) : subjectCopy(locale)('learn')}
          <ChevronRight size={16} strokeWidth={1.9} aria-hidden="true" />
        </Link>
      </div>
      {subjectDenied || ((subjectsQuery.isError || subjectsQuery.isPaused) && !subjectData)
        ? <ReadRecovery title={curriculum('Your curriculum could not be checked. Your saved work is unaffected.')}
          error={subjectsQuery.error} blocked={subjectDenied} offline={!online || subjectsQuery.isPaused}
          busy={subjectsQuery.isFetching} onRetry={() => subjectsQuery.refetch()} />
        : subjectsQuery.isPending && !subjectData
          ? <div className="sp-skeleton-grid" role="status">
            <span className="sr-only">{curriculum('Checking your curriculum…')}</span>
            {Array.from({ length: 4 }, (_, index) => <span className="sp-skeleton-card" key={index} aria-hidden="true" />)}
          </div>
          : subjectData?.status === 'ready'
            ? (subjectList.length > 0
              ? <>
                <ul className="sp-subject-grid">
                  {preview.map(item => <li key={item.id}>
                    <Link className="sp-subject-card"
                      to={'/dashboard/learn?' + new URLSearchParams({ node: item.id })}>
                      <HomeSubjectArtwork subject={item} />
                      <span className="sp-subject-copy" data-distinct={repeatedTitles.has(item.title) || undefined}>
                        <span className="sp-subject-title-row">
                          <span className="sp-subject-name" dir="auto" lang={item.source?.medium || undefined}>{item.title}</span>
                          <ChevronRight className="sp-subject-chevron" size={18} strokeWidth={1.9} aria-hidden="true" />
                        </span>
                        <SubjectProgress locale={locale} subject={item} progress={progress}
                          provider={repeatedTitles.has(item.title) ? item.source.provider : null}
                          fallback={curriculum(item.chapterCount === 1 ? '{count} chapter' : '{count} chapters', { count: item.chapterCount })} />
                      </span>
                      <span className="sr-only">{home('Open subject')}</span>
                    </Link>
                  </li>)}
                </ul>
              </>
              : <HomeState tone="info" message={t('Your subjects are saved during setup. Published subjects and chapters will appear here.')} locale={locale} />)
            : subjectData
              ? <HomeState tone="info" message={curriculum(subjectData.status === 'preparing' ? 'Curriculum not yet available' : 'This curriculum selection is not available.')} locale={locale} />
              : null}
      {subjectStale && <HomeState tone={subjectsQuery.isPaused ? 'offline' : 'error'}
        message={t('Could not refresh. The latest confirmed content is still shown.')}
        referenceId={subjectsQuery.error?.requestId} locale={locale}
        actions={online && <RetryRead variant="quiet" error={subjectsQuery.error} locale={locale} busy={subjectsQuery.isFetching}
          onRetry={() => subjectsQuery.refetch()} label={t('Try again')} />} />}
    </section>

    <div className="sp-home-collections">
      {recommendation.disabled && online && classroom.classes.isSuccess && !classroom.paused &&
        <HomeFeedback items={feedbackItems} locale={locale} />}
      {showClasses && <HomeCollection title={primary('Your classes')} icon={GraduationCap}
        reveal={classFailed || classPaused || pendingClasses.length > 0 || classRows.some(row => row.failed)}>
        {showInvite && <div className="sp-first-class">
          <span className="sp-row-meta">{classes('Enter the 8-digit code from your teacher.')}</span>
          <WorkspaceInvite scope={classScope} directory secondary />
        </div>}
        {pendingClasses.length > 0 && <ul className="sp-group">
          {pendingClasses.map(row => <li key={row.classId}>
            <Link className="sp-row sp-class-row" to="/dashboard/classes">
              <HomeClassArtwork room={row} />
              <span className="sp-row-main">
                <span className="sp-row-title" dir="auto">{row.name}</span>
                <span className="sp-row-meta">{classes('Waiting for approval')}</span>
              </span>
              <ChevronRight size={18} aria-hidden="true" />
            </Link>
          </li>)}
        </ul>}
        {checkingClasses && <WorkspaceSkeleton label={classes('Checking your classes…')} rows={2} />}
        {classRows.length > 0 && <ul className="sp-class-list">
          {classRows.map(row => {
            const workState = row.failed ? classes("Classwork couldn't be checked. Open the class to try again.")
              : classroom.paused && !row.assignments ? classes('Reconnect to check classwork.')
                : row.pending && !row.assignments ? classes('Checking classwork…') : null;
            return <li key={row.classId}>
              <Link className="v-class-task v-class-link" to={classroomLink(row.classId)}>
                <HomeClassArtwork room={row} banner />
                <span className="v-class-task-copy">
                  <strong dir="auto">{row.name.replaceAll(' · ', '\u00a0· ')}</strong>
                  {row.subject && row.subject !== row.name && <span className="v-muted" dir="auto">{row.subject}</span>}
                  {row.teacherName && <span className="class-banner-person">
                    <span className="class-banner-person-avatar" aria-hidden="true">
                      <AvatarFace name={row.teacherName} photo={row.teacherPhoto} />
                    </span>
                    <span className="class-banner-person-name" dir="auto">{row.teacherName}</span>
                  </span>}
                  {workState && <span className="v-muted">{workState}</span>}
                </span>
              </Link>
            </li>;
          })}
        </ul>}
        {(classFailed || classPaused) && <ReadRecovery title={recoveryText(locale, 'classes')} headingLevel={3}
          error={classroom.classes.error} blocked={classDenied} offline={!online || classPaused}
          busy={classroom.classes.isFetching || classroom.pending} onRetry={() => classroom.refetch()}
          alternative={{ to: '/dashboard/learn', label: t('Browse curriculum') }} />}
        {!showInvite && !classFailed && !classPaused && <Link className="sp-section-link" to="/dashboard/classes">
          {primary('All classes')}<ChevronRight size={16} strokeWidth={1.9} aria-hidden="true" />
        </Link>}
      </HomeCollection>}

      {showRecent && <HomeCollection title={t('Recent learning')} icon={History} reveal={readingStale || readingHelp}>
        {recent.length > 0 && <ul className="sp-recent">
          {recent.map(saved => <li key={saved.nodeId}>
            <Link className="sp-recent-card" to={'/dashboard/learn?' + new URLSearchParams({ node: saved.nodeId })}>
              <HomeReadingArtwork reading={saved} />
              <span className="sp-recent-copy">
                <span className="sp-recent-title" dir="auto">{saved.title}</span>
                <span className="sp-recent-meta">
                  <bdi>{saved.trail?.[0]?.title || t('Curriculum reading')}</bdi>
                  {' · '}<time dateTime={saved.updatedAt}>{savedRecency(locale, t, saved.updatedAt)}</time>
                </span>
              </span>
              <span className="sp-recent-arrow" aria-hidden="true">
                <ChevronRight size={18} strokeWidth={1.9} />
              </span>
            </Link>
          </li>)}
        </ul>}
        {readingHelp && <ReadingPlaceHelp error={place.error} locale={locale} />}
        {readingStale && !readingHelp && <HomeState tone={place.isPaused ? 'offline' : 'error'}
          message={recentReadings.length ? t('Showing the last saved reading places.') : t('Recent reading could not be checked.')}
          referenceId={place.error?.requestId} locale={locale}
          actions={online && <RetryRead variant="quiet" error={place.error} locale={locale} busy={place.isFetching}
            onRetry={() => place.refetch()} label={t('Refresh reading')} />} />}
        <Link className="sp-section-link" to="/dashboard/progress">
          {t('Saved learning')}<ChevronRight size={16} strokeWidth={1.9} aria-hidden="true" />
        </Link>
      </HomeCollection>}
      <HomeUpdates work={work} />
    </div>
  </div>;
}
