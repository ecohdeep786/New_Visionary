import TeachingSubjects from './TeachingSubjects';
import { HomeUpdates } from './HomeWorkspace';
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
import ProductAction from '@/components/ui/ProductAction';
import RequestReference from '@/components/ui/RequestReference';
import { useClassroomHome } from '@/hooks/useClassroomHome';
import { useClassroomClient } from '@/hooks/useClassroomClient';
import { classroomCopy } from '@/lib/classroomCopy';
import { dateLocale } from '@/lib/datetime';
import { classroomLink, preparationLink, preparationListKey } from '@/services/classroomClient';
import { classroomHomeKinds, homeReviewLinks } from '@/services/continuityClient';

const subscribe = listener => onlineManager.subscribe(listener);
const isOnline = () => onlineManager.isOnline();
const serverOnline = () => true;
const denied = error => [400, 401, 403, 404, 409].includes(error?.status);
const isDraft = item => item.version === null || item.draftChanged;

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
  return <div className="v-home-read-error" role="alert">
    <div>
      <p className="v-muted">{message}</p>
      <RequestReference id={error?.requestId} locale={locale} />
    </div>
    {!denied(error) && <ProductAction busy={busy} onClick={retry}>{t('Try again')}</ProductAction>}
  </div>;
}

export default function ConnectedTeacherHome({ work, scope, recommendation, priority }) {
  const { personId, workspaceId, locale } = scope;
  const t = classroomCopy(locale);
  const home = useClassroomHome(scope);
  const client = useClassroomClient(scope);
  const lessons = useQuery({
    queryKey: preparationListKey(personId, workspaceId, null),
    queryFn: ({ signal }) => client.preparations(null, signal),
    enabled: Boolean(personId && workspaceId),
    retry: false,
    gcTime: 0,
    staleTime: 30_000,
    refetchOnReconnect: 'always',
    refetchOnWindowFocus: 'always',
  });
  const online = useSyncExternalStore(subscribe, isOnline, serverOnline);
  const number = new Intl.NumberFormat(locale);
  const date = new Intl.DateTimeFormat(dateLocale(locale), { dateStyle: 'medium' });
  const { classes, insights, rows } = home;
  const activity = recommendation.isError || recommendation.isPaused ? null : recommendation.data;
  const personal = activity && activity.kind !== 'FIRST_STEP' && !classroomHomeKinds.includes(activity.kind);
  const reviews = homeReviewLinks(activity?.secondary);
  const drafts = denied(lessons.error) ? [] : (lessons.data?.items ?? [])
    .filter(item => preparationLink(item.id) !== activity?.route).slice(0, 3);
  const classesDenied = denied(classes.error);
  const offline = !online || home.paused || lessons.isPaused || insights.isPaused;
  const detailError = rows.find(row => row.failed)?.error;
  const readError = classes.error || detailError || (rows.length > 0 && insights.error);
  const empty = classes.isSuccess && rows.length === 0 && !offline;
  const firstClass = empty && !readError && activity?.kind === 'FIRST_STEP' &&
    activity.route === '/dashboard/prepare' && !activity.secondary.length && !drafts.length;
  // An active preparation has a more specific route than its assignment.
  // Never render the same piece of work a second time in the list below.
  const assignments = !classesDenied ? home.assignments.filter(item =>
    activity?.kind !== 'CLASSROOM_PREPARATION' || activity.activityId !== item.assignmentId
  ).sort((a, b) => Number(isDraft(b)) - Number(isDraft(a)) ||
    String(a.dueDate ?? '9999').localeCompare(String(b.dueDate ?? '9999'))).slice(0, 6) : [];

  const current = activity && !classesDenied && rows.find(row =>
    activity.route.startsWith(classroomLink(row.classId)) && !denied(row.error));
  const continuation = <div className="v-home-agenda">
    <ContinueCard role="teacher" locale={locale} priority={priority} recommendation={recommendation}
      cover={current ? <SubjectCover subject={current.subject} title={current.name} cover={current.cover} landscape />
        : <StudyArt title={activity?.title} activity="prepare" featured />} />
  </div>;

  return <>
    {firstClass ? <section className="teaching-welcome" aria-labelledby="teacher-start">
      <StudyArt activity="classes" />
      <h2 id="teacher-start">{t('Create your first class')}</h2>
      <p className="v-muted">{t('Invite students with a class code, then share assignments and review their work.')}</p>
      <div>
        <ProductAction variant="primary" to="/dashboard/classes#new-class"><Plus size={18} aria-hidden="true" />{t('Create class')}</ProductAction>
        <Link className="v-action-link" to="/dashboard/prepare">{t('Prepare a lesson')}<ChevronRight size={16} aria-hidden="true" /></Link>
      </div>
    </section> : !personal && continuation}
    {offline && <p className="v-muted" role="status">{t('Reconnect to check your classes.')}</p>}
    {reviews.length > 0 && <section className="v-home-collection" aria-labelledby="teacher-review-title">
      <h2 id="teacher-review-title">{t('Work awaiting review')}</h2>
      <ul className="v-class-work-list">
        {reviews.map(item => <HomeRow key={item.route} to={item.route} title={item.title} icon={ClipboardCheck}>
          <span className="v-muted"><bdi>{item.subtitle}</bdi>{item.grouped && <> · {t('Submissions')}</>}</span>
        </HomeRow>)}
      </ul>
    </section>}

    <TeachingSubjects key={'subjects-' + work.scope} scope={scope} home={home} lessons={lessons} />

    {/* Reserve room for the assignment column while class details load.
        Otherwise Students can move under the pointer as the first result arrives. */}
    <div className="teaching-day" data-loading-assignments={home.pending && !offline || undefined}>
      {!firstClass && <section className="v-home-collection" aria-labelledby="teacher-classes-title">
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
            ? t('Review counts could not be checked.') : t("We couldn't load your classes. Please try again.")}
          error={readError} busy={home.refreshing} retry={home.refetch} locale={locale} t={t} />}
        {!offline && classes.isPending && <p className="v-muted teaching-loading" role="status">{t('Checking your classes…')}</p>}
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
    </div>
    {(drafts.length > 0 || (!offline && (lessons.isPending || lessons.isError))) &&
      <section className="v-home-collection" aria-labelledby="teacher-preparation-title">
        <h2 id="teacher-preparation-title">{t('Private lesson drafts')}</h2>
        {!offline && lessons.isPending && <p role="status" className="v-muted">{t('Opening lesson drafts…')}</p>}
        {!offline && lessons.isError && <HomeReadError
          message={t(denied(lessons.error) ? 'This lesson draft is unavailable.' : 'Lesson drafts could not be loaded.')}
          error={lessons.error} busy={lessons.isFetching} retry={() => lessons.refetch()} locale={locale} t={t} />}
        {drafts.length > 0 && <ul className="v-class-work-list">
          {drafts.map(item => <HomeRow key={item.id} to={preparationLink(item.id)} title={item.title} icon={NotebookPen}>
            <time className="v-muted" dateTime={item.updatedAt}>{date.format(new Date(item.updatedAt))}</time>
          </HomeRow>)}
        </ul>}
      </section>}
    {personal && continuation}
    <HomeUpdates key={work.scope} work={work} />
  </>;
}
