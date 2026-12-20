import { useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, CheckCircle2, ChevronLeft, Lightbulb, MessageCircle, Blocks } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { exampleParams, examplePath } from '@/lib/curriculumLinks';
import { exampleContent, exampleCopy, exampleSettings } from '@/lib/chapterExamples';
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

export default function StudyExample({ model, node, locale: defaultLocale, lang, heading, memoryKey }) {
  const [params, updateParams] = useSearchParams();
  const state = exampleParams(params);
  const locale = state.teach ?? defaultLocale;
  const content = exampleContent(model, locale);
  const t = exampleCopy(locale);
  const setting = exampleSettings(model, Number(state.setting));
  const checking = Boolean(state.check);
  function updateStep(value, check) {
    const next = new URLSearchParams(params);
    next.set('setting', String(value));
    if (check) next.set('check', '1');
    else next.delete('check');
    updateParams(next, { replace: true, preventScrollReset: true });
  }
  // Keep only this tab's unfinished work for a short trip to Ask or Build.
  // It never enters a URL, a server mutation or the learning evidence cache.
  const cache = useQueryClient();
  const [{ choice, answered }, setAnswer] = useState(() =>
    (checking && cache.getQueryData(memoryKey)) || { choice: null, answered: false });
  function changeAnswer(next, checked = false) {
    const answer = { choice: next, answered: checked };
    setAnswer(answer);
    if (next === null) cache.removeQueries({ queryKey: memoryKey, exact: true });
    else cache.setQueryData(memoryKey, answer);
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
        <MessageCircle size={19} aria-hidden="true"/>{t('Ask')}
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
              changeAnswer(choice, true);
              requestAnimationFrame(() => feedback.current?.scrollIntoView({ block: 'nearest' }));
            }}>{t('Check answer')}</ProductAction>}
          <small className="v-muted">{t('Ungraded · Kept temporarily in this tab')}</small>
          <ProductAction variant="quiet" onClick={() => switchStep(false)}>
            <ArrowLeft size={16} aria-hidden="true"/>{t('Go back to the example')}
          </ProductAction>
        </>}
      </section>
    </div>
  </article>;
}
