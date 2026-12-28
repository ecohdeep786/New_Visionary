import { useId } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { ChevronRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import ProductAction from '@/components/ui/ProductAction';
import { useWorkspace } from '@/hooks/useWorkspace';
import { assignmentLinks, fileAssignmentCopy } from '@/lib/fileAssignmentLinks';
import { assignmentOriginalAllowed } from '@/services/assignmentMaterials';
import './file-assignments.css';

export default function FileAssignments({ item, client, t, online }) {
  const { ctx } = useWorkspace();
  if (!ctx || !assignmentOriginalAllowed(item, ctx)) return null;
  return <TeacherAssignments ctx={ctx} fileId={item.id} client={client} online={online} t={t} />;
}

function TeacherAssignments({ ctx, fileId, client, online, t }) {
  const title = useId();
  const copy = fileAssignmentCopy(ctx.locale);
  const query = useInfiniteQuery({
    queryKey: ['account', ctx.personId, 'file-assignments', ctx.workspaceId, fileId],
    initialPageParam: null, enabled: online, retry: false, gcTime: 0, staleTime: 0,
    refetchOnMount: 'always', refetchOnWindowFocus: 'always', refetchOnReconnect: 'always',
    queryFn: async ({ signal, pageParam }) => {
      const reply = await client.fileAssignments(fileId, pageParam, signal);
      signal.throwIfAborted();
      return assignmentLinks(reply, ctx, fileId, pageParam);
    },
    getNextPageParam: page => page.nextAfter ?? undefined,
  });

  if (query.isError && [401, 403, 404].includes(query.error?.status)) return null;
  const updating = query.isPending || (query.isFetching && !query.isFetchingNextPage);
  const rows = online && !updating && !query.isError ? query.data?.pages.flatMap(page => page.items) : null;
  return <section className="file-assignments" aria-labelledby={title}>
    <h3 id={title}>{copy('Used in assignments')}</h3>
    {!online ? <p role="status">{copy('Reconnect to check linked assignments.')}</p> :
      updating ? <p role="status">{copy('Checking linked assignments…')}</p> :
        !rows ? <>
          <p role="status">{copy('Could not check linked assignments.')}</p>
          <ProductAction variant="quiet" onClick={() => query.refetch()}>{t('Try again')}</ProductAction>
        </> : !rows.length ? <p>{copy('No current assignments in your active classes link to this file.')}</p> : <>
          <p>{copy('These assignments open the latest version. Moving this file to Trash blocks access.')}</p>
          <ul>{rows.map(row => <li key={row.to}>
            <Link to={row.to} state={row.state}>
              <span><strong dir="auto">{row.title}</strong><small><bdi>{row.className}</bdi> · {copy(row.status)}</small></span>
              <ChevronRight size={17} aria-hidden="true" />
            </Link>
          </li>)}</ul>
          {query.hasNextPage && <ProductAction variant="quiet" onClick={() => query.fetchNextPage()}
            busy={query.isFetchingNextPage}>{t('Show more')}</ProductAction>}
        </>}
  </section>;
}
