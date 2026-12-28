import { useCallback, useEffect, useRef, useState } from 'react';
import { useIsRestoring } from '@tanstack/react-query';
import { useBlocker } from 'react-router-dom';
import { Archive, ArrowUp, CircleCheck, CloudOff, Info } from 'lucide-react';
import ProductAction from '@/components/ui/ProductAction';
import ProductPanel from '@/components/ui/ProductPanel';
import RequestReference from '@/components/ui/RequestReference';
import GuideMark from '@/components/dashboard/GuideMark';
import { aiTransparencyCopy } from '@/lib/aiTransparencyCopy';

const blank = { revision: 0, text: '', selectionStart: 0, selectionEnd: 0, scrollTop: 0 };
function sameField(left, right) {
  return left.text === right.text && left.selectionStart === right.selectionStart &&
    left.selectionEnd === right.selectionEnd && left.scrollTop === right.scrollTop;
}

export default function GuideDraftComposer({ client, detail, ready, askVersion, onRead, onPending, titleControl, availability, locale, t }) {
  const aiT = aiTransparencyCopy(locale);
  const id = detail.conversation.id;
  const archived = Boolean(detail.conversation.archivedAt);
  const historical = detail.context?.kind === 'classwork' && detail.context.historical;
  const changedGoal = detail.context?.kind === 'career' && detail.context.state === 'unavailable';
  const readOnly = archived || historical || changedGoal;
  const restoring = useIsRestoring();
  const saved = detail.draft ?? blank;
  const [edits, setEdits] = useState(null);
  const [status, setStatus] = useState('idle');
  const [reference, setReference] = useState(null);
  const [archiving, setArchiving] = useState(false);
  const [archiveFailed, setArchiveFailed] = useState(false);
  const [runAction, setRunAction] = useState(null);
  const [unconfirmedRun, setUnconfirmedRun] = useState(null);
  const field = useRef(null);
  const inflight = useRef(null);
  const draftAttempt = useRef(null);
  const archiveAttempt = useRef(null);
  const runAttempt = useRef(null);
  const displayed = edits ?? saved;
  const dirty = Boolean(edits && !sameField(edits, saved));
  const unsaved = dirty || status === 'saving' || status === 'unconfirmed';
  const conflict = status === 'conflict' || Boolean(status === 'idle' && edits && edits.revision !== saved.revision);
  const active = ['pending', 'running'].includes(detail.run?.status);
  // A poll can confirm cancellation before the command response arrives.
  const cancellationConfirmed = unconfirmedRun?.kind === 'cancel' &&
    detail.run?.status === 'cancelled' && detail.run.id === unconfirmedRun.runId;
  const runError = runAction || cancellationConfirmed ? null : unconfirmedRun?.kind;
  const retryRunId = detail.run?.status === 'failed' && detail.run.draftRevision === saved.revision &&
    detail.run.adapterVersion === askVersion ? detail.run.id : undefined;
  const canAsk = ready && askVersion && detail.context?.state !== 'unavailable' && !readOnly && !active &&
    !unsaved && !conflict && !archiving && saved.revision > 0 && Boolean(saved.text.trim());
  const blocker = useBlocker(({ currentLocation, nextLocation }) => (unsaved || archiving) &&
    (currentLocation.pathname !== nextLocation.pathname || currentLocation.search !== nextLocation.search));

  useEffect(() => () => inflight.current?.abort(), []);
  useEffect(() => {
    if (cancellationConfirmed) setUnconfirmedRun(null);
  }, [cancellationConfirmed]);
  useEffect(() => {
    onPending?.(unsaved || archiving || runAction !== null);
    return () => onPending?.(false);
  }, [archiving, onPending, runAction, unsaved]);
  useEffect(() => {
    if (edits || !field.current) return;
    field.current.setSelectionRange(saved.selectionStart, saved.selectionEnd);
    field.current.scrollTop = saved.scrollTop;
  }, [edits, saved]);
  useEffect(() => {
    if (blocker.state === 'blocked' && !unsaved && !archiving) blocker.proceed();
  }, [archiving, blocker, unsaved]);

  const save = useCallback(async () => {
    if (!ready || readOnly || active || inflight.current || conflict || (!dirty && !draftAttempt.current)) return;
    const controller = new AbortController();
    inflight.current = controller;
    const attempt = draftAttempt.current ?? {
      commandId: crypto.randomUUID(), text: displayed.text, selectionStart: displayed.selectionStart,
      selectionEnd: displayed.selectionEnd, scrollTop: displayed.scrollTop, expectedRevision: displayed.revision,
    };
    draftAttempt.current = attempt;
    setReference(null);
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
      setReference(error?.requestId ?? null);
      const stale = error?.status === 409 && error.code !== 'guide_run_active';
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
  }, [active, client, conflict, dirty, displayed, id, onRead, readOnly, ready]);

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
    if (restoring || readOnly || active || archiving || runAction || !ready ||
      (event.type === 'scroll' && target !== document.activeElement)) return;
    const next = { text: target.value, selectionStart: target.selectionStart, selectionEnd: target.selectionEnd,
      scrollTop: Math.min(1000000, Math.max(0, Math.round(target.scrollTop))), revision: displayed.revision };
    if (!sameField(next, displayed)) setEdits(next);
  }

  function resolveConflict(keepEdit) {
    if (inflight.current) return;
    draftAttempt.current = null;
    setReference(null);
    setEdits(keepEdit && edits ? { ...edits, revision: saved.revision } : null);
    setStatus('idle');
  }

  async function archive() {
    if (!ready || archived || active || unsaved || conflict || inflight.current) return;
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

  async function changeRun(kind) {
    const cancelling = kind === 'cancel';
    const runId = cancelling ? detail.run?.id : retryRunId;
    if (inflight.current || (cancelling ? !ready || !active || detail.run.cancelling : !canAsk)) return;
    const previous = runAttempt.current;
    const target = cancelling ? runId : JSON.stringify([saved.revision, runId ?? null]);
    const commandId = previous?.kind === kind && previous.target === target ? previous.commandId : crypto.randomUUID();
    runAttempt.current = { kind, target, commandId };
    const controller = new AbortController();
    inflight.current = controller;
    setUnconfirmedRun({ kind, runId });
    setRunAction(kind);
    try {
      const receipt = cancelling
        ? await client.cancelRun(id, runId, { commandId }, controller.signal)
        : await client.submit(id, { commandId, expectedRevision: saved.revision, ...(runId && { retryRunId: runId }) }, controller.signal);
      const confirmed = await onRead(await client.detail(id, controller.signal));
      controller.signal.throwIfAborted();
      if (confirmed.run?.id !== receipt.runId || cancelling && !confirmed.run.cancelling &&
          confirmed.run.status !== 'cancelled') throw Error();
      runAttempt.current = null;
      setUnconfirmedRun(null);
    } catch (error) {
      if (controller.signal.aborted) return;
      if ([400, 401, 403, 404, 409].includes(error?.status)) {
        runAttempt.current = null;
        try { await onRead(await client.detail(id, controller.signal)); }
        catch { /* Keep the saved draft available to the next authenticated read. */ }
      }
    } finally {
      if (inflight.current === controller) inflight.current = null;
      if (!controller.signal.aborted) setRunAction(null);
    }
  }

  const label = conflict ? 'Your draft changed on another device.'
    : status === 'unconfirmed' ? 'Draft save could not be confirmed.'
    : status === 'saving' ? 'Saving your draft…'
    : dirty ? 'Draft changes are waiting to be saved.'
    : !ready ? '' : saved.revision > 0 ? 'Draft saved to your account' : 'Changes save automatically.';
  const canSave = !readOnly && !active && !conflict && (dirty || status === 'unconfirmed' || status === 'saving');
  const thread = Boolean(detail.turns?.length);
  if (readOnly && !displayed.text) return <p className="guide-read-only v-muted" role="status">
    {t(archived ? 'This conversation is archived.' : historical ? 'This draft is from an earlier assignment version.'
      : 'This draft belongs to an earlier goal direction.')}
  </p>;
  const management = !archived && <div className="v-ask-management">
    {titleControl}
    <ProductAction variant="quiet" onClick={archive}
      disabled={!ready || active || unsaved || conflict || runAction !== null} busy={archiving}>
      <Archive size={16} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />{t('Archive conversation')}
    </ProductAction>
    {archiveFailed && <p className="text-sm v-muted" role="alert">{t('Archive could not be confirmed.')}</p>}
  </div>;
  return <ProductPanel variant="plain" className="guide-draft-panel" aria-labelledby="guide-draft-label">
    <form onSubmit={event => { event.preventDefault(); void save(); }}>
      <div className="guide-composer-field">
        <div className="guide-composer-head">
          <label id="guide-draft-label" htmlFor="guide-account-draft" className="guide-composer-label">
            <span className="guide-composer-mark" aria-hidden="true"><GuideMark size={16} /></span>
            <span data-type="item">{t('Question draft')}</span>
          </label>
          <span className="v-muted" id="guide-draft-privacy">{t('Only you can see your draft.')}</span>
        </div>
        <textarea id="guide-account-draft" ref={field} className="v-field v-ask-writing" maxLength={4000} value={displayed.text} rows={1}
          readOnly={restoring || !ready || readOnly || archiving || active || runAction !== null} placeholder={t('Write a question or note in your own words…')}
          aria-describedby="guide-draft-privacy guide-draft-status" onChange={readField} onSelect={readField} onScroll={readField}
          onBlur={() => { if (dirty && status === 'idle') void save(); }} />
        <div className="guide-draft-actions">
          <span className={canSave && status !== 'unconfirmed' ? 'sr-only' : 'guide-draft-status v-muted'}
            id="guide-draft-status" role="status">
            {ready && saved.revision > 0 && !unsaved && !conflict && <CircleCheck size={16} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />}
            {status === 'unconfirmed' && <CloudOff size={16} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />}
            {t(archived ? 'This conversation is archived.'
              : historical ? 'This draft is from an earlier assignment version.'
              : changedGoal ? 'This draft belongs to an earlier goal direction.' : label)}
          </span>
          {(canSave || (askVersion && !readOnly && !active) || (active && !detail.run.cancelling)) && <div className="guide-draft-buttons">
            {canSave && <ProductAction type="submit" variant={askVersion ? 'secondary' : 'primary'}
              disabled={!ready || runAction !== null} busy={status === 'saving'}>
              {t(status === 'unconfirmed' ? 'Try again' : 'Save draft')}
            </ProductAction>}
            {askVersion && !readOnly && !active && <ProductAction variant="primary" className="guide-send-action"
              title={t(retryRunId ? 'Retry reply' : 'Send question')} aria-label={t(retryRunId ? 'Retry reply' : 'Send question')} onClick={() => changeRun('send')}
              disabled={restoring || !canAsk || runAction !== null} busy={runAction === 'send'}>
              <ArrowUp size={18} strokeWidth={2} className="shrink-0" aria-hidden="true" />
              <span>{t(retryRunId ? 'Retry reply' : 'Send question')}</span>
            </ProductAction>}
            {active && !detail.run.cancelling && <ProductAction variant="quiet" className="guide-stop-action" onClick={() => changeRun('cancel')}
              disabled={!ready || runAction !== null} busy={runAction === 'cancel'}>{t('Cancel reply')}</ProductAction>}
          </div>}
        </div>
      </div>
      {!thread || !askVersion ? availability : null}
      {(conflict || status === 'unconfirmed') && <RequestReference id={reference} locale={locale} />}
      {runError && <p className="mt-3 v-muted text-sm" role="alert">
        {t(runError === 'cancel' ? 'Could not confirm cancellation.' : 'Could not confirm that the question was sent.')}
      </p>}
      {conflict && <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label={t('Your draft changed on another device.')}>
        <ProductAction onClick={() => resolveConflict(false)} disabled={!ready}>{t('Use saved draft')}</ProductAction>
        {!readOnly && <ProductAction onClick={() => resolveConflict(true)} disabled={!ready}>{t('Keep my edit')}</ProductAction>}
      </div>}
      {blocker.state === 'blocked' && <div className="guide-leave-notice" role="alert">
        <p>{t('Your latest edits are still on this page.')}</p>
        <div className="flex flex-wrap gap-2 mt-2">
          <ProductAction onClick={() => blocker.reset()}>{t('Stay here')}</ProductAction>
          <ProductAction variant="quiet" onClick={() => blocker.proceed()}>{t('Leave without saving')}</ProductAction>
        </div>
      </div>}
    </form>
    {!readOnly && <p className="ai-disclosure guide-ai-disclosure" role="note">
      <Info size={15} strokeWidth={1.75} aria-hidden="true" />
      {aiT('AI can make mistakes. Check important facts before relying on a reply.')}
    </p>}
    {management && <details className="guide-thread-options">
      <summary>{t('Conversation options')}</summary>
      {thread && askVersion ? availability : null}
      {management}
    </details>}
  </ProductPanel>;
}
