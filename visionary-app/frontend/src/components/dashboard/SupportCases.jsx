import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { useWorkspace } from '@/hooks/useWorkspace';
import { useCareerAction } from '@/hooks/useCareerAction';
import { useClassroomDraft } from '@/hooks/useClassroomDraft';
import { useAccountUpdatePosition } from '@/hooks/useAccountUpdatePosition';
import { accountUpdatesCopy } from '@/lib/accountUpdatesCopy';
import { accountUpdatesClient, casesSelection, loadSupportPage, supportCategories, supportKey, updatesAccessLost, updatesURL } from '@/services/accountUpdatesClient';
import ProductAction from '@/components/ui/ProductAction';
import ProductPanel from '@/components/ui/ProductPanel';
import ClassroomDraftStatus from './ClassroomDraftStatus';

const path = '/dashboard/support';
const byteSize = value => new TextEncoder().encode(value).length;
const canSaveReply = value => byteSize(value.text) <= 6000;
const categories = { account: 'Account', workspace: 'Workspace', learning: 'Learning', billing: 'Billing', other: 'Other' };
const dateLabel = (locale, value) => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(value));
const threadURL = (id, after, before) => updatesURL(path, { case: id, after, before });

export default function SupportCases() {
  const { ctx, active, workspaces } = useWorkspace();
  return ctx && <CasesPage key={ctx.personId} {...{ ctx, active, workspaces }} />;
}

function CasesPage({ ctx: { personId, locale }, active, workspaces }) {
  const [search] = useSearchParams();
  const navigate = useNavigate();
  const cache = useQueryClient();
  const client = useMemo(() => accountUpdatesClient(personId, () => firebaseAuth.currentProfile()?.id), [personId]);
  const selection = casesSelection(search);
  const query = useQuery({ queryKey: supportKey(personId, selection),
    queryFn: ({ signal }) => loadSupportPage(client, selection, signal), retry: false, retryOnMount: false, refetchInterval: 15000 });
  const data = updatesAccessLost(query.error) ? null : query.data;
  const t = accountUpdatesCopy(locale);
  const activeThread = data?.thread;
  const caseId = activeThread?.case.id;
  const after = data?.cases.after;
  const before = activeThread?.before;
  useEffect(() => {
    if (caseId && !selection.caseId && !selection.after) {
      cache.setQueryData(supportKey(personId, { caseId, after, before: before?.toString() ?? null, creating: false }), data);
      navigate(threadURL(caseId, after, before), { replace: true, preventScrollReset: true });
    }
  }, [after, before, cache, caseId, data, navigate, personId, selection.after, selection.caseId]);
  const changed = () => cache.invalidateQueries({ queryKey: ['account', personId, 'support'] });
  const go = (id, messagePage) => navigate(threadURL(id, after, messagePage));
  return <div className="v-page v-support-page grid gap-5" lang={locale}>
    <header className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="v-title">{t('Support')}</h1>
      <ProductAction to={path + '?topics=1'} variant="quiet">{t('Help topics')}</ProductAction>
    </header>
    {!data ? <ProductPanel className="grid gap-3" role="status">
      <p>{t(query.error ? updatesAccessLost(query.error) ? 'This account record is unavailable.' : 'Your account records could not be refreshed.' : 'Checking your account…')}</p>
      {query.error && <ProductAction className="justify-self-start" onClick={() => query.refetch()}>{t('Try again')}</ProductAction>}
      {selection.caseId && <ProductAction to={path} className="justify-self-start">{t('Support cases')}</ProductAction>}
    </ProductPanel> : <div className="grid min-w-0 gap-5 lg:grid-cols-[minmax(14rem,1fr)_minmax(0,2.3fr)]">
      <ProductPanel as="aside" className="grid gap-3 self-start" aria-label={t('Support cases')}>
        <h2 className="text-lg font-semibold">{t('Support cases')}</h2>
        <ProductAction to={updatesURL(path, { new: 1, after })} className="justify-self-start" variant="primary">{t('New case')}</ProductAction>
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
        ? <NewCase client={client} workspaceId={active.id} t={t} onOpen={async id => { await changed(); go(id); }} />
        : <CaseThread key={JSON.stringify([caseId, after, before])} {...{ client, t, locale, workspaces, changed }}
          data={activeThread} cases={data.cases} go={go} />}
    </div>}
    {data && query.error && <p className="v-notice" role="status">{t('Your account records could not be refreshed.')}</p>}
  </div>;
}

function NewCase({ client, workspaceId, t, onOpen }) {
  const [values, setValues] = useState({ subject: '', category: 'account', body: '' });
  const action = useCareerAction();
  const set = event => setValues(current => ({ ...current, [event.target.name]: event.target.value }));
  const tooLong = byteSize(values.subject) > 180 || byteSize(values.body) > 6000;
  const valid = !tooLong && values.subject.trim() && values.body.trim();
  const submit = event => {
    event.preventDefault();
    if (!valid) return;
    const input = { ...values, subject: values.subject.trim(), body: values.body.trim(), workspaceId };
    void action.run(JSON.stringify(input), async commandId => { const { id } = await client.open({ ...input, commandId }); await onOpen(id); });
  };
  return <ProductPanel className="min-w-0" aria-labelledby="support-new-case">
    <form className="grid gap-4" onSubmit={submit}>
      <h2 id="support-new-case" className="text-lg font-semibold">{t('New case')}</h2>
      <fieldset className="grid gap-4" disabled={action.pending}>
        <div className="grid gap-1 text-sm font-medium">
          <label htmlFor="support-case-category">{t('Category')}</label>
          <select className="v-field" name="category" id="support-case-category" value={values.category} onChange={set}>
            {supportCategories.map(category => <option key={category} value={category}>{t(categories[category])}</option>)}
          </select>
        </div>
        <label className="grid gap-1 text-sm font-medium">{t('Subject')}
          <input className="v-field" name="subject" value={values.subject} maxLength={180} onChange={set} required />
        </label>
        <label className="grid gap-1 text-sm font-medium">{t('Describe what happened')}
          <textarea className="v-field" name="body" value={values.body} maxLength={6000} rows={6} onChange={set} required />
        </label>
      </fieldset>
      {tooLong && <p role="status" className="v-muted text-sm">{t('Shorten your text to continue.')}</p>}
      {action.notice && <p role="alert" className="v-notice v-error">{t(action.notice)}</p>}
      <ProductAction type="submit" variant="primary" disabled={!valid} busy={action.pending} className="justify-self-start">
        {t('Create case')}
      </ProductAction>
    </form>
  </ProductPanel>;
}

function CaseThread({ client, data: { case: item, items, next, before, draft }, cases, changed, go, t, locale, workspaces }) {
  const position = useAccountUpdatePosition(client, 'support', cases.saved, { caseId: item.id, after: cases.after, before });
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
      className="max-h-[min(56vh,36rem)] overflow-y-auto">
      <ol className="grid gap-3">
        {items.map(message => <li key={message.sequence} className="rounded-2xl bg-[var(--v-canvas)] p-4">
          <time dateTime={message.sentAt} className="v-muted text-sm">{dateLabel(locale, message.sentAt)}</time>
          <p className="mt-1 whitespace-pre-wrap break-words">{message.body}</p>
        </li>)}
      </ol>
    </div>
    <SupportReply key={item.id} {...{ client, item, t, changed }} initial={draft}
      showLatest={before !== null ? () => go(item.id, 'latest') : undefined} />
  </ProductPanel>;
}

function SupportReply({ client, item, initial, t, changed, showLatest }) {
  const field = useRef(null);
  const confirmation = useRef(null);
  const action = useCareerAction();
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
    if (isClosed) return;
    const node = event.currentTarget;
    const next = { text: node.value, selectionStart: node.selectionStart, selectionEnd: node.selectionEnd,
      scrollTop: Math.min(1000000, Math.max(0, Math.round(node.scrollTop))) };
    draft.setValue(current => Object.keys(next).every(key => current[key] === next[key]) ? current : next);
  };
  const send = () => action.run('send:' + draft.saved.revision, async commandId => {
    await client.sendReply(id, { commandId, expectedRevision: draft.saved.revision });
    await changed();
    showLatest?.();
  });
  const close = () => action.run('close:' + id, async commandId => {
    await client.close(id, commandId);
    confirmation.current?.close();
    await changed();
  });
  if (isClosed && !draft.value.text) return null;
  return <div className="min-w-0 grid gap-3">
    <div className="grid gap-1 text-sm font-medium">
      <label htmlFor="support-case-reply">{t(isClosed ? 'Saved reply draft' : 'Reply')}</label>
      <textarea id="support-case-reply" ref={field} className="v-field" rows={4} maxLength={6000} value={draft.value.text}
        onChange={update} onScroll={update} onSelect={update} readOnly={isClosed || action.pending} />
    </div>
    {!isClosed && <>
      {!canSaveReply(draft.value) && <p className="v-muted text-sm" role="status">{t('Shorten your text to continue.')}</p>}
      <ClassroomDraftStatus draft={draft} copy={t} leaveLabel="Leave support editor?" />
      <div className="flex flex-wrap gap-2">
        <ProductAction variant="primary" busy={action.pending} onClick={send}
          disabled={draft.unsettled || draft.phase === 'conflict' || draft.saved.revision < initial.revision || !draft.saved.value.text.trim()}>
          {t('Send reply')}
        </ProductAction>
        <ProductAction disabled={draft.unsettled || action.pending} onClick={() => confirmation.current?.showModal()}>{t('Close case')}</ProductAction>
      </div>
      <dialog ref={confirmation} className="v-card v-classroom-dialog" aria-label={t('Close this case?')}>
        <h2 className="font-semibold">{t('Close this case?')}</h2>
        <p className="v-muted">{t('Your messages and saved draft will remain in the case history.')}</p>
        <div className="v-classroom-actions">
          <ProductAction autoFocus onClick={() => confirmation.current.close()}>{t('Cancel')}</ProductAction>
          <ProductAction busy={action.pending} onClick={close}>{t('Close case')}</ProductAction>
        </div>
      </dialog>
    </>}
    {action.notice && <p className="v-notice v-error" role="alert">{t(action.notice)}</p>}
  </div>;
}
