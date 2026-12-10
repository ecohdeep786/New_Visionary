import { useState, useSyncExternalStore } from 'react';
import { onlineManager } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, RotateCcw, Sparkles } from 'lucide-react';
import SpotIllustration from '@/components/landing/SpotIllustration';
import ProductAction from '@/components/ui/ProductAction';
import ProductPanel from '@/components/ui/ProductPanel';
import ProductState from '@/components/ui/ProductState';
import RequestReference from '@/components/ui/RequestReference';
import { useCareerAction } from '@/hooks/useCareerAction';
import { currentPlanDeferralLabel } from '@/lib/homeEngagement';
import { AssignmentDueDate } from '@/components/dashboard/ClassroomAssessment';
import { useConnectedWorkspace } from '@/hooks/ConnectedWorkspaceProvider';
import { classroomHomeKinds } from '@/services/continuityClient';
import { organizationNotificationsPath } from '@/services/organizationNotificationsClient';
import { classroomCopy } from '@/lib/classroomCopy';
import { careerCopy } from '@/lib/careerCopy';
import { connectedSurfaceCopy } from '@/lib/connectedSurfaceCopy';
import { dateLocale } from '@/lib/datetime';
import { guideContinuityCopy } from '@/lib/guideContinuityCopy';
import { homeCopy } from '@/lib/homeCopy';
import { lessonStepLabel } from '@/lib/learningSessionPresentation';
import { personalCurriculumCopy } from '@/lib/personalCurriculumCopy';
import { projectCopy } from '@/lib/projectCopy';
import { projectSourceCopy } from '@/lib/projectSourceCopy';
import { roleMentorCopy } from '@/lib/roleMentorCopy';

const classworkStep = { understand: 'Understand', respond: 'Respond', review: 'Review', revise: 'Revise', study: 'Private study' };
const reportStep = { learning: 'What was explored', practice: 'Practice focus', updates: 'Teacher updates' };
const draftLabel = { cohort: 'Continue cohort draft', curriculum: 'Continue assignment draft', seats: 'Continue seat request' };
const homeArt = { teacher: 'document', professional: 'briefcase', parent: 'handshake', organization: 'briefcase' };
const classroomLabel = action => ({
  CLASSWORK: action.step === 'study' ? 'Continue private study' : 'Continue classwork',
  CLASSROOM_PREPARATION: 'Continue preparation',
  TEACHING_PREPARATION: 'Continue preparation',
  CLASSROOM_REVIEW: action.queued ? 'Review submission' : 'Continue review',
  CLASSROOM_ASSIGNMENT: 'View assignment',
}[action.kind]);

const listenOnline = listener => onlineManager.subscribe(listener);
const isOnline = () => onlineManager.isOnline();
const onlineOnServer = () => true;

function ClassroomQueue({ action, role, locale, defer, deferralDisabled }) {
  const t = classroomCopy(locale);
  const links = roleMentorCopy(locale);
  const teaching = action.teaching;
  const items = action.secondary;
  if (!teaching && !items.length) return null;
  return <section className="v-home-module" aria-labelledby="home-classroom-title">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 id="home-classroom-title" className="v-home-plan-title">{t(teaching ? 'Classroom' : 'Class assignments')}</h2>
      <Link className="v-action-link" to="/dashboard/classes">{links('Open classes')}<ArrowRight size={16} aria-hidden="true" /></Link>
    </div>
    {teaching && <>
      <dl className="mt-4 flex flex-wrap gap-x-8 gap-y-3">
        <div><dt className="v-muted">{t('Active classes')}</dt><dd className="mt-1 text-xl">{teaching.activeClasses}</dd></div>
        <div><dt className="v-muted">{t('Awaiting review')}</dt><dd className="mt-1 text-xl">{teaching.pendingReviews}</dd></div>
      </dl>
      {items.length > 0 && <h3 className="mt-4 font-medium">{t('Work awaiting review')}</h3>}
    </>}
    {items.length > 0 && <ul className="mt-2 space-y-1">
      {items.map(item => <li key={item.route}>
        <Link to={item.route} className="v-home-row">
          <div className="v-home-row-copy">
            <p className="v-home-row-title">{item.title}</p>
            <p className="v-muted">{item.subtitle}</p>
            <AssignmentDueDate dueDate={item.dueDate} locale={locale} t={t} />
          </div>
          <span className="v-home-row-action"><span className="sr-only">{t(classroomLabel(item))}</span>
            <ArrowRight size={18} aria-hidden="true" />
          </span>
        </Link>
        {item.reminder && <ProductAction variant="quiet" className="mt-1" disabled={deferralDisabled}
          aria-label={currentPlanDeferralLabel(locale) + ' · ' + item.title}
          onClick={() => defer(item.reminder)}>{currentPlanDeferralLabel(locale)}</ProductAction>}
      </li>)}
    </ul>}
    {role === 'teacher' && <div className="v-home-actions">
      <Link className="v-action-link" to="/dashboard/prepare">{links('Open lesson drafts')}</Link>
      <Link className="v-action-link" to="/dashboard/growth">{links('Your own growth')}</Link>
    </div>}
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

export default function ContinueCard({ role, locale, priority, recommendation }) {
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
  const due = action?.kind === 'PRACTICE';
  const lesson = action?.kind === 'LEARN' || due;
  const project = action?.kind === 'BUILD';
  const ask = action?.kind === 'ASK';
  const report = action?.kind === 'FAMILY_REPORT';
  const sharedReport = report && !action.saved;
  const organizationDraft = action?.kind === 'ORGANIZATION_DRAFT';
  const classroom = classroomHomeKinds.includes(action?.kind);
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
  const primaryLabel = workspaceStart ? workspacesLink.label : roleStart ? priority.action.label : firstStep ? t('Start learning') : due ? t('Review lesson')
    : lesson ? t('Continue learning') : project ? t('Continue project') : ask ? guide('Continue draft')
      : report ? copy(sharedReport ? 'Open report' : 'Continue report')
      : organizationDraft ? copy(draftLabel[action.step])
      : action?.kind === 'CAREER' ? career('Continue career goal')
      : classroom ? classes(classroomLabel(action)) : curriculum('Continue');
  const date = new Intl.DateTimeFormat(dateLocale(locale), { dateStyle: 'medium', timeZone: 'UTC' });
  const period = report && date.formatRange(new Date(action.period.from + 'T00:00:00Z'), new Date(action.period.to + 'T00:00:00Z'));
  const detail = workspaceStart ? null : roleStart ? priority.detail : firstStep ? copy('Begin with one idea, explore it, then put it to use.')
    : report ? period + ' · ' + copy(reportStep[action.step])
    : lesson ? t(lessonStepLabel[action.step])
    : project && action.step === 'run' ? projectSourceCopy(locale)('Run logs')
    : project ? projectCopy(locale)(action.step === 'history' ? 'Version history' : 'Your working document')
      : action?.subtitle;
  const title = workspaceStart ? copy('Choose a workspace') : roleStart ? priority.title : firstStep ? t('Start learning')
    : ask ? guide('Ask draft') : report ? copy('{name}’s learning report', { name: action.title })
      : organizationDraft ? copy(action.title) : action?.title;
  const reason = workspaceStart ? null : roleStart ? priority.reason : firstStep ? t('Start with a subject from your curriculum.')
    : sharedReport ? copy('Available through active progress sharing.')
    : due ? t('Your lesson is ready for review.') : targetWorkspace ? t('You have unfinished work in another workspace.')
      : curriculum('Your place is saved to your account.');
  const when = action?.updatedAt && <time dateTime={action.updatedAt}>{date.format(new Date(action.updatedAt))}</time>;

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

  return <>
    <ProductPanel variant="soft" className="v-home-priority v-student-hero" aria-labelledby="home-next-step" data-role={role}>
      <div className="v-home-priority-copy">
        {checking ? <>
          <p className="v-home-priority-label"><Sparkles size={16} aria-hidden="true" />{copy('Next for you')}</p>
          <h2 id="home-next-step">{curriculum('Checking where you left off…')}</h2>
        </> : !action ? <ProductState icon={RotateCcw} titleId="home-next-step"
          title={role === 'student' ? t('Learning state could not be checked.') : classes('Saved activity could not be checked.')}
          description={recommendation.isPaused ? classes('Reconnect to check your saved activity.') : t('Try again to check your saved activity.')}
          live="alert" actions={<>
            <ProductAction variant="primary" busy={recommendation.isFetching} onClick={() => recommendation.refetch()}>{t('Try again')}</ProductAction>
            <Link className="v-home-secondary" to={browse.path}>{browse.label}</Link>
          </>} /> : <>
          <p className="v-home-priority-label"><Sparkles size={16} aria-hidden="true" />{
            firstStep || sharedReport ? copy('Next for you') : action.dueSoon ? classes('Assignment due soon')
              : action.queued ? classes('Awaiting review') : t(due ? 'Practice due' : 'Continue where you left off')
          }</p>
          <h2 id="home-next-step" className="break-words">{title}</h2>
          {detail && <p className="v-muted">{detail}{action.kind === 'CLASSWORK' && <> · {classes(classworkStep[action.step])}</>}</p>}
          <AssignmentDueDate dueDate={action.dueDate} locale={locale} t={classes} />
          {targetName && <p className="v-muted">{t('Workspace: {name}', { name: targetName })}</p>}
          <div className="v-home-actions">
            <ProductAction variant="primary" to={targetWorkspace ? undefined : action.route}
              onClick={targetWorkspace ? openInWorkspace : undefined} busy={switching}>
              {primaryLabel}<ArrowRight size={18} aria-hidden="true" />
            </ProductAction>
            {!workspaceStart && (!firstStep || roleStart) && <Link className="v-home-secondary" to={alternative.path}>{alternative.label}</Link>}
            {action.reminder && <ProductAction variant="quiet" disabled={deferralDisabled}
              onClick={() => defer(action.reminder)}>{currentPlanDeferralLabel(locale)}</ProductAction>}
          </div>
          {switchError && <p role="alert" className="v-muted">{classes('Your saved workspace could not be opened.')}</p>}
          {reason && !action.queued && ((report || organizationDraft) ?
            <p className="v-muted mt-3">{reason}{when && <> · {when}</>}</p>
            : <details className="v-home-reason"><summary>{copy('Why this?')}</summary>
              <p>{reason}{when && <> · {when}</>}</p>
            </details>)}
        </>}
      </div>
      <SpotIllustration subject={homeArt[role] ?? 'learn'} className="v-home-priority-art" />
    </ProductPanel>
    {reminderSaved && <p role="status" className="v-muted">{copy('Removed from today’s plan')}</p>}
    {deferral.notice && <div role="alert" className="v-muted">
      <p>{career(deferral.notice)}</p>
      <RequestReference id={deferral.requestId} locale={locale} />
      {unconfirmedReminder && <ProductAction disabled={!online} busy={deferral.pending}
        onClick={() => defer(unconfirmedReminder)}>{t('Try again')}</ProductAction>}
    </div>}
    {action && <ClassroomQueue action={action} role={role} locale={locale} defer={defer} deferralDisabled={deferralDisabled} />}
    {action?.organization && <OrganizationSummary summary={action.organization} copy={copy} locale={locale} />}
    {action?.career && action.kind !== 'CAREER' && <ProductPanel className="v-home-module grid gap-2">
      <h2 className="text-lg font-semibold">{action.career.title}</h2>
      <ProductAction className="justify-self-start" to={action.career.route}>{career('Continue career goal')}</ProductAction>
    </ProductPanel>}
  </>;
}
