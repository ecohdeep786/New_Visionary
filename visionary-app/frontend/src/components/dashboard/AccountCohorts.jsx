import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { useClassroomDraft } from '@/hooks/useClassroomDraft';
import { organizationCopy } from '@/lib/organizationCopy';
import { cohortSelection, cohortsClient, cohortsKey, cohortsPage, cohortSearch, emptyCohortDraft, validCohortDraft } from '@/services/organizationCohortsClient';
import { organizationClient } from '@/services/organizationClient';
import { addCurrentMember, useOrganizationPeople } from '@/hooks/useOrganizationPeople';
import ClassroomDraftStatus from '@/components/dashboard/ClassroomDraftStatus';
import ProductAction from '@/components/ui/ProductAction';
import ProductPanel from '@/components/ui/ProductPanel';
import { SearchField, WorkspaceSkeleton } from '@/components/ui/WorkspaceFeedback';
import ReadRecovery from './ReadRecovery';

const currentAccount = () => firebaseAuth.currentProfile()?.id;
const savedSelection = { view: null, membersAfter: null };
const denied = cause => [401, 403, 404].includes(cause?.status);
const hasDraft = value => Boolean(value.name || value.purpose || value.cohortId);
const menu = [['active', 'Active'], ['archived', 'Archived'], ['all', 'All cohorts']];
const roleNames = { OWNER: 'Owner', ADMIN: 'Administrator', MEMBER: 'Member' };
const messageFor = {
  cohort_name_in_use: 'An active cohort already uses this name.',
  cohort_draft_base_changed: 'This cohort has a newer version. Review it before saving your changes.',
  cohort_members_changed: 'The cohort roster changed. Review the current members.',
  cohort_view_changed: 'Your saved view changed. Review the latest filters.',
  cohort_draft_changed: 'This draft changed on another device.',
};

export default function AccountCohorts({ account, active, locale }) {
  const t = (key, params) => organizationCopy(locale, key, params);
  const allowed = account?.account_features?.organization_cohorts && active && !active.isPersonal &&
    ['OWNER', 'ADMIN'].includes(active.role);
  return <div className="v-page" lang={locale}>
    {allowed ? <ScopedCohorts key={account.id + ':' + active.id} uid={account.id} workspace={active.id} t={t} locale={locale}
      curriculum={account.account_features.organization_curriculum === true} /> :
      <CohortAccess t={t} />}
  </div>;
}

function CohortAccess({ t, error }) {
  return <>
    <header><h1 className="v-title">{t('Cohorts')}</h1></header>
    <ReadRecovery blocked error={error} title={t('Organization records are currently unavailable.')}
      detail={t('Choose an approved organization workspace where you can manage cohorts.')}
      alternative={{ to: '/dashboard/workspaces', label: t('Workspaces') }} />
  </>;
}

function cohortAccess(cache, uid, workspace) {
  const client = cohortsClient(uid, workspace, currentAccount);
  const views = { queryKey: cohortsKey(uid, workspace, savedSelection).slice(0, -1) };
  async function checked(request, signal, reading) {
    try { return await request; }
    catch (error) {
      if (denied(error) && !signal?.aborted) {
        // Keep the rejecting query's error. Stop other pages before clearing their snapshots.
        void cache.cancelQueries({ ...views, predicate: query => query.queryKey.at(-1) !== reading?.at(-1) });
        cache.setQueriesData(views, null);
      }
      throw error;
    }
  }
  return {
    options(selection) {
      const queryKey = cohortsKey(uid, workspace, selection);
      return { queryKey, queryFn: ({ signal }) => checked(client.list(selection, signal), signal, queryKey),
        retry: false, retryOnMount: false, staleTime: 0, structuralSharing: false };
    },
    command: (request, signal) => checked(client.command(request, signal), signal),
  };
}

function ScopedCohorts({ uid, workspace, t, locale, curriculum }) {
  const [params, setParams] = useSearchParams();
  const selection = useMemo(() => cohortSelection(params), [params]);
  const cache = useQueryClient();
  const client = useMemo(() => cohortAccess(cache, uid, workspace), [cache, uid, workspace]);
  const directory = useMemo(() => organizationClient(uid, workspace, currentAccount), [uid, workspace]);
  const query = useQuery(client.options(selection));
  if (denied(query.error) || query.isSuccess && query.data === null) return <CohortAccess t={t} error={query.error} />;
  if (!query.data) return <>
    <header><h1 className="v-title">{t('Cohorts')}</h1></header>
    {query.isError || query.isPaused ? <ReadRecovery title={t('Cohort records could not be confirmed.')}
      error={query.error} offline={query.isPaused} busy={query.isFetching}
      onRetry={() => query.refetch()} retryLabel={t('Refresh cohorts')}
      alternative={selection.view ? { to: '/dashboard/cohorts', label: t('Load saved view') } : undefined} />
      : <WorkspaceSkeleton label={t('Loading cohorts…')} />}
  </>;
  return <CohortWorkspace {...{ uid, workspace, selection, setParams, client, directory, t, locale, curriculum }}
    current={query.data} uncertain={query.isError || query.isPaused} refreshing={query.isFetching} />;
}

function CohortWorkspace({ uid, workspace, selection, setParams, client, directory, t, locale, curriculum, current, uncertain, refreshing }) {
  const cache = useQueryClient();
  const [editorOpen, setEditorOpen] = useState(false);
  const [intent, setIntent] = useState(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState(null);
  const [retry, setRetry] = useState(null);
  const [dialogError, setDialogError] = useState('');
  const dialog = useRef(null);
  const operation = useRef(null);
  const pendingAdds = useRef(new Map());
  useEffect(() => () => operation.current?.abort(), []);
  const { selected, position } = current;
  const currentView = useCallback(() => {
    const view = cache.getQueryCache().find({ queryKey: cohortsKey(uid, workspace, selection), exact: true });
    return view?.isActive() && view.state.status === 'success' && view.state.fetchStatus === 'idle' &&
      view.state.data === current;
  }, [cache, uid, workspace, selection, current]);
  const refresh = useCallback(async (target = selection, signal) => {
    // Confirm the write with a new read that can be cancelled when another view loses access.
    signal?.throwIfAborted();
    const options = client.options(target);
    await cache.cancelQueries({ queryKey: options.queryKey, exact: true });
    signal?.throwIfAborted();
    const next = await cache.fetchQuery(options);
    signal?.throwIfAborted();
    return next;
  }, [cache, client, selection]);
  const readDraft = useCallback(async () => (await refresh()).draft, [refresh]);
  const writeDraft = useCallback((value, commandId, expectedRevision) => {
    if (!currentView()) throw Error('Cohort records could not be confirmed.');
    return client.command({ action: 'draft', commandId, expectedRevision, value });
  }, [client, currentView]);
  const draft = useClassroomDraft(current.draft, { read: readDraft, write: writeDraft,
    validate: value => !uncertain && !refreshing && validCohortDraft(value), followSaved: true });
  const editing = editorOpen || hasDraft(draft.value);
  function matchesRoster(request) {
    if (!selected || selected.archivedAt || selected.id !== request.cohortId || selected.revision !== request.expectedRevision) return false;
    const present = selected.members.some(member => member.id === request.memberId);
    return request.add ? !present : present;
  }
  const staleRetry = retry?.action === 'member' && !matchesRoster(retry);
  const blocked = busy || uncertain || refreshing || draft.unsettled || Boolean(retry && !staleRetry);
  const confirmation = intent?.command;
  const staleConfirmation = confirmation && (confirmation.action === 'archive'
    ? selected?.id !== confirmation.cohortId || selected.revision !== confirmation.expectedRevision
    : current.draft.revision !== confirmation.expectedRevision);
  const editConflict = Boolean(draft.value.cohortId && selected?.id === draft.value.cohortId &&
    selected.revision !== draft.value.baseRevision);
  const canSubmit = draft.saved.value.name.trim() && draft.saved.revision > 0 && !blocked && draft.phase !== 'conflict';

  function body(action, expectedRevision, fields) {
    return { action, expectedRevision, commandId: crypto.randomUUID(), ...fields };
  }

  function openDialog(title, label, command, description) {
    if (blocked) return;
    setStatus(null);
    setDialogError('');
    setIntent({ title, label, command, description });
    dialog.current?.showModal();
  }

  async function perform(request, fromDialog = false) {
    if (operation.current || !currentView() || draft.unsettled) return;
    if (request.action === 'member' && !matchesRoster(request)) return;
    const adding = request.action === 'member' && request.add;
    if (adding) pendingAdds.current.delete(request.memberId);
    const controller = new AbortController();
    operation.current = controller;
    setStatus(null);
    setBusy(true);
    if (fromDialog) setDialogError('');
    const savesSelection = ['position', 'save'].includes(request.action);
    try {
      await client.command(request, controller.signal);
      const next = await refresh(savesSelection ? savedSelection : selection, controller.signal);
      setRetry(null);
      if (request.action === 'save' || request.action === 'draft') setEditorOpen(false);
      if (fromDialog) {
        dialog.current?.close();
        setIntent(null);
      }
      if (savesSelection) {
        const destination = { view: next.position, membersAfter: null };
        cache.setQueryData(cohortsKey(uid, workspace, destination), next);
        setParams(cohortSearch(destination), { replace: true });
      }
      setStatus({ key: request.action === 'position' ? 'Saved to your account' : 'Cohort updated.' });
    } catch (cause) {
      if (controller.signal.aborted) return;
      if (cause?.status === 409 || denied(cause) || cause?.status === 400) {
        setRetry(null);
        dialog.current?.close();
        setIntent(null);
        setStatus({ key: messageFor[cause.code] || 'Review the current cohort and try again.', error: true });
        await cache.invalidateQueries({ queryKey: cohortsKey(uid, workspace, selection) });
      } else if (fromDialog) setDialogError('The change could not be confirmed. Retry the same action.');
      else {
        // Retrying an add must go through the current People page and its eligibility check.
        if (adding) pendingAdds.current.set(request.memberId, request);
        else setRetry(request);
        setStatus({ key: 'The change could not be confirmed. Retry the same action.', error: true });
      }
    } finally {
      operation.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  function changeView(next) {
    return perform(body('position', current.viewRevision, { value: { ...position, ...next } }));
  }

  function beginEdit() {
    setEditorOpen(true);
    draft.setValue({ name: selected.name, purpose: selected.purpose, cohortId: selected.id, baseRevision: selected.revision });
  }

  function changeMember(memberId, add) {
    if (blocked) return;
    const previous = add && pendingAdds.current.get(memberId);
    if (previous && matchesRoster(previous)) return perform(previous);
    return perform(body('member', selected.revision, { cohortId: selected.id, memberId, add }));
  }

  const number = new Intl.NumberFormat(locale);
  return <>
    <header className="flex flex-wrap items-start justify-between gap-4">
      <div><h1 className="v-title">{t('Cohorts')}</h1><p className="v-muted mt-2">{current.workspaceName}</p></div>
      {!editing && <ProductAction variant="primary" disabled={blocked} onClick={() => setEditorOpen(true)}>{t('Create cohort')}</ProductAction>}
    </header>

    {status && <div className={status.error ? 'v-notice v-error' : 'v-muted'} role={status.error ? 'alert' : 'status'}>
      {t(staleRetry ? messageFor.cohort_members_changed : status.key)}
      {retry && !staleRetry && <ProductAction className="ms-3" busy={busy} disabled={uncertain || refreshing}
        onClick={() => perform(retry)}>{t('Retry change')}</ProductAction>}
    </div>}
    {uncertain && <ProductPanel><p role="alert">{t('Cohort records could not be confirmed.')}</p>
      <ProductAction className="mt-4" onClick={() => cache.invalidateQueries({ queryKey: cohortsKey(uid, workspace, selection) })}>{t('Refresh cohorts')}</ProductAction>
    </ProductPanel>}

    {editing && <ProductPanel aria-labelledby="cohort-editor-title">
      <h2 className="text-lg font-medium" id="cohort-editor-title" tabIndex={-1}>{t(draft.value.cohortId ? 'Edit cohort' : 'Create cohort')}</h2>
      <form className="mt-4 grid max-w-xl gap-4" onSubmit={event => {
        event.preventDefault();
        if (canSubmit) openDialog('Save this cohort?', 'Save cohort', body('save', draft.saved.revision, { confirmed: true }), draft.saved.value.name);
      }}>
        <div><label htmlFor="cohort-name" className="block text-sm font-medium">{t('Cohort name')}</label>
          <input className="v-field mt-2" id="cohort-name" maxLength={120} value={draft.value.name} disabled={busy || uncertain}
            onChange={event => draft.setValue({ ...draft.value, name: event.target.value })} /></div>
        <div><label htmlFor="cohort-purpose" className="block text-sm font-medium">{t('Purpose')}</label>
          <textarea className="v-field mt-2" id="cohort-purpose" maxLength={1000} rows={3} value={draft.value.purpose} disabled={busy || uncertain}
            onChange={event => draft.setValue({ ...draft.value, purpose: event.target.value })} /></div>
        {(hasDraft(draft.value) || draft.unsettled || draft.phase === 'conflict') &&
          <ClassroomDraftStatus draft={draft} copy={t} disabled={uncertain || refreshing} leaveLabel="Leave cohort editor?" />}
        {editConflict && <div className="v-notice"><p>{t('This cohort has a newer version. Review it before saving your changes.')}</p>
          {!selected.archivedAt && <ProductAction className="mt-3" disabled={blocked}
            onClick={() => openDialog('Keep edits on the current cohort version?', 'Keep my edits', null, selected.name)}>
            {t('Review against current version')}
          </ProductAction>}
        </div>}
        <div className="flex flex-wrap gap-3">
          <ProductAction type="submit" variant="primary" disabled={!canSubmit || editConflict}>{t('Review cohort')}</ProductAction>
          <ProductAction disabled={blocked} onClick={() => {
            if (!hasDraft(draft.value)) setEditorOpen(false);
            else openDialog('Discard this saved draft?', 'Discard draft',
              body('draft', draft.saved.revision, { value: emptyCohortDraft }), draft.saved.value.name);
          }}>{t(hasDraft(draft.value) ? 'Discard draft' : 'Close editor')}</ProductAction>
        </div>
      </form>
    </ProductPanel>}

    <CohortFilters key={position.status + ':' + position.search} position={position} t={t} blocked={blocked}
      apply={value => changeView({ ...value, after: null })} />
    {current.pageReset && <p className="v-notice" role="status">{t('The earlier page changed. Showing the first page.')}</p>}
    <div className="grid items-start gap-4 xl:grid-cols-2">
      <ProductPanel aria-labelledby="cohort-list-title">
        <h2 className="text-lg font-medium" id="cohort-list-title">{t('Cohort list')}</h2>
        {current.items.length === 0 ? <p className="v-muted mt-4">{t('No cohorts match this view.')}</p> :
          <ul className="divide-y mt-3">
            {current.items.map(row => <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="font-medium break-words">{row.name}</p>
                <p className="v-muted text-sm">{t('Members · {count}', { count: number.format(row.size) })}
                  {row.archivedAt && <> · {t('Archived')}</>}</p>
              </div>
              <ProductAction disabled={blocked || selected?.id === row.id} aria-label={t('Open {name}', { name: row.name })}
                onClick={() => changeView({ cohortId: row.id })}>{t(selected?.id === row.id ? 'Open cohort' : 'View cohort')}</ProductAction>
            </li>)}
          </ul>}
        {(position.after || current.next) && <nav aria-label={t('Cohort pages')} className="flex flex-wrap gap-3 mt-4">
          {position.after && <ProductAction disabled={blocked} onClick={() => changeView({ after: null })}>{t('First page')}</ProductAction>}
          {current.next && <ProductAction disabled={blocked} onClick={() => changeView({ after: current.next })}>{t('Older cohorts')}</ProductAction>}
        </nav>}
      </ProductPanel>
      {selected && <CohortDetail key={selected.id} {...{ uid, workspace, directory, selected, t, blocked, editing, beginEdit, changeMember, curriculum }}
        position={position} close={() => changeView({ cohortId: null })} archive={() => openDialog(
          selected.archivedAt ? 'Restore this cohort?' : 'Archive this cohort?', selected.archivedAt ? 'Restore cohort' : 'Archive cohort',
          body('archive', selected.revision, { cohortId: selected.id, archived: !selected.archivedAt, confirmed: true }), selected.name)} />}
    </div>

    <dialog className="v-card v-classroom-dialog" aria-labelledby="cohort-confirm-title" ref={dialog} onCancel={event => {
      if (busy) event.preventDefault();
    }}>
      <h2 id="cohort-confirm-title">{t(intent?.title)}</h2>
      {intent?.description && <p className="v-muted mt-3 break-words">{intent.description}</p>}
      {dialogError && <p className="v-notice v-error mt-3" role="alert">{t(dialogError)}</p>}
      <div className="v-classroom-actions mt-4">
        <ProductAction disabled={busy} onClick={() => dialog.current?.close()}>{t('Cancel')}</ProductAction>
        <ProductAction busy={busy} disabled={blocked || Boolean(staleConfirmation)} variant="primary" onClick={() => {
          if (blocked || staleConfirmation || !currentView()) return;
          if (intent?.command) void perform(intent.command, true);
          else if (intent && selected && !selected.archivedAt && selected.id === draft.value.cohortId) {
            draft.setValue({ ...draft.value, baseRevision: selected.revision });
            dialog.current?.close();
            setIntent(null);
          }
        }}>{t(dialogError ? 'Retry confirmation' : intent?.label)}</ProductAction>
      </div>
    </dialog>
  </>;
}

function CohortFilters({ position, t, blocked, apply }) {
  const [status, setStatus] = useState(position.status);
  const [search, setSearch] = useState(position.search);
  return <form className="v-filter-bar" onSubmit={event => {
    event.preventDefault();
    if (!blocked) void apply({ status, search: search.trim() });
  }}>
    <div><label className="block text-sm" htmlFor="cohort-status">{t('Cohort status')}</label>
      <select id="cohort-status" className="v-field mt-2" value={status} onChange={event => setStatus(event.target.value)}>
        {menu.map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}
      </select></div>
    <div><label className="block text-sm" id="cohort-search-label" htmlFor="cohort-search">{t('Search cohorts')}</label>
      <SearchField className="mt-2" value={search} onValueChange={setSearch} label={t('Cohort name')} clearLabel={t('Clear search')}
        inputProps={{ id: 'cohort-search', 'aria-labelledby': 'cohort-search-label', maxLength: 80 }} /></div>
    <ProductAction className="self-end" type="submit" disabled={blocked}>{t('Apply filters')}</ProductAction>
  </form>;
}

function CohortDetail({ uid, workspace, directory, selected, t, blocked, editing, beginEdit, changeMember, close, archive, position, curriculum }) {
  const [picker, setPicker] = useState(false);
  const active = selected.archivedAt === null;
  return <ProductPanel aria-labelledby="cohort-detail-title" id="cohort-detail">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0"><h2 id="cohort-detail-title" className="text-lg font-medium break-words">{selected.name}</h2>
        {selected.purpose && <p className="v-muted mt-2 whitespace-pre-wrap break-words">{selected.purpose}</p>}</div>
      <ProductAction disabled={blocked} onClick={close}>{t('Close details')}</ProductAction>
    </div>
    {!active && <p className="v-muted mt-3">{t('Archived')}</p>}
    <div className="flex flex-wrap gap-3 mt-4">
      {active && <ProductAction disabled={blocked || editing} onClick={beginEdit}>{t('Edit cohort')}</ProductAction>}
      <ProductAction disabled={blocked} onClick={archive}>{t(active ? 'Archive cohort' : 'Restore cohort')}</ProductAction>
      {curriculum && <ProductAction disabled={blocked} to={'/dashboard/curriculum?cohortId=' + encodeURIComponent(selected.id)}>
        {t('Cohort curriculum')}
      </ProductAction>}
    </div>
    <h3 className="font-medium mt-6">{t('Cohort members')}</h3>
    {!selected.members.length ? <p className="v-muted mt-3">{t('This cohort has no current members.')}</p> :
      <ul className="divide-y mt-2">
        {selected.members.map(person => <li key={person.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
          <div className="min-w-0"><p className="break-words">{person.name || t('Member name unavailable')}</p>
            <p className="v-muted text-sm">{t(roleNames[person.role])}</p></div>
          {active && <ProductAction disabled={blocked} aria-label={t('Remove {name}', { name: person.name || t('Member') })}
            onClick={() => changeMember(person.id, false)}>{t('Remove member')}</ProductAction>}
        </li>)}
      </ul>}
    {(selected.membersAfter || selected.nextMember) && <nav aria-label={t('Member pages')} className="flex flex-wrap gap-3 mt-3">
      {selected.membersAfter && <ProductAction to={cohortsPage({ view: position, membersAfter: null }) + '#cohort-detail'}>{t('First page')}</ProductAction>}
      {selected.nextMember && <ProductAction to={cohortsPage({ view: position, membersAfter: selected.nextMember }) + '#cohort-detail'}>{t('More members')}</ProductAction>}
    </nav>}
    {active && (picker ? <MemberPicker {...{ uid, workspace, directory, selected, t, blocked }} add={member => changeMember(member, true)} /> :
      <ProductAction className="mt-4" disabled={blocked} onClick={() => setPicker(true)}>{t('Add a person')}</ProductAction>)}
  </ProductPanel>;
}

function MemberPicker({ uid, workspace, directory, selected, t, blocked, add }) {
  const [after, setAfter] = useState(null);
  const [candidate, setCandidate] = useState(null);
  const { query, people, isCurrent } = useOrganizationPeople(uid, workspace, { role: 'all', after }, directory);
  useEffect(() => {
    if (!people) setCandidate(null);
  }, [people]);
  if (!people) return query.isPaused || query.isError
    ? <ReadRecovery error={query.error} offline={query.isPaused} title={t('The workspace roster could not be loaded.')}
      alternative={{ to: '/dashboard/workspaces', label: t('Workspaces') }}
      busy={query.isFetching} onRetry={() => query.refetch()} retryLabel={t('Refresh people')} />
    : <WorkspaceSkeleton label={t('Loading people…')} rows={2} />;
  const candidates = people.entries.filter(person => person.role !== 'GUEST' && !selected.members.some(member => member.id === person.id));
  const valid = candidates.includes(candidate);
  return <form className="mt-4 grid gap-3" onSubmit={event => {
    event.preventDefault();
    if (valid && addCurrentMember(candidate, blocked, isCurrent, add)) setCandidate(null);
  }}>
    <div><label htmlFor="add-cohort-member" className="block text-sm">{t('Workspace member')}</label>
      <select className="v-field mt-2" id="add-cohort-member" value={valid ? candidate.id : ''} onChange={event => setCandidate(candidates.find(person => person.id === event.target.value) ?? null)}>
        <option value="">{t('Choose a person')}</option>
        {candidates.map(person => <option key={person.id} value={person.id}>{person.name || t('Member name unavailable')} · {t(roleNames[person.role])}</option>)}
      </select></div>
    <div className="flex flex-wrap gap-3">
      <ProductAction type="submit" variant="primary" disabled={!valid || blocked}>{t('Add member')}</ProductAction>
      {after && <ProductAction onClick={() => { setCandidate(null); setAfter(null); }}>{t('First page')}</ProductAction>}
      {people.nextCursor && <ProductAction onClick={() => { setCandidate(null); setAfter(people.nextCursor); }}>{t('More people')}</ProductAction>}
    </div>
  </form>;
}
