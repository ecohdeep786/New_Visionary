import { WorkspaceSkeleton } from '@/components/ui/WorkspaceFeedback';
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import EmptyArtwork from '@/components/ui/EmptyArtwork';
import ProductState from '@/components/ui/ProductState';
import { CalendarDays, ChevronRight, ClipboardCheck, GraduationCap } from 'lucide-react';
import { AvatarFace } from '@/components/ProfileAvatar';
import ProductAction from '@/components/ui/ProductAction';
import { classroomLink } from '@/services/classroomClient';
import { collect } from '@/lib/teacherCalendar';
import { collectReviews } from '@/lib/teacherReview';
import { Week } from './TeachingCalendar';

const sections = [
  ['', 'Classes', GraduationCap], ['review', 'Submissions', ClipboardCheck], ['calendar', 'Calendar', CalendarDays],
];
const options = { retry: false, staleTime: 0, gcTime: 0, refetchOnWindowFocus: 'always' };
const path = '/dashboard/classes';

export function TeachingSections({ view, t }) {
  return <nav aria-label={t('Your classes')} className="desk-tabs">
    {sections.map(([id, label, Icon]) => <Link key={id} to={id ? path + '?view=' + id : path}
      aria-current={(view || '') === id ? 'page' : undefined}>
      <Icon size={18} strokeWidth={1.8} aria-hidden="true" />{t(label)}
    </Link>)}
  </nav>;
}

function LoadError({ query, t }) {
  return <div className="desk-read-error">
    <p role="alert">{t(query.isPaused ? 'Reconnect to check your classes.' : 'The classroom could not be loaded.')}</p>
    <ProductAction variant="quiet" onClick={() => query.refetch()}>{t('Retry')}</ProductAction>
  </div>;
}

function SubmissionGroup({ room, group, reviewed, t, locale }) {
  const date = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' });
  const number = new Intl.NumberFormat(locale);
  return <details className="desk-work" open={group.items.length <= 3}>
    <summary>
      <ClipboardCheck aria-hidden="true" size={19} />
      <strong dir="auto">{group.title}</strong><span>{number.format(group.items.length)}</span>
      <ChevronRight aria-hidden="true" size={17} />
    </summary>
    <ul>{group.items.map(item => <li key={item.submissionId}>
      <Link to={classroomLink(room.classId, { tab: reviewed ? 'gradebook' : 'review',
        assignment: item.assignmentId, submission: item.submissionId,
        ...(reviewed ? { status: 'all' } : { filterAssignment: item.assignmentId }) })}>
        <span className="v-classroom-avatar v-classroom-avatar-sm" aria-hidden="true">
          <AvatarFace name={item.learnerName} photo={item.learnerPhoto} />
        </span>
        <bdi>{item.learnerName}</bdi>
        <span className="v-muted">{reviewed ? item.points != null
          ? t('{points} of {total} points', { points: item.points, total: item.maxPoints })
          : t(item.state === 'graded' ? 'Graded' : 'Returned for revision')
          : item.hasDraft ? t('Review draft saved') : date.format(new Date(item.submittedAt))}</span>
        <ChevronRight size={16} aria-hidden="true" />
      </Link>
    </li>)}</ul>
  </details>;
}

function ReviewList({ scope, client, rooms, reviewed, t }) {
  const query = useQuery({
    ...options,
    queryKey: ['account', scope.personId, 'class-reviews', scope.workspaceId, rooms.map(room => room.classId), reviewed],
    queryFn: ({ signal }) => collectReviews(client, rooms, reviewed, signal),
    // Across classes one refresh reads each room. Scale the interval with that work.
    refetchInterval: query => query.state.error || query.state.data?.some(row => row.failed)
      ? false : Math.max(1, rooms.length) * 10_000,
    refetchIntervalInBackground: false,
  });
  if (query.isError || query.isPaused) return <LoadError {...{ query, t }} />;
  if (!query.data) return <WorkspaceSkeleton label={t('Checking submissions…')} variant="compact" rows={3} />;
  if (!query.data.length) return <ProductState live="status" artwork={<EmptyArtwork kind={reviewed ? 'reviewed' : 'assignments'} />}
    title={t(reviewed ? 'No reviewed work yet' : 'Nothing to review')}
    description={t(reviewed ? 'Work appears here after you return it or release a grade.'
      : 'Submitted classwork appears here for review.')} />;
  return query.data.map(({ room, groups, failed }) => <section key={room.classId} className="desk-review-room">
    <h2><Link to={classroomLink(room.classId, { tab: reviewed ? 'gradebook' : 'review' })}>
      <bdi>{room.name}</bdi><ChevronRight size={18} aria-hidden="true" />
    </Link></h2>
    {failed ? <LoadError {...{ query, t }} /> :
      groups.map(group => <SubmissionGroup key={group.assignmentId} {...{ room, group, reviewed, t }} locale={scope.locale} />)}
  </section>);
}

function AcrossClasses({ scope, client, t }) {
  const [params, setParams] = useSearchParams();
  const reviewed = params.get('reviewed') === '1';
  const query = useQuery({
    ...options, queryKey: ['account', scope.personId, 'review-classes', scope.workspaceId],
    queryFn: ({ signal }) => collect(signal, after => client.list(after, signal), 'items'),
  });
  if (query.isError || query.isPaused) return <LoadError {...{ query, t }} />;
  if (!query.data) return <WorkspaceSkeleton label={t('Checking your classes…')} variant="compact" rows={3} />;
  if (!query.data.length) return <ProductState artwork={<EmptyArtwork kind="students" />} title={t('No classes yet')}
    actions={<ProductAction to="/dashboard/classes">{t('Your classes')}</ProductAction>} />;
  const active = query.data.find(item => item.classId === params.get('class'));
  function filters(done, id) {
    return new URLSearchParams({ view: 'review', ...(done && { reviewed: '1' }), ...(id && { class: id }) });
  }
  return <div className="desk-reviews">
    <div className="desk-controls">
      <nav aria-label={t('Review status')} className="teaching-review-status">
        {[false, true].map(done => <Link key={String(done)} aria-current={reviewed === done ? 'page' : undefined}
          to={'?' + filters(done, active?.classId)}>{t(done ? 'Reviewed' : 'To review')}</Link>)}
      </nav>
      <select className="v-field" aria-label={t('Choose a class')} value={active?.classId ?? ''}
        onChange={event => setParams(filters(reviewed, event.target.value))}>
        <option value="">{t('All classes')}</option>
        {query.data.map(item => <option key={item.classId} value={item.classId}>{item.name}</option>)}
      </select>
    </div>
    <ReviewList rooms={active ? [active] : query.data} {...{ scope, client, reviewed, t }} />
  </div>;
}

export default function TeachingDesk({ view, scope, client, t }) {
  return <div className="v-class-memberships desk-page">
    <h1 className="v-title">{t(view === 'calendar' ? 'Class calendar' : 'Submissions')}</h1>
    <TeachingSections {...{ view, t }} />
    {view === 'calendar' ? <Week expanded {...{ scope, client, t }} /> : <AcrossClasses {...{ scope, client, t }} />}
  </div>;
}
