import { useMemo, useState } from 'react';
import { useIsRestoring, useQuery, useQueryClient } from '@tanstack/react-query';
import { createAuthTransport } from '@/api/firebase/authTransport';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { useAuth } from '@/lib/AuthContext';
import { deviceTransferCopy } from '@/lib/deviceTransferCopy';
import { useSettingsAction } from '@/hooks/useSettingsAction';
import { localMigrationClient, mentorHistoryLink } from '@/services/localMigrationClient';
import ProductAction from '@/components/ui/ProductAction';

const request = createAuthTransport({ basePath: '/api/account/migration/local' });
const currentAccount = () => firebaseAuth.currentProfile()?.id;
const filters = [[undefined, 'All records'], ['evidence', 'Learning evidence'], ['event', 'Activity'], ['memory', 'Guide memory']];
const appNames = { LEARN: 'Learn', ASK: 'Ask', PRACTICE: 'Practice', BUILD: 'Build', COMMUNITY: 'Community' };
const actionNames = { view: 'Viewed', start: 'Started', request: 'Requested', response: 'Received a reply', answer: 'Answered',
  save: 'Saved', complete: 'Completed', resume: 'Resumed', delete_memory: 'Cleared memory', remove: 'Removed', report: 'Reported' };

export default function ConnectedMentorHistory({ workspaceId, selection, locale }) {
  const { account, serverSession } = useAuth();
  const uid = account.id;
  const { after, kind } = selection;
  const cache = useQueryClient();
  const restoring = useIsRestoring();
  const t = (key, replacements) => deviceTransferCopy(locale, key, replacements);
  const client = useMemo(() => localMigrationClient(uid, workspaceId, currentAccount, request), [uid, workspaceId]);
  const key = ['account', uid, 'earlier-mentor-history', workspaceId, kind ?? null, after ?? null];
  const initial = serverSession?.mentorHistory;
  const query = useQuery({ queryKey: key, queryFn: ({ signal }) => client.mentorHistory({ after, kind }, signal),
    initialData: initial?.workspaceId === workspaceId && initial?.after === after && initial?.kind === kind ? initial?.data : undefined,
    retry: false, staleTime: 5_000, refetchOnWindowFocus: 'always', enabled: Boolean(workspaceId) });
  const history = query.data;
  const action = useSettingsAction();
  const [confirmClear, setConfirmClear] = useState(false);
  const [lastAction, setLastAction] = useState(null);
  const date = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' });
  async function save(payload) {
    if (!history || after || action.pending || restoring) return;
    setLastAction(payload);
    await action.run(payload, history.settings.revision, async command => {
      try {
        const result = await client.saveMentorSettings(command);
        const confirmed = await client.mentorHistory({ kind });
        cache.setQueryData(key, confirmed);
        if (confirmed.settings.revision !== result.revision || confirmed.settings.restoreEnabled !== result.restoreEnabled ||
            confirmed.settings.memoryClearedAt !== result.memoryClearedAt) {
          throw Object.assign(Error('The settings changed.'), { status: 409 });
        }
        setConfirmClear(false);
      } catch (error) {
        if (error?.status === 409) void query.refetch();
        throw error;
      }
    });
  }

  return <div className="v-page settings-page" lang={locale}>
    <header className="settings-heading">
      <ProductAction to="/dashboard/settings#settings-device-transfer">{t('Device transfer')}</ProductAction>
      <h1 className="v-title">{t('Earlier Guide history')}</h1>
      <p className="v-muted">{t('Records restored from your earlier personal workspace.')}</p>
    </header>
    {!workspaceId && <p role="alert">{t('Your personal workspace is unavailable.')}</p>}
    {workspaceId && !history && (query.isError || initial?.retry ? <div role="status">
      <p>{t('Earlier Guide history could not be loaded.')}</p>
      <ProductAction onClick={() => query.refetch()}>{t('Retry')}</ProductAction>
      {after && <ProductAction to={mentorHistoryLink({ kind })}>{t('Latest records')}</ProductAction>}
    </div> : <p role="status">{t('Loading earlier Guide history…')}</p>)}
    {history && <>
      {!after && <section className="settings-group" aria-labelledby="mentor-history-settings">
        <h2 className="settings-section-title" id="mentor-history-settings">{t('Restore from an earlier device')}</h2>
        <p className="v-muted">{t(history.settings.restoreEnabled
          ? 'You can include earlier Guide records when you review a device transfer.'
          : 'Allow this account to restore earlier evidence, activity, and Guide memory after you review the device copies.')}</p>
        <div className="mt-3 flex flex-wrap gap-3">
          <ProductAction busy={action.pending} disabled={restoring}
            onClick={() => save(history.settings.restoreEnabled ? 'stop-restore' : 'allow-restore')}>
            {t(history.settings.restoreEnabled ? 'Stop allowing restoration' : 'Allow earlier Guide history')}
          </ProductAction>
          {!confirmClear && <ProductAction disabled={action.pending || restoring} onClick={() => setConfirmClear(true)}>{t('Clear saved Guide memory')}</ProductAction>}
        </div>
        {confirmClear && <div className="mt-3" role="group" aria-label={t('Confirm clearing Guide memory')}>
          <p>{t('Clear the restored memory entries from this personal workspace. Your earlier evidence and activity will stay available.')}</p>
          <div className="mt-2 flex flex-wrap gap-3">
            <ProductAction busy={action.pending} disabled={restoring} onClick={() => save('clear-memory')}>{t('Confirm clearing Guide memory')}</ProductAction>
            <ProductAction disabled={action.pending} onClick={() => setConfirmClear(false)}>{t('Cancel')}</ProductAction>
          </div>
        </div>}
        {action.status === 'saved' && <p className="mt-2" role="status">{t(lastAction === 'clear-memory' ? 'Guide memory cleared.' : 'Saved to your account')}</p>}
        {action.status === 'conflict' && <p className="mt-2" role="status">{t('Your history settings changed. Review the latest values.')}</p>}
        {action.status === 'failed' && <div className="mt-2 flex flex-wrap gap-3" role="status">
          <p>{t('The change could not be confirmed.')}</p>
          <ProductAction disabled={action.pending} onClick={() => save(lastAction)}>{t('Retry')}</ProductAction>
        </div>}
      </section>}
      <section className="settings-group" aria-labelledby="earlier-mentor-records">
        <h2 className="settings-section-title" id="earlier-mentor-records">{t('Saved records')}</h2>
        <nav className="mb-3 flex flex-wrap gap-2" aria-label={t('Filter earlier Guide history')}>
          {filters.map(([value, label]) => <ProductAction key={label} to={mentorHistoryLink({ kind: value })}
            aria-current={kind === value ? 'page' : undefined}>{t(label)}</ProductAction>)}
        </nav>
        {history.records.length ? <ul className="grid gap-3">
          {history.records.map(({ id, detail, classroom }) => <li key={id} className="break-words">
            <time className="v-muted" dateTime={detail.at}>{date.format(new Date(detail.at))}</time>
            {detail.kind === 'evidence' ? <>
              <p>{t('Earlier learning evidence')} · {detail.conceptId}</p>
              <p className="v-muted">{t('{correct} of {total} recorded on the earlier device', { correct: detail.correct, total: detail.total })}</p>
              {classroom && <ProductAction variant="quiet" to={'/dashboard/class/' + classroom.id}>{classroom.name}</ProductAction>}
              {classroom === null && <p className="v-muted">{t('This classroom is no longer available here.')}</p>}
            </> : <>
              <p>{t(appNames[detail.app])} · {t(actionNames[detail.action])}</p>
              <p className="v-muted">{t(detail.kind === 'memory' ? 'Earlier Guide memory' : 'Earlier activity')}
                {detail.kind === 'memory' && detail.conceptId ? ' · ' + detail.conceptId : ''}</p>
            </>}
          </li>)}
        </ul> : <p className="v-muted">{t('No earlier records are saved here.')}</p>}
        <div className="mt-3 flex flex-wrap gap-2">
          {after && <ProductAction to={mentorHistoryLink({ kind })}>{t('Latest records')}</ProductAction>}
          {history.after && <ProductAction to={mentorHistoryLink({ kind, after: history.after })}>{t('Older records')}</ProductAction>}
        </div>
      </section>
    </>}
  </div>;
}
