import { HomeCover } from '@/components/dashboard/HomeFeature';
import { useState, useSyncExternalStore } from 'react';
import { onlineManager } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, BookOpen, BriefcaseBusiness, Building2, ContactRound, Boxes, ChevronDown, ChevronRight, ClipboardCheck, NotebookPen, RotateCcw, Sparkles } from 'lucide-react';
import ProductAction from '@/components/ui/ProductAction';
import ProductPanel from '@/components/ui/ProductPanel';
import ProductState from '@/components/ui/ProductState';
import RequestReference from '@/components/ui/RequestReference';
import { useCareerAction } from '@/hooks/useCareerAction';
import { currentPlanDeferralLabel } from '@/lib/homeEngagement';
import { AssignmentDueDate } from '@/components/dashboard/ClassroomAssessment';
import LessonArtwork from '@/components/dashboard/LessonArtwork';
import { useConnectedWorkspace } from '@/hooks/ConnectedWorkspaceProvider';
import { classroomHomeKinds } from '@/services/continuityClient';
import { organizationNotificationsPath } from '@/services/organizationNotificationsClient';
import { classroomCopy } from '@/lib/classroomCopy';
import { careerCopy } from '@/lib/careerCopy';
import { connectedSurfaceCopy } from '@/lib/connectedSurfaceCopy';
import { dateLocale } from '@/lib/datetime';
import { guideContinuityCopy } from '@/lib/guideContinuityCopy';
import { homeCopy } from '@/lib/homeCopy';
import { lessonDisplayTitle, lessonStepLabel } from '@/lib/learningSessionPresentation';
import { learningArtworkProfile } from '@/lib/learningArtwork';
import { personalCurriculumCopy } from '@/lib/personalCurriculumCopy';
import { projectCopy } from '@/lib/projectCopy';
import { projectSourceCopy } from '@/lib/projectSourceCopy';
import { roleMentorCopy } from '@/lib/roleMentorCopy';

const classworkStep = { understand: 'Understand', respond: 'Respond', review: 'Review', revise: 'Revise', study: 'Private study' };
const reportStep = { learning: 'What was explored', practice: 'Practice focus', updates: 'Teacher updates' };
const draftLabel = { cohort: 'Continue cohort draft', curriculum: 'Continue assignment draft', seats: 'Continue seat request' };
const roleCue = { student: BookOpen, teacher: NotebookPen, parent: ContactRound, professional: BriefcaseBusiness, organization: Building2 };
const classroomLabel = action => ({
  CLASSWORK: action.step === 'study' ? 'Continue private study' : 'Continue classwork',
  CLASSROOM_PREPARATION: 'Edit assignment',
  TEACHING_PREPARATION: 'Edit lesson',
  CLASSROOM_REVIEW: action.queued ? 'Review submission' : 'Continue review',
  CLASSROOM_ASSIGNMENT: 'View assignment',
}[action.kind]);

const listenOnline = listener => onlineManager.subscribe(listener);
const isOnline = () => onlineManager.isOnline();
const onlineOnServer = () => true;

/* Student Home continuation card: one-line saved state, relative for recent
   days ("Saved yesterday") and a localized date beyond that. Presentation only;
   the timestamp always comes from the server record. */
function savedRecency(locale, t, updatedAt) {
  if (!updatedAt) return '';
  const then = new Date(updatedAt);
  if (Number.isNaN(then.getTime())) return '';
  const day = date => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const days = Math.round((day(new Date()) - day(then)) / 86400000);
  if (days <= 0) return t('Saved today');
  if (days === 1) return t('Saved yesterday');
  return t('Saved {date}', { date: new Intl.DateTimeFormat(dateLocale(locale), { dateStyle: 'medium' }).format(then) });
}

function ClassroomQueue({ action, locale, defer, deferralDisabled, deferralsOnly = false }) {
  const t = classroomCopy(locale);
  const links = roleMentorCopy(locale);
  const home = homeCopy(locale);
  const items = deferralsOnly ? action.secondary.filter(item => item.reminder) : action.secondary;
  if (!items.length) return null;
  return <section className="v-home-module v-class-agenda" aria-labelledby="home-classroom-title">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 id="home-classroom-title" className="v-home-plan-title">{deferralsOnly ? home('Today’s plan') : t('Class assignments')}</h2>
      {!deferralsOnly && <Link className="v-action-link" to="/dashboard/classes">{links('Open classes')}<ArrowRight size={16} aria-hidden="true" /></Link>}
    </div>
    {items.length > 0 && <ul className="mt-2 space-y-1">
      {items.map(item => <li key={item.route}>
        {deferralsOnly ? <div className="v-home-row v-home-row-static">
          <div className="v-home-row-copy">
            <p className="v-home-row-title">{item.title}</p>
            <p className="v-muted">{item.subtitle}</p>
            <AssignmentDueDate dueDate={item.dueDate} locale={locale} t={t} />
          </div>
        </div> : <Link to={item.route} className="v-home-row">
          <div className="v-home-row-copy">
            <p className="v-home-row-title">{item.title}</p>
            <p className="v-muted">{item.subtitle}</p>
            <AssignmentDueDate dueDate={item.dueDate} locale={locale} t={t} />
          </div>
          <span className="v-home-row-action"><span className="sr-only">{t(classroomLabel(item))}</span>
            <ChevronRight size={18} aria-hidden="true" />
          </span>
        </Link>}
        {item.reminder && <ProductAction variant="quiet" className="mt-1" disabled={deferralDisabled}
          aria-label={currentPlanDeferralLabel(locale) + ' · ' + item.title}
          onClick={() => defer(item.reminder)}>{currentPlanDeferralLabel(locale)}</ProductAction>}
      </li>)}
    </ul>}
  </section>;
}

function OrganizationSummary({ summary, copy, locale }) {
  const { unread, seatPending } = summary;
  const number = new Intl.NumberFormat(dateLocale(locale));
  return <section className="v-home-module" aria-labelledby="home-organization-summary">
    <h2 id="home-organization-summary" className="v-home-plan-title">{copy('Organization activity')}</h2>
    <ul className="mt-2 divide-y">
      {unread !== null && <li>
        <Link className="flex min-h-11 items-center gap-3 py-3" to={organizationNotificationsPath + '?filter=unread'}>
          <span className="min-w-0 flex-1 break-words">{copy('Unread organization alerts')}</span>
          <span>{number.format(unread)}</span>
          <ArrowRight className="shrink-0" size={16} aria-hidden="true" />
        </Link>
      </li>}
      {seatPending !== null && <li>
        <Link className="flex min-h-11 items-center gap-3 py-3" to={'/dashboard/subscription?section=seats#' + (seatPending ? 'plan-pending-seats' : 'plan-seats')}>
          <span className="min-w-0 flex-1 break-words">{copy('Seat requests')}</span>
          <span className="v-muted min-w-0 break-words text-right">{copy(seatPending ? 'Pending review' : 'No pending request')}</span>
          <ArrowRight className="shrink-0" size={16} aria-hidden="true" />
        </Link>
      </li>}
    </ul>
  </section>;
}

export default function ContinueCard({ role, locale, priority, recommendation, cover, deferralsOnly = false, setupContext = '' }) {
  const navigate = useNavigate();
  const { workspaces, selectWorkspace } = useConnectedWorkspace();
  const [switching, setSwitching] = useState(false);
  const [switchError, setSwitchError] = useState(false);
  const [unconfirmedReminder, setUnconfirmedReminder] = useState(null);
  const [reminderSaved, setReminderSaved] = useState(false);
  const deferral = useCareerAction();
  const online = useSyncExternalStore(listenOnline, isOnline, onlineOnServer);
  const t = connectedSurfaceCopy(locale);
  const copy = homeCopy(locale);
  const classes = classroomCopy(locale);
  const curriculum = personalCurriculumCopy(locale);
  const guide = guideContinuityCopy(locale);
  const career = careerCopy(locale, role === 'teacher');
  const checking = recommendation.isPending && !recommendation.isPaused;
  const action = recommendation.isError || recommendation.isPaused ? null : recommendation.data;
  const panelState = checking ? 'loading' : action ? 'ready' : 'error';
  const due = action?.kind === 'PRACTICE';
  const lesson = action?.kind === 'LEARN' || due;
  const student = role === 'student';
  const teaching = role === 'teacher';
  const reading = student && action?.kind === 'CURRICULUM';
  const subject = reading && action.subtitle.split(' › ')[0];
  const project = action?.kind === 'BUILD';
  const ask = action?.kind === 'ASK';
  const report = action?.kind === 'FAMILY_REPORT';
  const sharedReport = report && !action.saved;
  const organizationDraft = action?.kind === 'ORGANIZATION_DRAFT';
  const classroom = classroomHomeKinds.includes(action?.kind);
  const CueIcon = action?.queued ? ClipboardCheck : classroom ? ClipboardCheck : project ? Boxes : roleCue[role] ?? Sparkles;
  const targetWorkspace = action?.targetWorkspaceId;
  const targetName = targetWorkspace && workspaces.find(row => row.id === targetWorkspace)?.name;
  const firstStep = action?.kind === 'FIRST_STEP';
  const roleStart = firstStep && role !== 'student';
  const workspaceStart = roleStart && action.route === '/dashboard/workspaces';
  const workspacesLink = { path: '/dashboard/workspaces', label: copy('Open workspaces') };
  const browse = ({
    teacher: { path: '/dashboard/classes', label: roleMentorCopy(locale)('Open classes') },
    parent: { path: '/dashboard/child', label: copy('View children') },
    organization: workspacesLink,
  })[role] ?? (classroom ? { path: '/dashboard/classes', label: roleMentorCopy(locale)('Open classes') }
    : { path: '/dashboard/learn', label: t('Browse curriculum') });
  const alternative = roleStart && !workspaceStart ? priority.alternative
    : project ? { path: '/dashboard/build', label: projectCopy(locale)('Back to projects') } : browse;
  const classesAlreadyLinked = alternative.path === '/dashboard/classes' && (action?.teaching || action?.secondary?.length);
  const primaryLabel = workspaceStart ? workspacesLink.label : roleStart ? (teaching ? roleMentorCopy(locale)('Open lesson drafts') : priority.action.label) : firstStep ? t('Choose a subject') : due ? t('Review lesson')
    : lesson ? t('Continue learning') : project ? t('Continue project') : ask ? guide('Continue draft')
      : report ? copy(sharedReport ? 'Open report' : 'Continue report')
      : organizationDraft ? copy(draftLabel[action.step])
      : action?.kind === 'CAREER' ? career('Continue career goal')
      : reading ? t('Continue reading')
      : classroom ? classes(classroomLabel(action)) : curriculum('Continue');
  const date = new Intl.DateTimeFormat(dateLocale(locale), { dateStyle: 'medium', timeZone: 'UTC' });
  const period = report && date.formatRange(new Date(action.period.from + 'T00:00:00Z'), new Date(action.period.to + 'T00:00:00Z'));
  const detail = workspaceStart ? null : roleStart ? (teaching ? classes('Only you can see your lesson drafts.') : priority.detail) : firstStep ? (student ? t('Choose a subject to begin.') : null) : reading ? null
    : report ? period + ' · ' + copy(reportStep[action.step])
    : lesson ? t(lessonStepLabel[action.step])
    : project && action.step === 'run' ? projectSourceCopy(locale)('Run logs')
    : project ? projectCopy(locale)(action.step === 'history' ? 'Version history' : 'Your working document')
      : action?.subtitle;
  const title = workspaceStart ? copy('Choose a workspace') : roleStart ? priority.title : firstStep ? t('Start learning')
    : ask ? guide('Ask draft') : report ? copy('{name}’s learning report', { name: action.title })
      : organizationDraft ? copy(action.title) : action?.title;
  // Preserve the full mathematical expression in the source disclosure.
  // Break only at a complete equation, never inside a verified title.
  const concept = student && lesson ? title.replace(/\s+[a-z]?x(?:²|\^2)\s*[-+]\s*.+?=\s*0(?:\s*\(.+\))?$/iu, '').trim() : title;
  const displayTitle = (lesson || reading) ? lessonDisplayTitle(concept || title) : title;
  const source = reading && action.subtitle !== title ? action.subtitle : student && displayTitle !== title ? title : null;
  const reason = workspaceStart ? null : roleStart ? priority.reason : firstStep ? null
    : sharedReport ? copy('Available through active progress sharing.')
    : due ? t('Your lesson is ready for review.') : targetWorkspace ? t('You have unfinished work in another workspace.')
      : curriculum('Your place is saved to your account.');
  const when = action?.updatedAt && <time dateTime={action.updatedAt}>{date.format(new Date(action.updatedAt))}</time>;
  const showAlternative = role !== 'student' && !teaching && !workspaceStart && !classesAlreadyLinked && (!firstStep || roleStart);
  const savedNote = role === 'student' && reason === curriculum('Your place is saved to your account.')
    ? t('Saved to your account') : reason;

  // Quiet Continuation (Student Home): compact card copy. The kicker names the
  // kind of work honestly, the context line carries the subject/step and the
  // server's saved timestamp, and one primary action continues the work.
  const studentKicker = !action || firstStep ? ''
    : classroom ? (action.dueSoon ? classes('Assignment due soon')
      : action.queued ? classes('Awaiting review') : classes(classroomLabel(action)))
    : project ? [t('Continue where you left off'),
        action.step === 'editor' ? t('Draft project')
          : projectSourceCopy(locale)(action.step === 'run' ? 'Run logs' : 'Version history')].join(' · ')
    : due ? t('Practice due') : t('Continue where you left off');
  const studentTone = !action || firstStep ? 'neutral'
    : learningArtworkProfile([title, subject, reading ? action.subtitle : detail].filter(Boolean).join(' ')).color;
  const savedTime = action && !firstStep ? savedRecency(locale, t, action.updatedAt) : '';
  const studentContext = action && !firstStep
    ? [reading ? action.subtitle : detail, savedTime].filter(Boolean).join(' · ')
    : detail;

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

  const bottom = <>
    {action && !teaching && <ClassroomQueue action={action} locale={locale} defer={defer} deferralDisabled={deferralDisabled} deferralsOnly={deferralsOnly} />}
    {reminderSaved && <p role="status" className="v-muted">{copy('Removed from today’s plan')}</p>}
    {deferral.notice && <div role="alert" className="v-muted">
      <p>{career(deferral.notice)}</p>
      <RequestReference id={deferral.requestId} locale={locale} />
      {unconfirmedReminder && <ProductAction disabled={!online} busy={deferral.pending}
        onClick={() => defer(unconfirmedReminder)}>{t('Try again')}</ProductAction>}
    </div>}
    {action?.organization && <OrganizationSummary summary={action.organization} copy={copy} locale={locale} />}
    {action?.career && action.kind !== 'CAREER' && <ProductPanel className="v-home-module grid gap-2">
      <h2 className="text-lg font-semibold">{action.career.title}</h2>
      <ProductAction className="justify-self-start" to={action.career.route}>{career('Continue career goal')}</ProductAction>
    </ProductPanel>}
  </>;
  if (student && firstStep) {
    /* First use: no saved-work Continue card and no invented progress — one
       calm guided start that leads straight to choosing a subject. */
    return <>
      <section className="v-start-card" aria-labelledby="home-next-step">
        <span className="v-start-icon" aria-hidden="true"><BookOpen size={22} strokeWidth={1.75} /></span>
        <div className="v-continue-copy">
          {setupContext?.length
            ? <p className="v-continue-kicker v-home-setup-context"><span className="v-home-setup-parts">{Array.isArray(setupContext) ? setupContext.map(part => <span key={part} className="v-home-setup-part">{part}</span>) : setupContext}</span></p>
            : <p className="v-continue-kicker">{copy('Next for you')}</p>}
          <h2 id="home-next-step">{t('Start with a subject')}</h2>
          <p className="v-continue-context">{t('Choose a subject to begin.')}</p>
        </div>
        <div className="v-continue-actions">
          <ProductAction variant="primary" to={action.route}>{t('Choose a subject')}</ProductAction>
        </div>
      </section>
      {bottom}
    </>;
  }
  if (student) {
    return <>
      <section className="v-continue-card" data-state={panelState} data-color={studentTone} aria-labelledby="home-next-step" aria-busy={checking || undefined}>
        {checking ? <>
          <span className="v-continue-thumb-skeleton" aria-hidden="true" />
          <div className="v-continue-copy">
            <h2 id="home-next-step" className="sr-only">{curriculum('Checking where you left off…')}</h2>
            <span className="v-home-loading-lines" aria-hidden="true"><span /><span /><span /><span /></span>
          </div>
        </> : !action ? <div className="v-continue-copy v-continue-error">
          <ProductState icon={RotateCcw} titleId="home-next-step"
            title={t('Learning state could not be checked.')}
            description={recommendation.isPaused ? classes('Reconnect to check your saved activity.') : t('Try again to check your saved activity.')}
            live="alert" actions={<>
              <ProductAction variant="primary" disabled={!online} busy={recommendation.isFetching} onClick={() => recommendation.refetch()}>{t('Try again')}</ProductAction>
              <Link className="v-home-secondary" to={browse.path}>{browse.label}</Link>
            </>} />
        </div> : <>
          {reading ? <LessonArtwork title={title} subject={subject} /> : <LessonArtwork title={title} />}
          <div className="v-continue-copy">
            <p className="v-continue-kicker">{studentKicker}</p>
            <h2 id="home-next-step" aria-label={displayTitle !== title ? title : undefined}>{displayTitle}</h2>
            {studentContext && <p className="v-continue-context">{studentContext}</p>}
            <AssignmentDueDate dueDate={action.dueDate} locale={locale} t={classes} />
            {targetName && <p className="v-continue-context">{t('Workspace: {name}', { name: targetName })}</p>}
            {switchError && <p role="alert" className="v-continue-context">{classes('Your saved workspace could not be opened.')}</p>}
          </div>
          <div className="v-continue-actions">
            <ProductAction variant="primary" to={targetWorkspace ? undefined : action.route}
              onClick={targetWorkspace ? openInWorkspace : undefined} busy={switching}>
              <span className="v-home-primary-label">{primaryLabel}</span>
            </ProductAction>
            {action.reminder && <ProductAction variant="quiet" disabled={deferralDisabled}
              onClick={() => defer(action.reminder)}>{currentPlanDeferralLabel(locale)}</ProductAction>}
          </div>
        </>}
      </section>
      {bottom}
    </>;
  }
  return <>
    <ProductPanel variant="soft" className={teaching ? 'v-home-task' : 'v-home-priority v-student-hero'} aria-labelledby="home-next-step" data-role={role} data-feature={teaching && action && !checking ? '' : undefined} data-intro={firstStep && student || undefined} data-state={student ? panelState : undefined}>
      {teaching && action && !checking && <HomeCover>{cover}</HomeCover>}
      <div className="v-home-priority-copy">
        {checking ? <>
          <p className="v-home-priority-label"><CueIcon size={16} className="shrink-0" strokeWidth={1.75} aria-hidden="true" />{copy('Next for you')}</p>
          {student ? <>
            <h2 id="home-next-step" className="sr-only">{curriculum('Checking where you left off…')}</h2>
            <span className="v-home-loading-lines" aria-hidden="true"><span /><span /><span /><span /></span>
          </> : <>
            <h2 id="home-next-step">{curriculum('Checking where you left off…')}</h2>
            <span className="v-home-loading-lines" aria-hidden="true"><span /><span /></span>
          </>}
        </> : !action ? <ProductState icon={RotateCcw} titleId="home-next-step"
          title={role === 'student' ? t('Learning state could not be checked.') : classes('Saved activity could not be checked.')}
          description={recommendation.isPaused ? classes('Reconnect to check your saved activity.') : t('Try again to check your saved activity.')}
          live="alert" actions={<>
            <ProductAction variant="primary" disabled={!online} busy={recommendation.isFetching} onClick={() => recommendation.refetch()}>{t('Try again')}</ProductAction>
            {!teaching && <Link className="v-home-secondary" to={browse.path}>{browse.label}</Link>}
          </>} /> : <>
          {source ? <details className="v-home-source" key={action.route + action.updatedAt}>
            <summary className="v-home-priority-label" aria-label={subject && subject !== title ? curriculum('Source section') + ' · ' + subject : undefined}>
              <BookOpen size={16} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
              <span>{subject && subject !== title ? subject : t(due ? 'Practice due' : 'Lesson details')}</span>
              <ChevronDown size={16} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
            </summary>
            <p className="v-muted v-home-source-title">{source}{when && <span>{when}</span>}</p>
          </details> : firstStep && student && setupContext?.length ? <p className="v-home-priority-label v-home-setup-context"><span className="v-home-setup-parts">{Array.isArray(setupContext) ? setupContext.map(part => <span key={part} className="v-home-setup-part">{part}</span>) : setupContext}</span></p> : roleStart && !teaching && !workspaceStart ? <CueIcon className="v-home-role-symbol" size={38} strokeWidth={1.55} aria-hidden="true" /> : !firstStep && <p className="v-home-priority-label"><CueIcon size={16} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />{
            action.kind === 'TEACHING_PREPARATION' ? classes('Lesson draft')
              : firstStep || sharedReport ? copy('Next for you') : action.dueSoon ? classes('Assignment due soon')
              : action.queued ? classes('Awaiting review') : t(due ? 'Practice due' : 'Continue where you left off')
          }</p>}
          <h2 id="home-next-step" className="break-words" aria-label={displayTitle !== title ? title : undefined}>{displayTitle}</h2>
          {teaching && action.kind === 'TEACHING_PREPARATION' && savedTime &&
            <p className="v-muted">{savedTime}</p>}
          {detail && <p className="v-muted">{detail}{action.kind === 'CLASSWORK' && <> · {classes(classworkStep[action.step])}</>}</p>}
          <AssignmentDueDate dueDate={action.dueDate} locale={locale} t={classes} />
          {targetName && <p className="v-muted">{t('Workspace: {name}', { name: targetName })}</p>}
          <div className="v-home-actions">
            <ProductAction variant="primary" to={targetWorkspace ? undefined : action.route}
              onClick={targetWorkspace ? openInWorkspace : undefined} busy={switching}>
              <span className="v-home-primary-label">{primaryLabel}{role !== 'student' && <ArrowRight className="v-home-cta-arrow shrink-0" size={18} strokeWidth={1.75} aria-hidden="true" />}</span>
            </ProductAction>
            {teaching && !firstStep && !action.reminder && !targetWorkspace && action.route !== '/dashboard/prepare' &&
              <Link className="v-home-secondary" to="/dashboard/prepare">{classes('Prepare a lesson')}</Link>}
            {showAlternative && <Link className="v-home-secondary" to={alternative.path}>{alternative.label}</Link>}
            {action.reminder && <ProductAction variant="quiet" disabled={deferralDisabled}
              onClick={() => defer(action.reminder)}>{currentPlanDeferralLabel(locale)}</ProductAction>}
          </div>
          {switchError && <p role="alert" className="v-muted">{classes('Your saved workspace could not be opened.')}</p>}
          {savedNote && !teaching && !action.queued && ((report || organizationDraft || role === 'student') ?
            <p className={role === 'student' ? 'v-muted v-home-continuity-note' : 'v-muted mt-3'}><span>{savedNote}</span>{!source && when && (student ? <span className="v-home-note-when">{when}</span> : <> · {when}</>)}</p>
            : <details className="v-home-reason"><summary>{copy(role === 'parent' && roleStart ? 'What can I see?' : 'Why this?')}</summary>
              {displayTitle !== title && <p className="v-home-source-title">{title}</p>}
              <p>{reason}{when && <> · {when}</>}</p>
            </details>)}
        </>}
      </div>
    </ProductPanel>
    {bottom}
  </>;
}
