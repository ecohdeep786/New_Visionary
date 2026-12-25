import { useEffect, useState } from 'react';
import {
  AlignJustify, Check, ChevronDown, Highlighter, Image as ImageIcon, MessageSquarePlus, Minus, Plus, Search, Type,
} from 'lucide-react';
import { EditorToolbar, EditorToolGroup } from '@/components/dashboard/EditorToolPanel';
import { DocumentCommandIcon } from '@/components/dashboard/DocumentMenuBar';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { DOCUMENT_ZOOMS, commandState, runCommand, shortcutLabel } from '@/lib/documentCommands';
import { DOC_FONTS, PARAGRAPH_STYLES } from '@/lib/documentFormat';

const COLOR_ROWS = [
  ['#000000', '#434343', '#666666', '#999999', '#b7b7b7', '#cccccc', '#d9d9d9', '#efefef', '#f3f3f3', '#ffffff'],
  ['#980000', '#ff0000', '#ff9900', '#ffff00', '#00ff00', '#00ffff', '#4a86e8', '#0000ff', '#9900ff', '#ff00ff'],
  ['#e6b8af', '#f4cccc', '#fce5cd', '#fff2cc', '#d9ead3', '#d0e0e3', '#c9daf8', '#cfe2f3', '#d9d2e9', '#ead1dc'],
  ['#dd7e6b', '#ea9999', '#f9cb9c', '#ffe599', '#b6d7a8', '#a2c4c9', '#a4c2f4', '#9fc5e8', '#b4a7d6', '#d5a6bd'],
  ['#cc4125', '#e06666', '#f6b26b', '#ffd966', '#93c47d', '#76a5af', '#6d9eeb', '#6fa8dc', '#8e7cc3', '#c27ba0'],
  ['#a61c00', '#cc0000', '#e69138', '#f1c232', '#6aa84f', '#45818e', '#3c78d8', '#3d85c6', '#674ea7', '#a64d79'],
  ['#85200c', '#990000', '#b45f06', '#bf9000', '#38761d', '#134f5c', '#1155cc', '#0b5394', '#351c75', '#741b47'],
  ['#5b0f00', '#660000', '#783f04', '#7f6000', '#274e13', '#0c343d', '#1c4587', '#073763', '#20124d', '#4c1130'],
];
const ALIGN_MENU = [['format.align.left', 'Left'], ['format.align.center', 'Center'], ['format.align.right', 'Right'], ['format.align.justify', 'Justify']];
const ALIGN_ICONS = { left: 'AlignLeft', center: 'AlignCenter', right: 'AlignRight', justify: 'AlignJustify' };
const LINE_SPACING_MENU = ['format.lineSpacing.1', 'format.lineSpacing.1.15', 'format.lineSpacing.1.5', 'format.lineSpacing.2'];
const PARAGRAPH_SPACING_MENU = ['format.spaceBeforeAdd', 'format.spaceBeforeRemove', 'format.spaceAfterAdd', 'format.spaceAfterRemove'];
// Google Docs toolbar order for the three split list controls.
const LIST_CONTROLS = [['checklist', 'Checklist', 'Checklist menu'], ['bullets', 'Bulleted list', 'Bulleted list menu'], ['numbers', 'Numbered list', 'Numbered list menu']];
const LIST_OPTIONS = ['format.list.bullets', 'format.list.numbers', 'format.list.checklist'];

function ColorMenu({ label, value, icon: Icon, disabled, onPick, allowNone = false, t }) {
  const [open, setOpen] = useState(false);
  function choose(color) { onPick(color); setOpen(false); }
  return <DropdownMenu open={open} onOpenChange={setOpen}>
    <DropdownMenuTrigger asChild>
      <button type="button" className="apps-tool doc-tool doc-color-menu-trigger" disabled={disabled} aria-label={label} title={label} onMouseDown={event => event.preventDefault()}>
        <span className="doc-color-menu-glyph" aria-hidden="true"><Icon size={16} /><i style={{ background: value }} /></span>
        <ChevronDown size={11} aria-hidden="true" />
      </button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="start" sideOffset={6} className="doc-color-palette-menu">
      <div className="doc-color-palette" role="group" aria-label={label}>
        {COLOR_ROWS.map((row, rowIndex) => <div key={rowIndex} className="doc-color-row">
          {row.map(color => <button key={color} type="button" className="doc-color-swatch" style={{ background: color }} title={color} aria-label={`${label} ${color}`}
            aria-pressed={String(value || '').toLowerCase() === color} onMouseDown={event => event.preventDefault()} onClick={() => choose(color)} />)}
        </div>)}
      </div>
      <div className="doc-color-custom">
        <label>
          <input type="color" value={value || '#000000'} aria-label={t('Custom colour')} onChange={event => choose(event.target.value)} />
          <span>{t('Custom colour')}</span>
        </label>
        {allowNone && <button type="button" onClick={() => choose('#ffffff')}>{t('No highlight')}</button>}
      </div>
    </DropdownMenuContent>
  </DropdownMenu>;
}

function FontSizeControl({ value, disabled, onCommit, t }) {
  const toPt = px => Math.max(6, Math.round((Number(px) || 15) * 0.75));
  const [draft, setDraft] = useState(String(toPt(value)));
  useEffect(() => { setDraft(String(toPt(value))); }, [value]);
  function commit(next = null) {
    const pt = Math.max(6, Math.min(108, Math.round(Number(next ?? draft) || 0)));
    if (!pt) { setDraft(String(toPt(value))); return; }
    onCommit(pt);
    setDraft(String(pt));
  }
  return <span className="doc-font-size" data-disabled={disabled || undefined}>
    <button type="button" className="doc-font-step" disabled={disabled || !value || toPt(value) <= 6} aria-label={t('Decrease font size')} title={t('Decrease font size')} onClick={() => commit(toPt(value) - 1)}><Minus size={12} aria-hidden="true" /></button>
    <input type="number" inputMode="numeric" min={6} max={108} aria-label={t('Font size')} value={draft} disabled={disabled}
      onChange={event => setDraft(event.target.value)} onBlur={() => commit()}
      onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); commit(); event.currentTarget.blur(); } if (event.key === 'Escape') { setDraft(String(toPt(value))); event.currentTarget.blur(); } }} />
    <button type="button" className="doc-font-step" disabled={disabled || !value || toPt(value) >= 108} aria-label={t('Increase font size')} title={t('Increase font size')} onClick={() => commit(toPt(value) + 1)}><Plus size={12} aria-hidden="true" /></button>
  </span>;
}

export default function DocumentToolbar({ registry, ctx, t, onOpenMenuSearch = null }) {
  const command = id => registry.get(id);
  const state = id => commandState(command(id) || { isAvailable: () => false, isActive: () => false, isDisabled: () => true, disabledReason: () => '' });
  const run = (id, ...args) => runCommand(registry, id, ...args);
  function toolTitle(item, status, label) {
    return status.disabled ? `${t(label || item.label)} — ${status.reason}` : `${t(label || item.label)}${item.shortcut ? ' (' + shortcutLabel(item.shortcut) + ')' : ''}`;
  }
  function ToolButton({ id, icon: IconOverride, label, className = '', showLabel = false }) {
    const item = command(id);
    if (!item) return null;
    const status = commandState(item);
    if (!status.available) return null;
    const Icon = IconOverride || (() => <DocumentCommandIcon name={item.icon} />);
    return <button type="button" className={`apps-tool doc-tool ${className}`} data-command={id} disabled={status.disabled} title={toolTitle(item, status, label)}
      aria-label={t(label || item.label)} aria-pressed={item.toggle ? status.active : undefined}
      onMouseDown={event => event.preventDefault()} onClick={() => run(id)}>
      <Icon size={17} aria-hidden="true" />{showLabel && <span>{t(label || item.label)}</span>}
    </button>;
  }
  function menuItem(id, label = null) {
    const item = command(id);
    if (!item) return null;
    const status = commandState(item);
    if (!status.available) return null;
    return <DropdownMenuItem key={id} disabled={status.disabled} onSelect={() => run(id)}>
      <span className="doc-toolbar-menu-icon" aria-hidden="true">{status.active && item.toggle ? <Check size={15} /> : <DocumentCommandIcon name={item.icon} />}</span>
      <span>{t(label || item.label)}</span>
    </DropdownMenuItem>;
  }
  const modeLabels = { editing: t('Editing'), suggesting: t('Suggesting'), commenting: t('Commenting'), viewing: t('Viewing') };
  const alignIcon = ALIGN_ICONS[ctx.activeBlock?.align || 'left'] || 'AlignLeft';
  return <EditorToolbar className="doc-toolbar doc-google-toolbar" label={t('Document tools')}>
    <button type="button" className="doc-menu-search-trigger doc-toolbar-menus" onClick={() => onOpenMenuSearch?.()} title={t('Search the menus')} aria-label={t('Menus')}>
      <Search size={16} aria-hidden="true" /><span>{t('Menus')}</span>
    </button>
    <EditorToolGroup label={t('History and print')}>
      <ToolButton id="edit.undo" />
      <ToolButton id="edit.redo" />
      <ToolButton id="file.print" />
      <ToolButton id="tools.spellcheck" label="Spelling and grammar check" />
      <ToolButton id="edit.paintFormat" />
    </EditorToolGroup>
    <EditorToolGroup label={t('Zoom and styles')} className="doc-toolbar-primary">
      <label className="doc-toolbar-select doc-zoom-select">
        <span className="sr-only">{t('Zoom')}</span>
        <select aria-label={t('Zoom')} title={t('Zoom')} value={ctx.zoom} onChange={event => run('view.zoom.' + event.target.value)}>
          {DOCUMENT_ZOOMS.map(zoom => <option key={zoom} value={zoom}>{zoom}%</option>)}
        </select>
      </label>
      <label className="doc-toolbar-select doc-style-select">
        <span className="sr-only">{t('Styles')}</span>
        <select aria-label={t('Styles')} title={t('Styles')} value={ctx.activeStyle || 'normal'} disabled={state('format.style.normal').disabled}
          onChange={event => run('format.style.' + event.target.value)}>
          {PARAGRAPH_STYLES.map(([id, label]) => <option key={id} value={id}>{t(label)}</option>)}
        </select>
      </label>
      <label className="doc-toolbar-select doc-font-select">
        <span className="sr-only">{t('Font')}</span>
        <select aria-label={t('Font')} title={t('Font')} value={ctx.fontFamily || ''} disabled={state('format.fontFamily').disabled}
          onChange={event => run('format.fontFamily', event.target.value)}>
          {DOC_FONTS.map(([value, label]) => <option key={value} value={value}>{value || t(label)}</option>)}
        </select>
      </label>
      <FontSizeControl value={ctx.fontSize || 15} disabled={state('format.fontSize').disabled} onCommit={pt => run('format.fontSize', Math.max(8, Math.min(144, Math.round(pt / 0.75))))} t={t} />
    </EditorToolGroup>
    <EditorToolGroup label={t('Text formatting')}>
      <ToolButton id="format.bold" />
      <ToolButton id="format.italic" />
      <ToolButton id="format.underline" />
      <ColorMenu label={t('Text colour')} value={ctx.textColor || '#1f1f1f'} icon={Type} disabled={state('format.textColor').disabled} onPick={color => run('format.textColor', color)} t={t} />
      <ColorMenu label={t('Highlight colour')} value={ctx.highlightColor || '#fff176'} icon={Highlighter} disabled={state('format.highlightColor').disabled} onPick={color => run('format.highlightColor', color)} allowNone t={t} />
      <ToolButton id="insert.link" />
      <ToolButton id="insert.comment" icon={MessageSquarePlus} />
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" className="apps-tool doc-tool" aria-label={t('Insert image')} title={t('Insert image')} disabled={state('insert.imageFiles').disabled} onMouseDown={event => event.preventDefault()}><ImageIcon size={17} aria-hidden="true" /></button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" sideOffset={6} className="files-action-menu doc-toolbar-menu">
          {['insert.imageUpload', 'insert.imageFiles', 'insert.imageUrl'].map(id => <DropdownMenuItem key={id} disabled={state(id).disabled} onSelect={() => run(id)}><DocumentCommandIcon name={command(id)?.icon} />{t(command(id)?.label || '')}</DropdownMenuItem>)}
        </DropdownMenuContent>
      </DropdownMenu>
    </EditorToolGroup>
    <EditorToolGroup label={t('Paragraph formatting')}>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" className="apps-tool doc-tool doc-tool-caret" aria-label={t('Align and indent')} title={t('Align and indent')} disabled={state('format.align.left').disabled} onMouseDown={event => event.preventDefault()}>
            <DocumentCommandIcon name={alignIcon} /><ChevronDown size={11} aria-hidden="true" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" sideOffset={6} className="files-action-menu doc-toolbar-menu">
          {ALIGN_MENU.map(([id, label]) => menuItem(id, label))}
          <DropdownMenuSeparator />
          {['format.indentOptions', 'format.outdent', 'format.indent'].map(id => menuItem(id))}
        </DropdownMenuContent>
      </DropdownMenu>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" className="apps-tool doc-tool doc-tool-caret" aria-label={t('Line & paragraph spacing')} title={t('Line & paragraph spacing')} disabled={state('format.lineSpacing.1').disabled} onMouseDown={event => event.preventDefault()}>
            <AlignJustify size={17} aria-hidden="true" /><ChevronDown size={11} aria-hidden="true" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" sideOffset={6} className="files-action-menu doc-toolbar-menu">
          {LINE_SPACING_MENU.map(id => menuItem(id))}
          <DropdownMenuSeparator />
          {menuItem('format.customSpacing')}
          <DropdownMenuSeparator />
          {PARAGRAPH_SPACING_MENU.map(id => menuItem(id))}
        </DropdownMenuContent>
      </DropdownMenu>
    </EditorToolGroup>
    <EditorToolGroup label={t('Lists')}>
      {LIST_CONTROLS.map(([kind, label, optionsKey]) => {
        const id = 'format.list.' + kind;
        const item = command(id);
        if (!item) return null;
        const status = commandState(item);
        if (!status.available) return null;
        const optionsLabel = t(optionsKey);
        return <span key={id} className="doc-toolbar-split">
          <button type="button" className="apps-tool doc-tool doc-split-main" data-command={id} disabled={status.disabled} title={toolTitle(item, status, label)}
            aria-label={t(label)} aria-pressed={status.active} onMouseDown={event => event.preventDefault()} onClick={() => run(id)}>
            <DocumentCommandIcon name={item.icon} />
          </button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" className="doc-split-arrow" disabled={status.disabled} aria-label={optionsLabel} title={optionsLabel} onMouseDown={event => event.preventDefault()}><ChevronDown size={11} aria-hidden="true" /></button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" sideOffset={6} className="files-action-menu doc-toolbar-menu">
              {LIST_OPTIONS.map(optionId => menuItem(optionId))}
              <DropdownMenuSeparator />
              {menuItem('format.list.restart')}
            </DropdownMenuContent>
          </DropdownMenu>
        </span>;
      })}
    </EditorToolGroup>
    <EditorToolGroup label={t('Indentation and formatting')}>
      <ToolButton id="format.outdent" />
      <ToolButton id="format.indent" />
      <ToolButton id="format.clear" />
    </EditorToolGroup>
    <EditorToolGroup label={t('Document actions')} className="doc-toolbar-end">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" className="doc-mode-button" data-mode={ctx.mode} aria-label={ctx.modeLabel + ', ' + t('Editing mode')}>{modeLabels[ctx.mode] || ctx.modeLabel}<ChevronDown size={13} aria-hidden="true" /></button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" sideOffset={6} className="files-action-menu doc-toolbar-menu">
          <DropdownMenuLabel className="files-action-menu-label">{t('Editing mode')}</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={ctx.mode} onValueChange={value => { if (state('view.mode.' + value).disabled) return; run('view.mode.' + value); }}>
            {['editing', 'suggesting', 'commenting', 'viewing'].map(value => state('view.mode.' + value).available && <DropdownMenuRadioItem key={value} value={value} className="files-filter-item" disabled={state('view.mode.' + value).disabled}>{modeLabels[value]}</DropdownMenuRadioItem>)}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <ToolButton id="view.collapseMenus" />
    </EditorToolGroup>
  </EditorToolbar>;
}
