import { SearchField } from '@/components/ui/WorkspaceFeedback';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { useClassroomDraft } from '@/hooks/useClassroomDraft';
import { classroomCopy } from '@/lib/classroomCopy';
import { organizationCopy } from '@/lib/organizationCopy';
import { sameCurriculum, topicSearchSelection } from '@/services/classroomCurriculum';
import { emptyCurriculumDraft, initialCatalogue, initialCurriculumSelection, organizationCurriculumClient,
  organizationCurriculumKey, organizationCurriculumLink, organizationCurriculumParams, organizationCurriculumSelection,
  validAssignmentDraft } from '@/services/organizationCurriculumClient';
import { CurriculumDetails, releaseEdition, releaseLabel, topicPath } from '@/components/dashboard/ClassroomCurriculumLibrary';
import ClassroomDraftStatus from '@/components/dashboard/ClassroomDraftStatus';
import ProductAction from '@/components/ui/ProductAction';
import ProductPanel from '@/components/ui/ProductPanel';
import { WorkspaceSkeleton } from '@/components/ui/WorkspaceFeedback';
import ReadRecovery from './ReadRecovery';
import { privateRead } from '@/lib/privateRead';
const currentAccount = () => firebaseAuth.currentProfile()?.id;
const denied = error => [401, 403, 404].includes(error?.status);
const notices = {
  curriculum_source_changed: 'The published source changed. Choose a current topic to continue.',
  curriculum_cohort_changed: 'The cohort changed. Choose the current cohort to continue.',
  curriculum_already_assigned: 'This topic already has an active assignment for the cohort.',
  curriculum_draft_changed: 'This draft changed on another device.',
  curriculum_view_changed: 'Your saved curriculum view changed.',
  curriculum_assignment_changed: 'The curriculum assignment changed. Review the latest record.',
};
const statuses = [['active', 'Active'], ['withdrawn', 'Withdrawn'], ['all', 'All assignments']];

export default function AccountOrganizationCurriculum({ account, active, locale, library = false }) {
  const t = (key, parameters) => organizationCopy(locale, key, parameters);
  const tc = classroomCopy(locale);
  const title = t(library ? 'Organization content' : 'Curriculum');
  const allowed = account?.account_features?.organization_curriculum && active && !active.isPersonal &&
    ['OWNER', 'ADMIN'].includes(active.role);
  return <div className="v-page" lang={locale}>
    {allowed ? <ScopedCurriculum key={account.id + ':' + active.id} uid={account.id} workspace={active.id}
      {...{ t, tc, title, library }} /> : <CurriculumAccess {...{ t, title, library }} />}
  </div>;
}

function CurriculumAccess({ t, title, library, error }) {
  return <>
    <header><h1 className="v-title">{title}</h1></header>
    <ReadRecovery blocked error={error} title={t('Organization records are currently unavailable.')}
      detail={t(library ? 'Choose an approved organization workspace to browse its catalogue.'
        : 'Choose an approved organization workspace where you can assign curriculum.')}
      alternative={{ to: '/dashboard/workspaces', label: t('Workspaces') }} />
  </>;
}

function ScopedCurriculum({ uid, workspace, t, tc, title, library }) {
  const [params, setParams] = useSearchParams();
  const selection = useMemo(() => organizationCurriculumSelection(params), [params]);
  const client = useMemo(() => organizationCurriculumClient(uid, workspace, currentAccount), [uid, workspace]);
  const query = useQuery({ queryKey: organizationCurriculumKey(uid, workspace, selection),
    queryFn: privateRead(denied, ({ signal }) => client.list(selection, signal)), retry: false, retryOnMount: false });
  if (denied(query.error)) return <CurriculumAccess error={query.error} {...{ t, title, library }} />;
  if (!query.data) return <>
    <header><h1 className="v-title">{title}</h1></header>
    {query.isPaused || query.isError ? <ReadRecovery error={query.error} offline={query.isPaused}
      title={t('Curriculum records could not be confirmed.')}
      busy={query.isFetching} onRetry={() => query.refetch()} retryLabel={t('Refresh curriculum')}
      alternative={selection.view ? { to: library ? '/dashboard/library' : '/dashboard/curriculum', label: t('Load saved view') } : undefined} />
      : <WorkspaceSkeleton label={t('Opening curriculum…')} />}
  </>;
  return <CurriculumWorkspace {...{ client, uid, workspace, selection, setParams, t, tc, title, library }} current={query.data}
    uncertain={query.isError} refreshQuery={query.refetch} />;
}

function CurriculumWorkspace({ client, uid, workspace, selection, setParams, current, uncertain, refreshQuery, t, tc, title, library }) {
  const cache = useQueryClient();
  const [notice, setNotice] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const [pending, setPending] = useState(false);
  const [retry, setRetry] = useState(null);
  const [dialogError, setDialogError] = useState(false);
  const dialog = useRef(null);
  const operation = useRef(null);
  useEffect(() => () => operation.current?.abort(), []);

  const read = useCallback(async (target = selection, signal) => {
    const value = await client.list(target, signal);
    cache.setQueryData(organizationCurriculumKey(uid, workspace, target), value);
    return value;
  }, [cache, client, workspace, selection, uid]);
  const readDraft = useCallback(async () => (await read()).draft, [read]);
  const writeDraft = useCallback((value, commandId, expectedRevision) => client.command({
    action: 'draft', value, commandId, expectedRevision,
  }), [client]);
  const draft = useClassroomDraft(current.draft, { read: readDraft, write: writeDraft, validate: validAssignmentDraft, followSaved: true });
  const { position, catalogue, selected, draftCohort, draftSource } = current;
  const blocked = pending || uncertain || draft.unsettled || Boolean(retry);
  const hasDraft = Boolean(draft.value.cohortId || draft.value.reference);
  const cohortCurrent = draftCohort && !draftCohort.archived && draftCohort.id === draft.value.cohortId &&
    draftCohort.revision === draft.value.cohortRevision;
  const sourceCurrent = draftSource && sameCurriculum(draftSource.reference, draft.value.reference);
  const reviewReady = !blocked && draft.phase !== 'conflict' && draft.saved.revision > 0 && cohortCurrent && sourceCurrent;
  const defaultTarget = current.selectedCohort && !current.selectedCohort.archived ? current.selectedCohort : null;

  const command = (action, expectedRevision, data) => ({ action, expectedRevision, commandId: crypto.randomUUID(), ...data });

  function review(action, revision, data, title, label, detail) {
    if (blocked) return;
    setNotice(null);
    setDialogError(false);
    setConfirm({ body: command(action, revision, data), title, label, detail });
    dialog.current?.showModal();
  }

  async function perform(body, inDialog = false) {
    if (operation.current) return;
    const abort = new AbortController();
    operation.current = abort;
    setPending(true);
    setNotice(null);
    if (inDialog) setDialogError(false);
    const updatesView = body.action === 'position' || body.action === 'assign';
    try {
      await client.command(body, abort.signal);
      const next = await read(updatesView ? { ...initialCurriculumSelection, targetAfter: selection.targetAfter } : selection, abort.signal);
      if (updatesView) {
        const destination = { view: next.position, targetAfter: selection.targetAfter };
        cache.setQueryData(organizationCurriculumKey(uid, workspace, destination), next);
        setParams(organizationCurriculumParams(destination), { replace: true });
      }
      setRetry(null);
      if (inDialog) {
        dialog.current?.close();
        setConfirm(null);
      }
      const success = { position: 'Saved to your account', assign: 'Curriculum assigned', withdraw: 'Curriculum assignment withdrawn' };
      if (success[body.action]) setNotice({ key: success[body.action] });
    } catch (error) {
      if (abort.signal.aborted) return;
      if (error?.status === 409 || denied(error) || error?.status === 400) {
        setRetry(null);
        dialog.current?.close();
        setConfirm(null);
        setNotice({ key: notices[error.code] || 'Review the current curriculum assignment and try again.', error: true });
        await refreshQuery();
      } else if (inDialog) setDialogError(true);
      else {
        setRetry(body);
        setNotice({ key: 'The change could not be confirmed. Retry the same action.', error: true });
      }
    } finally {
      operation.current = null;
      if (!abort.signal.aborted) setPending(false);
    }
  }

  function select(change) {
    return perform(command('position', current.viewRevision, { value: { ...position, ...change } }));
  }

  function pickTopic(material) {
    const target = !draft.value.cohortId ? defaultTarget : null;
    draft.setValue({ ...draft.value, ...(target && { cohortId: target.id, cohortRevision: target.revision }), reference: material.reference });
  }

  function pickCohort(cohort) {
    draft.setValue({ ...draft.value, cohortId: cohort?.id ?? null, cohortRevision: cohort?.revision ?? null });
  }

  const cohortChoices = [draftCohort, current.selectedCohort, ...current.targets.items]
    .filter((row, index, list) => row && list.findIndex(item => item?.id === row.id) === index);
  const picked = draft.value.cohortId ?? defaultTarget?.id ?? '';
  const pickedMaterial = sameCurriculum(draft.value.reference, catalogue.material?.reference ?? null) ? catalogue.material : draftSource;
  const targetLinks = { view: position, targetAfter: null };
  const cataloguePanel = <OrganizationCatalogue {...{ catalogue, blocked, tc, t }} source={position.source}
    onBrowse={source => select({ source })} onAttach={pickTopic}
    assignmentLink={library ? organizationCurriculumLink(targetLinks) : null} />;

  const header = <>
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div><h1 className="v-title">{title}</h1><p className="v-muted mt-2">{current.workspaceName}</p></div>
      {!library && <ProductAction to="/dashboard/library" disabled={blocked}>{t('Browse published sources')}</ProductAction>}
    </header>
    {notice && <div className={notice.error ? 'v-notice v-error' : 'v-muted'} role={notice.error ? 'alert' : 'status'}>
      {t(notice.key)}{retry && <ProductAction className="ms-3" busy={pending} onClick={() => perform(retry)}>{t('Retry change')}</ProductAction>}
    </div>}
    {uncertain && <ProductPanel><p role="alert">{t('Curriculum records could not be confirmed.')}</p>
      <ProductAction className="mt-4" onClick={() => refreshQuery()}>{t('Refresh curriculum')}</ProductAction></ProductPanel>}
    {current.sourceReset && <p className="v-notice" role="status">{t('The published source changed. Choose a current topic to continue.')}</p>}
  </>;
  if (library) return <>{header}{cataloguePanel}</>;

  return <>
    {header}
    <div className="grid items-start gap-4 xl:grid-cols-2">
      {cataloguePanel}
      <ProductPanel aria-labelledby="assign-curriculum-title">
        <h2 id="assign-curriculum-title" className="text-lg font-medium" tabIndex={-1}>{t('Assign to a cohort')}</h2>
        <div className="mt-4"><label className="block text-sm" htmlFor="curriculum-cohort">{t('Cohort')}</label>
          <select id="curriculum-cohort" className="v-field mt-2" value={picked} disabled={pending || uncertain}
            onChange={event => pickCohort(cohortChoices.find(row => row.id === event.target.value))}>
            <option value="">{t('Choose a cohort')}</option>
            {cohortChoices.map(row => <option key={row.id} value={row.id} disabled={row.archived}>{row.name}</option>)}
          </select></div>
        {cohortChoices.length === 0 && <ProductAction className="mt-3" to="/dashboard/cohorts">{t('Create cohort')}</ProductAction>}
        {(selection.targetAfter || current.targets.next) && <nav aria-label={t('Cohort pages')} className="mt-3 flex flex-wrap gap-3">
          {selection.targetAfter && <ProductAction to={organizationCurriculumLink(targetLinks)} disabled={blocked}>{t('First cohort page')}</ProductAction>}
          {current.targets.next && <ProductAction to={organizationCurriculumLink({ ...targetLinks, targetAfter: current.targets.next })}
            disabled={blocked}>{t('More cohorts')}</ProductAction>}
        </nav>}
        {draft.value.cohortId && !cohortCurrent && current.draft.value.cohortId === draft.value.cohortId && <div className="v-notice mt-4">
          <p>{t('The cohort changed. Choose the current cohort to continue.')}</p>
          {draftCohort && !draftCohort.archived && <ProductAction className="mt-3" disabled={blocked} onClick={() => pickCohort(draftCohort)}>
            {t('Use current cohort revision')}
          </ProductAction>}
        </div>}
        <div className="mt-4">
          <h3 className="text-sm font-medium">{t('Selected topic')}</h3>
          {pickedMaterial && draft.value.reference ? <p className="mt-2 break-words">{pickedMaterial.topic.title}</p> :
            <p className="v-muted mt-2">{t(draft.value.reference ? 'The published source changed. Choose a current topic to continue.' :
              'Choose a topic from the published curriculum.')}</p>}
        </div>
        <div className="mt-4">
          {(hasDraft || draft.unsettled || draft.phase === 'conflict') &&
            <ClassroomDraftStatus draft={draft} copy={t} leaveLabel="Leave curriculum assignment draft?" />}
        </div>
        <div className="mt-4 flex flex-wrap gap-3">
          <ProductAction variant="primary" disabled={!reviewReady} onClick={() => review('assign', draft.saved.revision,
            { confirmed: true }, 'Assign this published topic?', 'Confirm assignment', [draftSource.topic.title, draftCohort.name])}>
            {t('Review assignment')}
          </ProductAction>
          {hasDraft && <ProductAction disabled={blocked} onClick={() => review('draft', draft.saved.revision, { value: emptyCurriculumDraft },
            'Discard this saved draft?', 'Discard draft', [])}>{t('Discard draft')}</ProductAction>}
        </div>
      </ProductPanel>
    </div>
    <AssignmentList {...{ current, t, blocked, select }} cohortChoices={cohortChoices} />
    {selected && <ProductPanel aria-labelledby="curriculum-record-title" id="curriculum-record">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 max-w-full"><h2 id="curriculum-record-title" className="text-lg font-medium break-words">{selected.title}</h2>
          <p className="v-muted mt-2">{selected.cohortName} · {t(selected.withdrawnAt ? 'Withdrawn' : 'Active')}</p></div>
        <ProductAction disabled={blocked} onClick={() => select({ assignmentId: null })}>{t('Close details')}</ProductAction>
      </header>
      {selected.cohortArchived && <p className="v-muted mt-3">{t('This cohort is archived.')}</p>}
      <div className="v-classroom-material mt-4">
        {selected.source.status === 'ready' ? <CurriculumDetails material={selected.source} t={tc} /> :
          <p className="v-notice">{tc('The assigned curriculum source is unavailable.')}</p>}
      </div>
      {!selected.withdrawnAt && <ProductAction className="mt-4" disabled={blocked} onClick={() => review('withdraw', selected.revision,
        { assignmentId: selected.id, confirmed: true }, 'Withdraw this assignment?', 'Confirm withdrawal', [selected.title, selected.cohortName])}>
        {t('Withdraw assignment')}
      </ProductAction>}
    </ProductPanel>}
    <dialog ref={dialog} className="v-card v-classroom-dialog" aria-labelledby="confirm-curriculum" onCancel={event => {
      if (pending) event.preventDefault();
    }}>
      <h2 id="confirm-curriculum">{t(confirm?.title)}</h2>
      {confirm?.detail.map((line, index) => <p key={index} className="v-muted mt-2 break-words">{line}</p>)}
      {dialogError && <p className="v-notice v-error mt-3" role="alert">{t('The change could not be confirmed. Retry the same action.')}</p>}
      <div className="v-classroom-actions mt-4">
        <ProductAction disabled={pending} onClick={() => dialog.current?.close()}>{t('Cancel')}</ProductAction>
        <ProductAction variant="primary" busy={pending} onClick={() => confirm && perform(confirm.body, true)}>
          {t(dialogError ? 'Retry confirmation' : confirm?.label)}
        </ProductAction>
      </div>
    </dialog>
  </>;
}

function OrganizationCatalogue({ catalogue, blocked, tc, t, source, onBrowse, onAttach, assignmentLink }) {
  const { releaseId, topicId, query, after } = source;
  return <ProductPanel aria-labelledby="organization-catalogue-title">
    <h2 id="organization-catalogue-title" className="text-lg font-medium">{tc('Published curriculum')}</h2>
    {(releaseId || after) && <div className="flex flex-wrap gap-3 mt-3">
      <ProductAction onClick={() => onBrowse(initialCatalogue)} disabled={blocked}>{tc('All releases')}</ProductAction>
      {topicId && <ProductAction onClick={() => onBrowse({ ...initialCatalogue, releaseId })} disabled={blocked}>{tc('Back to topics')}</ProductAction>}
    </div>}
    {catalogue.material ? <div className="v-classroom-material mt-4">
      <CurriculumDetails material={catalogue.material} t={tc} />
      {assignmentLink
        ? <ProductAction className="mt-3" variant="primary" disabled={blocked} to={assignmentLink}>{t('Open topic in Curriculum')}</ProductAction>
        : <ProductAction className="mt-3" variant="primary" disabled={blocked} onClick={() => onAttach(catalogue.material)}>
          {t('Select this topic')}
        </ProductAction>}
    </div> : catalogue.release ? <>
      <h3 className="font-medium mt-4">{releaseLabel(catalogue.release)}</h3>
      <p className="v-muted mt-2">{releaseEdition(catalogue.release, tc)}</p>
      <form className="mt-4 flex flex-wrap gap-3 items-end" onSubmit={event => {
        event.preventDefault();
        if (!blocked) onBrowse(topicSearchSelection(releaseId, new FormData(event.currentTarget).get('q')));
      }}>
        <SearchField key={releaseId + ':' + query} label={tc('Find a topic')} clearLabel={tc('Clear search')}
          onClear={() => { if (!blocked && query) onBrowse(topicSearchSelection(releaseId)); }}
          defaultValue={query} inputProps={{ id: 'organization-curriculum-search', name: 'q', maxLength: 100, disabled: blocked }} />
        <ProductAction type="submit" disabled={blocked}>{tc('Search topics')}</ProductAction>
      </form>
      {catalogue.topics.length ? <ul className="divide-y mt-4">
        {catalogue.topics.map(item => <li key={item.id} className="py-3">
          <ProductAction className="max-w-full whitespace-normal break-words text-left" disabled={blocked}
            onClick={() => onBrowse({ ...initialCatalogue, releaseId, topicId: item.id })}>
            {item.title}
          </ProductAction><p className="text-sm v-muted mt-1">{topicPath(item)}</p>
        </li>)}
      </ul> : <p className="v-muted mt-4">{tc('No published topics match this search.')}</p>}
    </> : catalogue.releases.length ? <ul className="divide-y mt-4">
      {catalogue.releases.map(release => <li key={release.id} className="py-3">
        <ProductAction className="max-w-full whitespace-normal break-words text-left" disabled={blocked}
          onClick={() => onBrowse({ ...initialCatalogue, releaseId: release.id })}>
          {releaseLabel(release)}
        </ProductAction><p className="text-sm v-muted mt-1">{releaseEdition(release, tc)}</p>
      </li>)}
    </ul> : <p className="v-muted mt-4">{tc('No published curriculum is available.')}</p>}
    {(after || catalogue.nextAfter) && <nav className="mt-4 flex flex-wrap gap-3" aria-label={t('Published source pages')}>
      {after && <ProductAction onClick={() => onBrowse({ ...source, after: null })} disabled={blocked}>{tc('First page')}</ProductAction>}
      {catalogue.nextAfter && <ProductAction onClick={() => onBrowse({ ...source, after: catalogue.nextAfter })} disabled={blocked}>
        {tc('Next page')}
      </ProductAction>}
    </nav>}
  </ProductPanel>;
}

function AssignmentList({ current, t, blocked, select, cohortChoices }) {
  const { position, page } = current;
  return <ProductPanel aria-labelledby="curriculum-list-title">
    <h2 id="curriculum-list-title" className="text-lg font-medium">{t('Curriculum assignments')}</h2>
    <div className="mt-4 flex flex-wrap gap-3">
      <div><label htmlFor="curriculum-assignment-filter" className="block text-sm">{t('Assignment status')}</label>
        <select className="v-field mt-2" id="curriculum-assignment-filter" value={position.status} disabled={blocked}
          onChange={event => select({ status: event.target.value, after: null, assignmentId: null })}>
          {statuses.map(([name, label]) => <option key={name} value={name}>{t(label)}</option>)}
        </select></div>
      <div><label htmlFor="curriculum-cohort-filter" className="block text-sm">{t('Filter by cohort')}</label>
        <select className="v-field mt-2" id="curriculum-cohort-filter" value={position.cohortId ?? ''} disabled={blocked}
          onChange={event => select({ cohortId: event.target.value || null, after: null, assignmentId: null })}>
          <option value="">{t('All cohorts')}</option>
          {cohortChoices.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
        </select></div>
    </div>
    {page.pageReset && <p role="status" className="v-notice mt-4">{t('The earlier page changed. Showing the first page.')}</p>}
    {page.items.length ? <ul className="divide-y mt-3">
      {page.items.map(row => <li className="py-3 flex flex-wrap justify-between items-center gap-3" key={row.id}>
        <div className="min-w-0"><p className="font-medium break-words">{row.title}</p>
          <p className="v-muted text-sm">{row.cohortName} · {t(row.withdrawnAt ? 'Withdrawn' : 'Active')}</p></div>
        <ProductAction disabled={blocked || position.assignmentId === row.id} onClick={() => select({ assignmentId: row.id })}
          aria-label={t('Open {name}', { name: row.title })}>{t('View assignment')}</ProductAction>
      </li>)}
    </ul> : <p className="mt-4 v-muted">{t('No curriculum assignments match this view.')}</p>}
    {(position.after || page.next) && <nav aria-label={t('Assignment pages')} className="mt-4 flex flex-wrap gap-3">
      {position.after && <ProductAction disabled={blocked} onClick={() => select({ after: null })}>{t('First page')}</ProductAction>}
      {page.next && <ProductAction disabled={blocked} onClick={() => select({ after: page.next })}>{t('Older assignments')}</ProductAction>}
    </nav>}
  </ProductPanel>;
}
