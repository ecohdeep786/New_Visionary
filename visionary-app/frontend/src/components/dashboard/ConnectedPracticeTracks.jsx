import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { useConnectedWorkspace } from '@/hooks/ConnectedWorkspaceProvider';
import { useAuth } from '@/lib/AuthContext';
import { connectedReadState } from '@/lib/connectedReadState';
import { connectedSurfaceCopy } from '@/lib/connectedSurfaceCopy';
import { dateLocale } from '@/lib/datetime';
import { listPracticeTracks } from '@/services/connectedLearning';
import ProductAction from '@/components/ui/ProductAction';
import ProductPanel from '@/components/ui/ProductPanel';

const labels = {
  not_started: 'Not started', in_progress: 'In progress', needs_review: 'Needs review', completed: 'Completed',
};
const currentAccount = () => firebaseAuth.currentProfile()?.id;

function PracticeTrack({ track, t, format, showEvidence }) {
  const { state, sessionId, topicId, title, round, total, evidence, dueAt } = track;
  const route = sessionId
    ? { session: sessionId, ...(state !== 'not_started' && { step: 'practice' }) }
    : { node: topicId };
  return <li className="px-1 py-1">
    <Link className="v-list-row" to={'/dashboard/learn?' + new URLSearchParams(route)}>
      <div className="min-w-0">
        <p className="break-words font-medium">{title}</p>
        <p className="v-muted mt-1 break-words text-sm">
          {t(labels[state])}
          {state === 'in_progress' && ' · ' + t('Question {number} of {total}', { number: round + 1, total })}
          {state === 'completed' && ' · ' + t('Next review on {date}', { date: format.format(new Date(dueAt)) })}
        </p>
      </div>
      <span className="v-home-row-action" aria-hidden="true"><ArrowRight size={18} /></span>
    </Link>
    {showEvidence && evidence.length > 0 && <details className="mb-3 ml-3 text-sm">
      <summary className="min-h-11 content-center">
        {t('{correct} of {answered} recent answers correct', { correct: evidence.filter(row => row.passed).length, answered: evidence.length })}
      </summary>
      <ol className="space-y-2 pb-2 pl-4">
        {[...evidence].reverse().map((row, index) => <li key={row.questionId + ':' + index} className="v-muted">
          {t(row.passed ? 'Correct answer' : 'Incorrect answer')} · <time dateTime={row.assessedAt}>{format.format(new Date(row.assessedAt))}</time>
        </li>)}
      </ol>
    </details>}
  </li>;
}

export default function ConnectedPracticeTracks({ locale, showEvidence = false }) {
  const { account } = useAuth();
  const { active, status } = useConnectedWorkspace();
  const uid = account?.id;
  const workspaceId = active?.id;
  const queryKey = ['account', uid, 'practice-tracks', workspaceId];
  const cache = useQueryClient();
  const read = useInfiniteQuery({
    queryKey, enabled: Boolean(uid && workspaceId && status === 'ready' && active?.isPersonal && active.role === 'OWNER'),
    queryFn: ({ pageParam, signal }) => listPracticeTracks(uid, { workspaceId, after: pageParam, signal, currentAccount }),
    initialPageParam: null, getNextPageParam: page => page.nextCursor ?? undefined,
    retry: false, gcTime: 0, staleTime: 0, refetchOnWindowFocus: 'always', refetchOnReconnect: 'always',
  });
  const t = connectedSurfaceCopy(locale);
  const state = connectedReadState(read);
  const accessLost = [401, 403, 404, 409].includes(read.error?.status);
  const subjects = new Map();
  for (const track of accessLost ? [] : read.data?.pages.flatMap(page => page.tracks) ?? []) {
    if (!subjects.has(track.subjectId)) subjects.set(track.subjectId, { id: track.subjectId, subject: track.subject, tracks: new Map() });
    subjects.get(track.subjectId).tracks.set(track.topicId, track);
  }
  const format = new Intl.DateTimeFormat(dateLocale(locale), { dateStyle: 'medium', timeZone: 'UTC' });
  const alphabetic = new Intl.Collator(dateLocale(locale));
  const refresh = () => accessLost ? cache.resetQueries({ queryKey, exact: true }) : read.refetch();
  return <ProductPanel aria-labelledby="practice-tracks-title" className="mt-5" aria-busy={state === 'pending'}>
    <h2 id="practice-tracks-title" className="text-2xl font-semibold">{t('Practice tracks')}</h2>
    {state === 'pending' && <p className="v-muted mt-3" role="status">{t('Checking your practice tracks…')}</p>}
    {state === 'ready' && !subjects.size && <p className="v-muted mt-3">{t('Reviewed practice topics will appear here when they are published for your curriculum.')}</p>}
    {[...subjects.values()].sort((a, b) => alphabetic.compare(a.subject, b.subject)).map(({ id, subject, tracks }) => <section className="mt-4" key={id}>
      <h3 className="font-medium break-words">{subject}</h3>
      <ul className="mt-1">{[...tracks.values()].sort((a, b) => alphabetic.compare(a.title, b.title)).map(track =>
        <PracticeTrack key={track.topicId} track={track} t={t} format={format} showEvidence={showEvidence} />)}</ul>
    </section>)}
    {state === 'ready' && read.hasNextPage && <ProductAction className="mt-3" busy={read.isFetchingNextPage} onClick={() => read.fetchNextPage()}>
      {t('Show more')}
    </ProductAction>}
    {!['ready', 'pending'].includes(state) && <div className="mt-3 space-y-2">
      <p className="v-muted" role="status">{t(subjects.size ? 'Could not refresh. The tracks below are from the last successful check.'
        : 'Practice tracks could not be checked.')}</p>
      <ProductAction busy={read.isFetching && !read.isPaused} onClick={refresh}>{t('Try again')}</ProductAction>
    </div>}
  </ProductPanel>;
}
