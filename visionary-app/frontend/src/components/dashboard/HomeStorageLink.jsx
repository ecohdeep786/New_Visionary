import { useId } from 'react';
import { Link } from 'react-router-dom';
import { skipToken, useQuery } from '@tanstack/react-query';
import { ChevronRight, HardDrive } from 'lucide-react';
import { storageDisconnected } from '@/lib/recentAppWork';
import { storageSize } from '@/lib/fileStorage';
import { homeActivityCopy } from '@/lib/homeActivityCopy';
import { homeScope, homeStorageKey } from '@/lib/homeActivity';
import './home-storage-link.css';

// Home owns this read. The desktop sidebar and the phone sheet share its
// account-scoped result without making extra requests for hidden navigation.
export default function HomeStorageLink({ context, expanded, onNavigate }) {
  const id = useId();
  const { personId, workspaceId, role, locale } = context;
  const query = useQuery({ queryKey: homeStorageKey(context), queryFn: skipToken, enabled: false, gcTime: 0 });
  const usage = query.isSuccess && !query.isPaused ? query.data : null;
  const t = homeActivityCopy(locale);
  const recent = storageDisconnected(query.error);
  const detail = recent ? t('stored') : usage ? t('used', { used: storageSize(usage.usedBytes, locale), total: storageSize(usage.limitBytes, locale) })
    : query.isPending && !query.isPaused ? t('checkStorage') : t('storageMissing');
  const title = t(recent ? 'recentItems' : 'storage');
  const state = { connect: { scope: homeScope(personId, workspaceId, role), pathname: '/dashboard/home', search: '' } };
  return <div className="home-storage" lang={locale}>
    <Link className="home-storage-link" to={recent ? '/dashboard/files?view=recent' : '/dashboard/files?view=storage'} state={state} onClick={onNavigate}
      aria-label={title} aria-describedby={id} title={[title, detail, usage?.computer && t('computer')].filter(Boolean).join(' · ')}>
      <span className="home-storage-heading">
        <HardDrive size={17} strokeWidth={1.7} aria-hidden="true" />
        <span>{expanded || recent ? title : t('storageShort')}</span>
        {expanded && <ChevronRight size={15} strokeWidth={1.7} aria-hidden="true" />}
      </span>
      {usage && <span className="home-storage-track" role="meter" aria-label={title} aria-valuetext={detail}
        aria-valuemin={0} aria-valuemax={Math.max(usage.limitBytes, usage.usedBytes)} aria-valuenow={usage.usedBytes}>
        <span data-full={usage.usedBytes >= usage.limitBytes || undefined}
          style={{ inlineSize: usage.percent + '%', minInlineSize: usage.usedBytes ? '2px' : 0 }} />
      </span>}
      <span id={id} className={expanded ? 'home-storage-caption' : 'sr-only'}>
        {detail}{usage?.computer && <span className="sr-only"> {t('computer')}</span>}
      </span>
    </Link>
  </div>;
}
