import { useCallback, useMemo } from 'react';
import { useIsRestoring, useQuery, useQueryClient } from '@tanstack/react-query';
import { createAuthTransport } from '@/api/firebase/authTransport';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { useAuth } from '@/lib/AuthContext';
import { classroomCopy } from '@/lib/classroomCopy';
import { onboardingLearningContext } from '@/lib/onboardingLearningContext';
import { profileText } from '@/lib/profileCopy';
import { useClassroomDraft } from '@/hooks/useClassroomDraft';
import { localMigrationClient } from '@/services/localMigrationClient';
import ProductAction from '@/components/ui/ProductAction';
import ClassroomDraftStatus from './ClassroomDraftStatus';

const request = createAuthTransport({ basePath: '/api/account/migration/local' });
const currentAccount = () => firebaseAuth.currentProfile()?.id;
const fields = [['stage', 'Learning stage'], ['board', 'Board'], ['classLevel', 'Class level'],
  ['institution', 'Institution'], ['exam', 'Exam'], ['subjectsText', 'Subjects']];
const stageSummary = row => [row.stage, row.board, row.classLevel].filter(Boolean).join(' · ');

function StageDraftEditor({ draft, client, reload, locale }) {
  const restoring = useIsRestoring();
  const t = profileText.bind(null, locale);
  const common = classroomCopy(locale);
  const read = useCallback(async () => {
    const latest = (await reload()).draft;
    if (!latest || latest.id !== draft.id) throw Error('Learning-stage draft unavailable.');
    return { revision: latest.revision, value: latest.fields };
  }, [draft.id, reload]);
  const write = useCallback((value, commandId, revision) => client.saveStageDraft(value, commandId, revision), [client]);
  const editor = useClassroomDraft({ revision: draft.revision, value: draft.fields }, { read, write, followSaved: true });

  return <section className="settings-group" aria-labelledby="stage-draft-title">
    <h2 id="stage-draft-title" className="settings-section-title">{t('Saved learning-stage draft')}</h2>
    <p className="v-muted">{t('Earlier profile')} · {stageSummary(draft.base) || t('No stage recorded')}</p>
    <fieldset className="grid gap-3 mt-3" disabled={restoring || editor.readOnly}>
      {fields.map(([key, label]) => <label key={key} className="grid gap-1 settings-field-label">
        {t(label)}
        <input className="v-field settings-field" maxLength={key === 'subjectsText' ? 500 : 100} value={editor.value[key]}
          onChange={event => { const value = event.target.value; editor.setValue(current => ({ ...current, [key]: value })); }} />
      </label>)}
    </fieldset>
    <ClassroomDraftStatus draft={editor} copy={label => t(common(label))} leaveLabel="Leave the learning-stage draft?" />
  </section>;
}

export default function ConnectedStageProfile({ workspaceId, after, locale }) {
  const { account, serverSession } = useAuth();
  const uid = account.id;
  const cache = useQueryClient();
  const t = profileText.bind(null, locale);
  const client = useMemo(() => localMigrationClient(uid, workspaceId, currentAccount, request), [uid, workspaceId]);
  const key = useMemo(() => ['account', uid, 'stage-profile', workspaceId, after || null], [uid, workspaceId, after]);
  const initial = serverSession?.stageProfile;
  const query = useQuery({ queryKey: key, queryFn: ({ signal }) => client.stageProfile(after, signal),
    initialData: initial?.workspaceId === workspaceId && initial?.after === after ? initial.data : undefined,
    retry: false, staleTime: 5_000, refetchOnWindowFocus: 'always', enabled: Boolean(workspaceId) });
  const reload = useCallback(async () => {
    const result = await client.stageProfile(after);
    cache.setQueryData(key, result);
    return result;
  }, [after, cache, client, key]);
  const context = onboardingLearningContext(account);
  const history = query.data;
  const date = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' });

  return <div className="v-page settings-page account-profile-page" lang={locale}>
    <header className="settings-heading">
      <ProductAction to="/dashboard/profile?section=learning#profile-learning-areas">{t('Your profile')}</ProductAction>
      <h1 className="v-title">{t('Learning-stage records')}</h1>
      <p className="v-muted">{t('Current learning profile')} · {context && stageSummary(context) || t('No stage recorded')}</p>
    </header>
    {!workspaceId && <p role="alert">{t('Your personal workspace is unavailable.')}</p>}
    {workspaceId && !history && (query.isError || initial?.retry ? <div role="status">
      {t('Learning-stage records could not be loaded.')}
      <ProductAction onClick={() => query.refetch()}>{t('Retry')}</ProductAction>
    </div> : <p role="status">{t('Loading learning-stage records…')}</p>)}
    {history?.draft && <StageDraftEditor key={history.draft.id} draft={history.draft} client={client} reload={reload} locale={locale} />}
    {history && <section className="settings-group" aria-labelledby="stage-history-title">
      <h2 id="stage-history-title" className="settings-section-title">{t('Earlier stage history')}</h2>
      {history.transitions.length ? <ul className="grid gap-3 mt-3">
        {history.transitions.map(row => <li key={row.id}>
          <time dateTime={row.notifiedAt}>{date.format(new Date(row.notifiedAt))}</time>
          <p>{stageSummary(row.from) || t('No stage recorded')} → {stageSummary(row.to) || t('No stage recorded')}</p>
          <p className="v-muted">{row.reason || t('Earlier stage record')} · {t('Evidence unverified')}</p>
          {row.classroom && <ProductAction variant="quiet" to={'/dashboard/class/' + row.classroom.id}>{row.classroom.name}</ProductAction>}
          {row.classroom === null && <p className="v-muted">{t('This classroom is no longer available here.')}</p>}
        </li>)}
      </ul> : <p className="v-muted">{t('No earlier stage changes are saved.')}</p>}
      {history.after && <ProductAction to={'/dashboard/profile?view=learning-stage&after=' + history.after}>{t('Earlier changes')}</ProductAction>}
      {after && <ProductAction to="/dashboard/profile?view=learning-stage">{t('Latest changes')}</ProductAction>}
    </section>}
  </div>;
}
