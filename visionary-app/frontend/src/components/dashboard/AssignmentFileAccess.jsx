import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight, Check, LockKeyhole, RefreshCw } from 'lucide-react';
import ProductAction from '@/components/ui/ProductAction';
import { dateLocale } from '@/lib/datetime';
import { originalFilePath } from '@/services/assignmentMaterials';

// A read-only snapshot of the assignment audience. Never infer access from
// membership alone or retain a teacher's roster after leaving this review.
export default function AssignmentFileAccess({ client, scope, classId, fileId, recipients, t }) {
  const { personId, workspaceId, locale } = scope;
  const access = useQuery({
    queryKey: ['account', personId, 'assignment-file-access', workspaceId, classId, fileId],
    queryFn: ({ signal }) => client.fileAccess(classId, fileId, signal),
    gcTime: 0, retry: false, staleTime: 0, refetchOnMount: 'always', refetchOnWindowFocus: true,
  });
  const waiting = access.isFetching || access.isPending;
  const roster = waiting || access.isError ? [] : access.data;
  const audience = recipients?.length ? roster.filter(row => recipients.includes(row.enrollmentId)) : [...roster];
  const allowed = audience.filter(row => row.canOpen).length;
  const changed = recipients?.length > 0 && recipients.length !== audience.length;
  const number = new Intl.NumberFormat(dateLocale(locale));
  const label = waiting ? t('Checking student access…') :
    access.isError ? t('Could not check access. Check the original in Visionary File and try again.') :
      changed ? t('The class list changed. Check the selected students.') :
        !audience.length ? t('No students yet') :
          t('Students with access · {allowed} of {total}', {
            allowed: number.format(allowed), total: number.format(audience.length),
          });
  return <div className="v-assignment-file-access" data-warning={access.isError || changed || allowed < audience.length || undefined}>
    <div className="v-assignment-access-summary">
      <span role="status">{label}</span>
      <ProductAction variant="quiet" busy={access.isFetching} aria-label={t('Check access again')} title={t('Check access again')}
        onClick={() => access.refetch()}><RefreshCw size={16} aria-hidden="true" /></ProductAction>
    </div>
    {!!audience.length && !changed && <details>
      <summary>{t('Who can open it?')}</summary>
      <ul>
        {audience.sort((a, b) => Number(a.canOpen) - Number(b.canOpen) || a.name.localeCompare(b.name, dateLocale(locale)))
          .map(({ name, enrollmentId, canOpen }) => <li key={enrollmentId}>
            <bdi>{name}</bdi>
            <span>{canOpen ? <Check size={16} aria-hidden="true" /> : <LockKeyhole size={16} aria-hidden="true" />}
              {canOpen ? t('Can open') : t('Needs access')}</span>
          </li>)}
      </ul>
    </details>}
    {allowed < audience.length && !changed && <>
      <p>{t('Share the original in Visionary File or change the assignment audience.')}</p>
      <a className="v-assignment-manage-access" href={originalFilePath(fileId) + '&share=1'} target="_blank" rel="noopener noreferrer">
        {t('Manage access')}<span className="sr-only">{t('Opens in a new tab')}</span><ArrowUpRight size={16} aria-hidden="true" />
      </a>
    </>}
  </div>;
}
