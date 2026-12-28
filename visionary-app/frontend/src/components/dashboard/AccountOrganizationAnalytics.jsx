import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { useQueryReconnect } from '@/hooks/useQueryReconnect';
import { workspaceWriteAllowed } from '@/lib/workspaceWrites';
import { workspaceText } from '@/lib/workspaceStrings';
import { WorkspaceSkeleton } from '@/components/ui/WorkspaceFeedback';
import ReadRecovery, { RetryRead } from './ReadRecovery';
import { organizationCopy } from '@/lib/organizationCopy';
import { analyticsPeriods, organizationAnalyticsClient, organizationAnalyticsKey, organizationAnalyticsLink,
  organizationAnalyticsSelection } from '@/services/organizationAnalyticsClient';
import ProductAction from '@/components/ui/ProductAction';
import ProductPanel from '@/components/ui/ProductPanel';
import OrganizationReportExport from './OrganizationReportExport';
import { privateRead } from '@/lib/privateRead';
const currentAccount = () => firebaseAuth.currentProfile()?.id;
const unauthorized = error => [401, 403, 404].includes(error?.status);
const sources = { all: 'All activity', cohorts: 'Cohort activity', curriculum: 'Curriculum activity' };
const activityLabels = { cohortChanges: 'Cohort changes', assigned: 'Topics assigned', withdrawn: 'Assignments withdrawn' };
const activityTypes = source => source === 'cohorts' ? ['cohortChanges'] :
  source === 'curriculum' ? ['assigned', 'withdrawn'] : Object.keys(activityLabels);

export default function AccountOrganizationAnalytics({ account, active, locale, area }) {
  const t = (name, params) => organizationCopy(locale, name, params);
  const mode = area === 'insights' ? 'insights' : 'analytics';
  const title = workspaceText(locale, 'insights');
  const canRead = account?.account_features?.organization_analytics && active && !active.isPersonal && ['OWNER', 'ADMIN'].includes(active.role);
  return <div className="v-page" lang={locale}>
    {canRead ? <AnalyticsPage key={account.id + ':' + active.id + ':' + mode} uid={account.id} workspace={active.id}
      canExport={account.account_features.organization_report_exports === true} {...{ mode, locale, t, title }} /> :
      <AnalyticsAccess {...{ t, title }} />}
  </div>;
}

function AnalyticsAccess({ t, title, error }) {
  return <>
    <header><h1 className="v-title">{title}</h1></header>
    <ReadRecovery blocked error={error} title={t('Organization records are currently unavailable.')}
      detail={t('Choose an approved organization workspace where you can view analytics.')}
      alternative={{ to: '/dashboard/workspaces', label: t('Workspaces') }} />
  </>;
}

function AnalyticsPage({ uid, workspace, mode, locale, t, title, canExport }) {
  const [params] = useSearchParams();
  const selection = useMemo(() => organizationAnalyticsSelection(params), [params]);
  const client = useMemo(() => organizationAnalyticsClient(uid, workspace, currentAccount), [uid, workspace]);
  const key = organizationAnalyticsKey(uid, workspace, mode, selection);
  const query = useQuery({ queryKey: key, queryFn: privateRead(unauthorized, ({ signal }) => client.list(mode, selection, signal)),
    retry: false, retryOnMount: false, refetchOnReconnect: false });
  const { offline, rechecking, refresh } = useQueryReconnect(query.refetch, true, JSON.stringify(key));
  const writeStatus = offline ? 'offline' : query.error && !query.isFetching ? 'retry'
    : rechecking || query.error ? 'checking' : 'ready';
  if (unauthorized(query.error)) return <AnalyticsAccess error={query.error} {...{ t, title }} />;
  if (!query.data || query.error?.status === 409) return <>
    <header><h1 className="v-title">{title}</h1></header>
    {offline || query.isError ? <ReadRecovery offline={offline} error={query.error}
      title={t('The analytics snapshot could not be loaded.')} busy={query.isFetching}
      onRetry={refresh} retryLabel={t('Refresh analytics')}
      alternative={selection.position ? { to: '/dashboard/' + mode, label: t('Load saved view') } : undefined} />
      : <WorkspaceSkeleton label={t('Loading analytics…')} />}
  </>;
  return <AnalyticsWorkspace {...{ uid, workspace, mode, locale, t, title, client, selection, canExport }}
    data={query.data} error={query.error} {...{ refresh, writeStatus }} />;
}

function AnalyticsWorkspace({ uid, workspace, mode, locale, t, title, client, selection, data, error, refresh, writeStatus, canExport }) {
  const navigate = useNavigate();
  const cache = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const [retry, setRetry] = useState(null);
  const operation = useRef(null);
  useEffect(() => () => operation.current?.abort(), []);
  const { filters, position, history, report, insights, targets } = data;
  const current = useMemo(() => ({ position, filters, targetAfter: selection.targetAfter }), [position, filters, selection.targetAfter]);
  useEffect(() => {
    if (writeStatus !== 'ready' || selection.position || !position.snapshotId) return;
    cache.setQueryData(organizationAnalyticsKey(uid, workspace, mode, current), data);
    navigate(organizationAnalyticsLink(mode, current), { replace: true, preventScrollReset: true });
  }, [cache, current, data, mode, navigate, position.snapshotId, selection.position, uid, workspace, writeStatus]);
  const readOnly = !workspaceWriteAllowed(writeStatus);
  const blocked = readOnly || busy || Boolean(retry);

  const send = useCallback(async body => {
    if (!workspaceWriteAllowed(writeStatus) || operation.current) return;
    const controller = new AbortController();
    operation.current = controller;
    setBusy(true);
    setNotice(null);
    try {
      const receipt = await client.command(body, controller.signal);
      const latest = { position: null, filters: null, targetAfter: selection.targetAfter };
      const next = await client.list(mode, latest, controller.signal);
      const capturing = body.action === 'capture';
      const submitted = capturing ? body.filters : body.position;
      const confirmed = capturing ? next.filters : next.position;
      if (next.revision !== receipt.revision || next.position.snapshotId !== receipt.snapshotId ||
          Object.entries(submitted).some(([field, value]) => confirmed[field] !== value)) {
        throw Object.assign(new Error('The analytics view changed during readback.'), { status: 409 });
      }
      const destination = { ...latest, position: next.position, filters: next.filters };
      cache.setQueryData(organizationAnalyticsKey(uid, workspace, mode, destination), next);
      cache.setQueryData(organizationAnalyticsKey(uid, workspace, mode, latest), next);
      setRetry(null);
      setNotice({ text: capturing ? 'Snapshot captured and saved' : 'Saved to your account' });
      navigate(organizationAnalyticsLink(mode, destination), { replace: true, preventScrollReset: true });
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error?.status === 409 || unauthorized(error) || error?.status === 400) {
        setRetry(null);
        setNotice({ text: 'The saved analytics view changed. Review the current snapshot.', error: true });
        await refresh();
      } else {
        setRetry(body);
        setNotice({ text: 'The change could not be confirmed. Retry the same action.', error: true });
      }
    } finally {
      operation.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }, [cache, client, mode, navigate, refresh, selection.targetAfter, uid, workspace, writeStatus]);

  function command(action, payload) {
    return send({ action, commandId: crypto.randomUUID(), expectedRevision: data.revision, ...payload });
  }

  function show(detail, activityAfter = null) {
    return command('position', { position: { ...position, detail, activityAfter } });
  }

  function open(snapshotId) {
    return command('position', { position: { ...position, snapshotId, detail: position.detail, activityAfter: null } });
  }

  const cohorts = report?.cohortId && !targets.items.some(item => item.id === report.cohortId)
    ? [{ id: report.cohortId, name: report.cohortName, archived: false }, ...targets.items] : targets.items;
  const formatDay = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' });
  const formatTime = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' });
  const formatNumber = new Intl.NumberFormat(locale);
  const time = value => formatTime.format(new Date(value));
  const date = value => formatDay.format(new Date(value));
  const number = value => formatNumber.format(value);

  return <>
    <header><h1 className="v-title">{title}</h1><p className="v-muted mt-2 [overflow-wrap:anywhere]">{data.workspaceName}</p></header>
    <nav className="flex flex-wrap gap-3" aria-label={t('Analytics views')}>
      <ProductAction to={organizationAnalyticsLink('analytics', current)} aria-current={mode === 'analytics' ? 'page' : undefined}>{t('Analysis')}</ProductAction>
      <ProductAction to={organizationAnalyticsLink('insights', current)} aria-current={mode === 'insights' ? 'page' : undefined}>{t('Highlights')}</ProductAction>
    </nav>

    {readOnly && <ProductPanel className="grid gap-2">
      <p role="status">{t(writeStatus === 'offline' ? 'You are offline. Reconnect to change this analytics view.'
        : writeStatus === 'retry' ? 'Your analytics view could not be checked. Refresh before making changes.'
        : 'Checking your saved analytics view…')}</p>
      {writeStatus === 'retry' && <RetryRead className="justify-self-start" locale={locale} error={error} onRetry={refresh} label={t('Refresh analytics')} />}
    </ProductPanel>}

    <ProductPanel aria-labelledby="analytics-filter-title">
      <h2 id="analytics-filter-title" className="text-lg font-medium">{t('Snapshot filters')}</h2>
      <form key={[filters.period, filters.cohortId, filters.source].join(':')} className="mt-4 flex flex-wrap items-end gap-3"
        onSubmit={event => {
          event.preventDefault();
          if (blocked) return;
          const form = new FormData(event.currentTarget);
          void command('capture', { filters: { period: Number(form.get('period')), cohortId: form.get('cohortId') || null, source: form.get('source') } });
        }}>
        <div><label className="block text-sm" htmlFor="analytics-period">{t('Period')}</label>
          <select id="analytics-period" className="v-field mt-2" name="period" defaultValue={filters.period} disabled={readOnly}>
            {analyticsPeriods.map(days => <option key={days} value={days}>{t('Last {days} days', { days })}</option>)}
          </select></div>
        <div><label className="block text-sm" htmlFor="analytics-cohort">{t('Cohort')}</label>
          <select id="analytics-cohort" className="v-field mt-2" name="cohortId" defaultValue={filters.cohortId ?? ''} disabled={readOnly}>
            <option value="">{t('All cohorts')}</option>
            {cohorts.map(item => <option key={item.id} value={item.id}>{item.name}{item.archived ? ' · ' + t('Archived') : ''}</option>)}
          </select></div>
        <div><label className="block text-sm" htmlFor="analytics-source">{t('Activity source')}</label>
          <select id="analytics-source" className="v-field mt-2" name="source" defaultValue={filters.source} disabled={readOnly}>
            {Object.entries(sources).map(([id, label]) => <option key={id} value={id}>{t(label)}</option>)}
          </select></div>
        <ProductAction type="submit" variant="primary" disabled={blocked} busy={busy}>{t('Capture snapshot')}</ProductAction>
      </form>
      {(selection.targetAfter || targets.next) && <nav className="mt-4 flex flex-wrap gap-3" aria-label={t('Cohort pages')}>
        {selection.targetAfter && <ProductAction to={organizationAnalyticsLink(mode, { ...current, targetAfter: null })}>{t('First cohort page')}</ProductAction>}
        {targets.next && <ProductAction to={organizationAnalyticsLink(mode, { ...current, targetAfter: targets.next })}>{t('More cohorts')}</ProductAction>}
      </nav>}
    </ProductPanel>
    {notice && (!readOnly || notice.error) && <div className={notice.error ? 'v-notice v-error' : 'v-muted'} role={notice.error ? 'alert' : 'status'}>
      {t(notice.text)} {retry && <ProductAction onClick={() => send(retry)} busy={busy} disabled={readOnly}>{t('Retry change')}</ProductAction>}
    </div>}

    {report ? <>
      <ProductPanel aria-labelledby="analytics-snapshot-title">
        <h2 id="analytics-snapshot-title" className="text-lg font-medium">{t('Saved snapshot')}</h2>
        <p className="mt-2 v-muted [overflow-wrap:anywhere]">{report.cohortName ?? t('All cohorts')} · {t(sources[report.source])}</p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div><p className="text-sm v-muted">{t('Period starts')}</p><time dateTime={report.periodStart}>{t('{date} UTC', { date: time(report.periodStart) })}</time></div>
          <div><p className="text-sm v-muted">{t('Captured through')}</p><time dateTime={report.capturedAt}>{t('{date} UTC', { date: time(report.capturedAt) })}</time></div>
        </div>
        <details className="mt-4 text-sm">
          <summary>{t('Source revision')}</summary>
          <code className="mt-2 block break-all">{report.sourceRevision}</code>
        </details>
        <div className="flex flex-wrap gap-3 mt-4">
          <ProductAction disabled={blocked || position.detail === 'summary'} onClick={() => show('summary')}>{t('Summary')}</ProductAction>
          <ProductAction disabled={blocked || position.detail === 'activity'} onClick={() => show('activity')}>{t('Activity by day')}</ProductAction>
        </div>
      </ProductPanel>
      {report.activity ? <ActivityTable {...{ report, t, number, date, blocked, show }} /> :
        <ReportSummary {...{ report, insights, t, number, date }} />}
    </> : <ProductPanel><p className="v-muted">{t('Capture a snapshot to see recorded activity for the selected period.')}</p></ProductPanel>}

    {report && canExport && <OrganizationReportExport key={report.id + ':' + report.sourceRevision}
      {...{ uid, workspace, report, locale, writeStatus }} />}

    <ProductPanel aria-labelledby="analytics-history-title">
      <h2 id="analytics-history-title" className="text-lg font-medium">{t('Snapshot history')}</h2>
      {history.items.length ? <ul className="mt-3 divide-y">
        {history.items.map(item => <li className="py-3 flex flex-wrap justify-between items-center gap-3" key={item.id}>
          <div className="min-w-0 max-w-full">
            <p className="font-medium [overflow-wrap:anywhere]">{item.cohortName ?? t('All cohorts')} · {t(sources[item.source])}</p>
            <p className="v-muted text-sm">{t('Last {days} days', { days: item.period })} · {t('{date} UTC', { date: time(item.capturedAt) })}</p>
          </div>
          <ProductAction disabled={blocked || position.snapshotId === item.id} onClick={() => open(item.id)}>
            {t(position.snapshotId === item.id ? 'Open snapshot' : 'View snapshot')}
          </ProductAction>
        </li>)}
      </ul> : <p className="v-muted mt-3">{t('No saved snapshots on this page.')}</p>}
      {(position.historyAfter || history.next) && <nav className="mt-4 flex flex-wrap gap-3" aria-label={t('Snapshot pages')}>
        {position.historyAfter && <ProductAction disabled={blocked} onClick={() => command('position', { position: { ...position, historyAfter: null } })}>
          {t('First page')}
        </ProductAction>}
        {history.next && <ProductAction disabled={blocked} onClick={() => command('position', { position: { ...position, historyAfter: history.next } })}>
          {t('Older snapshots')}
        </ProductAction>}
      </nav>}
    </ProductPanel>
  </>;
}

function ReportSummary({ report, insights, t, number, date }) {
  const { metrics } = report;
  const categories = activityTypes(report.source);
  const maximum = Math.max(1, ...categories.map(key => metrics[key]));
  return <>
    <ProductPanel aria-labelledby="analytics-census">
      <h2 id="analytics-census" className="text-lg font-medium">{t('At capture')}</h2>
      <dl className="mt-4 grid gap-4 sm:grid-cols-3">
        <div><dt className="v-muted">{t('Active cohorts')}</dt><dd className="mt-1 text-2xl font-medium tabular-nums">{number(metrics.activeCohorts)}</dd></div>
        <div><dt className="v-muted">{t('Active curriculum assignments')}</dt><dd className="mt-1 text-2xl font-medium tabular-nums">{number(metrics.activeAssignments)}</dd></div>
        <div><dt className="v-muted">{t('Cohort members')}</dt><dd className="mt-1 text-2xl font-medium tabular-nums">
          {metrics.cohortMembers === null ? t('Under 5') : number(metrics.cohortMembers)}
        </dd></div>
      </dl>
    </ProductPanel>
    <ProductPanel aria-labelledby="analytics-activity">
      <h2 id="analytics-activity" className="text-lg font-medium">{t('Recorded activity')}</h2>
      <dl className="mt-4 grid gap-4">
        {categories.map(kind => <div key={kind}>
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <dt>{t(activityLabels[kind])}</dt><dd className="font-medium tabular-nums">{number(metrics[kind])}</dd>
          </div>
          <div className="h-2 mt-2 rounded-full bg-black/10 dark:bg-white/10" aria-hidden="true">
            <div className="h-full rounded-full bg-[var(--v-accent)]" style={{ width: (100 * metrics[kind] / maximum) + '%' }} />
          </div>
        </div>)}
      </dl>
      {insights && <dl className="mt-5 grid gap-3 sm:grid-cols-2">
        <div><dt className="v-muted">{t('Days with recorded activity')}</dt><dd className="mt-1">{number(insights.activityDays)}</dd></div>
        <div><dt className="v-muted">{t('Busiest day')}</dt><dd className="mt-1">{insights.busiest ? date(insights.busiest.day) : t('No recorded activity')}</dd></div>
      </dl>}
    </ProductPanel>
  </>;
}

function ActivityTable({ report, t, date, number, blocked, show }) {
  const categories = activityTypes(report.source);
  const { items, older, newer, hasNewer } = report.activity;
  return <ProductPanel aria-labelledby="analytics-activity">
    <h2 id="analytics-activity" className="text-lg font-medium">{t('Activity by day')}</h2>
    <div className="mt-4 overflow-x-auto" tabIndex={0} role="region" aria-label={t('Daily activity table')}>
      <table className="w-full text-left text-sm">
        <thead><tr className="v-muted"><th scope="col" className="pb-3 pe-3">{t('Date')}</th>
          {categories.map(kind => <th key={kind} scope="col" className="pb-3 pe-3">{t(activityLabels[kind])}</th>)}
        </tr></thead>
        <tbody>{items.map(row => <tr key={row.day} className="border-t">
          <th scope="row" className="font-medium py-3 pe-3"><time dateTime={row.day}>{date(row.day)}</time></th>
          {categories.map(kind => <td className="py-3 pe-3 tabular-nums" key={kind}>{number(row[kind])}</td>)}
        </tr>)}</tbody>
      </table>
    </div>
    {(older || hasNewer) && <nav className="mt-4 flex flex-wrap gap-3" aria-label={t('Activity pages')}>
      {hasNewer && <ProductAction disabled={blocked} onClick={() => show('activity', newer)}>{t('Newer days')}</ProductAction>}
      {older && <ProductAction disabled={blocked} onClick={() => show('activity', older)}>{t('Older days')}</ProductAction>}
    </nav>}
  </ProductPanel>;
}
