import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenter, AlignJustify, AlignLeft, AlignRight, Blocks, Bold, BookOpen, Bookmark, CalendarDays, CaseSensitive, Check,
  CheckCheck, CheckSquare, ChevronRight, ChevronUp, Circle, Clipboard, ClipboardPaste, CloudOff, Code, Columns, Copy,
  CornerUpRight, Download, Droplet, Eraser, Eye, FilePlus, FileText, FolderInput, FolderOpen, GitCompare, Globe, Hash, Highlighter, History, Image,
  ListFilter, MapPin, MessageSquareText, Mic, PanelBottom, Plus,
  IndentDecrease, IndentIncrease, Info, Italic, Keyboard, LayoutTemplate, Link, Link2, List, ListChecks, ListOrdered, ListTree,
  Mail, Maximize2, Minus, MessageSquare, MessageSquareOff, MessageSquarePlus, MoveDown, MoveUp, Omega, PanelLeft,
  Paintbrush, PanelTop, Pencil, PenLine, Pilcrow, Printer, Redo2, RemoveFormatting, RotateCcw, RotateCw, Ruler, Scissors, Search, Settings,
  ArrowDown, ArrowUp, BarChart3, Layers, MonitorPlay, Palette, Play, Presentation, Shapes, 
  Settings2, Share2, SlidersHorizontal, Smile, Sparkles, SpellCheck, Square, SquareDashedMousePointer, Strikethrough, Subscript,
  Superscript, Table2, TableProperties, Tag, Trash2, Type, Underline, Undo2, Unlink, Upload, User, XCircle, ZoomIn,
} from 'lucide-react';
import { commandState, flattenMenuCommands, searchMenuCommands, shortcutLabel } from '@/lib/documentCommands';

const ICONS = {
  FilePlus, FolderOpen, Copy, Share2, Pencil, FolderInput, CornerUpRight, Trash2, History, Tag, Info, Settings, Eye, Printer,
  Check, Globe, FileText, Code, BookOpen, Undo2, Redo2, Scissors, Clipboard, ClipboardPaste, SquareDashedMousePointer, Eraser,
  Search, MessageSquarePlus, MessageSquare, MessageSquareOff, PanelLeft, Ruler, Pilcrow, Maximize2, ChevronUp, ZoomIn, Upload,
  Image, Link2, Table2, Minus, ListTree, Link, Unlink, Omega, Smile, Bookmark, Superscript, Subscript, Droplet, PanelTop, PanelBottom,
  Hash, Highlighter, Paintbrush, Download, Square, CloudOff, MapPin, ListFilter, MessageSquareText, Mic, Plus,
  CalendarDays, Mail, PenLine, User, CheckSquare, Bold, Italic, Underline, Strikethrough, CaseSensitive, RemoveFormatting,
  Type, AlignLeft, AlignCenter, AlignRight, AlignJustify, IndentIncrease, IndentDecrease, Settings2, MoveUp, MoveDown,
  Columns2: Columns, Columns3: Columns, Columns1: Columns, List, ListOrdered, ListChecks, RotateCcw, RotateCw, TableProperties,
  SpellCheck, CheckCheck, XCircle, GitCompare, SlidersHorizontal, Keyboard, LayoutTemplate, Blocks, Sparkles, Circle,
  ArrowUp, ArrowDown, BarChart3: BarChart3, Layers, MonitorPlay, Palette, Play, Presentation, Shapes,
};
export function DocumentCommandIcon({ name, size = 16 }) {
  const Icon = ICONS[name] || Circle;
  return <Icon size={size} strokeWidth={1.8} aria-hidden="true" />;
}

function focusFirst(panel, selector = '[role="menuitem"]:not(:disabled), [role="menuitemcheckbox"]:not(:disabled), [role="menuitemradio"]:not(:disabled)') {
  const nodes = panel ? [...panel.querySelectorAll(selector)] : [];
  nodes[0]?.focus({ preventScroll: true });
  return nodes;
}
function menuNavigation(event, panel, current) {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
  const nodes = [...panel.querySelectorAll('[role="menuitem"]:not(:disabled), [role="menuitemcheckbox"]:not(:disabled), [role="menuitemradio"]:not(:disabled)')];
  const index = nodes.indexOf(current);
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    if (!nodes.length) return;
    const next = event.key === 'ArrowDown' ? (index + 1 + nodes.length) % nodes.length : (index - 1 + nodes.length) % nodes.length;
    nodes[next]?.focus({ preventScroll: true });
  } else if (event.key === 'Home' || event.key === 'End') {
    event.preventDefault();
    nodes[event.key === 'Home' ? 0 : nodes.length - 1]?.focus({ preventScroll: true });
  } else if (event.key.length === 1 && !event.shiftKey) {
    const text = event.key.toLowerCase();
    const match = nodes.find(node => (node.getAttribute('data-search') || node.textContent || '').trim().toLowerCase().startsWith(text));
    if (match) { event.preventDefault(); match.focus({ preventScroll: true }); }
  }
}

function SubMenu({ item, label, icon, t, onCloseAll, level }) {
  const [open, setOpen] = useState(false);
  const [placement, setPlacement] = useState({ side: 'right', up: false });
  const triggerRef = useRef(null), panelRef = useRef(null), hoverTimer = useRef(null);
  useEffect(() => () => clearTimeout(hoverTimer.current), []);
  useEffect(() => {
    if (!open) return undefined;
    const measure = () => {
      const panel = panelRef.current;
      if (!panel) return;
      const rect = panel.getBoundingClientRect();
      const parent = triggerRef.current?.getBoundingClientRect();
      const side = parent && rect.right > window.innerWidth - 12 && parent.left > rect.width + 20 ? 'left' : 'right';
      const up = Boolean(parent && rect.bottom > window.innerHeight - 8 && (parent.top - rect.height >= 8 || parent.bottom > window.innerHeight - 24));
      setPlacement(previous => previous.side === side && previous.up === up ? previous : { side, up });
    };
    const frame = requestAnimationFrame(measure);
    const timer = setTimeout(measure, 80);
    return () => { cancelAnimationFrame(frame); clearTimeout(timer); };
  }, [open]);
  function openSub(focus = false) {
    clearTimeout(hoverTimer.current);
    setOpen(true);
    if (focus) requestAnimationFrame(() => focusFirst(panelRef.current));
  }
  function closeSub(focusTrigger = true) {
    clearTimeout(hoverTimer.current);
    setOpen(false);
    if (focusTrigger) requestAnimationFrame(() => triggerRef.current?.focus({ preventScroll: true }));
  }
  return <div className="doc-menu-sub" role="none" onMouseEnter={() => {
    clearTimeout(hoverTimer.current);
    hoverTimer.current = setTimeout(() => { if (!open) setOpen(true); }, 70);
  }} onMouseLeave={() => {
    clearTimeout(hoverTimer.current);
    hoverTimer.current = setTimeout(() => setOpen(false), 160);
  }}>
    <button ref={triggerRef} type="button" role="menuitem" aria-haspopup="menu" aria-expanded={open}
      className="doc-menu-item" data-search={label} onClick={() => open ? closeSub() : openSub(true)}
      onKeyDown={event => {
        if (event.key === 'ArrowRight' || event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openSub(true); }
        else if (event.key === 'Escape' && open) { event.preventDefault(); event.stopPropagation(); closeSub(); }
        else if (event.key === 'ArrowLeft' && level > 0 && open) { event.preventDefault(); event.stopPropagation(); closeSub(true); }
      }}>
      <span className="doc-menu-icon"><DocumentCommandIcon name={icon} /></span>
      <span className="doc-menu-label">{label}</span>
      <ChevronRight size={14} className="doc-menu-arrow" aria-hidden="true" />
    </button>
    {open && <div ref={panelRef} role="menu" aria-label={label} className="doc-menu-panel doc-menu-subpanel"
      data-side={placement.side} data-up={placement.up || undefined} tabIndex={-1}
      onKeyDown={event => {
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeSub(true); }
        else if (event.key === 'ArrowLeft') { event.preventDefault(); event.stopPropagation(); closeSub(true); }
        else if (event.key === 'ArrowRight' && event.target.getAttribute('role') === 'menuitem') { event.preventDefault(); }
        else menuNavigation(event, event.currentTarget, event.target);
      }}>
      <MenuItems items={item} t={t} level={level + 1} onCloseAll={onCloseAll} />
    </div>}
  </div>;
}

function MenuItems({ items, t, level, onCloseAll, onFocusReturn }) {
  return items.map((item, index) => {
    if (!item) return null;
    if (item.type === 'separator') return <div key={'sep-' + index} className="doc-menu-separator" role="separator" />;
    if (item.type === 'submenu') return <SubMenu key={item.id || index} item={item.items} label={t(item.label)} icon={item.icon} t={t} onCloseAll={onCloseAll} level={level} />;
    if (item.type !== 'command' || !item.command) return null;
    const command = item.command;
    const state = commandState(command);
    if (!state.available) return null;
    const label = item.label || command.label;
    const activeRole = command.toggle ? 'menuitemcheckbox' : 'menuitem';
    return <button key={command.id} type="button" role="menuitem" aria-disabled={state.disabled || undefined}
      aria-checked={activeRole === 'menuitemcheckbox' ? state.active : undefined}
      disabled={state.disabled} title={state.disabled ? state.reason : undefined}
      data-search={`${label} ${command.label} ${command.keywords || ''}`} className="doc-menu-item" data-active={state.active || undefined}
      onClick={() => { if (state.disabled) return; onCloseAll?.(false); command.execute(); }}>
      <span className="doc-menu-icon">{state.active && activeRole === 'menuitemcheckbox' ? <Check size={16} aria-hidden="true" /> : <DocumentCommandIcon name={command.icon} />}</span>
      <span className="doc-menu-label">{t(label)}</span>
      {command.shortcut && <span className="doc-menu-shortcut" aria-hidden="true">{shortcutLabel(command.shortcut)}</span>}
    </button>;
  });
}

export function DocumentMenuBar({ menus, t, leading, className = '', hidden = false, searchOpen = false }) {
  const [openId, setOpenId] = useState(null);
  const rootRef = useRef(null);
  const topRefs = useRef(new Map());
  const menuPanelRef = useRef(null);
  const menuButtons = useMemo(() => menus.map(menu => menu.id), [menus]);
  const openMenu = menus.find(menu => menu.id === openId) || null;
  useEffect(() => {
    if (!openId) return undefined;
    const onPointer = event => { if (!rootRef.current?.contains(event.target)) setOpenId(null); };
    document.addEventListener('pointerdown', onPointer, true);
    return () => document.removeEventListener('pointerdown', onPointer, true);
  }, [openId]);
  useEffect(() => {
    if (!openId) return undefined;
    const timer = requestAnimationFrame(() => focusFirst(menuPanelRef.current));
    return () => cancelAnimationFrame(timer);
  }, [openId]);
  useEffect(() => { if (searchOpen) setOpenId(null); }, [searchOpen]);
  function closeAndFocus(menuId) {
    setOpenId(null);
    if (menuId) requestAnimationFrame(() => topRefs.current.get(menuId)?.focus({ preventScroll: true }));
  }
  function moveTop(currentId, direction) {
    const index = menuButtons.indexOf(currentId);
    const next = menuButtons[(index + direction + menuButtons.length) % menuButtons.length];
    topRefs.current.get(next)?.focus({ preventScroll: true });
    if (openId) setOpenId(next);
  }
  if (hidden) return null;
  return <div ref={rootRef} className={`doc-menubar-row ${className}`} role="none">
    {leading}
    <div className="doc-menubar" role="menubar" aria-label={t('Document menus')}>
      {menus.map(menu => <button key={menu.id} ref={el => { if (el) topRefs.current.set(menu.id, el); else topRefs.current.delete(menu.id); }}
        type="button" role="menuitem" aria-haspopup="menu" aria-expanded={openId === menu.id}
        className="doc-menubar-button" data-open={openId === menu.id || undefined}
        onClick={() => setOpenId(openId === menu.id ? null : menu.id)}
        onMouseEnter={() => { if (openId && openId !== menu.id) setOpenId(menu.id); }}
        onKeyDown={event => {
          if (event.key === 'ArrowRight') { event.preventDefault(); moveTop(menu.id, 1); }
          else if (event.key === 'ArrowLeft') { event.preventDefault(); moveTop(menu.id, -1); }
          else if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setOpenId(menu.id); }
          else if (event.key === 'Escape' && openId) { event.preventDefault(); setOpenId(null); }
        }}>{t(menu.label)}</button>)}
    </div>
    {openMenu && <div ref={menuPanelRef} className="doc-menu-panel doc-menubar-panel" role="menu" aria-label={t(openMenu.label)}
      onKeyDown={event => {
        if (event.key === 'Escape') { event.preventDefault(); closeAndFocus(openMenu.id); }
        else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
          if (event.target.closest('.doc-menu-subpanel')) return;
          event.preventDefault(); moveTop(openMenu.id, event.key === 'ArrowRight' ? 1 : -1);
        } else menuNavigation(event, event.currentTarget, event.target);
      }}>
      <MenuItems items={openMenu.items} t={t} level={0} onCloseAll={() => setOpenId(null)} />
    </div>}
  </div>;
}

export function DocumentMenuSearch({ open, onClose, menus, t, variant = 'dialog' }) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef(null), listRef = useRef(null), openerRef = useRef(null);
  const results = useMemo(() => searchMenuCommands(menus, query), [menus, query]);
  useEffect(() => {
    if (!open) return undefined;
    openerRef.current = document.activeElement;
    setQuery(''); setActive(0);
    const frame = requestAnimationFrame(() => inputRef.current?.focus());
    return () => {
      cancelAnimationFrame(frame);
      if (openerRef.current?.isConnected) openerRef.current.focus?.({ preventScroll: true });
    };
  }, [open]);
  useEffect(() => { if (active >= results.length) setActive(Math.max(0, results.length - 1)); }, [results.length, active]);
  useEffect(() => {
    if (!open) return undefined;
    const node = listRef.current?.querySelector(`[data-index="${active}"]`);
    node?.scrollIntoView({ block: 'nearest' });
    return undefined;
  }, [active, open]);
  if (!open) return null;
  function run(entry) {
    if (!entry) return;
    const state = commandState(entry.command);
    if (state.disabled) return;
    onClose();
    entry.command.execute();
  }
  function keyDown(event) {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose(); }
    else if (event.key === 'ArrowDown') { event.preventDefault(); setActive(index => results.length ? (index + 1) % results.length : 0); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); setActive(index => results.length ? (index - 1 + results.length) % results.length : 0); }
    else if (event.key === 'Home') { event.preventDefault(); setActive(0); }
    else if (event.key === 'End') { event.preventDefault(); setActive(Math.max(0, results.length - 1)); }
    else if (event.key === 'Enter') { event.preventDefault(); run(results[active]); }
    else if (event.key === 'Tab') {
      const focusables = [inputRef.current, ...(listRef.current?.querySelectorAll('button:not(:disabled)') || [])].filter(Boolean);
      if (!focusables.length) return;
      const index = focusables.indexOf(document.activeElement);
      event.preventDefault();
      focusables[(index + (event.shiftKey ? -1 : 1) + focusables.length) % focusables.length]?.focus({ preventScroll: true });
    }
  }
  return <div className={`doc-menu-search-backdrop${variant === 'docs' ? ' doc-menu-search-inline' : ''}`} onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }} onKeyDown={keyDown}>
    <div className={`doc-menu-search${variant === 'docs' ? ' doc-menu-search-inline-panel' : ''}`} role="dialog" aria-modal="true" aria-label={t('Search the menus')}>
      <div className="doc-menu-search-head">
        <Search size={19} aria-hidden="true" />
        <input ref={inputRef} type="text" value={query} onChange={event => { setQuery(event.target.value); setActive(0); }}
          placeholder={t('Search the menus')} aria-label={t('Search the menus')} aria-controls="doc-menu-search-results" aria-activedescendant={results[active] ? `doc-menu-search-${active}` : undefined} autoComplete="off" spellCheck="false" />
        <kbd>Esc</kbd>
      </div>
      <ul ref={listRef} id="doc-menu-search-results" role="listbox" aria-label={t('Menu commands')} className="doc-menu-search-results">
        {!results.length && <li className="doc-menu-search-empty">{t('No matching commands')}</li>}
        {results.map((entry, index) => {
          const state = commandState(entry.command);
          return <li key={entry.command.id + '-' + index} id={`doc-menu-search-${index}`} role="option" aria-selected={index === active} data-index={index}
            data-active={index === active || undefined} data-disabled={state.disabled || undefined}>
            <button type="button" tabIndex={-1} disabled={state.disabled}
              onMouseEnter={() => setActive(index)} onClick={() => run(entry)}
              title={state.disabled ? state.reason : undefined}>
              <span className="doc-menu-search-icon"><DocumentCommandIcon name={entry.command.icon} /></span>
              <span className="doc-menu-search-copy">
                <strong>{t(entry.label || entry.command.label)}{state.active && <Check size={13} aria-label={t('Active')} />}</strong>
                <small>{entry.trail.map(part => t(part)).join(' › ')}</small>
              </span>
              {entry.command.shortcut && <kbd>{shortcutLabel(entry.command.shortcut)}</kbd>}
            </button>
          </li>;
        })}
      </ul>
      <footer className="doc-menu-search-foot"><span><kbd>↑</kbd><kbd>↓</kbd> {t('Navigate')}</span><span><kbd>Enter</kbd> {t('Select')}</span><span><kbd>Esc</kbd> {t('Close')}</span></footer>
    </div>
  </div>;
}

export function shortcutHelpGroups(menus) {
  const flat = flattenMenuCommands(menus).filter(entry => entry.command.shortcut);
  const groups = new Map();
  for (const entry of flat) {
    const section = entry.top || 'General';
    if (!groups.has(section)) groups.set(section, []);
    groups.get(section).push(entry);
  }
  return [...groups.entries()].map(([section, entries]) => ({ section, entries }));
}
