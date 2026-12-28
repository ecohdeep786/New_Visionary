import { teacherCopy } from '@/lib/teacherCopy';
import { Plus, Trash2 } from 'lucide-react';
import { useEffect, useId, useRef } from 'react';
import ProductAction from '@/components/ui/ProductAction';

/** Teacher-authored short answers. No local model, answer key, or auto-grading. */
export default function LessonChecksEditor({ checks = [], onChange, disabled, locale = 'en', multiline = false, heading }) {
  const copy = teacherCopy(locale);
  const titleId = useId();
  const group = useRef(null);
  const target = useRef(null);
  const Heading = heading ?? (multiline ? 'h2' : 'h3');
  const Field = multiline ? 'textarea' : 'input';

  useEffect(() => {
    if (target.current === null) return;
    const fields = group.current.querySelectorAll('input, textarea');
    (fields[target.current] ?? group.current.querySelector('button'))?.focus();
    target.current = null;
  }, [checks.length]);

  function add() {
    target.current = checks.length;
    onChange([...checks, { id: crypto.randomUUID(), prompt: '' }]);
  }

  function remove(index) {
    target.current = Math.min(index, checks.length - 2);
    onChange(checks.filter((_, i) => i !== index));
  }

  return <section ref={group} lang={locale} aria-labelledby={titleId}
    className={multiline ? 'v-lesson-checks' : 'rounded-2xl border border-[#d2d2d7] p-4 sm:p-5'}>
    <div className={multiline ? 'v-preparation-heading' : 'flex flex-wrap items-start justify-between gap-3'}>
      <div>
        <Heading id={titleId} className="text-base font-medium">{copy('Check understanding')}</Heading>
        {!multiline && <p className="v-muted mt-1">{copy('Write up to ten short-answer questions. Learners respond in their own words; you review their work.')}</p>}
      </div>
      <ProductAction disabled={disabled || checks.length >= 10} onClick={add}>
        <Plus className="shrink-0" size={16} strokeWidth={1.75} aria-hidden="true" />{copy('Add question')}
      </ProductAction>
    </div>
    {checks.map((check, index) => {
      const number = new Intl.NumberFormat(locale).format(index + 1);
      const id = titleId + '-' + check.id;
      return <div key={check.id} className={multiline ? 'v-lesson-question' : 'mt-4 flex items-end gap-2 flex-wrap'}>
        <label htmlFor={id} className="min-w-0 flex-1 text-sm"><span>{copy('Question {number}', { number })}</span>
          <Field id={id} className="v-field mt-2" maxLength={500} rows={multiline ? 2 : undefined}
            value={check.prompt} disabled={disabled} onChange={event => {
              // The classroom contract accepts a single line. Allow visual wrapping and flatten pasted line breaks.
              const prompt = event.target.value.replace(/[\r\n]+/g, ' ');
              onChange(checks.map(item => item.id === check.id ? { ...item, prompt } : item));
            }} placeholder={copy('What should the learner explain?')} />
        </label>
        <ProductAction disabled={disabled} variant={multiline ? 'quiet' : 'secondary'}
          aria-label={copy('Remove question {number}', { number })} onClick={() => remove(index)}>
          <Trash2 className="shrink-0" size={17} strokeWidth={1.75} aria-hidden="true" />
        </ProductAction>
      </div>;
    })}
  </section>;
}
