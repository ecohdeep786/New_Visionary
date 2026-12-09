import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useWorkspace } from '@/hooks/useWorkspace';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { classroomCopy } from '@/lib/classroomCopy';
import { cohortCopy } from '@/lib/cohortCopy';
import { memberCohortLink, memberCohortSelection, memberCohortsClient, memberCohortsKey } from '@/services/memberCohortsClient';
import { CurriculumDetails } from '@/components/dashboard/ClassroomCurriculumLibrary';
import ProductAction from '@/components/ui/ProductAction';
import ProductPanel from '@/components/ui/ProductPanel';
import RequestReference from '@/components/ui/RequestReference';

const currentAccount = () => firebaseAuth.currentProfile()?.id;

function OpenAssignedLesson({ target, t }) {
  const navigate = useNavigate();
  const { selectWorkspace } = useWorkspace();
  const [opening, setOpening] = useState(false);
  const [failed, setFailed] = useState(false);

  async function open() {
    const from = window.location.href;
    setOpening(true);
    setFailed(false);
    try {
      const selected = await selectWorkspace(target.workspaceId);
      if (window.location.href !== from) return;
      if (selected) navigate('/dashboard/learn?' + new URLSearchParams({ node: target.topicId }));
      else setFailed(true);
    } catch {
      if (window.location.href === from) setFailed(true);
    } finally {
      setOpening(false);
    }
  }

  return <div className="mt-3">
    <ProductAction onClick={open} busy={opening}>{t('Open topic in Learn')}</ProductAction>
    {failed && <p role="alert">{t('Your personal workspace could not be opened. Try again.')}</p>}
  </div>;
}

export default function MemberCohorts({ account, active, locale }) {
  const [params] = useSearchParams();
  const selection = memberCohortSelection(params);
  const { after, cohortId } = selection;
  const t = cohortCopy(locale);
  const classroom = classroomCopy(locale);
  const client = memberCohortsClient(account.id, active.id, currentAccount);
  const cohortPage = useQuery({
    queryKey: memberCohortsKey(account.id, active.id, selection),
    queryFn: ({ signal }) => client.list(selection, signal),
    retry: false, gcTime: 0, staleTime: 0, refetchOnWindowFocus: 'always', refetchOnReconnect: 'always',
  });
  const page = !cohortPage.isError && cohortPage.data;
  const denied = [401, 403, 404].includes(cohortPage.error?.status);
  return <div className="v-page" lang={locale}>
    <header><h1 className="v-title">{t('Your cohorts')}</h1><p className="v-muted">{active.name}</p></header>
    {cohortPage.isPaused && <p role="status">{t('Reconnect to check your cohorts.')}</p>}
    {cohortPage.isPending && !cohortPage.isPaused && <p role="status">{t('Opening your cohorts…')}</p>}
    {cohortPage.isError && <ProductPanel>
      <p role="alert">{t(denied ? 'This cohort or topic is no longer shared with you.' : 'Your cohort records could not be opened.')}</p>
      <RequestReference id={cohortPage.error?.requestId} locale={locale} />
      <div className="mt-3 flex flex-wrap gap-2">
        {cohortId && <ProductAction to={memberCohortLink()}>{t('Your cohorts')}</ProductAction>}
        {denied ? <ProductAction to="/dashboard/workspaces">{t('Workspaces')}</ProductAction>
          : <ProductAction onClick={() => cohortPage.refetch()} busy={cohortPage.isFetching}>{classroom('Retry')}</ProductAction>}
      </div>
    </ProductPanel>}
    {page && <>
      {page.cohort && <ProductAction to={memberCohortLink()}>{t('All your cohorts')}</ProductAction>}
      {page.selected && <ProductPanel aria-labelledby="assigned-curriculum-title">
        <h2 id="assigned-curriculum-title">{t('Assigned topic')}</h2>
        {page.selected.source.status === 'ready' ? <CurriculumDetails material={page.selected.source} t={classroom} /> : <>
          <strong>{page.selected.title}</strong>
          <p role="status">{t('The assigned source is unavailable.')}</p>
        </>}
        {page.selected.learn && <OpenAssignedLesson target={page.selected.learn} t={t} />}
      </ProductPanel>}
      {page.cohort ? <ProductPanel aria-labelledby="assigned-curriculum-list">
        <h2 id="assigned-curriculum-list">{page.cohort.name}</h2>
        {page.items.length ? <ul className="v-classroom-list">{page.items.map(row =>
          <li key={row.id}><ProductAction to={memberCohortLink({ cohortId, after, assignmentId: row.id })}>{row.title}</ProductAction></li>)}</ul>
          : <p className="v-muted">{t('No topics are assigned on this page.')}</p>}
      </ProductPanel> : <ProductPanel aria-labelledby="current-cohorts">
        <h2 id="current-cohorts">{t('Current memberships')}</h2>
        {page.cohorts.length ? <ul className="v-classroom-list">{page.cohorts.map(row =>
          <li key={row.id}><ProductAction to={memberCohortLink({ cohortId: row.id })}>{row.name}</ProductAction></li>)}</ul>
          : <p className="v-muted">{t('No cohorts are shared with you on this page.')}</p>}
      </ProductPanel>}
      {(after || page.nextAfter) && <nav className="flex flex-wrap gap-2" aria-label={t('Cohort pages')}>
        {after && <ProductAction to={memberCohortLink({ cohortId })}>{classroom('First page')}</ProductAction>}
        {page.nextAfter && <ProductAction to={memberCohortLink({ cohortId, after: page.nextAfter })}>{classroom('Next page')}</ProductAction>}
      </nav>}
    </>}
  </div>;
}
