import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useClassroomCommand } from '@/hooks/useClassroomCommand';
import { classroomLink, reviewParams } from '@/services/classroomClient';
import ProductAction from '@/components/ui/ProductAction';

export default function ClassroomReviewQueue({ queue, detail, selected, filters, client, locale, t, children }) {
  const navigate = useNavigate();
  const [more, setMore] = useState(null);
  const action = useClassroomCommand();
  const options = [...detail.assignments, ...(more?.assignments ?? [])].filter(item => item.version);
  const assignmentAfter = more ? more.nextAfter : detail.nextAfter;
  if (queue.assignment && !options.some(item => item.assignmentId === queue.assignment.assignmentId)) {
    options.unshift(queue.assignment);
  }

  const path = classroomLink(queue.classId);
  const to = (next, work) => classroomLink(queue.classId, { tab: 'review', ...reviewParams(next),
    ...(work && { assignment: work.assignmentId, submission: work.submissionId }) });

  function apply(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    navigate(to({ learnerId: filters.learnerId, assignmentId: form.get('filterAssignment') || null }));
  }
  async function moreAssignments() {
    await action.run('review-assignments:' + assignmentAfter, async () => {
      const next = await client.detail(queue.classId, assignmentAfter);
      setMore({ ...next, assignments: [...(more?.assignments ?? []), ...next.assignments] });
    });
  }
  const date = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' });
  return <div className="v-classroom-review-layout">
    <section className="v-card v-classroom-card" aria-label={t('Review queue')}>
      <h2>{t('Review queue')}</h2>
      <form className="v-classroom-card" action={path} method="get" onSubmit={apply} aria-label={t('Review queue filters')}>
        <input type="hidden" name="tab" value="review" />
        {filters.learnerId && <input type="hidden" name="learner" value={filters.learnerId} />}
        <label>{t('Assignment')}
          <select className="v-field" name="filterAssignment" defaultValue={filters.assignmentId ?? ''}>
            <option value="">{t('All assignments')}</option>
            {options.map(item => <option key={item.assignmentId} value={item.assignmentId}>{item.title}</option>)}
          </select>
        </label>
        <div className="v-classroom-actions">
          <ProductAction type="submit">{t('Filter queue')}</ProductAction>
          {assignmentAfter && <ProductAction busy={action.busy} onClick={moreAssignments}>{t('Load more assignment choices')}</ProductAction>}
        </div>
      </form>
      {queue.learner && <div className="v-classroom-actions">
        <p>{t('Showing work from {name}', { name: queue.learner.name })}</p>
        <ProductAction to={to({ assignmentId: filters.assignmentId })}>{t('Clear learner filter')}</ProductAction>
      </div>}
      {queue.items.length ? <ul className="v-classroom-list v-classroom-queue-items">
        {queue.items.map(item => <li key={item.submissionId}>
          <Link to={to(filters, item)} className="v-classroom-queue-link"
            aria-current={item.submissionId === selected ? 'page' : undefined}>
            <strong>{item.title}</strong>
            <span>{item.learnerName}</span>
            <span className="v-muted">
              {t(item.hasDraft ? 'Review draft saved' : 'Needs review')} · <time dateTime={item.submittedAt}>{date.format(new Date(item.submittedAt))}</time>
            </span>
          </Link>
        </li>)}
      </ul> : <p className="v-muted" role="status">{t('No submissions are waiting for review.')}</p>}
      {(filters.after || queue.nextAfter) && <div className="v-classroom-actions">
        {filters.after && <ProductAction to={to({ ...filters, after: null })}>{t('First page')}</ProductAction>}
        {queue.nextAfter && <ProductAction to={to({ ...filters, after: queue.nextAfter })}>{t('Next page')}</ProductAction>}
      </div>}
      {action.notice && <p role="alert" className="v-notice">{t(action.notice)}</p>}
    </section>
    {children}
  </div>;
}
