import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { onlineManager } from '@tanstack/react-query';
import { ChevronDown, FileCode, FolderOpen, Plus } from 'lucide-react';
import { projectSourceCopy } from '@/lib/projectSourceCopy';
import { sourceFileLimit, sourceSelectionStart, sourceSize, validSourcePath, validSourceText } from '@/services/projectSourceClient';
import ProductAction from '@/components/ui/ProductAction';
import ProductPanel from '@/components/ui/ProductPanel';
import '@/styles/project-sources.css';

const listenOnline = listener => onlineManager.subscribe(listener);
const isOnline = () => onlineManager.isOnline();
const onlineOnServer = () => true;
const lostAccess = error => [401, 403, 404].includes(error?.status);
const sameSelection = (a, b) => a.start === b.start && a.end === b.end && a.scrollTop === b.scrollTop;

function matchesCommand(view, action) {
  switch (action.operation) {
    case 'create':
    case 'write':
      return view.file?.path === action.path && view.file.text === action.text &&
        view.selectedPath === action.path && sameSelection(view.selection, action.selection);
    case 'select':
      return view.selectedPath === action.path && sameSelection(view.selection, action.selection);
    case 'remove':
      return !view.files.some(file => file.path === action.path);
    case 'reset':
      return view.baseRevision === view.headRevision && !view.changed;
    case 'rebase':
      return view.baseRevision === view.headRevision;
    default:
      return false;
  }
}

function groupedPaths(files) {
  const groups = new Map();
  for (const file of files) {
    const slash = file.path.lastIndexOf('/');
    const folder = slash < 0 ? '' : file.path.slice(0, slash);
    const entries = groups.get(folder) ?? [];
    entries.push({ path: file.path, name: file.path.slice(slash + 1) });
    groups.set(folder, entries);
  }
  return groups;
}

function SourceTree({ files, selected, disabled, onOpen }) {
  return <div className="project-source-tree">
    {[...groupedPaths(files)].map(([folder, entries]) => <div key={folder}>
      {folder && <p className="project-source-folder"><FolderOpen size={15} aria-hidden="true" />{folder}</p>}
      <ul>{entries.map(entry => <li key={entry.path}>
        <ProductAction variant="quiet" aria-current={entry.path === selected ? 'true' : undefined} aria-label={entry.path}
          disabled={disabled} onClick={() => onOpen(entry.path)}>
          <FileCode size={16} aria-hidden="true" />{entry.name}
        </ProductAction>
      </li>)}</ul>
    </div>)}
  </div>;
}

export default function ProjectSourceEditor({ id, client, head, revision, seed, refresh, locked, onState, onLatest, onDraft, locale }) {
  const t = projectSourceCopy(locale);
  const online = useSyncExternalStore(listenOnline, isOnline, onlineOnServer);
  const [view, setView] = useState(seed?.draft ?? null);
  const [phase, setPhase] = useState(seed && !seed.draft ? 'unavailable' : 'idle');
  const [buffer, setBuffer] = useState(null);
  const [pathInput, setPathInput] = useState(null);
  const [error, setError] = useState('');
  const [compare, setCompare] = useState(false);
  const field = useRef(null);
  const request = useRef(null);
  const pending = useRef(null);
  const mode = revision === null ? 'draft' : 'revision';
  const editingFile = buffer ?? view?.file;
  const selected = editingFile ?? view?.baseFile;
  const fileText = editingFile?.text ?? '';
  const detached = Boolean(view && view.baseRevision !== view.headRevision && mode === 'draft');
  const headChanged = Boolean(view && view.headRevision !== head && mode === 'draft');
  const busy = ['loading', 'saving'].includes(phase);
  const ready = Boolean(view && view.mode === mode && online && !locked && !busy);
  const blocked = !ready || Boolean(buffer) || ['retry', 'conflict'].includes(phase);
  const savedSelection = view?.selectedPath === view?.file?.path ? view?.selection ?? sourceSelectionStart : sourceSelectionStart;

  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    if (!field.current || buffer) return;
    field.current.setSelectionRange(savedSelection.start, savedSelection.end);
    field.current.scrollTop = savedSelection.scrollTop;
  }, [buffer, savedSelection, selected]);

  useEffect(() => {
    onState({
      busy, unsaved: Boolean(buffer) || phase === 'retry' || phase === 'saving',
      blocksVersion: mode !== 'draft' || !view || busy || !online || detached || headChanged ||
        Boolean(buffer) || ['conflict', 'retry', 'unavailable'].includes(phase),
      pin: mode === 'draft' && view?.changed && view.revision > 0 ? { revision: view.revision, digest: view.manifestDigest } : null,
      draft: mode === 'draft' && view ? { revision: view.revision, digest: view.manifestDigest } : null,
      headRevision: view?.headRevision,
    });
  }, [buffer, busy, detached, headChanged, mode, onState, online, phase, view]);

  const read = useCallback(async (path, discard = false) => {
    if (!online || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setPhase('loading');
    setError('');
    try {
      const next = await client.read(id, { revision, path, signal: controller.signal });
      controller.signal.throwIfAborted();
      if (discard) {
        pending.current = null;
        setBuffer(null);
      }
      setView(next);
      setCompare(false);
      setPhase('idle');
    } catch (failure) {
      if (controller.signal.aborted) return;
      if (lostAccess(failure)) setView(null);
      setPhase('unavailable');
    } finally {
      if (request.current === controller) request.current = null;
    }
  }, [client, id, online, revision]);

  const beganRead = useRef(Boolean(seed));
  useEffect(() => {
    if (beganRead.current || !online) return;
    beganRead.current = true;
    void read();
  }, [online, read]);

  const lastProject = useRef({ head, refresh });
  useEffect(() => {
    if ((lastProject.current.head === head && lastProject.current.refresh === refresh) || locked || buffer || busy) return;
    lastProject.current = { head, refresh };
    void read();
  }, [buffer, busy, head, locked, read, refresh]);

  const perform = useCallback(async (action, keepBuffer = false) => {
    if (!view || !online || request.current || locked || mode !== 'draft') return;
    const controller = new AbortController();
    request.current = controller;
    const attempt = pending.current ?? { ...action, commandId: crypto.randomUUID(),
      expectedHeadRevision: view.headRevision, expectedDraftRevision: view.revision };
    pending.current = attempt;
    setPhase('saving');
    setError('');
    try {
      const accepted = await client.command(id, attempt, controller.signal);
      const latest = await client.read(id, { signal: controller.signal });
      controller.signal.throwIfAborted();
      setView(latest);
      pending.current = null;
      if (latest.revision !== accepted.revision || latest.manifestDigest !== accepted.manifestDigest || !matchesCommand(latest, attempt)) {
        setPhase('conflict');
        return;
      }
      if (attempt.operation === 'create') setPathInput(null);
      if (!keepBuffer) setBuffer(current => {
        if (attempt.operation !== 'write' || !current) return null;
        return current.path === attempt.path && current.text === attempt.text && sameSelection(current.selection, attempt.selection) ? null : current;
      });
      setCompare(false);
      setPhase('idle');
    } catch (failure) {
      if (controller.signal.aborted) return;
      if (failure?.code === 'draft_conflict') {
        pending.current = null;
        setPhase('conflict');
        try { setView(await client.read(id, { signal: controller.signal })); }
        catch (readFailure) {
          if (lostAccess(readFailure)) setView(null);
          setPhase('unavailable');
        }
      } else if (failure?.code === 'source_path_conflict' || failure?.status === 413 || failure?.status === 400) {
        pending.current = null;
        setError(failure.code === 'source_path_conflict' ? 'This path is already in use.'
          : failure.status === 413 ? 'This draft can hold 64 files of up to 8 KiB each.' : 'Enter a file path like src/app.js.');
        setPhase(buffer ? 'invalid' : 'idle');
      } else if (lostAccess(failure)) {
        pending.current = null;
        setView(null);
        setPhase('unavailable');
      } else setPhase('retry');
    } finally {
      if (request.current === controller) request.current = null;
    }
  }, [buffer, client, id, locked, mode, online, view]);

  const save = useCallback(() => {
    if (buffer && !detached && !headChanged) void perform({ operation: 'write', ...buffer });
  }, [buffer, detached, headChanged, perform]);
  useEffect(() => {
    if (!buffer || phase !== 'idle' || !ready || detached || headChanged) return;
    const timer = window.setTimeout(save, 850);
    const hide = () => { if (document.hidden) save(); };
    document.addEventListener('visibilitychange', hide);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', hide);
    };
  }, [buffer, detached, headChanged, phase, ready, save]);

  function edit(event) {
    if (!editingFile || mode !== 'draft' || !online || locked || detached || headChanged || phase === 'loading' ||
        (phase === 'saving' && pending.current?.operation !== 'write')) return;
    const target = event.currentTarget;
    if (event.type !== 'change' && target !== document.activeElement) return;
    const text = target.value;
    if (!validSourceText(text)) { setError('This file contains unsupported characters.'); return; }
    if (sourceSize(text) > sourceFileLimit) {
      setError('This draft can hold 64 files of up to 8 KiB each.');
      return;
    }
    const selection = { start: target.selectionStart, end: target.selectionEnd, scrollTop: Math.min(1000000, Math.round(target.scrollTop)) };
    const previous = buffer ?? { text: editingFile.text, selection: savedSelection };
    if (text !== previous.text || !sameSelection(selection, previous.selection)) {
      setBuffer({ path: editingFile.path, text, selection });
      setError('');
      if (phase === 'invalid') setPhase('idle');
    }
  }

  function open(path) {
    if (blocked || selected?.path === path) return;
    if (mode === 'revision' || view.removed.some(file => file.path === path)) void read(path);
    else void perform({ operation: 'select', path, selection: sourceSelectionStart });
  }

  const status = !online ? 'Reconnect to save your source files.'
    : phase === 'unavailable' ? 'Source files could not be opened.'
    : phase === 'loading' || !view ? 'Opening source files…'
    : phase === 'retry' ? 'The file save could not be confirmed.'
    : phase === 'conflict' ? 'The file draft changed on another device.'
    : phase === 'saving' ? 'Saving file draft…'
    : headChanged ? 'The project has a newer version.'
    : detached ? 'Your source draft is based on an older project version.'
    : !buffer && view.revision > 0 ? 'File draft saved to your account' : '';

  return <ProductPanel aria-labelledby="project-source-title" className="project-source-panel">
    <header className="project-source-header">
      <div>
        <h2 id="project-source-title" className="font-semibold">{t('Source files')}</h2>
          <p className="v-muted text-sm">{t(mode === 'draft' ? 'Source draft'
            : Number.isSafeInteger(revision) ? 'Revision {number}' : 'Saved version', { number: revision })}</p>
      </div>
      {mode === 'revision' ? <ProductAction onClick={onDraft}>{t('Back to source draft')}</ProductAction> :
        <ProductAction disabled={blocked || detached || headChanged} onClick={() => setPathInput('')}>
          <Plus size={17} aria-hidden="true" />{t('New file')}
        </ProductAction>}
    </header>
    {status && <p className="v-muted mt-3 text-sm" role="status">{t(status)}</p>}
    {error && <p className="mt-3 text-sm" role="alert">{t(error)}</p>}
    {phase === 'unavailable' && <ProductAction className="mt-3" disabled={!online} onClick={() => read()}>{t('Try again')}</ProductAction>}
    {phase === 'retry' && <ProductAction className="mt-3" disabled={!ready} onClick={() => perform()}>
      {t('Try again')}
    </ProductAction>}
    {headChanged && <ProductAction className="mt-3" disabled={locked} onClick={onLatest}>{t('Review latest project version')}</ProductAction>}
    {phase === 'conflict' && !detached && <div className="project-source-actions mt-3">
      <ProductAction onClick={() => read(undefined, true)} disabled={!online || busy}>{t('Load latest')}</ProductAction>
      {buffer && <ProductAction onClick={() => perform({ operation: view.files.some(file => file.path === buffer.path) ? 'write' : 'create', ...buffer })}
        disabled={!ready || headChanged}>{t('Keep my draft')}</ProductAction>}
    </div>}
    {detached && !headChanged && <div className="project-source-actions mt-3">
      <ProductAction disabled={!ready || phase === 'retry'} onClick={() => perform({ operation: 'rebase' }, Boolean(buffer))}>{t('Keep draft changes')}</ProductAction>
      <ProductAction disabled={!ready || phase === 'retry'} onClick={() => {
        if (window.confirm(t('Replace the source draft with the saved version files?'))) void perform({ operation: 'reset' });
      }}>{t('Use saved version files')}</ProductAction>
    </div>}
    {pathInput !== null && <form className="project-source-create mt-4" onSubmit={event => {
      event.preventDefault();
      if (!validSourcePath(pathInput)) { setError('Enter a file path like src/app.js.'); return; }
      void perform({ operation: 'create', path: pathInput, text: '', selection: sourceSelectionStart });
    }}>
      <label className="text-sm" htmlFor="source-path">{t('File path')}</label>
      <input id="source-path" className="v-field" value={pathInput} maxLength={220} placeholder="src/app.js"
        onChange={event => setPathInput(event.target.value)} autoComplete="off" />
      <div className="project-source-actions">
        <ProductAction type="submit" variant="primary" disabled={blocked || !pathInput || detached || headChanged}>{t('Create file')}</ProductAction>
        <ProductAction onClick={() => setPathInput(null)} disabled={busy}>{t('Cancel')}</ProductAction>
      </div>
    </form>}
    {view && !view.files.length && !view.removed.length &&
      <p className="v-muted mt-4">{t(mode === 'draft' ? 'Add a source file to start editing.' : 'Choose a file to open.')}</p>}
    {view && (view.files.length > 0 || view.removed.length > 0) && <div className="project-source-workbench mt-4">
      <nav aria-label={t('Source files')}>
        <SourceTree files={view.files} selected={selected?.path} disabled={blocked} onOpen={open} />
        {view.removed.length > 0 && <>
          <p className="v-muted mt-3 text-sm">{t('Removed from draft')}</p>
          <SourceTree files={view.removed} selected={selected?.path} disabled={blocked} onOpen={open} />
        </>}
      </nav>
      <div className="project-source-text">
        {!selected && <p className="v-muted">{t('Choose a file to open.')}</p>}
        {selected && <>
          <label className="font-medium" htmlFor={editingFile ? 'project-source-code' : undefined}>{selected.path}</label>
          {editingFile && <textarea id="project-source-code" ref={field} className="project-source-code v-field" aria-label={t('Code in {path}', { path: editingFile.path })}
            readOnly={mode === 'revision' || locked || !online || detached || headChanged || phase === 'loading' ||
              (phase === 'saving' && pending.current?.operation !== 'write')}
            value={fileText} rows={10} spellCheck={false}
            onChange={edit} onSelect={edit} onScroll={edit} onBlur={buffer && phase === 'idle' ? save : undefined} />}
          {mode === 'draft' && <div className="project-source-actions">
            {editingFile && <ProductAction variant="primary" disabled={!ready || !buffer || detached || headChanged || phase !== 'idle'} onClick={save}>{t('Save file draft')}</ProductAction>}
            {editingFile && <ProductAction variant="quiet" disabled={phase === 'conflict'} aria-expanded={compare} onClick={() => setCompare(value => !value)}>
              <ChevronDown size={16} aria-hidden="true" />{t(compare ? 'Hide comparison' : 'Compare with saved version')}
            </ProductAction>}
            {editingFile ? <ProductAction variant="quiet" disabled={blocked || detached || headChanged} onClick={() => {
              if (window.confirm(t('Remove {path} from the source draft?', { path: editingFile.path })))
                void perform({ operation: 'remove', path: editingFile.path });
            }}>{t('Remove file')}</ProductAction> :
              <ProductAction disabled={blocked || detached || headChanged} onClick={() => perform({
                operation: 'create', path: view.baseFile.path, text: view.baseFile.text, selection: sourceSelectionStart,
              })}>{t('Restore file to draft')}</ProductAction>}
          </div>}
          {mode === 'draft' && phase !== 'conflict' && (compare || !editingFile) && <div className="project-source-comparison mt-4">
            <h3 className="text-sm font-medium">{t('Saved version')}</h3>
            {view.baseFile ? <pre>{view.baseFile.text}</pre> : <p className="v-muted text-sm">{t('This file was added in the draft.')}</p>}
          </div>}
        </>}
      </div>
    </div>}
    {mode === 'draft' && view?.changed && !detached && <p className="v-muted mt-3 text-sm">{t('Save a project version to commit the file changes.')}</p>}
  </ProductPanel>;
}
