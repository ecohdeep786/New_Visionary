import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Copy, FileText, LockKeyhole, Upload } from 'lucide-react';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import ProductAction from '@/components/ui/ProductAction';
import { SearchField } from '@/components/ui/WorkspaceFeedback';
import { dateLocale } from '@/lib/datetime';
import { assignmentSources } from '@/lib/filePickerSources';
import { assignmentFileAllowed, assignmentOriginalAllowed, confirmAssignmentFile, readAssignmentFile, validNote } from '@/services/assignmentMaterials';
import { createWorkspaceFilesClient } from '@/services/workspaceFilesClient';
import AssignmentFileAccess from './AssignmentFileAccess';
import ClassroomDocumentImport from './ClassroomDocumentImport';
import { localDocumentAccount } from '@/services/classroomDocumentCopy';
import { documentCopyText } from '@/lib/classroomDocumentCopyText';
import { computerWorkspace } from '@/lib/workspaceProvider';

export default function AssignmentFilePicker({ scope, assignmentId, items, heading, disabled, onAttach, onImport, onCancel, t, audience }) {
  const { personId, workspaceId, locale } = scope;
  const client = useMemo(() => createWorkspaceFilesClient({
    workspaceId, getAccountId: () => firebaseAuth.currentProfile()?.id === personId ? personId : null,
  }), [personId, workspaceId]);
  const [documents, setDocuments] = useState(false);
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [selection, setSelection] = useState(null);
  const selected = selection?.file;
  const [label, setLabel] = useState('');
  const [copy, setCopy] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const title = useRef(null);
  const request = useRef(null);
  const reviewing = !!selected;
  const duplicateId = useId();
  const duplicate = reviewing && items.some(item => item.content === (copy?.content ?? selected.id));
  useEffect(() => {
    const timer = setTimeout(() => setSearch(query.trim()), 240);
    return () => clearTimeout(timer);
  }, [query]);
  useEffect(() => {
    title.current?.focus();
  }, [reviewing, !!copy]);
  useEffect(() => {
    if (disabled) setBusy(false);
    return () => { request.current?.abort(); request.current = null; };
  }, [disabled]);

  // Search all folders of this workspace. Drop the list when the dialog closes.
  const list = useInfiniteQuery({
    queryKey: ['account', personId, 'assignment-files', workspaceId, search],
    enabled: !disabled && !reviewing && !documents && search === query.trim(),
    initialPageParam: null, retry: false, gcTime: 0, refetchOnWindowFocus: false,
    queryFn: ({ signal, pageParam }) => client.list({
      view: 'home', type: 'file', owner: 'me', sort: 'updated', q: search, after: pageParam,
    }, signal),
    getNextPageParam: page => page.nextCursor || undefined,
  });
  const loading = list.isPending || search !== query.trim();
  const { mode: source, files } = assignmentSources(list.isSuccess ? list.data.pages : null, scope);
  const deviceOnly = source === 'device';
  const copyOnly = source === 'copy';
  const canChooseDocument = copyOnly && list.data?.pages.every(page => page.workspaceApps === true) &&
    localDocumentAccount(scope, firebaseAuth.currentProfile(), computerWorkspace());
  const updated = useMemo(() => new Intl.DateTimeFormat(dateLocale(locale), { dateStyle: 'medium' }), [locale]);
  const bytes = useMemo(() => new Intl.NumberFormat(dateLocale(locale), { style: 'unit', unit: 'byte', unitDisplay: 'long' }), [locale]);
  const unavailable = t('This file changed or is unavailable. Choose another file or try again.');
  async function choose(mode, file = selected) {
    if (disabled || (mode !== 'review' && duplicate) || !file || request.current) return;
    if (mode === 'original' && (selection?.source !== 'original' || source !== 'original')) return;
    const controller = new AbortController();
    const { signal } = controller;
    request.current = controller;
    setBusy(true); setError('');
    try {
      if (mode === 'original') {
        const confirmed = await confirmAssignmentFile(client, selected, scope, signal, assignmentOriginalAllowed);
        if (!signal.aborted) setError(confirmed
          ? onAttach({ kind: 'file', title: label.trim(), content: selected.id }) : unavailable);
      } else if (copy) {
        const confirmed = await confirmAssignmentFile(client, selected, scope, signal);
        if (!signal.aborted) setError(confirmed
          ? onAttach({ kind: 'note', title: copy.title.trim(), content: copy.content }) : unavailable);
      } else {
        const value = await readAssignmentFile(client, file, scope, signal);
        if (signal.aborted) return;
        if (value) {
          setSelection({ file, source });
          setCopy(value);
        } else setError(t('The file changed or could not be read. Choose a UTF-8 text file up to 12 KB.'));
      }
    } catch {
      if (!signal.aborted) setError(unavailable);
    } finally {
      if (!signal.aborted) { request.current = null; setBusy(false); }
    }
  }
  function edit(change) {
    setError('');
    setCopy({ ...copy, ...change });
  }
  if (documents && canChooseDocument) return <ClassroomDocumentImport scope={scope} assignmentId={assignmentId} heading={heading}
    disabled={disabled} onAttach={onAttach} onCancel={onCancel} onBack={() => setDocuments(false)} t={t} />;
  return <div className="v-materials v-assignment-files">
    <div className="v-assignment-file-heading">
      {reviewing && <ProductAction variant="quiet" aria-label={t('Back')} title={t('Back')} disabled={busy} onClick={() => {
        if (!copy || selection.source === 'copy') { setSelection(null); setLabel(''); }
        setCopy(null);
        setError('');
      }}><ChevronLeft size={20} aria-hidden="true" /></ProductAction>}
      <h2 id={heading} ref={title} tabIndex={-1}>{copy ? t('Review copy') : selected ? t('Attach a file') : t('Choose from Visionary File')}</h2>
    </div>
    {copy ? <>
      <p className="v-muted">{t('Students see this copy when you publish. The original file and its sharing settings stay the same.')}</p>
      <label>{t('Document title')}
        <input className="v-field" maxLength={100} dir="auto" readOnly={busy || disabled}
          value={copy.title} onChange={event => edit({ title: event.target.value })} />
      </label>
      <label>{t('Document text')}
        <textarea className="v-field" rows={6} maxLength={12000} dir="auto" readOnly={busy || disabled}
          aria-describedby={duplicate ? duplicateId : undefined}
          value={copy.content} onChange={event => edit({ content: event.target.value })} />
      </label>
      {copy.content && !validNote(copy.content) && <p role="alert">{t('Enter up to 12 KB of plain text.')}</p>}
    </> : selected ? <>
      <div className="v-original-name">
        <LockKeyhole size={18} aria-hidden="true" /><strong dir="auto">{selected.name}</strong>
      </div>
      <label>{t('Label for students')}
        <input className="v-field" maxLength={100} dir="auto" readOnly={busy || disabled}
          aria-describedby={duplicate ? duplicateId : undefined} placeholder={t('e.g. Practice worksheet')}
          value={label} onChange={event => { setError(''); setLabel(event.target.value); }} />
      </label>
      <p className="v-muted">{t('Everyone assigned sees the label. Only students with access can open the latest version. Attaching keeps permissions unchanged.')}</p>
      {!disabled && <AssignmentFileAccess {...audience} fileId={selected.id} t={t} />}
      {assignmentFileAllowed(selected, scope) && <div className="v-assignment-copy-option">
        <ProductAction variant="quiet" disabled={busy || disabled} onClick={() => choose('review')}>
          <Copy size={16} aria-hidden="true" />{t('Review copy')}
        </ProductAction>
        <span className="v-muted">{t('Make a separate text copy for everyone assigned.')}</span>
      </div>}
    </> : <>
      {!disabled && source !== 'pending' && <p className="v-muted" role="status">{deviceOnly
        ? t('Files saved on this computer cannot be linked to an assignment. Import a text file from your device to attach a copy.')
        : canChooseDocument && assignmentId ? documentCopyText(locale, t)('Share a live tab from Documents or attach a text copy.')
        : copyOnly ? t('Originals stay on this computer. Choose a text file to review a copy for your students.')
          : t('Choose an original you uploaded to this workspace.')}</p>}
      {!disabled && (deviceOnly || copyOnly) && <div className="v-classroom-actions v-material-device">
        {canChooseDocument && <ProductAction disabled={busy} onClick={() => setDocuments(true)}>
          <FileText size={17} aria-hidden="true" />{documentCopyText(locale, t)('Add from Documents')}
        </ProductAction>}
        <ProductAction disabled={busy} onClick={onImport}><Upload size={17} aria-hidden="true" />{t('Import text file')}</ProductAction>
        <span className="v-muted">TXT, MD, CSV · 12 KB</span>
      </div>}
      {!deviceOnly && <SearchField label={t('Search uploads')} clearLabel={t('Clear search')} value={query}
        onValueChange={value => { setError(''); setQuery(value); }} inputProps={{ maxLength: 100, disabled: busy || disabled }} />}
      {!disabled && !deviceOnly && (loading ? <p role="status" className="v-muted">{t('Loading files…')}</p> :
        list.isError ? <div className="v-classroom-actions">
          <p role="alert">{t('Files could not be loaded. You can also import a text file from your device.')}</p>
          <ProductAction busy={list.isFetching} onClick={() => list.refetch()}>{t('Try again')}</ProductAction>
        </div> : <>
          {files.length > 0 ? <ul className="v-assignment-file-list">
            {files.map(file => <li key={file.id}>
              <button type="button" className="v-material-row" disabled={busy} onClick={() => {
                setError('');
                if (copyOnly) void choose('review', file);
                else setSelection({ file, source });
              }}>
                <span className="v-material-icon"><FileText size={19} aria-hidden="true" /></span>
                <span className="v-material-detail"><strong dir="auto">{file.name}</strong>
                  <span>{copyOnly && t('Review copy') + ' · '}{Number.isFinite(Date.parse(file.updatedAt)) && updated.format(new Date(file.updatedAt)) + ' · '}{bytes.format(file.sizeBytes)}</span>
                </span>
                <ChevronRight size={17} aria-hidden="true" />
              </button>
            </li>)}
          </ul> : <p role="status" className="v-muted">{list.hasNextPage ? t('Load more files to see other uploads.') : search ? t('No matching files.') :
            t('No eligible uploads yet. Import a text file from your device or create a new document.')}</p>}
          {list.hasNextPage && <ProductAction variant="quiet" disabled={busy} busy={list.isFetchingNextPage}
            onClick={() => list.fetchNextPage()}>{t('Load more files')}</ProductAction>}
        </>)}
    </>}
    {duplicate && <p id={duplicateId} role="status">{t('Already attached.')}</p>}
    {busy && !copy && <p role="status" className="v-muted">{t('Checking file…')}</p>}
    {disabled && <p role="alert">{t('Reconnect to choose a file.')}</p>}
    {error && <p role="alert">{error}</p>}
    <div className="v-classroom-actions v-material-actions">
      <ProductAction onClick={onCancel}>{t('Cancel')}</ProductAction>
      {copy ? <ProductAction variant="primary" busy={busy} disabled={disabled || duplicate || !copy.title.trim() || !validNote(copy.content)}
        onClick={() => choose('copy')}>{t('Attach copy')}</ProductAction> :
        selected && <ProductAction variant="primary" busy={busy} disabled={disabled || duplicate || !label.trim()}
          onClick={() => choose('original')}>{t('Attach original')}</ProductAction>}
    </div>
  </div>;
}
