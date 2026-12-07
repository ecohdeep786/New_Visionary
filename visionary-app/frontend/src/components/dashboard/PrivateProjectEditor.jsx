import { useCallback, useEffect, useRef, useState } from 'react';
import { useBlocker } from 'react-router-dom';
import PrivateProjectFiles from './PrivateProjectFiles';
import SavedFileDownload from './SavedFileDownload';
import ProjectCriteria from './ProjectCriteria';
import { projectCopy } from '@/lib/projectCopy';
import { connectedSurfaceCopy } from '@/lib/connectedSurfaceCopy';
import { useProjectPosition } from '@/hooks/useProjectPosition';
import ProductAction from '@/components/ui/ProductAction';

const milestones = [
  'Define the idea and success criteria',
  'Create and check your artifact',
  'Reflect on evidence and limitations',
];
const empty = (title) => ({ title, body: '', milestones: [false, false, false], status: 'draft' });
const fromRecord = (r) => r.head?.payload ?? empty(r.project.title);

const savedFileIds = record => (record?.head?.files ?? []).map(file => file.uploadId);

function SavedDetails({ draft, files, t, client, projectId, version }) {
  return (
    <>
      <p className="mt-3 text-sm">
        {t('Project status')} · {t(draft.status)}
      </p>
      {files?.length > 0 && (
        <div className="mt-3">
          <h4 className="text-sm font-medium">{t('Files in this version')}</h4>
          <ul className="mt-1 space-y-1">
            {files.map(file => <li key={file.uploadId} className="text-sm [overflow-wrap:anywhere]">
              {client?.downloadsEnabled
                ? <SavedFileDownload client={client} projectId={projectId} version={version} file={file} t={t} />
                : file.name}
            </li>)}
          </ul>
        </div>
      )}
      <h4 className="mt-3 text-sm font-medium">{t('Milestones')}</h4>
      <ul className="space-y-1">
        {milestones.map((label, index) => (
          <li key={label} className="text-sm">
            {t(label)} · {t(draft.milestones[index] ? 'Complete' : 'Incomplete')}
          </li>
        ))}
      </ul>
    </>
  );
}

export default function PrivateProjectEditor({ client, id, activityId, locale, onBack }) {
  const t = projectCopy(locale);
  const copy = connectedSurfaceCopy(locale);
  const [record, setRecord] = useState(null),
    [draft, setDraft] = useState(null);
  const [fileIds, setFileIds] = useState([]);
  const [unavailableFile, setUnavailableFile] = useState(null);
  const [message, setMessage] = useState(''),
    [busy, setBusy] = useState(false),
    [pending, setPending] = useState(null);
  const [newer, setNewer] = useState(null),
    [history, setHistory] = useState(null);
  const [reload, setReload] = useState(0),
    lock = useRef(false);
  const editorAnchor = useRef(null);
  const historyAnchor = useRef(null);
  const restored = useRef(false);
  const requestedHistory = useRef(false);
  const { current: position, state: positionState, reload: reloadPosition, save: savePosition } =
    useProjectPosition(client.position, id, activityId);
  const dirty = record && (JSON.stringify(draft) !== JSON.stringify(fromRecord(record)) ||
    JSON.stringify(fileIds) !== JSON.stringify(savedFileIds(record)));
  useEffect(() => {
    let active = true;
    client
      .current(id)
      .then((r) => {
        if (active) {
          setRecord(r);
          setFileIds(savedFileIds(r));
          setDraft(fromRecord(r));
          setMessage('');
        }
      })
      .catch(() => {
        if (active) setMessage('This project could not be opened.');
      });
    return () => {
      active = false;
    };
  }, [client, id, reload]);
  const unsaved = Boolean(dirty || pending);
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      unsaved &&
      (currentLocation.pathname !== nextLocation.pathname || currentLocation.search !== nextLocation.search),
  );
  const leaveDialog = useRef(null);
  useEffect(() => {
    if (blocker.state === 'blocked' && !leaveDialog.current?.open) leaveDialog.current?.showModal();
  }, [blocker.state]);
  useEffect(() => {
    if (!unsaved) return;
    function before(event) {
      event.preventDefault();
      event.returnValue = '';
    }
    window.addEventListener('beforeunload', before);
    return () => window.removeEventListener('beforeunload', before);
  }, [unsaved]);
  async function commit(action) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setMessage('');
    setPending(action);
    try {
      await client[action.kind](id, action.command);
      const next = await client.current(id);
      if (next.head?.files?.some(f => f.uploadId === unavailableFile?.uploadId)) setUnavailableFile(null);
      setRecord(next);
      setFileIds(savedFileIds(next));
      setDraft(fromRecord(next));
      setHistory(null);
      setNewer(null);
      setPending(null);
      setMessage('Project saved.');
    } catch (e) {
      if (e.status === 412) {
        try {
          setNewer(await client.current(id));
          setPending(null);
          setMessage('A newer revision is available. Review it before saving.');
        } catch {
          setMessage('The save could not be confirmed. Retry to check it.');
        }
      } else if (e.code === 'file_unavailable') {
        setPending(null);
        const ids = action.kind === 'restore'
          ? history?.items.find(r => r.revisionNo === action.command.fromRevision)?.files?.map(f => f.uploadId)
          : action.command.fileIds ?? savedFileIds(record);
        const file = e.file;
        if (file && ids?.includes(file.uploadId) && typeof file.name === 'string' && file.name.length > 0 && file.name.length <= 180) {
          setUnavailableFile({ uploadId: file.uploadId, name: file.name });
          setMessage(action.kind === 'restore' ? '“{name}” is unavailable.' : 'Remove “{name}” to save this version.');
        } else {
          setUnavailableFile(null);
          setMessage(action.kind === 'restore' ? 'A file in this version is unavailable.' :
            'A selected file is unavailable. Remove it to save this version.');
        }
      } else if (e.status === 413) {
        setPending(null);
        setMessage('This document has reached its size limit.');
      } else if ([400, 401, 403, 404, 409].includes(e.status)) {
        setPending(null);
        setMessage('Your project could not be saved. Your edits are still here.');
      } else setMessage('The save could not be confirmed. Retry to check it.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  const versions = useCallback(async (after = 0) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      const page = await client.history(id, after);
      setHistory((old) => ({ items: after ? [...old.items, ...page.items] : page.items, next: page.next }));
    } catch {
      setMessage('Project history could not be opened.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }, [client, id]);
  useEffect(() => {
    if (!record || !position?.open || restored.current || positionState !== 'ready') return;
    if (position.step === 'history' && record.project.currentRevision > 0 && !history) {
      if (!requestedHistory.current) {
        requestedHistory.current = true;
        void versions();
      }
      return;
    }
    const target = position.step === 'history' && history ? historyAnchor.current : editorAnchor.current;
    const main = target?.closest('main');
    if (!main || !target) return;
    restored.current = true;
    if (position.step === 'editor' && history) setHistory(null);
    if (activityId || position.offset || position.step === 'history') {
      main.scrollTop += target.getBoundingClientRect().top - main.getBoundingClientRect().top + position.offset;
    }
  }, [activityId, history, position, positionState, record, versions]);

  function saveCurrentPosition() {
    const target = history ? historyAnchor.current : editorAnchor.current;
    const main = target?.closest('main');
    const offset = main ? Math.max(0, Math.round(main.getBoundingClientRect().top - target.getBoundingClientRect().top)) : 0;
    void savePosition(history ? 'history' : 'editor', offset);
  }

  function loadSavedPosition() {
    restored.current = false;
    requestedHistory.current = false;
    reloadPosition();
  }
  const blocked = busy || Boolean(pending) || Boolean(newer);
  return (
    <div className="v-page" lang={locale}>
      {blocker.state === 'blocked' && (
        <dialog
          ref={leaveDialog}
          aria-labelledby="project-leave-title"
          className="v-card m-auto max-w-sm backdrop:bg-black/30"
          onCancel={(event) => {
            event.preventDefault();
            blocker.reset();
          }}
        >
          <h2 id="project-leave-title" className="text-lg font-medium">
            {t('Leave without saving your edits?')}
          </h2>
          <div className="mt-5 flex flex-wrap gap-3">
            <button className="v-button primary" autoFocus onClick={() => blocker.reset()}>
              {t('Keep editing')}
            </button>
            <button className="v-button" onClick={() => blocker.proceed()}>
              {t('Leave project')}
            </button>
          </div>
        </dialog>
      )}
      <h1 className="v-title">{t('Your project')}</h1>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <button className="v-button" onClick={onBack}>
          {t('Back to projects')}
        </button>
        {record && (
          <button
            className="v-button primary"
            disabled={busy || !!newer || (!dirty && !pending) || !draft?.title.trim()}
            onClick={() =>
              commit(
                pending ?? {
                  kind: 'save',
                  command: {
                    commandId: crypto.randomUUID(),
                    baseRevision: record.project.currentRevision,
                    draft,
                    ...(client.revisionFilesEnabled && { fileIds }),
                  },
                },
              )
            }
          >
            {t(pending ? 'Retry' : 'Save')}
          </button>
        )}
      </header>
      {record && client.position && position?.open !== false && (
        <div className="flex flex-wrap items-center gap-3">
          {['unavailable', 'conflict'].includes(positionState) ? <>
            <ProductAction onClick={loadSavedPosition}>{copy('Load saved place')}</ProductAction>
            <p className="v-muted text-sm" role="alert">{copy(positionState === 'conflict'
              ? 'This project position changed on another device.' : 'Your project position could not be checked.')}</p>
          </> : <>
            <ProductAction busy={positionState === 'saving'} disabled={positionState === 'loading' || busy}
              onClick={saveCurrentPosition}>{copy(positionState === 'retry' ? 'Try again' : 'Save my place')}</ProductAction>
            {['saved', 'retry'].includes(positionState) && <p className="v-muted text-sm" role="status">
              {copy(positionState === 'saved' ? 'Saved to your account' : 'Your project position could not be checked.')}
            </p>}
          </>}
        </div>
      )}
      {message && (
        <p role="status" className="v-notice [overflow-wrap:anywhere]">
          {t(message, { name: unavailableFile?.name ?? '' })}
        </p>
      )}
      {!record &&
        (message ? (
          <button className="v-button" onClick={() => setReload((n) => n + 1)}>
            {t('Retry')}
          </button>
        ) : (
          <p role="status">{t('Opening project…')}</p>
        ))}
      {newer && (
        <section className="v-card">
          <h2>{t('Saved version')}</h2>
          <strong>{newer.project.title}</strong>
          <p className="whitespace-pre-wrap break-words">{fromRecord(newer).body}</p>
          <SavedDetails draft={fromRecord(newer)} files={newer.head?.files} t={t} />
          <div className="flex flex-wrap gap-3">
            <button
              className="v-button"
              onClick={() => {
                setRecord(newer);
                setDraft(fromRecord(newer));
                setFileIds(savedFileIds(newer));
                setNewer(null);
                setMessage('');
              }}
            >
              {t('Use saved version')}
            </button>
            <button
              className="v-button"
              onClick={() => {
                if (JSON.stringify(fileIds) === JSON.stringify(savedFileIds(record))) setFileIds(savedFileIds(newer));
                setRecord(newer);
                setNewer(null);
                setMessage('');
              }}
            >
              {t('Keep my edits')}
            </button>
          </div>
        </section>
      )}
      {draft && (
        <>
          <label className="text-sm" ref={editorAnchor}>
            {t('Project title')}
            <input
              className="v-field mt-2"
              maxLength={180}
              value={draft.title}
              disabled={blocked}
              onChange={(e) => setDraft({ ...draft, title: e.target.value })}
            />
          </label>
          <div className="v-project-workbench grid gap-6 xl:grid-cols-[1.2fr_1fr]">
            <section className="v-project-document-editor">
              <label className="text-sm">
                {t('Your working document')}
                <textarea
                  className="v-field mt-2 min-h-[360px] leading-7"
                  value={draft.body}
                  disabled={blocked}
                  onChange={(e) => {
                    if (new TextEncoder().encode(e.target.value).length <= 16384)
                      setDraft({ ...draft, body: e.target.value });
                    else setMessage('This document has reached its size limit.');
                  }}
                />
              </label>
            </section>
            <section className="v-card v-project-preview">
              <h2 className="mb-5 text-lg font-medium">{t('Artifact preview')}</h2>
              <h3 className="break-words">{draft.title}</h3>
              <p className="whitespace-pre-wrap break-words">{draft.body}</p>
            </section>
          </div>
          {client.filesEnabled && (
            <PrivateProjectFiles key={id} files={client.files} id={id} locale={locale}
              selection={client.revisionFilesEnabled ? fileIds : undefined}
              unavailableId={unavailableFile?.uploadId}
              savedFiles={record.head?.files}
              selectionDisabled={blocked}
              onSelect={(fileId, include) => {
                if (include && fileIds.length >= 100) {
                  setMessage('A version can include up to 100 files.');
                  return;
                }
                if (!include && fileId === unavailableFile?.uploadId) setMessage('');
                setFileIds(ids => include ? [...new Set([...ids, fileId])].sort() : ids.filter(selected => selected !== fileId));
              }}
            />
          )}
          <ProjectCriteria locale={locale} />
          <section className="v-card">
            <h2 className="mb-4 text-lg font-medium">{t('Milestones')}</h2>
            {milestones.map((label, i) => (
              <label key={label} className="my-4 flex items-center gap-3 text-sm">
                <input
                  type="checkbox"
                  checked={draft.milestones[i]}
                  disabled={blocked}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      milestones: draft.milestones.map((v, j) => (j === i ? e.target.checked : v)),
                    })
                  }
                />
                {t(label)}
              </label>
            ))}
            <label className="mt-5 block max-w-sm text-sm">
              {t('Project status')}
              <select
                className="v-field mt-2"
                value={draft.status}
                disabled={blocked}
                onChange={(e) => setDraft({ ...draft, status: e.target.value })}
              >
                {['draft', 'in-progress', 'completed'].map((s) => (
                  <option key={s} value={s}>
                    {t(s)}
                  </option>
                ))}
              </select>
            </label>
          </section>
          {record.project.currentRevision > 0 && (
            <section className="v-card" ref={historyAnchor}>
              <button
                className="v-button"
                disabled={busy}
                aria-expanded={!!history}
                onClick={() => (history ? setHistory(null) : versions())}
              >
                {t('Version history')}
              </button>
              {history && (
                <ul>
                  {history.items.map((r) => (
                    <li className="my-4" key={r.revisionNo}>
                      <details>
                        <summary>
                          {t('Revision {number}', { number: r.revisionNo })} ·{' '}
                          {new Intl.DateTimeFormat(locale, {
                            dateStyle: 'medium',
                            timeStyle: 'short',
                          }).format(new Date(r.savedAt))}
                        </summary>
                        <h3 className="break-words">{r.payload.title}</h3>
                        <p className="whitespace-pre-wrap break-words">{r.payload.body}</p>
                        <SavedDetails draft={r.payload} files={r.files} t={t} client={client} projectId={id} version={r.revisionNo} />
                        {r.revisionNo !== record.project.currentRevision && (
                          <button
                            className="v-button"
                            disabled={blocked || dirty}
                            onClick={() => {
                              if (window.confirm(t('Restore this version as a new revision?')))
                                commit({
                                  kind: 'restore',
                                  command: {
                                    commandId: crypto.randomUUID(),
                                    baseRevision: record.project.currentRevision,
                                    fromRevision: r.revisionNo,
                                  },
                                });
                            }}
                          >
                            {t('Restore this version')}
                          </button>
                        )}
                      </details>
                    </li>
                  ))}
                </ul>
              )}
              {history?.next && (
                <button className="v-button" disabled={busy} onClick={() => versions(history.next)}>
                  {t('Show more')}
                </button>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}
