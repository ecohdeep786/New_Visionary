import { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Check, ChevronDown, ChevronRight, Mail, RefreshCw, UserRound, Users } from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { createConnectedWorkspaces } from '@/services/connectedWorkspaces';
import { useConnectedWorkspace } from '@/hooks/ConnectedWorkspaceProvider';
import { connectedSurfaceCopy } from '@/lib/connectedSurfaceCopy';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import WorkspaceInvitationReview from './WorkspaceInvitationReview';
import { hasOrganizationRole, roleSetupAction } from '@/lib/roleSetup';
import ProductAction from '@/components/ui/ProductAction';
import { WorkspaceSkeleton } from '@/components/ui/WorkspaceFeedback';
import ReadRecovery, { RetryRead } from './ReadRecovery';
import { readFailure } from '@/lib/readRecovery';
import './connected-workspaces.css';

const workspaces = createConnectedWorkspaces(() => firebaseAuth.currentProfile()?.id);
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

export default function ConnectedWorkspaces() {
  const { account: { id: accountId, identity, account_features: features }, serverSession } = useAuth();
  const { data, active, refresh, refreshMemberships, selectWorkspace, workspaces: memberships } = useConnectedWorkspace();
  const locale = data?.preferences?.interfaceLocale || 'en';
  const t = connectedSurfaceCopy(locale);
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const invitationOpen = params.get('invitation') === '1';
  const contact = roleSetupAction('request', locale);
  const family = roleSetupAction(features?.guardian ? 'connect' : 'sharing', locale);
  const [after, setAfter] = useState(null);
  const [invitation, setInvitation] = useState('');
  const seeded = invitationOpen ? serverSession?.invitationEntry : null;
  const [availability, setAvailability] = useState(seeded ?? { state: 'idle' });
  const checkedInitial = useRef(Boolean(seeded));
  const availabilityRequest = useRef(0);
  const [invalid, setInvalid] = useState(false);
  const [operation, setOperation] = useState('');
  const [message, setMessage] = useState(null);
  const [unconfirmed, setUnconfirmed] = useState(null);
  const [leaveTarget, setLeaveTarget] = useState(null);
  const [leaveError, setLeaveError] = useState('');
  const leaveCommands = useRef(new Map());
  const leaveTrigger = useRef(null);
  const cancelLeave = useRef(null);
  const pageHeading = useRef(null);
  const invitationDetails = useRef(null);
  const invitationSummary = useRef(null);
  const input = useRef(null);
  const command = useRef(null);
  const policyCommand = useRef(null);
  const pending = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const current = useCallback(() => mounted.current && firebaseAuth.currentProfile()?.id === accountId, [accountId]);
  const personalId = memberships?.find(row => row.isPersonal && row.role === 'OWNER')?.id || null;
  const query = useQuery({
    // A direct visit can reach the overview before the shell provisions the
    // personal workspace. Its confirmed ID triggers another list read.
    queryKey: ['account', accountId, 'workspaces', after, personalId],
    queryFn: () => workspaces.list(accountId, after),
    refetchOnMount: 'always',
    refetchOnWindowFocus: current => current.state.error?.retryAt > Date.now() ? false : 'always',
    refetchOnReconnect: current => current.state.error?.retryAt > Date.now() ? false : 'always',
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

  function showLeave(row, trigger) {
    if (pending.current || !current()) return;
    leaveTrigger.current = trigger;
    setLeaveError('');
    setLeaveTarget(row);
  }

  async function leaveWorkspace() {
    if (!leaveTarget || !start('leave')) return;
    const { id, membershipRevision: revision } = leaveTarget;
    const key = id + ':' + revision;
    let attempt = leaveCommands.current.get(key);
    try {
      if (!attempt) {
        attempt = { command: { commandId: crypto.randomUUID(), workspaceId: id, expectedMembershipRevision: revision }, received: false };
        leaveCommands.current.set(key, attempt);
      }
      setLeaveError('');
      if (!attempt.received) {
        await workspaces.leave(accountId, attempt.command);
        if (!current()) return;
        attempt.received = true;
      }
      const confirmed = await refreshMemberships();
      if (!current()) return;
      if (!confirmed) throw new Error('Context readback pending');
      const remaining = confirmed.find(row => row.id === id);
      if (remaining && (!remaining.membershipRevision || remaining.membershipRevision === revision)) throw new Error('Readback pending');
      const listed = await query.refetch();
      if (!current()) return;
      if (!listed.isSuccess) throw new Error('List readback pending');
      if (after) setAfter(null);
      leaveCommands.current.delete(key);
      setLeaveTarget(null);
      setMessage({ text: remaining ? 'Your membership has changed. Review your current access.' : 'You left {name}.', name: leaveTarget.name });
    } catch (error) {
      if (!current()) return;
      if ([403, 404, 409].includes(error.status)) {
        leaveCommands.current.delete(key);
        setLeaveTarget(null);
        setMessage({ error: true, text: 'Your membership has changed. Review your current access.' });
        await Promise.allSettled([query.refetch(), refresh()]);
      } else setLeaveError(error.status === 401 ? 'Your session has ended. Sign in again to continue.'
        : 'Could not confirm whether you left. Try again to check.');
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

  const checkInvitations = useCallback(async () => {
    const request = ++availabilityRequest.current;
    setAvailability({ state: 'loading' });
    try {
      const access = await workspaces.invitationAccess(accountId);
      if (current() && request === availabilityRequest.current) setAvailability(access);
    } catch (error) {
      if (current() && request === availabilityRequest.current) setAvailability({ state: 'error', failure: readFailure(error) });
    }
  }, [accountId, current]);

  const setInvitationOpen = useCallback(open => setParams(previous => {
    const next = new URLSearchParams(previous);
    if (open) next.set('invitation', '1');
    else next.delete('invitation');
    return next;
  }, { replace: true }), [setParams]);

  useEffect(() => {
    if (!invitationOpen) {
      // A native disclosure can open before the client attaches handlers.
      if (invitationDetails.current?.open) setInvitationOpen(true);
      return;
    }
    if (checkedInitial.current) checkedInitial.current = false;
    else checkInvitations();
  }, [invitationOpen, checkInvitations, setInvitationOpen]);

  function toggleInvitation(event) {
    const open = event.currentTarget.open;
    if (open === invitationOpen) return;
    if (!open) {
      availabilityRequest.current++;
      setAvailability({ state: 'idle' });
      setInvitation('');
      setInvalid(false);
    }
    setInvitationOpen(open);
  }

  async function requestInvitationAgeReview() {
    if (availability.state !== 'age_review_required' || !start('age-review')) return;
    try {
      const result = await firebaseAuth.admission('request', { purpose: 'adult' }, accountId);
      if (!current()) return;
      const access = await workspaces.invitationAccess(accountId);
      if (!current()) return;
      if (access.state === 'age_review_required' && (!access.reference || access.reference !== result.reference)) throw Error();
      setAvailability(access);
    } catch {
      if (current()) setMessage({ error: true, text: 'Your verification request could not be confirmed. Check again.' });
    } finally { finish(); }
  }

  async function acknowledgePolicy() {
    if (availability.state !== 'policy_review_required' || !start('policy-review')) return;
    const { policy: { policyVersion }, policyDigest, revision: expectedRevision } = availability;
    const prior = policyCommand.current;
    if (prior?.policyDigest !== policyDigest || prior?.expectedRevision !== expectedRevision) {
      policyCommand.current = { commandId: crypto.randomUUID(), policyVersion, policyDigest, expectedRevision };
    }
    try {
      const receipt = await workspaces.acknowledgeInvitationPolicy(accountId, policyCommand.current);
      if (!current()) return;
      const access = await workspaces.invitationAccess(accountId);
      if (!current()) return;
      if (!['available', 'verify_email'].includes(access.state) || access.policyDigest !== receipt.policyDigest ||
          access.policyVersion !== receipt.policyVersion || access.revision !== receipt.revision) {
        setAvailability(access);
        throw Error();
      }
      policyCommand.current = null;
      setAvailability(access);
      setMessage({ text: 'Privacy acknowledgement saved to your account.' });
    } catch (error) {
      if (!current()) return;
      if ([403, 409].includes(error?.status)) {
        policyCommand.current = null;
        await checkInvitations();
        if (current()) setMessage({ error: true, text: 'Invitation requirements changed. Review the current requirements.' });
      } else setMessage({ error: true, text: 'Privacy acknowledgement could not be confirmed. Try again to check.' });
    } finally { finish(); }
  }

  async function acceptInvitation(event) {
    event.preventDefault();
    if (availability.state !== 'available' || unconfirmed || pending.current) return;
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
        : error.status === 403 && error.code === 'organization_profile_required'
          ? 'Administrator access requires an organization profile. Ask the sender to invite your organization account or send a member invitation.'
          : inviteErrors[error.status] || 'Could not confirm acceptance. Check your connection and try again.' });
    } finally { finish(); }
  }

  return <section className="membership-page" lang={locale} aria-labelledby="membership-heading">
    <header className="membership-header">
      <div><h1 id="membership-heading" tabIndex={-1} ref={pageHeading}>{t('Workspaces')}</h1><p>{t('Choose a workspace to open.')}</p></div>
      {!query.isError && !query.isPaused && <button type="button" className="membership-refresh" onClick={refreshWorkspaces}
        aria-disabled={Boolean(operation) || query.isFetching} aria-label={t('Refresh workspaces')} title={t('Refresh workspaces')}>
        <RefreshCw size={18} aria-hidden="true" /><span>{t('Refresh workspaces')}</span>
      </button>}
    </header>
    {query.isPending && !query.isPaused && <WorkspaceSkeleton label={t('Checking your workspaces…')} />}
    {(query.isError || query.isPaused) && (canProvision
      ? <p role="alert" className="membership-notice">{t('Workspaces could not be opened. If this is your first time here, set up your personal workspace.')}</p>
      : <ReadRecovery offline={query.isPaused} error={query.error} onRetry={refreshWorkspaces}
        retryLabel={t('Refresh workspaces')} busy={Boolean(operation) || query.isFetching} />)}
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
          {row.canLeave && <button type="button" className="membership-leave" disabled={Boolean(operation)}
            aria-label={t('Leave {name}', { name })} onClick={event => showLeave(row, event.currentTarget)}>{t('Leave')}</button>}
        </li>;
      })}
    </ul>}
    {(after || page?.next || (canProvision && !unconfirmed)) && <div className="membership-actions">
      {after && <button type="button" onClick={() => setAfter(null)} disabled={Boolean(operation)}>{t('First page')}</button>}
      {page?.next && <button type="button" onClick={() => setAfter(page.next)} disabled={Boolean(operation)}>{t('Next page')}</button>}
      {canProvision && !unconfirmed && <button type="button" onClick={provision} disabled={Boolean(operation) || query.isFetching}>{t(operation === 'setup' ? 'Setting up…' : 'Set up personal workspace')}</button>}
    </div>}
    {(page || mayNeedSetup || unconfirmed) && <details ref={invitationDetails} open={invitationOpen || undefined} className="membership-invite" onToggle={toggleInvitation}>
      <summary ref={invitationSummary}><Mail size={20} strokeWidth={1.6} aria-hidden="true" />{t('Have an invitation?')}<ChevronDown size={17} aria-hidden="true" /></summary>
      {availability.state === 'loading' && <WorkspaceSkeleton label={t('Checking invitation availability…')} rows={2} />}
      {availability.state === 'error' && <div className="membership-invite-status">
        <p role="alert">{t('Invitation availability could not be checked.')}</p>
        <RetryRead locale={locale} error={availability.failure} className="membership-refresh"
          onRetry={() => { invitationSummary.current?.focus(); checkInvitations(); }} label={t('Try again')} />
      </div>}
      <WorkspaceInvitationReview access={availability} operation={operation} t={t}
        onCheck={checkInvitations} onRequest={requestInvitationAgeReview} onAcknowledge={acknowledgePolicy} />
      {availability.state === 'available' && <form noValidate onSubmit={acceptInvitation}>
        <label htmlFor="workspace-invitation">{t('Invitation code')}</label>
        <div className="membership-entry">
          <input ref={input} id="workspace-invitation" autoComplete="off" autoCapitalize="none" spellCheck={false}
            value={invitation} maxLength={128} aria-invalid={invalid || undefined} aria-describedby={invalid ? 'invitation-format' : undefined}
            onChange={event => { setInvitation(event.target.value); setInvalid(false); setMessage(null); }} readOnly={Boolean(operation) || Boolean(unconfirmed)} />
          <button type="submit" aria-disabled={Boolean(operation) || Boolean(unconfirmed)}>{t(operation === 'join' ? 'Accepting…' : 'Accept invitation')}</button>
        </div>
        {invalid && <p id="invitation-format" role="alert">{t('Enter the 43-character code from your invitation.')}</p>}
      </form>}
      {availability.state === 'unavailable' && <div className="membership-invite-status">
        <p>{t('Workspace invitations are not available here yet.')}</p>
        <ProductAction onClick={checkInvitations}>{t('Check again')}</ProductAction>
      </div>}
    </details>}
    {page && identity === 'organization' && !memberships.some(hasOrganizationRole) &&
      <ProductAction variant="quiet" to={contact.to}>{contact.title}</ProductAction>}
    {page && identity === 'parent' && active?.isPersonal && active.role === 'OWNER' &&
      <ProductAction variant="quiet" to={family.to}>{features?.guardian ? family.title : family.label}</ProductAction>}
    <Dialog open={Boolean(leaveTarget)} onOpenChange={open => { if (!open && !pending.current) setLeaveTarget(null); }}>
      {leaveTarget && <DialogContent lang={locale} className="membership-leave-dialog"
        onOpenAutoFocus={event => { event.preventDefault(); cancelLeave.current?.focus(); }}
        onCloseAutoFocus={event => { event.preventDefault(); (leaveTrigger.current?.isConnected ? leaveTrigger.current : pageHeading.current)?.focus(); }}>
        <DialogTitle>{t('Leave {name}?', { name: leaveTarget.name })}</DialogTitle>
        <DialogDescription>{t('You’ll lose access to this workspace. To return, you’ll need to be added again.')}</DialogDescription>
        {leaveError && <p role="alert">{t(leaveError)}</p>}
        <div className="membership-dialog-actions">
          <button ref={cancelLeave} type="button" className="v-button" aria-disabled={Boolean(operation)} onClick={() => { if (!pending.current) setLeaveTarget(null); }}>{t('Cancel')}</button>
          <button type="button" className="v-button membership-destructive" aria-disabled={Boolean(operation)} onClick={leaveWorkspace}>
            {t(operation === 'leave' ? 'Checking…' : leaveError ? 'Try again' : 'Leave workspace')}
          </button>
        </div>
      </DialogContent>}
    </Dialog>
    {message && <p className="membership-notice" role={message.error ? 'alert' : 'status'}>{t(message.text, { name: message.name })}</p>}
  </section>;
}
