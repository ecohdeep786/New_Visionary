import { assignmentPreview, homeDate, isDraft, lessonDraftsOnPage } from '@/lib/homeAgenda';
import LessonDraftList from './LessonDraftList';
import { TeacherAccess, TeacherStudio, usePersonalTeacher } from './TeacherStudio';
import TeachingSubjects from './TeachingSubjects';
import { HomeUpdates } from './HomeWorkspace';
import EmptyArtwork from '@/components/ui/EmptyArtwork';
import { useSyncExternalStore } from 'react';
import { onlineManager, useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ChevronRight, ClipboardCheck, NotebookPen, Plus } from 'lucide-react';
import StudyArt from '@/components/ui/StudyArt';
import ClassBanner from '@/components/ui/ClassBanner';
import SubjectCover from '@/components/ui/SubjectCover';
import TeachingCalendar from './TeachingCalendar';
import ContinueCard from '@/components/continuity/ContinueCard';
import { AssignmentDueDate } from '@/components/dashboard/ClassroomAssessment';
import { AvatarFace } from '@/components/ProfileAvatar';
import ProductAction from '@/components/ui/ProductAction';
import { WorkspaceSkeleton } from '@/components/ui/WorkspaceFeedback';
import ReadRecovery from './ReadRecovery';
import { workspaceText } from '@/lib/workspaceStrings';
import { rosterPreviewQuery, useClassroomHome } from '@/hooks/useClassroomHome';
import { useClassroomClient } from '@/hooks/useClassroomClient';
import { classroomCopy } from '@/lib/classroomCopy';
import { connectedSurfaceCopy } from '@/lib/connectedSurfaceCopy';
import { dateLocale } from '@/lib/datetime';
import { classroomLink, preparationLink, preparationListKey } from '@/services/classroomClient';
import { classroomHomeKinds, homeReviewLinks } from '@/services/continuityClient';

const subscribe = listener => onlineManager.subscribe(listener);
const isOnline = () => onlineManager.isOnline();
const serverOnline = () => true;
const denied = error => [400, 401, 403, 404, 409].includes(error?.status);

function DateMark({ dueDate, locale }) {
  const date = new Date(dueDate + 'T00:00:00Z');
  const part = field => new Intl.DateTimeFormat(dateLocale(locale), { ...field, timeZone: 'UTC' }).format(date);
  return <span className="teaching-date-mark" aria-hidden="true">
    <span>{part({ month: 'short' })}</span>
    <b>{part({ day: 'numeric' })}</b>
  </span>;
}

function HomeRow({ to, title, children, icon: Icon, due, locale }) {
  return <li>
    <Link to={to}>
      {due ? <DateMark dueDate={due} locale={locale} /> : <span className="v-home-list-mark" aria-hidden="true">
        <Icon size={20} className="shrink-0" strokeWidth={1.75} />
      </span>}
      <span className="v-class-work-copy">
        <strong dir="auto">{title}</strong>
        {children}
        {due && <AssignmentDueDate dueDate={due} locale={locale} t={classroomCopy(locale)} />}
      </span>
      <ChevronRight size={18} className="shrink-0" strokeWidth={1.75} aria-hidden="true" />
    </Link>
  </li>;
}

function HomeReadError({ message, error, busy, retry, locale, t }) {
  return <ReadRecovery title={message} error={error} blocked={denied(error)} busy={busy} onRetry={retry}
    retryLabel={t('Try again')} alternative={{ to: '/dashboard/ask', label: workspaceText(locale, 'ask') }} />;
}

/* A class card names its teacher on the student side; the teacher side returns
   the favour with the first few enrolled learners. The count above remains the
   authoritative total, while these circles are just the human preview. */
function ClassRosterPeek({ row, scope, client }) {
  const enabled = Boolean(scope.personId && scope.workspaceId && row.learners > 0 && !denied(row.error));
  const roster = useQuery({
    ...rosterPreviewQuery(scope, row.classId, client),
    enabled: query => enabled && !(query.state.error?.retryAt > Date.now()),
    retry: false,
    retryOnMount: false,
    gcTime: 0,
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });
  const people = roster.data?.items ?? [];
  if (!enabled || !people.length) return null;
  const shown = people.slice(0, 4);
  const total = row.learners ?? people.length;
  const extra = Math.max(0, total - shown.length);
  const single = total === 1 && shown.length === 1;
  return <span className="class-banner-people" aria-hidden={single ? undefined : 'true'}>
    {shown.map(item => <span className="class-banner-person-avatar" key={item.enrollmentId} aria-hidden="true">
      <AvatarFace name={item.name} photo={item.photo} />
    </span>)}
    {extra > 0 && <span className="class-banner-person-avatar class-banner-more" aria-hidden="true">+{extra}</span>}
    {single && <span className="class-banner-person-name" dir="auto">{shown[0].name}</span>}
  </span>;
}

export default function ConnectedTeacherHome({ work, scope, recommendation, priority }) {
  const { personId, workspaceId, locale } = scope;
  const t = classroomCopy(locale);
  const surface = connectedSurfaceCopy(locale);
  const home = useClassroomHome(scope);
  const client = useClassroomClient(scope);
  const lessons = useQuery({
    queryKey: preparationListKey(personId, workspaceId, null),
    queryFn: ({ signal }) => client.preparations(null, signal),
    enabled: Boolean(personId && workspaceId),
    retry: false,
    retryOnMount: false,
    gcTime: 0,
    staleTime: 30_000,
    refetchOnReconnect: query => query.state.error?.retryAt > Date.now() ? false : 'always',
    refetchOnWindowFocus: query => query.state.error ? false : 'always',
  });
  const online = useSyncExternalStore(subscribe, isOnline, serverOnline);
  const number = new Intl.NumberFormat(locale);
  const { classes, insights, rows } = home;
  const activity = recommendation.isError || recommendation.isPaused ? null : recommendation.data;
  const personal = activity && activity.kind !== 'FIRST_STEP' && !classroomHomeKinds.includes(activity.kind);
  const reviews = homeReviewLinks(activity?.secondary);
  const featuredLesson = activity?.route?.startsWith('/dashboard/prepare?')
    ? new URLSearchParams(activity.route.split('?')[1]).get('lesson') : null;
  const drafts = denied(lessons.error) ? []
    : lessonDraftsOnPage(lessons.data?.items ?? [], featuredLesson).slice(0, 3);
  const classesDenied = denied(classes.error);
  const offline = !online || home.paused || lessons.isPaused || insights.isPaused;
  const detailError = rows.find(row => row.failed)?.error;
  const readError = classes.error || detailError || (rows.length > 0 && insights.error);
  const bothUnavailable = !offline && readError && lessons.isError && !rows.length && !drafts.length;
  const privateTools = usePersonalTeacher();
  const restricted = privateTools && bothUnavailable && classes.error?.status===404 && lessons.error?.status===404;
  const empty = classes.isSuccess && rows.length === 0 && !offline;
  const checkingFirstStep = !offline && (recommendation.isPending ||
    (privateTools && (classes.isPending || (classes.error?.status===404 && lessons.isPending))) ||
    (activity?.kind === 'FIRST_STEP' && (classes.isPending || lessons.isPending)) ||
    (recommendation.disabled && empty && lessons.isPending));
  const genericStart = activity?.kind === 'FIRST_STEP' && activity.route === '/dashboard/prepare' &&
    !activity.targetWorkspaceId && !activity.career;
  // The hosted classroom can read classes and drafts without recommendations.
  // Wait for both lists before treating an existing teacher as a new one.
  const firstClass = empty && !readError && lessons.isSuccess && !drafts.length &&
    (recommendation.disabled || (genericStart && !activity.secondary.length));
  // An active preparation has a more specific route than its assignment.
  // Never render the same piece of work a second time in the list below.
  const assignments = !classesDenied ? assignmentPreview(home.assignments.filter(item =>
    activity?.kind !== 'CLASSROOM_PREPARATION' || activity.activityId !== item.assignmentId
  ), homeDate(new Date())) : [];
  const showDrafts = !bothUnavailable && (drafts.length > 0 || (!offline && (lessons.isPending || lessons.isError)));
  const reviewClasses = rows.filter(row => !denied(row.error) && (row.pendingReviews ?? 0) > 0);
  // Show a total only after the authorized insights query succeeds. Deadlines
  // and unpublished work already have direct links in Assignments.
  const pendingTotal = insights.isSuccess && !offline && !classesDenied
    ? home.totals?.pendingReviews ?? reviewClasses.reduce((sum, row) => sum + row.pendingReviews, 0) : 0;
  // A real queue takes priority over a generic invitation to start a draft.
  // Keep saved work, cross-workspace suggestions and recovery actions intact.
  const reviewFirst = pendingTotal > 0 && (recommendation.disabled || genericStart);

  const current = activity && !classesDenied && rows.find(row =>
    activity.route.startsWith(classroomLink(row.classId)) && !denied(row.error));
  const continuation = !recommendation.disabled && <div className="v-home-agenda">
    <ContinueCard role="teacher" locale={locale} priority={priority} recommendation={recommendation}
      cover={current ? <SubjectCover subject={current.subject} title={current.name} cover={current.cover} landscape />
        : <StudyArt title={activity?.title} activity="prepare" featured />} />
  </div>;

  if (checkingFirstStep) return <WorkspaceSkeleton variant="page" label={t('Checking your classes…')} rows={3} />;
  return <>
    {privateTools && (restricted || (recommendation.disabled && !reviewFirst && !firstClass && !bothUnavailable && !offline)) &&
      <TeacherStudio scope={scope}/>}
    {firstClass ? <section className="teaching-welcome" aria-labelledby="teacher-start">
      <EmptyArtwork kind="teacher" />
      <h2 id="teacher-start">{t('Create your first class')}</h2>
      <p className="v-muted">{t('Invite students with a class code, then share assignments and review their work.')}</p>
      <div>
        <ProductAction variant="primary" to="/dashboard/classes#new-class"><Plus size={18} aria-hidden="true" />{t('Create class')}</ProductAction>
        <Link className="v-action-link" to="/dashboard/prepare">{t('Prepare a lesson')}<ChevronRight size={16} aria-hidden="true" /></Link>
      </div>
    </section> : !reviewFirst && !personal && !bothUnavailable && continuation}
    {offline && <p className="v-muted" role="status">{t('Reconnect to check your classes.')}</p>}
    {pendingTotal > 0 && <section className="teacher-today" aria-labelledby="teacher-today-title">
      <div className="teacher-today-head">
        <ClipboardCheck size={26} strokeWidth={1.75} aria-hidden="true" />
        <h2 id="teacher-today-title">{t(pendingTotal === 1 ? '{number} submission awaiting review' : '{number} submissions awaiting review', { number: number.format(pendingTotal) })}</h2>
      </div>
      <div className="teacher-today-actions">
        <ProductAction variant={reviewFirst ? 'primary' : 'secondary'} to="/dashboard/classes?view=review">
          {surface('Review submissions')}
        </ProductAction>
        {reviewFirst && <Link className="v-action-link" to="/dashboard/prepare">{t('Prepare a lesson')}</Link>}
      </div>
    </section>}
    {reviews.length > 0 && !(pendingTotal > 0) && <section className="v-home-collection" aria-labelledby="teacher-review-title">
      <h2 id="teacher-review-title">{t('Work awaiting review')}</h2>
      <ul className="v-class-work-list">
        {reviews.map(item => <HomeRow key={item.route} to={item.route} title={item.title} icon={ClipboardCheck}>
          <span className="v-muted"><bdi>{item.subtitle}</bdi>{item.grouped && <> · {t('Submissions')}</>}</span>
        </HomeRow>)}
      </ul>
    </section>}

    <TeachingSubjects key={'subjects-' + work.scope} scope={scope} home={home} lessons={lessons} restricted={restricted} />
    {restricted && <TeacherAccess compact locale={locale} onRetry={()=>{ void classes.refetch(); void lessons.refetch(); }}/>}

    {/* Reserve room for the assignment column while class details load.
        Otherwise Students can move under the pointer as the first result arrives. */}
    {!restricted && <div className="teaching-day" data-loading-assignments={home.pending && !offline || undefined}>
      {bothUnavailable && <HomeReadError message={t('Classes and lesson drafts couldn’t be loaded.')}
        error={denied(readError) || lessons.error?.retryAt > (readError.retryAt || 0) ? lessons.error : readError}
        busy={home.refreshing || lessons.isFetching}
        retry={() => Promise.all([home.refetch(), !denied(lessons.error) && lessons.refetch()])} locale={locale} t={t} />}
      {!firstClass && !bothUnavailable && <section className="v-home-collection" aria-labelledby="teacher-classes-title">
        <div className="v-class-hub-heading">
          <h2 id="teacher-classes-title">{t('Your classes')}</h2>
          {!classesDenied && rows.length > 0 && <div className="teaching-class-actions">
            <Link className="v-action-link" to="/dashboard/classes#new-class" aria-label={t('Create class')} title={t('Create class')}>
              <Plus size={17} aria-hidden="true" /><span>{t('Create class')}</span>
            </Link>
            <TeachingCalendar {...{ scope, client, t }} />
            <Link className="v-action-link" to="/dashboard/classes">{t('All classes')}<ChevronRight size={16} aria-hidden="true" /></Link>
          </div>}
        </div>
        {!offline && readError && <HomeReadError
          message={denied(readError) ? t('This classroom is unavailable.') : readError === insights.error
            ? t('Review counts could not be checked.') : rows.length
              ? t('Some class information may be out of date.') : t("We couldn't load your classes. Please try again.")}
          error={readError} busy={home.refreshing} retry={home.refetch} locale={locale} t={t} />}
        {!offline && classes.isPending && <WorkspaceSkeleton label={t('Checking your classes…')} rows={2} />}
        {empty && <div className="v-home-first-class">
          <p className="v-muted">{t('No classes yet')}</p>
          <ProductAction to="/dashboard/classes#new-class"><Plus size={18} aria-hidden="true" />{t('Create class')}</ProductAction>
        </div>}
        {!classesDenied && rows.length > 0 && <ul className="teaching-classes">
          {rows.map(row => <li key={row.classId}>
            <Link to={classroomLink(row.classId, { tab: 'overview' })} className="teaching-class">
              <ClassBanner room={row} />
              <span>
                <strong dir="auto">{row.name}</strong>
                <span className="teaching-class-meta v-muted">
                  {row.subject && row.subject !== row.name && <bdi>{row.subject}</bdi>}
                  {row.learners != null && <span>{t(row.learners === 1 ? '{number} student' : '{number} students', { number: number.format(row.learners) })}</span>}
                </span>
                <ClassRosterPeek row={row} scope={scope} client={client} />
              </span>
              <ChevronRight size={16} aria-hidden="true" />
            </Link>
            {!denied(row.error) && <div className="teaching-class-links">
              <Link className="v-action-link" to={classroomLink(row.classId, { tab: 'review' })}>
                {row.pendingReviews > 0 && !insights.isError ? t('Awaiting review') + ' · ' + number.format(row.pendingReviews) : t('Submissions')}
                <span className="sr-only"> · {row.name}</span>
              </Link>
              <Link className="v-action-link" to={classroomLink(row.classId, { tab: 'roster' })}>
                {t('Students')}<span className="sr-only"> · {row.name}</span>
              </Link>
            </div>}
          </li>)}
        </ul>}
      </section>}

      {(assignments.length > 0 || showDrafts) && <div className="teaching-plans">
        {assignments.length > 0 && <section className="v-home-collection" aria-labelledby="teacher-classwork-title">
          <h2 id="teacher-classwork-title">{t('Assignments')}</h2>
          <ul className="v-class-work-list">
            {assignments.map(item => <HomeRow key={item.assignmentId} title={item.title} icon={isDraft(item) ? NotebookPen : ClipboardCheck}
              due={item.dueDate} locale={locale}
              to={classroomLink(item.classId, { assignment: item.assignmentId })}>
              <span className="v-muted"><bdi>{item.className}</bdi>{isDraft(item) && <>
                {' · '}{t(item.version === null ? 'Unpublished draft' : 'Unpublished changes')}
              </>}</span>
            </HomeRow>)}
          </ul>
        </section>}
        {showDrafts && <section className="v-home-collection" aria-labelledby="teacher-preparation-title">
          <div className="teacher-drafts-heading">
            <h2 id="teacher-preparation-title">{t('Lesson drafts')}</h2>
            <Link className="v-action-link" to={preparationLink()}>
              {t('All drafts')}<ChevronRight size={16} aria-hidden="true" />
            </Link>
          </div>
          {!offline && lessons.isPending && <WorkspaceSkeleton rows={2} label={t('Opening lesson drafts…')} />}
          {!offline && lessons.isError && <HomeReadError
            message={t(denied(lessons.error) ? 'This lesson draft is unavailable.' : 'Lesson drafts could not be loaded.')}
            error={lessons.error} busy={lessons.isFetching} retry={() => lessons.refetch()} locale={locale} t={t} />}
          {drafts.length > 0 && <LessonDraftList drafts={drafts} locale={locale} t={t} labelledBy="teacher-preparation-title" />}
        </section>}
      </div>}
    </div>}
    {personal && continuation}
    <HomeUpdates key={work.scope} work={work} />
  </>;
}
