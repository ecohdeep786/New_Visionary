import { useRef, useState } from 'react';
import { Bold, Italic, List, RemoveFormatting, Underline, X } from 'lucide-react';
import { formatInstructions, inlineInstructions } from '@/lib/instructionFormat';
import ProductAction from '@/components/ui/ProductAction';
import { InstructionExample } from './ExampleLibrary';
import TeachingPresentation from './TeachingPresentation';
import CourseArtwork from '@/components/ui/CourseArtwork';

const options = [
  ['bold', 'Bold', Bold], ['italic', 'Italic', Italic], ['underline', 'Underline', Underline],
  ['bullets', 'Bulleted list', List], ['clear', 'Clear formatting', RemoveFormatting],
];

export function Instructions({ text }) {
  const lines = text.split('\n');
  const blocks = [];
  for (const line of lines) {
    const bullet = line.startsWith('• ');
    if (blocks.at(-1)?.bullet !== bullet) blocks.push({ bullet, lines: [] });
    blocks.at(-1).lines.push(bullet ? line.slice(2) : line);
  }
  const render = line => inlineInstructions(line).map(({ type: Type, value }, i) => Type ? <Type key={i}>{value}</Type> : value);
  return <div className="v-classroom-prose assignment-instructions" dir="auto">
    {blocks.map((block, index) => block.bullet
      ? <ul key={index}>{block.lines.map((line, i) => <li key={i}>{render(line)}</li>)}</ul>
      : <div key={index}>{render(block.lines.join('\n'))}</div>)}
  </div>;
}

// The same reading layout for a lesson draft and its assignment preview.
export function LessonPages({ title, detail, children }) {
  return <div className="lesson-pages">
    <div className="lesson-cover">
      <CourseArtwork title={title} />
      {title && <h3 dir="auto">{title}</h3>}
      {detail}
    </div>
    <div className="lesson-reading">{children}</div>
  </div>;
}

export default function InstructionEditor({ editor, id, disabled, t, locale }) {
  const field = useRef(null);
  const preview = useRef(null);
  const [notice, setNotice] = useState('');
  const text = editor.value.instructions;
  const change = value => {
    editor.setValue(current => ({ ...current, instructions: value }));
    setNotice('');
  };
  function format(type) {
    const { selectionStart: start, selectionEnd: end } = field.current;
    const next = formatInstructions(text, start, end, type);
    if (!next || next.text.length > 3000) {
      setNotice(next ? 'Shorten the instructions before adding formatting.' : 'Select the text to format.');
      field.current.focus();
      return;
    }
    change(next.text);
    requestAnimationFrame(() => {
      field.current?.focus();
      field.current?.setSelectionRange(next.start, next.end);
    });
  }
  return <div className="v-classroom-field instruction-editor">
    <div className="teaching-section-heading">
      <label htmlFor={id}>{t('Instructions')}</label>
      <div className="lesson-preview-actions">
        <ProductAction variant="quiet" aria-haspopup="dialog" aria-controls={id + '-preview'}
          disabled={!text.trim()} onClick={() => preview.current.showModal()}>{t('Preview')}</ProductAction>
        <TeachingPresentation value={editor.value} locale={locale} t={t} Formatted={Instructions}/>
      </div>
    </div>
    <div className="instruction-tools" role="group" aria-label={t('Format instructions')}>
      {options.map(([type, label, Icon]) => <button key={type} type="button" title={t(label)} aria-label={t(label)}
        disabled={disabled || editor.readOnly} onMouseDown={event => event.preventDefault()} onClick={() => format(type)}>
        <Icon size={17} strokeWidth={1.9} aria-hidden="true" />
      </button>)}
    </div>
    <textarea ref={field} id={id} className="v-field v-classroom-text" maxLength={3000} value={text}
      disabled={disabled} readOnly={editor.readOnly} onChange={event => change(event.target.value)} />
    <InstructionExample editor={editor} disabled={disabled} locale={locale} t={t}/>
    {notice && <p role="status" className="v-muted">{t(notice)}</p>}
    <dialog ref={preview} id={id + '-preview'} aria-labelledby={id + '-preview-title'}
      className="v-card v-classroom-dialog v-lesson-preview">
      <div className="v-preparation-heading">
        <h2 id={id + '-preview-title'}>{t('Student preview')}</h2>
        <ProductAction autoFocus variant="quiet" aria-label={t('Close preview')} onClick={() => preview.current.close()}>
          <X size={20} strokeWidth={1.75} aria-hidden="true" />
        </ProductAction>
      </div>
      <LessonPages title={editor.value.title.trim()} detail={Number(editor.value.maxPoints) > 0 &&
        <p className="v-muted">{t('{total} points', { total: editor.value.maxPoints })}</p>}>
        <h3>{t('Instructions')}</h3>
        <Instructions text={text} />
      </LessonPages>
    </dialog>
  </div>;
}
