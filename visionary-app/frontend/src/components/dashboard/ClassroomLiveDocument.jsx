import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ChevronDown, FileText } from 'lucide-react';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import ProductAction from '@/components/ui/ProductAction';
import { useWorkspace } from '@/hooks/useWorkspace';
import { documentCopyText } from '@/lib/classroomDocumentCopyText';
import { computerWorkspace, workspaceChooserAvailable } from '@/lib/workspaceProvider';
import { localDocumentAccount } from '@/services/classroomDocumentCopy';
import { classroomLiveDocument } from '@/services/classroomLiveDocument';
import { watchClassroomDocument } from './classroomUpdates';

function LiveText({ client, reference, title, t, tr }) {
  const [result, setResult] = useState({ state: 'loading' });
  const [retry, setRetry] = useState(0);
  useEffect(() => watchClassroomDocument(signal => client.read(reference, signal), setResult), [client, reference, retry]);
  const { state, value } = result;
  if (state !== 'ready') return <div className="v-classroom-actions">
    <p role="status" className="v-muted">{state === 'offline' ? tr('Reconnect to read the live document.') :
      state === 'unavailable' ? tr('This live document is unavailable.') :
        state === 'retrying' ? tr('Could not check for edits. Trying again soon.') : tr('Opening live document…')}</p>
    {state === 'unavailable' && <ProductAction onClick={() => setRetry(n => n + 1)}>{t('Try again')}</ProductAction>}
  </div>;
  return <>
    <p role="status" className="v-muted">{t('Revision {revision}', { revision: value.revision })}
      {value.omitted && <> · {tr('Links, suggestions and unsupported content are left out.')}</>}
    </p>
    <div className="v-material-text" dir="auto" role="region" aria-label={title} tabIndex={0}>{value.text}</div>
  </>;
}

function StopSharing({ client, reference, title, disabled, onStopped, onUnavailable, t, tr }) {
  const dialog = useRef(null), request = useRef(null);
  const heading = useId(), description = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => () => request.current?.abort(), []);
  async function stop() {
    if (disabled || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true); setError(false);
    try {
      await client.stop(reference, controller.signal);
      if (!controller.signal.aborted) {
        dialog.current.close();
        onStopped(reference);
      }
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure?.status === 404 ? 'missing' : 'failed');
    } finally {
      if (!controller.signal.aborted) { request.current = null; setBusy(false); }
    }
  }
  return <>
    <p className="v-muted">{tr('Stop sharing to remove this attachment and end access in earlier versions.')}</p>
    <ProductAction disabled={disabled} onClick={() => { setError(false); dialog.current.showModal(); }}>
      {tr('Stop sharing')}
    </ProductAction>
    <dialog ref={dialog} className="v-card v-classroom-dialog" aria-labelledby={heading} aria-describedby={description}
      onCancel={event => { if (busy) event.preventDefault(); }}>
      <h2 id={heading}>{tr('Stop sharing this live document?')}</h2>
      <strong dir="auto">{title}</strong>
      <p id={description}>{tr('Students lose access through this attachment immediately. It will be removed from your draft. Separate File permissions stay the same.')}</p>
      {error && <p role="alert">{error === 'missing'
        ? tr('Attachment unavailable. Removing it from this draft alone may leave access in earlier versions.')
        : t('The change could not be confirmed. Try again.')}</p>}
      <div className="v-classroom-actions">
        <ProductAction autoFocus disabled={busy} onClick={() => dialog.current.close()}>{t('Cancel')}</ProductAction>
        {error === 'missing' ? <ProductAction disabled={disabled} onClick={() => { dialog.current.close(); onUnavailable(); }}>
          {tr('Remove from draft only')}
        </ProductAction> : <ProductAction variant="primary" disabled={disabled} busy={busy} onClick={stop}>{tr('Stop sharing now')}</ProductAction>}
      </div>
    </dialog>
  </>;
}

export default function ClassroomLiveDocument({ title, assignmentId, reference, disabled, saved, onStopped, onUnavailable, t }) {
  const { ctx } = useWorkspace();
  const { personId, workspaceId, role, locale } = ctx ?? {};
  const tr = documentCopyText(locale, t);
  const [open, setOpen] = useState(false);
  const client = useMemo(() => classroomLiveDocument({
    scope: { personId, workspaceId, role }, assignmentId, getProfile: () => firebaseAuth.currentProfile(),
  }), [personId, workspaceId, role, assignmentId]);
  const eligible = localDocumentAccount(ctx, firebaseAuth.currentProfile(), computerWorkspace());
  const changeProvider = !computerWorkspace() && workspaceChooserAvailable();
  return <details onToggle={event => setOpen(event.currentTarget.open)}>
    <summary className="v-material-row">
      <span className="v-material-icon"><FileText size={20} aria-hidden="true" /></span>
      <span className="v-material-detail">
        <strong dir="auto">{title}</strong><span>{tr(onStopped ? 'Live document · Manage sharing' : 'Live document · Read only')}</span>
      </span>
      <ChevronDown size={18} aria-hidden="true" />
    </summary>
    {open && <div className="v-live-document" key={JSON.stringify([personId, workspaceId, role, assignmentId, reference])}>
      {!eligible || !assignmentId ? <p role="status" className="v-muted">{changeProvider
        ? tr('In Home, open Connect and choose Apps on this computer to read this document.')
        : tr('This live document is unavailable.')}</p> :
        saved === false ? <p role="status" className="v-muted">{tr('Preview available after your draft saves.')}</p> :
          <>
            <LiveText client={client} reference={reference} title={title} t={t} tr={tr} />
            {role === 'teacher' && onStopped && <StopSharing client={client} reference={reference} title={title}
              disabled={disabled} onStopped={onStopped} onUnavailable={onUnavailable} t={t} tr={tr} />}
          </>}
    </div>}
  </details>;
}
