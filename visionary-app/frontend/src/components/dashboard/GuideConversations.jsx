import { lazy, Suspense, useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { onlineManager, useIsRestoring, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { exampleContent, exampleSettings } from '@/lib/chapterExamples';
import { takeQuestion } from '@/lib/lessonQuestion';
import { Archive, ArrowLeft, Blocks, BookOpen, ChevronDown, ClipboardCheck, History, Info, LibraryBig, MessageSquareText, Search, SquarePen, Target, VolumeX } from 'lucide-react';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { connectedSurfaceCopy } from '@/lib/connectedSurfaceCopy';
import { dateLocale } from '@/lib/datetime';
import { guideContinuityCopy, privateDraftNotice } from '@/lib/guideContinuityCopy';
import { aiTransparencyCopy } from '@/lib/aiTransparencyCopy';
import { guideAccessLost, guideClient, guideConversationKey, guideHistoryFilters, guideHistoryKey, guidePath, guideSearch,
  guideSelection, resolvedGuideSelection } from '@/services/guideClient';
import { useGuideReadingPosition, useSaveGuideView } from '@/hooks/useGuideView';
import GuideDraftComposer from '@/components/dashboard/GuideDraftComposer';
import { firstQuestion, questionAttempt } from '@/lib/firstQuestion';
import { lessonNotebook } from '@/lib/privateLessonNotes';
import GuideLanding from '@/components/dashboard/GuideLanding';
import LiveVoiceControls from '@/components/dashboard/LiveVoiceControls';
import GuideClipComposer from '@/components/dashboard/GuideClipComposer';
import GuideConversationTitle from '@/components/dashboard/GuideConversationTitle';
import GuideMark from '@/components/dashboard/GuideMark';
import ReplyFeedback from '@/components/dashboard/ReplyFeedback';
import TutorScene from '@/components/dashboard/TutorScene';
import ProductAction from '@/components/ui/ProductAction';
import ProductPanel from '@/components/ui/ProductPanel';
import { homeCopy } from '@/lib/homeCopy';
import { workspaceText } from '@/lib/workspaceStrings';
import { SearchField, StateMessage, WorkspaceSkeleton } from '@/components/ui/WorkspaceFeedback';
import RequestReference from '@/components/ui/RequestReference';
import './ask-room.css';
import { privateRead } from '@/lib/privateRead';
const currentAccount = () => firebaseAuth.currentProfile()?.id;
const PrivateLessonAsk = import.meta.env.DEV ? lazy(() => import('./PrivateLessonAsk')) : null;
const subscribeOnline = callback => onlineManager.subscribe(callback);
const isOnline = () => onlineManager.isOnline();
const onlineOnServer = () => true;
const readPolicy = { retry: false, staleTime: 0, gcTime: 0, refetchOnWindowFocus: 'always', refetchOnReconnect: 'always' };
const contextGlyphs = { lesson: BookOpen, curriculum: LibraryBig, classwork: ClipboardCheck, career: Target };

function HistoryGlyph({ kind }) {
  const Icon = contextGlyphs[kind] || MessageSquareText;
  return <span className="guide-history-glyph" data-kind={kind} aria-hidden="true"><Icon size={18} strokeWidth={1.7} /></span>;
}

const filterLabel = { all: 'All topics', general: 'General', lesson: 'Lesson', curriculum: 'Curriculum', classwork: 'Classwork', career: 'Career' };

function GuideAttachment({ attachment, modelView, changeModel, ready, locale, t }) {
  if (!attachment) return null;
  if (attachment.kind === 'equation') return <p className="my-2 whitespace-pre-wrap font-mono">{attachment.text}</p>;
  if (attachment.kind === 'code') return <div className="mt-2 min-w-0 rounded-lg border border-[var(--v-line)]">
    <p className="v-muted px-3 pt-2 text-xs">{attachment.language}</p>
    <pre className="max-w-full overflow-x-auto p-3 text-sm" tabIndex={0} aria-label={t('Code example')}>
      <code>{attachment.text}</code>
    </pre>
  </div>;
  const open = modelView?.mode === 'model';
  const { scene } = attachment;
  return <div className="mt-2">
    <ProductAction variant="quiet" aria-expanded={open} disabled={!ready} onClick={() => changeModel({ mode: open ? 'text' : 'model' })}>
      {t(open ? 'Hide 3D model' : 'Open 3D model')}
    </ProductAction>
    {open ? <TutorScene scene={scene} camera={modelView.camera} hotspot={modelView.hotspot} disabled={!ready}
      onChange={changeModel} locale={locale} t={connectedSurfaceCopy(locale)} />
      : <p className="v-muted mt-1 text-sm">{scene.description}</p>}
  </div>;
}

function GuideReply({ turn, modelView, changeModel, ready, locale, t }) {
  if (!turn.cards) return <p className="guide-reply-text whitespace-pre-wrap [overflow-wrap:anywhere]">{turn.text}</p>;
  return <div className="guide-reply grid min-w-0 gap-3">
    <ol className="guide-reply-cards grid gap-3">
      {turn.cards.map((card, cardIndex) => {
        const saved = modelView?.runId === turn.runId && modelView.cardIndex === cardIndex ? modelView : null;
        const change = patch => changeModel({ runId: turn.runId, cardIndex, mode: 'model', camera: null, hotspot: null, ...saved, ...patch });
        return <li key={cardIndex} className="min-w-0 [overflow-wrap:anywhere]">
          <p className="font-semibold">{card.title}</p>
          <p className="mt-1 whitespace-pre-wrap">{card.text}</p>
          <GuideAttachment attachment={card.attachment} modelView={saved} changeModel={change} ready={ready} locale={locale} t={t} />
        </li>;
      })}
    </ol>
    {turn.sources.length > 0 && <div className="guide-reply-sources grid gap-2">
      <p className="text-sm font-medium">{t('Sources')}</p>
      <ul className="grid gap-2">
        {turn.sources.map(source => <li key={source.id} className="min-w-0">
          <a className="underline [overflow-wrap:anywhere]" href={source.url} target="_blank" rel="noopener noreferrer">
            {source.title}
          </a>
        </li>)}
      </ul>
    </div>}
  </div>;
}

function GuideHistoryFilters({ scope, ready, t, apply }) {
  const [q, setQuery] = useState(scope.q);
  const [filter, setFilter] = useState(scope.filter);
  const queryId = useId();
  const filterId = useId();
  const restoring = useIsRestoring();
  const active = Boolean(scope.q || scope.filter !== 'all');
  return <details className="v-ask-filters" open={active}>
    <summary>
      <Search size={16} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
      {t('Search conversations')}
      <ChevronDown size={16} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
    </summary>
    <form className="guide-history-form" role="search" aria-label={t('Search conversations')} onSubmit={event => {
      event.preventDefault();
      if (ready) apply({ q: guideSearch(q), filter });
    }}>
      <div>
        <label id={queryId + '-label'} htmlFor={queryId}>{t('Title contains')}</label>
        <SearchField value={q} onValueChange={setQuery} label={t('Search by title')} clearLabel={t('Clear search')}
          inputProps={{ id: queryId, 'aria-labelledby': queryId + '-label', maxLength: 120, readOnly: restoring }} />
      </div>
      <div>
        <label htmlFor={filterId}>{t('Topic')}</label>
        <select id={filterId} className="v-field" value={filter} disabled={restoring} onChange={event => setFilter(event.target.value)}>
          {guideHistoryFilters.map(item => <option key={item} value={item}>{t(filterLabel[item])}</option>)}
        </select>
      </div>
      <div className="v-ask-actions">
        <ProductAction type="submit" disabled={!ready}>{t('Apply filters')}</ProductAction>
        {active && <ProductAction variant="quiet" disabled={!ready} onClick={() => apply({ q: '', filter: 'all' })}>
          {t('Clear filters')}
        </ProductAction>}
      </div>
    </form>
  </details>;
}

export default function GuideConversations({ uid, workspaceId, locale, privateRole, linkedExample, attachmentLabel, example, contextCandidate, contextBlocked, renderContext, unavailableCopy, returnState }) {
  const [params] = useSearchParams();
  const online = useSyncExternalStore(subscribeOnline, isOnline, onlineOnServer);
  const requested = guideSelection(params);
  const source = useMemo(() => guideClient(uid, workspaceId, currentAccount), [uid, workspaceId]);
  const historyKey = guideHistoryKey(uid, workspaceId, requested);
  const history = useQuery({ ...readPolicy, queryKey: historyKey, refetchInterval: 30000,
    queryFn: privateRead(guideAccessLost, ({ signal }) => source.list(requested, signal), ['account', uid, 'guide-conversation', workspaceId]) });
  const scope = resolvedGuideSelection(requested, guideAccessLost(history.error) ? null : history.data);
  const { id } = scope;
  const key = useMemo(() => guideConversationKey(uid, workspaceId, id, scope.before), [uid, workspaceId, id, scope.before]);
  const conversation = useQuery({ ...readPolicy, queryKey: key, queryFn: privateRead(guideAccessLost, ({ signal }) => source.detail(id, signal, scope.before)),
    enabled: Boolean(id), refetchInterval: query =>
      ['pending', 'running'].includes(query.state.data?.run?.status) ||
      ['queued', 'running'].includes(query.state.data?.voiceClips?.clip?.status) ? 2500 : 30000 });
  const cache = useQueryClient();
  const copyToGuide = useCallback(title => {
    const save = lessonNotebook(title);
    return async (exchange, authorized, signal) => {
      const savedId = await save(source, exchange, authorized, signal);
      void cache.invalidateQueries({ queryKey: ['account', uid, 'guide-history', workspaceId] });
      void cache.invalidateQueries({ queryKey: ['account', uid, 'continuity-next', workspaceId] });
      return savedId;
    };
  }, [cache, source, uid, workspaceId]);
  // Action confirmations read outside React Query. A denial invalidates every page of this thread.
  const confirmations = useMemo(() => new WeakMap(), []);
  const client = useMemo(() => ({
    ...source,
    async detail(threadId, signal, before) {
      const thread = guideConversationKey(uid, workspaceId, threadId);
      const queryKey = guideConversationKey(uid, workspaceId, threadId, before);
      const start = cache.getQueryState(queryKey);
      // Actions share a page but may overlap. Only the last one started can
      // confirm this snapshot, regardless of which response arrives first.
      const action = {};
      if (start) confirmations.set(start, action);
      const read = privateRead(guideAccessLost, () => source.detail(threadId, signal, before), thread);
      action.latest = await read({ client: cache, queryKey, signal });
      return action.latest;
    },
  }), [cache, confirmations, source, uid, workspaceId]);
  const nav = useNavigate();
  const t = guideContinuityCopy(locale);
  const aiT = aiTransparencyCopy(locale);
  const [question, setQuestion] = useState('');
  const [attachedExample, setAttachedExample] = useState(null);
  const hasDraft = Boolean(question.trim() || attachedExample);
  const [browsing, setBrowsing] = useState(false);
  const [excludedLesson, setExcludedLesson] = useState(null);
  const includeLesson = !contextCandidate || contextCandidate.id !== excludedLesson;
  const [starting, setStarting] = useState(false);
  const [startFailed, setStartFailed] = useState(null);
  const focusDraft = useRef(null);
  const creation = useRef(null);
  const createAbort = useRef(null);
  const ready = history.isSuccess && !history.isPaused && online;
  const disabled = history.error?.code === 'guide_disabled';
  const liveList = guideAccessLost(history.error) ? null : history.data;
  const conversationDenied = guideAccessLost(conversation.error) || (conversation.isSuccess && conversation.data === null);
  const detail = history.data === null || conversationDenied || guideAccessLost(history.error) ? null : conversation.data;
  const [draftPending, setDraftPending] = useState(false);
  const [searchView, setSearchView] = useState(null);
  const reading = useGuideReadingPosition(scope, liveList?.view?.position, Boolean(liveList), Boolean(detail));
  const view = useSaveGuideView(client, liveList?.view, searchView ?? reading.position, ready && !scope.resume &&
    !params.has('rehearsal') && (Boolean(searchView) || !history.isFetching && !scope.learning && !params.has('curriculum') &&
      (!id || Boolean(detail) && conversation.isSuccess && !conversation.isPaused)));
  const date = new Intl.DateTimeFormat(dateLocale(locale), { dateStyle: 'medium', timeStyle: 'short' });
  useEffect(() => () => createAbort.current?.abort(), []);
  const resolvedPath = guidePath(scope);
  // Pin the initial empty composer before a private save can refresh the
  // list. Auto-resuming the new first item would hide an unsaved question.
  const pinComposer = import.meta.env.DEV && privateRole && locale === 'en' && ready && !params.size &&
    liveList?.items.length === 0 && liveList.capabilities.some(entry =>
      entry.capability === 'ask' && ['awaiting_model_runtime', 'degraded'].includes(entry.state));
  useEffect(() => {
    // Opening history on a new account must enable filters even before its first saved view.
    if (!requested.resume || !liveList || (!pinComposer && !browsing && !id && !liveList.view?.revision)) return;
    const next = guideSelection(new URLSearchParams(resolvedPath.split('?')[1]));
    cache.setQueryData(guideHistoryKey(uid, workspaceId, next), liveList);
    nav(resolvedPath, { replace: true });
  }, [browsing, cache, id, liveList, nav, pinComposer, requested.resume, resolvedPath, uid, workspaceId]);
  useEffect(() => {
    if (!view.settled || !searchView) return;
    const { q, filter, archived } = searchView;
    nav(guidePath({ search: Boolean(q), filter, archived }));
    void cache.invalidateQueries({ queryKey: ['account', uid, 'guide-history', workspaceId] });
    setSearchView(null);
  }, [cache, nav, searchView, uid, view.settled, workspaceId]);
  const onRead = useCallback(async latest => {
    const state = cache.getQueryState(key);
    if (guideAccessLost(state?.error)) throw state.error;
    // Transcript access can change without a draft or title revision. Never
    // cancel a newer refresh or replace a page that changed during this read.
    if (!state?.data || state.fetchStatus !== 'idle' || !latest || confirmations.get(state)?.latest !== latest)
      throw new Error('Conversation unavailable.');
    confirmations.delete(state);
    const present = state.data;
    if ((!present?.conversation.archivedAt || latest.conversation.archivedAt) &&
        (present?.conversation.titleRevision ?? 0) <= (latest.conversation.titleRevision ?? 0) &&
        (present?.draft?.revision ?? 0) <= (latest.draft?.revision ?? 0)) cache.setQueryData(key, latest);
    void cache.invalidateQueries({ queryKey: ['account', uid, 'guide-history', workspaceId] });
    void cache.invalidateQueries({ queryKey: ['account', uid, 'continuity-next', workspaceId] });
    return cache.getQueryData(key);
  }, [cache, confirmations, key, uid, workspaceId]);

  // Opening a saved thread should preserve its reading position. Only a
  // deliberate new question moves focus into the editor.
  useEffect(() => {
    if (!id || focusDraft.current !== id || !detail) return;
    const field = document.getElementById('guide-account-draft');
    if (field) {
      focusDraft.current = null;
      field.focus();
    }
  }, [id, detail]);

  const canStart = ready && !draftPending && !(contextBlocked && (scope.learning || !id));
  const lessonKey = useLocation().state?.lessonKey;
  useEffect(() => {
    const node = contextCandidate?.kind === 'curriculum' ? contextCandidate.id : example?.localSubject;
    if (!canStart || id || hasDraft || !includeLesson || !node) return;
    const draft = takeQuestion(lessonKey, uid, workspaceId, node);
    if (!draft) return;
    setQuestion(draft.text);
    if (draft.attach && example) {
      const { model, language = locale } = example;
      const content = exampleContent(model, language);
      const setting = exampleSettings(model, example.setting);
      setAttachedExample({ model, setting, language, suggestion: null,
        line: content.name + ' · ' + content.input + ' ' + content.settings[setting] + ' → ' + content.results[setting] });
    }
  }, [canStart, id, hasDraft, includeLesson, contextCandidate, lessonKey, uid, workspaceId, example, locale]);
  async function start(initialText = '', send = false) {
    if (!canStart || createAbort.current) return;
    const controller = new AbortController();
    createAbort.current = controller;
    const context = (scope.learning || !id) && includeLesson ? contextCandidate : null;
    const prompt = typeof initialText === 'string' ? initialText.trim() : '';
    const attempt = questionAttempt(creation.current, prompt, send, context);
    creation.current = attempt;
    setStartFailed(null);
    setStarting(true);
    try {
      if (!attempt.created) {
        await client.create({ commandId: attempt.commandId, conversationId: attempt.conversationId, context: attempt.context }, controller.signal);
        attempt.created = true;
      }
      // A new conversation starts empty. Never rebase a retry onto a later edit or deletion.
      if (attempt.text && !attempt.revision) {
        attempt.draftCommandId ??= crypto.randomUUID();
        const receipt = await client.save(attempt.conversationId, {
          commandId: attempt.draftCommandId, expectedRevision: 0, text: attempt.text,
          selectionStart: attempt.text.length, selectionEnd: attempt.text.length, scrollTop: 0,
        }, controller.signal);
        attempt.revision = receipt.revision;
      }
      const latest = await client.detail(attempt.conversationId, controller.signal);
      const created = await firstQuestion(client, attempt, latest, controller.signal);
      await cache.invalidateQueries({ queryKey: ['account', uid, 'guide-history', workspaceId] });
      controller.signal.throwIfAborted();
      cache.setQueryData(guideConversationKey(uid, workspaceId, attempt.conversationId), created);
      creation.current = null;
      setQuestion('');
      setAttachedExample(null);
      setBrowsing(false);
      focusDraft.current = send ? null : attempt.conversationId;
      nav(guidePath({ id: attempt.conversationId }), {
        state: returnState?.(attempt.conversationId, created.context),
      });
    } catch (error) {
      if (controller.signal.aborted) return;
      if (!attempt.created && [400, 401, 403, 404, 409].includes(error?.status)) creation.current = null;
      setStartFailed({ requestId: error?.requestId, send, text: prompt });
    } finally {
      if (createAbort.current === controller) createAbort.current = null;
      if (!controller.signal.aborted) setStarting(false);
    }
  }

  const ask = liveList?.capabilities.find(item => item.capability === 'ask');
  const repliesUnavailable = ask?.state !== 'ready';
  const voiceUnavailable = liveList?.capabilities.find(item => item.capability === 'voice')?.state !== 'ready';
  const viewReady = ready && conversation.isSuccess && !conversation.isPaused;
  const historical = detail?.context?.historical || detail?.context?.kind === 'career' && detail.context.state === 'unavailable';
  const clipProps = detail?.voiceClips ? { detail, client, locale, ready: viewReady, onRead, draftPending } : null;
  const readOnly = detail?.conversation.archivedAt || historical || scope.before;
  // A saved clip does not imply a live speech adapter or a running Ask worker.
  const liveVoice = !repliesUnavailable && !voiceUnavailable;
  const draftNotice = liveList && ready && repliesUnavailable && privateDraftNotice(t, !liveVoice);
  const availability = liveList && ready && !readOnly && !liveVoice &&
    <div className="guide-account-summary v-ask-availability" data-voice-only={!repliesUnavailable || undefined}>
      {repliesUnavailable ? <p role="status">
        <Info size={17} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
        {draftNotice}
      </p> : <p>
        <VolumeX size={16} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
        {t('Text mode · Live voice unavailable')}
      </p>}
    </div>;
  const blank = useRef(null);
  const blankTitle = useId();
  const startLabel = t('New draft');
  const shortDate = new Intl.DateTimeFormat(dateLocale(locale), { dateStyle: 'medium' });
  // A repeated lesson title on the same day needs the time to distinguish chats.
  const historyDayKey = item => item.title + '\n' + shortDate.format(new Date(item.updatedAt));
  const historyCounts = new Map();
  for (const item of liveList?.items ?? []) {
    if (!item.title) continue;
    const key = historyDayKey(item);
    historyCounts.set(key, (historyCounts.get(key) ?? 0) + 1);
  }
  const titleControl = detail && <GuideConversationTitle key={id} conversation={detail.conversation} client={client}
    before={scope.before} onRead={onRead} editable={!detail.conversation.archivedAt && !historical} ready={viewReady} t={t} />;
  const canFilter = Boolean(liveList?.items.length || scope.after || scope.q || scope.filter !== 'all');
  const hasHistory = canFilter || scope.archived;
  const historyDenied = guideAccessLost(history.error);
  // Keep an in-progress draft mounted through a reconnect. On first open,
  // only show the composer if the workspace can actually accept a question.
  const showConversation = Boolean(ready || liveList || detail || hasDraft || starting || startFailed);
  const showHistory = Boolean(liveList && browsing);
  const historyAction = t(showHistory ? 'Back to drafts' : 'Drafts');
  const askView = !id ? 'start' : detail?.turns?.length ? 'thread' : 'compose';
  // A verified link can select an example. Draft text and history stay separate.
  const privateLesson = import.meta.env.DEV && privateRole && locale === 'en' && canStart &&
    liveList && ['awaiting_model_runtime', 'degraded'].includes(ask?.state) &&
    !readOnly && !browsing && !starting && !startFailed && !attachedExample &&
    !scope.archived && !scope.search && !scope.after && scope.filter === 'all';
  const offerLesson = privateLesson && !id &&
    (linkedExample ? includeLesson && !hasDraft && !lessonKey && example?.model === linkedExample :
      (!params.size || (params.size === 1 && params.get('history') === '1')) && !(contextCandidate && includeLesson));
  // contextCandidate describes the latest Learn position, which may belong
  // to an unrelated lesson. Only the opened thread's own context applies.
  const reopenLesson = privateLesson && id && viewReady && detail?.draft?.text && !detail.run &&
    !detail.turns.length && !detail.context && !contextBlocked && !scope.learning &&
    params.size === 1 && params.get('conversation') === id;
  return <>
    <header className="v-ask-header" data-list={hasHistory || undefined}>
      <div className="v-ask-heading">
        <h1 className="v-title">{t('Question drafts')}</h1>
      </div>
      <div className="v-ask-tool-actions">
        {liveList && <ProductAction variant="quiet" className="ask-history-button" aria-label={historyAction} disabled={starting}
          aria-controls="ask-conversations" aria-expanded={showHistory} title={historyAction}
          onClick={() => setBrowsing(!browsing)}>
          {showHistory ? <ArrowLeft size={20} aria-hidden="true" /> : <History size={20} aria-hidden="true" />}
          <span>{historyAction}</span>
        </ProductAction>}
        {!id && canStart && !hasDraft && <ProductAction variant="quiet" className="v-ask-fresh"
          onClick={() => blank.current?.showModal()} aria-haspopup="dialog" title={startLabel} aria-label={startLabel} busy={starting}>
          <SquarePen size={20} strokeWidth={1.75} aria-hidden="true" />
        </ProductAction>}
        {id && ready && <ProductAction variant="quiet" className="v-ask-fresh" to={guidePath()}
          onClick={() => { setBrowsing(false); setExcludedLesson(contextCandidate?.id ?? null); }}
          title={startLabel} aria-label={startLabel} disabled={!canStart || starting}>
          <SquarePen size={20} strokeWidth={1.75} aria-hidden="true" />
        </ProductAction>}
        <ProductAction className="v-companion-tool" variant="quiet" to="/dashboard/build">
          <Blocks size={18} aria-hidden="true" />{connectedSurfaceCopy(locale)('Build')}
        </ProductAction>
      </div>
    </header>
    {!id && <dialog className="ask-blank-draft" ref={blank} aria-labelledby={blankTitle} aria-describedby={blankTitle + '-detail'}>
      <h2 id={blankTitle}>{t('Create a blank draft?')}</h2>
      <p id={blankTitle + '-detail'}>{t('This adds an empty draft to your conversations. You can write your question later.')}</p>
      <div>
        <ProductAction variant="quiet" autoFocus onClick={() => blank.current.close()}>{t('Cancel')}</ProductAction>
        <ProductAction variant="primary" disabled={!canStart || starting || hasDraft} onClick={() => {
          blank.current.close();
          void start();
        }}>{t('Create draft')}</ProductAction>
      </div>
    </dialog>}
    {!showConversation && <div className="ask-opening">
      {online && history.isPending && !history.isPaused
        ? <WorkspaceSkeleton label={t('Opening your conversations…')} variant="editor" />
        : <StateMessage tone={disabled || historyDenied ? 'blocked' : online ? 'error' : 'offline'} icon={MessageSquareText}
          title={disabled ? unavailableCopy : t(historyDenied ? 'You can’t open conversations in this workspace.'
            : !online ? 'Reconnect to save or refresh your conversations.' : 'Your conversations could not be checked.')}
          supplement={<RequestReference id={history.error?.requestId} locale={locale} />}>
          {!disabled && !historyDenied && online &&
            <ProductAction busy={history.isFetching} variant="primary" onClick={() => history.refetch()}>{t('Try again')}</ProductAction>}
          <ProductAction variant={disabled || historyDenied ? 'primary' : 'quiet'} to="/dashboard/workspaces">{homeCopy(locale)('Choose a workspace')}</ProductAction>
          <ProductAction variant="quiet" to="/dashboard/support">{workspaceText(locale, 'support')}</ProductAction>
        </StateMessage>}
    </div>}
    {showConversation && !ready && <div className="v-product-notice v-ask-service" role="status">
      <Info size={18} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
      <span>{disabled ? unavailableCopy : historyDenied ? t('You can’t open conversations in this workspace.') : t(!online ? 'Reconnect to save or refresh your conversations.'
        : 'Your conversations could not be checked.')}</span>
      {!disabled && history.isError && <RequestReference id={history.error?.requestId} locale={locale} />}
      {!disabled && online && (history.isError || history.isPaused) && <ProductAction variant="quiet" onClick={() => history.refetch()}>{t('Try again')}</ProductAction>}
    </div>}
    {showConversation && <div className="v-ask-layout" data-history={hasHistory || showHistory || undefined} data-browsing={showHistory || undefined} data-view={askView}>
      <div className="guide-account-thread">
        {startFailed && id && <div className="v-ask-warning" role="alert">
          <p>{t('The conversation could not be opened. Try again to confirm it.')}</p>
          <RequestReference id={startFailed.requestId} locale={locale} />
        </div>}
        {!id && renderContext(undefined, canStart, contextCandidate && canStart &&
          <span className="ask-context-choice">
            <input type="checkbox" checked={includeLesson} disabled={starting}
              aria-labelledby="guide-choice-label guide-context-title"
              onChange={e => {
                setStartFailed(null);
                if (attachedExample?.suggestion === question) setQuestion('');
                setAttachedExample(null);
                setExcludedLesson(e.target.checked ? null : contextCandidate.id);
              }} />
            <span className="sr-only" id="guide-choice-label">{attachmentLabel || t('Use this lesson')}</span>
          </span>, includeLesson)}
        {offerLesson && <Suspense fallback={null}>
          <PrivateLessonAsk key={linkedExample || 'fresh'} uid={uid} role={privateRole} linkedExample={linkedExample}
            copyToGuide={copyToGuide} allowOpen={!hasDraft} />
        </Suspense>}
        {!id && <GuideLanding example={includeLesson && canStart ? example : null}
          reading={attachedExample} setReading={value => { setStartFailed(null); setAttachedExample(value); }}
          text={question} setText={value => { setStartFailed(null); setQuestion(value); }}
          draftNotice={offerLesson ? 'Saved drafts stay private and do not receive replies.' : canStart && draftNotice}
          availability={canStart && !repliesUnavailable && availability}
          ready={ready} blocked={!canStart} starting={starting} startFailed={startFailed}
          canStartVoice={canStart && !readOnly && liveVoice}
          canSend={!repliesUnavailable && !readOnly} onStart={(text, send) => { void start(text, send); }} locale={locale} t={t} />}
        {id && !detail && ready && <ProductPanel className="guide-thread-unavailable" role="status">
          {conversationDenied || conversation.isError || conversation.isPaused
            ? <p>{t(conversationDenied ? 'This conversation is unavailable.' : 'The conversation could not be opened. Try again to confirm it.')}</p>
            : <WorkspaceSkeleton label={t('Opening this conversation…')} />}
          {conversationDenied && <ProductAction to={guidePath()}>{t('Open recent conversations')}</ProductAction>}
          {conversation.isError && !conversationDenied && <RequestReference id={conversation.error?.requestId} locale={locale} />}
          {conversation.isError && !conversationDenied && <ProductAction onClick={() => conversation.refetch()}>{t('Try again')}</ProductAction>}
        </ProductPanel>}
        {detail && <>
          {detail.conversation.title && detail.conversation.title !== detail.context?.title &&
            <h2 className="v-ask-topic guide-thread-title">{detail.conversation.title}</h2>}
          {renderContext(detail.context)}
          {reopenLesson && <Suspense fallback={null}>
            <PrivateLessonAsk key={id + '-' + detail.draft.revision} uid={uid} role={privateRole}
              savedTitle={detail.conversation.title} savedText={detail.draft.text} copyToGuide={copyToGuide} allowOpen />
          </Suspense>}
          {conversation.isError && online && <div className="v-ask-warning" role="alert">
            <p>{t('The conversation could not be opened. Try again to confirm it.')}</p>
            <RequestReference id={conversation.error?.requestId} locale={locale} />
            <ProductAction onClick={() => conversation.refetch()}>{t('Try again')}</ProductAction>
          </div>}
          {!readOnly &&
            <LiveVoiceControls key={'guide-' + id} uid={uid} workspaceId={workspaceId} sessionId={'guide-' + id}
              available={liveVoice}
              locale={locale} enabled={viewReady} clipProps={clipProps} onTurn={() => { void conversation.refetch(); }} />}
          {!scope.before && clipProps && (detail.conversation.archivedAt || historical) && detail.voiceClips.clip &&
            <GuideClipComposer key={'archived-clip-' + id} {...clipProps} readOnly />}
          {['pending', 'running'].includes(detail.run?.status) && <p className="guide-run-status v-muted" role="status">
            <span className="guide-run-mark" aria-hidden="true"><GuideMark size={18} /></span>
            <span>{t(detail.run.cancelling ? 'Cancelling the reply…' : 'Preparing a reply…')}</span>
          </p>}
          {detail.run?.status === 'failed' && <p className="v-muted" role="status">{t('The last reply could not be completed.')}</p>}
          {detail.run?.status === 'cancelled' && <p className="v-muted" role="status">{t('Reply cancelled. Your draft is saved.')}</p>}
          {detail.turns.length > 0 && <ol {...reading.thread} className="guide-thread-turns" tabIndex={0} aria-label={t('Question drafts')}>
            {detail.turns.map(turn => <li key={turn.sequence} data-sequence={turn.sequence} data-role={turn.role} className="guide-turn">
              <div className="guide-turn-head">
                {turn.role !== 'user' && <span className="guide-turn-mark" aria-hidden="true"><GuideMark size={20} /></span>}
                <p className="guide-turn-author">{turn.role === 'user' ? t('You') : turn.origin === 'device' ? t('Saved message') : 'Visionary'}</p>
                {turn.role !== 'user' && turn.origin !== 'device' && <span className="guide-turn-badge">{aiT('AI-generated')}</span>}
                {turn.origin === 'device' && <time dateTime={turn.createdAt} className="text-xs v-muted tabular-nums">{date.format(new Date(turn.createdAt))}</time>}
              </div>
              <div className="guide-turn-body">
                <GuideReply turn={turn} modelView={reading.modelView} changeModel={reading.changeModel} ready={viewReady} locale={locale} t={t} />
                {turn.role !== 'user' && turn.origin !== 'device' &&
                  <ReplyFeedback accountId={uid} locale={locale} surface="ask" kind="reply" />}
              </div>
            </li>)}
          </ol>}
          {(detail.before || scope.before) && <nav className="guide-thread-pages" aria-label={t('Conversation pages')}>
            {detail.before && <ProductAction variant="quiet" to={guidePath({ ...scope, id, before: detail.before })}>{t('Older messages')}</ProductAction>}
            {scope.before && <ProductAction variant="quiet" to={guidePath({ ...scope, id, before: null })}>{t('Latest messages')}</ProductAction>}
          </nav>}
          {scope.before ? <div className="guide-before-actions">{titleControl}</div> : <div className="guide-composer-dock">
            <GuideDraftComposer locale={locale} titleControl={titleControl} availability={reopenLesson ?
              <p className="v-muted">Editing this private draft won’t send a question.</p> : availability} key={id} detail={detail} client={client} ready={viewReady} onRead={onRead}
              askVersion={repliesUnavailable ? null : ask.adapterVersion} onPending={setDraftPending} t={t} />
          </div>}
        </>}
      </div>
      {liveList && <ProductPanel id="ask-conversations" as="aside" variant="plain" className="guide-account-history"
        aria-label={hasHistory ? undefined : t('Conversations')} aria-labelledby={hasHistory ? 'guide-history-title' : undefined}>
        {(hasHistory || showHistory) && <h2 id="guide-history-title" className="v-ask-history-title">
          {t(scope.archived ? 'Archived' : 'Conversations')}
        </h2>}
        {(canFilter || showHistory) && <GuideHistoryFilters key={JSON.stringify([scope.q, scope.filter])} scope={scope}
          ready={ready && !searchView && !scope.resume && !draftPending} t={t}
          apply={filters => setSearchView({ q: filters.q, filter: filters.filter, archived: scope.archived, after: null,
            conversationId: null, before: null, anchor: null, offset: 0, listScroll: 0 })} />}
        {liveList.items.length > 0 ? <ul {...reading.history} className="guide-account-history-list" tabIndex={0} aria-label={t('Conversation results')}>
          {liveList.items.map(item => <li key={item.id}>
            <ProductAction variant="quiet" disabled={starting} to={guidePath({ ...scope, id: item.id, before: null, learning: null })}
              onClick={() => setBrowsing(false)} aria-current={id === item.id ? 'page' : undefined}>
              <span className="guide-history-result">
                <HistoryGlyph kind={item.contextKind} />
                <span className="guide-history-copy">
                  <span className="guide-history-title">{item.title ?? t('Conversation from {date}', { date: date.format(new Date(item.createdAt)) })}</span>
                  {(item.title || item.contextKind) && <span className="guide-history-meta tabular-nums">
                    {item.contextKind && <span>{t(filterLabel[item.contextKind])}</span>}
                    {item.title && <time dateTime={item.updatedAt} title={date.format(new Date(item.updatedAt))}>
                      <span aria-hidden="true">{(historyCounts.get(historyDayKey(item)) > 1 ? date : shortDate).format(new Date(item.updatedAt))}</span>
                      <span className="sr-only">{date.format(new Date(item.updatedAt))}</span>
                    </time>}
                  </span>}
                </span>
              </span>
            </ProductAction>
          </li>)}
        </ul> : (hasHistory || showHistory) && <div className="guide-history-empty" role="status">
          {!(scope.q || scope.filter !== 'all') && (scope.archived
            ? <Archive size={36} strokeWidth={1.5} aria-hidden="true" />
            : <MessageSquareText size={36} strokeWidth={1.5} aria-hidden="true" />)}
          <p className="text-sm v-muted">{t(scope.q || scope.filter !== 'all'
            ? 'No conversations match these filters.' : scope.archived ? 'No archived conversations' : 'No conversations yet')}</p>
        </div>}
        <div className="guide-history-links">
          {liveList.nextCursor && <ProductAction variant="quiet" to={guidePath({ ...scope, after: liveList.nextCursor })}>
            {t('Older conversations')}
          </ProductAction>}
          {scope.after && <ProductAction variant="quiet" to={guidePath({ ...scope, after: null })}>{t('First page')}</ProductAction>}
          <ProductAction variant="quiet" to={guidePath({ ...scope, archived: !scope.archived, after: null, id: null, before: null })}>
            {!scope.archived && <Archive size={16} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />}
            {t(scope.archived ? 'Open recent conversations' : 'Open archived conversations')}
          </ProductAction>
        </div>
        {view.saved && <p className="sr-only" role="status">{t('View saved to your account')}</p>}
        {['conflict', 'retry'].includes(view.phase) && <div className="guide-history-notice" role="status">
          <p>{t(view.phase === 'conflict' ? 'Your saved view changed on another device.' : 'The view save could not be confirmed.')}</p>
          <ProductAction variant="quiet" disabled={!ready} onClick={view.retry}>{t(view.phase === 'conflict' ? 'Save this view' : 'Try again')}</ProductAction>
        </div>}
      </ProductPanel>}
    </div>}
  </>;
}
