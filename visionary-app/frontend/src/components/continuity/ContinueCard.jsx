import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, RotateCcw, Sparkles } from 'lucide-react';
import SpotIllustration from '@/components/landing/SpotIllustration';
import ProductAction from '@/components/ui/ProductAction';
import ProductPanel from '@/components/ui/ProductPanel';
import ProductState from '@/components/ui/ProductState';
import { AssignmentDueDate } from '@/components/dashboard/ClassroomAssessment';
import { useConnectedWorkspace } from '@/hooks/ConnectedWorkspaceProvider';
import { classroomHomeKinds } from '@/services/continuityClient';
import { classroomCopy } from '@/lib/classroomCopy';
import { careerCopy } from '@/lib/careerCopy';
import { connectedSurfaceCopy } from '@/lib/connectedSurfaceCopy';
import { dateLocale } from '@/lib/datetime';
import { guideContinuityCopy } from '@/lib/guideContinuityCopy';
import { homeCopy } from '@/lib/homeCopy';
import { lessonStepLabel } from '@/lib/learningSessionPresentation';
import { personalCurriculumCopy } from '@/lib/personalCurriculumCopy';
import { projectCopy } from '@/lib/projectCopy';
import { roleMentorCopy } from '@/lib/roleMentorCopy';

const classworkStep = { understand: 'Understand', respond: 'Respond', review: 'Review', revise: 'Revise', study: 'Private study' };
const classroomLabel = action => ({
  CLASSWORK: action.step === 'study' ? 'Continue private study' : 'Continue classwork',
  CLASSROOM_PREPARATION: 'Continue preparation',
  CLASSROOM_REVIEW: action.queued ? 'Review submission' : 'Continue review',
  CLASSROOM_ASSIGNMENT: 'View assignment',
}[action.kind]);

function ClassroomQueue({ action, role, locale }) {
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
      </li>)}
    </ul>}
    {role === 'teacher' && <div className="v-home-actions">
      <Link className="v-action-link" to="/dashboard/prepare">{links('Open lesson drafts')}</Link>
      <Link className="v-action-link" to="/dashboard/growth">{links('Your own growth')}</Link>
    </div>}
  </section>;
}

export default function ContinueCard({ role, locale, priority, recommendation }) {
  const navigate = useNavigate();
  const { workspaces, selectWorkspace } = useConnectedWorkspace();
  const [switching, setSwitching] = useState(false);
  const [switchError, setSwitchError] = useState(false);
  const t = connectedSurfaceCopy(locale);
  const copy = homeCopy(locale);
  const classes = classroomCopy(locale);
  const curriculum = personalCurriculumCopy(locale);
  const guide = guideContinuityCopy(locale);
  const career = careerCopy(locale);
  const checking = recommendation.isPending && !recommendation.isPaused;
  const action = recommendation.isError || recommendation.isPaused ? null : recommendation.data;
  const due = action?.kind === 'PRACTICE';
  const lesson = action?.kind === 'LEARN' || due;
  const project = action?.kind === 'BUILD';
  const ask = action?.kind === 'ASK';
  const classroom = classroomHomeKinds.includes(action?.kind);
  const targetWorkspace = action?.targetWorkspaceId;
  const targetName = targetWorkspace && workspaces.find(row => row.id === targetWorkspace)?.name;
  const firstStep = action?.kind === 'FIRST_STEP';
  const roleStart = firstStep && role !== 'student';
  const browse = role === 'teacher' || classroom
    ? { path: '/dashboard/classes', label: roleMentorCopy(locale)('Open classes') }
    : { path: '/dashboard/learn', label: t('Browse curriculum') };
  const alternative = roleStart ? priority.alternative
    : project ? { path: '/dashboard/build', label: projectCopy(locale)('Back to projects') } : browse;
  const primaryLabel = roleStart ? priority.action.label : firstStep ? t('Start learning') : due ? t('Review lesson')
    : lesson ? t('Continue learning') : project ? t('Continue project') : ask ? guide('Continue draft')
      : action?.kind === 'CAREER' ? career('Continue career goal')
      : classroom ? classes(classroomLabel(action)) : curriculum('Continue');
  const detail = roleStart ? priority.detail : firstStep ? copy('Begin with one idea, explore it, then put it to use.')
    : lesson ? t(lessonStepLabel[action.step]) : project ? projectCopy(locale)(action.step === 'history' ? 'Version history' : 'Your working document')
      : action?.subtitle;
  const reason = roleStart ? priority.reason : firstStep ? t('Start with a subject from your curriculum.')
    : due ? t('Your lesson is ready for review.') : targetWorkspace ? t('You have unfinished work in another workspace.')
      : curriculum('Your place is saved to your account.');
  const date = new Intl.DateTimeFormat(dateLocale(locale), { dateStyle: 'medium', timeZone: 'UTC' });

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
            firstStep ? copy('Next for you') : action.dueSoon ? classes('Assignment due soon')
              : action.queued ? classes('Awaiting review') : t(due ? 'Practice due' : 'Continue where you left off')
          }</p>
          <h2 id="home-next-step">{roleStart ? priority.title : firstStep ? t('Start learning') : ask ? guide('Ask draft') : action.title}</h2>
          {detail && <p className="v-muted">{detail}{action.kind === 'CLASSWORK' && <> · {classes(classworkStep[action.step])}</>}</p>}
          <AssignmentDueDate dueDate={action.dueDate} locale={locale} t={classes} />
          {targetName && <p className="v-muted">{t('Workspace: {name}', { name: targetName })}</p>}
          <div className="v-home-actions">
            <ProductAction variant="primary" to={targetWorkspace ? undefined : action.route}
              onClick={targetWorkspace ? openInWorkspace : undefined} busy={switching}>
              {primaryLabel}<ArrowRight size={18} aria-hidden="true" />
            </ProductAction>
            {(!firstStep || roleStart) && <Link className="v-home-secondary" to={alternative.path}>{alternative.label}</Link>}
          </div>
          {switchError && <p role="alert" className="v-muted">{classes('Your saved workspace could not be opened.')}</p>}
          {!action.queued && <details className="v-home-reason"><summary>{copy('Why this?')}</summary>
            <p>{reason}{action.updatedAt && <> · <time dateTime={action.updatedAt}>{date.format(new Date(action.updatedAt))}</time></>}</p>
          </details>}
        </>}
      </div>
      <SpotIllustration subject={role === 'teacher' ? 'document' : role === 'professional' ? 'briefcase' : 'learn'} className="v-home-priority-art" />
    </ProductPanel>
    {action && <ClassroomQueue action={action} role={role} locale={locale} />}
    {action?.career && action.kind !== 'CAREER' && <ProductPanel className="v-home-module grid gap-2">
      <h2 className="text-lg font-semibold">{action.career.title}</h2>
      <ProductAction className="justify-self-start" to={action.career.route}>{career('Continue career goal')}</ProductAction>
    </ProductPanel>}
  </>;
}
