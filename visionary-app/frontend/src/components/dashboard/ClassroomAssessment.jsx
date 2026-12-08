import { useId } from 'react';
import ProductAction from '@/components/ui/ProductAction';
import { dateLocale } from '@/lib/datetime';
import { rubricTotal } from '@/services/classroomAssessment';

export function AssignmentDueDate({ dueDate, locale, t }) {
  if (!dueDate) return null;
  const date = new Intl.DateTimeFormat(dateLocale(locale), { dateStyle: 'medium', timeZone: 'UTC' })
    .format(new Date(dueDate + 'T00:00:00Z'));
  return <time className="v-muted" dateTime={dueDate}>{t('Due {date}', { date })}</time>;
}

export function ScoringRubric({ rubric, t }) {
  if (!rubric.length) return null;
  return <details className="v-details">
    <summary>{t('Scoring rubric')}</summary>
    <ul className="v-details-body v-classroom-list">
      {rubric.map(row => <li key={row.id}>
        <strong>{row.label}</strong>
        <p className="v-muted">{t('{total} points', { total: row.maxPoints })}</p>
        {row.description && <p className="v-classroom-prose">{row.description}</p>}
      </li>)}
    </ul>
  </details>;
}

export function RubricEditor({ rubric, maxPoints, disabled, t, onChange }) {
  function edit(criterionId, change) {
    onChange(rubric.map(criterion => criterion.id === criterionId ? { ...criterion, ...change } : criterion));
  }
  return <details className="v-details">
    <summary>{t('Scoring rubric')}</summary>
    <div className="v-details-body v-classroom-card">
      {rubric.length > 0 && <p className="v-muted">
        {t('{points} of {total} points allocated', { points: rubricTotal(rubric), total: maxPoints })}
      </p>}
      {rubric.map((criterion, index) => <fieldset key={criterion.id} className="v-classroom-card v-classroom-criterion">
        <legend>{t('Criterion {number}', { number: index + 1 })}</legend>
        <div className="v-classroom-fields">
          <label>{t('Criterion name')}<input className="v-field" value={criterion.label} maxLength={120} disabled={disabled}
            onChange={event => edit(criterion.id, { label: event.target.value })} /></label>
          <label>{t('Criterion points')}<input className="v-field v-classroom-points" type="number" min={1} max={10000}
            value={criterion.maxPoints} disabled={disabled} onChange={event => edit(criterion.id, {
              maxPoints: event.target.value === '' ? '' : Number(event.target.value),
            })} /></label>
        </div>
        <label>{t('Scoring guidance (optional)')}<textarea className="v-field" rows={2} maxLength={200}
          value={criterion.description} disabled={disabled} onChange={event => edit(criterion.id, { description: event.target.value })} /></label>
        <ProductAction disabled={disabled} onClick={() => onChange(rubric.filter(row => row.id !== criterion.id))}>
          {t('Remove criterion')}
        </ProductAction>
      </fieldset>)}
      <ProductAction disabled={disabled || rubric.length >= 12} onClick={() => onChange([...rubric,
        { id: crypto.randomUUID(), label: '', description: '', maxPoints: 1 }])}>{t('Add criterion')}</ProductAction>
    </div>
  </details>;
}

export function RubricScoring({ rubric, scores, disabled, onChange, t }) {
  const groupId = useId();
  const entered = new Map(scores.map(score => [score.criterionId, score.points]));
  function score(criterionId, input) {
    if (input === '') entered.delete(criterionId);
    else entered.set(criterionId, Number(input));
    onChange(rubric.filter(criterion => entered.has(criterion.id))
      .map(criterion => ({ criterionId: criterion.id, points: entered.get(criterion.id) })));
  }
  return <fieldset className="v-classroom-card v-classroom-criterion">
    <legend>{t('Scoring rubric')}</legend>
    {rubric.map(criterion => {
      const id = groupId + criterion.id;
      return <div key={criterion.id} className="v-classroom-field">
        <label htmlFor={id}>{t('{name} score', { name: criterion.label })}</label>
        {criterion.description && <p className="v-muted v-classroom-prose">{criterion.description}</p>}
        <div className="v-classroom-actions">
          <input id={id} className="v-field v-classroom-points" type="number" min={0} max={criterion.maxPoints} step={1}
            value={entered.get(criterion.id) ?? ''} disabled={disabled} aria-describedby={id + '-max'}
            onChange={event => score(criterion.id, event.target.value)} />
          <span className="v-muted" id={id + '-max'}>{t('Out of {total}', { total: criterion.maxPoints })}</span>
        </div>
      </div>;
    })}
    <p className="v-muted" aria-live="polite">{t('{points} of {total} points entered', {
      points: scores.reduce((total, row) => total + row.points, 0), total: rubricTotal(rubric),
    })}</p>
  </fieldset>;
}
