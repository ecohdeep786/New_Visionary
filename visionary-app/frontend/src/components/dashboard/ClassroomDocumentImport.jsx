import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, FileText } from 'lucide-react';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import ProductAction from '@/components/ui/ProductAction';
import { SearchField } from '@/components/ui/WorkspaceFeedback';
import { dateLocale } from '@/lib/datetime';
import { computerWorkspace } from '@/lib/workspaceProvider';
import { canOfferFileShare } from '@/lib/fileStorageScope';
import { createWorkspaceFilesClient } from '@/services/workspaceFilesClient';
import { documentCopyText } from '@/lib/classroomDocumentCopyText';
import { createWorkspaceAppsClient } from '@/services/workspaceAppsClient';
import { classroomDocumentNote, classroomDocuments, classworkAnswer, localDocumentAccount, reviewClassroomDocument } from '@/services/classroomDocumentCopy';
import { classroomLiveDocument, liveTabAvailable } from '@/services/classroomLiveDocument';
import { validNote } from '@/services/assignmentMaterials';
import './assignment-materials.css';

const active = scope => localDocumentAccount(scope, firebaseAuth.currentProfile(), computerWorkspace());

export default function ClassroomDocumentImport(props) {
  const { scope, onInsert, onAttach } = props;
  if (!active(scope)) return null;
  const key = JSON.stringify([scope.role, scope.personId, scope.workspaceId, props.assignmentId]);
  if (scope.role === 'teacher' && onAttach) return <DocumentPicker key={key} {...props} />;
  if (scope.role === 'student' && onInsert) return <StudentImport key={key} {...props} />;
  return null;
}

function StudentImport(props) {
  const dialog = useRef(null);
  const [open, setOpen] = useState(false);
  const [eligible, setEligible] = useState(false);
  const { personId, workspaceId, role } = props.scope;
  // File reports the verified account's sharing eligibility. Never infer
  // permission from the computer preference, profile or a cached roster.
  useEffect(() => {
    const controller = new AbortController();
    const getAccountId = () => active({ personId, workspaceId, role }) ? personId : null;
    const files = createWorkspaceFilesClient({ workspaceId, getAccountId });
    files.list({ view: 'my', type: 'document' }, controller.signal).then(page => {
      if (!controller.signal.aborted && getAccountId() && canOfferFileShare({ isSuccess: true, data: page }, true)) {
        setEligible(true);
      }
    }).catch(() => { /* Keep the ordinary draft available when Documents is offline. */ });
    return () => controller.abort();
  }, [personId, workspaceId, role]);
  const heading = useId();
  if (!eligible) return null;
  const tr = documentCopyText(props.scope.locale, props.t);
  return <>
    <ProductAction disabled={props.disabled} aria-haspopup="dialog" onClick={() => {
      dialog.current.showModal();
      setOpen(true);
    }}><FileText size={17} aria-hidden="true" />{tr('Add from Documents')}</ProductAction>
    <dialog className="v-card v-classroom-dialog v-material-sheet" ref={dialog} aria-labelledby={heading}
      onClose={() => setOpen(false)}>
      {open && <DocumentPicker {...props} heading={heading} onCancel={() => dialog.current.close()} />}
    </dialog>
  </>;
}

function DocumentPicker({ scope, assignmentId, heading, t, disabled, onCancel, onBack, onAttach, onInsert, answer }) {
  const { personId, workspaceId, role, locale } = scope;
  const student = role === 'student';
  const tr = documentCopyText(locale, t);
  const [search, setSearch] = useState('');
  const [list, setList] = useState(null);
  const [preview, setPreview] = useState(null);
  const [index, setIndex] = useState(0);
  const [label, setLabel] = useState('');
  const [shareLive, setShareLive] = useState(false);
  const sharingInfo = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const title = useRef(null);
  const pending = useRef(null);
  const current = useRef(null);
  const client = useMemo(() => createWorkspaceAppsClient({
    workspaceId, getAccountId: () => active({ personId, workspaceId, role }) ? personId : null,
  }), [personId, workspaceId, role]);
  const updated = useMemo(() => new Intl.DateTimeFormat(dateLocale(locale), { dateStyle: 'medium' }), [locale]);
  useLayoutEffect(() => {
    current.current = { answer, disabled, onAttach, onInsert };
    return () => { current.current = null; };
  });
  useEffect(() => {
    if (disabled) { pending.current?.abort(); pending.current = null; setBusy(false); }
    return () => pending.current?.abort();
  }, [disabled]);
  useEffect(() => { title.current?.focus(); }, [preview]);
  // Keep private document names and excerpts out of Classroom's query cache.
  useEffect(() => {
    if (disabled || preview) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const page = await client.appList('documents', { q: search }, controller.signal);
        if (!controller.signal.aborted) setList(classroomDocuments(page, { personId, workspaceId, role }));
      } catch {
        if (!controller.signal.aborted) setList(false);
      }
    }, search ? 240 : 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [client, personId, workspaceId, role, search, preview, disabled, retry]);

  const tab = preview?.tabs[index];
  const text = tab?.text ?? '';
  const note = student ? null : classroomDocumentNote(label, text);
  const next = student ? classworkAnswer(answer, text) : null;
  const valid = student ? next !== null : !!note;
  const problem = !text.trim() ? tr('This tab has no text to share.') :
    !validNote(text) ? tr('Choose a shorter tab. The limit is 12 KB.') :
      student ? tr('Choose a shorter tab or shorten your answer. The limit is 3,000 characters.') :
        tr('Check the title and remove any links or email addresses.');

  async function choose(item) {
    if (disabled || pending.current || (preview && !valid)) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true); setError('');
    const stillOpen = () => !!current.current && !current.current.disabled && active(scope)
      && title.current?.closest('dialog')?.open === true;
    try {
      const read = await reviewClassroomDocument(client, scope, item, controller.signal, stillOpen);
      if (!preview) {
        setIndex(0); setPreview(read); setShareLive(false);
        // The device filename can contain private details. Ask for a public label.
        setLabel('');
      } else if (read.tabs[index]?.text !== text || read.tabs[index]?.label !== tab.label || read.tabs[index]?.id !== tab.id) {
        setError(tr('The document changed or is unavailable. Choose it again.'));
      } else if (student) {
        if (answer !== current.current.answer || current.current.onInsert(next, answer) === false) {
          setError(tr('Your answer changed. Review it before adding text.'));
        } else onCancel();
      } else if (shareLive) {
        const documents = classroomLiveDocument({ scope, assignmentId, getProfile: () => firebaseAuth.currentProfile() });
        const material = await documents.attach(read, index, label, controller.signal);
        if (stillOpen()) setError(current.current.onAttach(material, true) || '');
      } else setError(current.current.onAttach(note) || '');
    } catch {
      if (!controller.signal.aborted) setError(tr('The document changed or is unavailable. Choose it again.'));
    } finally {
      if (!controller.signal.aborted) { pending.current = null; setBusy(false); }
    }
  }
  function back() {
    if (preview) { setPreview(null); setList(null); setError(''); }
    else onBack();
  }
  return <div className="v-materials v-assignment-files">
    <div className="v-assignment-file-heading">
      {(preview || onBack) && <ProductAction variant="quiet" disabled={busy} onClick={back} aria-label={t('Back')}>
        <ChevronLeft size={20} aria-hidden="true" />
      </ProductAction>}
      <h2 ref={title} id={heading} tabIndex={-1}>{!preview ? tr('Choose a document') :
        student ? t('Review copy') : tr('Review document')}</h2>
    </div>
    {disabled ? <p role="alert">{t('Reconnect to choose a file.')}</p> : preview ? <>
      <strong dir="auto">{preview.item.name}</strong>
      {preview.tabs.length > 1 && <label>{tr('Choose a tab')}
        <select className="v-field" value={index} disabled={busy} onChange={event => {
          setIndex(Number(event.target.value)); setShareLive(false); setError('');
        }}>{preview.tabs.map((value, i) => <option value={i} key={i}>{value.label}</option>)}</select>
      </label>}
      {tab.omitted && <p role="status" className="v-muted">{tr('Links, suggestions and unsupported content are left out.')}</p>}
      {!student && <label>{t('Label for students')}
        <input className="v-field" value={label} dir="auto" maxLength={100} autoComplete="off" disabled={busy}
          onChange={event => { setLabel(event.target.value); setError(''); }} />
      </label>}
      <label>{t('Document text')}<textarea className="v-field" rows={7} dir="auto" value={text} readOnly /></label>
      {!valid && (student || label || !validNote(text)) && <p role="status" className="v-muted">{problem}</p>}
      {!student && assignmentId && liveTabAvailable(preview.tabs, index) && <label className="v-live-choice">
        <input type="checkbox" checked={shareLive} disabled={busy} aria-describedby={sharingInfo}
          onChange={event => { setShareLive(event.target.checked); setError(''); }} />
        {tr('Share this tab and future edits')}
      </label>}
      <p className="v-muted" id={sharingInfo}>{tr(student
        ? 'This text will be added to the end of your online draft. You can review it before submitting.'
        : shareLive ? 'After publication, assigned adult students using Apps on this computer can read this text and future saved edits. This gives them no editing rights.'
          : 'This copy will be saved in your online assignment draft. Students see it when you publish.')}</p>
    </> : <>
      <SearchField label={tr('Search documents')} clearLabel={t('Clear search')} value={search}
        onValueChange={value => { setList(null); setSearch(value); setError(''); }} inputProps={{ maxLength: 100, disabled: busy }} />
      {list === null ? <p role="status" className="v-muted">{tr('Loading documents…')}</p> : list === false ?
        <div className="v-classroom-actions">
          <span role="alert">{tr('Documents are unavailable. Try again.')}</span>
          <ProductAction onClick={() => { setList(null); setRetry(value => value + 1); }}>{t('Try again')}</ProductAction>
        </div> : !list.length ? <p role="status" className="v-muted">{tr(search
          ? 'No matching documents.' : 'Your saved documents on this computer appear here.')}</p> :
        <ul className="v-assignment-file-list">{list.map(item => <li key={item.id}>
          <button className="v-material-row" type="button" disabled={busy} onClick={() => choose(item)}>
            <span className="v-material-icon"><FileText size={19} aria-hidden="true" /></span>
            <span className="v-material-detail"><strong dir="auto">{item.name}</strong>
              <span>{updated.format(new Date(item.updatedAt))}</span></span>
            <ChevronRight size={17} aria-hidden="true" />
          </button>
        </li>)}</ul>}
    </>}
    {busy && <p role="status" className="v-muted">{t('Checking file…')}</p>}
    {error && <p role="alert">{error}</p>}
    <div className="v-classroom-actions v-material-actions">
      <ProductAction onClick={() => { pending.current?.abort(); onCancel(); }}>{t('Cancel')}</ProductAction>
      {preview && <ProductAction variant="primary" disabled={disabled || !valid} busy={busy} onClick={() => choose(preview.item)}>
        {student ? tr('Add to draft') : shareLive ? tr('Attach live document') : t('Attach copy')}
      </ProductAction>}
    </div>
  </div>;
}
