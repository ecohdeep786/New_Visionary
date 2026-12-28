import { sheetSourcePath } from '@/lib/sheetFormat';
import { useEffect, useRef, useState } from 'react';
import { BookOpen, Braces, ChartColumn, ExternalLink, Plus, X } from 'lucide-react';
import {
  documentFields, fieldLimits, inTextCitation, referenceText, referenceTitle, sourceStyles, sourceTypes, validSource,
} from '@/lib/documentFields';

const names = { citations: 'Citations', variables: 'Variables', linked: 'Linked objects' };
const labels = {
  title: 'Title', author: 'Last name or organization', given: 'First name', container: 'Publication',
  publisher: 'Publisher', year: 'Year', pages: 'Pages', url: 'URL',
};
const limit = 100;

function FieldForm({ t, variable, initial, rows, onCancel, onSave }) {
  const [draft, setDraft] = useState(initial);
  const [error, setError] = useState('');
  const update = (key, value) => { setDraft({ ...draft, [key]: value }); setError(''); };
  function submit(event) {
    event.preventDefault();
    const row = Object.fromEntries(Object.entries(draft).filter(([,v]) => typeof v === 'string').map(([k,v]) => [k, v.trim()]));
    if (variable) {
      if (!row.name || !row.value) return setError(t('Enter a name and value.'));
      if (rows.some(item => item.id !== row.id && item.name.toLowerCase() === row.name.toLowerCase())) return setError(t('Choose a different name.'));
    } else if (!validSource(row)) return setError(t('Check the title, year and URL.'));
    onSave({ ...row, id: row.id || crypto.randomUUID() });
  }
  return <form onSubmit={submit} className="doc-field-form">
    {!variable && <label>{t('Source type')}<select value={draft.kind} onChange={e => update('kind', e.target.value)}>
      {sourceTypes.map(type => <option key={type} value={type}>{t(type)}</option>)}
    </select></label>}
    {Object.entries(variable ? { name: 'Name', value: 'Value' } : labels).map(([key,label], index) => <label key={key}>
      {t(label)}
      <input autoFocus={index === 0} required={variable || key === 'title'} type={key === 'url' ? 'url' : 'text'}
        inputMode={key === 'year' ? 'numeric' : undefined} maxLength={variable ? key === 'name' ? 64 : 240 : fieldLimits[key]}
        value={draft[key] || ''} onChange={e => update(key, e.target.value)} />
    </label>)}
    {error && <p role="alert">{error}</p>}
    <div className="doc-field-actions">
      <button type="button" onClick={onCancel}>{t('Cancel')}</button>
      <button type="submit" className="doc-field-primary">{t('Save')}</button>
    </div>
  </form>;
}

function LinkedObjects({ t, blocks, editable, refresh, updating, jump, onLink }) {
  const charts = blocks.filter(block => block.type === 'chart' && block.sourceSheetId);
  return <>
    <p>{t('Charts linked to Sheets in this tab.')}</p>
    {!charts.length && (editable
      ? <button type="button" onClick={onLink}>{t('From Sheets')}</button>
      : <p>{t('No linked objects')}</p>)}
    {charts.map(block => <article key={block.id}>
      <h3><ChartColumn size={17} aria-hidden="true" />{block.title || t('Chart')}</h3>
      <p>{[block.sourceTitle, block.sourceRange].filter(Boolean).join(' · ')}</p>
      {block.sourceError && <p role="alert">{block.sourceError}</p>}
      <div className="doc-field-actions">
        <button type="button" onClick={() => jump(block.id)}>{t('Show in document')}</button>
        {editable && <button type="button" disabled={Boolean(updating)} onClick={() => refresh(block.id)}>
          {updating === block.id ? t('Updating…') : t('Refresh')}
        </button>}
        <a href={sheetSourcePath(block)} target="_blank" rel="noopener noreferrer">
          {t('Open in Sheets')}<ExternalLink size={14} aria-hidden="true" />
        </a>
      </div>
    </article>)}
  </>;
}

export default function DocumentToolsPanel({ kind, content, editable, onChange, onInsert, onReferences, onClose, t, ...links }) {
  const title = useRef(null);
  const [draft, setDraft] = useState(null);
  const [pages, setPages] = useState({});
  const [announcement, announce] = useState('');
  const data = documentFields(content);
  const variable = kind === 'variables';
  const key = variable ? 'variables' : 'sources';
  const rows = data[key];
  const Icon = variable ? Braces : BookOpen;
  useEffect(() => { title.current?.focus({ preventScroll: true }); }, []);
  function save(row) {
    if (!editable) return;
    const exists = rows.some(item => item.id === row.id);
    if (!exists && (draft.id || rows.length >= limit)) return;
    onChange({ ...data, [key]: exists ? rows.map(item => item.id === row.id ? row : item) : [...rows, row] });
    setDraft(null);
    title.current?.focus();
    announce(t('Saved'));
  }
  function cite(row) {
    const locator = (pages[row.id] || '').trim();
    const run = variable ? { fieldKey: 'v:' + row.id, text: row.value } :
      { fieldKey: 'c:' + row.id + ':' + locator, text: inTextCitation(row, data.style, locator) };
    onInsert(run);
    announce(t('Inserted'));
  }
  return <aside className="apps-side-panel doc-field-panel" aria-label={t(names[kind])}
    onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); if (draft) { setDraft(null); title.current?.focus(); } else onClose(); } }}>
    <header><h2 ref={title} tabIndex={-1}>{t(names[kind])}</h2>
      <button type="button" className="doc-field-close" aria-label={t('Close')} onClick={onClose}><X size={18} /></button>
    </header>
    <div className="doc-field-body">
      {kind === 'linked' ? <LinkedObjects {...links} editable={editable} t={t} /> :
        draft && editable ? <FieldForm {...{ t, variable, rows }} initial={draft} onSave={save} onCancel={() => { setDraft(null); title.current?.focus(); }} /> : <>
          {!variable && <label>{t('Citation style')}<select value={data.style} disabled={!editable} onChange={e => onChange({ ...data, style: e.target.value })}>
            {sourceStyles.map(style => <option key={style} value={style}>{style === 'Chicago' ? 'Chicago (author–date)' : style}</option>)}
          </select></label>}
          <p>{variable ? t('Change a value once to update it throughout this document.') : t('Add your sources, then cite them where you write.')}</p>
          {editable && <button type="button" className="doc-field-primary" disabled={rows.length >= limit}
            onClick={() => setDraft(variable ? { name: '', value: '' } : { kind: 'Book', title: '' })}>
            <Plus size={16} aria-hidden="true" />{variable ? t('Add variable') : t('Add source')}
          </button>}
          {!editable && !rows.length && <p>{t('No items yet')}</p>}
          {rows.map(row => <article key={row.id}>
            <h3><Icon size={16} aria-hidden="true" /><bdi>{variable ? row.name : row.title}</bdi></h3>
            <p dir="auto">{variable ? row.value : referenceText(row, data.style)}</p>
            {editable && <>
              {!variable && <label>{t('Page or range (optional)')}
                <input maxLength={24} value={pages[row.id] || ''} onChange={e => setPages({ ...pages, [row.id]: e.target.value.replace(/:/g, '') })} />
              </label>}
              <div className="doc-field-actions">
                <button type="button" onClick={() => cite(row)}>{variable ? t('Insert') : t('Cite')}</button>
                <button type="button" onClick={() => setDraft(row)}>{t('Edit')}</button>
                <button type="button" onClick={() => {
                  onChange({ ...data, [key]: rows.filter(item => item.id !== row.id) });
                  announce(t('Removed. Inserted text stays in the document.'));
                }}>{t('Remove')}</button>
              </div>
            </>}
          </article>)}
          {!variable && editable && rows.length > 0 && <button type="button" className="doc-field-primary"
            onClick={() => { onReferences(t(referenceTitle[data.style])); announce(t('Bibliography updated')); }}>
            {links.blocks.some(block => block.generatedReference) ? t('Update bibliography') : t('Insert bibliography')}
          </button>}
        </>}
      <span role="status" className="sr-only">{announcement}</span>
    </div>
  </aside>;
}
