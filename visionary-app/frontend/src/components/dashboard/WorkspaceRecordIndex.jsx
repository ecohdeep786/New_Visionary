import { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';

export default function WorkspaceRecordIndex({ title, selected, children }) {
  const [open, setOpen] = useState(false);
  const content = useId();
  const list = useRef(null);
  const trigger = useRef(null);
  const previous = useRef(selected);

  useEffect(() => {
    if (previous.current === selected) return;
    previous.current = selected;
    if (list.current?.contains(document.activeElement) && trigger.current?.offsetWidth) trigger.current.focus();
    setOpen(false);
  }, [selected]);

  return <aside className="v-card v-record-index" aria-label={title}>
    <h2>
      <span className="v-section-label v-record-index-heading">{title}</span>
      <button type="button" className="v-record-index-toggle" ref={trigger} aria-controls={content}
        aria-expanded={open} onClick={() => setOpen(value => !value)}>
        {title}<ChevronDown size={18} aria-hidden="true" />
      </button>
    </h2>
    <div id={content} ref={list} className="v-record-index-body" data-open={open}>{children}</div>
  </aside>;
}
