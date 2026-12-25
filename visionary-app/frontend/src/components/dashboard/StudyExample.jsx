import { useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, CheckCircle2, ChevronLeft, Lightbulb, MessageCircle, Blocks, BookOpenCheck } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { exampleParams, examplePath } from '@/lib/curriculumLinks';
import { exampleContent, exampleCopy, exampleSettings } from '@/lib/chapterExamples';
import { useExploreChecks } from '@/hooks/useExploreChecks';
import ProductAction from '@/components/ui/ProductAction';
import ExampleDiagram from './ExampleDiagram';
import './study-example.css';

export function ExampleFigure({ model, content, setting, onSelect }) {
  return <figure className="example-figure">
    <ExampleDiagram model={model} value={setting}/>
    <figcaption>
      <fieldset>
        <legend>{content.input}</legend>
        <div className="example-switch">
          {content.settings.map((label, index) =>
            <button type="button" key={label} aria-pressed={index === setting} onClick={() => onSelect(index)}>{label}</button>)}
        </div>
      </fieldset>
      <output aria-live="polite" aria-atomic="true">{content.results[setting]}</output>
    </figcaption>
  </figure>;
}

function Comparisons({ content, setting, choose }) {
  return <div className="example-comparisons" role="group" aria-label={content.input}>
    {content.settings.map((option, i) => <button key={option} type="button" aria-pressed={setting === i}
      onClick={() => choose(i)}><strong>{option}</strong><span>{content.results[i]}</span></button>)}
  </div>;
}

export default function StudyExample({ model, node, locale: defaultLocale, lang, heading, subject = '' }) {
  const [params, updateParams] = useSearchParams();
  const state = exampleParams(params);
  const locale = state.teach ?? defaultLocale;
  const content = exampleContent(model, locale);
  const t = exampleCopy(locale);
  const setting = exampleSettings(model, Number(state.setting));
  const checking = Boolean(state.check);
  const { summary, record } = useExploreChecks();
  const previous = summary.attempts.find(item => item.nodeId === node.id && item.example === model) ?? null;
  const [savedState, setSavedState] = useState(null);
  function updateStep(value, check) {
    const next = new URLSearchParams(params);
    next.set('setting', String(value));
    if (check) next.set('check', '1');
    else next.delete('check');
    updateParams(next, { replace: true, preventScrollReset: true });
  }
  // The attempt survives reload and tab close on this device and feeds Practice
  // and Progress as an ungraded self-check. It is never presented as a grade.
  const [{ choice, answered }, setAnswer] = useState(() =>
    (checking && previous) ? { choice: previous.choice, answered: true } : { choice: null, answered: false });
  function changeAnswer(next, checked = false) {
    setAnswer({ choice: next, answered: checked });
    if (next === null) setSavedState(null);
  }
  const correct = choice === content.correct;
  const panel = useRef(null);
  const feedback = useRef(null);
  const options = { ...(state.teach && { teach: state.teach }), setting: String(setting), ...(checking && { check: '1' }) };
  function switchStep(toCheck) {
    changeAnswer(null);
    updateStep(setting, toCheck);
    requestAnimationFrame(() => panel.current?.focus());
  }
  return <article className="example-page" lang={locale}>
    <header>
      <Link className="v-action-link" to={'/dashboard/learn?' + new URLSearchParams({ node: node.id })}>
        <ChevronLeft size={18} aria-hidden="true"/>{t('Back to chapter')}
      </Link>
      <ProductAction variant="quiet" to={examplePath('ask', node.id, options)}>
        <MessageCircle size={19} aria-hidden="true"/>{t('Draft a question')}
      </ProductAction>
    </header>
    <div className="example-title">
      <div className="example-language">
        <p lang={lang} className="v-muted">{node.title}</p>
        <select aria-label={t('Example language')} value={locale} onChange={event => {
          const next = new URLSearchParams(params);
          next.set('teach', event.target.value);
          updateParams(next, { replace: true, preventScrollReset: true });
        }}>
          <option lang="en" value="en">English</option>
          <option lang="hi" value="hi">हिन्दी</option>
          <option lang="bn" value="bn">বাংলা</option>
        </select>
      </div>
      <h1 ref={heading} tabIndex={-1} className="v-title">{content.name}</h1>
    </div>
    <div className="example-body">
      <ExampleFigure model={model} content={content} setting={setting} onSelect={value => updateStep(value, checking)}/>
      <section className="example-text" aria-labelledby="example-step">
        <h2 id="example-step" className={checking ? undefined : 'sr-only'} ref={panel} tabIndex={-1}>{t(checking ? 'Check your understanding' : 'Visionary example')}</h2>
        {!checking ? <>
          <p>{content.note}</p>
          <ProductAction variant="primary" onClick={() => switchStep(true)}>
            {t('Try a question')}<ArrowRight size={18} aria-hidden="true"/>
          </ProductAction>
          <details className="example-compare">
            <summary>{t('Compare values')}</summary>
            <Comparisons content={content} setting={setting} choose={value => updateStep(value, false)}/>
          </details>
        </> : <>
          <fieldset className="example-question">
            <legend>{content.question}</legend>
            {content.choices.map((label, index) => <label key={label}>
              <input type="radio" name="example-answer" value={index} checked={choice === index}
                onChange={() => changeAnswer(index)}/>{label}
            </label>)}
          </fieldset>
          <div role="status" className="example-result" ref={feedback}>
            {answered && <>
              <strong>{correct ? <CheckCircle2 size={20} aria-hidden="true"/> : <Lightbulb size={20} aria-hidden="true"/>}
                {t(correct ? 'That’s right' : 'Try again')}</strong>
              <p>{correct ? content.why : content.hint}</p>
              {!correct && <Comparisons content={content} setting={setting} choose={value => updateStep(value, true)}/>}
              {correct && <p className="example-reflect">{content.brief}</p>}
            </>}
          </div>
          {answered && correct ? <ProductAction variant="primary" to={examplePath('build', node.id, options)}>
            <Blocks size={18} aria-hidden="true"/>{t('Start a project')}
          </ProductAction> : <ProductAction variant="primary" disabled={choice === null || answered}
            onClick={() => {
              const isCorrect = choice === content.correct;
              changeAnswer(choice, true);
              setSavedState(record({ nodeId: node.id, example: model, title: content.name || node.title, subject, choice, correct: isCorrect }));
              requestAnimationFrame(() => feedback.current?.scrollIntoView({ block: 'nearest' }));
            }}>{t('Check answer')}</ProductAction>}
          {answered && <div className="example-saved" role="status" aria-live="polite">
            <BookOpenCheck size={17} aria-hidden="true" />
            <span>{savedState === false ? t('Couldn’t save this check on this device.') : t('Self-check saved on this device.')}</span>
            <Link className="v-action-link" to="/dashboard/practice">{t('Practice again')}</Link>
            <Link className="v-action-link" to={'/dashboard/notes?' + new URLSearchParams({
              new: '1', title: `${content.name} — notes`,
              body: `${content.why}\n\n${content.brief}`,
              sourceKind: 'curriculum', sourceId: node.id, sourceTitle: node.title,
            })}>{t('Save a note')}</Link>
            <Link className="v-action-link" to={'/dashboard/tasks?' + new URLSearchParams({
              new: '1', title: `${content.name} — review check`,
              notes: `Review this Explore self-check from ${subject || node.title}. Re-open the example and explain the idea in your own words.`,
            })}>{t('Add revision task')}</Link>
          </div>}
          {!answered && <small className="v-muted">{t('Ungraded self-check · saved when you check your answer')}</small>}
          <ProductAction variant="quiet" onClick={() => switchStep(false)}>
            <ArrowLeft size={16} aria-hidden="true"/>{t('Go back to the example')}
          </ProductAction>
        </>}
      </section>
    </div>
  </article>;
}
