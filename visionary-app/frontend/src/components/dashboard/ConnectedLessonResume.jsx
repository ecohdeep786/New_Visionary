import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Bookmark, BookOpen, CloudOff, RotateCcw } from 'lucide-react';
import { lessonAccessLost, useLearningResume } from '@/hooks/useLearningResume';
import { useAuth } from '@/lib/AuthContext';
import { useWorkspace } from '@/hooks/useWorkspace';
import { connectedSurfaceCopy } from '@/lib/connectedSurfaceCopy';
import { connectedReadState } from '@/lib/connectedReadState';
import { conceptLabel, phaseDescription } from '@/lib/learningSessionPresentation';
import ProductAction from '@/components/ui/ProductAction';
import ProductPanel from '@/components/ui/ProductPanel';
import ProductState from '@/components/ui/ProductState';

const lessonViews = [
  { id: 'explain', label: 'Understand', description: 'Explore the curriculum while live lesson content is being prepared.', to: '/dashboard/learn', action: 'Browse curriculum' },
  { id: 'check', label: 'Check', description: 'New checks open when reviewed questions are available.' },
  { id: 'practice', label: 'Practice', description: 'Review the practice queue for this workspace.', to: '/dashboard/practice', action: 'Open practice' },
  { id: 'build', label: 'Build', description: 'Put what you learn to work in a project.', to: '/dashboard/build', action: 'Open Build' },
  { id: 'review', label: 'Review', description: 'Use your saved history to choose what to revisit.', to: '/dashboard/practice', action: 'Open practice' },
];

function readPosition(element) {
  const main = element?.closest('main');
  if (!element || !main) return 0;
  const offset = main.getBoundingClientRect().top - element.getBoundingClientRect().top;
  return Math.min(100_000, Math.max(0, Math.round(offset)));
}

export default function ConnectedLessonResume({ locale, sessionId }) {
  const { account } = useAuth();
  const { ctx } = useWorkspace();
  return <LessonPosition key={JSON.stringify([account.id, ctx.workspaceId, sessionId])}
    locale={locale} scope={{ accountId: account.id, workspaceId: ctx.workspaceId, sessionId }} />;
}

function LessonPosition({ locale, scope }) {
  const t = connectedSurfaceCopy(locale);
  const cache = useQueryClient();
  const { workspaceId } = scope;
  const { read, client, queryKey } = useLearningResume(scope);
  const state = connectedReadState(read);
  const [selected, setSelected] = useState(null);
  const [saveState, setSaveState] = useState('idle');
  const pending = useRef(null);
  const write = useRef(null);
  const anchor = useRef(null);
  const restored = useRef(false);
  const conflict = useRef(null);

  useEffect(() => () => write.current?.abort(), []);
  useEffect(() => { if (saveState === 'conflict') conflict.current?.focus(); }, [saveState]);
  const data = read.data;
  const activePosition = data?.resume?.teachingRevision === data?.session.revision ? data?.resume : null;
  const offset = activePosition?.offset;

  useEffect(() => {
    if (!offset || restored.current || !anchor.current || state !== 'ready') return;
    const frame = requestAnimationFrame(() => {
      const element = anchor.current;
      const main = element?.closest('main');
      if (!element || !main) return;
      const top = main.scrollTop + element.getBoundingClientRect().top - main.getBoundingClientRect().top;
      main.scrollTop = top + offset;
      restored.current = true;
    });
    return () => cancelAnimationFrame(frame);
  }, [offset, state]);

  const retry = <ProductAction busy={read.isFetching && !read.isPaused} onClick={() => read.refetch()}>{t('Try again')}</ProductAction>;
  const back = <ProductAction to="/dashboard/learn">{t('Back to Learn')}</ProductAction>;

  if (lessonAccessLost(read.error) || saveState === 'unavailable') return <ProductPanel aria-labelledby="resume-missing-title">
    <ProductState icon={BookOpen} titleId="resume-missing-title" title={t('This learning session is unavailable')}
      description={t('Open Learn to start another lesson or browse your curriculum.')} actions={back} />
  </ProductPanel>;

  if (state === 'pending') return <ProductPanel role="status" aria-busy="true">
    <p className="v-muted">{t('Checking your saved position…')}</p>
  </ProductPanel>;

  if (!data) return <ProductPanel aria-labelledby="resume-error-title">
    <ProductState icon={state === 'paused-empty' ? CloudOff : RotateCcw} titleId="resume-error-title"
      title={t('Learning state could not be checked.')} live={state === 'paused-empty' ? 'status' : 'alert'}
      description={t(state === 'paused-empty' ? 'Reconnect to check your saved learning.' : 'Saved learning could not be loaded. Check your connection and retry.')}
      actions={<>{retry}{back}</>} />
  </ProductPanel>;

  const { session, effectiveStep } = data;
  const view = lessonViews.find(item => item.id === (selected ?? effectiveStep));
  const stale = state !== 'ready';
  const closed = session.status === 'cancelled';
  const saving = saveState === 'saving';

  function select(id) {
    setSelected(id);
    setSaveState('idle');
  }

  async function savePosition() {
    if (write.current || closed || stale || saveState === 'conflict') return;
    const controller = new AbortController();
    write.current = controller;
    const command = pending.current ?? {
      version: 1, commandId: crypto.randomUUID(), workspaceId, step: view.id,
      expectedRevision: data.resume?.revision ?? 0, expectedTeachingRevision: session.revision,
      sourceVersion: session.sourceVersion, criteriaVersion: session.criteriaVersion,
      position: { anchor: 'lesson-view', offset: readPosition(anchor.current) },
    };
    pending.current = command;
    setSelected(view.id);
    setSaveState('saving');
    try {
      const committed = await client.save(command, controller.signal);
      const latest = await client.read(controller.signal);
      if (controller.signal.aborted) return;
      cache.setQueryData(queryKey, latest);
      pending.current = null;
      if (latest.resume?.revision !== committed.resume?.revision || latest.resume?.step !== committed.resume?.step ||
          latest.resume?.offset !== committed.resume?.offset || latest.session.revision !== command.expectedTeachingRevision ||
          latest.session.status !== 'active' || latest.session.sourceVersion !== command.sourceVersion ||
          latest.session.criteriaVersion !== command.criteriaVersion) {
        setSaveState('conflict');
      } else {
        setSelected(null);
        setSaveState('saved');
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      if (lessonAccessLost(error)) {
        pending.current = null;
        setSaveState('unavailable');
      } else if (error?.status === 409) {
        pending.current = null;
        setSaveState('conflict');
      } else {
        setSaveState('retry');
      }
    } finally {
      if (write.current === controller) write.current = null;
    }
  }

  async function resolveConflict(keepView) {
    const next = await read.refetch();
    if (next.isError) return;
    if (!keepView) setSelected(null);
    setSaveState('idle');
  }

  return <ProductPanel aria-labelledby="resume-session-title">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h2 id="resume-session-title" className="break-words text-2xl font-medium">{conceptLabel(session.concept)}</h2>
        <p className="v-muted mt-2">{t(closed || session.phase === 'check_passed' || session.phase === 'review_suggested'
          ? phaseDescription(session.phase, session.status) : 'Choose the part of this lesson you want to return to.')}</p>
      </div>
      {back}
    </div>

    {stale && <p className="v-notice mt-4" role="status">{t('You are viewing the last confirmed position. Reconnect or retry before saving.')}</p>}

    <div className="mt-5 flex flex-wrap gap-2" role="group" aria-label={t('Lesson view')}>
      {lessonViews.map(item => <ProductAction key={item.id} variant="quiet" aria-pressed={item.id === view.id}
        disabled={saving || saveState === 'retry' || saveState === 'conflict'}
        className={item.id === view.id ? 'bg-[var(--v-soft)]' : undefined} onClick={() => select(item.id)}>
        {t(item.label)}
      </ProductAction>)}
    </div>
    <section ref={anchor} aria-labelledby="resume-view-title" className="mt-5 rounded-2xl bg-[var(--v-soft)] p-4 sm:p-5">
      <h3 id="resume-view-title" className="text-lg font-medium">{t(view.label)}</h3>
      <p className="v-muted mt-2">{t(view.description)}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {view.to && <ProductAction variant="quiet" to={view.to}>{t(view.action)}<ArrowRight size={16} aria-hidden="true" /></ProductAction>}
        <ProductAction variant="quiet" to={'/dashboard/ask?learning=' + encodeURIComponent(session.id)}>{t('Ask about this lesson')}</ProductAction>
      </div>
    </section>

    {saveState === 'conflict' ? <div className="v-notice mt-4" tabIndex={-1} ref={conflict}>
      <p role="alert">{t('This lesson changed on another device. Your selected view is still here.')}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <ProductAction busy={read.isFetching && !read.isPaused} onClick={() => resolveConflict(false)}>{t('Load saved place')}</ProductAction>
        <ProductAction disabled={read.isFetching || read.isPaused} onClick={() => resolveConflict(true)}>{t('Keep this view')}</ProductAction>
      </div>
    </div> : <div className="mt-4 flex flex-wrap items-center gap-3">
      {!closed && <ProductAction variant="primary" disabled={stale} busy={saving} onClick={savePosition}>
        <Bookmark size={16} aria-hidden="true" />{t(saveState === 'retry' ? 'Retry saving position' : 'Save my place')}
      </ProductAction>}
      {!stale && <p className="v-muted" role="status">{saving ? t('Saving…') : saveState === 'retry'
        ? t('The save could not be confirmed. You can retry without creating another save.')
        : activePosition && view.id === activePosition.step ? t('Saved to your account') : ''}</p>}
      {stale && retry}
    </div>}
  </ProductPanel>;
}
