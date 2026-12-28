import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { invitationCursor, invitationEmailValid, organizationInvitations, organizationInvitationsKey } from '@/services/organizationInvitations';
import { invitationPanelPath } from '@/services/connectedWorkspaces';
import ProductAction from '@/components/ui/ProductAction';
import ProductPanel from '@/components/ui/ProductPanel';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';

const confirmationFailure = 'The invitation could not be confirmed. Check pending invitations before creating another.';
const denied = problem => problem?.status === 401 || problem?.status === 403;

function noLongerPending(page, email, id) {
  const match = page.entries.find(row => row.email.toLowerCase() === email.toLowerCase());
  // An absent address on one page of a longer list proves nothing.
  return match ? match.id !== id : !page.after && !page.next;
}

export default function OrganizationInvitations({ uid, workspaceId, locale, t }) {
  const [params, setParams] = useSearchParams();
  const after = invitationCursor(params);
  const client = useMemo(() => organizationInvitations(uid, workspaceId, () => firebaseAuth.currentProfile()?.id), [uid, workspaceId]);
  const cache = useQueryClient();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('MEMBER');
  const [issued, setIssued] = useState(null);
  const [withdraw, setWithdraw] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const operation = useRef(null);
  const receiptRef = useRef(null);
  const withdrawalRef = useRef(null);
  const revokedIds = useRef(new Set());
  useEffect(() => () => {
    withdrawalRef.current = null;
    operation.current?.abort();
  }, []);

  function changeWithdrawal(row) {
    // A fresh selection invalidates callbacks even if the same row is reopened.
    const selection = row && { ...row, checkOnly: revokedIds.current.has(row.id) };
    withdrawalRef.current = selection;
    setWithdraw(selection);
    setError('');
  }

  function cancelWithdrawal() {
    if (!operation.current && withdrawalRef.current === withdraw) changeWithdrawal(null);
  }

  const retire = useCallback(receipt => {
    if (receiptRef.current !== receipt) return;
    receiptRef.current = null;
    operation.current?.abort();
    operation.current = null;
    setBusy(false);
    setIssued(null);
    setEmail('');
    setRole('MEMBER');
    setError('');
    setNotice('This invitation is no longer active.');
  }, []);

  useEffect(() => {
    if (!issued) return;
    let timer;
    function checkExpiry() {
      clearTimeout(timer);
      const remaining = Date.parse(issued.expiresAt) - Date.now();
      if (remaining <= 0) retire(issued);
      else timer = setTimeout(checkExpiry, Math.min(remaining, 2147483647));
    }
    checkExpiry();
    window.addEventListener('focus', checkExpiry);
    window.document?.addEventListener('visibilitychange', checkExpiry);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('focus', checkExpiry);
      window.document?.removeEventListener('visibilitychange', checkExpiry);
    };
  }, [issued, retire]);

  function clearAccess() {
    receiptRef.current = null;
    revokedIds.current.clear();
    changeWithdrawal(null);
    operation.current?.abort();
    operation.current = null;
    setBusy(false);
    setIssued(null);
    setEmail('');
    setRole('MEMBER');
    setNotice('');
    // Invalidate alone retains recipient addresses. Forget every page for this workspace.
    const pages = { queryKey: ['account', uid, 'organization', workspaceId, 'invitations'] };
    void cache.cancelQueries(pages);
    cache.setQueriesData(pages, null);
    void cache.invalidateQueries({ ...pages, refetchType: 'none' });
  }

  const query = useQuery({ queryKey: organizationInvitationsKey(uid, workspaceId, after),
    queryFn: async ({ signal }) => {
      const receipt = receiptRef.current;
      try {
        const page = await client.page(after, signal);
        if (signal.aborted) return page;
        if (receipt?.confirmed && noLongerPending(page, receipt.email, receipt.invitationId)) retire(receipt);
        const selection = withdrawalRef.current;
        if (selection && noLongerPending(page, selection.email, selection.id)) {
          changeWithdrawal(null);
          operation.current?.abort();
          operation.current = null;
          setBusy(false);
          setNotice('This invitation is no longer active.');
        }
        return page;
      }
      catch (problem) {
        // Cancel confirmation now, before a later success can replace a batched error.
        if (!signal.aborted && denied(problem)) clearAccess();
        throw problem;
      }
    }, retry: false, retryOnMount: false });

  function move(next) {
    const updated = new URLSearchParams(params);
    if (next) updated.set('inviteAfter', next);
    else updated.delete('inviteAfter');
    setParams(updated);
  }

  async function run(work, failure) {
    if (operation.current || needsAdmission) return;
    const controller = new AbortController();
    operation.current = controller;
    setBusy(true);
    setError('');
    setNotice('');
    try { await work(controller.signal); }
    catch (problem) {
      if (!controller.signal.aborted) {
        if (denied(problem)) return clearAccess();
        setError(failure(problem));
        await cache.invalidateQueries({ queryKey: ['account', uid, 'organization', workspaceId, 'invitations'] });
      }
    } finally {
      if (operation.current === controller) operation.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  async function confirmIssued(receipt, signal) {
    const id = await client.pending(receipt.email, signal);
    if (signal.aborted) return;
    if (id !== receipt.invitationId || Date.parse(receipt.expiresAt) <= Date.now()) return retire(receipt);
    receiptRef.current = { ...receipt, confirmed: true };
    setIssued(receiptRef.current);
    setEmail('');
    move(null);
    await cache.invalidateQueries({ queryKey: ['account', uid, 'organization', workspaceId] });
  }

  function issue(event) {
    event.preventDefault();
    const recipient = email.trim().toLowerCase();
    if (!invitationEmailValid(recipient) || issued || !query.data || query.isError) return;
    let receipt;
    run(async signal => {
      const result = await client.issue(recipient, role, signal);
      if (signal.aborted) return;
      receipt = { ...result, email: recipient, confirmed: false };
      receiptRef.current = receipt;
      setIssued(receipt);
      await confirmIssued(receipt, signal);
    }, problem => {
      if (receipt || problem.status !== 409) return confirmationFailure;
      return problem.code === 'conflict' ? 'This address already has a pending invitation. Review it in the list.'
        : 'Check your signed-in account and reload the page before trying again.';
    });
  }

  function revoke() {
    if (!withdraw || withdrawalRef.current !== withdraw) return;
    run(async signal => {
      if (!withdraw.checkOnly) {
        await client.revoke(withdraw.id, signal);
        if (signal.aborted) return;
        revokedIds.current.add(withdraw.id);
        changeWithdrawal(withdraw);
      }
      if (await client.pending(withdraw.email, signal) === withdraw.id) throw Error('Invitation still pending.');
      if (signal.aborted) return;
      changeWithdrawal(null);
      setNotice('Invitation withdrawn.');
      await cache.invalidateQueries({ queryKey: ['account', uid, 'organization', workspaceId] });
    }, () => 'The withdrawal could not be confirmed. Check the invitation and try again.');
  }

  const pending = query.data;
  const entries = pending?.entries.filter(row => Date.parse(row.expiresAt) > Date.now());
  const needsAdmission = denied(query.error) || pending === null;
  const labels = { MEMBER: t('Member'), ADMIN: t('Administrator') };
  return <ProductPanel aria-labelledby="organization-invite-title">
    <h2 id="organization-invite-title" className="mb-4 text-lg font-medium">{t('Workspace invitations')}</h2>
    {query.isPending && <p role="status" className="v-muted">{t('Checking invitations…')}</p>}
    {(query.isError || needsAdmission) && <div className="space-y-3">
      <p role="alert">{t(needsAdmission ? 'Current adult verification and privacy acknowledgement are required to manage invitations.'
        : 'Invitations could not be loaded.')}</p>
      {needsAdmission && <ProductAction to={invitationPanelPath}>{t('Review invitation requirements')}</ProductAction>}
      <ProductAction onClick={() => after ? move(null) : query.refetch()}>{t('Refresh invitations')}</ProductAction>
    </div>}
    {notice && <p role="status" className="v-notice mb-3">{t(notice)}</p>}
    {error && !withdraw && <p role="alert" className="mb-3">{t(error)}</p>}
    {pending && !query.isError && <>
      <form className="flex flex-wrap items-end gap-3" onSubmit={issue}>
        <div className="min-w-0 flex-1">
          <label className="block text-sm" htmlFor="organization-invite-email">{t('Recipient email')}</label>
          <input className="v-field mt-2 w-full" id="organization-invite-email" type="email" required maxLength={254}
            autoComplete="off" value={email} disabled={busy || !!issued}
            onChange={event => { setEmail(event.target.value); setError(''); }} />
        </div>
        <div>
          <label className="block text-sm" htmlFor="organization-invite-role">{t('Workspace role')}</label>
          <select className="v-field mt-2" id="organization-invite-role" value={role} disabled={busy || !!issued}
            aria-describedby={role === 'ADMIN' ? 'organization-invite-requirement' : undefined}
            onChange={event => setRole(event.target.value)}>
            <option value="MEMBER">{labels.MEMBER}</option>
            <option value="ADMIN">{labels.ADMIN}</option>
          </select>
        </div>
        <ProductAction type="submit" variant="primary" disabled={busy || !!issued || !invitationEmailValid(email.trim())}>
          {t('Create invitation')}
        </ProductAction>
      </form>
      {role === 'ADMIN' && <p id="organization-invite-requirement" className="v-muted mt-2 text-sm" role="status">
        {t('Administrator access requires an organization profile. For other profiles, choose Member.')}
      </p>}
      <h3 className="mb-3 mt-6 font-medium">{t('Pending invitations')}</h3>
      {entries.length ? <ul className="divide-y">
        {entries.map(row => <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
          <div className="min-w-0 break-all">
            <p>{row.email}</p>
            <p className="v-muted text-sm">{labels[row.role]} · {t('Expires {date}', {
              date: new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(row.expiresAt)),
            })}</p>
          </div>
          <ProductAction aria-label={t('Withdraw invitation for {email}', { email: row.email })}
            disabled={busy || !!issued} onClick={() => changeWithdrawal(row)}>{t('Withdraw invitation')}</ProductAction>
        </li>)}
      </ul> : <p className="v-muted">{t('No pending invitations on this page.')}</p>}
      {(after || pending.next) && <nav className="mt-3 flex flex-wrap gap-3" aria-label={t('Invitation pages')}>
        {after && <ProductAction disabled={busy || !!issued} onClick={() => move(null)}>{t('First page')}</ProductAction>}
        {pending.next && <ProductAction disabled={busy || !!issued} onClick={() => move(pending.next)}>{t('Next page')}</ProductAction>}
      </nav>}
    </>}
    {issued && !needsAdmission && <div className="v-notice mt-4 space-y-3">
      {issued.confirmed ? <>
        <p role="status">{t('Invitation created for {email}.', { email: issued.email })}</p>
        <p>{t('Share the code with this recipient. They can enter it on their Workspaces page.')}</p>
        <label className="block text-sm" htmlFor="organization-invite-code">{t('Invitation code')}</label>
        <input className="v-field w-full" id="organization-invite-code" readOnly value={issued.token}
          autoComplete="off" spellCheck={false} onFocus={event => event.currentTarget.select()} />
      </> : <ProductAction disabled={busy} onClick={() => run(signal => confirmIssued(issued, signal),
        () => confirmationFailure)}>{t('Retry confirmation')}</ProductAction>}
      <ProductAction disabled={busy} onClick={() => { receiptRef.current = null; setIssued(null); setError(''); }}>{t('Close')}</ProductAction>
    </div>}
    <Dialog open={!!withdraw && !needsAdmission} onOpenChange={open => { if (!open) cancelWithdrawal(); }}>
      {withdraw && !needsAdmission && <DialogContent lang={locale}>
        <DialogTitle>{t('Withdraw the invitation for {email}?', { email: withdraw.email })}</DialogTitle>
        <DialogDescription>{t('The recipient will be unable to use this invitation code.')}</DialogDescription>
        {error && <p role="alert">{t(error)}</p>}
        <div className="flex flex-wrap gap-3">
          <ProductAction disabled={busy} onClick={cancelWithdrawal}>{t('Cancel')}</ProductAction>
          <ProductAction variant="primary" busy={busy} onClick={revoke}>
            {t(withdraw.checkOnly ? 'Retry confirmation' : 'Confirm withdrawal')}
          </ProductAction>
        </div>
      </DialogContent>}
    </Dialog>
  </ProductPanel>;
}
