import { useEffect, useId, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import ProductAction from '@/components/ui/ProductAction';
import { useClassroomCommand } from '@/hooks/useClassroomCommand';
import { classroomLink, gradebookParams, gradebookStatuses } from '@/services/classroomClient';
import { classroomStateName } from './ClassroomWorkPanels';

const sameFilters = (left, right) => left.status === right.status && left.assignmentId === right.assignmentId;

export default function ClassroomGradebook({ gradebook, detail, explicit, client, t, reload }) {
  const { classId, filters, preference } = gradebook;
  const assignmentField = useId();
  const statusField = useId();
  const navigate = useNavigate();
  const action = useClassroomCommand();
  const [selection, setSelection] = useState({ status: filters.status, assignmentId: filters.assignmentId });
  const [additional, setAdditional] = useState(null);
  const [extraChoices, setExtraChoices] = useState(null);
  const [conflict, setConflict] = useState(false);
  const rows = [...gradebook.items, ...(additional?.items ?? [])];
  const after = additional ? additional.nextAfter : gradebook.nextAfter;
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
    if (sameFilters(selection, preference)) return;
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

  return <section className="v-card v-classroom-card" aria-label={t('Gradebook')}>
    <h2>{t('Gradebook')}</h2>
    <form className="v-classroom-card" aria-label={t('Gradebook filters')} onSubmit={apply}>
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
      <div className="v-classroom-actions">
        <ProductAction variant="primary" type="submit" busy={action.busy} disabled={action.readOnly || conflict || sameFilters(selection, preference)}>
          {t('Apply filters')}
        </ProductAction>
        {optionAfter && <ProductAction busy={action.busy} onClick={moreChoices}>{t('Load more assignment choices')}</ProductAction>}
        {conflict && <ProductAction onClick={loadSaved}>{t('Load saved filters')}</ProductAction>}
      </div>
    </form>
    {rows.length ? <div className="v-classroom-table" role="region" tabIndex={0} aria-label={t('Submitted work')}>
      <table>
        <thead><tr>{['Learner', 'Assignment', 'Status', 'Points'].map(label => <th scope="col" key={label}>{t(label)}</th>)}</tr></thead>
        <tbody>{rows.map(row => <tr key={row.submissionId}>
          <th scope="row">{row.learnerName}</th>
          <td><Link className="v-action-link" to={classroomLink(classId, { tab: 'gradebook', assignment: row.assignmentId,
            submission: row.submissionId, ...gradebookParams(filters) })}>{row.title}</Link></td>
          <td>{t(classroomStateName[row.state])}</td>
          <td>{row.points === null ? '—' : t('{points} of {total} points', { points: row.points, total: row.maxPoints })}</td>
        </tr>)}</tbody>
      </table>
    </div> : <p className="v-muted">{t(filters.status === 'all' && !filters.assignmentId ? 'No submitted work yet.' : 'No submissions match these filters.')}</p>}
    {after && <ProductAction busy={action.busy} onClick={more}>{t('Load more submissions')}</ProductAction>}
    {action.notice && <p className="v-notice" role="alert">{t(action.notice)}</p>}
  </section>;
}
