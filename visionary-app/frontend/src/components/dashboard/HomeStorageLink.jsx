import { useId } from 'react';
import { Link } from 'react-router-dom';
import { skipToken, useQuery } from '@tanstack/react-query';
import { ChevronRight, HardDrive } from 'lucide-react';
import { dateLocale } from '@/lib/datetime';
import { homeActivityCopy } from '@/lib/homeActivityCopy';
import { homeScope, homeStorageKey } from '@/lib/homeActivity';
import './home-storage-link.css';

function storageSize(bytes, locale) {
  if (bytes < 1024) return new Intl.NumberFormat(dateLocale(locale)).format(bytes) + ' B';
  const index = Math.min(4, Math.floor(Math.log(Math.max(1, bytes)) / Math.log(1024)));
  return new Intl.NumberFormat(dateLocale(locale), {
    style: 'unit', unit: ['byte','kilobyte','megabyte','gigabyte','terabyte'][index], unitDisplay: 'short',
    maximumFractionDigits: 1,
  }).format(bytes / Math.pow(1024, index));
}

// Home owns this read. The desktop sidebar and the phone sheet share its
// account-scoped result without making extra requests for hidden navigation.
export default function HomeStorageLink({ context, expanded, onNavigate }) {
  const id = useId();
  const { personId, workspaceId, role, locale } = context;
  const query = useQuery({ queryKey: homeStorageKey(context), queryFn: skipToken, enabled: false, gcTime: 0 });
  const usage = query.isSuccess && !query.isPaused ? query.data : null;
  const t = homeActivityCopy(locale);
  const detail = usage ? t('used', { used: storageSize(usage.usedBytes, locale), total: storageSize(usage.limitBytes, locale) })
    : query.isPending && !query.isPaused ? t('checkStorage') : t('storageMissing');
  const title = t(usage?.computer ? 'localStorage' : 'storage');
  const state = { connect: { scope: homeScope(personId, workspaceId, role), pathname: '/dashboard/home', search: '' } };
  return <div className="home-storage" lang={locale}>
    <Link className="home-storage-link" to="/dashboard/files?view=storage" state={state} onClick={onNavigate}
      aria-label={[expanded ? title : t('storageShort'), t('manage')].join(' · ')} aria-describedby={id} title={[title, detail, usage?.computer && t('computer')].filter(Boolean).join(' · ')}>
      <span className="home-storage-heading">
        <HardDrive size={17} strokeWidth={1.7} aria-hidden="true" />
        <span>{expanded ? title : t('storageShort')}</span>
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
