import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Info, Sparkles } from 'lucide-react';
import ProductAction from '@/components/ui/ProductAction';
import { useStudentLive } from '@/components/student/StudentLive';
import ProductPanel from '@/components/ui/ProductPanel';
import ReplyFeedback from '@/components/dashboard/ReplyFeedback';
import { projectCopilotCopy } from '@/lib/projectCopilotCopy';
import { aiTransparencyCopy } from '@/lib/aiTransparencyCopy';
import { activeCopilotRun, copilotPromptLimit } from '@/services/projectCopilotClient';
import { sourceSize, validSourceText } from '@/services/projectSourceClient';
import '@/styles/project-copilot.css';

const statuses = {
  queued: 'Queued',
  running: 'Generating plan and changes…',
  ready: 'Ready for review',
  applied: 'Applied to source draft',
  failed: 'The model could not finish this run.',
  cancelled: 'Cancelled',
};
const inaccessible = error => [401, 403, 404].includes(error?.status);
const statusLabel = run => run.dismissed ? 'Dismissed' : statuses[run.status];
const dismissals = state => [state?.run, ...(state?.items ?? [])].filter(run => run?.dismissed);

function summary({ runId, projectRevision, status, revision, createdAt, updatedAt, dismissed }) {
  return { runId, projectRevision, status, revision, createdAt, updatedAt, ...(dismissed && { dismissed: true }) };
}

// The latest run and its direct link have separate caches. A late read must
// never put a dismissed proposal back in either view or its progress data.
function preserveDismissals(data, decisions) {
  if (!data || !decisions.length) return data;
  function redact(run, details) {
    if (!run || run.dismissed) return run;
    const match = decisions.find(item => item.runId === run.runId && item.revision > run.revision);
    if (!match) return run;
    const closed = { ...summary(run), status: 'cancelled', dismissed: true, revision: match.revision,
      updatedAt: match.updatedAt ?? run.updatedAt };
    return details ? { ...run, ...closed, plan: null, changes: [], proposalDigest: null } : closed;
  }
  if (data.runId) return redact(data, true);
  const run = redact(data.run, true);
  const items = data.items.map(item => redact(item, false));
  if (run === data.run && items.every((item, index) => item === data.items[index])) return data;
  return { ...data, run, items };
}

function rememberDismissals(cache, cacheKey, decisions) {
  if (!decisions.length) return;
  cache.setQueriesData({ queryKey: cacheKey.slice(0, -1) }, current => {
    const next = preserveDismissals(current, decisions);
    return next === current ? undefined : next;
  });
}

function usePrompt({ initial, write, read, onPending, ideaPrompt }) {
  const [saved, setSaved] = useState(initial);
  const [value, setValue] = useState(initial.revision===0 && ideaPrompt ? ideaPrompt : initial.text);
  const [phase, setPhase] = useState('idle');
  const inFlight = useRef(false);
  const pending = useRef(null);
  const mounted = useRef(true);
  const dirty = value !== saved.text;
  const unsettled = dirty || phase === 'saving' || phase === 'retry';

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    onPending(unsettled);
    return () => onPending(false);
  }, [onPending, unsettled]);
  useEffect(() => {
    if (dirty || inFlight.current || pending.current || phase === 'conflict' || initial.revision <= saved.revision) return;
    setSaved(initial);
    setValue(initial.text);
  }, [dirty, initial, phase, saved.revision]);

  const save = useCallback(async () => {
    if (inFlight.current || phase === 'conflict' || (!dirty && !pending.current)) return;
    const attempt = pending.current ?? { commandId: crypto.randomUUID(), expectedRevision: saved.revision, prompt: value };
    pending.current = attempt;
    inFlight.current = true;
    setPhase('saving');
    try {
      const confirmed = await write(attempt);
      pending.current = null;
      if (mounted.current) {
        setSaved(confirmed);
        setPhase('idle');
      }
    } catch (error) {
      if (!mounted.current) return;
      if (error?.status === 409) {
        pending.current = null;
        setPhase('conflict');
      } else setPhase('retry');
    } finally { inFlight.current = false; }
  }, [dirty, phase, saved.revision, value, write]);

  useEffect(() => {
    if (!dirty || phase !== 'idle') return;
    const timer = setTimeout(save, 650);
    return () => clearTimeout(timer);
  }, [dirty, phase, save]);

  async function resolve(keep) {
    if (inFlight.current) return;
    inFlight.current = true;
    setPhase('saving');
    try {
      const next = await read();
      if (!mounted.current) return;
      setSaved(next);
      if (!keep) setValue(next.text);
      setPhase('idle');
    } catch {
      if (mounted.current) setPhase('conflict');
    } finally { inFlight.current = false; }
  }

  function edit(next) {
    if (validSourceText(next) && sourceSize(next) <= copilotPromptLimit) setValue(next);
  }
  return { value, saved, phase, edit, save, resolve, unsettled };
}

function Proposal({ run, t }) {
  if (!run?.plan) return null;
  return <>
    <section className="v-build-plan mt-5">
      <h3>{t('Architecture plan')}</h3>
      <p className="mt-2 text-sm">{run.plan.summary}</p>
      <ol className="mt-3 space-y-3 ps-5 text-sm">
        {run.plan.steps.map(({ title, detail }, index) => <li key={index}>
          <strong className="font-medium">{title}</strong>
          <p className="v-muted">{detail}</p>
        </li>)}
      </ol>
    </section>
    {run.changes.length > 0 && <section className="v-build-changes mt-5">
      <h3>{t('Proposed file changes')}</h3>
      <div className="v-build-change-list mt-2 space-y-2">
        {run.changes.map(({ path, before, after }) => <details className="build-copilot-change" key={path}>
          <summary><code>{path}</code><span>{t(before === null ? 'Added' : after === null ? 'Removed' : 'Modified')}</span></summary>
          <div className="build-copilot-diff">
            {before !== null && <div><p>{t('Before')}</p><pre><del>{before}</del></pre></div>}
            {after !== null && <div><p>{t('After')}</p><pre><ins>{after}</ins></pre></div>}
          </div>
        </details>)}
      </div>
    </section>}
  </>;
}

function ProjectCopilotContent({ client, projectId, accountId, locale, state, selected, update, reload, onSelect, onPending, onApplying, ideaPrompt, student,
  onSourceChange, sourceState, blocked, t, fieldId, cacheKey }) {
  const aiT = aiTransparencyCopy(locale);
  const cache = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const pending = useRef(null);
  const sending = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; onApplying(false); };
  }, [onApplying]);
  const write = useCallback(async input => {
    const saved = await client.savePrompt(projectId, input);
    update(current => ({ ...current, prompt: saved }));
    return saved;
  }, [client, projectId, update]);
  const read = useCallback(async () => {
    const current = await client.state(projectId, selected);
    update(previous => preserveDismissals(current, dismissals(previous)));
    return current.prompt;
  }, [client, projectId, selected, update]);
  const prompt = usePrompt({ initial: state.prompt, write, read, onPending, ideaPrompt });
  useStudentLive({locale,contextKey:student ? 'build-code:'+projectId : null,onTurn:async(text,{signal})=>{
    if(signal.aborted) return '';
    if(busy || blocked || prompt.unsettled) return 'Let’s finish saving the current change first.';
    if(!validSourceText(text) || sourceSize(text)>copilotPromptLimit) return 'Please describe your change in fewer words.';
    prompt.edit(text);
    return state.adapterVersion ? 'Check your request, then choose Generate plan to work with the saved project files.'
      : 'I added the request to your project. I can save it, but I can’t generate a plan right now.';
  }});
  const progressKey = [...cacheKey, 'progress', state.run?.runId];
  const progress = useQuery({
    queryKey: progressKey,
    enabled: Boolean(state.run && activeCopilotRun(state.run.status)),
    initialData: state.run ?? undefined,
    queryFn: async ({ signal }) => {
      const previous = cache.getQueryData(progressKey);
      const latest = state.run.revision > (previous?.revision ?? 0) ? state.run : previous;
      const next = await client.read(projectId, latest.runId, latest.revision, signal);
      const confirmed = cache.getQueryData(progressKey);
      return confirmed?.dismissed ? confirmed : next ?? latest;
    },
    retry: false,
    refetchInterval: query => activeCopilotRun(query.state.data?.status) ? 2200 : false,
  });
  const run = progress.data?.revision > (state.run?.revision ?? 0) ? progress.data : state.run;
  useEffect(() => {
    const decisions = dismissals(state);
    if (run?.dismissed) decisions.push(run);
    rememberDismissals(cache, cacheKey, decisions);
    if (['dismiss', 'cancel'].includes(pending.current?.kind) && decisions.some(item => item.runId === pending.current.runId)) {
      pending.current = null;
      setNotice(null);
    }
  }, [cache, cacheKey, state, run]);
  const source = sourceState?.draft;
  const matches = source && sourceState.headRevision === run?.projectRevision && source.digest === run?.sourceDigest;
  const sourceReady = source && !sourceState.blocksVersion && !blocked;
  const active = activeCopilotRun(run?.status) || state.items.some(item => item.runId !== run?.runId && activeCopilotRun(item.status));
  const startAllowed = state.adapterVersion && sourceReady && !prompt.unsettled && prompt.saved.text.trim() && !active;

  const adopt = next => {
    cache.setQueryData([...cacheKey, 'progress', next.runId], next);
    update(current => ({ ...current, run: next, items: [summary(next), ...current.items.filter(item => item.runId !== next.runId)].slice(0, 12) }));
  };

  async function perform(action) {
    if (sending.current) return;
    sending.current = true;
    pending.current = action;
    setNotice(null);
    setBusy(true);
    if (action.kind === 'apply') onApplying(true);
    try {
      if (action.kind === 'start') {
        const started = await client.start(projectId, action.input);
        if (mounted.current) {
          adopt(started);
          if (selected && selected !== started.runId) onSelect(started.runId);
        }
      } else if (action.kind === 'cancel') {
        const cancelled = await client.cancel(projectId, action.runId);
        if (mounted.current) adopt(cancelled);
      } else if (action.kind === 'dismiss') {
        const receipt = await client.reject(projectId, action.runId, action.input);
        rememberDismissals(cache, cacheKey, [receipt]);
      } else {
        await client.apply(projectId, action.runId, action.input);
        if (mounted.current) {
          onSourceChange();
          await reload();
        }
      }
      pending.current = null;
    } catch (error) {
      if (!mounted.current) return;
      if ([400, 401, 403, 404, 409, 413].includes(error?.status) || error?.code === 'awaiting_model_runtime') {
        pending.current = null;
        setNotice(error?.code === 'copilot_active' ? 'A run is already working on this project.'
          : error?.code === 'copilot_conflict' && action.kind === 'apply' ? 'Your source draft changed. Generate a plan from the latest files.'
          : error?.code === 'awaiting_model_runtime' ? 'Copilot is waiting for its model runtime.' : 'Copilot could not confirm this action.');
        if (action.kind === 'dismiss' || action.kind === 'cancel') {
          const refreshed = await reload();
          const current = refreshed?.data?.run;
          if (mounted.current && current?.runId === action.runId && current.dismissed) setNotice(null);
        } else {
          if (error?.code === 'copilot_conflict') onSourceChange();
          void reload();
        }
      } else setNotice('Copilot could not confirm this action.');
    } finally {
      sending.current = false;
      if (mounted.current) {
        setBusy(false);
        if (action.kind === 'apply') onApplying(false);
      }
    }
  }

  const promptStatus = prompt.phase === 'saving' ? 'Saving prompt…'
    : prompt.phase === 'retry' ? 'The prompt save could not be confirmed.'
    : prompt.phase === 'conflict' ? 'The prompt changed on another device.'
    : !prompt.unsettled && prompt.saved.revision ? 'Prompt saved to your account' : null;
  return <>
    {!state.adapterVersion && <p className="v-muted build-copilot-runtime" role="status">{t('Copilot is waiting for its model runtime.')}</p>}
    <form className="v-build-composer" onSubmit={event => {
      event.preventDefault();
      if (!startAllowed || pending.current) return;
      void perform({ kind: 'start', input: { runId: crypto.randomUUID(), promptRevision: prompt.saved.revision,
        prompt: prompt.saved.text, projectRevision: sourceState.headRevision, manifestDigest: source.digest } });
    }}>
      <label htmlFor={fieldId}>{t('Project prompt')}</label>
      <textarea id={fieldId} maxLength={copilotPromptLimit}
        placeholder={t('Describe the outcome or change you want.')} value={prompt.value}
        onChange={event => prompt.edit(event.target.value)} />
      {promptStatus && <p className="v-muted text-sm" role="status">{t(promptStatus)}</p>}
      {prompt.phase === 'conflict' && <div className="flex flex-wrap gap-2">
        <ProductAction onClick={() => prompt.resolve(false)}>{t('Load latest prompt')}</ProductAction>
        <ProductAction onClick={() => prompt.resolve(true)}>{t('Keep my prompt')}</ProductAction>
      </div>}
      {prompt.phase === 'retry' && <ProductAction onClick={prompt.save}>{t('Try again')}</ProductAction>}
      <div className="v-build-composer-actions">
        <ProductAction type="submit" variant="primary" disabled={!startAllowed || busy || Boolean(pending.current)}>{t('Generate plan')}</ProductAction>
        <p className="v-muted text-sm">{t('Generating a plan uses the saved source files in this project.')}</p>
      </div>
    </form>
    <p className="ai-disclosure build-copilot-disclosure" role="note">
      <Info size={15} strokeWidth={1.75} aria-hidden="true" />
      {aiT('Copilot is an AI assistant and can make mistakes. Review the plan and file changes before applying them.')}
    </p>
    {notice && <p className="mt-3 text-sm" role="alert">{t(notice)}</p>}
    {notice && pending.current && <ProductAction className="mt-2" busy={busy} onClick={() => perform(pending.current)}>{t('Try again')}</ProductAction>}
    {run && <div className="build-copilot-result" data-status={run.status}>
      <p className="text-sm font-medium" role="status">{t(statusLabel(run))}</p>
      {progress.isError && activeCopilotRun(run.status) && <ProductAction className="mt-2" onClick={() => progress.refetch()}>{t('Try again')}</ProductAction>}
      {!run.dismissed && run.prompt !== prompt.value && <details className="mt-2 text-sm"><summary>{t('Run prompt')}</summary>
        <p className="mt-1 whitespace-pre-wrap">{run.prompt}</p>
      </details>}
      {activeCopilotRun(run.status) && <ProductAction className="mt-2" variant="quiet" disabled={busy || Boolean(pending.current)}
        onClick={() => perform({ kind: 'cancel', runId: run.runId })}>{t('Cancel generation')}</ProductAction>}
      <Proposal run={run} t={t} />
      {['ready', 'applied'].includes(run.status) &&
        <ReplyFeedback key={run.runId} accountId={accountId} locale={locale} surface="build" kind="plan" />}
      {run.status === 'ready' && <>
        {run.changes.length > 0 && source && !matches && <p className="v-muted mt-3 text-sm">{t('Your source draft changed. Generate a plan from the latest files.')}</p>}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {run.changes.length > 0 && <ProductAction variant="primary" disabled={!matches || !sourceReady || busy || Boolean(pending.current)}
            onClick={() => perform({ kind: 'apply', runId: run.runId, input: { commandId: crypto.randomUUID(),
              proposalDigest: run.proposalDigest, expectedDraftRevision: source.revision } })}>{t('Apply to source draft')}</ProductAction>}
          {state.canDismiss === true && <ProductAction variant="quiet" disabled={busy || Boolean(pending.current)}
            onClick={() => perform({ kind: 'dismiss', runId: run.runId, input: { proposalDigest: run.proposalDigest,
              revision: run.revision } })}>{t('Dismiss')}</ProductAction>}
        </div>
      </>}
      {run.status === 'applied' && <p className="v-muted mt-3 text-sm">{t('Save a project version to commit the file changes.')}</p>}
    </div>}
    {state.items.length > 1 && <label className="mt-4 block text-sm font-medium">
      {t('Previous runs')}
      <select className="v-field mt-2 w-full min-w-0" disabled={busy || prompt.unsettled || Boolean(pending.current)} value={run?.runId ?? ''}
        onChange={event => onSelect(event.target.value)}>
        {run && !state.items.some(item => item.runId === run.runId) && <option value={run.runId}>{t(statusLabel(run))}</option>}
        {state.items.map(item => <option key={item.runId} value={item.runId}>
          {new Intl.DateTimeFormat('en-IN', { dateStyle: 'short', timeStyle: 'short', timeZone: 'UTC' }).format(Date.parse(item.createdAt))} · {t(statusLabel(item.runId === run?.runId ? run : item))}
        </option>)}
      </select>
    </label>}
  </>;
}

export default function ProjectCopilotPanel({ client, accountId, workspaceId, projectId, seed, selected, locale, ...props }) {
  const cache = useQueryClient();
  const fieldId = useId();
  const t = projectCopilotCopy(locale);
  const key = useMemo(() => ['account', accountId, 'project-copilot', workspaceId, projectId, selected],
    [accountId, workspaceId, projectId, selected]);
  const query = useQuery({
    queryKey: key, enabled: Boolean(client),
    queryFn: async ({ signal }) => {
      const next = await client.state(projectId, selected, signal);
      return preserveDismissals(next, dismissals(cache.getQueryData(key)));
    },
    initialData: seed?.value, staleTime: 10_000, retry: false, refetchInterval: 30_000,
  });
  const update = useCallback(change => cache.setQueryData(key, current => current && change(current)), [cache, key]);
  const loadFailed = Boolean((query.isError || seed?.error) && !query.data);
  return <ProductPanel aria-labelledby={fieldId + '-heading'} className="build-copilot-panel">
    <header className="build-copilot-head">
      <span className="build-copilot-mark" aria-hidden="true"><Sparkles size={18} strokeWidth={1.75} /></span>
      <div className="build-copilot-heading">
        <h2 id={fieldId + '-heading'}>{t('Build agent')}</h2>
      </div>
    </header>
    {!client ? <p className="v-muted build-copilot-runtime" role="status">{t('Copilot is waiting for its model runtime.')}</p>
      : query.data && !inaccessible(query.error) ? <ProjectCopilotContent client={client} projectId={projectId}
        accountId={accountId} locale={locale} state={query.data} selected={selected} update={update}
        reload={query.refetch} cacheKey={key} t={t} fieldId={fieldId} {...props}/>
      : <div className="mt-2 text-sm">
        <p className="v-muted" role="status">{t(query.error?.status === 503 ? 'Build agent is unavailable right now.'
          : loadFailed || inaccessible(query.error) ? 'Build agent could not be opened.' : 'Opening agent…')}</p>
        {(loadFailed || inaccessible(query.error)) && <ProductAction className="mt-2" onClick={() => query.refetch()}>{t('Try again')}</ProductAction>}
      </div>}
  </ProductPanel>;
}
