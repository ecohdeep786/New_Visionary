import { useId, useRef, useState } from 'react';
import { CircleAlert, Info, Search, X } from 'lucide-react';
import EmptyArtwork from '@/components/ui/EmptyArtwork';
import ProductState from '@/components/ui/ProductState';
import '@/styles/workspace-feedback.css';

export function StateMessage({ title, detail, icon, illustration, tone = 'empty', children, supplement, className, headingLevel }) {
  const failed = tone === 'error' || tone === 'rate-limited';
  const draw = illustration && tone === 'empty';
  return <ProductState
    className={['workspace-message', className].filter(Boolean).join(' ')}
    title={title} description={detail} headingLevel={headingLevel}
    live={failed ? 'alert' : undefined} tone={tone}
    artwork={draw && <EmptyArtwork kind={illustration} />}
    icon={draw ? undefined : icon || (failed ? CircleAlert : Info)} actions={children}
  >{supplement}</ProductState>;
}

export function WorkspaceSkeleton({ label, variant = 'list', rows = 4 }) {
  return <div className={`workspace-skeleton workspace-skeleton-${variant}`} role="status">
    <span className="sr-only">{label}</span>
    {['page', 'subjects', 'editor'].includes(variant) && <div className="workspace-skeleton-head" aria-hidden="true" />}
    <div className="workspace-skeleton-body" aria-hidden="true">
      {Array.from({ length: rows }, (_, index) => <span key={index} />)}
    </div>
  </div>;
}

// Keep the input mounted when clearing, including in server-filtered lists.
export function SearchField({ label, value: controlledValue, defaultValue = '', onValueChange, clearLabel, onClear, inputRef, inputProps, className = '', children }) {
  const id = useId();
  const [draft, setDraft] = useState(defaultValue);
  const value = controlledValue ?? draft;
  function update(next) {
    if (controlledValue == null) setDraft(next);
    onValueChange?.(next);
  }
  const fallbackRef = useRef(null);
  const ref = inputRef || fallbackRef;
  function clear() {
    // Restore focus first so an input's focus handler cannot reopen dismissed results.
    ref.current?.focus({ preventScroll: true });
    update('');
    onClear?.();
  }
  return <div className={`apps-search workspace-search ${className}`}>
    <label htmlFor={inputProps?.id || id}><Search size={17} strokeWidth={1.8} aria-hidden="true" />{!inputProps?.['aria-labelledby'] && <span className="sr-only">{label}</span>}</label>
    <input ref={ref} type="search" enterKeyHint="search" autoComplete="off" placeholder={label} {...inputProps} id={inputProps?.id || id}
      value={value} onChange={event => {
        update(event.target.value);
        if (!event.target.value) onClear?.();
      }} />
    {value && !inputProps?.disabled && !inputProps?.readOnly && <button type="button"
      aria-label={clearLabel} className="workspace-search-clear" onClick={clear}>
      <X size={17} aria-hidden="true" />
    </button>}
    {children}
  </div>;
}
