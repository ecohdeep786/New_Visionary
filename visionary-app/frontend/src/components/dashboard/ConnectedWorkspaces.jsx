import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Check, ChevronDown, ChevronRight, Mail, RefreshCw, UserRound, Users } from 'lucide-react';
import { appClient } from '@/api/appClient';
import { createConnectedWorkspaces, invitationEntryAvailable } from '@/services/connectedWorkspaces';
import { useConnectedWorkspace } from '@/hooks/ConnectedWorkspaceProvider';
import { connectedSurfaceCopy } from '@/lib/connectedSurfaceCopy';
import './connected-workspaces.css';

const workspaces = createConnectedWorkspaces(() => appClient.auth.currentProfile()?.id);
const canEnterInvitation = invitationEntryAvailable(import.meta.env);
const roleLabels = { OWNER: 'Owner', ADMIN: 'Administrator', MEMBER: 'Member', GUEST: 'Guest' };
const validCode = /^[A-Za-z0-9_-]{43}$/;
const inviteErrors = {
  400: 'Enter the 43-character code from your invitation.',
  401: 'Your session has ended. Sign in and try again.',
  403: 'This account could not accept the invitation. Check the account you’re signed in with.',
  404: 'The invitation could not be found. Check the code or ask for a new one.',
  409: 'The invitation could not be accepted in its current state. Refresh your workspaces.',
  410: 'This invitation is no longer active. Ask for a new one.',
  503: 'The invitation service is unavailable. Refresh your workspaces before trying again.',
};

export default function ConnectedWorkspaces({ accountId }) {
  const { data, active, refresh, selectWorkspace, workspaces: memberships } = useConnectedWorkspace();
  const locale = data?.preferences?.interfaceLocale || 'en';
  const t = connectedSurfaceCopy(locale);
  const navigate = useNavigate();
  const [after, setAfter] = useState(null);
  const [invitation, setInvitation] = useState('');
  const [invalid, setInvalid] = useState(false);
  const [operation, setOperation] = useState('');
  const [message, setMessage] = useState(null);
  const [unconfirmed, setUnconfirmed] = useState(null);
  const input = useRef(null);
  const command = useRef(null);
  const pending = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const current = () => mounted.current && appClient.auth.currentProfile()?.id === accountId;
  const personalId = memberships?.find(row => row.isPersonal && row.role === 'OWNER')?.id || null;
  const query = useQuery({
    // A direct visit can reach the overview before the shell provisions the
    // personal workspace. Its confirmed ID triggers another list read.
    queryKey: ['account', accountId, 'workspaces', after, personalId],
    queryFn: () => workspaces.list(accountId, after),
    refetchOnMount: 'always', refetchOnWindowFocus: 'always', refetchOnReconnect: 'always',
    retry: false, gcTime: 0,
  });
  const page = query.isSuccess ? query.data : null;
  const mayNeedSetup = query.error?.status === 403;
  const canProvision = !personalId && !after && (mayNeedSetup ||
    (page && !page.items.some(row => row.isPersonal && row.role === 'OWNER')));

  function start(next) {
    if (pending.current || !current()) return false;
    pending.current = true;
    setOperation(next);
    setMessage(null);
    return true;
  }

  function finish() {
    pending.current = false;
    if (current()) setOperation('');
  }

  async function confirm(receipt) {
    const available = await refresh();
    if (!current()) return;
    const row = await workspaces.find(accountId, receipt.id, { personal: receipt.personal });
    if (!current()) return;
    if (!available || !row) throw new Error('Membership readback pending');
    if (after) setAfter(null);
    else {
      const result = await query.refetch();
      if (!current()) return;
      if (!result.isSuccess) throw new Error('Overview readback pending');
    }
    setUnconfirmed(null);
    if (receipt.personal) command.current = null;
    setMessage({ text: receipt.personal ? 'Your personal workspace is ready.' : 'Invitation accepted. Your workspace membership is confirmed.' });
  }

  async function refreshWorkspaces() {
    if (query.isFetching || !start('refresh')) return;
    try {
      if (unconfirmed) await confirm(unconfirmed);
      else {
        const [list, ready] = await Promise.all([query.refetch(), refresh()]);
        if (current() && list.isSuccess && ready) setMessage({ text: 'Memberships refreshed.' });
      }
    } catch {
      if (current()) setMessage({ error: true, text: 'Could not confirm the workspace in your account yet. Refresh to check again.' });
    } finally { finish(); }
  }

  async function openWorkspace(row) {
    if (!start('open-' + row.id)) return;
    try {
      const selected = await selectWorkspace(row.id);
      if (!current()) return;
      if (selected) navigate('/dashboard/home');
      else {
        await query.refetch();
        if (current()) setMessage({ error: true, text: 'Could not open that workspace. Check your memberships and try again.' });
      }
    } finally { finish(); }
  }

  async function provision() {
    if (!canProvision || unconfirmed || !start('setup')) return;
    let receipt;
    try {
      command.current ??= crypto.randomUUID();
      const id = await workspaces.provision(accountId, command.current);
      if (!current()) return;
      receipt = { id, personal: true };
      setUnconfirmed(receipt);
      await confirm(receipt);
    } catch (error) {
      if (current()) setMessage({ error: true, text: !receipt && [404, 503].includes(error.status)
        ? 'Workspace setup is unavailable right now. Try again later.'
        : 'Could not confirm your workspace. Refresh the list before trying again.' });
    } finally { finish(); }
  }

  async function acceptInvitation(event) {
    event.preventDefault();
    if (!canEnterInvitation || unconfirmed || pending.current) return;
    const code = invitation.trim();
    if (!validCode.test(code)) { setInvalid(true); input.current?.focus(); return; }
    if (!start('join')) return;
    let receipt;
    try {
      const id = await workspaces.acceptInvitation(accountId, code);
      if (!current()) return;
      receipt = { id, personal: false };
      setInvitation('');
      setUnconfirmed(receipt);
      await confirm(receipt);
    } catch (error) {
      if (current()) setMessage({ error: true, text: receipt
        ? 'Could not confirm the workspace in your account yet. Refresh to check again.'
        : inviteErrors[error.status] || 'Could not confirm acceptance. Check your connection and try again.' });
    } finally { finish(); }
  }

  return <section className="membership-page" lang={locale} aria-labelledby="membership-heading">
    <header className="membership-header">
      <div><h1 id="membership-heading">{t('Workspaces')}</h1><p>{t('Choose a workspace to open.')}</p></div>
      <button type="button" className="membership-refresh" onClick={refreshWorkspaces}
        aria-disabled={Boolean(operation) || query.isFetching} aria-label={t('Refresh workspaces')} title={t('Refresh workspaces')}>
        <RefreshCw size={18} aria-hidden="true" /><span>{t('Refresh workspaces')}</span>
      </button>
    </header>
    {query.isPending && <p role="status" className="membership-notice">{t('Checking your workspaces…')}</p>}
    {query.isError && <p role="alert" className="membership-notice">{t(mayNeedSetup && !personalId
      ? 'Workspaces could not be opened. If this is your first time here, set up your personal workspace.'
      : 'Workspaces could not be checked. Try refreshing.')}</p>}
    {page?.items.length === 0 && <p className="membership-notice">{t(after ? 'No workspaces on this page.' : 'Your account has no workspaces yet.')}</p>}
    {page?.items.length > 0 && <ul className="membership-list" aria-label={t('Workspaces')}>
      {page.items.map(row => {
        const isCurrent = row.id === active?.id;
        const Icon = row.isPersonal ? UserRound : Users;
        const personalDefault = row.isPersonal && row.name === 'Personal workspace';
        const name = personalDefault ? t('Personal workspace') : row.name;
        const detail = personalDefault ? t(roleLabels[row.role])
          : t(row.isPersonal ? 'Personal workspace' : 'Shared workspace') + ' · ' + t(roleLabels[row.role]);
        return <li key={row.id}>
          <button type="button" className="membership-row" aria-disabled={Boolean(operation)} onClick={() => openWorkspace(row)}>
            <span aria-hidden="true" className="membership-icon"><Icon size={24} strokeWidth={1.6} /></span>
            <span className="membership-record">
              <strong>{name}</strong>
              <span>{detail}</span>
            </span>
            {isCurrent && <span className="membership-current"><Check aria-hidden="true" size={15} />{t('Current')}</span>}
            <ChevronRight className="membership-chevron" aria-hidden="true" size={18} />
          </button>
        </li>;
      })}
    </ul>}
    {(after || page?.next || (canProvision && !unconfirmed)) && <div className="membership-actions">
      {after && <button type="button" onClick={() => setAfter(null)} disabled={Boolean(operation)}>{t('First page')}</button>}
      {page?.next && <button type="button" onClick={() => setAfter(page.next)} disabled={Boolean(operation)}>{t('Next page')}</button>}
      {canProvision && !unconfirmed && <button type="button" onClick={provision} disabled={Boolean(operation) || query.isFetching}>{t(operation === 'setup' ? 'Setting up…' : 'Set up personal workspace')}</button>}
    </div>}
    {(page || mayNeedSetup || unconfirmed) && <details className="membership-invite">
      <summary><Mail size={20} strokeWidth={1.6} aria-hidden="true" />{t('Have an invitation?')}<ChevronDown size={17} aria-hidden="true" /></summary>
      {canEnterInvitation ? <form noValidate onSubmit={acceptInvitation}>
        <label htmlFor="workspace-invitation">{t('Invitation code')}</label>
        <div className="membership-entry">
          <input ref={input} id="workspace-invitation" autoComplete="off" autoCapitalize="none" spellCheck={false}
            value={invitation} maxLength={128} aria-invalid={invalid || undefined} aria-describedby={invalid ? 'invitation-format' : undefined}
            onChange={event => { setInvitation(event.target.value); setInvalid(false); setMessage(null); }} readOnly={Boolean(operation) || Boolean(unconfirmed)} />
          <button type="submit" aria-disabled={Boolean(operation) || Boolean(unconfirmed)}>{t(operation === 'join' ? 'Accepting…' : 'Accept invitation')}</button>
        </div>
        {invalid && <p id="invitation-format" role="alert">{t('Enter the 43-character code from your invitation.')}</p>}
      </form> : <p className="membership-invite-status">{t('Workspace invitations are not available here yet.')}</p>}
    </details>}
    {message && <p className="membership-notice" role={message.error ? 'alert' : 'status'}>{t(message.text)}</p>}
  </section>;
}
