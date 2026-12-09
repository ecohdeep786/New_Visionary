import { useCallback, useEffect, useRef, useState } from 'react';
import { useIsRestoring } from '@tanstack/react-query';
import { useBlocker } from 'react-router-dom';
import { Archive, CircleCheck, CloudOff } from 'lucide-react';
import ProductAction from '@/components/ui/ProductAction';
import ProductPanel from '@/components/ui/ProductPanel';

const blank = { revision: 0, text: '', selectionStart: 0, selectionEnd: 0, scrollTop: 0 };
function sameField(left, right) {
  return left.text === right.text && left.selectionStart === right.selectionStart &&
    left.selectionEnd === right.selectionEnd && left.scrollTop === right.scrollTop;
}

export default function GuideDraftComposer({ client, detail, ready, onRead, onPending, t }) {
  const id = detail.conversation.id;
  const archived = Boolean(detail.conversation.archivedAt);
  const historical = detail.context?.kind === 'classwork' && detail.context.historical;
  const readOnly = archived || historical;
  const restoring = useIsRestoring();
  const saved = detail.draft ?? blank;
  const [edits, setEdits] = useState(null);
  const [status, setStatus] = useState('idle');
  const [archiving, setArchiving] = useState(false);
  const [archiveFailed, setArchiveFailed] = useState(false);
  const field = useRef(null);
  const inflight = useRef(null);
  const draftAttempt = useRef(null);
  const archiveAttempt = useRef(null);
  const displayed = edits ?? saved;
  const dirty = Boolean(edits && !sameField(edits, saved));
  const unsaved = dirty || status === 'saving' || status === 'unconfirmed';
  const conflict = status === 'conflict' || Boolean(status === 'idle' && edits && edits.revision !== saved.revision);
  const blocker = useBlocker(({ currentLocation, nextLocation }) => (unsaved || archiving) &&
    (currentLocation.pathname !== nextLocation.pathname || currentLocation.search !== nextLocation.search));

  useEffect(() => () => inflight.current?.abort(), []);
  useEffect(() => {
    onPending?.(unsaved || archiving);
    return () => onPending?.(false);
  }, [archiving, onPending, unsaved]);
  useEffect(() => {
    if (edits || !field.current) return;
    field.current.setSelectionRange(saved.selectionStart, saved.selectionEnd);
    field.current.scrollTop = saved.scrollTop;
  }, [edits, saved]);
  useEffect(() => {
    if (blocker.state === 'blocked' && !unsaved && !archiving) blocker.proceed();
  }, [archiving, blocker, unsaved]);

  const save = useCallback(async () => {
    if (!ready || readOnly || inflight.current || conflict || (!dirty && !draftAttempt.current)) return;
    const controller = new AbortController();
    inflight.current = controller;
    const attempt = draftAttempt.current ?? {
      commandId: crypto.randomUUID(), text: displayed.text, selectionStart: displayed.selectionStart,
      selectionEnd: displayed.selectionEnd, scrollTop: displayed.scrollTop, expectedRevision: displayed.revision,
    };
    draftAttempt.current = attempt;
    setStatus('saving');
    try {
      const receipt = await client.save(id, attempt, controller.signal);
      const latest = await onRead(await client.detail(id, controller.signal));
      controller.signal.throwIfAborted();
      if (latest.conversation.archivedAt || latest.draft?.revision !== receipt.revision || !sameField(latest.draft, attempt)) {
        setStatus('conflict');
        return;
      }
      draftAttempt.current = null;
      setEdits(current => !current || sameField(current, attempt) ? null : { ...current, revision: latest.draft.revision });
      setStatus('idle');
    } catch (error) {
      if (controller.signal.aborted) return;
      const stale = error?.status === 409;
      if ([401, 403, 404, 409].includes(error?.status)) {
        try {
          await onRead(await client.detail(id, controller.signal));
          controller.signal.throwIfAborted();
        } catch {
          if (!controller.signal.aborted) setStatus('unconfirmed');
          return;
        }
      }
      setStatus(stale ? 'conflict' : 'unconfirmed');
    } finally {
      if (inflight.current === controller) inflight.current = null;
    }
  }, [client, conflict, dirty, displayed, id, onRead, readOnly, ready]);

  useEffect(() => {
    if (!unsaved && !archiving) return;
    const before = event => { event.preventDefault(); event.returnValue = ''; };
    const autosave = ready && dirty && !readOnly && !conflict && status === 'idle';
    const flush = () => { if (autosave) void save(); };
    const hidden = () => { if (document.hidden) flush(); };
    const timer = autosave ? window.setTimeout(flush, 750) : undefined;
    window.addEventListener('beforeunload', before);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('beforeunload', before);
      document.removeEventListener('visibilitychange', hidden);
    };
  }, [archiving, conflict, dirty, readOnly, ready, save, status, unsaved]);

  function readField(event) {
    const target = event.currentTarget;
    if (restoring || readOnly || archiving || !ready || (event.type === 'scroll' && target !== document.activeElement)) return;
    const next = { text: target.value, selectionStart: target.selectionStart, selectionEnd: target.selectionEnd,
      scrollTop: Math.min(1000000, Math.max(0, Math.round(target.scrollTop))), revision: displayed.revision };
    if (!sameField(next, displayed)) setEdits(next);
  }

  function resolveConflict(keepEdit) {
    if (inflight.current) return;
    draftAttempt.current = null;
    setEdits(keepEdit && edits ? { ...edits, revision: saved.revision } : null);
    setStatus('idle');
  }

  async function archive() {
    if (!ready || archived || unsaved || conflict || inflight.current) return;
    const controller = new AbortController();
    inflight.current = controller;
    const attempt = archiveAttempt.current ?? { commandId: crypto.randomUUID(), expectedRevision: saved.revision };
    archiveAttempt.current = attempt;
    setArchiving(true);
    setArchiveFailed(false);
    try {
      await client.archive(id, attempt, controller.signal);
      const latest = await onRead(await client.detail(id, controller.signal));
      controller.signal.throwIfAborted();
      if (!latest.conversation.archivedAt) throw Error();
      archiveAttempt.current = null;
    } catch (error) {
      if (controller.signal.aborted) return;
      setArchiveFailed(true);
      if (error?.code === 'revision_conflict') {
        archiveAttempt.current = null;
        try { await onRead(await client.detail(id, controller.signal)); }
        catch { /* The archive state is still unconfirmed. */ }
      }
    } finally {
      if (inflight.current === controller) inflight.current = null;
      if (!controller.signal.aborted) setArchiving(false);
    }
  }

  const label = conflict ? 'Your draft changed on another device.'
    : status === 'unconfirmed' ? 'Draft save could not be confirmed.'
    : status === 'saving' ? 'Saving your draft…'
    : dirty ? 'Draft changes are waiting to be saved.'
    : saved.revision > 0 && ready ? 'Draft saved to your account' : '';
  return <ProductPanel className="guide-draft-panel" aria-labelledby="guide-draft-label">
    <form onSubmit={event => { event.preventDefault(); void save(); }}>
      <div className="guide-draft-heading">
        <label id="guide-draft-label" className="font-semibold" htmlFor="guide-account-draft">{t('Question draft')}</label>
        {!archived && <ProductAction variant="quiet" onClick={archive} disabled={!ready || unsaved || conflict} busy={archiving}>
          <Archive size={16} aria-hidden="true" />{t('Archive conversation')}
        </ProductAction>}
      </div>
      <textarea id="guide-account-draft" ref={field} className="guide-draft-field" maxLength={4000} value={displayed.text} rows={6}
        readOnly={restoring || !ready || readOnly || archiving} placeholder={t('Ask in your own words…')}
        aria-describedby="guide-draft-status" onChange={readField} onSelect={readField} onScroll={readField}
        onBlur={() => { if (dirty && status === 'idle') void save(); }} />
      <div className="guide-draft-actions">
        <span className="v-muted text-sm flex items-center gap-2" id="guide-draft-status" role="status">
          {ready && saved.revision > 0 && !unsaved && !conflict && <CircleCheck size={16} aria-hidden="true" />}
          {status === 'unconfirmed' && <CloudOff size={16} aria-hidden="true" />}
          {t(archived ? 'This conversation is archived.' : historical ? 'This draft is from an earlier assignment version.' : label)}
        </span>
        {!readOnly && <ProductAction type="submit" variant="primary" disabled={!ready || conflict || (!dirty && status !== 'unconfirmed')} busy={status === 'saving'}>
          {t(status === 'unconfirmed' ? 'Try again' : 'Save draft')}
        </ProductAction>}
      </div>
      {conflict && <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label={t('Your draft changed on another device.')}>
        <ProductAction onClick={() => resolveConflict(false)} disabled={!ready}>{t('Use saved draft')}</ProductAction>
        {!readOnly && <ProductAction onClick={() => resolveConflict(true)} disabled={!ready}>{t('Keep my edit')}</ProductAction>}
      </div>}
      {archiveFailed && !archived && <p className="text-sm v-muted mt-3" role="alert">{t('Archive could not be confirmed.')}</p>}
      {blocker.state === 'blocked' && <div className="guide-leave-notice" role="alert">
        <p>{t('Your latest edits are still on this page.')}</p>
        <div className="flex flex-wrap gap-2 mt-2">
          <ProductAction onClick={() => blocker.reset()}>{t('Stay here')}</ProductAction>
          <ProductAction variant="quiet" onClick={() => blocker.proceed()}>{t('Leave without saving')}</ProductAction>
        </div>
      </div>}
    </form>
  </ProductPanel>;
}
