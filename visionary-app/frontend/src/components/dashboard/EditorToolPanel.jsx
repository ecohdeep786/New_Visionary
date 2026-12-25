import { useLayoutEffect, useRef } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { MoreHorizontal, Redo2, Undo2, X } from 'lucide-react';
import '@/styles/workspace-editors.css';

// Multiple related settings (color, size, alignment) can be changed together.
// For one-shot actions use EditorToolAction so focus returns to the trigger.
export function EditorToolPanel({ label, closeLabel, icon: Icon = MoreHorizontal, disabled, children }) {
  return <Popover.Root>
    <Popover.Trigger asChild>
      <button type="button" className="apps-tool editor-panel-trigger" aria-label={label} title={label} disabled={disabled}>
        <Icon size={18} aria-hidden="true" /><span>{label}</span>
      </button>
    </Popover.Trigger>
    <Popover.Portal>
      <Popover.Content className="editor-tools-popover" aria-label={label} sideOffset={8} collisionPadding={12} align="start">
        <header>
          <strong>{label}</strong>
          <Popover.Close aria-label={closeLabel}><X size={17} aria-hidden="true" /></Popover.Close>
        </header>
        {children}
      </Popover.Content>
    </Popover.Portal>
  </Popover.Root>;
}

export function EditorToolAction({ children, ...props }) {
  return <Popover.Close type="button" className="editor-tool-action" {...props}>{children}</Popover.Close>;
}

// At compact widths the panel follows the work surface in reading order.
// Only an explicit toggle moves focus. Selecting a canvas or slide object
// must keep the selected object in view.
export function EditorPanelToggle({ target, label, icon: Icon, visible, onToggle }) {
  const opening = useRef(false);
  useLayoutEffect(() => {
    if (!visible || !opening.current) return;
    opening.current = false;
    const panel = document.getElementById(target);
    if (panel && panel.getBoundingClientRect().top > window.innerHeight * 0.55) {
      panel.querySelector('header button')?.focus({ preventScroll: true });
      panel.scrollIntoView({ block: 'start' });
    }
  }, [target, visible]);
  return <button type="button" id={target + '-toggle'} className="apps-tool" aria-pressed={visible}
    aria-controls={visible ? target : undefined} aria-label={label} title={label}
    onClick={() => { opening.current = !visible; onToggle(); }}>
    <Icon size={18} aria-hidden="true" /><span>{label}</span>
  </button>;
}

export function EditorPanelClose({ target, label, onClose }) {
  function close() {
    onClose();
    const toggle = document.getElementById(target + '-toggle');
    toggle?.focus({ preventScroll: true });
    if (toggle && toggle.getBoundingClientRect().top < 80) toggle.scrollIntoView({ block: 'center' });
  }
  return <button className="apps-icon-btn" type="button" onClick={close} aria-label={label}><X size={18} aria-hidden="true" /></button>;
}

// A modal dialog escapes editor layout containment and keeps keyboard focus
// inside the presentation. Closing restores focus to the Present button.
export function EditorPresentation({ className, label, onExit, children }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const presentation = ref.current;
    presentation.showModal();
    presentation.focus();
    return () => presentation.close();
  }, []);
  return <dialog ref={ref} className={className} aria-label={label} onCancel={onExit}>
    {children}
  </dialog>;
}

// A toolbar contributes one stop to the tab order, even after tools become
// available (undo) or disappear (read-only mode). Popovers have their own focus.
function selectToolbarStop(element, preferred) {
  const enabled = Array.from(element.querySelectorAll('button:enabled'));
  const current = enabled.includes(preferred) ? preferred : enabled[0];
  for (const button of enabled) button.tabIndex = button === current ? 0 : -1;
  return enabled;
}

export function EditorToolbar({ className, label, children }) {
  const toolbar = useRef(null);
  const current = useRef(null);
  useLayoutEffect(() => {
    selectToolbarStop(toolbar.current, current.current);
  }, [children]);
  function handleFocus(event) {
    if (event.currentTarget.contains(event.target)) {
      current.current = event.target;
      selectToolbarStop(event.currentTarget, event.target);
    }
  }
  function handleArrow(event) {
    const { key, currentTarget, target } = event;
    if (!currentTarget.contains(target) || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
    if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(key)) return;
    const buttons = selectToolbarStop(currentTarget, target);
    const index = buttons.indexOf(target);
    if (index === -1) return;
    event.preventDefault();
    const forward = (key === 'ArrowRight') !== (getComputedStyle(currentTarget).direction === 'rtl');
    const next = key === 'Home' ? 0 : key === 'End' ? buttons.length - 1
      : (index + (forward ? 1 : -1) + buttons.length) % buttons.length;
    buttons[next].focus();
  }
  return <div ref={toolbar} className={`${className} editor-tools`} role="toolbar" aria-label={label}
    onFocusCapture={handleFocus} onKeyDown={handleArrow}>{children}</div>;
}

export function EditorToolGroup({ label, children }) {
  return <div role="group" aria-label={label} className="editor-tool-group">{children}</div>;
}

export function EditorHistory({ t, onUndo, onRedo }) {
  return <EditorToolGroup label={t('Undo and redo')}>
    <button type="button" className="apps-tool" disabled={!onUndo} onClick={onUndo} aria-label={t('Undo')} title={t('Undo')}><Undo2 size={17} aria-hidden="true" /></button>
    <button type="button" className="apps-tool" disabled={!onRedo} onClick={onRedo} aria-label={t('Redo')} title={t('Redo')}><Redo2 size={17} aria-hidden="true" /></button>
  </EditorToolGroup>;
}
