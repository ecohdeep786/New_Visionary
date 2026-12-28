import WorkRing from '@/components/ui/WorkRing';
import { useEffect, useId, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import ProductAction from '@/components/ui/ProductAction';
import { AvatarFace } from '@/components/ProfileAvatar';
import { useClassroomCommand } from '@/hooks/useClassroomCommand';
import { classroomLink, gradebookParams, gradebookStatuses } from '@/services/classroomClient';
import { classroomStateName } from './ClassroomWorkPanels';
import GradebookActions from './GradebookActions';
import { gradebookStart, gradeSummary, gradeIdentities, studentGrades } from '@/lib/teacherReview';
import EmptyArtwork from '@/components/ui/EmptyArtwork';
import ProductState from '@/components/ui/ProductState';
import WorkspaceInvite from './WorkspaceInvite';
import GradebookDownload from './GradebookDownload';

const sameFilters = (left, right) => left.status === right.status && left.assignmentId === right.assignmentId;

function StudentTable({ rows, client, classId, filters, locale, t, reload }) {
  const [status, setStatus] = useState(null);
  useEffect(() => {
    const controller = new AbortController();
    gradeIdentities(client, classId, controller.signal).then(items => {
      if (!controller.signal.aborted) setStatus({ items });
    }, () => {
      if (!controller.signal.aborted) setStatus({ failed: true });
    });
    return () => controller.abort();
  }, [classId, client]);
  if (!status) return <p className="v-muted" role="status">{t('Checking submissions…')}</p>;
  const table = !status.failed && studentGrades(rows, status.items, locale);
  if (!table) return <div className="desk-read-error">
    <p role="alert">{t('Refresh to check the latest submissions.')}</p>
    <ProductAction onClick={reload}>{t('Refresh classroom')}</ProductAction>
  </div>;
  return <div className="desk-table" tabIndex={0} role="region" aria-label={t('Submitted work')}>
    <table>
      <caption className="sr-only">{t('Gradebook')}</caption>
      <thead><tr><th scope="col">{t('Student')}</th>
        {table.assignments.map(([id, title]) => <th scope="col" key={id}>
          <Link to={classroomLink(classId, { tab: 'gradebook', status: filters.status, filterAssignment: id })}>
            <bdi>{title}</bdi>
          </Link>
        </th>)}
      </tr></thead>
      <tbody>{table.students.map(student => <tr key={student.id}>
        <th scope="row"><bdi>{student.name}</bdi></th>
        {table.assignments.map(([id]) => {
          const row = student.work.get(id);
          return <td key={id}>{row ? <Link to={classroomLink(classId, { tab: 'gradebook', assignment: id,
            submission: row.submissionId, ...gradebookParams(filters) })}>
            <span className="sr-only">{row.learnerName} · {row.title} · </span>
            {row.points === null ? t(classroomStateName[row.state]) : t('{points} of {total} points', { points: row.points, total: row.maxPoints })}
          </Link> : <span className="v-muted" aria-label={t('No grade yet')}>—</span>}</td>;
        })}
      </tr>)}</tbody>
    </table>
  </div>;
}

export default function ClassroomGradebook({ scope, gradebook, detail, explicit, client, t, reload, locale }) {
  const { classId, filters, preference } = gradebook;
  const assignmentField = useId();
  const statusField = useId();
  const navigate = useNavigate();
  const action = useClassroomCommand();
  const [selection, setSelection] = useState({ status: filters.status, assignmentId: filters.assignmentId });
  const [additional, setAdditional] = useState(null);
  const [extraChoices, setExtraChoices] = useState(null);
  const [conflict, setConflict] = useState(false);
  const [byStudent, setByStudent] = useState(false);
  const [order, setOrder] = useState(null);
  const rows = [...gradebook.items, ...(additional?.items ?? [])];
  const after = additional ? additional.nextAfter : gradebook.nextAfter;
  const changed = !sameFilters(selection, filters) || !sameFilters(selection, preference);
  // A sort must cover the complete filtered result, including subsequent pages.
  const canGroup = gradebook.marksAvailable && !after && new Set(rows.map(row => row.assignmentId)).size > 1;
  const summary = !after && gradeSummary(rows);
  const sortable = !after && rows.length > 1;
  if (sortable && order) {
    const collator = new Intl.Collator(locale, { numeric: true, sensitivity: 'base' });
    rows.sort((a, b) => order.direction * collator.compare(a[order.field], b[order.field]));
  }
  function column(label, field, actionLabel) {
    const direction = sortable && order?.field === field ? order.direction : 0;
    const Icon = direction === 1 ? ArrowUp : direction === -1 ? ArrowDown : ArrowUpDown;
    return <th role="columnheader" scope="col" aria-sort={direction ? (direction === 1 ? 'ascending' : 'descending') : undefined}>
      {sortable ? <button type="button" className="teaching-sort" aria-label={t(actionLabel)}
        onClick={() => setOrder(direction === -1 ? null : { field, direction: direction ? -1 : 1 })}>
        {t(label)}<Icon size={15} aria-hidden="true" />
      </button> : t(label)}
    </th>;
  }
  const optionAfter = extraChoices ? extraChoices.nextAfter : detail.nextAfter;
  const options = [...detail.assignments, ...(extraChoices?.assignments ?? [])].filter(item => item.version);
  if (filters.assignmentId && !options.some(item => item.assignmentId === filters.assignmentId)) {
    options.unshift({ assignmentId: filters.assignmentId, title: filters.assignmentTitle });
  }

  useEffect(() => {
    if (!explicit && (filters.status !== 'all' || filters.assignmentId)) {
      navigate(classroomLink(classId, { tab: 'gradebook', ...gradebookParams(filters) }), { replace: true });
    }
  }, [classId, explicit, filters, navigate]);

  async function apply(event) {
    event.preventDefault();
    if (sameFilters(selection, preference)) {
      if (!sameFilters(selection, filters)) {
        navigate(classroomLink(classId, { tab: 'gradebook', ...gradebookParams(selection) }), { replace: true });
      }
      return;
    }
    await action.run(JSON.stringify(selection), async commandId => {
      try {
        const receipt = await client.saveGradebook(classId, { ...selection, expectedRevision: preference.revision, commandId });
        const stored = await client.gradebook(classId);
        if (stored.preference.revision !== receipt.revision || !sameFilters(stored.filters, selection)) throw Error();
        setConflict(false);
        navigate(classroomLink(classId, { tab: 'gradebook', ...gradebookParams(stored.filters) }), { replace: true });
        reload();
      } catch (error) {
        if (error?.status === 409) setConflict(true);
        throw error;
      }
    });
  }

  async function more() {
    await action.run('gradebook:' + after, async () => {
      const next = await client.gradebook(classId, after, undefined, filters);
      setAdditional({ ...next, items: [...(additional?.items ?? []), ...next.items] });
    });
  }

  async function moreChoices() {
    await action.run('gradebook-assignments:' + optionAfter, async () => {
      const next = await client.detail(classId, optionAfter);
      setExtraChoices({ ...next, assignments: [...(extraChoices?.assignments ?? []), ...next.assignments] });
    });
  }

  function loadSaved() {
    setConflict(false);
    navigate(classroomLink(classId, { tab: 'gradebook' }), { replace: true });
    reload();
  }

  const start = gradebookStart({ rows, after, filters, preference, conflict, learnerCount: detail.learnerCount, options, optionAfter });
  const filtered = filters.status !== 'all' || Boolean(filters.assignmentId);
  if (start) {
    return <section aria-label={t('Gradebook')}>
      <ProductState artwork={<EmptyArtwork kind="grades" />} title={t(start === 'invite' ? 'Grades will appear here' : 'No grades yet')}
        description={start === 'assign' && t('Publish an assignment to start collecting student work.')}
        actions={start === 'invite' ? <WorkspaceInvite scope={scope} directory />
          : <ProductAction to={classroomLink(classId, { tab: 'assignments' })}>{t('Open assignments')}</ProductAction>} />
    </section>;
  }
  return <section className="v-classroom-card v-gradebook" aria-label={t('Gradebook')}>
    <div className="teaching-section-heading">
      <h2>{t('Gradebook')}</h2>
      <GradebookDownload client={client} filters={filters} classroom={detail.classroom} t={t} />
    </div>
    <form className="v-class-filters" aria-label={t('Gradebook filters')} onSubmit={apply}>
      <div className="v-classroom-fields">
        <div className="v-classroom-field">
          <label htmlFor={assignmentField}>{t('Assignment')}</label>
          <select id={assignmentField} className="v-field" value={selection.assignmentId ?? ''} disabled={action.busy || action.readOnly}
            onChange={event => setSelection({ ...selection, assignmentId: event.target.value || null })}>
            <option value="">{t('All assignments')}</option>
            {options.map(item => <option key={item.assignmentId} value={item.assignmentId}>{item.title}</option>)}
          </select>
        </div>
        <div className="v-classroom-field">
          <label htmlFor={statusField}>{t('Submission status')}</label>
          <select id={statusField} className="v-field" value={selection.status} disabled={action.busy || action.readOnly}
            onChange={event => setSelection({ ...selection, status: event.target.value })}>
            {gradebookStatuses.map(status => <option key={status} value={status}>{t(status === 'all' ? 'All statuses' : classroomStateName[status])}</option>)}
          </select>
        </div>
      </div>
      {(changed || optionAfter || conflict) && <div className="v-classroom-actions">
        {changed && <ProductAction variant="primary" type="submit" busy={action.busy} disabled={action.readOnly || conflict}>
          {t('Apply filters')}
        </ProductAction>}
        {optionAfter && <ProductAction busy={action.busy} onClick={moreChoices}>{t('Load more assignment choices')}</ProductAction>}
        {conflict && <ProductAction onClick={loadSaved}>{t('Load saved filters')}</ProductAction>}
      </div>}
    </form>
    {sameFilters(selection, filters) && <GradebookActions key={JSON.stringify(filters)} gradebook={gradebook} client={client} t={t} reload={reload} />}
    {summary?.count > 0 && <dl className="desk-grades">
      <div className="grade-average">
        <dt>{t('Average score')}</dt>
        <dd>
          <WorkRing value={summary.average} total={1} />
          {new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 }).format(summary.average)}
        </dd>
      </div>
      <div><dt>{t('Graded submissions')}</dt><dd>{new Intl.NumberFormat(locale).format(summary.count)}</dd></div>
    </dl>}
    {canGroup && <div className="desk-view" role="group" aria-label={t('Gradebook')}>
      {[false, true].map(group => <button type="button" key={String(group)} aria-pressed={byStudent === group}
        onClick={() => setByStudent(group)}>{t(group ? 'By student' : 'By submission')}</button>)}
    </div>}
    {canGroup && byStudent ? <StudentTable {...{ rows, client, classId, filters, locale, t }} reload={() => {
      setByStudent(false);
      reload();
    }} /> : rows.length ? <div className="v-class-scores" role="region" aria-label={t('Submitted work')}>
      <table role="table">
        <caption className="sr-only">{t('Gradebook')}</caption>
        <thead role="rowgroup"><tr role="row">
          {column('Student', 'learnerName', 'Sort by student')}
          {column('Assignment', 'title', 'Sort by assignment')}
          <th role="columnheader" scope="col">{t('Status')}</th>
          <th role="columnheader" scope="col">{t('Points')}</th>
        </tr></thead>
        <tbody role="rowgroup">{rows.map(row => <tr role="row" key={row.submissionId}>
          <th role="rowheader" scope="row"><span className="v-class-score-name">
            <span className="v-classroom-avatar v-classroom-avatar-sm" aria-hidden="true">
              <AvatarFace name={row.learnerName} photo={row.learnerPhoto} />
            </span>
            <bdi>{row.learnerName}</bdi>
          </span></th>
          <td role="cell"><Link className="v-action-link" to={classroomLink(classId, { tab: 'gradebook', assignment: row.assignmentId,
            submission: row.submissionId, ...gradebookParams(filters) })}><bdi>{row.title}</bdi><span className="sr-only"> · {row.learnerName}</span></Link></td>
          <td role="cell"><span className="v-muted">{t(classroomStateName[row.state])}</span></td>
          <td role="cell">{row.points === null ? <><span aria-hidden="true">—</span><span className="sr-only">{t('No grade yet')}</span></> : t('{points} of {total} points', { points: row.points, total: row.maxPoints })}</td>
        </tr>)}</tbody>
      </table>
    </div> : !after && (filtered ? <div className="v-classroom-empty" role="status">
      <p>{t('No submissions match these filters.')}</p>
      <ProductAction variant="quiet" to={classroomLink(classId, { tab: 'gradebook', status: 'all' })}>
        {t('Clear filters')}
      </ProductAction>
    </div> : <ProductState className="v-collection-compact" headingLevel={3} artwork={<EmptyArtwork kind="grades" />}
      title={t('No submissions yet')} description={t('Submitted work will appear here for grading.')} />)}
    {after && <ProductAction busy={action.busy} onClick={more}>{t('Load more submissions')}</ProductAction>}
    {action.notice && <p className="v-notice" role="alert">{t(action.notice)}</p>}
  </section>;
}
