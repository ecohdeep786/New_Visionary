import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { downloadBlob } from '@/lib/downloadText';

export default function SavedFileDownload({ client, projectId, version, file, t }) {
  const active = useRef(null);
  const [review, setReview] = useState(null);
  const [state, setState] = useState('');
  useLayoutEffect(() => {
    setReview(null);
    setState('');
    return () => {
      active.current?.controller.abort();
      active.current = null;
    };
  }, [client, client.downloadPolicy, projectId, version, file.uploadId, file.name, file.digest]);

  useEffect(() => {
    if (!review) return;
    const timer = setTimeout(() => {
      if (active.current?.review !== review) return;
      active.current.controller.abort();
      active.current = null;
      setReview(null);
      setState('expired');
    }, Math.max(0, review.expiresAt - Date.now()));
    return () => clearTimeout(timer);
  }, [review]);

  function begin() {
    if (active.current) return;
    try {
      const next = client.reviewDownload(projectId, version, file);
      active.current = { review: next, controller: new AbortController() };
      setReview(next);
      setState('');
    } catch {
      setState('unavailable');
    }
  }

  function cancel() {
    if (active.current?.review !== review) return;
    active.current.controller.abort();
    active.current = null;
    setReview(null);
  }

  async function download() {
    const operation = active.current;
    if (!operation || operation.review !== review || operation.started) return;
    if (Date.now() >= review.expiresAt) {
      cancel();
      setState('expired');
      return;
    }
    operation.started = true;
    const { controller } = operation;
    setState('downloading');
    try {
      const { blob, name } = await client.downloadFile(projectId, version, file, controller.signal, review);
      if (controller.signal.aborted) return;
      downloadBlob(name, blob);
      setState('');
    } catch (error) {
      if (!controller.signal.aborted) {
        if (error.code === 'download_permission') setState('permission');
        else setState([401, 403, 404, 409].includes(error.status) ? 'unavailable' : 'retry');
      }
    } finally {
      if (active.current === operation) {
        active.current = null;
        setReview(null);
      }
    }
  }
  return <>
    {review && state !== 'downloading' ? <div className="my-2 grid gap-1" role="group" aria-label={t('Download {name}', { name: review.name })}>
      <strong dir="auto">{review.name}</strong>
      <p>{t('Saved version {version}', { version: review.version })} · {t('Policy {policy}', { policy: review.policy })}</p>
      <p className="v-muted">{t('Download this file once. Confirm within 5 minutes.')}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="v-button min-h-11" onClick={download}>{t('Confirm download')}</button>
        <button type="button" className="v-button min-h-11" onClick={cancel}>{t('Cancel')}</button>
      </div>
    </div> : <button type="button" className="v-button min-h-11 max-w-full text-left [overflow-wrap:anywhere]"
      onClick={begin} disabled={!client.downloadsEnabled || state === 'downloading'} aria-label={t('Download {name}', { name: file.name })}>
      {file.name}
      <span aria-hidden="true" className="shrink-0">{t(state === 'downloading' ? 'Downloading…' : 'Download')}</span>
    </button>}
    {state === 'expired' && <p role="status" className="v-muted mt-1">{t('Review expired. Choose Download to start again.')}</p>}
    {state === 'permission' && <p role="status" className="v-muted mt-1">{t('Download permission is inactive.')}</p>}
    {state === 'unavailable' && <p role="status" className="v-muted mt-1">{t('“{name}” is unavailable.', { name: file.name })}</p>}
    {state === 'retry' && <p role="status" className="v-muted mt-1">{t('Couldn’t download the file. Try again.')}</p>}
  </>;
}
