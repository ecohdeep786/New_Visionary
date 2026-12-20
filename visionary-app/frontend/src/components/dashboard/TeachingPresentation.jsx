import { useId, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Presentation, X } from 'lucide-react';
import { teachingSlides } from '@/lib/teachingSlides';
import { exampleContent, exampleSettings, teachingModel } from '@/lib/chapterExamples';
import CourseArtwork from '@/components/ui/CourseArtwork';
import ProductAction from '@/components/ui/ProductAction';
import { ExampleFigure } from './StudyExample';
import './teaching-presentation.css';

export default function TeachingPresentation({ value, locale, t, Formatted, demonstration, initialSetting, onSettingChange }) {
  const dialog = useRef(null);
  const stage = useRef(null);
  const label = useId();
  const [pages, setPages] = useState([]);
  const [index, setIndex] = useState(0);
  const [setting, setSetting] = useState(0);
  const page = pages[index];
  const title = pages[0]?.kind === 'title' ? pages[0].text : '';
  const model = demonstration || teachingModel(title);
  const example = model && exampleContent(model, locale);
  const last = index === pages.length - 1;
  const move = direction => {
    const next = index + direction;
    if (next < 0 || next >= pages.length) return;
    setIndex(next);
    requestAnimationFrame(() => {
      if (!stage.current) return;
      stage.current.scrollTop = 0;
      stage.current.focus({ preventScroll: true });
    });
  };
  function present() {
    const deck = teachingSlides(value, Boolean(Formatted));
    if (!deck.length) return;
    setPages(deck);
    setIndex(0);
    const key = demonstration || teachingModel(value.title);
    if (key) setSetting(exampleSettings(key, initialSetting));
    dialog.current.showModal();
  }
  const close = () => dialog.current.close();
  return <>
    <ProductAction variant="quiet" onClick={present} aria-haspopup="dialog" aria-label={t('Present on this screen')}
      disabled={!value.instructions.trim() && !value.checks?.some(check => check.prompt.trim())}>
      <Presentation size={18} aria-hidden="true"/>{t('Present')}
    </ProductAction>
    <dialog className="teaching-stage" ref={dialog} aria-labelledby={label} onClose={() => setPages([])}
      onKeyDown={event => {
        if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
          event.preventDefault();
          move(event.key === 'ArrowLeft' ? -1 : 1);
        }
      }}>
      <header>
        <span id={label}>{t('Presentation')}</span>
        <button type="button" autoFocus aria-label={t('Close presentation')} onClick={close}><X size={21} aria-hidden="true"/></button>
      </header>
      <section className="presentation-content" tabIndex={-1} ref={stage} aria-live="polite" aria-atomic="true">
        {page && <div className="presentation-slide" data-kind={page.kind}>
          {page.kind === 'title' && !demonstration && <CourseArtwork title={title}/>}
          {page.kind === 'question' && <p>{t('Check understanding')}</p>}
          {page.kind === 'instruction' && Formatted ? <Formatted text={page.text}/> :
            <h2 dir="auto">{page.text}</h2>}
          {page.kind === 'title' && example && (demonstration
            ? <div className="presentation-visual">
              <ExampleFigure content={example} model={model} setting={setting} onSelect={value => {
                setSetting(value);
                onSettingChange?.(value);
              }}/>
            </div>
            : <details className="presentation-example">
              <summary>{t('Explore an example')}</summary>
              <ExampleFigure content={example} model={model} setting={setting} onSelect={setSetting}/>
            </details>)}
        </div>}
      </section>
      <footer>
        <ProductAction variant="quiet" aria-label={t('Previous slide')} onClick={() => move(-1)} disabled={!index}>
          <ChevronLeft size={22} aria-hidden="true"/><span>{t('Previous')}</span>
        </ProductAction>
        <span aria-live="polite">{t('Slide {index} of {count}', { index: index + 1, count: pages.length })}</span>
        <ProductAction variant="primary" onClick={() => last ? close() : move(1)}>
          {t(last ? 'Finish' : 'Next')}{!last && <ChevronRight size={18} aria-hidden="true"/>}
        </ProductAction>
      </footer>
    </dialog>
  </>;
}
