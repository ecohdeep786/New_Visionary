import { useEffect, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useExploreChecks } from '@/hooks/useExploreChecks';
import { lessonCopy } from '@/lib/visualLesson';
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { connectedSurfaceCopy } from '@/lib/connectedSurfaceCopy';
import { TopicProgress } from './SubjectProgress';
import { chapterStudyPage, chapterStudyPositionsKey, readChapterStudyPositions } from '@/services/learningResumeClient';
import ProductAction from '@/components/ui/ProductAction';
import RequestReference from '@/components/ui/RequestReference';

const currentAccount = () => firebaseAuth.currentProfile()?.id;
const address = (node, afterTopic) => '/dashboard/learn?' + new URLSearchParams({ node, ...(afterTopic ? { afterTopic } : {}) });

export default function PublishedChapterTopics({ practice, accountId, workspaceId, outline, after, locale, description, refreshOutline, onNavigate }) {
  const chapterId = outline.node.id;
  const edition = outline.release.manifestDigest;
  const page = chapterStudyPage(outline.children, after);
  const { afterTopic, items } = page;
  const { summary } = useExploreChecks();
  const completed = new Set(summary.attempts.filter(item=>item.correct).map(item=>item.nodeId));
  const status = useQuery({
    queryKey: chapterStudyPositionsKey(accountId, workspaceId, chapterId, edition, afterTopic),
    queryFn: ({ signal }) => readChapterStudyPositions({ accountId, workspaceId, chapterId, edition, afterTopic }, currentAccount, signal),
    retry: false, gcTime: 0, staleTime: 0, refetchOnWindowFocus: 'always', refetchOnReconnect: 'always',
  });
  const list = useRef(null);
  const previousPage = useRef(afterTopic);
  useEffect(() => {
    if (previousPage.current !== afterTopic) list.current?.focus();
    previousPage.current = afterTopic;
  }, [afterTopic]);

  const t = connectedSurfaceCopy(locale);
  const positions = status.data?.topics;
  const verified = status.isSuccess && !status.isPaused && status.data.nextAfter === page.next &&
    positions.length === items.length && positions.every((item, index) => item.topicId === items[index].id);
  const editionChanged = status.error?.code === 'curriculum_source_changed';
  const unavailable = status.isError || (status.isSuccess && !status.isPaused && !verified);
  async function retry() {
    if (editionChanged || status.isSuccess || [400, 404].includes(status.error?.status)) {
      const refreshed = await refreshOutline();
      if (refreshed.isError || refreshed.data?.release?.manifestDigest !== edition ||
          chapterStudyPage(refreshed.data.children, after).afterTopic !== afterTopic) return;
    }
    await status.refetch();
  }

  return <>
    {status.isPaused && <p className="pc-status" role="status">{t('Reconnect to check study progress.')}</p>}
    {status.isPending && !status.isPaused && <p className="pc-status" role="status">{t('Checking study progress…')}</p>}
    {unavailable && !status.isPaused && <div className="pc-place-recovery">
      <p role="alert">{t(editionChanged ? 'The published edition changed. Open the current chapter to continue.' : 'Study progress could not be checked.')}</p>
      <RequestReference id={status.error?.requestId} locale={locale} />
      <ProductAction busy={status.isFetching} onClick={retry}>{t('Try again')}</ProductAction>
    </div>}
    <ul className="pc-rows" aria-labelledby="pc-level-title" tabIndex={-1} ref={list}>
      {items.map((item, index) => {
        const saved = verified ? positions[index].saved : null;
        return <li key={item.id}>
          <Link to={address(item.id)} onClick={onNavigate} lang={outline.source.medium || locale} data-outline-ref={item.pointNumber ? 'true' : undefined}>
            {item.pointNumber && <span className="pc-row-ref" aria-hidden="true">{item.pointNumber}</span>}
            <span className="pc-item-copy">
              <strong>{item.title}</strong>
              {description(item) && <span lang={locale} className="pc-meta">{description(item)}</span>}
              {verified && <TopicProgress name={item.title} saved={saved} locale={locale} index={practice} topicId={item.id} />}
              {verified && completed.has(item.id) && <span lang={locale} className="pc-meta">{lessonCopy(locale)('Self-check complete')}</span>}
            </span>
            <span className="pc-row-chevron" aria-hidden="true"><ChevronRight className="shrink-0" size={18} strokeWidth={1.75} /></span>
          </Link>
        </li>;
      })}
    </ul>
    {(page.previous !== undefined || page.next) && <nav className="pc-chapter-pages" aria-label={t('Chapter topic pages')}>
      {page.previous !== undefined && <ProductAction to={address(chapterId, page.previous)}>{t('Previous topics')}</ProductAction>}
      {page.next && <ProductAction to={address(chapterId, page.next)}>{t('More topics')}</ProductAction>}
    </nav>}
  </>;
}
