import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { useWorkspace } from '@/hooks/useWorkspace';
import { useMemberRemoval, useOrganizationPeople } from '@/hooks/useOrganizationPeople';
import { useAuth } from '@/lib/AuthContext';
import { organizationCopy } from '@/lib/organizationCopy';
import { auditActions, auditPeriods, auditSelection, auditSources, firstAuditPosition, organizationClient,
  organizationRoles, orgAuditKey, orgAuditPages, orgAuditURL, orgPeopleURL, peopleSelection } from '@/services/organizationClient';
import ProductAction from '@/components/ui/ProductAction';
import ProductPanel from '@/components/ui/ProductPanel';
import { StateMessage, WorkspaceSkeleton } from '@/components/ui/WorkspaceFeedback';
import ReadRecovery from './ReadRecovery';
import OrganizationInvitations from './OrganizationInvitations';
import RoleSetup from './RoleSetup';
import { hasOrganizationRole } from '@/lib/roleSetup';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import './role-detail.css';

const roleNames = { OWNER: 'Owner', ADMIN: 'Administrator', MEMBER: 'Member', GUEST: 'Guest' };
const sourceNames = { all: 'All sources', membership: 'Membership', workspace: 'Workspace changes', billing: 'Billing', curriculum: 'Curriculum' };
const actorNames = {
  you: 'You', owner: 'Owner', member: 'Member', reviewer: 'Institution reviewer', system: 'System', former: 'Former member',
};
const targetNames = { invitation: 'Invitation', workspace: 'Workspace', institutionApproval: 'Institution approval', membership: 'Membership', billingSeatRequest: 'Seat request', organizationCohort: 'Cohort', organizationCurriculum: 'Curriculum assignment', organizationAnalytics: 'Analytics snapshot', organizationReportExport: 'Report export' };
const outcomes = { SUCCESS: 'Succeeded', FAILED: 'Failed', DENIED: 'Denied' };
const denied = cause => [401, 403, 404].includes(cause?.status);
const dateLabel = (locale, stamp) => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(stamp));
const timeLabel = (locale, stamp) => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }).format(new Date(stamp));
const sameAuditPosition = (first, second) => first.period === second.period && first.source === second.source &&
  first.cursor === second.cursor && first.eventId === second.eventId;

function Unavailable({ title, description, action, locale }) {
  return <div className="v-page" lang={locale}>
    <h1 className="v-title">{title}</h1>
    <StateMessage tone="blocked" title={description}>{action}</StateMessage>
  </div>;
}

export default function AccountOrganization({ area }) {
  const { user } = useAuth();
  const { ctx: { locale, role, personId, workspaceId }, active } = useWorkspace();
  const t = (name, values) => organizationCopy(locale, name, values);
  const title = t(area === 'people' ? 'People' : 'Organization audit');
  const enabled = user?.account_features?.organization === true;
  if (role === 'organization' && !hasOrganizationRole(active)) return <RoleSetup area={area} />;
  if (!enabled || role !== 'organization') {
    return <Unavailable title={title} locale={locale}
      description={t(enabled ? 'Choose an approved organization workspace with administrator access.' : 'Organization records are currently unavailable.')}
      action={<ProductAction to="/dashboard/workspaces" className="mt-4">{t('Workspaces')}</ProductAction>} />;
  }
  return <OrganizationPage invitations={user.account_features.institution_invitations === true}
    key={personId + ':' + workspaceId + ':' + area} billing={user.account_features.organization_seat_requests === true}
    curriculum={user.account_features.organization_curriculum === true} {...{ area, title, locale, personId, workspaceId }} />;
}

function OrganizationPage({ area, title, locale, personId, workspaceId, billing, curriculum, invitations }) {
  const client = useMemo(() => organizationClient(personId, workspaceId, () => firebaseAuth.currentProfile()?.id), [personId, workspaceId]);
  const [params] = useSearchParams();
  const t = (name, values) => organizationCopy(locale, name, values);
  const scope = { client, personId, workspaceId, locale, title, t };
  return area === 'people' ? <People {...scope} view={peopleSelection(params)} invitations={invitations} /> : <Audit {...scope} {...{ billing, curriculum }} selection={auditSelection(params)} />;
}

function People({ client, personId, workspaceId, locale, title, t, view, invitations }) {
  const navigate = useNavigate();
  const cache = useQueryClient();
  const { query, people: value, isCurrent } = useOrganizationPeople(personId, workspaceId, view, client);
  const { member, removing, error, removed, changeReview, confirmRemoval } = useMemberRemoval({
    client, cache, personId, workspaceId, view, query, people: value, isCurrent,
  });
  const name = row => row.name || t(roleNames[row.role]);
  const hasActions = value?.entries.some(row => row.membershipRevision);

  function refreshPeople() {
    if (view.after) navigate(orgPeopleURL({ ...view, after: null }), { replace: true });
    else query.refetch();
  }
  return <div className="v-page v-people-page" lang={locale}>
    <header>
      <div><h1 className="v-title">{title}</h1>{value && <p className="v-muted mt-2">{value.workspaceName}</p>}</div>
      <div className="v-people-filter">
        <label className="v-muted" htmlFor="organization-people-role">{t('Workspace role')}</label>
        <select id="organization-people-role" className="v-field" value={view.role} onChange={event => navigate(orgPeopleURL({ role: event.target.value, after: null }))}>
          <option value="all">{t('All roles')}</option>
          {organizationRoles.map(role => <option value={role} key={role}>{t(roleNames[role])}</option>)}
        </select>
      </div>
    </header>
    {!value && !query.isError && !query.isPaused && <WorkspaceSkeleton label={t('Loading organization records…')} />}
    {removed && value && <p role="status" className="v-notice">{t('Workspace access removed for {name}.', { name: name(removed) })}</p>}
    {error === 'changed' && <p role="alert" className="v-notice">{t('The membership changed. Refresh People to review it again.')}</p>}
    {(query.isError || query.isPaused) && <ReadRecovery error={query.error} offline={query.isPaused}
      title={t('Organization records are currently unavailable.')}
      detail={denied(query.error) ? t('Choose an approved organization workspace with administrator access.') : undefined}
      alternative={{ to: '/dashboard/workspaces', label: t('Workspaces') }}
      busy={query.isFetching} onRetry={refreshPeople} retryLabel={t('Refresh people')} />}
    {value && !query.isError && <section className="v-people-roster" aria-labelledby="organization-members">
      <h2 className="text-lg font-medium mb-4" id="organization-members">{t('Workspace members')}</h2>
      {value.entries.length ? <table className="w-full text-left text-sm">
        <thead><tr className="v-muted">
          <th scope="col" className="pb-3 pr-3">{t('Name')}</th>
          <th scope="col" className="pb-3 pr-3">{t('Role')}</th>
          <th scope="col" className="pb-3">{t('Joined')}</th>
          {hasActions && <th scope="col"><span className="sr-only">{t('Remove access')}</span></th>}
        </tr></thead>
        <tbody>{value.entries.map(row => <tr key={row.id} className="border-t">
          <th scope="row" className="py-3 pr-3 break-words font-medium">
            <bdi>{name(row)}</bdi>{row.currentAccount && <span className="v-muted ml-2">{t('You')}</span>}
          </th>
          <td className="py-3 pr-3">{t(roleNames[row.role])}</td>
          <td className="py-3"><span className="v-joined-label" aria-hidden="true">{t('Joined')} </span><time dateTime={row.joinedAt}>{dateLabel(locale, row.joinedAt)}</time></td>
          {hasActions && <td className="v-people-action">{row.membershipRevision &&
            <ProductAction variant="quiet" aria-label={t('Remove access for {name}', { name: name(row) })}
              onClick={() => changeReview(row)}>
              {t('Remove access')}
            </ProductAction>}
          </td>}
        </tr>)}</tbody>
      </table> : <p className="v-muted">{t('No members match this role.')}</p>}
      {(value.nextCursor || view.after) && <nav className="mt-4 flex flex-wrap gap-3" aria-label={t('People pages')}>
        {view.after && <ProductAction to={orgPeopleURL({ ...view, after: null })}>{t('First page')}</ProductAction>}
        {value.nextCursor && <ProductAction to={orgPeopleURL({ ...view, after: value.nextCursor })}>{t('Next page')}</ProductAction>}
      </nav>}
    </section>}
    {invitations && <OrganizationInvitations uid={personId} {...{ workspaceId, locale, t }} />}
    <Dialog open={!!member} onOpenChange={open => { if (!open) changeReview(null); }}>
      {member && <DialogContent lang={locale}>
        <DialogTitle>{t('Remove access for {name}?', { name: name(member) })}</DialogTitle>
        <DialogDescription>{t('Their access to this workspace and its cohorts ends when you confirm.')}</DialogDescription>
        {error === 'retry' && <p role="alert">{t('The change could not be confirmed. Retry to check the same request.')}</p>}
        <div className="flex flex-wrap gap-2">
          <ProductAction onClick={() => changeReview(null)} disabled={removing}>{t('Cancel')}</ProductAction>
          <ProductAction variant="primary" busy={removing} onClick={confirmRemoval}>
            {error === 'retry' ? t('Retry confirmation') : t('Confirm removal')}
          </ProductAction>
        </div>
      </DialogContent>}
    </Dialog>
  </div>;
}

const recheckAudit = page => page.state.error?.retryAt > Date.now() ? false : 'always';

function forgetAudit(cache, personId, workspaceId, reading) {
  // An access denial applies to every cursor and filter within this workspace.
  // Keep the failing read alive to report its actual error and retry delay.
  for (const page of cache.getQueryCache().findAll({ queryKey: orgAuditPages(personId, workspaceId) })) {
    if (page !== reading) void page.cancel({ revert: true });
    page.setState({ data: null });
  }
}

function Audit({ client, personId, workspaceId, locale, title, t, selection, billing, curriculum }) {
  const cache = useQueryClient();
  const navigate = useNavigate();
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState(null);
  const operation = useRef(null);
  const retry = useRef(null);
  const queryKey = orgAuditKey(personId, workspaceId, selection);
  const query = useQuery({ queryKey, retry: false, retryOnMount: false, staleTime: 0, gcTime: 0, structuralSharing: false,
    refetchOnMount: recheckAudit, refetchOnWindowFocus: recheckAudit, refetchOnReconnect: recheckAudit,
    queryFn: async ({ signal }) => {
      try {
        return await client.audit(selection, signal);
      } catch (cause) {
        if (!signal.aborted && denied(cause)) {
          retry.current = null;
          setStatus(null);
          forgetAudit(cache, personId, workspaceId, cache.getQueryCache().find({ queryKey }));
        }
        throw cause;
      }
    },
  });
  const value = query.isSuccess && query.fetchStatus === 'idle' ? query.data : null;
  const pageURL = selection && orgAuditURL(selection);
  const activePage = useRef();
  const expiredPage = query.error?.status === 409 && query.fetchStatus === 'idle';
  useEffect(() => {
    activePage.current = pageURL;
    setPending(false);
    retry.current = null;
    setStatus(previous => previous?.failed ? null : previous);
    return () => {
      activePage.current = undefined;
      operation.current?.abort();
      operation.current = null;
    };
  }, [pageURL]);
  useEffect(() => {
    if (!value || selection || value.pageExpired) return;
    cache.setQueryData(orgAuditKey(personId, workspaceId, value.position), value);
    navigate(orgAuditURL(value.position), { replace: true, preventScrollReset: true });
  }, [cache, navigate, personId, selection, value, workspaceId]);

  async function save(position, reload = false) {
    const start = cache.getQueryState(queryKey);
    const expired = reload && expiredPage && start?.error === query.error;
    if (operation.current || activePage.current !== pageURL || start?.fetchStatus !== 'idle' ||
        (!expired && (!value || start.status !== 'success' || start.data !== value))) return;
    const work = new AbortController();
    function stillCurrent() {
      if (work.signal.aborted) return false;
      if (cache.getQueryState(queryKey) === start) return true;
      // A fresh page may have arrived after the write. Keep the original
      // command for explicit confirmation unless a denial already cleared it.
      if (retry.current) setStatus({ failed: true, retry: true, label: 'Your audit view could not be saved. Try again.' });
      return false;
    }
    operation.current = work;
    setPending(true);
    setStatus(null);
    try {
      let receipt;
      const previous = retry.current;
      if (!position || previous && (previous.reload !== reload || !sameAuditPosition(previous.command.position, position))) {
        retry.current = null;
      }
      if (position && !retry.current) {
        const before = value && !reload ? value : await client.audit(position, work.signal);
        if (!stillCurrent()) return;
        if (reload || !sameAuditPosition(before.position, position)) {
          retry.current = { reload, command: { commandId: crypto.randomUUID(), expectedRevision: before.revision, position } };
        }
      }
      if (retry.current) receipt = await client.save(retry.current.command, work.signal);
      if (!stillCurrent()) return;
      const next = await client.audit(receipt ? null : position, work.signal);
      if (!stillCurrent()) return;
      if (receipt) {
        // The server pins the first page with its own cursor.
        const confirmedPosition = { ...position, cursor: position.cursor ?? next.position.cursor };
        if (next.revision !== receipt.revision || next.pageExpired || !sameAuditPosition(next.position, confirmedPosition)) {
          throw Object.assign(new Error('The audit view changed during readback.'), { status: 409 });
        }
      }
      cache.setQueryData(orgAuditKey(personId, workspaceId, next.position), next);
      cache.removeQueries({ queryKey: orgAuditKey(personId, workspaceId, null), exact: true });
      navigate(orgAuditURL(next.position), { replace: reload, preventScrollReset: true });
      retry.current = null;
      setStatus({ label: receipt ? 'Saved to your account' : 'Audit refreshed' });
    } catch (cause) {
      if (work.signal.aborted) return;
      if ([400, 409].includes(cause?.status) || denied(cause)) retry.current = null;
      setStatus({ failed: true, conflict: cause?.status === 409, retry: Boolean(retry.current), label: denied(cause) ? 'Choose an approved organization workspace with administrator access.'
        : cause?.status === 409 ? 'The saved view changed. Refresh the audit and try again.'
          : 'Your audit view could not be saved. Try again.' });
      if (denied(cause)) {
        forgetAudit(cache, personId, workspaceId);
        void query.refetch();
      }
    } finally {
      if (operation.current === work) operation.current = null;
      if (!work.signal.aborted) setPending(false);
    }
  }

  const shown = value?.position ?? selection ?? firstAuditPosition;
  const reset = { ...shown, cursor: null, eventId: null };
  const apply = event => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void save({ period: Number(form.get('period')), source: form.get('source'), cursor: null, eventId: null });
  };

  return <div className="v-page" lang={locale}>
    <header><h1 className="v-title">{title}</h1>{value && <p className="v-muted mt-2">{value.workspaceName}</p>}</header>
    {query.isFetching && <WorkspaceSkeleton label={t('Loading organization records…')} />}
    {query.error?.status === 409 && !query.isPaused ? <StateMessage tone="error"
      title={t('The saved page has expired. Refresh to view the same filters.')}>
      {!status?.conflict && !status?.retry && <ProductAction busy={pending || query.isFetching} onClick={() => save(reset, true)}>{t('Refresh audit')}</ProductAction>}
    </StateMessage> : (query.isError || query.isPaused) && <ReadRecovery error={query.error} offline={query.isPaused}
      title={t('Organization records are currently unavailable.')}
      detail={denied(query.error) ? t('Choose an approved organization workspace with administrator access.') : undefined}
      alternative={{ to: '/dashboard/workspaces', label: t('Workspaces') }}
      onRetry={() => query.refetch()}
      busy={pending || query.isFetching} retryLabel={t('Refresh audit')} />}
    {value?.pageExpired && <p role="status" className="v-notice">{t('The saved page expired. These are the latest events for your saved filters.')}</p>}
    {value && <ProductPanel className="v-filter-bar">
      <form key={shown.period + shown.source} onSubmit={apply} className="flex flex-wrap items-end gap-4">
        <div><label className="block text-sm" htmlFor="organization-audit-period">{t('Period')}</label>
          <select id="organization-audit-period" name="period" className="v-field mt-2" defaultValue={shown.period}>
            {auditPeriods.map(days => <option key={days} value={days}>{t('Last {days} days', { days })}</option>)}
          </select></div>
        <div><label className="block text-sm" htmlFor="organization-audit-source">{t('Action source')}</label>
          <select id="organization-audit-source" name="source" className="v-field mt-2" defaultValue={shown.source}>
            {auditSources.filter(source => shown.source === source ||
              (source !== 'billing' || billing) && (source !== 'curriculum' || curriculum)).map(source => <option key={source} value={source}>{t(sourceNames[source])}</option>)}
          </select></div>
        <ProductAction type="submit" variant="primary" busy={pending}>{t('Apply filters')}</ProductAction>
        <ProductAction onClick={() => save(reset, true)} disabled={pending}>{t('Refresh audit')}</ProductAction>
      </form>
    </ProductPanel>}
    {status && (value || expiredPage && status.failed) && <div>
      <p className={status.failed ? 'v-notice v-error' : 'v-muted'} role={status.failed ? 'alert' : 'status'}>{t(status.label)}</p>
      {status.conflict && <ProductAction className="mt-3" disabled={pending} onClick={() => save(null, true)}>{t('Load saved view')}</ProductAction>}
      {status.retry && <ProductAction className="mt-3" disabled={pending} onClick={() => {
        const attempt = retry.current;
        if (attempt) void save(attempt.command.position, attempt.reload);
      }}>{t('Retry change')}</ProductAction>}
    </div>}
    {value && <ProductPanel aria-labelledby="organization-audit-history">
      <h2 className="text-lg font-medium" id="organization-audit-history">{t('Audit history')}</h2>
      <p className="v-muted mt-2 mb-4">{t('Records through {date} UTC', { date: timeLabel(locale, value.asOf) })}</p>
      {value.entries.length ? <table className="w-full text-left text-sm">
        <thead><tr className="v-muted"><th scope="col" className="pb-3 pr-3">{t('Action')}</th><th scope="col" className="pb-3 pr-3">{t('Date')}</th><th scope="col" className="pb-3">{t('Details')}</th></tr></thead>
        <tbody>{value.entries.map(row => {
          const expanded = row.id === shown.eventId;
          return <Fragment key={row.id}>
            <tr className="border-t">
              <th scope="row" className="py-3 pr-3 font-medium">{t(auditActions[row.operation])}</th>
              <td className="py-3 pr-3"><time dateTime={row.at}>{dateLabel(locale, row.at)}</time></td>
              <td className="py-3"><ProductAction aria-expanded={expanded} aria-controls={expanded ? 'organization-event-details' : undefined}
                disabled={pending} onClick={() => save({ ...shown, eventId: expanded ? null : row.id })}>
                {t(expanded ? 'Close details' : 'View details')}
              </ProductAction></td>
            </tr>
            {expanded && <tr><td colSpan={3} className="pb-4"><EventDetails event={row} t={t} /></td></tr>}
          </Fragment>;
        })}</tbody>
      </table> : <p className="v-muted">{t('No recorded actions match this period and source.')}</p>}
      {(value.newer || value.older) && <nav className="mt-4 flex flex-wrap gap-3" aria-label={t('Audit pages')}>
        {value.newer && <ProductAction disabled={pending} onClick={() => save({ ...shown, cursor: value.newer, eventId: null })}>{t('Newer events')}</ProductAction>}
        {value.older && <ProductAction disabled={pending} onClick={() => save({ ...shown, cursor: value.older, eventId: null })}>{t('Older events')}</ProductAction>}
      </nav>}
    </ProductPanel>}
  </div>;
}

function EventDetails({ event, t }) {
  return <section className="rounded-xl border p-4" id="organization-event-details" aria-label={t('Event details')}>
    <h3 className="font-medium">{t(auditActions[event.operation])}</h3>
    <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-3">
      <div><dt className="v-muted">{t('Actor')}</dt><dd>{event.actorName || t(actorNames[event.actorKind])}</dd></div>
      <div><dt className="v-muted">{t('Target')}</dt><dd>{t(targetNames[event.target])}</dd></div>
      <div><dt className="v-muted">{t('Outcome')}</dt><dd>{t(outcomes[event.outcome])}</dd></div>
    </dl>
    {event.reference && <p className="v-muted mt-3 break-all text-sm">{t('Reference {id}', { id: event.reference })}</p>}
  </section>;
}
