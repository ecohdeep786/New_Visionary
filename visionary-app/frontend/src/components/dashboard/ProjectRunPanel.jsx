import { useEffect, useId, useRef, useState } from 'react';
import { Play, Square, Terminal } from 'lucide-react';
import ProductAction from '@/components/ui/ProductAction';
import { projectSourceCopy } from '@/lib/projectSourceCopy';
import { activeBuildRun } from '@/services/projectRunClient';
import { isInteractiveBuild } from '@/services/projectAppClient';
import ProjectAppPreview from './ProjectAppPreview';
import '@/styles/project-runs.css';

const runName = {
  queued: 'Queued', running: 'Running', succeeded: 'Completed', failed: 'Failed', cancelled: 'Cancelled',
};
const startIssues = {
  unsupported_run_input: 'Save a root index.html, index.js, or visionary.app.json and remove attachments before running.',
  run_revision_changed: 'Refresh your saved revision and try again.',
  app_runner_unavailable: 'The interactive preview is unavailable.',
  runner_unavailable: 'The Build runner is unavailable.',
  run_in_progress: 'This project already has an active run. Choose it from Recent runs.',
  run_queue_busy: 'The Build queue is full. Try again when other runs finish.',
  command_conflict: 'This run request has already been used. Refresh the run list.',
};

function useRunEvents(client, id, runId, seed, refresh) {
  const initial = useRef(seed?.page);
  const [page, setPage] = useState(seed?.page ?? null);
  const [error, setError] = useState(seed?.error ? { runId, kind: seed.error } : null);
  useEffect(() => {
    if (!runId) return;
    const controller = new AbortController();
    const prior = initial.current?.run.runId === runId ? initial.current : null;
    initial.current = null;
    let after = prior?.nextAfter ?? 0;
    let events = prior?.events ?? [];
    let timer;
    async function read() {
      try {
        const next = await client.events(id, runId, after, controller.signal);
        if (controller.signal.aborted) return;
        after = next.nextAfter;
        events = [...events, ...next.events];
        setPage({ ...next, events });
        setError(null);
        if (next.hasMore || activeBuildRun(next.run.status)) timer = setTimeout(read, next.hasMore ? 0 : 1600);
      } catch (failure) {
        if (controller.signal.aborted) return;
        if (failure?.code === 'run_cursor_reset' && after > 0) {
          after = 0;
          events = [];
          timer = setTimeout(read, 0);
          return;
        }
        const denied = [401, 403, 404].includes(failure?.status);
        if (denied) setPage(null);
        setError({ runId, kind: denied ? 'unavailable' : 'retry' });
      }
    }
    if (!prior || prior.hasMore || activeBuildRun(prior.run.status)) void read();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [client, id, runId, refresh]);
  return { page: page?.run.runId === runId ? page : null, error: error && error.runId === runId ? error.kind : null };
}

export default function ProjectRunPanel({ id, client, apps, locale, seed, selected, head, blocked, onOpen, anchor, position, onPosition, onReview, reviewing }) {
  const t = projectSourceCopy(locale);
  const panelId = useId();
  const active = useRef(true);
  const sending = useRef(false);
  const logs = useRef(null);
  const positioned = useRef(false);
  const restoredScroll = useRef(null);
  const [list, setList] = useState(seed?.list ?? null);
  const [listError, setListError] = useState(Boolean(seed?.error && !seed.list));
  const [refresh, setRefresh] = useState(0);
  const [request, setRequest] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const runId = selected ?? list?.items[0]?.runId;
  const { page, error } = useRunEvents(client, id, runId, seed, refresh);
  const item = page?.run ?? list?.items.find(run => run.runId === runId);
  const canRun = Boolean(head?.manifest.sourceFilesDigest && !head.files?.length && !blocked);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    client.list(id, controller.signal).then(next => {
      if (controller.signal.aborted) return;
      setList(next);
      setListError(false);
    }).catch(failure => {
      if (controller.signal.aborted) return;
      if ([401, 403, 404].includes(failure?.status)) setList(null);
      setListError(true);
    });
    return () => controller.abort();
  }, [client, id, refresh]);
  useEffect(() => { positioned.current = false; restoredScroll.current = null; }, [runId]);

  useEffect(() => {
    if (!logs.current || positioned.current || position?.runId !== runId || !page?.events.length) return;
    const scroller = logs.current;
    const row = scroller.querySelector('[data-sequence="' + position.sequence + '"]');
    if (!row) return;
    const top = scroller.getBoundingClientRect().top + scroller.clientTop;
    positioned.current = true;
    scroller.scrollTop = position.sequence === 1 && position.offset === 0 ? 0
      : scroller.scrollTop + row.getBoundingClientRect().top - top + position.offset;
    restoredScroll.current = scroller.scrollTop;
  }, [page, position, runId]);

  function rememberLog(event) {
    if (!onPosition || !page || error) return;
    const scroller = event.currentTarget;
    const restored = restoredScroll.current;
    restoredScroll.current = null;
    if (restored !== null && Math.abs(scroller.scrollTop - restored) < 1) return;
    const top = scroller.getBoundingClientRect().top + scroller.clientTop;
    const row = Array.from(scroller.children).find(item => item.getBoundingClientRect().bottom > top);
    if (!row) return;
    positioned.current = true;
    onPosition({ runId, revision: page.run.projectRevision, sequence: Number(row.dataset.sequence),
      offset: Math.min(10_000, Math.max(0, Math.round(top - row.getBoundingClientRect().top))) });
  }

  const history = list?.items.map(run => run.runId === page?.run.runId ? page.run : run) ?? [];
  if (page && !history.some(run => run.runId === page.run.runId)) history.push(page.run);
  const hasActive = history.some(run => activeBuildRun(run.status));
  async function start() {
    if (sending.current || (!request && (!list?.ready || !canRun || hasActive))) return;
    const command = request ?? { runId: crypto.randomUUID(), projectRevision: head.revisionNo, sourceDigest: head.manifest.sourceFilesDigest };
    sending.current = true;
    setRequest(command);
    setBusy(true);
    setNotice(null);
    try {
      const run = await client.start(id, command);
      if (!active.current) return;
      setRequest(null);
      setList(previous => ({ ready: previous?.ready ?? true,
        items: [run, ...(previous?.items.filter(item => item.runId !== run.runId) ?? [])].slice(0, 10) }));
      onOpen(run);
    } catch (failure) {
      if (!active.current) return;
      if (startIssues[failure?.code] || [400, 401, 403, 404, 409].includes(failure?.status)) {
        setRequest(null);
        setNotice(startIssues[failure?.code] ?? 'This revision could not be started.');
        setRefresh(value => value + 1);
      } else {
        setNotice('Start could not be confirmed. Retry to check the same run.');
      }
    } finally {
      sending.current = false;
      if (active.current) setBusy(false);
    }
  }

  async function cancel() {
    if (!item || sending.current || !activeBuildRun(item.status)) return;
    sending.current = true;
    setBusy(true);
    setNotice(null);
    try {
      await client.cancel(id, item.runId);
      if (active.current) setRefresh(value => value + 1);
    } catch {
      if (active.current) setNotice('Cancellation could not be confirmed. Refresh the run.');
    } finally {
      sending.current = false;
      if (active.current) setBusy(false);
    }
  }

  const status = item && !error ? item.status : null;
  const interactive = isInteractiveBuild(page?.previewHtml);
  const previewLabel = t(interactive ? 'Interactive preview' : 'Static preview');
  const awaitingReview = page?.run?.status === 'succeeded' && page?.previewHtml && onReview;
  const clock = new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'short', timeZone: 'UTC' });
  return <section ref={anchor} id="project-runs-panel" className="v-card v-project-run" aria-labelledby={panelId}>
    <header className="v-project-run-header">
      <div className="v-project-run-heading">
        <span className="v-project-run-mark" aria-hidden="true"><Play size={18} strokeWidth={1.75} /></span>
        <div className="v-project-run-title">
          <h2 id={panelId}>{t('Runs')}</h2>
          <p className="v-muted text-sm">{t('Run saved HTML or JavaScript.')}</p>
          <p className="v-muted text-sm">{t('Use visionary.app.json for an interactive app.')}</p>
        </div>
      </div>
      <ProductAction variant={awaitingReview ? 'secondary' : 'primary'} busy={busy} disabled={!request && (!list?.ready || !canRun || hasActive)} onClick={start}>
        <Play size={16} aria-hidden="true" />
        {t(request ? 'Retry start' : head ? 'Run revision {number}' : 'Run', { number: head?.revisionNo ?? '' })}
      </ProductAction>
    </header>
    {listError ? <p role="status">{t('Recent runs could not be loaded.')}</p>
      : list && !list.ready ? <p role="status">{t('The Build runner is unavailable.')}</p>
        : !canRun && <p className="v-muted text-sm">{t('Save a source-only revision to run it.')}</p>}
    {notice && <p role="alert" className="v-notice">{t(notice)}</p>}
    <div className="v-project-run-controls">
      {history.length > 0 && <label>
        <span>{t('Recent runs')}</span>
        <select className="v-field" value={history.some(run => run.runId === runId) ? runId : ''} disabled={blocked || busy}
          onChange={event => {
            const run = history.find(candidate => candidate.runId === event.target.value);
            if (run) onOpen(run);
          }}>
          <option value="" disabled>{t('Choose a run')}</option>
          {history.map(run => <option key={run.runId} value={run.runId}>
            {t('Revision {number}', { number: run.projectRevision })} · {clock.format(new Date(run.createdAt))} UTC · {t(runName[run.status])}
          </option>)}
        </select>
      </label>}
      <ProductAction onClick={() => { setNotice(null); setRefresh(value => value + 1); }}>{t('Refresh runs')}</ProductAction>
    </div>
    {error && <p role="status">{t(error === 'unavailable' ? 'This run is unavailable.' : 'Run logs could not be loaded. Refresh to try again.')}</p>}
    {runId && !status && !error && <p role="status">{t('Opening run…')}</p>}
    {status && <div className="v-project-run-status">
      <p role="status">{t('Revision {number}', { number: item.projectRevision })} · {t(runName[status])}</p>
      {activeBuildRun(status) && <ProductAction busy={busy} onClick={cancel}>
        <Square size={14} aria-hidden="true" />{t('Cancel run')}
      </ProductAction>}
      {page?.previewHtml && status === 'succeeded' && onReview && <ProductAction variant="primary"
        busy={reviewing} disabled={blocked || head?.revisionNo !== item.projectRevision} onClick={() => onReview(item)}>
        {t('Review & deploy')}
      </ProductAction>}
    </div>}
    {page && <div className="v-project-run-output">
      {page.previewHtml !== null && <div className="v-project-run-view">
        <div className="v-project-run-view-bar">
          <span className="v-project-run-window-dots" aria-hidden="true"><i /><i /><i /></span>
          <h3>{previewLabel}</h3>
        </div>
        <div className="v-project-run-view-frame">
          {interactive ? <ProjectAppPreview key={runId} client={apps} projectId={id} kind="runs" targetId={runId}
            locale={locale} title={previewLabel} className="v-project-run-frame" />
            : <iframe className="v-project-run-frame" title={previewLabel} sandbox="" referrerPolicy="no-referrer" srcDoc={page.previewHtml} />}
        </div>
      </div>}
      <div className="v-project-run-log">
        <div className="v-project-run-log-bar">
          <span className="v-project-run-log-mark" aria-hidden="true"><Terminal size={15} strokeWidth={1.75} /></span>
          <h3 id={panelId + '-logs'}>{t('Run logs')}</h3>
        </div>
        <ol ref={logs} role="log" aria-labelledby={panelId + '-logs'} tabIndex={0} onScroll={rememberLog}>
          {page.events.map(event => <li key={event.seq} data-sequence={event.seq}>
            <span>{event.kind === 'status' ? t('Status') : event.kind}</span><code>{event.message}</code>
          </li>)}
        </ol>
      </div>
    </div>}
  </section>;
}
