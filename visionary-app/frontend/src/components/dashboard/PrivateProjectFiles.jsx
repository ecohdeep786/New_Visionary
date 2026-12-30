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
const lostAccess = (status) => [401, 403, 404, 409].includes(status);

function fileErrorLabel(error, fallback) {
  if (error?.code === 'different_file') return 'Choose the same file to resume.';
  if (error?.code === 'invalid_file') {
    if (error.reason === 'empty') return 'This file is empty. Add content or choose another file.';
    if (error.reason === 'too_large') return 'This file is too large. Choose a file up to 25 MB.';
    if (error.reason === 'unsupported_type') return 'Unsupported file type. Choose PDF, ZIP, text, PNG or JPEG.';
  }
  if (error?.code === 'invalid_file' || [400, 413, 415].includes(error?.status))
    return 'Choose a supported file up to 25 MB.';
  return fallback;
}

function scanLabel(row, unavailableId) {
  if (row.uploadId === unavailableId) return labels.unavailable;
  if (row.state === 'checking' && row.refreshFailed) return 'File status could not be refreshed.';
  return labels[row.state];
}

export default function PrivateProjectFiles({ files, id, locale, selection, savedFiles = [], unavailableId, selectionDisabled, onSelect }) {
  const t = projectCopy(locale);
  const [rows, setRows] = useState([]);
  const [page, setPage] = useState({ loaded: false, next: null });
  const [busy, setBusy] = useState(false);
  const [pollVersion, setPollVersion] = useState(0);
  const [message, setMessage] = useState('');
  const [retry, setRetry] = useState(null);
  const [unconfirmed, setUnconfirmed] = useState(null);
  const input = useRef(null),
    resume = useRef(null),
    active = useRef(null),
    lock = useRef(null),
    turn = useRef(0);
  const poll = useRef(null);
  const transferring = useRef(null);
  const onError = useCallback((error, fallback) => {
    const status = error?.status;
    if (lostAccess(status)) {
      setRows([]);
      setPage({ loaded: false, next: null });
      setRetry(null);
      setUnconfirmed(null);
      setMessage('Files could not be loaded.');
      return;
    }
    setMessage(fileErrorLabel(error, fallback));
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
    setUnconfirmed(null);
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
        const row = checking[turn.current++ % checking.length];
        try {
          const next = await files.progress(id, row.uploadId, signal, row);
          if (!signal.aborted) remember(next);
        } catch (error) {
          if (signal.aborted) return;
          if (lostAccess(error?.status)) return onError(error);
          // The next verified receipt replaces only this file's warning.
          remember({ ...row, refreshFailed: true });
        }
      }
      if (!signal.aborted) timer = setTimeout(update, 8000);
    }
    timer = setTimeout(update, 8000);
    return () => {
      clearTimeout(timer);
      controller.abort();
      if (poll.current === controller) poll.current = null;
    };
  }, [files, id, rows, busy, pollVersion, onError, remember]);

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
    if (poll.current) {
      poll.current.abort();
      // A local validation error can finish before React renders the busy state.
      setPollVersion(version => version + 1);
    }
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
  function pick(row = null) {
    resume.current = row;
    if (input.current) {
      input.current.value = '';
      input.current.click();
    }
  }
  function upload(attempt) {
    return run(async (signal) => {
      let knownId = attempt.resumeId;
      const forgetAttempt = (current) => (current?.commandId === attempt.commandId ? null : current);
      try {
        const result = await files.transfer(id, attempt.file, {
          commandId: attempt.commandId,
          resumeId: knownId,
          reviewed: attempt.reviewed,
          signal,
          onProgress: (row) => {
            if (signal.aborted) return;
            knownId = row.uploadId;
            if (transferring.current !== knownId) {
              setUnconfirmed(forgetAttempt);
              setRetry({ ...attempt, resumeId: knownId, reviewed: row });
            }
            transferring.current = knownId;
            remember(row);
          },
        });
        if (!signal.aborted) {
          remember(result);
          setRetry(forgetAttempt);
          setUnconfirmed(forgetAttempt);
        }
      } catch (error) {
        if (!signal.aborted) {
          const definite =
            ['different_file', 'invalid_file'].includes(error.code) ||
            (error.status >= 400 && error.status < 500 && ![408, 429].includes(error.status));
          if (definite) {
            setRetry(forgetAttempt);
            setUnconfirmed(forgetAttempt);
          } else if (!knownId) {
            // A create may have committed. Reuse its command until the learner retries or dismisses it.
            setUnconfirmed(attempt);
          }
        }
        throw error;
      }
    }, 'Transfer interrupted. You can resume this file.');
  }
  const buttonClass = 'v-button shrink-0';
  return (
    <section className="v-project-files" aria-labelledby="project-files-title" aria-busy={busy}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="project-files-title" className="text-lg font-medium">
          {t('Project files')}
        </h2>
        <button
          type="button"
          className={buttonClass}
          disabled={busy || !page.loaded || Boolean(unconfirmed)}
          onClick={() => pick()}
        >
          <Paperclip aria-hidden="true" size={18} strokeWidth={1.75} className="shrink-0" />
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
          const reviewed = resume.current;
          resume.current = null;
          if (file) void upload({ file, commandId: crypto.randomUUID(), resumeId: reviewed?.uploadId, reviewed });
        }}
      />
      {page.loaded && selection && savedFiles.filter(file => !rows.some(row => row.uploadId === file.uploadId)).map(file => (
        <label key={file.uploadId} className="mt-3 flex min-h-12 items-center gap-2 text-sm">
          <input type="checkbox" checked={selection.includes(file.uploadId)} disabled={selectionDisabled}
            onChange={event => onSelect(file.uploadId, event.target.checked)} />
          <span className="min-w-0 [overflow-wrap:anywhere]">{file.name}</span>
          <span className="sr-only">{t('Include in version')}</span>
        </label>
      ))}
      {rows.length > 0 && (
        <ul className="mt-4 divide-y divide-current/10">
          {rows.map((row) => (
            <li key={row.uploadId} className="flex flex-wrap items-center gap-3 py-3">
              <div className="min-w-0 flex-[1_1_16rem]">
                <p id={row.uploadId + '-name'} className="text-sm font-medium [overflow-wrap:anywhere]">
                  {row.name}
                </p>
                <p className="v-muted mt-1 text-sm" role="status">
                  {row.state === 'uploading'
                    ? t('{percent} uploaded', {
                        percent: uploadedPercent(row.bytesReceived, row.declaredSize, locale),
                      })
                    : t(scanLabel(row, unavailableId))}
                </p>
              </div>
              {selection && (row.state === 'ready' || unavailableId === row.uploadId || selection.includes(row.uploadId)) && (
                <label className="flex min-h-12 max-w-full items-center gap-2 text-sm">
                  <input type="checkbox" aria-describedby={row.uploadId + '-name'}
                    disabled={selectionDisabled || (row.uploadId === unavailableId && !selection.includes(row.uploadId))}
                    checked={selection.includes(row.uploadId)}
                    onChange={event => onSelect(row.uploadId, event.target.checked)} />
                  {t('Include in version')}
                </label>
              )}
              {row.state === 'uploading' && (
                <div className="flex max-w-full flex-wrap gap-2">
                  <button
                    aria-describedby={row.uploadId + '-name'}
                    className={buttonClass}
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      if (retry?.resumeId === row.uploadId) void upload(retry);
                      else if (row.bytesReceived < row.declaredSize) pick(row);
                      else
                        void run(async (signal) => {
                          const next = await files.complete(id, row.uploadId, signal, row);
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
                          const next = await files.cancel(id, row.uploadId, signal, row);
                          if (!signal.aborted) {
                            remember(next);
                            setRetry((current) => (current?.resumeId === row.uploadId ? null : current));
                          }
                        },
                        'File status could not be refreshed.',
                        row.uploadId,
                      );
                    }}
                  >
                    {t('Cancel')}
                  </button>
                </div>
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
      {unconfirmed && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="min-w-0 flex-[1_1_16rem] text-sm [overflow-wrap:anywhere]">{unconfirmed.file.name}</span>
          <button type="button" className={buttonClass} disabled={busy} onClick={() => upload(unconfirmed)}>
            {t('Retry upload')}
          </button>
          <button
            type="button"
            className={buttonClass}
            disabled={busy}
            onClick={() => {
              setUnconfirmed(null);
              setMessage('');
            }}
          >
            {t('Dismiss')}
          </button>
        </div>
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
