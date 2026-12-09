import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { createAuthTransport } from '@/api/firebase/authTransport';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { connectedSurfaceCopy } from '@/lib/connectedSurfaceCopy';
import { deviceTransferCopy } from '@/lib/deviceTransferCopy';
import { localMigrationClient, prepareDeviceTransfer } from '@/services/localMigrationClient';
import { currentDeviceLessonReview, currentDeviceProjectReview, removeConfirmedDeviceLessons, removeConfirmedDeviceProjects,
  reviewDeviceLessons, reviewDeviceProjects } from '@/services/localMigrationService';
import { quarantineDeviceLessons, quarantineDeviceProjects } from '@/services/legacyStorageGuard';
import { learningResumeClient } from '@/services/learningResumeClient';
import { privateProjects } from '@/services/privateProjects';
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
  const capable = status.data?.projectDrafts === true;
  const transfer = status.data?.current;
  useEffect(() => () => active.current?.abort(), []);
  useEffect(() => {
    if (transfer?.status !== 'complete' || currentAccount() !== accountId) return;
    if (transfer.lessons) quarantineDeviceLessons(accountId);
    if (transfer.projects) quarantineDeviceProjects(accountId);
  }, [accountId, transfer]);

  if (status.error?.status === 404) return null;
  const confirmed = copied ?? (transfer?.status === 'complete' ? transfer : null);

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
      const projectSource = capable ? reviewDeviceProjects(accountId, role) : undefined;
      const plan = await prepareDeviceTransfer(source, accountId, workspaceId, role, projectSource);
      if (!controller.signal.aborted && currentAccount() === accountId) setReview({ source, projectSource, plan });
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
    const { plan, source, projectSource } = review;
    if (plan.lessons.length && !currentDeviceLessonReview(source) ||
        plan.projects.length && !currentDeviceProjectReview(projectSource)) {
      setReview(null);
      setNotice('The drafts on this device changed. Review them again before moving.');
      return;
    }
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setDone(0);
    setNotice(null);
    try {
      const projects = privateProjects({ personId: accountId, workspaceId }, currentAccount,
        () => !controller.signal.aborted, undefined, { private_project_continuity: capable });
      const receipt = await client.move(plan, {
        lesson: (sessionId, signal) => learningResumeClient({ accountId, workspaceId, sessionId }, currentAccount).read(signal),
        project: async (id, signal) => {
          const [record, position] = await Promise.all([projects.current(id), projects.position.read(id, undefined, signal)]);
          return { baseRevision: record.project.currentRevision, base: record.head?.payload ?? null, draft: position?.draft ?? null };
        },
      }, setDone, controller.signal);
      if (controller.signal.aborted || currentAccount() !== accountId) return;
      if (receipt.lessons) quarantineDeviceLessons(accountId);
      if (receipt.projects) quarantineDeviceProjects(accountId);
      const lessonsRemoved = !receipt.lessons || removeConfirmedDeviceLessons(source, plan.lessons.map(lesson => lesson.id));
      const projectsRemoved = !receipt.projects || removeConfirmedDeviceProjects(projectSource, plan.projects.map(project => project.id));
      setCopied(receipt);
      setReview(null);
      setRetry(false);
      if (!lessonsRemoved || !projectsRemoved) setNotice('The confirmed drafts are saved to your account. Their device copies were kept.');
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

  const plan = review?.plan;
  const projectCopies = plan?.projects ?? [];
  return <ProductPanel id="settings-device-transfer" aria-labelledby="device-transfer-title">
    <h2 id="device-transfer-title" className="text-lg font-medium">{t(capable ? 'Move drafts from this device' : 'Move lessons from this device')}</h2>
    <p className="mt-2 v-muted">{t(capable ? 'Review older lesson and Build drafts before moving them to your personal workspace.'
      : 'Review older lessons saved on this device before moving them to your account.')}</p>
    {status.isPending && <p className="mt-3 v-muted" role="status">{t('Checking device transfer…')}</p>}
    {status.isError && <div className="mt-3">
      <p className="v-muted" role="alert">{t('Device transfer could not be checked. Try again.')}</p>
      <ProductAction className="mt-3" busy={status.isFetching} onClick={() => status.refetch()}>{common('Try again')}</ProductAction>
    </div>}
    {status.isSuccess && !review && <>
      {!copied && transfer?.status === 'in_progress' && <p className="mt-3 v-muted">{t('A transfer was started. Review this device to continue.')}</p>}
      {confirmed?.lessons > 0 && <p className="mt-3" role="status">{t(confirmed.lessons === 1
        ? 'Moved one lesson draft to your account.' : 'Moved {count} lesson drafts to your account.', { count: confirmed.lessons })}</p>}
      {confirmed?.projects > 0 && <p className="mt-3" role="status">{t(confirmed.projects === 1
        ? 'Moved one Build draft to your account.' : 'Moved {count} Build drafts to your account.', { count: confirmed.projects })}</p>}
      <div className="mt-4 flex flex-wrap gap-3">
        <ProductAction busy={busy} onClick={inspect}>{t(capable ? 'Review device drafts' : 'Review device lessons')}</ProductAction>
        {confirmed?.lessons > 0 && <ProductAction to="/dashboard/learn">{common('Back to Learn')}</ProductAction>}
        {confirmed?.projects > 0 && <ProductAction to={copied?.copiedProjects.length === 1
          ? '/dashboard/build?artifact=' + encodeURIComponent(copied.copiedProjects[0]) : '/dashboard/build'}>
          {t(copied?.copiedProjects.length === 1 ? 'Open the copied draft' : 'Open Build')}
        </ProductAction>}
      </div>
    </>}
    {review && <div className="mt-4">
      {plan ? <>
        <p>{t('These drafts will be saved to {workspace}.', { workspace: workspace.name })}</p>
        <p className="mt-2 v-muted">{t('The moved drafts are removed from this device after your account confirms the transfer.')}</p>
        {plan.lessons.length > 0 && <ol aria-label={t('Lesson drafts')} className="mt-2 list-decimal space-y-1 pl-6">
          {plan.lessons.map(lesson => <li key={lesson.id} className="break-words" lang={lesson.locale}>{lesson.title}</li>)}
        </ol>}
        {projectCopies.length > 0 && <ul aria-label={t('Build drafts')} className="mt-3 space-y-2">
          {projectCopies.map(project => <li key={project.id} className="grid gap-1 break-words rounded-xl border border-[var(--v-border)] p-3">
            <p className="font-medium">{project.draft.title.trim() || project.originalTitle}</p>
            <p className="text-sm v-muted">{new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(project.savedAt))}</p>
            <p className="text-sm v-muted">{t(project.base ? 'Includes the original saved version.' : 'This draft has no recorded original version.')}</p>
            {review.projectSource.retained.includes(project.id) && <p className="text-sm v-muted">{t('Earlier project details stay on this device.')}</p>}
          </li>)}
        </ul>}
        {plan.remainingLessons > 0 && <p className="mt-3 v-muted">{t(plan.remainingLessons === 1
          ? 'One more lesson can be reviewed in the next transfer.'
          : '{count} more lessons can be reviewed in the next transfer.', { count: plan.remainingLessons })}</p>}
        {plan.remainingProjects > 0 && <p className="mt-3 v-muted">{t('{count} more Build drafts can be reviewed in the next transfer.', { count: plan.remainingProjects })}</p>}
      </> : !review.source.blocked && !review.projectSource?.blocked &&
        <p role="status">{t(capable ? 'There are no older drafts to move for this account on this device.'
          : 'There are no older lessons to move for this account on this device.')}</p>}
      {review.source.blocked > 0 && <p className="mt-3 v-muted">{t(review.source.blocked === 1
        ? 'One lesson needs a separate review and will stay on this device.'
        : '{count} lessons need a separate review and will stay on this device.', { count: review.source.blocked })}</p>}
      {review.projectSource?.blocked > 0 && <p className="mt-3 v-muted">{t(review.projectSource.blocked === 1
        ? 'One Build draft needs a separate review and will stay on this device.'
        : '{count} Build drafts need a separate review and will stay on this device.', { count: review.projectSource.blocked })}</p>}
      <div className="mt-4 flex flex-wrap gap-3">
        {plan && <ProductAction variant="primary" busy={busy} onClick={move}>{retry ? common('Try again')
          : t(projectCopies.length ? 'Move reviewed drafts' : 'Move reviewed lessons')}</ProductAction>}
        <ProductAction onClick={keep}>{t(busy ? 'Stop transfer' : 'Keep on this device')}</ProductAction>
      </div>
      {done !== null && plan && <p className="mt-3" role="status">{t(projectCopies.length
        ? 'Confirmed {count} of {total} drafts.' : 'Confirmed {count} of {total} lesson drafts.',
      { count: done, total: plan.lessons.length + projectCopies.length })}</p>}
    </div>}
    {notice && <p className="mt-3 v-muted" role="alert">{t(notice)}</p>}
  </ProductPanel>;
}
