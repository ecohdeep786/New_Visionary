import { useId, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import ProductAction from '@/components/ui/ProductAction';
import { calendarWeek, teacherCalendar } from '@/lib/teacherCalendar';
import { dateLocale } from '@/lib/datetime';
import { classroomLink } from '@/services/classroomClient';

export function Week({ scope, client, t, expanded = false }) {
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState('');
  const [params] = useSearchParams();
  const [room, setRoom] = useState(null);
  const filter = room ?? (expanded ? params.get('class') : '');
  const query = useQuery({
    queryKey: ['account', scope.personId, 'teaching-calendar', scope.workspaceId],
    queryFn: ({ signal }) => teacherCalendar(client, signal),
    retry: false, staleTime: 0, gcTime: 0, refetchOnWindowFocus: 'always',
  });
  const date = new Date();
  const today = new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const week = calendarWeek(today, offset);
  function format(day, options) {
    return new Intl.DateTimeFormat(dateLocale(scope.locale), { ...options, timeZone: 'UTC' }).format(new Date(day + 'T00:00:00Z'));
  }
  function go(next) {
    setOffset(next);
    setSelected('');
  }
  if (query.isError || query.isPaused) return <div className="teaching-comments-body">
    <p role="alert">{t(query.isPaused ? 'Reconnect to check your classes.' : 'Could not load the calendar.')}</p>
    <ProductAction onClick={() => query.refetch()}>{t('Retry')}</ProductAction>
  </div>;
  if (!query.data) return <div className="teaching-comments-body"><p role="status">{t('Checking deadlines…')}</p></div>;
  const active = query.data.classes.some(item => item.classId === filter) ? filter : '';
  const due = query.data.work.filter(item => (!active || item.classId === active) && week.includes(item.dueDate));
  const visible = due.filter(item => !selected || item.dueDate === selected);
  return <div className="teaching-week">
    <div className="teaching-section-heading">
      <select className="v-field" aria-label={t('Choose a class')} value={active} onChange={e => {
        setRoom(e.target.value);
        setSelected('');
      }}>
        <option value="">{t('All classes')}</option>
        {query.data.classes.map(item => <option key={item.classId} value={item.classId}>{item.name}</option>)}
      </select>
      <ProductAction variant="quiet" onClick={() => go(0)}>{t('Today')}</ProductAction>
    </div>
    <div className="teaching-week-range">
      <button type="button" aria-label={t('Previous week')} onClick={() => go(offset - 1)}><ChevronLeft aria-hidden="true" size={19} /></button>
      <strong aria-live="polite">{format(week[0], { month: 'short', day: 'numeric' })} – {format(week[6], { dateStyle: 'medium' })}</strong>
      <button type="button" aria-label={t('Next week')} onClick={() => go(offset + 1)}><ChevronRight aria-hidden="true" size={19} /></button>
    </div>
    {expanded && <div className="desk-week-grid">
      {week.map(day => <section key={day} aria-current={day === today ? 'date' : undefined}>
        <h2>
          <time dateTime={day}>{format(day, { weekday: 'short' })}<b>{format(day, { day: 'numeric' })}</b></time>
        </h2>
        {due.filter(item => item.dueDate === day).map(item => <Link key={item.classId + item.assignmentId}
          to={classroomLink(item.classId, { assignment: item.assignmentId })}>
          {item.dueTime && <time>{item.dueTime}</time>}
          <strong dir="auto">{item.title}</strong>
          <bdi>{item.name}</bdi>
        </Link>)}
      </section>)}
    </div>}
    <div className="teaching-week-days">
      {week.map(day => {
        const count = due.filter(item => item.dueDate === day).length;
        return <button key={day} type="button" aria-pressed={selected === day} aria-current={day === today ? 'date' : undefined}
          aria-label={format(day, { dateStyle: 'full' }) + ' · ' + t('Assignments due {count}', { count })}
          onClick={() => setSelected(day === selected ? '' : day)}>
          <span>{format(day, { weekday: 'narrow' })}</span>
          <b>{format(day, { day: 'numeric' })}</b>
          <i aria-hidden="true">{count > 0 && '•'}</i>
        </button>;
      })}
    </div>
    <div className="desk-agenda">
    <h3>{t('Published assignments')}</h3>
    {selected && <ProductAction variant="quiet" onClick={() => setSelected('')}>{t('Show full week')}</ProductAction>}
    {!visible.length ? <p className="v-muted" role="status">{t(selected ? 'Nothing is due on this day.' : 'Nothing is due this week.')}</p>
      : <ul className="v-class-tasks">{visible.map(item => <li key={item.assignmentId}>
        <Link className="v-class-task" to={classroomLink(item.classId, { assignment: item.assignmentId })}>
          <span className="v-class-task-copy">
            <time className="v-muted" dateTime={item.dueDate}>{format(item.dueDate, { weekday: 'short', month: 'short', day: 'numeric' })}</time>
            <strong dir="auto">{item.title}</strong>
            <bdi className="v-muted">{item.name}</bdi>
          </span>
          <ChevronRight size={18} aria-hidden="true" />
        </Link>
      </li>)}</ul>}
    </div>
  </div>;
}

export default function TeachingCalendar({ scope, client, t }) {
  const title = useId();
  const dialog = useRef(null);
  const [open, setOpen] = useState(false);
  return <div className="teaching-calendar">
    <button type="button" className="v-action-link" aria-haspopup="dialog" aria-label={t('Calendar')} title={t('Calendar')}
      onClick={() => { setOpen(true); dialog.current.showModal(); }}>
      <CalendarDays size={19} aria-hidden="true" /><span>{t('Calendar')}</span>
    </button>
    <dialog ref={dialog} className="class-code-dialog" aria-labelledby={title} onClose={() => setOpen(false)}>
      <header><h2 id={title}>{t('Calendar')}</h2>
        <ProductAction variant="quiet" onClick={() => dialog.current.close()}>{t('Done')}</ProductAction>
      </header>
      {open && <Week {...{ scope, client, t }} />}
      <ProductAction to="/dashboard/classes?view=calendar">{t('Open calendar')}</ProductAction>
    </dialog>
  </div>;
}
