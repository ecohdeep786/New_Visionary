import { useEffect } from 'react';
import { useInfiniteQuery, useQueries } from '@tanstack/react-query';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { listPracticeTracks } from '@/services/connectedLearning';
import { createPersonalCurriculum } from '@/services/personalCurriculum';
import { chapterPosition, practiceIndex, recentBooks } from '@/lib/subjectProgress';
import { useConnectedWorkspace } from './ConnectedWorkspaceProvider';

const currentAccount = () => firebaseAuth.currentProfile()?.id;
const curriculum = createPersonalCurriculum(currentAccount);

export function useSubjectProgress(uid, workspaceId, edition, place, chapter) {
  const { active, status } = useConnectedWorkspace();
  const enabled = Boolean(edition && uid && workspaceId && status === 'ready' &&
    active?.isPersonal && active.role === 'OWNER' && active.id === workspaceId);
  const practice = useInfiniteQuery({
    queryKey: ['account', uid, 'practice-tracks', workspaceId],
    queryFn: ({ pageParam, signal }) => listPracticeTracks(uid, { workspaceId, after: pageParam, signal, currentAccount }),
    initialPageParam: null, getNextPageParam: page => page.nextCursor ?? undefined,
    enabled, retry: false, gcTime: 0, staleTime: 30000,
  });
  // Home should never crawl an unbounded catalogue. A longer collection
  // stays available in Practice, with no misleading partial percentage here.
  const pages = practice.data?.pages;
  useEffect(() => {
    if (enabled && practice.isSuccess && !practice.isFetching && !practice.isPaused &&
        practice.hasNextPage && pages.length < 5 && pages.every(page => page.edition === edition)) {
      practice.fetchNextPage({ cancelRefetch: false });
    }
  }, [enabled, edition, pages, practice.isFetching, practice.isSuccess, practice.isPaused, practice.hasNextPage, practice.fetchNextPage]);
  const index = enabled && practice.isSuccess && !practice.isPaused && !practice.isFetching ? practiceIndex(pages, edition) : null;
  const [subject, book] = chapter?.trail ?? [];
  const books = !enabled ? [] : chapter ? [{ subject, book, chapter: chapter.node }]
    : recentBooks(place).filter(row => !index?.subjects.get(row.subject.id)?.value);
  const reads = useQueries({ queries: books.map(({ book }) => ({
    queryKey: ['account', uid, 'personal-curriculum', workspaceId, book.id],
    queryFn: ({ signal }) => curriculum.node(uid, workspaceId, book.id, signal),
    retry: false, gcTime: 0, staleTime: 30000,
  })) });
  const positions = new Map();
  reads.forEach((read, i) => {
    if (read.isSuccess && !read.isPaused) {
      const saved = books[i];
      positions.set(saved.subject.id, chapterPosition(saved, read.data, edition));
    }
  });
  return { index, positions };
}
