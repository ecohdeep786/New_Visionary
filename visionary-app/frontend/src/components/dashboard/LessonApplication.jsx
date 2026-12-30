import { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { lessonApplication } from '@/lib/lessonApplications';
import { lessonCopy } from '@/lib/visualLesson';

export default function LessonApplication({ model, locale }) {
  const task = lessonApplication(model, locale);
  const t = lessonCopy(locale);
  const id = useId();
  const [open, show] = useState(false), [pick, choose] = useState(null);
  const question = useRef(null), response = useRef(null);
  useEffect(() => {
    if (open) (pick === null ? question : response).current?.focus();
  }, [open, pick]);
  if (!task) return null;
  const correct = pick === task.correct;
  return <div className="lesson-application">
    <button type="button" aria-expanded={open} aria-controls={id}
      onClick={() => { show(!open); choose(null); }}>
      {task.title}<ChevronDown size={18} aria-hidden="true"/>
    </button>
    <div id={id} hidden={!open}>
      {open && <>
        <p ref={question} id={id + '-prompt'} tabIndex={-1}>{task.question}</p>
        <div role="group" aria-labelledby={id + '-prompt'}>
          {task.choices.map((label, index) =>
            <button type="button" key={label} aria-pressed={index === pick}
              onClick={() => choose(index)}>{label}</button>)}
        </div>
        {pick === null ? <small>{t('Ungraded · Nothing is saved')}</small>
          : <p ref={response} role="status" tabIndex={-1}>
            <strong>{t(correct ? 'That’s right' : 'Hint')}</strong>{' '}
            {correct ? task.why : task.hint}
          </p>}
        {pick !== null && <button type="button" onClick={() => choose(null)}>{t('Try again')}</button>}
      </>}
    </div>
  </div>;
}
