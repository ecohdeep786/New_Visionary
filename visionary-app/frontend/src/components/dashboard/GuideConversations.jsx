import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { onlineManager, useIsRestoring, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { History, Info, Plus, VolumeX } from 'lucide-react';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { connectedSurfaceCopy } from '@/lib/connectedSurfaceCopy';
import { guideContinuityCopy } from '@/lib/guideContinuityCopy';
import { guideAccessLost, guideClient, guideConversationKey, guideHistoryFilters, guideHistoryKey, guidePath, guideSearch,
  guideSelection, resolvedGuideSelection } from '@/services/guideClient';
import { useGuideReadingPosition, useSaveGuideView } from '@/hooks/useGuideView';
import GuideDraftComposer from '@/components/dashboard/GuideDraftComposer';
import LiveVoiceControls from '@/components/dashboard/LiveVoiceControls';
import GuideClipComposer from '@/components/dashboard/GuideClipComposer';
import GuideConversationTitle from '@/components/dashboard/GuideConversationTitle';
import TutorScene from '@/components/dashboard/TutorScene';
import ProductAction from '@/components/ui/ProductAction';
import ProductPanel from '@/components/ui/ProductPanel';
import RequestReference from '@/components/ui/RequestReference';

const currentAccount = () => firebaseAuth.currentProfile()?.id;
const subscribeOnline = callback => onlineManager.subscribe(callback);
const isOnline = () => onlineManager.isOnline();
const onlineOnServer = () => true;
const readPolicy = { retry: false, staleTime: 0, gcTime: 0, refetchOnWindowFocus: 'always', refetchOnReconnect: 'always' };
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
  if (!turn.cards) return <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{turn.text}</p>;
  return <div className="grid min-w-0 gap-3">
    <ol className="grid gap-3">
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
    {turn.sources.length > 0 && <div className="grid gap-2">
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
  return <form className="guide-history-form" onSubmit={event => {
    event.preventDefault();
    if (ready) apply({ q: guideSearch(q), filter });
  }}>
    <div>
      <label htmlFor={queryId}>{t('Search conversations')}</label>
      <input id={queryId} type="search" className="v-field" value={q} maxLength={120} autoComplete="off"
        readOnly={restoring} onChange={event => setQuery(event.target.value)} />
    </div>
    <div>
      <label htmlFor={filterId}>{t('Topic')}</label>
      <select id={filterId} className="v-field" value={filter} disabled={restoring} onChange={event => setFilter(event.target.value)}>
        {guideHistoryFilters.map(item => <option key={item} value={item}>{t(filterLabel[item])}</option>)}
      </select>
    </div>
    <ProductAction type="submit" disabled={!ready}>{t('Search')}</ProductAction>
  </form>;
}

export default function GuideConversations({ uid, workspaceId, locale, contextCandidate, renderContext, unavailableCopy }) {
  const [params] = useSearchParams();
  const online = useSyncExternalStore(subscribeOnline, isOnline, onlineOnServer);
  const requested = guideSelection(params);
  const client = useMemo(() => guideClient(uid, workspaceId, currentAccount), [uid, workspaceId]);
  const historyKey = guideHistoryKey(uid, workspaceId, requested);
  const history = useQuery({ ...readPolicy, queryKey: historyKey, queryFn: ({ signal }) => client.list(requested, signal),
    refetchInterval: 30000 });
  const scope = resolvedGuideSelection(requested, history.data);
  const { id } = scope;
  const key = useMemo(() => guideConversationKey(uid, workspaceId, id, scope.before), [uid, workspaceId, id, scope.before]);
  const conversation = useQuery({ ...readPolicy, queryKey: key, queryFn: ({ signal }) => client.detail(id, signal, scope.before),
    enabled: Boolean(id), refetchInterval: query =>
      ['pending', 'running'].includes(query.state.data?.run?.status) ||
      ['queued', 'running'].includes(query.state.data?.voiceClips?.clip?.status) ? 2500 : 30000 });
  const cache = useQueryClient();
  const nav = useNavigate();
  const t = guideContinuityCopy(locale);
  const [starting, setStarting] = useState(false);
  const [startFailed, setStartFailed] = useState(false);
  const creation = useRef(null);
  const createAbort = useRef(null);
  const ready = history.isSuccess && !history.isPaused && online;
  const disabled = history.error?.code === 'guide_disabled';
  const liveList = guideAccessLost(history.error) ? null : history.data;
  const detail = guideAccessLost(conversation.error) || guideAccessLost(history.error) ? null : conversation.data;
  const [draftPending, setDraftPending] = useState(false);
  const [searchView, setSearchView] = useState(null);
  const reading = useGuideReadingPosition(scope, liveList?.view?.position, Boolean(liveList), Boolean(detail));
  const view = useSaveGuideView(client, liveList?.view, searchView ?? reading.position, ready && !scope.resume &&
    (Boolean(searchView) || !history.isFetching && !scope.learning &&
      (!id || Boolean(detail) && conversation.isSuccess && !conversation.isPaused)));
  const date = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' });
  useEffect(() => () => createAbort.current?.abort(), []);
  const resolvedPath = guidePath(scope);
  useEffect(() => {
    if (!requested.resume || !liveList || (!id && !liveList.view?.revision)) return;
    const next = guideSelection(new URLSearchParams(resolvedPath.split('?')[1]));
    cache.setQueryData(guideHistoryKey(uid, workspaceId, next), liveList);
    nav(resolvedPath, { replace: true });
  }, [cache, id, liveList, nav, requested.resume, resolvedPath, uid, workspaceId]);
  useEffect(() => {
    if (!view.settled || !searchView) return;
    const { q, filter, archived } = searchView;
    nav(guidePath({ search: Boolean(q), filter, archived }));
    void cache.invalidateQueries({ queryKey: ['account', uid, 'guide-history', workspaceId] });
    setSearchView(null);
  }, [cache, nav, searchView, uid, view.settled, workspaceId]);
  const onRead = useCallback(async latest => {
    await cache.cancelQueries({ queryKey: key, exact: true });
    const denied = cache.getQueryState(key)?.error;
    if (guideAccessLost(denied)) throw denied;
    const present = cache.getQueryData(key);
    if ((!present?.conversation.archivedAt || latest.conversation.archivedAt) &&
        (present?.conversation.titleRevision ?? 0) <= (latest.conversation.titleRevision ?? 0) &&
        (present?.draft?.revision ?? 0) <= (latest.draft?.revision ?? 0)) cache.setQueryData(key, latest);
    void cache.invalidateQueries({ queryKey: ['account', uid, 'guide-history', workspaceId] });
    void cache.invalidateQueries({ queryKey: ['account', uid, 'continuity-next', workspaceId] });
    return cache.getQueryData(key) ?? latest;
  }, [cache, key, uid, workspaceId]);

  async function start() {
    if (!ready || createAbort.current) return;
    const controller = new AbortController();
    createAbort.current = controller;
    const context = scope.learning || !id ? contextCandidate : null;
    const attempt = creation.current ?? { commandId: crypto.randomUUID(), conversationId: crypto.randomUUID(), context };
    creation.current = attempt;
    setStartFailed(false);
    setStarting(true);
    try {
      await client.create(attempt, controller.signal);
      const created = await client.detail(attempt.conversationId, controller.signal);
      await cache.invalidateQueries({ queryKey: ['account', uid, 'guide-history', workspaceId] });
      controller.signal.throwIfAborted();
      cache.setQueryData(guideConversationKey(uid, workspaceId, attempt.conversationId), created);
      creation.current = null;
      nav(guidePath({ id: attempt.conversationId }));
    } catch (error) {
      if (controller.signal.aborted) return;
      if ([400, 401, 403, 404, 409].includes(error?.status)) creation.current = null;
      setStartFailed(true);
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
  return <>
    <div className="guide-account-summary">
      {liveList && repliesUnavailable && <p className="v-muted text-sm flex gap-2 items-start" role="status">
        <Info size={17} className="shrink-0" aria-hidden="true" />{t('Guide replies are unavailable. You can still save your question.')}
      </p>}
      {liveList && voiceUnavailable && (!detail || detail.conversation.archivedAt || scope.before) &&
        <span className="guide-text-mode"><VolumeX size={16} aria-hidden="true" />{t('Text mode · Live voice unavailable')}</span>}
    </div>
    {!ready && <div className="v-product-notice" role="status">
      <Info size={18} aria-hidden="true" />
      <span>{disabled ? unavailableCopy : t(!online ? 'Reconnect to save or refresh your conversations.'
        : history.isError || history.isPaused ? 'Your conversations could not be checked.' : 'Opening your conversations…')}</span>
      {!disabled && history.isError && <RequestReference id={history.error?.requestId} locale={locale} />}
      {!disabled && online && (history.isError || history.isPaused) && <ProductAction variant="quiet" onClick={() => history.refetch()}>{t('Try again')}</ProductAction>}
    </div>}
    <div className="guide-account-columns" data-active-thread={id ? '' : undefined}>
      <div className="guide-account-thread">
        {id && !detail && ready && <ProductPanel className="guide-thread-unavailable" role="status">
          <p>{t(conversation.isError || conversation.isPaused
            ? guideAccessLost(conversation.error) ? 'This conversation is unavailable.' : 'The conversation could not be opened. Try again to confirm it.'
            : 'Opening this conversation…')}</p>
          {conversation.isError && !guideAccessLost(conversation.error) && <RequestReference id={conversation.error?.requestId} locale={locale} />}
          {conversation.isError && !guideAccessLost(conversation.error) && <ProductAction onClick={() => conversation.refetch()}>{t('Try again')}</ProductAction>}
        </ProductPanel>}
        {detail && <>
          <GuideConversationTitle key={id} conversation={detail.conversation} client={client} before={scope.before}
            onRead={onRead} editable={!detail.conversation.archivedAt && !historical}
            ready={viewReady} t={t} />
          {!scope.before && !detail.conversation.archivedAt && !historical &&
            <LiveVoiceControls key={'guide-' + id} uid={uid} workspaceId={workspaceId} sessionId={'guide-' + id}
              locale={locale} enabled={viewReady} clipProps={clipProps} onTurn={() => { void conversation.refetch(); }} />}
          {!scope.before && clipProps && (detail.conversation.archivedAt || historical) && detail.voiceClips.clip &&
            <GuideClipComposer key={'archived-clip-' + id} {...clipProps} readOnly />}
          {['pending', 'running'].includes(detail.run?.status) && <p className="v-muted" role="status">
            {t(detail.run.cancelling ? 'Cancelling the reply…' : 'Guide is still working…')}
          </p>}
          {detail.run?.status === 'failed' && <p className="v-muted" role="status">{t('The last reply could not be completed.')}</p>}
          {detail.run?.status === 'cancelled' && <p className="v-muted" role="status">{t('Reply cancelled. Your draft is saved.')}</p>}
          {detail.turns.length > 0 && <ol {...reading.thread} className="guide-thread-turns" tabIndex={0} aria-label={t('Guide conversation')}>
            {detail.turns.map(turn => <li key={turn.sequence} data-sequence={turn.sequence}>
              <div className="mb-1 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <p className="text-sm font-semibold">{turn.role === 'user' ? t('You') : turn.origin === 'device' ? t('Saved Guide message') : 'Visionary Guide'}</p>
                {turn.origin === 'device' && <time dateTime={turn.createdAt} className="text-xs v-muted">{date.format(new Date(turn.createdAt))}</time>}
              </div>
              <GuideReply turn={turn} modelView={reading.modelView} changeModel={reading.changeModel} ready={viewReady} locale={locale} t={t} />
            </li>)}
          </ol>}
          {(detail.before || scope.before) && <nav className="my-3 flex flex-wrap gap-2" aria-label={t('Conversation pages')}>
            {detail.before && <ProductAction variant="quiet" to={guidePath({ ...scope, id, before: detail.before })}>{t('Older messages')}</ProductAction>}
            {scope.before && <ProductAction variant="quiet" to={guidePath({ ...scope, id, before: null })}>{t('Latest messages')}</ProductAction>}
          </nav>}
          {!scope.before && <GuideDraftComposer key={id} detail={detail} client={client} ready={viewReady} onRead={onRead}
            askVersion={repliesUnavailable ? null : ask.adapterVersion} onPending={setDraftPending} t={t} />}
        </>}
        {!id && ready && <ProductPanel className="guide-thread-empty">
          <p>{t(liveList?.items.length ? 'Choose a conversation to open it.' : 'Start a conversation to save a question with your account.')}</p>
          <ProductAction variant="primary" onClick={start} busy={starting}>
            <Plus size={18} aria-hidden="true" />{t(startFailed ? 'Try again' : 'New conversation')}
          </ProductAction>
        </ProductPanel>}
        {startFailed && <p className="text-sm v-muted" role="alert">{t('The conversation could not be opened. Try again to confirm it.')}</p>}
        {id ? detail && renderContext(detail.context) : renderContext(undefined)}
      </div>
      {liveList && <ProductPanel as="aside" variant="soft" className="guide-account-history" aria-labelledby="guide-history-title">
        <div className="guide-draft-heading">
          <h2 id="guide-history-title" className="flex items-center gap-2 font-semibold">
            <History size={17} aria-hidden="true" />{t(scope.archived ? 'Archived' : 'Conversations')}
          </h2>
          {id && <ProductAction onClick={start} busy={starting} disabled={!ready} variant="quiet" aria-label={t('New conversation')}>
            <Plus size={18} aria-hidden="true" />
          </ProductAction>}
        </div>
        <GuideHistoryFilters key={JSON.stringify([scope.q, scope.filter])} scope={scope}
          ready={ready && !searchView && !scope.resume && !draftPending} t={t}
          apply={filters => setSearchView({ q: filters.q, filter: filters.filter, archived: scope.archived, after: null,
            conversationId: null, before: null, anchor: null, offset: 0, listScroll: 0 })} />
        {liveList.items.length > 0 ? <ul {...reading.history} className="guide-account-history-list" tabIndex={0} aria-label={t('Conversation results')}>
          {liveList.items.map(item => <li key={item.id}>
            <ProductAction variant="quiet" to={guidePath({ ...scope, id: item.id, before: null, learning: null })}
              aria-current={id === item.id ? 'page' : undefined}>
              <span className="guide-history-result">
                <span>{item.title ?? t('Conversation from {date}', { date: date.format(new Date(item.createdAt)) })}</span>
                {(item.title || item.contextKind) && <span className="guide-history-meta">
                  {item.contextKind && <span>{t(filterLabel[item.contextKind])}</span>}
                  {item.title && <time dateTime={item.updatedAt}>{date.format(new Date(item.updatedAt))}</time>}
                </span>}
              </span>
            </ProductAction>
          </li>)}
        </ul> : <p className="text-sm v-muted">{t(scope.q || scope.filter !== 'all'
          ? 'No conversations match these filters.' : scope.archived ? 'No archived conversations' : 'No conversations yet')}</p>}
        <div className="guide-history-links">
          {liveList.nextCursor && <ProductAction variant="quiet" to={guidePath({ ...scope, after: liveList.nextCursor })}>
            {t('Older conversations')}
          </ProductAction>}
          {scope.after && <ProductAction variant="quiet" to={guidePath({ ...scope, after: null })}>{t('First page')}</ProductAction>}
          <ProductAction variant="quiet" to={guidePath({ ...scope, archived: !scope.archived, after: null, id: null, before: null })}>
            {t(scope.archived ? 'Open recent conversations' : 'Open archived conversations')}
          </ProductAction>
        </div>
        {view.saved && <p className="text-xs v-muted" role="status">{t('View saved to your account')}</p>}
        {['conflict', 'retry'].includes(view.phase) && <div className="guide-history-notice" role="status">
          <p>{t(view.phase === 'conflict' ? 'Your saved view changed on another device.' : 'The view save could not be confirmed.')}</p>
          <ProductAction variant="quiet" disabled={!ready} onClick={view.retry}>{t(view.phase === 'conflict' ? 'Save this view' : 'Try again')}</ProductAction>
        </div>}
      </ProductPanel>}
    </div>
  </>;
}
