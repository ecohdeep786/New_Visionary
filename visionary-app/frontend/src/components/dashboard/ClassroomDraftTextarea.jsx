import { useCallback, useEffect, useRef } from 'react';

const maxOffset = 1000000;

function fieldText(value, name, questionId) {
  return questionId ? value.responses.find(response => response.questionId === questionId)?.text ?? '' : value[name];
}

export default function ClassroomDraftTextarea({ editor, name, id, maxLength, disabled, questionId, questions, rows }) {
  const field = useRef(null);
  const restored = useRef(null);
  const restoring = useRef(false);
  const { value, setValue, restoration, readOnly } = editor;
  const editorPosition = value.editorPosition?.questionId === questionId ? value.editorPosition : null;

  useEffect(() => {
    if (restored.current === restoration) return;
    const input = field.current;
    if (!input || !editorPosition) {
      restored.current = restoration;
      return;
    }
    let finish;
    const frame = requestAnimationFrame(() => {
      restored.current = restoration;
      restoring.current = true;
      input.setSelectionRange(editorPosition.start, editorPosition.end, editorPosition.direction);
      input.scrollTop = editorPosition.scrollTop;
      const main = input.closest('main');
      if (main && editorPosition.anchorOffset !== null) {
        const offset = input.getBoundingClientRect().top - main.getBoundingClientRect().top;
        const target = Math.min(editorPosition.anchorOffset, Math.max(0, main.clientHeight - 48));
        main.scrollTop += offset - target;
      }
      finish = requestAnimationFrame(() => { restoring.current = false; });
    });
    return () => {
      cancelAnimationFrame(frame);
      if (finish !== undefined) cancelAnimationFrame(finish);
      restoring.current = false;
    };
  }, [editorPosition, restoration]);

  const capture = useCallback(input => {
    const main = input.closest('main');
    const offset = main ? Math.round(input.getBoundingClientRect().top - main.getBoundingClientRect().top) : null;
    const position = {
      ...(questionId && { questionId }),
      start: input.selectionStart,
      end: input.selectionEnd,
      direction: input.selectionDirection || 'none',
      scrollTop: Math.min(maxOffset, Math.max(0, Math.round(input.scrollTop))),
      anchorOffset: offset === null ? null : Math.min(maxOffset, Math.max(-maxOffset, offset)),
    };
    const text = input.value;
    setValue(current => {
      if (current.editorPosition?.questionId === questionId && fieldText(current, name, questionId) === text &&
          Object.keys(position).every(key => current.editorPosition?.[key] === position[key])) return current;
      if (!questionId) return { ...current, [name]: text, editorPosition: position };
      const answers = new Map(current.responses.map(response => [response.questionId, response.text]));
      if (text) answers.set(questionId, text);
      else answers.delete(questionId);
      const responses = questions.filter(question => answers.has(question.id))
        .map(question => ({ questionId: question.id, text: answers.get(question.id) }));
      return { ...current, responses, editorPosition: position };
    });
  }, [name, questionId, questions, setValue]);

  useEffect(() => {
    const input = field.current;
    const main = input?.closest('main');
    if (disabled || readOnly || !main) return;
    const scroll = () => {
      if (!restoring.current && input === document.activeElement) capture(input);
    };
    main.addEventListener('scroll', scroll, { passive: true });
    return () => main.removeEventListener('scroll', scroll);
  }, [capture, disabled, readOnly]);

  const track = event => {
    if (!disabled && !readOnly && !restoring.current && document.activeElement === event.currentTarget) capture(event.currentTarget);
  };
  return <textarea ref={field} id={id} className="v-field v-classroom-text" rows={rows} maxLength={maxLength}
    value={fieldText(value, name, questionId)} disabled={disabled} readOnly={readOnly}
    onChange={event => capture(event.currentTarget)} onFocus={questionId ? track : undefined} onSelect={track} onScroll={track} />;
}
