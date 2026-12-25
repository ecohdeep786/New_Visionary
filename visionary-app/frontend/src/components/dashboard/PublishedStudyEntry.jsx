import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, BookOpen } from 'lucide-react';
import { useCurriculumOutline } from '@/hooks/useCurriculumProgress';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { openPublishedStudy, publishedStudyPositionKey, readPublishedStudyPosition } from '@/services/learningResumeClient';
import { TopicProgress } from './SubjectProgress';
import { useSubjectProgress } from '@/hooks/useSubjectProgress';
import { connectedSurfaceCopy } from '@/lib/connectedSurfaceCopy';
import ProductAction from '@/components/ui/ProductAction';
import ProductPanel from '@/components/ui/ProductPanel';
import RequestReference from '@/components/ui/RequestReference';

const currentAccount = () => firebaseAuth.currentProfile()?.id;
const sessionLink = id => '/dashboard/learn?' + new URLSearchParams({ session: id });

export default function PublishedStudyEntry({ accountId, workspaceId, topicId, locale }) {
  const t = connectedSurfaceCopy(locale);
  const outline = useCurriculumOutline(accountId, workspaceId, topicId);
  const navigate = useNavigate();
  const command = useRef(null);
  const active = useRef(null);
  const [state, setState] = useState('ready');
  useEffect(() => () => active.current?.abort(), []);
  const edition = outline.data?.release?.manifestDigest;
  const topic = outline.data?.node?.kind === 'topic' && Boolean(edition) && !outline.isError && !outline.isPaused;
  const position = useQuery({
    queryKey: publishedStudyPositionKey(accountId, workspaceId, topicId, edition),
    queryFn: ({ signal }) => readPublishedStudyPosition({ accountId, workspaceId, topicId, edition }, currentAccount, signal),
    enabled: topic, retry: false, gcTime: 0, staleTime: 0, refetchOnWindowFocus: 'always', refetchOnReconnect: 'always',
  });
  const progress = useSubjectProgress(accountId, workspaceId, topic && edition);
  if (!topic) return null;
  const saved = position.data?.saved;
  const needsEdition = position.error?.code === 'curriculum_source_changed';

  async function retryPosition() {
    if (needsEdition) {
      const refreshed = await outline.refetch();
      if (refreshed.data?.release?.manifestDigest !== edition || refreshed.isError) return;
    }
    await position.refetch();
  }

  async function open() {
    if (active.current || position.isPaused || !position.isSuccess || saved) return;
    const controller = new AbortController();
    active.current = controller;
    if (command.current?.edition !== edition) command.current = { edition, commandId: crypto.randomUUID() };
    setState('opening');
    try {
      const id = await openPublishedStudy({ accountId, workspaceId, topicId, ...command.current },
        currentAccount, controller.signal);
      if (!controller.signal.aborted) navigate(sessionLink(id));
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error?.code === 'curriculum_source_changed') {
        command.current = null;
        setState('edition');
        await outline.refetch();
      } else {
        setState('retry');
      }
    } finally {
      if (active.current === controller) active.current = null;
    }
  }

  const busy = state === 'opening' || outline.isFetching && state === 'edition';
  const status = position.isPaused ? 'Reconnect to open your saved study.'
    : position.isPending ? 'Checking your saved study…'
      : position.isError ? needsEdition ? 'The published edition changed. Open the current topic to continue.'
        : 'Your study position could not be checked.' : null;
  return <ProductPanel className="v-study-entry" aria-labelledby="published-study-title"
    aria-busy={position.isPending || busy || undefined}>
    <span className="v-study-entry-mark" aria-hidden="true"><BookOpen size={22} /></span>
    <div className="v-study-entry-copy">
      <h2 id="published-study-title">{t('Study session')}</h2>
      {!saved && !status && <p className="v-muted">{t('Read the source and save your place. Some topics include practice questions.')}</p>}
      {status && <p className="v-muted" role={position.isError ? 'alert' : 'status'}>{t(status)}</p>}
      {position.isError && <RequestReference id={position.error?.requestId} locale={locale} />}
      {position.isSuccess && !position.isPaused && <div id="published-study-position" className="v-study-entry-position">
        <TopicProgress name={outline.data.node.title} saved={saved} locale={locale} index={progress.index} topicId={topicId} />
      </div>}
      {position.isSuccess && !saved && state === 'edition' &&
        <p role="alert" className="v-muted">{t('The published edition changed. Open the current topic to continue.')}</p>}
      {position.isSuccess && !saved && state === 'retry' &&
        <p role="alert" className="v-muted">{t('The study session could not be opened. Try again.')}</p>}
    </div>
    {!position.isPaused && <div className="v-study-entry-action">
      {position.isError
        ? <ProductAction busy={position.isFetching || outline.isFetching} onClick={retryPosition}>{t('Try again')}</ProductAction>
        : position.isSuccess && saved
          ? <ProductAction variant="primary" to={sessionLink(saved.sessionId)} aria-describedby="published-study-position">
            {t('Resume study session')}<ArrowRight size={16} aria-hidden="true" />
          </ProductAction>
          : <ProductAction variant="primary" busy={busy || position.isPending} onClick={open}>
            {t(state === 'retry' ? 'Try again' : 'Open study session')}<ArrowRight size={16} aria-hidden="true" />
          </ProductAction>}
    </div>}
  </ProductPanel>;
}
