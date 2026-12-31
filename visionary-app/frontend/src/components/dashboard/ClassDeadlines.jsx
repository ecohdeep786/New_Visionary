import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { CalendarDays, ChevronRight } from 'lucide-react';
import { classroomLink } from '@/services/classroomClient';
import { collect, sortByDeadline } from '@/lib/teacherCalendar';
import { AssignmentDueDate } from './ClassroomAssessment';
import ProductAction from '@/components/ui/ProductAction';

export default function ClassDeadlines({ scope, client, t, room, detail, compact=false }) {
  const { classId } = room;
  const { locale } = scope;
  const complete = detail && !detail.nextAfter;
  const query = useQuery({
    queryKey: ['account', scope.personId, 'class-deadlines', scope.workspaceId, classId],
    enabled: !complete, retry: false, gcTime: 0, refetchOnWindowFocus: 'always',
    queryFn: ({ signal }) => collect(signal, after => client.detail(classId, after, signal), 'assignments'),
  });
  const now = new Date();
  const day = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const rows = complete ? detail.assignments : query.data;
  const due = rows && sortByDeadline(rows.filter(item => item.version && item.dueDate && item.dueDate >= day)).slice(0, 3);
  if (compact && !due?.length && !query.isError && !query.isPaused) return null;
  return <section className="class-deadlines">
    <h2><CalendarDays size={18} aria-hidden="true" />{t('Upcoming deadlines')}</h2>
    {!complete && (query.isError || query.isPaused) ? <ProductAction onClick={() => query.refetch()}>{t('Retry')}</ProductAction>
      : !due ? <p className="v-muted" role="status">{t('Checking deadlines…')}</p>
      : due.length ? <ul>{due.map(item => <li key={item.assignmentId}>
        <Link to={classroomLink(classId, { assignment: item.assignmentId })}>
          <strong dir="auto">{item.title}</strong>
          <AssignmentDueDate {...{ locale, t }} dueDate={item.dueDate} dueTime={item.dueTime} />
        </Link>
      </li>)}</ul> : <p className="v-muted">{t('No upcoming deadlines.')}</p>}
    <Link className="v-action-link" to={'/dashboard/classes?view=calendar&class=' + classId}>
      {t('Open calendar')}<ChevronRight size={16} aria-hidden="true" />
    </Link>
  </section>;
}
