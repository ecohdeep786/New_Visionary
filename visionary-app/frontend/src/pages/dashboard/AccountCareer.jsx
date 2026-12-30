import { lazy, Suspense, useContext, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Plus, MessagesSquare, NotebookPen, ChevronRight } from 'lucide-react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { holdQuestion } from '@/lib/lessonQuestion';
import { readExample, rememberExample } from '@/lib/lessonVisits';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import '@/components/dashboard/role-detail.css';
import { useWorkspace } from '@/hooks/useWorkspace';
import { useClassroomDraft as useServerDraft } from '@/hooks/useClassroomDraft';
import { useCareerAction } from '@/hooks/useCareerAction';
import { useQueryReconnect } from '@/hooks/useQueryReconnect';
import { WorkspaceWriteContext, workspaceWriteAllowed } from '@/lib/workspaceWrites';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { careerCopy } from '@/lib/careerCopy';
import { dateLocale } from '@/lib/datetime';
import { careerAccessLost, careerClient, careerDirectionURL, careerKey, careerScope, careerSelection, careerSteps, careerURL, loadCareerPage } from '@/services/careerClient';
import { guidePath } from '@/services/guideClient';
import { WorkspaceSkeleton } from '@/components/ui/WorkspaceFeedback';
import ReadRecovery, { RetryRead } from '@/components/dashboard/ReadRecovery';
import { recoveryText } from '@/lib/readRecovery';
import { workspaceText } from '@/lib/workspaceStrings';
import StudyArt from '@/components/ui/StudyArt';
import ProductAction from '@/components/ui/ProductAction';
import ClassroomDraftStatus from '@/components/dashboard/ClassroomDraftStatus';
import CareerEvidence from '@/components/dashboard/CareerEvidence';
import CareerPortfolio from '@/components/dashboard/CareerPortfolio';
import CareerTracks from '@/components/dashboard/CareerTracks';
import WorkspaceRecordIndex from '@/components/dashboard/WorkspaceRecordIndex';
import { privateRead } from '@/lib/privateRead';
const TeacherPractice = lazy(() => import('@/components/dashboard/TeacherPractice'));
const labels = { direction: 'Goal', evidence: 'Evidence', review: 'Self-review', portfolio: 'Portfolio' };
const normalize = value => ({ ...value, title: value.title.trim(), category: value.category.trim(), skill: value.skill.trim() });
const bytes = value => new TextEncoder().encode(value).length;
const validGoal = value => [value.title, value.category, value.skill].every(field => field.trim()) &&
  bytes(value.title) <= 180 && bytes(value.category) <= 100 && bytes(value.skill) <= 160 &&
  bytes(value.outcome) <= 6000 && bytes(value.recipient) <= 254;
const emptyGoal = { title: '', outcome: '', category: '', skill: '', step: 'direction',
  evidence: { source: null, note: '' }, portfolio: null, recipient: '' };
const DraftStatus = ({ draft, t, autoSaveOnly = false }) =>
  <ClassroomDraftStatus draft={draft} copy={t} autoSaveOnly={autoSaveOnly} leaveLabel="Leave career editor?" />;

export default function AccountCareer({ growth = false }) {
  const { ctx, active } = useWorkspace();
  if (!ctx) return null;
  const teaching = growth && ctx.role === 'teacher';
  if (teaching && (!active?.isPersonal || active.role !== 'OWNER')) {
    const t = careerCopy(ctx.locale, true);
    return <div className="v-page grid gap-3" lang={ctx.locale}>
      <h1 className="v-title">{t('Professional growth')}</h1>
      <p className="v-muted">{t('Open your personal workspace to view your teaching goals.')}</p>
      <ProductAction className="justify-self-start" to="/dashboard/workspaces">{t('Open workspaces')}</ProductAction>
    </div>;
  }
  return <CareerPage key={JSON.stringify([ctx.personId, ctx.workspaceId, teaching])}
    context={ctx} active={active} growth={growth} teaching={teaching} />;
}

function CareerPage({ context: { personId, workspaceId, locale, role }, active, growth, teaching }) {
  const t = careerCopy(locale, teaching);
  const [search] = useSearchParams();
  const navigate = useNavigate();
  const { rehearsalKey: returnKey, returnConversation = null } = useLocation().state ?? {};
  const visit = teaching && active.id === workspaceId &&
    readExample(returnKey, personId, workspaceId, role, returnConversation);
  function ask(source, options, text, attach) {
    const visitKey = rememberExample(personId, workspaceId, role, null, source, options);
    const lessonKey = text && holdQuestion(personId, workspaceId, 'rehearsal:' + source.model, text, attach);
    navigate('/dashboard/ask?history=1&rehearsal=1', { state: { lessonKey, visitKey } });
  }
  const selection = careerSelection(search);
  const { goal: id, page, direction, directionAfter } = selection;
  const step = selection.step ?? (growth && !teaching ? 'review' : null);
  const path = growth ? '/dashboard/growth' : '/dashboard/career';
  const cache = useQueryClient();
  const client = useMemo(() => careerClient(personId, workspaceId, () => firebaseAuth.currentProfile()?.id, undefined, teaching),
    [personId, workspaceId, teaching]);
  const scope = useMemo(() => careerScope(personId, workspaceId, teaching), [personId, workspaceId, teaching]);
  const key = careerKey(personId, workspaceId, id, step, page, teaching, direction, directionAfter);
  const requested = useMemo(() => ({ goal: id, step, page, direction, directionAfter }), [id, step, page, direction, directionAfter]);
  const opened = useRef(null);
  const current = useQuery({ queryKey: key, queryFn: privateRead(careerAccessLost, ({ signal }) => loadCareerPage(client,
    opened.current?.requested === requested ? opened.current.selection : requested, signal)),
    retry: false, retryOnMount: false, refetchOnReconnect: false,
    refetchOnWindowFocus: query => !query.state.error });
  const { offline, rechecking, refresh } = useQueryReconnect(current.refetch, true, JSON.stringify(key));
  const writeStatus = offline ? 'offline' : current.error && !current.isFetching ? 'retry'
    : rechecking || current.error ? 'checking' : 'ready';
  const readOnly = !workspaceWriteAllowed(writeStatus);
  const creating = search.has('new');
  const [epoch, setEpoch] = useState(0);
  const visible = current.error && careerAccessLost(current.error) ? null : current.data;
  const goal = visible?.goals.selected;
  const directions = visible?.goals.directions;
  // A first goal already has its own form. Show the index when there is
  // something to return to, including drafts and earlier pages.
  const hasIndex = Boolean(visible && (goal || visible.goals.items.length || visible.goals.next || page ||
    directions?.items.length || directions?.next || direction || directionAfter));
  const catalogue = visible?.catalogue;
  const openedStep = visible?.step;
  const openedGoal = goal?.id;
  useEffect(() => {
    // A reread must check the editor already open, even if another sign-in changed the last goal.
    if (openedGoal && !direction && !directionAfter) opened.current = { requested, selection: { ...requested, goal: openedGoal, step: openedStep } };
  }, [openedGoal, openedStep, requested, direction, directionAfter]);

  async function reload() {
    const result = await current.refetch();
    if (result.error) throw result.error;
    setEpoch(value => value + 1);
  }
  function showGoal(value) {
    cache.setQueryData(key, data => data && { ...data, goals: { ...data.goals, selected: value,
      items: data.goals.items.map(item => item.id === value.id ? { ...item, title: value.data.title,
        category: value.data.category, skill: value.data.skill, step: value.data.step, updatedAt: value.updatedAt } : item) } });
  }
  function showDirection(value) {
    cache.setQueryData(key, data => data && { ...data, goals: { ...data.goals, directions: { ...data.goals.directions, selected: value,
      items: data.goals.directions.items.map(item => item.id === value.id
        ? { ...item, title: value.data.title, updatedAt: value.updatedAt } : item) } } });
  }
  return <div className="v-page v-record-page grid gap-5" data-teaching={teaching || undefined} lang={locale}>
    <header className="grid gap-2">
      {teaching && <StudyArt activity="growth" />}
      {!active.isPersonal && <p className="v-section-label">{t('Company workspace')} · {active.name}</p>}
      <h1 className="v-title">{t(growth ? 'Professional growth' : 'Career')}</h1>
      <p className="v-muted">{t('Personal goals and projects stay private when you join or leave a company.')}</p>
    </header>
    {teaching && visible && !readOnly && active.id === workspaceId && <Suspense fallback={null}>
      <TeacherPractice locale={locale} initial={visit?.kind === 'rehearsal' ? visit : null}
        returnKey={returnKey} onQuestion={ask} />
    </Suspense>}
    {!visible ? (current.error || offline
      ? <ReadRecovery error={current.error} offline={offline} item={Boolean(id || direction)}
        title={teaching || id || direction ? t('Your career work could not be checked.') : recoveryText(locale, 'career')}
        busy={current.isFetching} onRetry={refresh}
        alternative={id || direction || page || directionAfter ? { to: path, label: t('Career goals') }
          : !teaching ? { to: '/dashboard/learn', label: workspaceText(locale, 'learn') } : undefined} />
      : <WorkspaceSkeleton label={t('Opening your career workspace…')} />) : <div className="v-record-workspace" data-first-goal={!hasIndex || undefined}>
      {readOnly && <div className="v-notice grid gap-2 lg:col-span-2">
        <p role="status">{t(writeStatus === 'offline' ? 'You are offline. Reconnect to save changes to your goals.'
          : writeStatus === 'retry' ? 'Your saved goals could not be checked. Try again before editing.'
          : 'Checking your saved goals…')}</p>
        {writeStatus === 'retry' && <RetryRead className="justify-self-start" locale={locale} error={current.error} onRetry={refresh} label={t('Try again')} />}
      </div>}
      {hasIndex && <WorkspaceRecordIndex title={t('Career goals')} selected={creating ? 'new' : direction || goal?.id}>
        <ProductAction className="justify-self-start v-record-new" variant="quiet" disabled={readOnly} to={path + '?new=1'}>
          <Plus size={16} strokeWidth={1.75} aria-hidden="true" />{t('New goal')}
        </ProductAction>
        {visible.goals.items.length > 0 && <nav className="grid gap-2" aria-label={t('Saved goals')}>
          {visible.goals.items.map(item => <ProductAction key={item.id} variant="quiet"
            aria-current={!creating && !direction && item.id === goal?.id ? 'page' : undefined}
            to={careerURL(item.id, null, path)} className="justify-start text-left">{item.title}</ProductAction>)}
        </nav>}
        {visible.goals.next && <ProductAction to={path + '?' + new URLSearchParams({ after: visible.goals.next })}>{t('Older goals')}</ProductAction>}
        {page && <ProductAction to={path}>{t('Latest goals')}</ProductAction>}
        {(directions?.items.length > 0 || directionAfter) && <>
          <h2 className="text-lg font-semibold">{t('Earlier goal drafts')}</h2>
          <nav className="grid gap-2" aria-label={t('Earlier goal drafts')}>
            {directions?.items.map(item => <ProductAction key={item.id} variant="quiet" className="justify-start text-left"
              aria-current={direction === item.id ? 'page' : undefined} to={careerDirectionURL(path, item.id)}>
              {item.title || t('Untitled goal draft')}
            </ProductAction>)}
          </nav>
          {directions?.next && <ProductAction to={careerDirectionURL(path, null, directions.next)}>{t('Older goal drafts')}</ProductAction>}
          {directionAfter && <ProductAction to={path}>{t('Latest goal drafts')}</ProductAction>}
        </>}
      </WorkspaceRecordIndex>}
      <section className="min-w-0 grid gap-4" aria-label={t('Career goal workspace')}>
        <WorkspaceWriteContext.Provider value={writeStatus}>
          {directions?.selected
            ? <EarlierDirection key={direction} direction={directions.selected} client={client} t={t} scope={scope}
              catalogue={catalogue} path={path} showDirection={showDirection} />
            : creating || !goal
              ? <NewGoal teaching={teaching} key={page ?? 'latest'} client={client} t={t} scope={scope} catalogue={catalogue}
                path={path} cancel={goal ? careerURL(goal.id, null, path) : null} />
              : <CareerGoal key={JSON.stringify([goal.id, visible.step, epoch])} goal={goal} step={visible.step}
              personalReview={!teaching && role === 'professional' && active.isPersonal === true && active.role === 'OWNER' && visible.goals.personal === true}
              client={client} scope={scope} panel={visible.panel} t={t} locale={locale} path={path} showGoal={showGoal} reload={reload}
              catalogue={catalogue} mentoring={visible.goals.mentoring === true} />}
        </WorkspaceWriteContext.Provider>
      </section>
    </div>}
  </div>;
}

function DirectionFields({ value, onChange, t, client, scope, catalogue, ready = false, readOnly, maxOutcome = 1500 }) {
  function chooseTrack(track) {
    onChange({
      track,
      ...(track && (!value.category.trim() || value.category === value.track?.category) && bytes(track.category) <= 100 && { category: track.category }),
      ...(track && (!value.skill.trim() || value.skill === value.track?.title) && bytes(track.title) <= 160 && { skill: track.title }),
    });
  }
  return <>
    <label className="grid gap-1 text-sm font-medium">{t('Career or skill goal')}
      <input className="v-field" required maxLength={180} value={value.title} readOnly={readOnly} onChange={event => onChange({ title: event.target.value })} />
    </label>
    {(catalogue !== undefined || value.track) && <CareerTracks client={client} scope={scope} catalogue={catalogue}
      saved={value.track} onChange={chooseTrack} ready={ready} readOnly={readOnly} t={t} />}
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="grid gap-1 text-sm font-medium">{t('Professional category')}
        <input className="v-field" required maxLength={100} value={value.category} readOnly={readOnly} onChange={event => onChange({ category: event.target.value })} />
      </label>
      <label className="grid gap-1 text-sm font-medium">{t(catalogue === undefined ? 'Skill track' : 'Skill to develop')}
        <input className="v-field" required maxLength={160} value={value.skill} readOnly={readOnly} onChange={event => onChange({ skill: event.target.value })} />
      </label>
    </div>
    <label className="grid gap-1 text-sm font-medium">{t('What would useful progress look like?')}
      <textarea className="v-field" rows={4} maxLength={maxOutcome} value={value.outcome} readOnly={readOnly} onChange={event => onChange({ outcome: event.target.value })} />
    </label>
  </>;
}

function EarlierDirection(props) {
  const { direction, t, path } = props;
  if (direction.goalId) return <section className="v-card grid gap-3">
    <h2 className="text-lg font-semibold">{t('Saved goal')}</h2>
    <ProductAction to={careerURL(direction.goalId, 'direction', path)}>{t('Open saved goal')}</ProductAction>
  </section>;
  return <EarlierDirectionEditor {...props} />;
}

function EarlierDirectionEditor({ direction, t, client, scope, catalogue, path, showDirection }) {
  const action = useCareerAction();
  const navigate = useNavigate();
  const cache = useQueryClient();
  const draft = useServerDraft({ revision: direction.revision, value: direction.data }, {
    read: async () => {
      const { directions: saved } = await client.goals(null, null, undefined, { direction: direction.id });
      showDirection(saved.selected);
      return { revision: saved.selected.revision, value: saved.selected.data };
    },
    write: (data, commandId, expectedRevision) => client.saveDirection(direction.id, { commandId, expectedRevision, data }),
    validate: value => bytes(value.category) <= 100 && bytes(value.skill) <= 160,
    followSaved: true,
  });
  const complete = validGoal({ ...emptyGoal, ...draft.value });
  const ready = !draft.readOnly && !draft.unsettled && draft.phase !== 'conflict' && complete;
  function create() {
    if (!ready) return;
    return action.run(String(draft.saved.revision), async commandId => {
      const { id } = await client.createGoalFromDirection(direction.id, { commandId, expectedRevision: draft.saved.revision });
      const { selected } = await client.goals(id, null);
      await cache.invalidateQueries({ queryKey: scope });
      navigate(careerURL(selected.id, 'direction', path));
    });
  }
  return <section className="v-card grid gap-4" aria-labelledby="earlier-direction-title">
    <h2 id="earlier-direction-title" className="text-lg font-semibold">{t('Earlier goal draft')}</h2>
    <DirectionFields value={draft.value} readOnly={draft.readOnly || action.pending}
      maxOutcome={6000} ready={!draft.readOnly && !action.pending} {...{ client, scope, catalogue, t }}
      onChange={next => draft.setValue(current => ({ ...current, ...next }))} />
    {direction.original.base && <details>
      <summary className="cursor-pointer">{t('Earlier saved direction')}</summary>
      <p className="mt-2 font-medium break-words">{direction.original.base.title}</p>
      <p className="mt-1 whitespace-pre-wrap break-words">{direction.original.base.outcome}</p>
    </details>}
    <DraftStatus draft={draft} t={t} />
    <div className="grid justify-items-start gap-2">
      <ProductAction variant="primary" disabled={!ready} busy={action.pending} onClick={create}>{t('Create goal')}</ProductAction>
      {!complete && <p className="text-sm v-muted">{t(bytes(draft.value.outcome) > 6000
        ? 'Shorten the outcome to create this goal.' : 'Add a title, category, and skill to create this goal.')}</p>}
      {action.notice && <p role="alert">{t(action.notice)}</p>}
    </div>
  </section>;
}

const goalIdeas = [
  [MessagesSquare, 'Hear from more students', 'Discussion', 'Wait time', 'After a question, I will pause for five seconds and track how many different students respond.'],
  [NotebookPen, 'Make feedback useful', 'Assessment', 'Revision', 'I will compare two drafts to see which suggestions students used in their revisions.'],
];

function NewGoal({ client, t, scope, catalogue, path, cancel, teaching }) {
  const action = useCareerAction();
  const [data, setData] = useState(emptyGoal);
  const writeStatus = useContext(WorkspaceWriteContext);
  const readOnly = !workspaceWriteAllowed(writeStatus);
  const ids = useRef(null);
  const navigate = useNavigate();
  const cache = useQueryClient();
  function create(event) {
    event.preventDefault();
    if (!workspaceWriteAllowed(writeStatus)) return;
    const value = normalize(data);
    if (!validGoal(value)) return;
    const key = JSON.stringify(value);
    if (ids.current?.key !== key) ids.current = { key, id: crypto.randomUUID() };
    return action.run(key, async commandId => {
      const { id } = await client.saveGoal({ commandId, expectedRevision: 0, data: value, id: ids.current.id });
      await cache.invalidateQueries({ queryKey: scope });
      navigate(careerURL(id, 'direction', path));
    });
  }
  return <form className="v-card v-career-form grid gap-4" onSubmit={create}>
    <h2 className="text-lg font-semibold">{t('New career goal')}</h2>
    {teaching && !readOnly && !data.title && !data.skill && !data.category && !data.outcome && !data.track &&
      <details className="goal-ideas" open>
        <summary className="v-action-link">{t('Start with an example')}</summary>
        {goalIdeas.map(([Icon, title, category, skill, outcome]) => <button key={title} type="button" disabled={action.pending}
          onClick={event => {
            const input = event.currentTarget.form?.querySelector('input');
            setData({ ...emptyGoal, title: t(title), category: t(category), skill: t(skill), outcome: t(outcome) });
            requestAnimationFrame(() => input?.focus());
          }}>
          <Icon size={23} aria-hidden="true"/><span>{t(title)}</span><ChevronRight size={17} aria-hidden="true"/>
        </button>)}
      </details>}
    <DirectionFields value={data} t={t} client={client} scope={scope} catalogue={catalogue} readOnly={readOnly}
      onChange={next => { if (workspaceWriteAllowed(writeStatus)) setData(current => ({ ...current, ...next })); }} />
    <div className="flex flex-wrap gap-2">
      <ProductAction variant="primary" type="submit" busy={action.pending} disabled={readOnly || !validGoal(data)}>{t('Create goal')}</ProductAction>
      {cancel && <ProductAction to={cancel}>{t('Cancel')}</ProductAction>}
    </div>
    {action.notice && <p role="alert">{t(action.notice)}</p>}
  </form>;
}

function CareerGoal({ goal, step, client, scope, panel, t, locale, path, showGoal, reload, mentoring, catalogue, personalReview }) {
  const [confirmed, setConfirmed] = useState(goal);
  const record = goal.data.step === step && goal.revision > confirmed.revision ? goal : confirmed;
  const writeStatus = useContext(WorkspaceWriteContext);
  const readOnly = !workspaceWriteAllowed(writeStatus);
  const [failed, setFailed] = useState(false);
  const draftCommand = useRef(null);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (record.data.step === step || !workspaceWriteAllowed(writeStatus)) return;
    const controller = new AbortController();
    const persist = async () => {
      const latest = (await client.goals(record.id, null, controller.signal)).selected;
      if (latest.data.step !== step) {
        controller.signal.throwIfAborted();
        if (!workspaceWriteAllowed(writeStatus)) return;
        if (draftCommand.current?.revision !== latest.revision) draftCommand.current = { revision: latest.revision, id: crypto.randomUUID() };
        await client.saveGoal({ commandId: draftCommand.current.id, id: latest.id, expectedRevision: latest.revision,
          data: { ...latest.data, step } }, controller.signal);
      }
      const saved = (await client.goals(record.id, null, controller.signal)).selected;
      if (saved.data.step !== step) throw Error();
      setConfirmed(saved);
    };
    void persist().catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [client, record, retry, step, writeStatus]);
  return <>
    <header className="v-card v-career-head grid gap-3">
      <div className="grid gap-1">
        <h2 className="text-xl font-semibold">{goal.data.title}</h2>
        <p className="v-muted">{goal.data.category} · {goal.data.skill}</p>
      </div>
      <nav className="v-record-steps" aria-label={t('Career steps')}>
        {careerSteps.map(item => <ProductAction variant="quiet" key={item}
          to={careerURL(goal.id, item, path)} disabled={readOnly} aria-current={step === item ? 'step' : undefined}>{t(labels[item])}</ProductAction>)}
      </nav>
    </header>
    {record.data.step !== step
      ? <div className="v-card grid gap-2" role="status">
        <p>{t(failed ? 'The saved step could not be confirmed.' : 'Opening the saved step…')}</p>
        {failed && <ProductAction className="justify-self-start" disabled={readOnly}
          onClick={() => { setFailed(false); setRetry(value => value + 1); }}>{t('Try again')}</ProductAction>}
      </div>
      : step === 'review' ? <SelfReview id={goal.id} client={client} saved={panel.draft} t={t} locale={locale} scope={scope}
        versions={personalReview && panel.draft.canSaveVersions === true} />
      : <GoalDraft record={record} client={client} step={step} scope={scope} panel={panel} t={t} locale={locale}
        showGoal={showGoal} reload={reload} mentoring={mentoring} catalogue={catalogue} />}
  </>;
}

function GoalDraft({ record, client, step, scope, panel, t, locale, showGoal, reload, mentoring, catalogue }) {
  const seed = { revision: record.revision, value: record.data };
  const draft = useServerDraft(seed, {
    write: (value, commandId, expectedRevision) => client.saveGoal({ id: record.id, commandId, expectedRevision, data: value }),
    read: async () => {
      const goal = (await client.goals(record.id, null)).selected;
      showGoal(goal);
      return { revision: goal.revision, value: goal.data };
    }, validate: validGoal, normalize, followSaved: true,
  });
  const ready = !draft.readOnly && !draft.unsettled && draft.phase !== 'conflict';
  const props = { t, scope, id: record.id, client, draft, ready, panel, reload };
  return <>
    {step === 'direction' && <section className="v-card grid gap-4">
      <h2 className="text-lg font-semibold">{t('Goal details')}</h2>
      <DirectionFields value={draft.value} t={t} client={client} scope={scope} catalogue={catalogue} ready={ready} readOnly={draft.readOnly}
        onChange={next => draft.setValue(current => ({ ...current, ...next }))} />
      {mentoring && <MentoringAction client={client} id={record.id} revision={draft.saved.revision} ready={ready} t={t} />}
    </section>}
    {step === 'evidence' && <CareerEvidence {...props} />}
    {step === 'portfolio' && <CareerPortfolio {...props} locale={locale} />}
    <DraftStatus draft={draft} t={t} />
  </>;
}

function MentoringAction({ client, id, revision, ready, t }) {
  const writeStatus = useContext(WorkspaceWriteContext);
  const navigate = useNavigate();
  const action = useCareerAction();
  const active = useRef(null);
  useEffect(() => () => active.current?.abort(), []);
  function open() {
    if (!ready || !workspaceWriteAllowed(writeStatus)) return;
    return action.run(JSON.stringify([id, revision]), async commandId => {
      const controller = new AbortController();
      active.current = controller;
      try {
        const conversation = await client.openMentoring(id, { commandId, expectedRevision: revision }, controller.signal);
        if (!controller.signal.aborted) navigate(guidePath({ id: conversation }));
      } finally { active.current = null; }
    });
  }
  return <div className="grid justify-items-start gap-2">
    <ProductAction busy={action.pending} disabled={!ready} onClick={open}>{t('Ask about this goal')}</ProductAction>
    {action.notice && <p role="alert">{t(action.notice)}</p>}
  </div>;
}

function SelfReview({ id, client, saved, t, locale, scope, versions }) {
  const cache = useQueryClient();
  const controller = useRef(null);
  const saving = useRef(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);
  const [open, setOpen] = useState(false);
  const historyId = useId();
  useEffect(() => {
    const active = new AbortController();
    controller.current = active;
    return () => active.abort();
  }, []);

  // Career and Growth can both open this goal. Keep their confirmed draft
  // current without remounting the editor or discarding a newer local edit.
  function updateReview(change) {
    cache.setQueriesData({ queryKey: scope }, page => {
      if (page?.step !== 'review' || page.goals?.selected?.id !== id) return;
      const next = change(page.panel.draft);
      if (next) return { ...page, panel: { draft: next } };
    });
  }
  // Account changes also return 409. Only a confirmed draft revision conflict
  // permits reading a newer revision in the current editor.
  const revisionConflict = failure => failure?.status === 409 && failure.code === 'revision_conflict';
  async function trackDraftAccess(request, write = false) {
    try { return await request; }
    catch (failure) {
      // A revoked draft also invalidates its private copies. Preserve the local
      // edit and let the normal draft hook handle retries and edit conflicts.
      if (versions && !controller.current?.signal.aborted && careerAccessLost(failure) && !(write && revisionConflict(failure))) {
        setProblem('denied');
      }
      throw failure;
    }
  }
  async function read() {
    const checked = await trackDraftAccess(client.review(id, controller.current?.signal));
    if (versions) updateReview(previous => {
      if (previous.revision > checked.revision) return;
      if (checked.canSaveVersions && previous.latestVersionRevision > (checked.latestVersionRevision ?? 0)) {
        return { ...checked, latestVersionRevision: previous.latestVersionRevision };
      }
      return checked;
    });
    return { revision: checked.revision, value: checked.body };
  }
  const draft = useServerDraft({ revision: saved.revision, value: saved.body }, {
    write: (body, commandId, expectedRevision) => trackDraftAccess(client.saveReview({ commandId, goalId: id, expectedRevision, body }), true),
    read, followSaved: true,
  });
  const history = useInfiniteQuery({
    queryKey: [...scope, 'review-versions', id, saved.latestVersionRevision],
    initialPageParam: null,
    queryFn: async ({ pageParam, signal }) => {
      const page = await client.reviewVersions(id, pageParam, signal);
      if (pageParam === null && (page.items[0]?.revision ?? 0) < (saved.latestVersionRevision ?? 0)) {
        throw Error('The saved versions could not be confirmed.');
      }
      return page;
    },
    getNextPageParam: page => page.next ?? undefined,
    enabled: versions && open && !draft.readOnly && problem !== 'denied',
    gcTime: 0, retry: false,
  });
  // A failed retry can replace an access error while keeping its cached pages.
  // Show them again only after a successful read.
  const unavailable = draft.readOnly || problem === 'denied' || history.isError;
  const entries = unavailable ? [] : history.data?.pages.flatMap(page => page.items) ?? [];
  const latest = Math.max(saved.latestVersionRevision ?? 0, entries[0]?.revision ?? 0);
  const current = !draft.unsettled && draft.phase !== 'conflict' && draft.phase !== 'rejected' && draft.saved.revision > 0;
  const canSave = versions && current && !draft.readOnly && !unavailable && draft.saved.revision > latest && !!draft.value.trim();

  async function saveVersion() {
    if (!canSave || saving.current) return;
    const expectedRevision = draft.saved.revision;
    const signal = controller.current.signal;
    saving.current = true;
    setBusy(true);
    setProblem(null);
    try {
      const receipt = await client.saveReviewVersion(id, expectedRevision, signal);
      updateReview(previous => previous.canSaveVersions && previous.revision >= receipt.revision &&
        receipt.revision > (previous.latestVersionRevision ?? 0) && { ...previous, latestVersionRevision: receipt.revision });
    } catch (failure) {
      if (signal.aborted) return;
      let result = careerAccessLost(failure) ? 'denied' : 'retry';
      if (revisionConflict(failure)) {
        // followSaved adopts this only while the editor is still clean.
        try { await read(); result = 'conflict'; }
        catch (error) { result = careerAccessLost(error) ? 'denied' : 'retry'; }
      }
      if (!signal.aborted) {
        setProblem(previous => previous === 'denied' ? previous : result);
      }
    } finally {
      saving.current = false;
      if (!signal.aborted) setBusy(false);
    }
  }
  const when = new Intl.DateTimeFormat(dateLocale(locale), { dateStyle: 'medium', timeStyle: 'short' });
  return <section className="v-card grid gap-4" aria-label={t('Private self-review')}>
    <h2 className="text-lg font-semibold">{t('Private self-review')}</h2>
    <p className="v-muted">{t(versions ? 'Your reflection saves automatically. Choose Save version to keep a private copy.'
      : 'Use this private reflection to record what you learned and what to improve.')}</p>
    <label className="grid gap-1 text-sm font-medium">{t('Your reflection')}
      <textarea className="v-field" rows={7} maxLength={3000} value={draft.value} readOnly={draft.readOnly}
        onChange={event => draft.setValue(event.target.value)} />
    </label>
    <DraftStatus draft={draft} t={t} autoSaveOnly={versions} />
    {versions && <>
      <div className="flex flex-wrap items-center gap-2">
        <ProductAction variant="quiet" disabled={!canSave} busy={busy} onClick={saveVersion}>{t('Save version')}</ProductAction>
        <ProductAction variant="quiet" aria-expanded={open} aria-controls={historyId} disabled={!open && (draft.readOnly || problem === 'denied')}
          onClick={() => setOpen(value => !value)}>{t('Saved versions')}</ProductAction>
        {current && !unavailable && latest === draft.saved.revision && !problem && <p role="status" className="v-muted text-sm">{t('Version saved.')}</p>}
      </div>
      {problem && <p role="alert">{t(problem === 'conflict' ? 'Your reflection changed on another device. Check it before saving a version.'
        : problem === 'denied' ? 'Saved versions are unavailable.' : 'The version could not be confirmed. Choose Save version to try again.')}</p>}
      <section id={historyId} hidden={!open} aria-label={t('Saved versions')}>
        {open && <div className="grid gap-3">
          {history.isPending && !unavailable && <p role="status">{t('Loading saved versions…')}</p>}
          {entries.length > 0 && <ol className="grid gap-3">{entries.map(item => <li key={item.revision}>
            <details className="v-card">
              <summary className="cursor-pointer font-medium">{t('Revision {number}', { number: item.revision })} ·{' '}
                <time dateTime={item.savedAt}>{when.format(new Date(item.savedAt))}</time>
              </summary>
              <p className="mt-3 whitespace-pre-wrap break-words" dir="auto">{item.body}</p>
            </details>
          </li>)}</ol>}
          {history.isSuccess && !entries.length && !unavailable && <p className="v-muted">{t('No versions saved yet.')}</p>}
          {history.isError && <p role="alert">{t('Saved versions are unavailable.')}</p>}
          {(history.hasNextPage || history.isError) && <ProductAction className="justify-self-start" variant="quiet"
            disabled={draft.readOnly || problem === 'denied'} busy={history.isFetching}
            onClick={() => history.hasNextPage && !unavailable ? history.fetchNextPage({ cancelRefetch: false }) : history.refetch()}>
            {t(history.isError ? 'Try again' : 'Older versions')}
          </ProductAction>}
        </div>}
      </section>
    </>}
  </section>;
}
