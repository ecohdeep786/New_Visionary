import { useEffect, useId, useRef, useState } from 'react';
import ProductAction from '@/components/ui/ProductAction';

export default function GuideConversationTitle({ conversation, client, before, onRead, editable, ready, t }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState('');
  const [revision, setRevision] = useState(0);
  const [state, setState] = useState('ready');
  const pending = useRef(null);
  const request = useRef(null);
  const fieldId = useId();
  const trigger = useRef(null);
  const field = useRef(null);
  const restoreFocus = useRef(false);
  const id = conversation.id;
  useEffect(() => () => request.current?.abort(), []);

  useEffect(() => {
    if (editing) field.current?.focus();
    else if (restoreFocus.current) {
      restoreFocus.current = false;
      trigger.current?.focus();
    }
  }, [editing]);

  function close() {
    if (state === 'saving' && request.current) return;
    restoreFocus.current = true;
    setEditing(false);
  }

  function open() {
    setValue(conversation.title ?? '');
    setRevision(conversation.titleRevision ?? 0);
    setEditing(true);
    setState('ready');
    pending.current = null;
  }

  async function submit(event) {
    event.preventDefault();
    if (!ready || state === 'conflict' || request.current || !value.trim()) return;
    const operation = new AbortController();
    request.current = operation;
    setState('saving');
    const title = value.trim().normalize('NFC');
    const command = pending.current ?? { title, commandId: crypto.randomUUID(), expectedRevision: revision };
    pending.current = command;
    try {
      const receipt = await client.rename(id, command, operation.signal);
      const detail = await onRead(await client.detail(id, operation.signal, before));
      operation.signal.throwIfAborted();
      pending.current = null;
      if (detail.conversation.titleRevision !== receipt.revision || detail.conversation.title !== command.title) {
        setState('conflict');
        return;
      }
      restoreFocus.current = true;
      setEditing(false);
      setState('ready');
    } catch (error) {
      if (operation.signal.aborted) return;
      if ([400, 401, 403, 404, 409].includes(error?.status)) pending.current = null;
      setState(error?.status === 409 ? 'conflict' : 'retry');
    } finally { request.current = null; }
  }

  async function loadTitle() {
    if (request.current) return;
    const operation = new AbortController();
    request.current = operation;
    setState('saving');
    try {
      const { conversation: latest } = await onRead(await client.detail(id, operation.signal, before));
      operation.signal.throwIfAborted();
      setValue(latest.title ?? '');
      setRevision(latest.titleRevision);
      setState('ready');
    } catch {
      if (!operation.signal.aborted) setState('conflict');
    } finally { request.current = null; }
  }

  if (!editable) return null;
  return <div className="guide-conversation-title">
    {editing ? <form onSubmit={submit} onKeyDown={event => {
      if (event.key === 'Escape') { event.preventDefault(); close(); }
    }} className="guide-history-form">
      <label htmlFor={fieldId}>{t('Conversation title')}</label>
      <input ref={field} id={fieldId} className="v-field" value={value} maxLength={180} disabled={state === 'saving' || Boolean(pending.current)}
        onChange={event => setValue(event.target.value)} />
      {state === 'conflict' && <p className="v-muted text-sm" role="status">{t('The title changed on another device.')}</p>}
      {state === 'retry' && <p className="v-muted text-sm" role="status">{t('The title save could not be confirmed.')}</p>}
      <div className="guide-title-actions">
        {state === 'conflict' ? <ProductAction onClick={loadTitle} disabled={!ready}>{t('Load saved title')}</ProductAction>
          : <ProductAction type="submit" variant="primary" busy={state === 'saving'} disabled={!ready || !value.trim()}>
            {t(state === 'retry' ? 'Try again' : 'Save title')}
          </ProductAction>}
        <ProductAction variant="quiet" disabled={state === 'saving'} onClick={close}>{t('Cancel')}</ProductAction>
      </div>
    </form> : <ProductAction ref={trigger} variant="quiet" disabled={!ready} onClick={open}>{t(conversation.title ? 'Edit title' : 'Name conversation')}</ProductAction>}
  </div>;
}
