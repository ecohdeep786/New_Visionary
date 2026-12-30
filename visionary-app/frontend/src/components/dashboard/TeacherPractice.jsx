import { useEffect, useRef, useState } from 'react';
import { forgetExample } from '@/lib/lessonVisits';
import { BookOpenCheck } from 'lucide-react';
import ProductAction from '@/components/ui/ProductAction';
import { exampleModels, exampleContent, exampleSubject } from '@/lib/chapterExamples';
import { courses } from '@/lib/lessonCourses';
import { lessonContent, lessonCopy, lessonFrames, lessonPosition } from '@/lib/visualLesson';
import ExploreStage from './ExploreStage';
import LessonApplication from './LessonApplication';
import LessonCheck from './LessonCheck';

const bySubject = new Map(Object.keys(courses).map(subject => [subject, []]));
for (const key of exampleModels) bySubject.get(exampleSubject(key)).push(key);

// Personal rehearsal has no classroom, student record, lesson session or
// assessment client. The attempt lives only as long as the open dialog.
function Rehearsal({ model, language, goal, close, position, onQuestion }) {
  const [state, setState] = useState(position ?? { frame: '0' });
  const [answer, setAnswer] = useState({ choice: null });
  const heading = useRef(null);
  const locale = state.teach ?? language;
  const t = lessonCopy(locale);
  const content = lessonContent(model, locale);
  const frames = lessonFrames(model, content, locale);
  const step = lessonPosition(frames, state);
  const correct = answer.answered && answer.choice === content.correct;
  function update(changes) {
    if (changes.check === '1' && !state.check) setAnswer({ choice: null });
    setState(current => ({ ...current, ...changes }));
  }
  function review(value) {
    update({ setting: String(value), frame: String(value + 1), check: undefined, transcript: undefined });
    heading.current?.focus();
  }
  const practice = <LessonCheck content={content} setting={frames[step].setting} t={t}
    answer={answer} onAnswer={setAnswer} onReview={review}>
    {correct && <>
      <LessonApplication model={model} locale={locale}/>
      <div className="grid gap-2">
        <h2>{t('Teach it back')}</h2>
        <p>{t(goal === 'mistake'
          ? 'Choose a wrong answer. Why might someone choose it? Show the step that would change their mind.'
          : 'Explain this to a beginner using an everyday example. What would you ask them to predict next?')}</p>
        <p>{t('Which step would you explain differently next time?')}</p>
      </div>
    </>}
  </LessonCheck>;
  return <ExploreStage model={model} content={content} locale={locale} step={step} frames={frames}
    title={content.name} subject={t('Private practice')} heading={heading} state={state}
    onAsk={onQuestion && ((text, attach) => onQuestion({ kind: 'rehearsal', model, goal },
      { frame: String(step), setting: String(frames[step].setting), teach: locale, transcript: state.transcript },
      text, attach))}
    onBack={close} onState={update} practice={practice} practiceComplete={correct}
    completion={state.check && correct &&
      <button type="button" className="lesson-next" onClick={close}>{t('Finish')}</button>}/>;
}

export default function TeacherPractice({ locale, initial, returnKey, onQuestion }) {
  const dialog = useRef(null);
  const [model, setModel] = useState(initial?.model ?? '');
  const [goal, setGoal] = useState(initial?.goal ?? 'explain');
  const [position, setPosition] = useState(initial?.position);
  const [open, setOpen] = useState(Boolean(initial));
  useEffect(() => {
    if (position && !dialog.current.open) {
      dialog.current.showModal();
      forgetExample(returnKey);
    }
  }, [position, returnKey]);
  const t = lessonCopy(locale);
  const language = locale === 'hi' ? 1 : locale === 'bn' ? 2 : 0;
  return <section aria-label={t('Private practice')} className="grid gap-3">
    <h2 className="v-section-title">{t('Private practice')}</h2>
    <p className="v-muted">{t('Choose an example to rehearse on your own. Answers disappear when you close it.')}</p>
    <div className="flex flex-wrap items-end gap-3">
      <label className="grid min-w-0 max-w-full gap-1">
        {t('Teaching example')}
        <select className="v-field min-h-11 min-w-0 max-w-full" value={model} onChange={e => setModel(e.target.value)}>
          <option value="">{t('Choose a topic')}</option>
          {[...bySubject].map(([subject, keys]) => <optgroup key={subject} label={courses[subject][language]}>
            {keys.map(key => <option key={key} value={key}>{exampleContent(key, locale).name}</option>)}
          </optgroup>)}
        </select>
      </label>
      <label className="grid min-w-0 max-w-full gap-1">
        {t('What to practice')}
        <select className="v-field min-h-11 min-w-0 max-w-full" value={goal} onChange={e => setGoal(e.target.value)}>
          <option value="explain">{t('Explain an idea')}</option>
          <option value="mistake">{t('Work through a mistake')}</option>
        </select>
      </label>
      <ProductAction variant="secondary" aria-haspopup="dialog" disabled={!model}
        onClick={() => { setOpen(true); dialog.current.showModal(); }}>
        <BookOpenCheck size={18} aria-hidden="true"/>{t('Start practice')}
      </ProductAction>
    </div>
    <dialog className="lesson-dialog" ref={dialog} aria-label={t('Private practice')}
      onKeyDown={event => event.stopPropagation()} onClose={() => { setOpen(false); setPosition(undefined); }}>
      {open && <Rehearsal key={model} model={model} language={locale} goal={goal} position={position}
        onQuestion={onQuestion} close={() => dialog.current.close()}/>}
    </dialog>
  </section>;
}
