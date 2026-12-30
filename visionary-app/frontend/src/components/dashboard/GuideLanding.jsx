import { useRef, useEffect } from 'react';
import { composeQuestion, submitOnEnter } from '@/lib/firstQuestion';
import { useBlocker } from 'react-router-dom';
import { ArrowUp, AudioLines, ChevronDown, Info, Lightbulb, ListChecks, LockKeyhole, Map, Paperclip, PencilLine, X } from 'lucide-react';
import ExampleLibrary from './ExampleLibrary';
import { ExamplePrint } from './ExampleDiagram';
import { exampleContent, exampleCopy, exampleSettings } from '@/lib/chapterExamples';
import ProductAction from '@/components/ui/ProductAction';
import RequestReference from '@/components/ui/RequestReference';
import { aiTransparencyCopy } from '@/lib/aiTransparencyCopy';

const starters = [
  ['Draft a question', Lightbulb, 'Write my question about this topic'],
  ['Describe a problem', PencilLine, 'Describe the problem I want to work through'],
  ['Record my reasoning', ListChecks, 'Write what I tried and where I got stuck'],
  ['Plan a next step', Map, 'Write my next study step'],
];

export default function GuideLanding({ ready, blocked, canSend, canStartVoice, starting, startFailed, onStart, locale, t, draftNotice, availability, example, reading, setReading, text, setText }) {
  const aiT = aiTransparencyCopy(locale);
  const starterOnly = starters.some(([, , prompt]) => text === t(prompt) + ': ');
  const hasText = Boolean(text.trim()) && !starterOnly;
  const prompt = composeQuestion(text, reading);
  const hasDraft = hasText || Boolean(reading);
  const exceedsLimit = prompt.length > 4000;
  const blocker = useBlocker(({ currentLocation, nextLocation }) =>
    hasDraft && !starting && (nextLocation.pathname !== currentLocation.pathname ||
      new URLSearchParams(nextLocation.search).has('conversation') ||
      ['learning', 'curriculum', 'setting', 'teach', 'explore'].some(key =>
        new URLSearchParams(currentLocation.search).get(key) !== new URLSearchParams(nextLocation.search).get(key))));
  useEffect(() => {
    if (!hasDraft) return;
    const warn = event => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [hasDraft]);
  const field = useRef(null);
  // On touch devices the software keyboard may resize only the visual viewport.
  // Move the workspace just enough to keep the field and its actions together.
  useEffect(() => {
    const viewport = window.visualViewport;
    const input = field.current;
    if (!input || !viewport) return;
    let frame;
    function revealComposer() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (document.activeElement !== input) return;
        const bounds = input.form.getBoundingClientRect();
        const top = viewport.offsetTop + 12;
        const bottom = viewport.offsetTop + viewport.height - 12;
        if (bounds.height > bottom - top) {
          input.scrollIntoView({ block: 'nearest' });
        } else if (bounds.bottom > bottom || bounds.top < top) {
          input.form.scrollIntoView({ block: 'center', behavior: 'instant' });
        }
      });
    }
    viewport.addEventListener('resize', revealComposer);
    input.addEventListener('focus', revealComposer);
    return () => {
      viewport.removeEventListener('resize', revealComposer);
      input.removeEventListener('focus', revealComposer);
      cancelAnimationFrame(frame);
    };
  }, []);
  const canEdit = ready && !blocked && !starting && blocker.state !== 'blocked';
  const canSubmit = canEdit && (hasText || (starterOnly && reading)) && !exceedsLimit;
  const preview = useRef(null);

  function submit() {
    if (!canSubmit) return;
    onStart(prompt, canSend);
  }

  function choose(label) {
    const starter = t(label) + ': ';
    setText(starter);
    field.current?.focus();
  }

  const copy = exampleCopy(locale);
  function addExample(model, value, language) {
    if (!canEdit) return;
    const content = exampleContent(model, language);
    const setting = exampleSettings(model, value);
    const suggestion = text ? null : exampleCopy(language)('How does this work?');
    if (suggestion) setText(suggestion);
    setReading({ model, setting, language, suggestion,
      line: content.name + ' · ' + content.input + ' ' + content.settings[setting] + ' → ' + content.results[setting] });
    if (preview.current) preview.current.open = false;
    field.current?.focus();
  }
  const sample = reading ?? example;
  const language = sample?.language ?? locale;
  const activity = sample && exampleContent(sample.model, language);
  const index = activity && exampleSettings(sample.model, sample.setting);
  return <div className="guide-landing">
    <form className="guide-landing-composer" onSubmit={event => { event.preventDefault(); submit(); }}>
      <div className="guide-landing-field">
        <textarea ref={field} id="guide-landing-input" className="guide-landing-input" rows={3} value={text} maxLength={4000}
          aria-label={t('Draft a question')} placeholder={t('Write a question or note in your own words…')}
          aria-describedby={exceedsLimit ? 'question-length' : reading ? 'question-reading' : undefined}
          aria-invalid={exceedsLimit || undefined}
          disabled={!ready || blocked || starting}
          onChange={event => setText(event.target.value)}
          onKeyDown={event => {
            if (!event.nativeEvent.isComposing && submitOnEnter(event, window.matchMedia('(pointer: coarse)').matches)) {
              event.preventDefault();
              submit();
            }
          }} />
      </div>
      {reading && <div className="ask-included" id="question-reading">
        <Paperclip aria-hidden="true" size={17}/>
        <details>
          <summary>
            <span role="status"><span className="sr-only">{t('Example added')} </span>
              <span lang={language}>{activity.name}<small>{activity.results[index]}</small></span>
            </span>
            <ChevronDown size={16} aria-hidden="true"/>
          </summary>
          <ExamplePrint model={reading.model} setting={index}/>
        </details>
        <button type="button" aria-label={t('Remove example')} disabled={!canEdit} onClick={() => {
          if (reading.suggestion === text) setText('');
          setReading(null);
          field.current?.focus();
        }}><X size={17} aria-hidden="true"/></button>
      </div>}
      {exceedsLimit && <p id="question-length" role="alert" className="v-error">{t('Shorten your question to include the example.')}</p>}
      <div className="guide-landing-foot">
        {canSend && canStartVoice && !text && !reading && !startFailed ?
          <button type="button" className="v-action-link" disabled={!canEdit} onClick={() => onStart('', false)}>
            <AudioLines size={17} aria-hidden="true" />{t('Create voice conversation')}
          </button> : canSend ? <button type="button" className="v-action-link" disabled={!canSubmit} onClick={() => onStart(prompt, false)}>
          {t('Save question')}
        </button> : <span className="guide-landing-privacy" role="status">
          <LockKeyhole size={15} aria-hidden="true" />
          {draftNotice || t('Only you can see your draft.')}
        </span>}
        {canSend ? <button type="submit" className="guide-landing-send" aria-label={t('Send message')}
          title={t('Send message')} disabled={!canSubmit} aria-busy={starting || undefined}>
          <ArrowUp size={20} aria-hidden="true" />
        </button> : <button type="submit" className="guide-landing-send" disabled={!canSubmit} aria-label={t('Save question')} title={t('Save question')}
          aria-busy={starting || undefined}>
          {t('Save draft')}
        </button>}
      </div>
      {starting && <span role="status">{t('Opening your conversations…')}</span>}
    </form>
    {canSend && <p className="ai-disclosure guide-ai-disclosure" role="note">
      <Info size={15} strokeWidth={1.75} aria-hidden="true" />
      {aiT('Ask uses your question and any lesson you attach. AI replies can be wrong. Check important facts.')}
    </p>}
    {blocker.state === 'blocked' && <div className="guide-leave-notice" role="alert">
      <p>{t('Your latest edits are still on this page.')}</p>
      <div className="v-ask-actions">
        <ProductAction onClick={() => blocker.reset()}>{t('Stay here')}</ProductAction>
        <ProductAction variant="quiet" onClick={() => { setText(''); setReading(null); blocker.proceed(); }}>{t('Leave without saving')}</ProductAction>
      </div>
    </div>}
    {availability}
    {startFailed && <div className="v-ask-warning" role="alert">
      <p>{t('The conversation could not be opened. Try again to confirm it.')}</p>
      <RequestReference id={startFailed.requestId} locale={locale} />
      <ProductAction variant="quiet" disabled={!ready || blocked || starting || blocker.state === 'blocked' || (startFailed.send && !canSend)}
        onClick={() => onStart(startFailed.text, startFailed.send)}>{t('Try again')}</ProductAction>
    </div>}
    {activity && !reading && <details className="ask-preview" ref={preview}>
      <summary>
        <ExamplePrint model={sample.model} setting={index}/>
        <span lang={language}>{activity.name}<small>{activity.input} · {activity.settings[index]}</small></span>
        <ChevronDown size={18} aria-hidden="true"/>
      </summary>
      <div lang={language}>
        <ExamplePrint model={sample.model} setting={index}/>
        <strong>{activity.results[index]}</strong>
        <button className="v-action-link" lang={locale} type="button" disabled={!canEdit}
          onClick={() => addExample(sample.model, index, language)}>
          <Paperclip size={17} aria-hidden="true"/>{copy('Add to question')}
        </button>
      </div>
    </details>}
    {!hasDraft && <details className="ask-ideas" open={!activity}>
      <summary>{t('Question ideas')}<ChevronDown size={17} aria-hidden="true"/></summary>
      <div className="guide-starters" role="group" aria-label={t('Start from')}>
        {starters.map(([label, Icon, prompt]) => <button key={label} type="button" className="guide-starter"
          disabled={!canEdit} onClick={() => choose(prompt)}>
          <span className="guide-starter-icon" aria-hidden="true"><Icon size={18} strokeWidth={1.75} /></span>
          <span>{t(label)}</span>
        </button>)}
      </div>
    </details>}
    {!activity && ready && !blocked && <ExampleLibrary locale={locale} compact disabled={starting}
      onPick={key => addExample(key, undefined, locale)}/>}
  </div>;
}
