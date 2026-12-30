import { useRef } from 'react';
import { CheckCircle2, Lightbulb, BookOpenCheck } from 'lucide-react';
import ProductAction from '@/components/ui/ProductAction';
import './study-example.css';

// Only a student who chooses to save supplies a device record. This never
// submits assessed evidence, advances mastery or sends a reply to a class.
export default function LessonCheck({ content, setting, t, answer, onAnswer, onReview, record, keep, setKeep, children }) {
  const { choice, answered, saved } = answer;
  const correct = answered && choice === content.correct;
  const first = useRef(null), feedback = useRef(null);
  function check() {
    if (choice == null || answered) return;
    const result = keep && record ? record(choice, choice === content.correct) : null;
    onAnswer({ choice, answered: true, saved: result });
    requestAnimationFrame(() => feedback.current?.focus());
  }
  function retry() {
    onAnswer({ choice: null });
    first.current?.focus();
  }
  return <div className="example-page">
    <section className="example-text" aria-label={t('Check your understanding')}>
      <fieldset className="example-question">
        <legend>{content.question}</legend>
        {content.choices.map((label, index) => <label key={label}>
          <input type="radio" name="example-answer" value={index} ref={index === 0 ? first : undefined}
            checked={choice === index} onChange={() => onAnswer({ choice: index })}/>{label}
        </label>)}
      </fieldset>
      {answered && <div role="status" tabIndex={-1} className="example-result" ref={feedback}>
        <strong>{correct ? <CheckCircle2 size={20} aria-hidden="true"/> : <Lightbulb size={20} aria-hidden="true"/>}
          {t(correct ? 'That’s right' : 'Hint')}</strong>
        <p>{correct ? content.why : content.hint}</p>
      </div>}
      {answered && !correct && <div className="example-review">
        <h3>{t('Review in 3D')}</h3>
        <div className="example-comparisons" role="group" aria-label={content.input}>
          {content.settings.map((option, i) => <button key={option} type="button" aria-pressed={setting === i}
            onClick={() => onReview(i)}><strong>{option}</strong><span>{content.results[i]}</span></button>)}
        </div>
      </div>}
      {correct && <p className="example-reflect"><strong>{t('Explain it in your own words')}</strong>{content.brief}</p>}
      {!answered && record && <label className="example-storage">
        <input type="checkbox" checked={keep} onChange={event => setKeep(event.target.checked)}/>
        {t('Save this self-check on this device')}
      </label>}
      {!answered ? <ProductAction variant="primary" disabled={choice == null} onClick={check}>{t('Check answer')}</ProductAction>
        : <ProductAction variant={correct ? 'secondary' : 'primary'} onClick={retry}>{t('Try again')}</ProductAction>}
      {answered && saved != null ? <div className="example-saved" role="status">
        <BookOpenCheck size={17} aria-hidden="true" />
        <span>{saved ? t('Self-check saved on this device.') : t('Couldn’t save this check on this device.')}</span>
      </div> : <small className="v-muted">{t(keep && record ? 'Ungraded self-check · saved when you check your answer' : 'Ungraded · Nothing is saved')}</small>}
      {answered && children}
    </section>
  </div>;
}
