import ProductAction from '@/components/ui/ProductAction';

export const normalizePractice = rows => rows.map(({ id, prompt, options, answerIndex, explanation }) => ({
  id, prompt: prompt.trim(), options: options.map(value => value.trim()), answerIndex, explanation,
}));

export const completePractice = rows => normalizePractice(rows).every(row =>
  row.prompt && row.options.every(Boolean) && row.answerIndex !== null &&
  new Set(row.options.map(choice => choice.toLowerCase())).size === row.options.length);

export default function ClassroomPracticeEditor({ questions, onChange, disabled, t }) {
  function edit(id, change) {
    onChange(questions.map(item => item.id === id ? { ...item, ...change } : item));
  }
  function addQuestion() {
    onChange([...questions, { id: crypto.randomUUID(), prompt: '', options: ['', '', ''], answerIndex: null, explanation: '' }]);
  }
  return <details className="v-details">
    <summary>{t('Rehearsal questions')}</summary>
    <div className="v-details-body v-classroom-card">
      <p className="v-muted">{t('Learners can practise these questions privately after you publish this version.')}</p>
      {questions.map((item, index) => <fieldset key={item.id} className="v-card v-classroom-card" disabled={disabled}>
        <legend>{t('Question {number}', { number: index + 1 })}</legend>
        <label>{t('Question prompt')}<input className="v-field" maxLength={180} value={item.prompt}
          onChange={event => edit(item.id, { prompt: event.target.value })} /></label>
        {item.options.map((option, position) => <label key={position}>{t('Choice {number}', { number: position + 1 })}
          <input className="v-field" maxLength={100} value={option}
            onChange={event => edit(item.id, { options: item.options.map((old, choice) => choice === position ? event.target.value : old) })} />
        </label>)}
        <label>{t('Correct choice')}<select className="v-field" value={item.answerIndex ?? ''}
          onChange={event => edit(item.id, { answerIndex: event.target.value === '' ? null : Number(event.target.value) })}>
          <option value="">{t('Select a choice')}</option>
          {item.options.map((_, position) => <option key={position} value={position}>{t('Choice {number}', { number: position + 1 })}</option>)}
        </select></label>
        <label>{t('Explanation (optional)')}<input className="v-field" maxLength={200} value={item.explanation}
          onChange={event => edit(item.id, { explanation: event.target.value })} /></label>
        <div className="v-classroom-actions">
          {item.options.length < 4 && <ProductAction onClick={() => edit(item.id, { options: [...item.options, ''] })}>{t('Add choice')}</ProductAction>}
          {item.options.length > 2 && <ProductAction onClick={() => edit(item.id, {
            options: item.options.slice(0, -1),
            answerIndex: item.answerIndex === item.options.length - 1 ? null : item.answerIndex,
          })}>{t('Remove last choice')}</ProductAction>}
          <ProductAction onClick={() => onChange(questions.filter(question => question.id !== item.id))}>{t('Remove question')}</ProductAction>
        </div>
      </fieldset>)}
      <ProductAction disabled={disabled || questions.length >= 8} onClick={addQuestion}>{t('Add question')}</ProductAction>
    </div>
  </details>;
}
