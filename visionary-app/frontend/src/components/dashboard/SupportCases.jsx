import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { onlineManager, useIsRestoring, useQuery, useQueryClient } from '@tanstack/react-query';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { useWorkspace } from '@/hooks/useWorkspace';
import { useCareerAction } from '@/hooks/useCareerAction';
import { useClassroomDraft } from '@/hooks/useClassroomDraft';
import { useAccountUpdatePosition } from '@/hooks/useAccountUpdatePosition';
import { accountUpdatesCopy } from '@/lib/accountUpdatesCopy';
import { accountUpdatesClient, casesSelection, hasSupportIntake, loadSupportPage, supportCategories, supportKey,
  updatesAccessLost, updatesURL, validSupportIntake } from '@/services/accountUpdatesClient';
import ProductAction from '@/components/ui/ProductAction';
import ProductPanel from '@/components/ui/ProductPanel';
import RequestReference from '@/components/ui/RequestReference';
import ClassroomDraftStatus from './ClassroomDraftStatus';

const path = '/dashboard/support';
const byteSize = value => new TextEncoder().encode(value).length;
const canSaveReply = value => byteSize(value.text) <= 6000;
const categories = { account: 'Account', workspace: 'Workspace', learning: 'Learning', billing: 'Billing', other: 'Other' };
const dateLabel = (locale, value) => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(value));
const threadURL = (id, after, before) => updatesURL(path, { case: id, after, before });
const newCaseURL = after => updatesURL(path, { new: 1, after });
const subscribeOnline = callback => onlineManager.subscribe(callback);
const isOnline = () => onlineManager.isOnline();
const onlineOnServer = () => true;

export default function SupportCases() {
  const { ctx, active, workspaces } = useWorkspace();
  return ctx && active && <CasesPage key={JSON.stringify([ctx.personId, active.id])} {...{ ctx, active, workspaces }} />;
}

function CasesPage({ ctx: { personId, locale }, active, workspaces }) {
  const [search] = useSearchParams();
  const navigate = useNavigate();
  const cache = useQueryClient();
  const client = useMemo(() => accountUpdatesClient(personId, () => firebaseAuth.currentProfile()?.id), [personId]);
  const selection = casesSelection(search);
  const workspaceId = active.id;
  const query = useQuery({ queryKey: supportKey(personId, workspaceId, selection),
    queryFn: ({ signal }) => loadSupportPage(client, workspaceId, selection, signal), retry: false, retryOnMount: false,
    refetchOnWindowFocus: 'always', refetchOnReconnect: 'always', refetchInterval: 15000 });
  const data = updatesAccessLost(query.error) ? null : query.data;
  const t = accountUpdatesCopy(locale);
  const activeThread = data?.thread;
  const caseId = activeThread?.case.id;
  const after = data?.cases.after;
  const before = activeThread?.before;
  useEffect(() => {
    if (!data || selection.creating || selection.caseId || selection.after || selection.before) return;
    const next = caseId
      ? { caseId, after, before: before?.toString() ?? null, creating: false }
      : { caseId: null, after, before: null, creating: true };
    cache.setQueryData(supportKey(personId, workspaceId, next), data);
    navigate(caseId ? threadURL(caseId, after, before) : newCaseURL(after), { replace: true, preventScrollReset: true });
  }, [after, before, cache, caseId, data, navigate, personId, selection.after, selection.before, selection.caseId, selection.creating, workspaceId]);
  const changed = () => cache.invalidateQueries({ queryKey: ['account', personId, 'support'] });
  const go = (id, messagePage) => navigate(threadURL(id, after, messagePage));
  return <div className="v-page v-support-page grid gap-5" lang={locale}>
    <header className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="v-title">{t('Support')}</h1>
      <ProductAction to={path + '?topics=1'} variant="quiet">{t('Help topics')}</ProductAction>
    </header>
    {!data ? <ProductPanel className="grid gap-3" role="status">
      <p>{t(query.error ? updatesAccessLost(query.error) ? 'This account record is unavailable.' : 'Your account records could not be refreshed.' : 'Checking your account…')}</p>
      <RequestReference id={query.error?.requestId} locale={locale} />
      {query.error && <ProductAction className="justify-self-start" onClick={() => query.refetch()}>{t('Try again')}</ProductAction>}
      {selection.caseId && <ProductAction to={path} className="justify-self-start">{t('Support cases')}</ProductAction>}
    </ProductPanel> : <div className="grid min-w-0 gap-5 lg:grid-cols-[minmax(14rem,1fr)_minmax(0,2.3fr)]">
      <ProductPanel as="aside" className="grid gap-3 self-start" aria-label={t('Support cases')}>
        <h2 className="text-lg font-semibold">{t('Support cases')}</h2>
        <ProductAction to={newCaseURL(after)} aria-current={!activeThread ? 'page' : undefined} className="justify-self-start" variant="primary">
          {t(activeThread && hasSupportIntake(data.cases.intake) ? 'Continue new case' : 'New case')}
        </ProductAction>
        {data.cases.items.length > 0 ? <nav className="grid gap-2" aria-label={t('Support cases')}>
          {data.cases.items.map(item => <ProductAction key={item.id} to={threadURL(item.id, after)}
            aria-current={caseId === item.id ? 'page' : undefined} variant={caseId === item.id ? 'secondary' : 'quiet'}
            className="justify-between gap-3 text-left">
            <span className="min-w-0 break-words">{item.subject}</span>
            <span className="text-xs v-muted">{t(item.closedAt ? 'Closed' : 'Open')}</span>
          </ProductAction>)}
        </nav> : <p className="v-muted">{t('No cases yet.')}</p>}
        <div className="flex flex-wrap gap-2">
          {after && <ProductAction to={threadURL(data.cases.selected, null)}>{t('Latest cases')}</ProductAction>}
          {data.cases.next && <ProductAction to={threadURL(null, data.cases.next)}>{t('Older cases')}</ProductAction>}
        </div>
      </ProductPanel>
      {selection.creating || !activeThread
        ? <NewCase client={client} workspaceId={workspaceId} workspaceName={active.name} initial={data.cases.intake} t={t} locale={locale}
          refresh={changed} onOpen={async id => { await changed(); go(id); }} />
        : <CaseThread key={JSON.stringify([caseId, after, before])} {...{ client, t, locale, workspaces, changed }}
          data={activeThread} cases={data.cases} go={go} anchor={data.anchor} restore={selection.before !== 'latest'} />}
    </div>}
    {data && query.error && <div className="v-notice" role="status">
      <p>{t('Your account records could not be refreshed.')}</p>
      <RequestReference id={query.error.requestId} locale={locale} />
    </div>}
  </div>;
}

function NewCase({ client, workspaceId, workspaceName, initial, t, locale, refresh, onOpen }) {
  const [submission, setSubmission] = useState(null);
  const subject = useRef(null);
  const body = useRef(null);
  const action = useCareerAction();
  const online = useSyncExternalStore(subscribeOnline, isOnline, onlineOnServer);
  const restoring = useIsRestoring();
  const locked = !online || restoring || submission !== null;
  const read = useCallback(() => client.intake(workspaceId), [client, workspaceId]);
  const write = useCallback((value, commandId, expectedRevision) =>
    client.saveIntake({ value, commandId, expectedRevision, workspaceId }), [client, workspaceId]);
  const validate = useCallback(value => !locked && validSupportIntake(value), [locked]);
  const draft = useClassroomDraft(initial, { write, read, validate, followSaved: !submission });
  const { value, saved } = draft;
  const valid = online && !restoring && (submission || !draft.unsettled && draft.phase !== 'conflict' &&
    saved.revision > 0 && saved.revision >= initial.revision && saved.value.subject.trim() && saved.value.body.trim());
  useEffect(() => {
    if (draft.dirty) return;
    const { field, start, end, direction, scrollTop } = saved.value.editor;
    const node = field === 'subject' ? subject.current : field === 'body' ? body.current : null;
    node?.setSelectionRange(start, end, direction);
    if (body.current) body.current.scrollTop = scrollTop;
  }, [draft.dirty, saved]);
  function edit(event) {
    const node = event.currentTarget;
    if (locked || (event.type !== 'change' && node !== document.activeElement)) return;
    const editor = { field: node.name, start: node.selectionStart, end: node.selectionEnd,
      direction: node.selectionDirection || 'none', scrollTop: Math.max(0, Math.min(1000000, Math.round(body.current?.scrollTop ?? 0))) };
    draft.setValue(current => current[node.name] === node.value && Object.keys(editor).every(key => current.editor[key] === editor[key])
      ? current : { ...current, [node.name]: node.value, editor });
  }
  const submit = event => {
    event.preventDefault();
    if (!valid) return;
    const attempt = submission ?? saved;
    setSubmission(attempt);
    void action.run('open:' + attempt.revision, async commandId => {
      try {
        const receipt = await client.open({ workspaceId, expectedRevision: attempt.revision, commandId });
        const [thread, intake] = await Promise.all([client.thread(receipt.id, 2), read()]);
        if (thread.case.workspaceId !== workspaceId || thread.case.category !== attempt.value.category ||
            thread.case.subject !== attempt.value.subject.trim() || thread.items[0]?.sequence !== 1 ||
            thread.items[0].body !== attempt.value.body.trim() || intake.revision < receipt.revision ||
            intake.revision === receipt.revision && hasSupportIntake(intake)) throw Error('The saved case could not be checked.');
        await onOpen(receipt.id);
      } catch (failure) {
        if (updatesAccessLost(failure)) {
          setSubmission(null);
          if (failure.status === 409) await refresh();
        }
        throw failure;
      }
    });
  };
  return <ProductPanel className="min-w-0" aria-labelledby="support-new-case">
    <form className="grid gap-4" onSubmit={submit}>
      <div className="grid gap-1">
        <h2 id="support-new-case" className="text-lg font-semibold">{t('New case')}</h2>
        <p className="v-muted break-words text-sm">{t('Workspace')} · {workspaceName}</p>
      </div>
      <fieldset className="grid gap-4" disabled={locked}>
        <div className="grid gap-1 text-sm font-medium">
          <label htmlFor="support-case-category">{t('Category')}</label>
          <select className="v-field" name="category" id="support-case-category" value={value.category}
            onChange={event => { const category = event.target.value; draft.setValue(current => ({ ...current, category })); }}>
            {supportCategories.map(category => <option key={category} value={category}>{t(categories[category])}</option>)}
          </select>
        </div>
        <label className="grid gap-1 text-sm font-medium">{t('Subject')}
          <input ref={subject} className="v-field" name="subject" value={value.subject} maxLength={180} onChange={edit} onSelect={edit} required />
        </label>
        <label className="grid gap-1 text-sm font-medium">{t('Describe what happened')}
          <textarea ref={body} className="v-field" name="body" value={value.body} maxLength={6000} rows={6}
            onChange={edit} onSelect={edit} onScroll={edit} required />
        </label>
      </fieldset>
      {!validSupportIntake(value) && <p role="status" className="v-muted text-sm">{t('Remove unsupported characters or shorten your text.')}</p>}
      <ClassroomDraftStatus draft={draft} copy={t} leaveLabel="Leave support editor?" disabled={locked}
        statusLabel={!online ? 'Reconnect to save this draft.' : !draft.dirty && !hasSupportIntake(saved) ? '' : undefined} />
      {action.notice && <div role="alert" className="v-notice v-error">
        <p>{t(action.notice)}</p>
        <RequestReference id={action.requestId} locale={locale} />
      </div>}
      <ProductAction type="submit" variant="primary" disabled={!valid} busy={action.pending} className="justify-self-start">
        {t(submission && !action.pending ? 'Retry creating case' : 'Create case')}
      </ProductAction>
    </form>
  </ProductPanel>;
}

function CaseThread({ client, data: { case: item, items, next, before, draft }, cases, changed, go, t, locale, workspaces, anchor, restore }) {
  const position = useAccountUpdatePosition(client, 'support', cases.saved, { caseId: item.id, after: cases.after, before }, { anchor, restore });
  const workspace = workspaces.find(row => row.id === item.workspaceId);
  return <ProductPanel className="min-w-0 grid gap-4" aria-labelledby="support-case-title">
    <header className="grid gap-2">
      <p className="v-muted text-sm">{t(categories[item.category])} · {t(item.closedAt ? 'Closed' : 'Open')}</p>
      <h2 id="support-case-title" className="text-xl font-semibold break-words">{item.subject}</h2>
      <details className="text-sm">
        <summary>{t('Case details')}</summary>
        <dl className="grid gap-1 mt-2">
          {workspace && <><dt className="v-muted">{t('Workspace')}</dt><dd>{workspace.name}</dd></>}
          <dt className="v-muted">{t('Request reference')}</dt><dd className="break-words">{item.requestId}</dd>
        </dl>
      </details>
    </header>
    <div className="flex flex-wrap gap-2">
      {before !== null && <ProductAction to={threadURL(item.id, cases.after, 'latest')}>{t('Latest messages')}</ProductAction>}
      {next !== null && <ProductAction to={threadURL(item.id, cases.after, next)}>{t('Older messages')}</ProductAction>}
    </div>
    {position.failure && <p className="flex flex-wrap items-center gap-3 v-muted text-sm" role="status">
      {t('This view could not be saved.')} <ProductAction variant="quiet" onClick={position.retry}>{t('Try again')}</ProductAction>
    </p>}
    <div ref={position.box} onScroll={position.onScroll} role="region" aria-label={t('Messages')} tabIndex={0}
      className="min-w-0 max-h-[min(56vh,36rem)] overflow-y-auto">
      <ol className="grid gap-3">
        {items.map(message => <li key={message.sequence} data-support-message={message.sequence} className="min-w-0 rounded-2xl bg-[var(--v-canvas)] p-4">
          <time dateTime={message.sentAt} className="v-muted text-sm">{dateLabel(locale, message.sentAt)}</time>
          <p className="mt-1 whitespace-pre-wrap [overflow-wrap:anywhere]">{message.body}</p>
        </li>)}
      </ol>
    </div>
    <SupportReply key={item.id} {...{ client, item, t, locale, changed }} initial={draft}
      showLatest={before !== null ? () => go(item.id, 'latest') : undefined} />
  </ProductPanel>;
}

function SupportReply({ client, item, initial, t, locale, changed, showLatest }) {
  const field = useRef(null);
  const confirmation = useRef(null);
  const action = useCareerAction();
  const [submission, setSubmission] = useState(null);
  const restoring = useIsRestoring();
  const id = item.id;
  const isClosed = item.closedAt !== null;
  const read = useCallback(() => client.draft(id), [client, id]);
  const write = useCallback((value, commandId, expectedRevision) =>
    client.saveDraft(id, { ...value, commandId, expectedRevision }), [client, id]);
  const validate = useCallback(value => !isClosed && canSaveReply(value), [isClosed]);
  const draft = useClassroomDraft(initial, { write, read, validate, followSaved: true });
  useEffect(() => {
    if (!field.current || draft.dirty) return;
    const { selectionStart, selectionEnd, scrollTop } = draft.saved.value;
    field.current.setSelectionRange(selectionStart, selectionEnd);
    field.current.scrollTop = scrollTop;
  }, [draft.dirty, draft.saved]);
  const update = event => {
    if (restoring || isClosed || submission) return;
    const node = event.currentTarget;
    const next = { text: node.value, selectionStart: node.selectionStart, selectionEnd: node.selectionEnd,
      scrollTop: Math.min(1000000, Math.max(0, Math.round(node.scrollTop))) };
    draft.setValue(current => Object.keys(next).every(key => current[key] === next[key]) ? current : next);
  };
  const send = () => {
    const pending = submission ?? { revision: draft.saved.revision, text: draft.saved.value.text };
    setSubmission(pending);
    return action.run('send:' + pending.revision, async commandId => {
      try {
        const receipt = await client.sendReply(id, { commandId, expectedRevision: pending.revision });
        const before = receipt.sequence < 2147483647 ? receipt.sequence + 1 : null;
        const thread = await client.thread(id, before);
        const saved = thread.items.at(-1);
        if (saved?.sequence !== receipt.sequence || saved.body !== pending.text || thread.draft.revision < receipt.revision) {
          throw Object.assign(new Error('The sent reply could not be confirmed.'), { status: 503 });
        }
        await changed();
        setSubmission(null);
        showLatest?.();
      } catch (error) {
        if (updatesAccessLost(error)) {
          setSubmission(null);
          await changed();
        }
        throw error;
      }
    });
  };
  const close = () => action.run('close:' + id, async commandId => {
    await client.close(id, commandId);
    confirmation.current?.close();
    await changed();
  });
  if (isClosed && !draft.value.text && !submission) return null;
  return <div className="min-w-0 grid gap-3">
    <div className="grid gap-1 text-sm font-medium">
      <label htmlFor="support-case-reply">{t(isClosed ? 'Saved reply draft' : 'Reply')}</label>
      <textarea id="support-case-reply" ref={field} className="v-field" rows={4} maxLength={6000} value={draft.value.text}
        onChange={update} onScroll={update} onSelect={update} readOnly={restoring || isClosed || Boolean(submission) || action.pending} />
    </div>
    {!isClosed && <>
      {!canSaveReply(draft.value) && <p className="v-muted text-sm" role="status">{t('Shorten your text to continue.')}</p>}
      <ClassroomDraftStatus draft={draft} copy={t} leaveLabel="Leave support editor?" />
    </>}
    {(!isClosed || submission) && <div className="flex flex-wrap gap-2">
      <ProductAction variant="primary" busy={action.pending} onClick={send}
        disabled={!submission && (draft.unsettled || draft.phase === 'conflict' || draft.saved.revision < initial.revision || !draft.saved.value.text.trim())}>
        {t(submission && !action.pending ? 'Retry sending reply' : 'Send reply')}
      </ProductAction>
      {!isClosed && <ProductAction disabled={draft.unsettled || action.pending || Boolean(submission)}
        onClick={() => confirmation.current?.showModal()}>{t('Close case')}</ProductAction>}
    </div>}
    {!isClosed && <dialog ref={confirmation} className="v-card v-classroom-dialog" aria-label={t('Close this case?')}>
        <h2 className="font-semibold">{t('Close this case?')}</h2>
        <p className="v-muted">{t('Your messages and saved draft will remain in the case history.')}</p>
        <div className="v-classroom-actions">
          <ProductAction autoFocus onClick={() => confirmation.current.close()}>{t('Cancel')}</ProductAction>
          <ProductAction busy={action.pending} onClick={close}>{t('Close case')}</ProductAction>
        </div>
    </dialog>}
    {action.notice && <div className="v-notice v-error" role="alert">
      <p>{t(action.notice)}</p>
      <RequestReference id={action.requestId} locale={locale} />
    </div>}
  </div>;
}
