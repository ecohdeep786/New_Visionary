import { useEffect, useMemo, useRef, useState } from 'react';
import { useIsRestoring, useQuery, useQueryClient } from '@tanstack/react-query';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { privacyCopy } from '@/lib/privacyCopy';
import { privacyExportFilename, privacyRequestsClient, privacyRequestsKey } from '@/services/privacyRequestsClient';
import ProductAction from '@/components/ui/ProductAction';
import ProductPanel from '@/components/ui/ProductPanel';

const exportStates = {
  queued: 'Your export is queued.',
  processing: 'Preparing your export…',
  ready: 'Your export is ready.',
  expired: 'The download window ended. You can request a new export.',
  failed: 'We could not prepare your export. You can try again.',
};
const activeExport = job => job && ['queued', 'processing'].includes(job.state);

export default function PrivacyRequests({ uid, features, locale }) {
  const t = privacyCopy(locale);
  const key = privacyRequestsKey(uid);
  const cache = useQueryClient();
  const restoring = useIsRestoring();
  const client = useMemo(() => privacyRequestsClient(uid, () => firebaseAuth.currentProfile()?.id), [uid]);
  const result = useQuery({ queryKey: key, queryFn: ({ signal }) => client.status(signal), retry: false, retryOnMount: false,
    refetchInterval: query => activeExport(query.state.data?.exportJob) ? 5000 : 30000 });
  const [pending, setPending] = useState(null);
  const [message, setMessage] = useState(null);
  const [review, setReview] = useState(null);
  const activeReview = useRef(null);
  const confirm = review?.text ?? '';
  const commandIds = useRef({});
  const operation = useRef(null);
  const dialog = useRef(null);
  useEffect(() => () => operation.current?.abort(), []);

  const canReview = features.privacy_deletions && result.isSuccess && !result.isPaused &&
    result.data?.deletionJob === null && !restoring;
  const reviewDisabled = !canReview || result.isFetching || Boolean(pending);
  function setConfirm(text) {
    // Reopening the dialog must not revive a previous submission handler.
    activeReview.current = text ? { text } : null;
    setReview(activeReview.current);
  }
  function closeConfirmation() {
    dialog.current?.close();
    setConfirm('');
  }
  useEffect(() => {
    if (!canReview) closeConfirmation();
  }, [canReview]);

  function currentRequestAvailable() {
    const state = cache.getQueryState(key);
    return !reviewDisabled && state?.status === 'success' && state.fetchStatus === 'idle' &&
      state.data?.deletionJob === null && firebaseAuth.currentProfile()?.id === uid;
  }

  async function perform(kind) {
    if (operation.current) return;
    // The status can change on another device before the polling result renders.
    if (kind === 'deletion' && (!review || activeReview.current !== review ||
        !dialog.current?.open || !currentRequestAvailable())) return;
    const controller = new AbortController();
    operation.current = controller;
    setPending(kind);
    setMessage(null);
    try {
      if (kind === 'download') {
        const { id, archiveVersion } = result.data.exportJob;
        const blob = await client.download(id, controller.signal, archiveVersion);
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = privacyExportFilename(archiveVersion);
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
        setMessage({ kind, text: 'Your download started.' });
        return;
      }
      const command = commandIds.current[kind] ??= crypto.randomUUID();
      const job = await client.start(kind, command, controller.signal);
      delete commandIds.current[kind];
      const field = kind === 'export' ? 'exportJob' : 'deletionJob';
      await cache.cancelQueries({ queryKey: key });
      controller.signal.throwIfAborted();
      cache.setQueryData(key, previous => ({ exportJob: null, deletionJob: null, ...previous, [field]: job }));
      if (kind === 'deletion') closeConfirmation();
    } catch (error) {
      if (controller.signal.aborted) return;
      if ([400, 401, 403, 404, 409].includes(error?.status)) delete commandIds.current[kind];
      setMessage({ kind, error: true, text: kind === 'deletion' && error?.status === 401
        ? 'Sign out and sign in again to confirm this request.'
        : 'Your request could not be confirmed. Try again.' });
      if (error?.status === 404) void result.refetch();
    } finally {
      operation.current = null;
      if (!controller.signal.aborted) setPending(null);
    }
  }

  function openConfirmation() {
    if (!currentRequestAvailable()) return;
    setMessage(null);
    setConfirm('');
    dialog.current?.showModal();
  }

  const status = result.isError ? null : result.data;
  const job = status?.exportJob;
  const olderExport = job && job.archiveVersion !== 2;
  const deletion = status?.deletionJob;
  const format = timestamp => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }).format(new Date(timestamp));
  const messageFor = kind => message?.kind === kind && <p className={message.error ? 'v-notice v-error mt-3' : 'v-muted mt-3'}
    role={message.error ? 'alert' : 'status'}>{t(message.text)}</p>;

  return <div className="grid gap-4" aria-label={t('Privacy requests')}>
    {result.isPending && <p className="v-muted" role="status">{t('Loading your privacy requests…')}</p>}
    {result.isError && <div className="v-card">
      <p role="alert">{t('Your privacy requests could not be loaded.')}</p>
      <ProductAction className="mt-3" onClick={() => result.refetch()} busy={result.isFetching}>{t('Refresh status')}</ProductAction>
    </div>}
    <div className="v-trust-actions grid gap-5 lg:grid-cols-2">
      {features.privacy_exports && <ProductPanel aria-labelledby="privacy-export-title">
        <h2 id="privacy-export-title" className="text-lg font-medium">{t('Export your saved work')}</h2>
        <p className="v-muted mt-3">{t('Download a copy of the lessons, drafts, project versions, and conversations saved to your personal workspace.')}</p>
        {job && <div className="mt-4" aria-live="polite">
          <p>{t(job.failureReason === 'size_limit' ? 'Your saved work exceeds the limits for this export.' : exportStates[job.state])}</p>
          {olderExport && <p className="v-muted">{t('This export contains your saved lessons.')}</p>}
          {job.downloadUntil && <p className="v-muted">{t('Download available until {date} UTC.', { date: format(job.downloadUntil) })}</p>}
        </div>}
        {status && <div className="mt-4 flex flex-wrap gap-3">
          {job?.state === 'ready' && <ProductAction variant="primary" disabled={Boolean(pending)} busy={pending === 'download'} onClick={() => perform('download')}>
            {t(olderExport ? 'Download lessons' : 'Download saved work')}
          </ProductAction>}
          {(job?.state !== 'ready' || olderExport) && <ProductAction variant={job?.state === 'ready' ? 'quiet' : 'primary'}
            disabled={Boolean(pending) || Boolean(!olderExport && activeExport(job))} busy={pending === 'export'} onClick={() => perform('export')}>
            {t(olderExport ? 'Request saved work export' : 'Request export')}
          </ProductAction>}
        </div>}
        {messageFor('export')}{messageFor('download')}
      </ProductPanel>}
      {features.privacy_deletions && <ProductPanel aria-labelledby="privacy-deletion-title">
        <h2 id="privacy-deletion-title" className="text-lg font-medium">{t('Account deletion')}</h2>
        <p className="v-muted mt-3">{t('Submit a request for review. You can check its status here from any device.')}</p>
        {deletion ? <div className="mt-4" aria-live="polite">
          <p>{t('Awaiting review')}</p>
          <p className="v-muted">{t('Requested {date} UTC.', { date: format(deletion.requestedAt) })}</p>
        </div> : status && <ProductAction className="mt-4" disabled={reviewDisabled} onClick={openConfirmation}>
          {t('Request account deletion')}
        </ProductAction>}
        <dialog ref={dialog} className="v-card v-classroom-dialog" aria-labelledby="privacy-confirm-title"
          onCancel={event => { if (pending) event.preventDefault(); else setConfirm(''); }}>
          <form onSubmit={event => { event.preventDefault(); if (confirm === 'DELETE') void perform('deletion'); }}>
            <h3 id="privacy-confirm-title" className="text-lg font-medium">{t('Confirm deletion request')}</h3>
            <p className="v-muted mt-3">{t('Your account stays active while the request is reviewed.')}</p>
            <label htmlFor="privacy-delete-confirmation" className="mt-4 block">{t('Type DELETE to confirm')}</label>
            <input id="privacy-delete-confirmation" className="mt-2 w-full rounded-lg border bg-transparent px-3 py-2"
              value={confirm} onChange={event => setConfirm(event.target.value)} disabled={Boolean(pending)} autoComplete="off" spellCheck={false} />
            {messageFor('deletion')}
            <div className="v-classroom-actions mt-4">
              <ProductAction onClick={closeConfirmation} disabled={Boolean(pending)}>{t('Cancel')}</ProductAction>
              <ProductAction type="submit" variant="danger" disabled={confirm !== 'DELETE' || reviewDisabled} busy={pending === 'deletion'}>
                {t('Submit request')}
              </ProductAction>
            </div>
          </form>
        </dialog>
      </ProductPanel>}
    </div>
  </div>;
}
