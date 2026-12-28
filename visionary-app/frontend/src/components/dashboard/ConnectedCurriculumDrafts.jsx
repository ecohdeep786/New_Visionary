import { useCallback, useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createAuthTransport } from '@/api/firebase/authTransport';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { classroomCopy } from '@/lib/classroomCopy';
import { deviceTransferCopy } from '@/lib/deviceTransferCopy';
import { useAuth } from '@/lib/AuthContext';
import { useClassroomDraft } from '@/hooks/useClassroomDraft';
import { useQueryReconnect } from '@/hooks/useQueryReconnect';
import { WorkspaceWriteContext } from '@/lib/workspaceWrites';
import { curriculumDraftLink, localMigrationClient } from '@/services/localMigrationClient';
import ProductAction from '@/components/ui/ProductAction';
import ClassroomDraftStatus from './ClassroomDraftStatus';

const transport = createAuthTransport({ basePath: '/api/account/migration/local' });
const currentAccount = () => firebaseAuth.currentProfile()?.id;
const labels = [['chapter', 'Chapter name'], ['topic', 'Topic name'], ['concept', 'Concept name']];
const normalize = value => ({ chapter: value.chapter.trim(), topic: value.topic.trim(), concept: value.concept.trim() });
const valid = value => Object.values(normalize(value)).every(label => label && label.length <= 120 &&
  !/[\u0000-\u001f\u007f\ud800-\udfff]/u.test(label));
const context = (selection) => [selection.board, selection.classLevel].join(' · ');

function OutlineEditor({ draft, client, reload, locale }) {
  const t = key => deviceTransferCopy(locale, key);
  const [interactive, setInteractive] = useState(false);
  useEffect(() => { setInteractive(true); }, []);
  const read = useCallback(async () => {
    const { draft: latest } = await reload();
    return { value: latest.labels, revision: latest.revision };
  }, [reload]);
  const write = useCallback(async (value, commandId, revision) => {
    const saved = await client.saveCurriculumDraft(draft.id, value, commandId, revision);
    return { value: saved.labels, revision: saved.revision };
  }, [client, draft.id]);
  const editor = useClassroomDraft({ value: draft.labels, revision: draft.revision }, { read, write, validate: valid, normalize, followSaved: true });

  return <section aria-labelledby="curriculum-outline-title" className="settings-group">
    <h2 className="settings-section-title" id="curriculum-outline-title">{draft.selection.subject}</h2>
    <p className="v-muted">{context(draft.selection)}</p>
    <fieldset disabled={!interactive || editor.readOnly} className="grid gap-3 mt-3">
      {labels.map(([key, label]) => <label key={key} className="grid gap-1 settings-field-label">
        {t(label)}
        <input className="v-field settings-field" maxLength={120} value={editor.value[key]} required
          onChange={event => { const value = event.target.value; editor.setValue(current => ({ ...current, [key]: value })); }} />
      </label>)}
    </fieldset>
    {draft.mappedConcept && <p className="v-muted break-words mt-3">{t('Earlier concept reference')} · {draft.mappedConcept}</p>}
    <ClassroomDraftStatus draft={editor} copy={label => t(classroomCopy(locale)(label))} leaveLabel="Leave the curriculum draft?" />
  </section>;
}

export default function ConnectedCurriculumDrafts({ workspaceId, selection, locale }) {
  const { account, serverSession } = useAuth();
  const uid = account.id;
  const t = key => deviceTransferCopy(locale, key);
  const cache = useQueryClient();
  const client = useMemo(() => localMigrationClient(uid, workspaceId, currentAccount, transport), [uid, workspaceId]);
  const { draft, after, invalid } = selection;
  const key = useMemo(() => ['account', uid, 'curriculum-drafts', workspaceId, draft ?? null, after ?? null],
    [uid, workspaceId, draft, after]);
  const preload = serverSession?.curriculumDrafts;
  const initial = preload?.workspaceId === workspaceId && preload?.draft === draft && preload?.after === after ? preload : undefined;
  const query = useQuery({ queryKey: key, queryFn: ({ signal }) => client.curriculumDrafts(selection, signal),
    initialData: initial?.data,
    enabled: Boolean(workspaceId) && !invalid, retry: false, staleTime: 5_000,
    refetchOnWindowFocus: 'always', refetchOnReconnect: !draft });
  const { offline, rechecking, refresh } = useQueryReconnect(query.refetch, Boolean(workspaceId && draft) && !invalid, JSON.stringify(key));
  const reload = useCallback(async () => {
    const data = await client.curriculumDrafts({ draft, after });
    cache.setQueryData(key, data);
    return data;
  }, [client, cache, key, draft, after]);
  const unavailable = !workspaceId || invalid || [401, 403, 404].includes(query.error?.status) || initial?.unavailable && !query.data;
  const writeStatus = offline ? 'offline' : query.error && !query.isFetching ? 'retry'
    : rechecking || query.error ? 'checking' : 'ready';

  return <div className="v-page settings-page" lang={locale}>
    <header className="settings-heading">
      <ProductAction to={draft || after ? curriculumDraftLink() : '/dashboard/learn'}>
        {t(draft || after ? 'All earlier curriculum drafts' : 'Back to Learn')}
      </ProductAction>
      <h1 className="v-title">{t('Earlier curriculum drafts')}</h1>
      <p className="v-muted">{t('Private outlines saved to your account.')}</p>
    </header>
    {unavailable ? <p role="status">{t('This curriculum draft is unavailable.')}</p> :
      !query.data && (query.isError || initial?.retry ? <div role="status">
        <p>{t('Earlier curriculum drafts could not be loaded.')}</p>
        <ProductAction onClick={() => query.refetch()}>{t('Try again')}</ProductAction>
      </div> : <p role="status">{t('Loading earlier curriculum drafts…')}</p>)}
    {!unavailable && query.data?.draft && <WorkspaceWriteContext.Provider value={writeStatus}>
      {writeStatus !== 'ready' && <div role="status">
        <p>{t(writeStatus === 'offline' ? 'Reconnect to save changes to this draft.' : writeStatus === 'retry' ?
          'The saved draft could not be checked.' : 'Checking your saved draft…')}</p>
        {writeStatus === 'retry' && <ProductAction onClick={refresh}>{t('Try again')}</ProductAction>}
      </div>}
      <OutlineEditor key={query.data.draft.id} draft={query.data.draft} client={client} reload={reload} locale={locale} />
    </WorkspaceWriteContext.Provider>}
    {!unavailable && query.data?.items && <section className="settings-group" aria-label={t('Earlier curriculum drafts')}>
      {query.data.items.length ? <ul className="grid gap-3">
        {query.data.items.map(item => <li key={item.id} className="break-words">
          <ProductAction to={curriculumDraftLink({ draft: item.id })}>{item.labels.chapter}</ProductAction>
          <p className="v-muted">{item.selection.subject} · {context(item.selection)}</p>
        </li>)}
      </ul> : <p>{t('There are no earlier curriculum drafts.')}</p>}
      {query.data.after && <ProductAction to={curriculumDraftLink({ after: query.data.after })}>{t('More curriculum drafts')}</ProductAction>}
    </section>}
  </div>;
}
