import { useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import ProductAction from '@/components/ui/ProductAction';
import { useClassroomClient } from '@/hooks/useClassroomClient';
import { useClassroomCommand } from '@/hooks/useClassroomCommand';
import { classroomCopy } from '@/lib/classroomCopy';
import { RetryRead } from './ReadRecovery';

const mayRefresh = query => !(query.state.error?.retryAt > Date.now());

// Keep only the server's deadline across visits. The private class list is
// discarded immediately when Settings unmounts.
const cooldowns = new WeakMap();
async function readClasses(client, { client: cache, queryKey, signal, pageParam }) {
  const key = JSON.stringify(queryKey);
  const deadlines = cooldowns.get(cache);
  const retryAt = deadlines?.get(key);
  if (retryAt > Date.now()) throw Object.assign(Error(), { status: 429, retryAt });
  deadlines?.delete(key);
  try {
    return await client.list(pageParam, signal);
  } catch (error) {
    if (error?.status === 429 && error.retryAt > Date.now()) {
      const pending = cooldowns.get(cache) ?? new Map();
      for (const [scope, until] of pending) if (until <= Date.now()) pending.delete(scope);
      pending.set(key, Math.max(error.retryAt, pending.get(key) ?? 0));
      cooldowns.set(cache, pending);
    }
    throw error;
  }
}

export default function ClassNotifications({ ctx }) {
  const client = useClassroomClient(ctx);
  const command = useClassroomCommand();
  const [status, setStatus] = useState('');
  const t = classroomCopy(ctx.locale);
  const list = useInfiniteQuery({
    queryKey: ['account', ctx.personId, 'class-alerts', ctx.workspaceId],
    queryFn: request => readClasses(client, request),
    initialPageParam: null, getNextPageParam: result => result.nextAfter ?? undefined,
    retry: false, retryOnMount: false, gcTime: 0,
    refetchOnWindowFocus: mayRefresh, refetchOnReconnect: mayRefresh,
  });
  const rows = list.data?.pages.flatMap(page => page.items) ?? [];
  const disabled = list.isFetching || command.readOnly || command.busy;
  async function change(row) {
    const action = row.submissionAlerts ? 'mute' : 'unmute';
    const expectedRevision = row.managementRevision;
    setStatus('');
    await command.run([row.classId, action, expectedRevision].join('/'), async commandId => {
      await client.manage(row.classId, { commandId, action, expectedRevision });
      const result = await list.refetch({ throwOnError: true });
      const current = result.data.pages.flatMap(page => page.items).find(item => item.classId === row.classId);
      if (current?.submissionAlerts !== !row.submissionAlerts) throw Error();
      setStatus(t(row.submissionAlerts ? 'Alerts off for {name}.' : 'Alerts on for {name}.', { name: row.name }));
    });
  }
  if (!list.isError && !list.isPending && !list.data?.pages[0]?.classManagement) return null;
  return <section className="settings-group grid gap-3" id="settings-submissions" aria-labelledby="class-alerts-title">
    <h2 className="settings-section-title" id="class-alerts-title">{t('Class notifications')}</h2>
    <p className="v-muted">{t('Choose which classes send a notification to your inbox when a student submits work.')}</p>
    {list.isPending && <p role="status">{t('Checking your classes…')}</p>}
    {list.isSuccess && rows.length === 0 && <p className="v-muted">{t('No classes yet')}</p>}
    {!list.isError && rows.length > 0 && <div className="class-alert-list">
      {rows.map(row => <label className="preference-switch" key={row.classId}>
        <bdi>{row.name}</bdi>
        <input type="checkbox" role="switch" disabled={disabled}
          checked={row.submissionAlerts} onChange={() => void change(row)} />
      </label>)}
    </div>}
    {list.hasNextPage && !list.isError &&
      <ProductAction disabled={disabled} onClick={() => list.fetchNextPage()}>{t('Load more classes')}</ProductAction>}
    {(list.isError || command.notice) ? <div role="alert">
      <p>{t(command.notice || 'Could not load the class list.')}</p>
      <RetryRead error={list.error} locale={ctx.locale} busy={list.isFetching} label={t('Refresh classroom')}
        onRetry={() => { command.clearNotice(); setStatus(''); void list.refetch({ cancelRefetch: false }); }} />
    </div> : (command.busy || status) && <p className="v-muted" role="status">{command.busy ? t('Saving…') : status}</p>}
  </section>;
}
