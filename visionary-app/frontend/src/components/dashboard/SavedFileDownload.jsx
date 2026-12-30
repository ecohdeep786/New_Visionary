import { useEffect, useRef, useState } from 'react';
import { downloadBlob } from '@/lib/downloadText';

export default function SavedFileDownload({ client, projectId, version, file, t }) {
  const request = useRef(null);
  const [state, setState] = useState('');
  useEffect(() => () => { request.current?.abort(); }, [client, projectId, version, file.uploadId]);
  async function download() {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setState('downloading');
    try {
      const saved = await client.downloadFile(projectId, version, file, controller.signal, details =>
        window.confirm(t('Save a copy of “{name}” from version {version} on this device?', details)));
      if (controller.signal.aborted) return;
      if (saved) downloadBlob(saved.name, saved.blob);
      setState('');
    } catch (error) {
      if (!controller.signal.aborted) {
        if (error.code === 'download_permission') setState('permission');
        else setState([401, 403, 404, 409].includes(error.status) ? 'unavailable' : 'retry');
      }
    } finally {
      if (request.current === controller) request.current = null;
    }
  }
  return <>
    <button type="button" className="v-button min-h-11 max-w-full text-left [overflow-wrap:anywhere]"
      onClick={download} disabled={state === 'downloading'} aria-label={t('Download {name}', { name: file.name })}>
      {file.name}
      <span aria-hidden="true" className="shrink-0">{t(state === 'downloading' ? 'Downloading…' : 'Download')}</span>
    </button>
    {state === 'permission' && <p role="status" className="v-muted mt-1">{t('Download permission is inactive.')}</p>}
    {state === 'unavailable' && <p role="status" className="v-muted mt-1">{t('“{name}” is unavailable.', { name: file.name })}</p>}
    {state === 'retry' && <p role="status" className="v-muted mt-1">{t('Couldn’t download the file. Try again.')}</p>}
  </>;
}
