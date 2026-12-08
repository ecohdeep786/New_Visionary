import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { useWorkspace } from '@/hooks/useWorkspace';
import { useAuth } from '@/lib/AuthContext';
import { organizationCopy } from '@/lib/organizationCopy';
import { auditActions, auditPeriods, auditSelection, auditSources, firstAuditPosition, organizationClient,
  organizationRoles, orgAuditKey, orgAuditURL, orgPeopleKey, orgPeopleURL, peopleSelection } from '@/services/organizationClient';
import ProductAction from '@/components/ui/ProductAction';
import ProductPanel from '@/components/ui/ProductPanel';

const roleNames = { OWNER: 'Owner', ADMIN: 'Administrator', MEMBER: 'Member', GUEST: 'Guest' };
const sourceNames = { all: 'All sources', membership: 'Membership', workspace: 'Workspace changes' };
const actorNames = {
  you: 'You', owner: 'Owner', member: 'Member', reviewer: 'Institution reviewer', system: 'System', former: 'Former member',
};
const targetNames = { invitation: 'Invitation', workspace: 'Workspace', institutionApproval: 'Institution approval', membership: 'Membership' };
const outcomes = { SUCCESS: 'Succeeded', FAILED: 'Failed', DENIED: 'Denied' };
const denied = cause => [401, 403, 404].includes(cause?.status);
const dateLabel = (locale, stamp) => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(stamp));
const timeLabel = (locale, stamp) => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }).format(new Date(stamp));

function Unavailable({ title, description, action, locale }) {
  return <div className="v-page" lang={locale}>
    <h1 className="v-title">{title}</h1>
    <ProductPanel><p role="status" className="v-muted">{description}</p>{action}</ProductPanel>
  </div>;
}

export default function AccountOrganization({ area }) {
  const { user } = useAuth();
  const { ctx: { locale, role, personId, workspaceId }, active } = useWorkspace();
  const t = (name, values) => organizationCopy(locale, name, values);
  const title = t(area === 'people' ? 'People' : 'Organization audit');
  const enabled = user?.account_features?.organization === true;
  if (!enabled || role !== 'organization' || active.isPersonal || !['OWNER', 'ADMIN'].includes(active.role)) {
    return <Unavailable title={title} locale={locale}
      description={t(enabled ? 'Choose an approved organization workspace with administrator access.' : 'Organization records are currently unavailable.')}
      action={<ProductAction to="/dashboard/workspaces" className="mt-4">{t('Workspaces')}</ProductAction>} />;
  }
  return <OrganizationPage key={personId + ':' + workspaceId + ':' + area} {...{ area, title, locale, personId, workspaceId }} />;
}

function OrganizationPage({ area, title, locale, personId, workspaceId }) {
  const client = useMemo(() => organizationClient(personId, workspaceId, () => firebaseAuth.currentProfile()?.id), [personId, workspaceId]);
  const [params] = useSearchParams();
  const t = (name, values) => organizationCopy(locale, name, values);
  const scope = { client, personId, workspaceId, locale, title, t };
  return area === 'people' ? <People {...scope} view={peopleSelection(params)} /> : <Audit {...scope} selection={auditSelection(params)} />;
}

function People({ client, personId, workspaceId, locale, title, t, view }) {
  const navigate = useNavigate();
  const query = useQuery({ queryKey: orgPeopleKey(personId, workspaceId, view),
    queryFn: ({ signal }) => client.people(view, signal), retry: false, retryOnMount: false });
  if (query.isError) return <Unavailable {...{ title, locale }} description={t(denied(query.error)
    ? 'Choose an approved organization workspace with administrator access.' : 'Organization records are currently unavailable.')}
    action={<ProductAction className="mt-4" onClick={() => view.after ? navigate(orgPeopleURL({ ...view, after: null })) : query.refetch()}>{t('Refresh people')}</ProductAction>} />;
  const value = query.data;
  return <div className="v-page" lang={locale}>
    <header><h1 className="v-title">{title}</h1>{value && <p className="v-muted mt-2">{value.workspaceName}</p>}</header>
    <ProductPanel className="v-filter-bar">
      <label className="block text-sm">{t('Workspace role')}
        <select className="v-field mt-2" value={view.role} onChange={event => navigate(orgPeopleURL({ role: event.target.value, after: null }))}>
          <option value="all">{t('All roles')}</option>
          {organizationRoles.map(role => <option value={role} key={role}>{t(roleNames[role])}</option>)}
        </select>
      </label>
    </ProductPanel>
    {query.isPending && <p className="v-muted" role="status">{t('Loading organization records…')}</p>}
    {value && <ProductPanel aria-labelledby="organization-members">
      <h2 className="text-lg font-medium mb-4" id="organization-members">{t('Workspace members')}</h2>
      {value.entries.length ? <table className="w-full text-left text-sm">
        <thead><tr className="v-muted"><th scope="col" className="pb-3 pr-3">{t('Name')}</th><th scope="col" className="pb-3 pr-3">{t('Role')}</th><th scope="col" className="pb-3">{t('Joined')}</th></tr></thead>
        <tbody>{value.entries.map(row => <tr key={row.id} className="border-t">
          <th scope="row" className="py-3 pr-3 break-words font-medium">{row.name || t(roleNames[row.role])}{row.currentAccount && <span className="v-muted ml-2">{t('You')}</span>}</th>
          <td className="py-3 pr-3">{t(roleNames[row.role])}</td><td className="py-3"><time dateTime={row.joinedAt}>{dateLabel(locale, row.joinedAt)}</time></td>
        </tr>)}</tbody>
      </table> : <p className="v-muted">{t('No members match this role.')}</p>}
      {(value.nextCursor || view.after) && <nav className="mt-4 flex flex-wrap gap-3" aria-label={t('People pages')}>
        {view.after && <ProductAction to={orgPeopleURL({ ...view, after: null })}>{t('First page')}</ProductAction>}
        {value.nextCursor && <ProductAction to={orgPeopleURL({ ...view, after: value.nextCursor })}>{t('Next page')}</ProductAction>}
      </nav>}
    </ProductPanel>}
  </div>;
}

function Audit({ client, personId, workspaceId, locale, title, t, selection }) {
  const cache = useQueryClient();
  const navigate = useNavigate();
  const query = useQuery({ queryKey: orgAuditKey(personId, workspaceId, selection),
    queryFn: ({ signal }) => client.audit(selection, signal), retry: false, retryOnMount: false });
  const value = query.isError ? null : query.data;
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState(null);
  const operation = useRef(null);
  const retry = useRef(null);
  useEffect(() => () => operation.current?.abort(), []);
  useEffect(() => {
    if (!value || selection || value.pageExpired) return;
    cache.setQueryData(orgAuditKey(personId, workspaceId, value.position), value);
    navigate(orgAuditURL(value.position), { replace: true, preventScrollReset: true });
  }, [cache, navigate, personId, selection, value, workspaceId]);

  async function save(position, reload = false) {
    if (operation.current) return;
    const work = new AbortController();
    operation.current = work;
    setPending(true);
    setStatus(null);
    try {
      const before = value && !reload ? value : await client.audit(position, work.signal);
      const samePosition = JSON.stringify(before.position) === JSON.stringify(position);
      if (reload || !samePosition) {
        const key = JSON.stringify([before.revision, position]);
        const commandId = retry.current?.key === key ? retry.current.id : crypto.randomUUID();
        retry.current = { key, id: commandId };
        await client.save({ commandId, expectedRevision: before.revision, position }, work.signal);
      }
      const next = await client.audit(reload || !samePosition ? null : position, work.signal);
      cache.setQueryData(orgAuditKey(personId, workspaceId, next.position), next);
      cache.removeQueries({ queryKey: orgAuditKey(personId, workspaceId, null), exact: true });
      navigate(orgAuditURL(next.position), { replace: reload, preventScrollReset: true });
      retry.current = null;
      setStatus({ label: reload || !samePosition ? 'Saved to your account' : 'Audit refreshed' });
    } catch (cause) {
      if (work.signal.aborted) return;
      setStatus({ failed: true, label: denied(cause) ? 'Choose an approved organization workspace with administrator access.'
        : cause?.status === 409 ? 'The saved view changed. Refresh the audit and try again.'
          : 'Your audit view could not be saved. Try again.' });
      if (denied(cause)) void query.refetch();
    } finally {
      operation.current = null;
      if (!work.signal.aborted) setPending(false);
    }
  }

  const shown = value?.position ?? selection ?? firstAuditPosition;
  const reset = { ...shown, cursor: null, eventId: null };
  const selected = value?.entries.find(row => row.id === shown.eventId);
  const apply = event => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void save({ period: Number(form.get('period')), source: form.get('source'), cursor: null, eventId: null });
  };

  return <div className="v-page" lang={locale}>
    <header><h1 className="v-title">{title}</h1>{value && <p className="v-muted mt-2">{value.workspaceName}</p>}</header>
    {query.isPending && <p role="status" className="v-muted">{t('Loading organization records…')}</p>}
    {query.isError && <ProductPanel><p role="alert">{t(query.error?.status === 409
      ? 'The saved page has expired. Refresh to view the same filters.'
      : denied(query.error) ? 'Choose an approved organization workspace with administrator access.' : 'Organization records are currently unavailable.')}</p>
      <ProductAction className="mt-4" onClick={() => query.error?.status === 409 ? save(reset, true) : query.refetch()}
        busy={pending || query.isFetching}>{t('Refresh audit')}</ProductAction>
    </ProductPanel>}
    {value?.pageExpired && <p role="status" className="v-notice">{t('The saved page expired. These are the latest events for your saved filters.')}</p>}
    {value && <ProductPanel className="v-filter-bar">
      <form key={shown.period + shown.source} onSubmit={apply} className="flex flex-wrap items-end gap-4">
        <label className="block text-sm">{t('Period')}<select name="period" className="v-field mt-2" defaultValue={shown.period}>
          {auditPeriods.map(days => <option key={days} value={days}>{t('Last {days} days', { days })}</option>)}</select></label>
        <label className="block text-sm">{t('Action source')}<select name="source" className="v-field mt-2" defaultValue={shown.source}>
          {auditSources.map(source => <option key={source} value={source}>{t(sourceNames[source])}</option>)}</select></label>
        <ProductAction type="submit" variant="primary" busy={pending}>{t('Apply filters')}</ProductAction>
        <ProductAction onClick={() => save(reset, true)} disabled={pending}>{t('Refresh audit')}</ProductAction>
      </form>
    </ProductPanel>}
    {status && <p className={status.failed ? 'v-notice v-error' : 'v-muted'} role={status.failed ? 'alert' : 'status'}>{t(status.label)}</p>}
    {value && <ProductPanel aria-labelledby="organization-audit-history">
      <h2 className="text-lg font-medium" id="organization-audit-history">{t('Audit history')}</h2>
      <p className="v-muted mt-2 mb-4">{t('Records through {date} UTC', { date: timeLabel(locale, value.asOf) })}</p>
      {value.entries.length ? <table className="w-full text-left text-sm">
        <thead><tr className="v-muted"><th scope="col" className="pb-3 pr-3">{t('Action')}</th><th scope="col" className="pb-3 pr-3">{t('Date')}</th><th scope="col" className="pb-3">{t('Details')}</th></tr></thead>
        <tbody>{value.entries.map(row => <tr key={row.id} className="border-t">
          <th scope="row" className="py-3 pr-3 font-medium">{t(auditActions[row.operation])}</th>
          <td className="py-3 pr-3"><time dateTime={row.at}>{dateLabel(locale, row.at)}</time></td>
          <td className="py-3"><ProductAction aria-expanded={row.id === shown.eventId} disabled={pending}
            onClick={() => save({ ...shown, eventId: row.id === shown.eventId ? null : row.id })}>
            {t(row.id === shown.eventId ? 'Close details' : 'View details')}
          </ProductAction></td>
        </tr>)}</tbody>
      </table> : <p className="v-muted">{t('No recorded actions match this period and source.')}</p>}
      {selected && <div className="mt-4 rounded-xl border p-4" aria-label={t('Event details')}>
        <h3 className="font-medium">{t(auditActions[selected.operation])}</h3>
        <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-3">
          <div><dt className="v-muted">{t('Actor')}</dt><dd>{selected.actorName || t(actorNames[selected.actorKind])}</dd></div>
          <div><dt className="v-muted">{t('Target')}</dt><dd>{t(targetNames[selected.target])}</dd></div>
          <div><dt className="v-muted">{t('Outcome')}</dt><dd>{t(outcomes[selected.outcome])}</dd></div>
        </dl>
        {selected.reference && <p className="v-muted mt-3 break-all text-sm">{t('Reference {id}', { id: selected.reference })}</p>}
      </div>}
      {(value.newer || value.older) && <nav className="mt-4 flex flex-wrap gap-3" aria-label={t('Audit pages')}>
        {value.newer && <ProductAction disabled={pending} onClick={() => save({ ...shown, cursor: value.newer, eventId: null })}>{t('Newer events')}</ProductAction>}
        {value.older && <ProductAction disabled={pending} onClick={() => save({ ...shown, cursor: value.older, eventId: null })}>{t('Older events')}</ProductAction>}
      </nav>}
    </ProductPanel>}
  </div>;
}
