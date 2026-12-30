import { SearchField } from '@/components/ui/WorkspaceFeedback';
import { useId, useRef, useState } from 'react';
import { Box, ChevronDown, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { workspaceAppsCopy } from '@/lib/workspaceAppsCopy';
import { exampleContent, exampleCopy, exampleModels, exampleSettings, exampleSubject, teachingModel, exampleInstructions } from '@/lib/chapterExamples';
import { courses, lessonTitles } from '@/lib/lessonCourses';
import ProductAction from '@/components/ui/ProductAction';
import { ExamplePrint } from './ExampleDiagram';
import { ExampleFigure } from './StudyExample';
import TeachingPresentation from './TeachingPresentation';
import './example-library.css';

const featured = ['current', 'frog', 'slope', 'field'];

export function InstructionExample({ editor, disabled, locale, t }) {
  const model = teachingModel(editor.value.title);
  const empty = editor.value.instructions === '';
  if (!empty && !model) return null;
  return <ExampleLibrary compact teacher={t} locale={locale} initial={model} disabled={disabled || editor.readOnly}
    previewOnly={!empty} onPick={(key, index) => {
      if (!editor.readOnly && !disabled && empty) {
        const text = exampleInstructions(exampleContent(key, locale), index);
        editor.setValue(current => current.instructions ? current : { ...current, instructions: text });
      }
    }}/>;
}

// The catalogue contains authored examples only. Opening it never reads or edits a draft.
export default function ExampleLibrary({ locale, onPick, onPrivateAsk, teacher, disabled, compact = false, initial, previewOnly = false, live }) {
  const copy = exampleCopy(locale);
  const heading = copy(teacher ? 'Teaching examples' : 'Project ideas');
  const dialog = useRef(null);
  const body = useRef(null);
  const id = useId();
  const previous = useRef(null);
  const [query, search] = useState('');
  const [browsing,browse]=useState(false);
  const [subject,filter]=useState('');
  const language=locale==='hi'?1:locale==='bn'?2:0;
  const [model, select] = useState(null);
  const [setting, adjust] = useState(0);
  const selected = model && exampleContent(model, locale);
  function open(key) {
    const entering = !dialog.current.open;
    if (entering) {
      browse(true);
      filter(live?.subject || '');
      search('');
      previous.current = null;
    } else if (key) previous.current = { key, top: body.current.scrollTop };
    select(key);
    if (key) adjust(exampleSettings(key));
    if (entering) dialog.current.showModal();
    requestAnimationFrame(() => {
      if (!dialog.current?.open || !body.current) return;
      const restore = !key && previous.current;
      body.current.scrollTop = restore ? restore.top : 0;
      const target = restore && Array.from(body.current.querySelectorAll('[data-example]'))
        .find(tile => tile.dataset.example === restore.key);
      (target || body.current).focus({ preventScroll: true });
    });
  }
  function choose(key) {
    if (teacher) return open(key);
    if (disabled) return;
    dialog.current.close();
    onPick(key);
  }
  function tiles(keys) {
    return <div className="example-tiles">
      {keys.map(key => {
        const item = exampleContent(key, locale);
        return <button key={key} data-example={key} type="button" disabled={!teacher && disabled} onClick={() => choose(key)}>
          <ExamplePrint model={key}/><span>{teacher || compact ? item.name : item.project}</span>
        </button>;
      })}
    </div>;
  }
  const trigger = live?.trigger || copy(previewOnly ? 'Preview example' : 'Add an example');
  const term = query.trim().toLocaleLowerCase(locale);
  const exact=browsing && term && teachingModel(term);
  const matching = browsing && !selected && exampleModels.filter(key => {
    const course=exampleSubject(key);
    if(subject && subject!==course) return false;
    if(!term || exact===key) return true;
    const { name, input, project } = exampleContent(key, locale);
    const original=exampleContent(key,'en');
    return [name,input,project,original.name,original.title,lessonTitles[key],...courses[course]]
      .some(text=>text?.toLocaleLowerCase(locale).includes(term));
  });
  return <>
    {live ? <button className="class-live-action" type="button" aria-haspopup="dialog" disabled={disabled}
      onClick={()=>open(null)}><Box size={18} aria-hidden="true"/>{trigger}</button> :
      compact ? <button className="v-action-link library-trigger" type="button" aria-haspopup="dialog"
      disabled={disabled} onClick={() => open(initial ?? null)}>{trigger}</button> :
      <section className="example-library" aria-labelledby={id}>
        <header><h2 id={id}>{heading}</h2>
          <button type="button" className="v-action-link" aria-haspopup="dialog" onClick={() => open(null)}>
            {copy('See all')}<ChevronRight size={16} aria-hidden="true"/>
          </button>
        </header>
        {tiles(featured)}
      </section>}
    <dialog ref={dialog} className="example-browser" data-preview={selected ? true : undefined} aria-labelledby={id + '-title'} onClose={event => {
      // A presentation has its own dialog. Its close event bubbles through React.
      if (event.target === event.currentTarget) {select(null);browse(false);}
    }}>
      <header>
        {selected && <button type="button" className="example-back" aria-label={copy('See all')} title={copy('See all')} onClick={() => open(null)}>
          <ChevronLeft size={21} aria-hidden="true"/>
        </button>}
        <h2 id={id + '-title'}>{selected?.name ?? (live || compact ? trigger : heading)}</h2>
        <button type="button" autoFocus aria-label={copy('Close')} onClick={() => dialog.current.close()}>
          <X size={20} aria-hidden="true"/>
        </button>
      </header>
      <div ref={body} tabIndex={-1} className="example-options">
        {selected ? <div className="example-spotlight">
          <ExampleFigure model={model} content={selected} setting={setting} onSelect={adjust}/>
          <div className="example-steps">
            <details name={id + '-steps'}>
              <summary>{copy('How it works')}<ChevronDown size={18} aria-hidden="true"/></summary>
              <p>{selected.note}</p>
              {compact && !previewOnly && <p>{selected.brief}</p>}
            </details>
            <details name={id + '-steps'}>
              <summary>{copy('Check understanding')}<ChevronDown size={18} aria-hidden="true"/></summary>
              <p>{selected.question}</p>
              <details className="example-solution">
                <summary>{copy('Show answer')}<ChevronDown size={17} aria-hidden="true"/></summary>
                <p><strong>{selected.choices[selected.correct]}</strong></p>
                <p>{selected.why}</p>
              </details>
            </details>
            {live && <p className="live-audience">{live.audience}</p>}
            <div className="example-use">
              {!live && <TeachingPresentation locale={locale} t={teacher} demonstration={model} initialSetting={setting} onSettingChange={adjust}
                value={{ title: selected.name, instructions: selected.note, checks: [{ prompt: selected.question }] }}/>}
              {teacher && !live && !compact && !previewOnly && onPrivateAsk &&
                <ProductAction variant="quiet" onClick={() => {
                  dialog.current.close();
                  onPrivateAsk(model, setting);
                }}>{copy('Open private Ask')}</ProductAction>}
              {!disabled && !previewOnly && <ProductAction variant="primary" onClick={() => {
                dialog.current.close();
                onPick(model, setting);
              }}>{live?.start || copy(compact ? 'Add to instructions' : 'Use this title')}</ProductAction>}
            </div>
          </div>
        </div> : browsing && <>
          <div className="example-filters">
            <SearchField label={copy('Find an example')} clearLabel={workspaceAppsCopy(locale)('Clear search')}
            value={query} onValueChange={search} inputProps={{ autoComplete: 'off', onKeyDown: event => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.preventDefault();
            } }} />
            <select value={subject} aria-label={copy('Filter by subject')} onChange={event=>filter(event.target.value)}>
              <option value="">{copy('All subjects')}</option>
              {Object.entries(courses).map(([key,names])=><option key={key} value={key}>{names[language]}</option>)}
            </select>
          </div>
          {matching.length ? tiles(live && matching.includes(initial) ?
            [initial,...matching.filter(key=>key!==initial)] : matching) : <p role="status">{copy('No matching examples')}
            {subject && <button type="button" className="v-action-link" onClick={()=>filter('')}>{copy('All subjects')}</button>}</p>}
        </>}
      </div>
    </dialog>
  </>;
}
