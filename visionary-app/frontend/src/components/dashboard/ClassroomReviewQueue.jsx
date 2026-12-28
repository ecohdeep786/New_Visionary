import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useClassroomCommand } from '@/hooks/useClassroomCommand';
import { classroomLink, reviewParams } from '@/services/classroomClient';
import ProductAction from '@/components/ui/ProductAction';
import EmptyArtwork from '@/components/ui/EmptyArtwork';
import ProductState from '@/components/ui/ProductState';
import { ChevronRight } from 'lucide-react';
import { AvatarFace } from '@/components/ProfileAvatar';

export default function ClassroomReviewQueue({ queue, detail, filters, client, locale, t }) {
  const navigate = useNavigate();
  const [more, setMore] = useState(null);
  const action = useClassroomCommand();
  const reviewed = filters.reviewed;
  const filtered = Boolean(filters.assignmentId || filters.learnerId);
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
    navigate(to({ reviewed, learnerId: filters.learnerId, assignmentId: form.get('filterAssignment') || null }));
  }
  async function moreAssignments() {
    await action.run('review-assignments:' + assignmentAfter, async () => {
      const next = await client.detail(queue.classId, assignmentAfter);
      setMore({ ...next, assignments: [...(more?.assignments ?? []), ...next.assignments] });
    });
  }
  const date = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' });
  return <section className="v-classroom-card v-review-index" aria-label={t('Submissions')}>
    <div className="teaching-section-heading">
      <h2>{t('Submissions')}</h2>
      <Link className="v-action-link" to={reviewed ? '/dashboard/classes?view=review&reviewed=1' : '/dashboard/classes?view=review'}>{t('Across all classes')}<ChevronRight size={16} aria-hidden="true" /></Link>
    </div>
    {typeof queue.reviewed === 'boolean' && <nav aria-label={t('Review status')} className="teaching-review-status">
      {[false, true].map(done => <Link key={String(done)} aria-current={reviewed === done ? 'page' : undefined}
        to={to({ ...filters, reviewed: done, after: null })}>{t(done ? 'Reviewed' : 'To review')}</Link>)}
    </nav>}
    {(options.length > 0 || assignmentAfter || filters.assignmentId) && <form className="v-class-filters" action={path} method="get" onSubmit={apply} aria-label={t('Filter submissions')}>
      <input type="hidden" name="tab" value="review" />
      {reviewed && <input type="hidden" name="reviewed" value="1" />}
      {filters.learnerId && <input type="hidden" name="learner" value={filters.learnerId} />}
      <label>{t('Assignment')}
        <select className="v-field" name="filterAssignment" defaultValue={filters.assignmentId ?? ''}>
          <option value="">{t('All assignments')}</option>
          {options.map(item => <option key={item.assignmentId} value={item.assignmentId}>{item.title}</option>)}
        </select>
      </label>
      <div className="v-classroom-actions">
        <ProductAction type="submit">{t('Apply filters')}</ProductAction>
        {assignmentAfter && <ProductAction busy={action.busy} onClick={moreAssignments}>{t('Load more assignment choices')}</ProductAction>}
      </div>
    </form>}
    {queue.learner && <div className="v-classroom-actions">
      <p>{t('Showing work from {name}', { name: queue.learner.name })}</p>
      <ProductAction to={to({ reviewed, assignmentId: filters.assignmentId })}>{t('Clear student filter')}</ProductAction>
    </div>}
    {queue.items.length ? <ul className="v-class-tasks">
      {queue.items.map(item => <li key={item.submissionId}>
        <Link to={to(filters, item)} className="v-class-task">
          <span className="v-class-task-copy">
            <strong dir="auto">{item.title}</strong>
            <span className="v-class-person">
              <span className="v-classroom-avatar v-classroom-avatar-xs" aria-hidden="true">
                <AvatarFace name={item.learnerName} photo={item.learnerPhoto} />
              </span>
              <bdi>{item.learnerName}</bdi>
            </span>
            <span className="v-class-task-info">
              <span>{t(reviewed ? item.state === 'graded' ? 'Graded' : 'Returned for revision'
                : item.hasDraft ? 'Review draft saved' : 'Needs review')}</span>
              <time dateTime={item.submittedAt}>{date.format(new Date(item.submittedAt))}</time>
            </span>
          </span>
          <ChevronRight size={18} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
        </Link>
      </li>)}
    </ul> : filtered || filters.after ? <div className="v-classroom-empty" role="status">
      <p>{t(filtered ? 'No submissions match these filters.' : 'No more submissions.')}</p>
      {filtered && <ProductAction variant="quiet" to={to({ reviewed })}>{t('Clear filters')}</ProductAction>}
    </div> : <ProductState headingLevel={3} className="v-collection-compact" live="status"
      artwork={<EmptyArtwork kind={reviewed ? 'reviewed' : 'assignments'} />}
      title={t(reviewed ? 'No reviewed work yet' : 'Nothing to review')}
      description={t(reviewed ? 'Work appears here after you return it or release a grade.'
        : 'Submitted classwork appears here for review.')} />}
    {(filters.after || queue.nextAfter) && <div className="v-classroom-actions">
      {filters.after && <ProductAction to={to({ ...filters, after: null })}>{t('First page')}</ProductAction>}
      {queue.nextAfter && <ProductAction to={to({ ...filters, after: queue.nextAfter })}>{t('Next page')}</ProductAction>}
    </div>}
    {action.notice && <p role="alert" className="v-notice">{t(action.notice)}</p>}
  </section>;
}
