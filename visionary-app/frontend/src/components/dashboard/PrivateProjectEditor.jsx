import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useBlocker } from 'react-router-dom';
import PrivateProjectFiles from './PrivateProjectFiles';
import SavedFileDownload from './SavedFileDownload';
import ProjectCriteria from './ProjectCriteria';
import ProjectSourceEditor from './ProjectSourceEditor';
import ProjectCopilotPanel from './ProjectCopilotPanel';
import ProjectDelivery from './ProjectDelivery';
import { projectCopy } from '@/lib/projectCopy';
import { projectSourceCopy } from '@/lib/projectSourceCopy';
import { connectedSurfaceCopy } from '@/lib/connectedSurfaceCopy';
import { useProjectPosition } from '@/hooks/useProjectPosition';
import { useWorkspace } from '@/hooks/useWorkspace';
import { sameProjectView } from '@/services/projectPositionClient';
import { sourceRevisionParameter } from '@/services/projectSourceClient';
import ProductAction from '@/components/ui/ProductAction';

const milestones = [
  'Define the idea and success criteria',
  'Create and check your artifact',
  'Reflect on evidence and limitations',
];
const empty = (title) => ({ title, body: '', milestones: [false, false, false], status: 'draft' });
const fromRecord = (r) => r.head?.payload ?? empty(r.project.title);

const savedFileIds = record => (record?.head?.files ?? []).map(file => file.uploadId);

function editorLocation({ pathname, search }, ignoreRun = false) {
  const params = new URLSearchParams(search);
  params.delete('review');
  if (ignoreRun) {
    const id = params.get('project') ?? params.get('artifact');
    params.delete('project');
    params.delete('artifact');
    params.delete('run');
    params.delete('revision');
    if (id) params.set('project', id);
    params.sort();
  }
  return pathname + '?' + params;
}

function editorState(record, content) {
  const base = fromRecord(record);
  return {
    draft: {
      title: content?.title ?? base.title, body: content?.body ?? base.body,
      milestones: content?.milestones ?? base.milestones, status: content?.status ?? base.status,
    },
    fileIds: [...(content?.fileIds ?? savedFileIds(record))].sort(),
  };
}

function signature(draft, fileIds) {
  return draft && JSON.stringify([draft.title, draft.body, draft.milestones, draft.status, [...fileIds].sort()]);
}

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

export default function PrivateProjectEditor({ client, id, activityId, locale, onBack, initial, sourceRevision = null, onSourceRevision,
  runId = null, onRun, reviewId = null, onReview, copilotRun = null, onCopilotRun }) {
  const t = projectCopy(locale);
  const copy = connectedSurfaceCopy(locale);
  const [record, setRecord] = useState(initial?.record ?? null),
    [draft, setDraft] = useState(() => initial?.record ? editorState(initial.record, initial.position?.draft).draft : null);
  const [fileIds, setFileIds] = useState(() => initial?.record ? editorState(initial.record, initial.position?.draft).fileIds : []);
  const [unavailableFile, setUnavailableFile] = useState(null);
  const [message, setMessage] = useState(''),
    [busy, setBusy] = useState(false),
    [pending, setPending] = useState(null);
  const [newer, setNewer] = useState(null),
    [history, setHistory] = useState(initial?.history ?? null);
  const [reload, setReload] = useState(0),
    lock = useRef(false);
  const editorAnchor = useRef(null);
  const historyAnchor = useRef(null);
  const runAnchor = useRef(null);
  const runReading = useRef(null);
  const requestedRun = useRef(null);
  const titleInput = useRef(null);
  const bodyInput = useRef(null);
  const workingDocumentId = useId();
  const textSelection = useRef(undefined);
  const scrollByUser = useRef(false);
  const panelByUser = useRef(false);
  const [editedView, setEditedView] = useState(null);
  const restored = useRef(false);
  const requestedHistory = useRef(false);
  const [draftLoaded, setDraftLoaded] = useState(false);
  const [replaceOlderDraft, setReplaceOlderDraft] = useState(false);
  const [sourceState, setSourceState] = useState(null);
  const [reloadSources, setReloadSources] = useState(0);
  const [copilotUnsettled, setCopilotUnsettled] = useState(false);
  const [copilotApplying, setCopilotApplying] = useState(false);
  const refreshSourceAfterCopilot = useCallback(() => setReloadSources(value => value + 1), []);
  const preserved = useRef(null);
  const { current: position, state: positionState, reload: reloadPosition, save: savePosition } =
    useProjectPosition(client.position, id, activityId, initial?.position);
  const savedRun = position?.open && position.step === 'run' ? position.run : null;
  const { ctx, active, preference, saveAccountSettings } = useWorkspace();
  const lastActivity = useRef(null);
  useEffect(() => {
    if (!record || !position?.open || !preference?.settings || !ctx ||
        (preference.lastWorkspaceId ? preference.lastWorkspaceId !== ctx.workspaceId : !active?.isPersonal) ||
        preference.settings.lastActivityId === position.id || lastActivity.current === position.id) return;
    lastActivity.current = position.id;
    void saveAccountSettings({ version: 1, commandId: crypto.randomUUID(), expectedRevision: preference.revision,
      payload: { lastActivityId: position.id } }).catch(() => {});
  }, [record, position?.id, position?.open, preference, ctx, active?.isPersonal, saveAccountSettings]);
  const workingSignature = signature(draft, fileIds);
  const committedSignature = record && signature(fromRecord(record), savedFileIds(record));
  const documentDirty = Boolean(record && workingSignature !== committedSignature);
  const dirty = documentDirty || Boolean(sourceState?.pin);
  const confirmedDraft = record && editorState(record, position?.draft?.sourceRevision === record.project.currentRevision ? position.draft : null);
  const draftNeedsSave = draftLoaded && confirmedDraft && (workingSignature !== signature(confirmedDraft.draft, confirmedDraft.fileIds) ||
    replaceOlderDraft && position?.draft && position.draft.sourceRevision !== record.project.currentRevision);
  const viewNeedsSave = draftLoaded && editedView && !sameProjectView(editedView, position);
  useEffect(() => {
    if (initial?.record && reload === 0) return;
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
  useEffect(() => {
    if (!record || !client.position || draftLoaded || positionState !== 'ready') return;
    const latest = editorState(record, position?.draft);
    const retained = preserved.current;
    const next = retained ?? latest;
    preserved.current = null;
    setDraft(next.draft);
    setFileIds(next.fileIds);
    if (!retained && position?.draft && position.draft.sourceRevision !== record.project.currentRevision &&
        signature(latest.draft, latest.fileIds) !== committedSignature) {
      setNewer(record);
      setMessage('A newer revision is available. Review it before saving.');
    }
    setDraftLoaded(true);
  }, [client, record, position, positionState, draftLoaded, committedSignature]);
  const tracksPosition = client.position && position?.open !== false;
  const unsavedDocument = Boolean(pending || newer || sourceState?.unsaved || (tracksPosition ? draftNeedsSave : documentDirty));
  const unsaved = unsavedDocument || copilotUnsettled || Boolean(tracksPosition && viewNeedsSave);
  const blocker = useBlocker(({ currentLocation, nextLocation }) => {
    if (!unsaved || editorLocation(currentLocation) === editorLocation(nextLocation)) return false;
    const openingRun = new URLSearchParams(nextLocation.search).has('run') &&
      editorLocation(currentLocation, true) === editorLocation(nextLocation, true);
    return unsavedDocument || copilotUnsettled || !openingRun;
  });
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
    if (lock.current || client.position && ['saving', 'retry', 'conflict'].includes(positionState)) return;
    lock.current = true;
    setBusy(true);
    setMessage('');
    setPending(action);
    try {
      const receipt = await client[action.kind](id, action.command);
      const next = await client.current(id);
      if (next.head?.revisionNo !== receipt.revisionNo || next.head?.manifest.contentDigest !== receipt.manifest.contentDigest ||
          next.head?.manifest.sourceFilesDigest !== receipt.manifest.sourceFilesDigest) {
        setNewer(next);
        setPending(null);
        setMessage('A newer revision is available. Review it before saving.');
        return;
      }
      if (next.head?.files?.some(f => f.uploadId === unavailableFile?.uploadId)) setUnavailableFile(null);
      setRecord(next);
      setFileIds(savedFileIds(next));
      setDraft(fromRecord(next));
      setHistory(null);
      setNewer(null);
      setPending(null);
      setReplaceOlderDraft(true);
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
        if (e.code === 'draft_conflict') setReloadSources(value => value + 1);
        setMessage(e.code === 'draft_conflict' ? 'The source draft changed. Check the latest files before saving.' :
          'Your project could not be saved. Your edits are still here.');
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
    if (!record || !draftLoaded || !position?.open || restored.current || positionState !== 'ready') return;
    if (position.step === 'history' && record.project.currentRevision > 0 && !history) {
      if (!requestedHistory.current) {
        requestedHistory.current = true;
        void versions();
      }
      return;
    }
    const resumeRun = savedRun && client.runs && (!runId || runId === savedRun.runId);
    const target = resumeRun ? runAnchor.current : position.step === 'history' && history ? historyAnchor.current : editorAnchor.current;
    const main = target?.closest('main');
    if (!main || !target) return;
    restored.current = true;
    runReading.current = resumeRun ? savedRun : null;
    if (position.step === 'editor' && history) setHistory(null);
    if (activityId || position.offset || position.step !== 'editor') {
      const offset = position.step === 'run' && !resumeRun ? 0 : position.offset;
      main.scrollTop += target.getBoundingClientRect().top - main.getBoundingClientRect().top + offset;
    }
    const selection = position.textSelection;
    if (selection) {
      const input = selection.field === 'title' ? titleInput.current : bodyInput.current;
      input?.setSelectionRange(selection.start, selection.end, selection.direction);
      if (input) input.scrollTop = selection.scrollTop;
      textSelection.current = selection;
    }
  }, [activityId, client, draftLoaded, history, position, positionState, record, runId, savedRun, versions]);

  const visibleView = useCallback(() => {
    const run = runReading.current;
    const target = run ? runAnchor.current : history ? historyAnchor.current : editorAnchor.current;
    const main = target?.closest('main');
    const offset = main ? Math.min(10_000_000, Math.max(0, Math.round(main.getBoundingClientRect().top - target.getBoundingClientRect().top))) : 0;
    return { step: run ? 'run' : history ? 'history' : 'editor', offset, textSelection: textSelection.current, ...(run && { run }) };
  }, [history]);

  const rememberRun = useCallback(run => {
    if (!draftLoaded) return;
    runReading.current = run;
    setEditedView(visibleView());
  }, [draftLoaded, visibleView]);

  function openRun(run) {
    requestedRun.current = { runId: run.runId, revision: run.projectRevision, sequence: 1, offset: 0 };
    onRun(run);
  }

  useEffect(() => {
    const wanted = requestedRun.current;
    if (!draftLoaded || !wanted || wanted.runId !== runId) return;
    requestedRun.current = null;
    rememberRun(wanted);
  }, [draftLoaded, rememberRun, runId]);

  function rememberText(field, input) {
    if (!draftLoaded || document.activeElement !== input) return;
    runReading.current = null;
    textSelection.current = { field, start: input.selectionStart, end: input.selectionEnd,
      direction: input.selectionDirection || 'none', scrollTop: Math.max(0, Math.round(input.scrollTop)) };
    setEditedView(visibleView());
  }

  useEffect(() => {
    if (!draftLoaded || !client.position) return;
    const main = editorAnchor.current?.closest('main');
    if (!main) return;
    const openedOtherRun = savedRun && runId && savedRun.runId !== runId;
    const mark = () => { scrollByUser.current = true; };
    const track = () => {
      if (scrollByUser.current && (!openedOtherRun || runReading.current)) setEditedView(visibleView());
    };
    if (panelByUser.current) {
      panelByUser.current = false;
      setEditedView(visibleView());
    }
    main.addEventListener('pointerdown', mark);
    main.addEventListener('wheel', mark, { passive: true });
    main.addEventListener('keydown', mark);
    main.addEventListener('scroll', track, { passive: true });
    return () => {
      main.removeEventListener('pointerdown', mark);
      main.removeEventListener('wheel', mark);
      main.removeEventListener('keydown', mark);
      main.removeEventListener('scroll', track);
    };
  }, [client, draftLoaded, runId, savedRun, visibleView]);

  function saveCurrentPosition(withDraft = false, view = visibleView()) {
    const content = withDraft && record && draft ? { ...draft, sourceRevision: record.project.currentRevision, fileIds: [...fileIds].sort() } : undefined;
    void savePosition(view, content);
  }

  useEffect(() => {
    if (!client.position || (!draftNeedsSave && !viewNeedsSave) || position?.open === false || busy || pending || newer ||
        !['ready', 'saved'].includes(positionState)) return;
    const flush = () => saveCurrentPosition(Boolean(draftNeedsSave), editedView ?? visibleView());
    const timer = window.setTimeout(flush, 450);
    const onHide = () => { if (document.hidden) flush(); };
    document.addEventListener('visibilitychange', onHide);
    return () => { window.clearTimeout(timer); document.removeEventListener('visibilitychange', onHide); };
  });

  function loadSavedPosition(keepEdits = false) {
    restored.current = false;
    runReading.current = null;
    requestedRun.current = null;
    requestedHistory.current = false;
    scrollByUser.current = false;
    panelByUser.current = false;
    if (!keepEdits) { setEditedView(null); textSelection.current = undefined; }
    preserved.current = keepEdits && draft ? { draft, fileIds } : null;
    setDraftLoaded(false);
    setRecord(null);
    setDraft(null);
    setNewer(null);
    setReload(value => value + 1);
    reloadPosition();
  }
  const blocked = busy || copilotApplying || Boolean(pending) || Boolean(newer) || Boolean(client.position && !draftLoaded);
  const saveBlocked = blocked || Boolean(client.position && ['saving', 'retry', 'conflict', 'unavailable'].includes(positionState)) ||
    Boolean(client.sources && (!sourceState || sourceState.blocksVersion || sourceState.headRevision !== record?.project.currentRevision));
  const sourceText = projectSourceCopy(locale);
  async function reviewProjectForSources() {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      const latest = await client.current(id);
      if (documentDirty) setNewer(latest);
      else {
        setRecord(latest);
        setDraft(fromRecord(latest));
        setFileIds(savedFileIds(latest));
      }
      setMessage('');
    } catch {
      setMessage('Project history could not be opened.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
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
            disabled={saveBlocked && !pending || busy || (!dirty && !pending) || !draft?.title.trim()}
            onClick={() =>
              commit(
                pending ?? {
                  kind: 'save',
                  command: {
                    commandId: crypto.randomUUID(),
                    baseRevision: record.project.currentRevision,
                    draft,
                    ...(client.revisionFilesEnabled && { fileIds }),
                    ...(sourceState?.pin && { sourceDraft: sourceState.pin }),
                  },
                },
              )
            }
          >
            {t(pending ? 'Retry' : 'Save')}
          </button>
        )}
      </header>
      {record?.project.learningOrigin && <p className="v-muted flex flex-wrap items-center gap-x-2 text-sm">
        {t('From lesson')}
        <ProductAction variant="quiet" className="min-w-0 break-words"
          to={'/dashboard/learn?' + new URLSearchParams({ session: record.project.learningOrigin.sessionId })}>
          {record.project.learningOrigin.title}
        </ProductAction>
      </p>}
      {record && !client.position && <p className="v-notice" role="status">{t('Automatic draft saving is unavailable. Choose Save to keep a project version.')}</p>}
      {record && client.position && position?.open !== false && (
        <div className="flex flex-wrap items-center gap-3">
          {['unavailable', 'conflict'].includes(positionState) ? <>
            <ProductAction onClick={() => loadSavedPosition(false)}>{copy('Load saved place')}</ProductAction>
            {positionState === 'conflict' && <ProductAction onClick={() => loadSavedPosition(true)}>{t('Keep my edits')}</ProductAction>}
            <p className="v-muted text-sm" role="alert">{copy(positionState === 'conflict'
              ? 'This project position changed on another device.' : 'Your project position could not be checked.')}</p>
          </> : <>
            <ProductAction busy={positionState === 'saving'} disabled={!draftLoaded || busy || Boolean(pending || newer)}
              onClick={() => { const view = visibleView(); setEditedView(view); saveCurrentPosition(Boolean(draftNeedsSave), view); }}>{copy(positionState === 'retry' ? 'Try again' : 'Save my place')}</ProductAction>
            {(draftNeedsSave || viewNeedsSave || ['saving', 'saved', 'retry'].includes(positionState)) && <p className="v-muted text-sm" role="status">
              {positionState === 'retry' ? copy('Your project position could not be checked.')
                : draftNeedsSave || viewNeedsSave || positionState === 'saving' ? t('Saving your draft…') : copy('Saved to your account')}
            </p>}
          </>}
        </div>
      )}
      {message && (
        <p role="status" className="v-notice [overflow-wrap:anywhere]">
          {message === 'The source draft changed. Check the latest files before saving.' ? sourceText(message) : t(message, { name: unavailableFile?.name ?? '' })}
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
                setReplaceOlderDraft(true);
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
                setReplaceOlderDraft(true);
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
              ref={titleInput}
              className="v-field mt-2"
              maxLength={180}
              value={draft.title}
              disabled={blocked}
              onSelect={e => rememberText('title', e.currentTarget)}
              onChange={(e) => setDraft({ ...draft, title: e.target.value })}
            />
          </label>
          {client.sources && record && <div className="build-studio">
            <ProjectCopilotPanel client={client.copilot} accountId={ctx?.personId} workspaceId={ctx?.workspaceId} projectId={id}
              seed={initial?.copilot} selected={copilotRun} onSelect={onCopilotRun} sourceState={sourceState} blocked={blocked}
              onPending={setCopilotUnsettled} onApplying={setCopilotApplying} onSourceChange={refreshSourceAfterCopilot} locale={locale} />
            <ProjectSourceEditor key={sourceRevision ?? 'draft'} id={id} client={client.sources}
              head={record.project.currentRevision} revision={sourceRevisionParameter(sourceRevision)} seed={initial?.sourceRevision === sourceRevision ? initial?.source : undefined}
              refresh={reloadSources} locked={copilotApplying || busy || Boolean(pending) || Boolean(newer)} onState={setSourceState}
              onLatest={reviewProjectForSources} onDraft={() => onSourceRevision(null)} locale={locale} />
            {client.runs && <div className="build-studio-delivery">
              <ProjectDelivery id={id} client={client} locale={locale} seed={initial} runId={runId ?? savedRun?.runId}
                head={record.head} blocked={blocked || dirty || Boolean(sourceState?.unsaved)} onRun={openRun}
                runAnchor={runAnchor} runPosition={savedRun} onRunPosition={rememberRun} reviewId={reviewId} onReview={onReview}/>
            </div>}
          </div>}
          <div className="v-project-workbench grid gap-6 xl:grid-cols-[1.2fr_1fr]">
            <section className="v-project-document-editor">
              <label className="text-sm" htmlFor={workingDocumentId}>{t('Your working document')}</label>
              <textarea
                id={workingDocumentId}
                ref={bodyInput}
                className="v-field mt-2 min-h-[360px] leading-7"
                value={draft.body}
                disabled={blocked}
                onSelect={e => rememberText('body', e.currentTarget)}
                onScroll={e => rememberText('body', e.currentTarget)}
                onChange={(e) => {
                  if (new TextEncoder().encode(e.target.value).length <= 16384)
                    setDraft({ ...draft, body: e.target.value });
                  else setMessage('This document has reached its size limit.');
                }}
              />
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
                onClick={() => {
                  runReading.current = null;
                  panelByUser.current = true;
                  if (history) setHistory(null);
                  else void versions();
                }}
              >
                {t('Version history')}
              </button>
              {history && (
                <ul>
                  {history.items.map((r) => {
                    const earlierTime = r.manifest.restoredFrom === null && Number.isFinite(Date.parse(r.payload.deviceSavedAt));
                    const savedAt = earlierTime ? r.payload.deviceSavedAt : r.savedAt;
                    return (
                    <li className="my-4" key={r.revisionNo}>
                      <details>
                        <summary>
                          {r.payload.deviceTextOnly
                            ? t('Earlier saved text')
                            : t('Revision {number}', { number: r.revisionNo })} ·{' '}
                          {new Intl.DateTimeFormat(locale, {
                            dateStyle: 'medium',
                            timeStyle: 'short',
                            timeZone: 'UTC',
                          }).format(new Date(savedAt))}
                        </summary>
                        {!r.payload.deviceTextOnly && <h3 className="break-words">{r.payload.title}</h3>}
                        <p className="whitespace-pre-wrap break-words">{r.payload.body}</p>
                        {r.payload.deviceTextOnly
                          ? <ProductAction className="mt-3" disabled={blocked || dirty} onClick={() => {
                            setDraft(current => ({ ...current, body: r.payload.body }));
                            editorAnchor.current?.scrollIntoView({ block: 'start' });
                          }}>{t('Use this text in the draft')}</ProductAction>
                          : <SavedDetails draft={r.payload} files={r.files} t={t} client={client} projectId={id} version={r.revisionNo} />}
                        {client.sources && r.manifest.sourceFilesDigest && <ProductAction className="mt-3"
                          disabled={sourceState?.unsaved} onClick={() => onSourceRevision(r.revisionNo)}>
                          {sourceText('View source files')}
                        </ProductAction>}
                        {!r.payload.deviceTextOnly && r.revisionNo !== record.project.currentRevision && (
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
                    );
                  })}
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
