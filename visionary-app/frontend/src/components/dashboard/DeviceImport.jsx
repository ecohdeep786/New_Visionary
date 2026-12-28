import { useId, useLayoutEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { FileUp } from 'lucide-react';
import { useWorkspace } from '@/hooks/useWorkspace';
import ProductAction from '@/components/ui/ProductAction';
import { confirmedCopy, deviceTypes, DeviceImportError, importIssue, readDeviceImport } from '@/lib/deviceImport';
import { deviceImportCopy } from '@/lib/deviceImportCopy';

export default function DeviceImport({ app: requestedApp, locale, client, queryRoot, onBusyChange }) {
  const copy = deviceImportCopy(locale);
  const { workspace, ctx } = useWorkspace();
  const current = ctx?.personId === client.accountId && workspace?.id === client.workspaceId;
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const input = useRef(null);
  const nameField = useRef(null);
  const pending = useRef(null);
  const id = useId();
  const [source, setSource] = useState(null);
  const fromFiles = requestedApp === 'files';
  const app = fromFiles ? source?.app : requestedApp;
  const accept = fromFiles ? [deviceTypes.documents, deviceTypes.sheets].join(',') : deviceTypes[app];
  const [title, setTitle] = useState('');
  const [phase, setPhase] = useState('');
  const busy = phase === 'reading' || phase === 'saving';
  const issue = source && importIssue(title, source.content);

  // The parent keys the library by account and workspace. A late read or
  // write must never reopen this selection in a different workspace.
  useLayoutEffect(() => () => {
    if (pending.current) {
      pending.current.abort();
      pending.current = null;
      onBusyChange(false);
    }
  }, [onBusyChange]);
  useLayoutEffect(() => {
    if (source) nameField.current?.select();
  }, [source]);

  async function choose(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || pending.current || !current) return;
    const controller = pending.current = new AbortController();
    onBusyChange(true);
    setSource(null);
    setPhase('reading');
    try {
      if (fromFiles && !/\.(txt|md|markdown|csv)$/i.test(file.name)) throw new DeviceImportError('fileType');
      const target = fromFiles ? (/\.csv$/i.test(file.name) ? 'sheets' : 'documents') : app;
      const content = await readDeviceImport(target, file);
      if (controller.signal.aborted) return;
      setSource({ name: file.name, content, app: target });
      setTitle(target === 'documents' ? copy.documentName : copy.sheetName);
      setPhase('');
    } catch (error) {
      if (!controller.signal.aborted) setPhase(error instanceof DeviceImportError ? error.message : 'unreadable');
    } finally {
      if (!controller.signal.aborted) { pending.current = null; onBusyChange(false); }
    }
  }

  async function create() {
    if (!source || issue || pending.current || !current) return;
    const controller = pending.current = new AbortController();
    const content = { ...source.content, title: title.trim() };
    const listKey = [...queryRoot, 'apps', app, 'list'];
    onBusyChange(true);
    setPhase('saving');
    try {
      const created = await client.appCreate(app, content.title, content, controller.signal);
      if (controller.signal.aborted) return;
      if (!confirmedCopy(created, app, client.workspaceId, content)) throw new Error('Unconfirmed copy');
      queryClient.setQueryData([...queryRoot, 'apps', 'item', created.item.id], created);
      void queryClient.invalidateQueries({ queryKey: listKey });
      navigate((fromFiles ? '/dashboard/' + app : '') + '?item=' + encodeURIComponent(created.item.id));
    } catch (error) {
      if (controller.signal.aborted) return;
      if ([401, 403, 404].includes(error?.status)) { setSource(null); setPhase('denied'); }
      else if (error?.status === 413) setPhase('convertedLimit');
      else if ([400, 409, 422, 429].includes(error?.status)) setPhase('failed');
      else {
        // A lost response can follow a committed write. Never replay a create.
        setSource(null);
        setPhase('uncertain');
        void queryClient.invalidateQueries({ queryKey: listKey });
      }
    } finally {
      if (!controller.signal.aborted) { pending.current = null; onBusyChange(false); }
    }
  }

  if (!current || phase === 'denied' || phase === 'uncertain') {
    return <p className="files-dialog-error" role="alert">{phase === 'uncertain' ? copy.uncertain : copy.denied}</p>;
  }
  return <div className="files-dialog-form grid min-w-0 gap-3" lang={locale}>
    <input ref={input} hidden type="file" accept={accept} onChange={choose} disabled={busy} />
    <ProductAction variant="secondary" disabled={busy} aria-describedby={id + '-type'} onClick={() => input.current?.click()}>
      <FileUp size={17} aria-hidden="true" />{source ? copy.chooseAgain : copy.choose}
    </ProductAction>
    <p className="apps-muted [overflow-wrap:anywhere]" id={id + '-type'} role="status">
      {busy ? copy[phase] : source ? <bdi>{source.name}</bdi> : fromFiles ? copy.fileType : app === 'documents' ? copy.documentType : copy.sheetType}
    </p>
    {source && <>
      <label htmlFor={id}>{copy.title}</label>
      <input ref={nameField} id={id} className="v-field w-full min-w-0" value={title} maxLength={180} autoComplete="off" readOnly={busy}
        aria-invalid={issue === 'titleError' || undefined} aria-describedby={issue ? id + '-issue' : undefined}
        onChange={event => { setTitle(event.target.value); setPhase(''); }} />
      <p className="apps-muted [overflow-wrap:anywhere]" id={id + '-notice'}>
        <strong><bdi>{workspace.name}</bdi></strong>{' · '}{copy.notice}
      </p>
      <ProductAction variant="primary" busy={busy} disabled={Boolean(issue)} aria-describedby={id + '-notice'} onClick={create}>
        {busy ? copy.saving : copy.save}
      </ProductAction>
    </>}
    {(issue || (!busy && phase)) && <p className="files-dialog-error" id={id + '-issue'} role="alert">{copy[issue || phase]}</p>}
  </div>;
}
