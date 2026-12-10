import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { organizationCopy } from '@/lib/organizationCopy';
import { workspaceWriteAllowed } from '@/lib/workspaceWrites';
import { organizationExportClient, organizationExportKey, organizationReportFilename } from '@/services/organizationExportClient';
import ProductAction from '@/components/ui/ProductAction';
import ProductPanel from '@/components/ui/ProductPanel';

const currentAccount = () => firebaseAuth.currentProfile()?.id;
const states = { queued: 'Export queued.', processing: 'Preparing the report…', ready: 'Report ready to download.',
  expired: 'The download window ended.', failed: 'The report could not be prepared.' };
const running = job => job?.state === 'queued' || job?.state === 'processing';

export default function OrganizationReportExport({ uid, workspace, report, locale, writeStatus }) {
  const t = (value, values) => organizationCopy(locale, value, values);
  const { id, sourceRevision } = report;
  const client = useMemo(() => organizationExportClient(uid, workspace, id, sourceRevision, currentAccount),
    [uid, workspace, id, sourceRevision]);
  const cache = useQueryClient();
  const key = organizationExportKey(uid, workspace, id, sourceRevision);
  const query = useQuery({ queryKey: key, queryFn: ({ signal }) => client.status(signal),
    retry: false, retryOnMount: false, refetchInterval: result => running(result.state.data) ? 3000 : result.state.data?.state === 'ready' ? 30000 : false });
  const [pending, setPending] = useState(null);
  const [message, setMessage] = useState(null);
  const operation = useRef(null);
  const commandId = useRef(null);
  useEffect(() => () => operation.current?.abort(), []);
  const job = query.isError ? null : query.data;
  const ready = job?.state === 'ready';

  async function execute() {
    if (!workspaceWriteAllowed(writeStatus) || operation.current) return;
    const controller = new AbortController();
    operation.current = controller;
    setPending(ready ? 'download' : 'prepare');
    setMessage(null);
    try {
      if (ready) {
        const blob = await client.download(job.id, controller.signal);
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = organizationReportFilename;
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
        setMessage({ text: 'Report download started.' });
      } else {
        commandId.current ??= crypto.randomUUID();
        const queued = await client.start(commandId.current, controller.signal);
        commandId.current = null;
        await cache.cancelQueries({ queryKey: key, exact: true });
        controller.signal.throwIfAborted();
        cache.setQueryData(key, queued);
      }
    } catch (cause) {
      if (controller.signal.aborted) return;
      if ([400,401,403,404,409].includes(cause?.status)) {
        commandId.current = null;
        void query.refetch();
      }
      const text = cause?.code === 'organization_export_queue_full' ? 'Wait for a report export to finish before requesting another.' :
        ready ? 'The report download could not be confirmed.' : 'The export request could not be confirmed.';
      setMessage({ text, failed: true });
    } finally {
      operation.current = null;
      if (!controller.signal.aborted) setPending(null);
    }
  }

  const until = ready && new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }).format(new Date(job.downloadUntil));
  return <ProductPanel aria-labelledby="organization-report-export">
    <h2 id="organization-report-export" className="text-lg font-medium">{t('Report export')}</h2>
    {query.isPending && <p className="v-muted mt-2" role="status">{t('Checking export status…')}</p>}
    {query.isError && <div className="mt-3 grid justify-items-start gap-3">
      <p role="alert">{t('Export status is unavailable.')}</p>
      <ProductAction busy={query.isFetching} onClick={() => query.refetch()}>{t('Refresh status')}</ProductAction>
    </div>}
    {job && <div className="mt-2" role="status">
      <p>{t(states[job.state])}</p>
      {until && <p className="v-muted mt-1">{t('Download available until {date} UTC.', { date: until })}</p>}
    </div>}
    {query.isSuccess && <ProductAction variant="primary" className="mt-4" busy={pending !== null}
      disabled={running(job) || !workspaceWriteAllowed(writeStatus)} onClick={execute}>
      {t(ready ? 'Download report' : 'Prepare report export')}
    </ProductAction>}
    {message && <p role={message.failed ? 'alert' : 'status'} className={message.failed ? 'v-notice v-error mt-3' : 'v-muted mt-3'}>{t(message.text)}</p>}
  </ProductPanel>;
}
