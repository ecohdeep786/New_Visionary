import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { createAuthTransport } from '@/api/firebase/authTransport';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { connectedSurfaceCopy } from '@/lib/connectedSurfaceCopy';
import { deviceTransferCopy } from '@/lib/deviceTransferCopy';
import { localMigrationClient, prepareDeviceTransfer } from '@/services/localMigrationClient';
import { currentDeviceLessonReview, removeConfirmedDeviceLessons, reviewDeviceLessons } from '@/services/localMigrationService';
import { quarantineDeviceLessons } from '@/services/legacyStorageGuard';
import { learningResumeClient } from '@/services/learningResumeClient';
import ProductAction from '@/components/ui/ProductAction';
import ProductPanel from '@/components/ui/ProductPanel';

const request = createAuthTransport({ basePath: '/api/account/migration/local' });
const currentAccount = () => firebaseAuth.currentProfile()?.id;

export default function MigrationReview({ accountId, role, workspace, locale }) {
  const workspaceId = workspace.id;
  const t = (key, replacements) => deviceTransferCopy(locale, key, replacements);
  const common = connectedSurfaceCopy(locale);
  const [review, setReview] = useState(null);
  const [notice, setNotice] = useState(null);
  const [done, setDone] = useState(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(null);
  const [retry, setRetry] = useState(false);
  const active = useRef(null);
  const client = localMigrationClient(accountId, workspaceId, currentAccount, request);
  const status = useQuery({
    queryKey: ['account', accountId, 'device-transfer', workspaceId],
    queryFn: ({ signal }) => client.status(signal),
    retry: false, gcTime: 0, staleTime: 0, refetchOnWindowFocus: 'always',
  });
  useEffect(() => () => active.current?.abort(), []);
  useEffect(() => {
    if (status.data?.status === 'complete' && currentAccount() === accountId) quarantineDeviceLessons(accountId);
  }, [accountId, status.data]);

  if (status.error?.status === 404) return null;
  const transferred = copied || (status.data?.status === 'complete' ? status.data.count : 0);

  async function inspect() {
    if (busy || active.current || !status.isSuccess || currentAccount() !== accountId) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setNotice(null);
    setCopied(null);
    setDone(null);
    setRetry(false);
    try {
      const source = reviewDeviceLessons(accountId, role);
      const plan = await prepareDeviceTransfer(source, accountId, workspaceId, role);
      if (!controller.signal.aborted && currentAccount() === accountId) setReview({ source, plan });
    } catch {
      if (!controller.signal.aborted) {
        setReview(null);
        setNotice('These device records could not be reviewed. They are still on this device.');
      }
    } finally {
      active.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  async function move() {
    if (!review?.plan || busy || active.current || currentAccount() !== accountId) return;
    if (!currentDeviceLessonReview(review.source)) {
      setReview(null);
      setNotice('The lessons on this device changed. Review them again before moving.');
      return;
    }
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setDone(0);
    setNotice(null);
    const { plan, source } = review;
    try {
      const receipt = await client.move(plan, (sessionId, signal) =>
        learningResumeClient({ accountId, workspaceId, sessionId }, currentAccount).read(signal), setDone, controller.signal);
      if (controller.signal.aborted || currentAccount() !== accountId) return;
      quarantineDeviceLessons(accountId);
      const removed = removeConfirmedDeviceLessons(source, plan.lessons.map(lesson => lesson.id));
      setCopied(receipt.count);
      setReview(null);
      setRetry(false);
      if (!removed) setNotice('This device’s copy could not be removed. The confirmed drafts are available in Learn.');
      void status.refetch();
    } catch (error) {
      if (!controller.signal.aborted && currentAccount() === accountId) {
        const conflict = error?.status === 409;
        if (conflict) setReview(null);
        setRetry(!conflict);
        setNotice(conflict
          ? 'The server found a different transfer for this draft. Your device copy is still here.'
          : 'The transfer was interrupted. Retry to continue. Your device copy is still here.');
      }
    } finally {
      active.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  function keep() {
    active.current?.abort();
    setBusy(false);
    setReview(null);
    setDone(null);
    setNotice(null);
  }

  return <ProductPanel id="settings-device-transfer" aria-labelledby="device-transfer-title">
    <h2 id="device-transfer-title" className="text-lg font-medium">{t('Move lessons from this device')}</h2>
    <p className="mt-2 v-muted">{t('Review older lessons saved on this device before moving them to your account.')}</p>
    {status.isPending && <p className="mt-3 v-muted" role="status">{t('Checking device transfer…')}</p>}
    {status.isError && <div className="mt-3">
      <p className="v-muted" role="alert">{t('Device transfer could not be checked. Try again.')}</p>
      <ProductAction className="mt-3" busy={status.isFetching} onClick={() => status.refetch()}>{common('Try again')}</ProductAction>
    </div>}
    {status.isSuccess && !review && <>
      {!copied && status.data?.status === 'in_progress' && <p className="mt-3 v-muted">{t('A transfer was started. Review this device to continue.')}</p>}
      {transferred > 0 && <p className="mt-3" role="status">{t(transferred === 1
        ? 'Moved one lesson draft to your account.' : 'Moved {count} lesson drafts to your account.', { count: transferred })}</p>}
      <div className="mt-4 flex flex-wrap gap-3">
        <ProductAction busy={busy} onClick={inspect}>{t('Review device lessons')}</ProductAction>
        {transferred > 0 && <ProductAction to="/dashboard/learn">{common('Back to Learn')}</ProductAction>}
      </div>
    </>}
    {review && <div className="mt-4">
      {review.plan ? <>
        <p>{t('These drafts will be saved to {workspace}.', { workspace: workspace.name })}</p>
        <p className="mt-2 v-muted">{t('The moved drafts are removed from this device after your account confirms the transfer.')}</p>
        <ol className="mt-2 list-decimal space-y-1 pl-6">
          {review.plan.lessons.map(lesson => <li key={lesson.id} className="break-words" lang={lesson.locale}>{lesson.title}</li>)}
        </ol>
        {review.plan.remaining > 0 && <p className="mt-3 v-muted">{t(review.plan.remaining === 1
          ? 'One more lesson can be reviewed in the next transfer.'
          : '{count} more lessons can be reviewed in the next transfer.', { count: review.plan.remaining })}</p>}
      </> : !review.source.blocked && <p role="status">{t('There are no older lessons to move for this account on this device.')}</p>}
      {review.source.blocked > 0 && <p className="mt-3 v-muted">{t(review.source.blocked === 1
        ? 'One lesson needs a separate review and will stay on this device.'
        : '{count} lessons need a separate review and will stay on this device.', { count: review.source.blocked })}</p>}
      <div className="mt-4 flex flex-wrap gap-3">
        {review.plan && <ProductAction variant="primary" busy={busy} onClick={move}>{retry ? common('Try again') : t('Move reviewed lessons')}</ProductAction>}
        <ProductAction onClick={keep}>{t(busy ? 'Stop transfer' : 'Keep on this device')}</ProductAction>
      </div>
      {done !== null && review.plan && <p className="mt-3" role="status">{t('Confirmed {count} of {total} lesson drafts.', { count: done, total: review.plan.lessons.length })}</p>}
    </div>}
    {notice && <p className="mt-3 v-muted" role="alert">{t(notice)}</p>}
  </ProductPanel>;
}
