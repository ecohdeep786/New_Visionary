import { useEffect } from 'react';
import { WorkspaceSkeleton } from '@/components/ui/WorkspaceFeedback';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ChevronRight, CircleCheck, RotateCcw, Target } from 'lucide-react';
import SubjectGlyph from '@/components/ui/SubjectGlyph';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { useConnectedWorkspace } from '@/hooks/ConnectedWorkspaceProvider';
import { useAuth } from '@/lib/AuthContext';
import { connectedReadState } from '@/lib/connectedReadState';
import { connectedSurfaceCopy } from '@/lib/connectedSurfaceCopy';
import { dateLocale } from '@/lib/datetime';
import { listPracticeTracks, watchPracticeReview } from '@/services/connectedLearning';
import ProductAction from '@/components/ui/ProductAction';
import RequestReference from '@/components/ui/RequestReference';
import ProductPanel from '@/components/ui/ProductPanel';
import './practice-list.css';

const labels = {
  not_started: 'Not started', in_progress: 'In progress', needs_review: 'Needs review', completed: 'Completed',
};
const currentAccount = () => firebaseAuth.currentProfile()?.id;

function PracticeTrack({ track, t, format, assessed, showEvidence }) {
  const { state, sessionId, topicId, title, round, total, evidence, dueAt } = track;
  const route = sessionId
    ? { session: sessionId, ...(state !== 'not_started' && { step: 'practice' }) }
    : { node: topicId };
  return <li>
    <Link className="v-practice-row" to={'/dashboard/learn?' + new URLSearchParams(route)}>
      <SubjectGlyph subject={track.subjectId || track.subject} />
      <div className="min-w-0">
        <p className="break-words font-medium">{title}</p>
        <p className="v-muted mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
          <span className="v-practice-state">{t(labels[state])}</span>
          {state === 'in_progress' && <span>{t('Question {number} of {total}', { number: round + 1, total })}</span>}
          {dueAt && <time dateTime={dueAt}>{t(state === 'completed' ? 'Next review on {date}' : 'Review due {date}', { date: format.format(new Date(dueAt)) })}</time>}
        </p>
      </div>
      <ChevronRight size={18} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
    </Link>
    {showEvidence && evidence.length > 0 && <details className="v-details v-practice-evidence">
      <summary className="min-h-11">
        {t('{correct} of {answered} recent answers correct', { correct: evidence.filter(row => row.passed).length, answered: evidence.length })}
      </summary>
      <ol className="v-details-body practice-results">
        {[...evidence].reverse().map((row, index) => {
          const Icon = row.passed ? CircleCheck : RotateCcw;
          return <li key={row.questionId + ':' + index} data-passed={row.passed}>
            <Icon size={18} aria-hidden="true" />
            <span>{t(row.passed ? 'Correct answer' : 'Incorrect answer')}</span>
            <time className="v-muted" dateTime={row.assessedAt}>{assessed.format(new Date(row.assessedAt))}</time>
          </li>;
        })}
      </ol>
    </details>}
  </li>;
}

export default function ConnectedPracticeTracks({ locale, showEvidence = false, emptyFallback = 'panel', queued }) {
  const { account } = useAuth();
  const { active, status } = useConnectedWorkspace();
  const uid = account?.id;
  const workspaceId = active?.id;
  const queryKey = ['account', uid, 'practice-tracks', workspaceId];
  const cache = useQueryClient();
  const enabled = Boolean(uid && workspaceId && status === 'ready' && active?.isPersonal && active.role === 'OWNER');
  const read = useInfiniteQuery({
    queryKey, enabled,
    queryFn: ({ pageParam, signal }) => listPracticeTracks(uid, { workspaceId, after: pageParam, signal, currentAccount }),
    initialPageParam: null, getNextPageParam: page => page.nextCursor ?? undefined,
    retry: false, gcTime: 0, staleTime: 0, refetchOnWindowFocus: 'always', refetchOnReconnect: 'always',
  });
  useEffect(() => {
    if (!enabled || !read.isSuccess || read.isPaused) return;
    return watchPracticeReview(read.data.pages, () => {
      if (currentAccount() !== uid) return;
      for (const key of ['practice-tracks', 'practice-queue']) {
        void cache.invalidateQueries({ queryKey: ['account', uid, key, workspaceId], exact: true }, { cancelRefetch: false });
      }
    });
  }, [cache, enabled, uid, workspaceId, read.data, read.dataUpdatedAt, read.isSuccess, read.isPaused]);
  const t = connectedSurfaceCopy(locale);
  const compact = Boolean(queued) || (showEvidence && emptyFallback === 'none');
  const state = connectedReadState(read);
  const accessLost = [401, 403, 404, 409].includes(read.error?.status);
  const subjects = new Map();
  for (const track of accessLost ? [] : read.data?.pages.flatMap(page => page.tracks) ?? []) {
    if (queued?.has(track.sessionId)) continue;
    if (!subjects.has(track.subjectId)) subjects.set(track.subjectId, { id: track.subjectId, subject: track.subject, tracks: new Map() });
    subjects.get(track.subjectId).tracks.set(track.topicId, track);
  }
  const format = new Intl.DateTimeFormat(dateLocale(locale), { dateStyle: 'medium', timeZone: 'UTC' });
  // Review dates follow the server's schedule. Completed attempts are local
  // instants and must agree with the saved lesson on the same page.
  const assessed = new Intl.DateTimeFormat(dateLocale(locale), { dateStyle: 'medium', timeStyle: 'short' });
  const alphabetic = new Intl.Collator(dateLocale(locale));
  const refresh = () => accessLost ? cache.resetQueries({ queryKey, exact: true }) : read.refetch();
  if (emptyFallback !== 'panel' && state === 'ready' && !subjects.size && !read.hasNextPage) {
    return emptyFallback === 'none' ? null : emptyFallback;
  }
  return <ProductPanel variant={compact ? 'plain' : 'panel'} aria-labelledby="practice-tracks-title" className={compact ? 'v-practice-tracks' : 'v-practice-tracks mt-5'} aria-busy={state === 'pending'}>
    <h2 id="practice-tracks-title">{t('Practice tracks')}</h2>
    {state === 'pending' && <WorkspaceSkeleton label={t('Checking your practice tracks…')} variant="compact" rows={3} />}
    {state === 'ready' && !subjects.size && !read.hasNextPage && <div className="v-practice-tracks-empty">
      <span className="v-practice-tracks-mark" aria-hidden="true"><Target size={20} className="shrink-0" strokeWidth={1.75} /></span>
      <div className="v-practice-tracks-copy">
        <h3>{t('No practice tracks yet')}</h3>
        <p className="v-muted">{t('Reviewed topics appear here once practice is published for your curriculum.')}</p>
      </div>
      <ProductAction variant={showEvidence ? 'primary' : 'secondary'} to="/dashboard/learn">{t('Start learning')}</ProductAction>
    </div>}
    {[...subjects.values()].sort((a, b) => alphabetic.compare(a.subject, b.subject)).map(({ id, subject, tracks }) => <section className={compact ? undefined : 'mt-4'} key={id}>
      <h3 className="font-medium break-words">{subject}</h3>
      <ul className="v-practice-list">{[...tracks.values()].sort((a, b) => alphabetic.compare(a.title, b.title)).map(track =>
        <PracticeTrack key={track.topicId} track={track} t={t} format={format} assessed={assessed} showEvidence={showEvidence} />)}</ul>
    </section>)}
    {state === 'ready' && read.hasNextPage && <ProductAction className="mt-3" busy={read.isFetchingNextPage} onClick={() => read.fetchNextPage()}>
      {t('Show more')}
    </ProductAction>}
    {!['ready', 'pending'].includes(state) && <div className="mt-3 space-y-2">
      <RequestReference id={read.error?.requestId} locale={locale} />
      <p className="v-muted" role="status">{t(subjects.size ? 'Could not refresh. The latest confirmed content is still shown.'
        : 'Practice tracks could not be checked.')}</p>
      <ProductAction disabled={showEvidence && read.isPaused} busy={read.isFetching && !read.isPaused} onClick={refresh}>{t('Try again')}</ProductAction>
    </div>}
  </ProductPanel>;
}
