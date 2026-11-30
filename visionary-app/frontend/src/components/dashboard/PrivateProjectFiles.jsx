import { useCallback, useEffect, useRef, useState } from 'react';
import { Paperclip } from 'lucide-react';
import { projectCopy, uploadedPercent } from '@/lib/projectCopy';

const labels = {
  checking: 'Checking file\u2026',
  ready: 'Ready',
  rejected: 'File could not be accepted.',
  cancelled: 'Upload cancelled',
  expired: 'Upload expired',
  unavailable: 'File unavailable',
};
const accept = '.pdf,.zip,.txt,.png,.jpg,.jpeg';

export default function PrivateProjectFiles({ files, id, locale }) {
  const t = projectCopy(locale);
  const [rows, setRows] = useState([]);
  const [page, setPage] = useState({ loaded: false, next: null });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [retry, setRetry] = useState(null);
  const input = useRef(null),
    resume = useRef(null),
    active = useRef(null),
    lock = useRef(null),
    turn = useRef(0);
  const poll = useRef(null);
  const transferring = useRef(null);
  const onError = useCallback((error, fallback) => {
    const status = error?.status;
    if ([401, 403, 404, 409].includes(status)) {
      setRows([]);
      setPage({ loaded: false, next: null });
      setRetry(null);
      setMessage('Files could not be loaded.');
      return;
    }
    const text =
      error?.code === 'different_file'
        ? 'Choose the same file to resume.'
        : error?.code === 'invalid_file' || [400, 413, 415].includes(status)
          ? 'Choose a supported file up to 25 MB.'
          : fallback;
    if (
      ['different_file', 'invalid_file'].includes(error?.code) ||
      (status >= 400 && status < 500 && status !== 429)
    )
      setRetry(null);
    setMessage(text);
  }, []);
  const remember = useCallback(
    (row) =>
      setRows((old) => {
        const at = old.findIndex((item) => item.uploadId === row.uploadId);
        if (at < 0) return [row, ...old];
        return old.map((item, index) => (index === at ? row : item));
      }),
    [],
  );

  const load = useCallback(
    async (after, signal) => {
      const result = await files.list(id, after, signal);
      if (signal.aborted) return;
      setRows((old) =>
        after
          ? [...new Map([...old, ...result.items].map((item) => [item.uploadId, item])).values()]
          : result.items,
      );
      setPage({ loaded: true, next: result.next });
    },
    [files, id],
  );

  useEffect(() => {
    const controller = new AbortController();
    active.current = controller;
    lock.current = null;
    setBusy(false);
    setRetry(null);
    setRows([]);
    setPage({ loaded: false, next: null });
    setMessage('');
    load(null, controller.signal).catch((error) => {
      if (!controller.signal.aborted) onError(error, 'Files could not be loaded.');
    });
    return () => controller.abort();
  }, [load, onError]);

  useEffect(() => {
    const checking = rows.filter((r) => r.state === 'checking');
    if (!checking.length || busy) return;
    const controller = new AbortController();
    const { signal } = controller;
    poll.current = controller;
    let timer;
    async function update() {
      if (!document.hidden) {
        try {
          const row = checking[turn.current++ % checking.length];
          const next = await files.progress(id, row.uploadId, signal);
          if (!signal.aborted) remember(next);
        } catch (error) {
          if (!signal.aborted) onError(error, 'File status could not be refreshed.');
        }
      }
      if (!signal.aborted) timer = setTimeout(update, 8000);
    }
    timer = setTimeout(update, 8000);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [files, id, rows, busy, onError, remember]);

  async function run(action, fallback, interruptId = null) {
    if (!active.current || active.current.signal.aborted) return;
    if (lock.current) {
      if (!interruptId || transferring.current !== interruptId) return;
      lock.current.abort();
    }
    const command = new AbortController();
    const signal = AbortSignal.any([active.current.signal, command.signal]);
    lock.current = command;
    transferring.current = null;
    poll.current?.abort();
    setBusy(true);
    setMessage('');
    try {
      await action(signal);
    } catch (error) {
      if (!signal.aborted) onError(error, fallback);
    } finally {
      if (!signal.aborted && lock.current === command) {
        transferring.current = null;
        lock.current = null;
        setBusy(false);
      }
    }
  }
  function pick(uploadId = null) {
    resume.current = uploadId;
    if (input.current) {
      input.current.value = '';
      input.current.click();
    }
  }
  function upload(attempt) {
    return run(async (signal) => {
      setRetry(attempt);
      const result = await files.transfer(id, attempt.file, {
        commandId: attempt.commandId,
        resumeId: attempt.resumeId,
        signal,
        onProgress: (row) => {
          if (!signal.aborted) {
            if (transferring.current !== row.uploadId) setRetry({ ...attempt, resumeId: row.uploadId });
            transferring.current = row.uploadId;
            remember(row);
          }
        },
      });
      if (!signal.aborted) {
        remember(result);
        setRetry(null);
      }
    }, 'Transfer interrupted. You can resume this file.');
  }
  const buttonClass = 'v-button shrink-0';
  return (
    <section className="v-card" aria-labelledby="project-files-title" aria-busy={busy}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="project-files-title" className="text-lg font-medium">
          {t('Project files')}
        </h2>
        <button type="button" className={buttonClass} disabled={busy || !page.loaded} onClick={() => pick()}>
          <Paperclip aria-hidden="true" size={16} />
          {t('Add file')}
        </button>
      </div>
      <p className="v-muted mt-2 text-sm">{t('PDF, ZIP, text, PNG or JPEG. Up to 25 MB.')}</p>
      <input
        ref={input}
        type="file"
        hidden
        accept={accept}
        aria-label={t('Choose file')}
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (file) void upload({ file, commandId: crypto.randomUUID(), resumeId: resume.current });
        }}
      />
      {rows.length > 0 && (
        <ul className="mt-4 divide-y divide-current/10">
          {rows.map((row) => (
            <li key={row.uploadId} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0 flex-1">
                <p id={row.uploadId + '-name'} className="break-all text-sm font-medium">
                  {row.name}
                </p>
                <p className="v-muted mt-1 text-sm">
                  {row.state === 'uploading'
                    ? t('{percent} uploaded', {
                        percent: uploadedPercent(row.bytesReceived, row.declaredSize, locale),
                      })
                    : t(labels[row.state])}
                </p>
              </div>
              {row.state === 'uploading' && (
                <>
                  <button
                    aria-describedby={row.uploadId + '-name'}
                    className={buttonClass}
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      if (retry?.resumeId === row.uploadId) void upload(retry);
                      else if (row.bytesReceived < row.declaredSize) pick(row.uploadId);
                      else
                        void run(async (signal) => {
                          const next = await files.complete(id, row.uploadId, signal);
                          if (!signal.aborted) remember(next);
                        }, 'File status could not be refreshed.');
                    }}
                  >
                    {t('Resume')}
                  </button>
                  <button
                    aria-describedby={row.uploadId + '-name'}
                    className={buttonClass}
                    type="button"
                    disabled={busy && transferring.current !== row.uploadId}
                    onClick={() => {
                      void run(
                        async (signal) => {
                          const next = await files.cancel(id, row.uploadId, signal);
                          if (!signal.aborted) {
                            remember(next);
                            setRetry(null);
                          }
                        },
                        'File status could not be refreshed.',
                        row.uploadId,
                      );
                    }}
                  >
                    {t('Cancel')}
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {message && (
        <p role="status" className="v-muted mt-3 text-sm">
          {t(message)}
        </p>
      )}
      {message && retry && !retry.resumeId && (
        <button type="button" className={buttonClass} disabled={busy} onClick={() => upload(retry)}>
          {t('Retry upload')}
        </button>
      )}
      {((!page.loaded && message) || page.next) && (
        <button
          type="button"
          className={buttonClass}
          disabled={busy}
          onClick={() => run((signal) => load(page.next, signal), 'Files could not be loaded.')}
        >
          {t(page.next ? 'Show more' : 'Retry')}
        </button>
      )}
    </section>
  );
}
