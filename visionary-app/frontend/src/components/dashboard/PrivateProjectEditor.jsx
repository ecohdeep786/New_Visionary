import WorkRing from '@/components/ui/WorkRing';
import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { useBlocker } from 'react-router-dom';
import { onlineManager } from '@tanstack/react-query';
import { ArrowLeft, Bookmark, ChevronDown, Eye, FileCode, FileText, Info, ListChecks, Paperclip, PenLine, Play, Rocket, Sparkles, History } from 'lucide-react';
import PrivateProjectFiles from './PrivateProjectFiles';
import SavedFileDownload from './SavedFileDownload';
import RequestReference from '@/components/ui/RequestReference';
import ProjectSourceEditor from './ProjectSourceEditor';
import ProjectCopilotPanel from './ProjectCopilotPanel';
import ProjectDelivery from './ProjectDelivery';
import { dateLocale } from '@/lib/datetime';
import { projectCopy, projectStatusLabel } from '@/lib/projectCopy';
import { projectCopilotCopy } from '@/lib/projectCopilotCopy';
import { projectSourceCopy } from '@/lib/projectSourceCopy';
import { connectedSurfaceCopy } from '@/lib/connectedSurfaceCopy';
import { useProjectPosition } from '@/hooks/useProjectPosition';
import { useWorkspace } from '@/hooks/useWorkspace';
import { sameProjectView } from '@/services/projectPositionClient';
import { projectReviewCriteria as milestones } from '@/services/privateProjects';
import { sourceRevisionParameter } from '@/services/projectSourceClient';
import ProductAction from '@/components/ui/ProductAction';
import '@/styles/build-workspace.css';
import './project-library.css';

import { exampleCopy, suggestedProjectBrief } from '@/lib/chapterExamples';

const subscribeOnline = listener => onlineManager.subscribe(listener);
const isOnline = () => onlineManager.isOnline();
const onlineOnServer = () => true;

const empty = (title) => ({ title, body: '', milestones: [false, false, false], status: 'draft' });
function fromRecord(record) {
  if (!record.head) return empty(record.project.title);
  const { title, body, milestones, status } = record.head.payload;
  return { title, body, milestones, status };
}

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
        {t('Project status')} · {projectStatusLabel(draft.status, t)}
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
      {draft.review && <p className="v-muted">{t('Self-review v1 · Unassessed')}</p>}
      <ul className="space-y-1">
        {(draft.review?.criteria ?? milestones).map((label, index) => (
          <li key={label} className="text-sm">
            {t(label)} · {t(draft.milestones[index] ? 'Complete' : 'Incomplete')}
          </li>
        ))}
      </ul>
    </>
  );
}

export default function PrivateProjectEditor({ client, id, activityId, locale, projectIdea, ideaPrompt, onBack, initial, sourceRevision = null, onSourceRevision,
  runId = null, onRun, reviewId = null, onReview, copilotRun = null, onCopilotRun }) {
  const t = projectCopy(locale);
  const copy = connectedSurfaceCopy(locale);
  const online = useSyncExternalStore(subscribeOnline, isOnline, onlineOnServer);
  const [loadingVersions, setLoadingVersions] = useState(false);
  const [preview, setPreview] = useState(false);
  const [requestId, setRequestId] = useState(null);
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
  const [preserved, setPreserved] = useState(null);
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
      .catch(error => {
        if (active) {
          setRequestId(error?.requestId);
          setMessage([401, 403, 404].includes(error?.status) ? 'Project access is unavailable.' : 'This project could not be opened.');
        }
      });
    return () => {
      active = false;
    };
  }, [client, id, reload]);
  useEffect(() => {
    if (!record || !client.position || draftLoaded || positionState !== 'ready') return;
    const next = preserved ?? editorState(record, position?.draft);
    const baseRevision = preserved?.record.project.currentRevision ?? position?.draft?.sourceRevision;
    setPreserved(null);
    setDraft(next.draft);
    setFileIds(next.fileIds);
    if (baseRevision != null && baseRevision !== record.project.currentRevision &&
        signature(next.draft, next.fileIds) !== committedSignature) {
      // Keep the tab's original revision and attachment baseline until the user compares both versions.
      if (preserved) setRecord(preserved.record);
      setNewer(record);
      setMessage('A newer revision is available. Review it before saving.');
    }
    setDraftLoaded(true);
  }, [client, record, position, positionState, draftLoaded, committedSignature, preserved]);
  const tracksPosition = client.position && position?.open !== false;
  const unsavedDocument = Boolean(pending || newer || preserved || sourceState?.unsaved || (tracksPosition ? draftNeedsSave : documentDirty));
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
  const positionBlocksCommit = Boolean(client.position && ['saving', 'retry', 'conflict'].includes(positionState));
  async function commit(action) {
    if (!online || lock.current || positionBlocksCommit) return;
    lock.current = true;
    setBusy(true);
    setMessage('');
    setRequestId(null);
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
      setRequestId(null);
      setMessage('Project saved.');
    } catch (e) {
      setRequestId(e.requestId);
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
    setLoadingVersions(true);
    try {
      const page = await client.history(id, after);
      setMessage(current => current === 'Project history could not be opened.' ? '' : current);
      setHistory((old) => ({ items: after ? [...old.items, ...page.items] : page.items, next: page.next }));
    } catch (error) {
      setRequestId(error?.requestId);
      setMessage('Project history could not be opened.');
    } finally {
      setLoadingVersions(false);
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
    if (!online || !client.position || (!draftNeedsSave && !viewNeedsSave) || position?.open === false || busy || pending || newer ||
        !['ready', 'saved'].includes(positionState)) return;
    const flush = () => saveCurrentPosition(Boolean(draftNeedsSave), editedView ?? visibleView());
    const timer = window.setTimeout(flush, 450);
    const onHide = () => { if (document.hidden) flush(); };
    document.addEventListener('visibilitychange', onHide);
    return () => { window.clearTimeout(timer); document.removeEventListener('visibilitychange', onHide); };
  });

  // Reloading unmounts the source and prompt editors, including their local buffers.
  const reloadBlocked = Boolean(sourceState?.unsaved || copilotUnsettled);
  function loadSavedPosition(keepEdits = false) {
    if (reloadBlocked) return;
    restored.current = false;
    runReading.current = null;
    requestedRun.current = null;
    requestedHistory.current = false;
    scrollByUser.current = false;
    panelByUser.current = false;
    if (!keepEdits) { setEditedView(null); textSelection.current = undefined; }
    // Retrying an interrupted read must not replace the retained edits with a partial reload.
    if (draftLoaded) setPreserved(keepEdits && draft ? { record, draft, fileIds } : null);
    setDraftLoaded(false);
    setRecord(null);
    setDraft(null);
    setNewer(null);
    setReload(value => value + 1);
    reloadPosition();
  }
  const versionSaved = message === 'Project saved.' && !dirty && !sourceState?.unsaved;
  const brief = suggestedProjectBrief(projectIdea, record, draft, locale);
  const guided = record?.project.learningOrigin?.brief;
  const blocked = busy || copilotApplying || Boolean(pending) || Boolean(newer) || Boolean(client.position && !draftLoaded);
  const restoreBlocked = !online || blocked || dirty || positionBlocksCommit;
  const saveBlocked = !online || blocked || positionBlocksCommit || Boolean(client.position && positionState === 'unavailable') ||
    Boolean(client.sources && (!sourceState || sourceState.blocksVersion || sourceState.headRevision !== record?.project.currentRevision));
  const sourceText = projectSourceCopy(locale);
  const copilotText = projectCopilotCopy(locale);
  const hasAgent = Boolean(client.sources && record && (client.copilot || copilotRun));
  const allBuildTools = Boolean(client.sources && client.runs && client.deployments && client.copilot);
  const completed = draft?.milestones.filter(Boolean).length ?? 0;
  const incompleteReview = draft?.status === 'completed' && completed !== milestones.length;
  const draftOnly = client.draftOnly === true;
  // A server without versioned criteria may save a plain draft only. A
  // reviewed head, imported milestone progress or a guided brief must never
  // lose its version binding, even after editing the document in another tab.
  const needsReview = draftOnly && Boolean(guided || record?.head?.payload.review ||
    record?.head?.payload.milestones.some(Boolean) || record?.project.status === 'completed' ||
    completed || draft?.status !== 'draft');
  const stageLinks = record ? [
    { id: 'project-stage-canvas', label: t('Document'), Icon: FileText },
    ...(client.sources ? [{ id: 'project-stage-sources', label: t('Sources'), Icon: FileCode }] : []),
    ...(client.runs ? [{ id: 'project-runs-panel', label: t('Runs'), Icon: Play }] : []),
    ...(client.deployments ? [{ id: 'project-releases-panel', label: t('Releases'), Icon: Rocket }] : []),
    ...(hasAgent ? [{ id: 'build-agent-panel', label: t('Agent'), Icon: Sparkles }] : []),
    ...(client.filesEnabled ? [{ id: 'project-files-title', label: t('Project files'), Icon: Paperclip }] : []),
    { id: 'project-milestones', label: t('Milestones'), Icon: ListChecks },
    ...(record.project.currentRevision ? [{ id: 'project-versions', label: t('Versions'), Icon: History }] : []),
  ] : [];
  function jumpToTool(event, id) {
    if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const panel = document.getElementById(id);
    if (!panel) return;
    // A native hash change bypasses the router's pending draft guard.
    event.preventDefault();
    if (!panel.hasAttribute('tabindex')) panel.tabIndex = -1;
    panel.focus({ preventScroll: true });
    panel.scrollIntoView({ block: 'start' });
  }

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
    <div className="v-page v-project-editor-page" lang={locale}
      data-sources={Boolean(client.sources) || undefined}
      data-agent={hasAgent || undefined}
      data-runs={Boolean(client.runs) || undefined}
      data-releases={Boolean(client.deployments) || undefined}>
      {blocker.state === 'blocked' && (
        <dialog
          ref={leaveDialog}
          aria-labelledby="project-leave-title"
          className="v-card v-project-leave m-auto max-w-sm backdrop:bg-black/30"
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
      <header className="v-project-editor-header">
        <div className="v-project-toolbar v-project-topbar">
          <ProductAction variant="quiet" className="v-project-back" onClick={onBack}>
            <ArrowLeft size={18} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
            {t('Back to projects')}
          </ProductAction>
          {record && (
            <ProductAction variant="primary" className="v-project-save" busy={busy && Boolean(pending)}
              disabled={!online || ((saveBlocked || incompleteReview || needsReview) && !pending) || busy || (!dirty && !pending) || !draft?.title.trim()}
              onClick={() =>
                commit(
                  pending ?? {
                    kind: 'save',
                    command: {
                      commandId: crypto.randomUUID(),
                      baseRevision: record.project.currentRevision,
                      draft: draftOnly ? { ...draft } : { ...draft, reviewVersion: 1 },
                      ...(client.revisionFilesEnabled && { fileIds }),
                      ...(sourceState?.pin && { sourceDraft: sourceState.pin }),
                    },
                  },
                )
              }
            >
              {t(pending ? busy ? 'Saving…' : 'Retry' : 'Save')}
            </ProductAction>
          )}
        </div>
        {record && draft ? (
          <h1 className="v-title" aria-label={draft.title.trim() || t('Untitled project')}>
            <textarea
              rows={1}
              ref={titleInput}
              className="v-project-name"
              aria-label={t('Project title')}
              placeholder={t('Untitled project')}
              maxLength={180}
              value={draft.title}
              disabled={blocked}
              onSelect={e => rememberText('title', e.currentTarget)}
              onKeyDown={e => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  if (!preview) bodyInput.current?.focus();
                }
              }}
              onChange={e => setDraft({ ...draft, title: e.target.value.replace(/[\r\n]/g, ' ') })}
            />
          </h1>
        ) : <h1 className="v-title">{record?.project.title || t('Your project')}</h1>}
        {draft && !draft.title.trim() && <p className="v-muted" role="status">{t('Name your project to save it.')}</p>}
        {record && <div className="v-project-meta">
          <span>{sourceText('Revision {number}', { number: record.project.currentRevision })}</span>
          {online && client.position && position?.open !== false && (
            <>
              {['unavailable', 'conflict'].includes(positionState) ? <>
                <ProductAction variant="quiet" disabled={reloadBlocked} aria-describedby={workingDocumentId + '-position'}
                  onClick={() => loadSavedPosition(false)}>{copy('Load saved place')}</ProductAction>
                {positionState === 'conflict' && <ProductAction variant="quiet" disabled={reloadBlocked} aria-describedby={workingDocumentId + '-position'}
                  onClick={() => loadSavedPosition(true)}>{t('Keep my edits')}</ProductAction>}
                <p className="v-muted text-sm" id={workingDocumentId + '-position'} role="alert">
                  {copy(positionState === 'conflict'
                    ? 'This project position changed on another device.' : 'Your project position could not be checked.')}
                  {reloadBlocked && <span className="block">{copy('Save or resolve pending changes to source files or your Copilot prompt before reloading.')}</span>}
                </p>
              </> : <>
                <ProductAction variant="quiet" title={t('Remember this view when you reopen the project')} busy={positionState === 'saving'} disabled={!draftLoaded || busy || Boolean(pending || newer)}
                  onClick={() => { const view = visibleView(); setEditedView(view); saveCurrentPosition(Boolean(draftNeedsSave), view); }}>
                  <Bookmark size={15} aria-hidden="true" />{copy(positionState === 'retry' ? 'Try again' : 'Save my place')}
                </ProductAction>
                {!newer && (!versionSaved || positionState === 'retry') && (draftNeedsSave || viewNeedsSave || ['saving', 'saved', 'retry'].includes(positionState)) && <p className="v-muted text-sm" role="status">
                  {positionState === 'retry' ? copy('Your project position could not be checked.')
                    : draftNeedsSave || viewNeedsSave || positionState === 'saving' ? t('Saving your draft…')
                      : documentDirty ? t('Working draft saved. The project version is unchanged.') : t('Reading position saved.')}
                </p>}
              </>}
            </>
          )}
          {versionSaved && positionState !== 'retry' && <p className="v-muted text-sm" role="status">{t('Project saved.')}</p>}
        </div>}
      </header>
      {record && stageLinks.length > 1 && <nav className="v-project-stage-bar" aria-label={t('Project tools')}>
        {stageLinks.map(({ id: target, label, Icon }) => <a key={target} className="v-project-stage-link" href={'#' + target}
          onClick={event => jumpToTool(event, target)}>
          <Icon size={18} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
          <span>{label}</span>
        </a>)}
      </nav>}
      {!online && <p role="status" className="v-muted">{t(record ? 'Reconnect to save your changes. Keep this page open.' : 'Reconnect to open or create a project.')}</p>}
      {record?.project.learningOrigin && <p className="v-muted flex flex-wrap items-center gap-x-2 text-sm">
        {t('From lesson')}
        <ProductAction variant="quiet" className="min-w-0 break-words"
          to={'/dashboard/learn?' + new URLSearchParams({ session: record.project.learningOrigin.sessionId })}>
          {record.project.learningOrigin.title}
        </ProductAction>
      </p>}
      {record && !client.position && <p className="v-notice" role="status">{t('Automatic draft saving is unavailable. Choose Save to keep a project version.')}</p>}
      {record && !allBuildTools && <p className="v-build-tools-note" role="status">
        <Info size={16} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
        {t(!hasAgent ? 'AI assistance is unavailable in this workspace.' : 'Some Build tools are not enabled in this workspace yet.')}
      </p>}
      {message && message !== 'Project saved.' && (
        <p role="status" className="v-notice [overflow-wrap:anywhere]">
          {message === 'The source draft changed. Check the latest files before saving.' ? sourceText(message) : t(message, { name: unavailableFile?.name ?? '' })}
        </p>
      )}
      {message && message !== 'Project saved.' && requestId && <RequestReference id={requestId} locale={locale} />}
      {!record &&
        (message ? (
          <ProductAction className="justify-self-start" disabled={!online} onClick={() => {
            setMessage('');
            setRequestId(null);
            setReload(n => n + 1);
          }}>{t('Retry')}</ProductAction>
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
          <div className="v-build-workspace" ref={editorAnchor} data-agent={hasAgent || undefined}>
            {hasAgent && <section id="build-agent-panel" className="v-build-agent" aria-label={copilotText('Build Copilot')}>
              <ProjectCopilotPanel client={client.copilot} accountId={ctx?.personId} workspaceId={ctx?.workspaceId} projectId={id}
                seed={initial?.copilot} selected={copilotRun} onSelect={onCopilotRun} sourceState={sourceState} blocked={blocked}
                ideaPrompt={ideaPrompt} student={ctx?.role==='student' && active?.isPersonal}
                onPending={setCopilotUnsettled} onApplying={setCopilotApplying} onSourceChange={refreshSourceAfterCopilot} locale={locale} />
            </section>}
            <div className="v-build-flow">
              <section id="project-stage-canvas" className="v-project-document-editor" aria-labelledby={workingDocumentId + '-title'} data-preview={preview || undefined}>
                <div className="v-project-toolbar v-project-canvas-toolbar">
                  <div className="v-project-canvas-heading">
                    <span className="v-project-doc-mark" aria-hidden="true"><FileText size={18} strokeWidth={1.75} /></span>
                    <div className="v-project-doc-title">
                      <h2 id={workingDocumentId + '-title'}>{t('Document')}</h2>
                    </div>
                  </div>
                  <ProductAction variant="quiet" className="v-project-preview-toggle" aria-controls={workingDocumentId + '-preview'}
                    aria-expanded={preview} onClick={() => setPreview(value => !value)}>
                    {preview
                      ? <PenLine aria-hidden="true" size={16} strokeWidth={1.75} className="shrink-0" />
                      : <Eye aria-hidden="true" size={16} strokeWidth={1.75} className="shrink-0" />}
                    {preview ? <><span className="project-preview-close">{t('Hide preview')}</span><span className="project-preview-edit">{t('Edit document')}</span></> : t('Preview')}
                  </ProductAction>
                </div>
                {brief && !preview && <aside className="project-idea" aria-label={exampleCopy(locale)('Project idea')}>
                  <p>{brief}</p>
                  <ProductAction variant="quiet" disabled={blocked} onClick={() => {
                    setDraft(previous => previous?.body === '' ? { ...previous, body: brief + '\n\n' } : previous);
                    requestAnimationFrame(() => {
                      const field = bodyInput.current;
                      field?.focus();
                      if (field) field.setSelectionRange(field.value.length, field.value.length);
                    });
                  }}>{exampleCopy(locale)('Add to document')}</ProductAction>
                </aside>}
                <div className="v-project-studio">
                  <div className="v-project-doc-pane">
                    <textarea
                      id={workingDocumentId}
                      ref={bodyInput}
                      aria-label={t('Your working document')}
                      rows={9}
                      className="v-field"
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
                  </div>
                  <aside className="v-project-canvas" aria-label={t('Preview')} hidden={!preview}>
                    <header className="v-project-canvas-bar">
                      <span className="v-project-canvas-glyph" aria-hidden="true"><FileText size={16} strokeWidth={1.75} className="shrink-0" /></span>
                      <p className="v-project-canvas-title">{t('Preview')}</p>
                      <span className="v-project-canvas-meta">{projectStatusLabel(draft.status, t)}</span>
                    </header>
                    <article className="v-project-preview" id={workingDocumentId + '-preview'}>
                      <h3>{draft.title.trim() || t('Untitled project')}</h3>
                      <p>{draft.body || t('Your document preview appears here as you write.')}</p>
                    </article>
                  </aside>
                </div>
              </section>
              {client.sources && record && <div id="project-stage-sources" className="v-build-stage">
                <ProjectSourceEditor key={sourceRevision ?? 'draft'} id={id} client={client.sources}
                  head={record.project.currentRevision} revision={sourceRevisionParameter(sourceRevision)} seed={initial?.sourceRevision === sourceRevision ? initial?.source : undefined}
                  refresh={reloadSources} locked={copilotApplying || busy || Boolean(pending) || Boolean(newer)} onState={setSourceState}
                  onLatest={reviewProjectForSources} onDraft={() => onSourceRevision(null)} locale={locale} />
              </div>}
              {client.runs && <ProjectDelivery id={id} client={client} locale={locale} seed={initial} runId={runId ?? savedRun?.runId}
                head={record.head} blocked={blocked || dirty || Boolean(sourceState?.unsaved)} onRun={openRun}
                runAnchor={runAnchor} runPosition={savedRun} onRunPosition={rememberRun} reviewId={reviewId} onReview={onReview}/>}
            </div>
          </div>
          <div className="v-project-details">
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
            {guided && <section className="v-project-milestones">
              <h2>{t('Lesson brief')}</h2>
              <p>{t('Show how {objective} works in an example of your own.', guided)}</p>
              <p className="v-muted">{t('At creation, you passed the lesson check and all {practiceCount} practice questions.', guided)}</p>
              <p>{t('Explain your choices, test the result and describe one limitation.')}</p>
              <p className="v-muted">{t('Review criteria v1 · The project itself is unassessed.')}</p>
            </section>}
            <section id="project-milestones" className="v-project-milestones">
              <div className="v-project-section-head">
                <h2>{t('Milestones')}</h2>
                <span className="v-project-milestone-count">
                  <WorkRing value={completed} total={milestones.length} />
                  {completed}/{milestones.length}
                </span>
              </div>
              <p className="v-muted" role={needsReview ? 'alert' : undefined}>{draftOnly
                ? t(needsReview ? 'Saving this review requires an updated project service. Keep your edits here.'
                  : 'You can save a draft here. Milestone reviews require an updated project service.')
                : t('These steps are for your own review. Completion isn’t verified.')}</p>
              {milestones.map((label, i) => (
                <label key={label} className="v-project-check">
                  <input
                    type="checkbox"
                    checked={draft.milestones[i]}
                    disabled={blocked || draftOnly}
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
              <label className="v-project-status">
                {t('Project status')}
                <select
                  className="v-field mt-2"
                  value={draft.status}
                  disabled={blocked || draftOnly}
                  onChange={(e) => setDraft({ ...draft, status: e.target.value })}
                >
                  {['draft', 'in-progress', 'completed'].map((s) => (
                    <option key={s} value={s} disabled={s === 'completed' && completed !== milestones.length}>
                      {projectStatusLabel(s, t)}
                    </option>
                  ))}
                </select>
              </label>
              {!draftOnly && completed !== milestones.length && <p className="v-muted" role={incompleteReview ? 'alert' : undefined}>
                {t('Finish all three steps to mark this project complete. You can still save a draft.')}
              </p>}
            </section>
            {record.project.currentRevision > 0 && (
              <section id="project-versions" className="v-project-versions" ref={historyAnchor}>
                <h2>
                  <ProductAction variant="quiet"
                    busy={loadingVersions} disabled={busy || (!online && !history)}
                    aria-expanded={!!history}
                    onClick={() => {
                      runReading.current = null;
                      panelByUser.current = true;
                      if (history) setHistory(null);
                      else void versions();
                    }}
                  >
                    {t('Version history')}
                    <ChevronDown aria-hidden="true" size={18} strokeWidth={1.75} className="shrink-0" />
                  </ProductAction>
                </h2>
                {loadingVersions && <p className="v-muted" role="status">{t('Checking versions…')}</p>}
                {history && (
                  <ul>
                    {history.items.map((r) => {
                      const earlierTime = r.manifest.restoredFrom === null && Number.isFinite(Date.parse(r.payload.deviceSavedAt));
                      const savedAt = earlierTime ? r.payload.deviceSavedAt : r.savedAt;
                      return (
                      <li className="my-4" key={r.revisionNo}>
                        <details>
                          <summary><span>
                            {r.payload.deviceTextOnly
                              ? t('Earlier saved text')
                              : t('Revision {number}', { number: r.revisionNo })}</span>
                            <time dateTime={savedAt}>
                            {new Intl.DateTimeFormat(dateLocale(locale), {
                              dateStyle: 'medium',
                              timeStyle: 'short',
                              timeZone: 'Asia/Kolkata',
                            }).format(new Date(savedAt))} IST</time>
                          </summary>
                          {!r.payload.deviceTextOnly && <h3 className="break-words">{r.payload.title}</h3>}
                          <p className="whitespace-pre-wrap break-words">{r.payload.body}</p>
                          {r.payload.deviceTextOnly
                            ? <ProductAction className="mt-3" disabled={blocked || dirty} onClick={() => {
                              setPreview(false);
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
                              disabled={restoreBlocked}
                              onClick={() => {
                                if (restoreBlocked) return;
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
                  <button className="v-button" disabled={!online || busy} onClick={() => versions(history.next)}>
                    {t('Show more')}
                  </button>
                )}
              </section>
            )}
          </div>
        </>
      )}
    </div>
  );
}
